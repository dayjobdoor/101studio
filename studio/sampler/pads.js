// The sampler's pads, sequence keys, and effect bus.

const DEFAULT_KIT = [
	["キック", "kick"],
	["スネア", "snare"],
	["クラップ", "clap"],
	["ハット", "hat"],
	["オープン", "open"],
	["リム", "rim"],
	["カウベル", "cow"],
	["シェイカー", "shaker"],
	["タム低", "tomL"],
	["タム高", "tomH"],
	["サブ", "sub"],
	["サイレン", "siren"],
	["ホーン", "horn"],
	["レーザー", "laser"],
	["リワインド", "rewind"],
	["インパクト", "impact"],
].map(([name, kind]) => ({
	name,
	src: { t: "hit", k: kind },
	vol: 0.8,
	...(kind === "hat" || kind === "open" ? { choke: 1 } : {}),
}));

const samplerState = {
	slot: 0, // The pattern that plays and is edited: 0-3 for A-D.
	want: null, // The pattern to change to at the next bar.
	chainOn: false, // The patterns play in the order of `project.chain`.
	ci: -1, // The place in that order.
	sel: 0, // The chosen pad, 0-31.
	bank: 0,
	page: 0, // The bar of the pattern that the sixteen step buttons show.
	playing: false,
	rec: false,
	sync: false,
	next: 0, // The step to schedule next, counted from the start.
	t: 0, // When it is due, in audio time.
	q: [], // The last steps scheduled: {k: step, t}.
	v: {}, // The voice that sounds, by pad.
	hits: {}, // When each pad was struck last, for its light.
	past: [], // What was played by hand lately: [time, pad].
	fx: { flt: 0, echo: 0, lofi: 0, rev: 0 },
	cut: null, // Where the chosen pad's start and end are being brought to, before that is saved.
	drag: null, // The edge of its waveform that is in hand: {edge: "start" or "end", pad}.
	take: null, // Saves what the running recording puts into the pattern (`saveRecorded`).
};

let samplerBus = null;

const padColor = (pad) =>
	pad.src.t === "hit"
		? {
				kick: "#ff6a4d",
				sub: "#ff6a4d",
				snare: "#ffb02e",
				clap: "#ffb02e",
				rim: "#ffb02e",
				hat: "#e9e06a",
				open: "#e9e06a",
				shaker: "#e9e06a",
			}[pad.src.k] || "#7fd6c2"
		: pad.src.t === "slice"
			? "#7db8ff"
			: "#c79bff";

/** A pad as it is set, or the built-in one. One that was set without a sound has that of the built-in one. */
const padAt = (i) => {
	const kept = project["pad:" + i];
	if (!kept) return DEFAULT_KIT[i] ?? null;
	if (kept.src?.t) return kept;
	return DEFAULT_KIT[i] ? { ...DEFAULT_KIT[i], ...kept, src: DEFAULT_KIT[i].src } : null;
};
const sequenceKey = (i, slot = samplerState.slot) => (slot ? `seq:${"ABCD"[slot]}${i}` : "seq:" + i);
const sequenceOf = (i, slot) => String(project[sequenceKey(i, slot)] || "").padEnd(64, ".");
const hasSteps = (stepText) => /[xXo234?]/.test(stepText);
const patternBars = () => ([1, 2, 4].includes(+project.seqlen) ? +project.seqlen : 1);
/** Saves what a recording puts into the pattern: one undo takes the whole recording back, not its last hit. */
const saveRecorded = (changes) => (samplerState.take ??= undoneTogether())(changes);
const updatePad = (i, changes, keep) => commit({ ["pad:" + i]: { vol: 0.8, ...deepCopy(padAt(i)), ...changes } }, keep);

/** Where a pad may start or end: always a little apart, or nothing of it would sound. */
const padEdgeWithin = (pad, edge, value) =>
	edge === "start" ? Math.min(value, (pad.end ?? 1) - 0.01) : Math.max(value, (pad.start ?? 0) + 0.01);

function connectSampler() {
	const context = audioCtx;
	const createGain = () => context.createGain();
	const createFilter = (type, frequency) => {
		const filter = context.createBiquadFilter();
		filter.type = type;
		filter.frequency.value = frequency;
		return filter;
	};
	const nodes = (samplerBus = {
		in: createGain(),
		lp: createFilter("lowpass", 20000),
		hp: createFilter("highpass", 10),
		dry: createGain(),
		crush: context.createWaveShaper(),
		wet: createGain(),
		lo: createFilter("lowpass", 3800),
		sum: createGain(),
		es: createGain(),
		d: context.createDelay(2),
		fb: createGain(),
		rs: createGain(),
		rv: context.createConvolver(),
	});
	nodes.lp.Q.value = nodes.hp.Q.value = FLAT_Q;
	nodes.in.connect(nodes.lp).connect(nodes.hp);
	nodes.hp.connect(nodes.dry).connect(nodes.sum);
	nodes.hp.connect(nodes.crush).connect(nodes.lo).connect(nodes.wet).connect(nodes.sum);
	nodes.sum.connect(sourceInput("pads"));
	nodes.sum.connect(nodes.es).connect(nodes.d).connect(sourceInput("pads"));
	nodes.d.connect(nodes.fb).connect(nodes.d);
	nodes.fb.gain.value = 0.45;
	nodes.sum.connect(nodes.rs).connect(nodes.rv).connect(sourceInput("pads"));
	applySamplerFx();
}

const SAMPLER_FX_DEFAULTS = { et: 0.75, ef: 0.45, bits: 4.5, lr: 3800, rl: 1.8 };
const samplerFxSettings = () => ({ ...SAMPLER_FX_DEFAULTS, ...(project.sfx || {}) });

function applySamplerFx(settings = samplerFxSettings()) {
	if (!samplerBus) return;
	const { flt, echo, lofi, rev } = samplerState.fx;
	const nodes = samplerBus;
	glideTo(nodes.fb.gain, settings.ef);
	glideTo(nodes.lo.frequency, settings.lr);
	if (settings.bits !== nodes.bits) {
		nodes.bits = settings.bits;
		const points = 4096;
		const curve = new Float32Array(points);
		const levels = 2 ** (settings.bits - 1) * 0.885;
		for (let i = 0; i < points; i++) curve[i] = Math.round(((i / points) * 2 - 1) * levels) / levels;
		nodes.crush.curve = null;
		nodes.crush.curve = curve;
	}
	if (settings.rl !== nodes.rl) {
		nodes.rl = settings.rl;
		const sampleRate = audioCtx.sampleRate;
		const impulse = audioCtx.createBuffer(2, sampleRate * settings.rl, sampleRate);
		for (let k = 0; k < 2; k++) {
			const samples = impulse.getChannelData(k);
			for (let i = 0; i < samples.length; i++)
				samples[i] = (Math.random() * 2 - 1) * Math.exp(((-i / sampleRate) * 6.5) / settings.rl);
		}
		nodes.rv.buffer = impulse;
	}
	glideTo(nodes.lp.frequency, flt < -0.02 ? 20000 * 0.006 ** -flt : 20000);
	glideTo(nodes.hp.frequency, flt > 0.02 ? 10 * 600 ** flt : 10);
	// The side of the filter that rests lifts nothing; the side that is turned keeps the lift at its corner.
	glideTo(nodes.lp.Q, flt < -0.02 ? 1 : FLAT_Q);
	glideTo(nodes.hp.Q, flt > 0.02 ? 1 : FLAT_Q);
	glideTo(nodes.es.gain, echo * 0.8);
	glideTo(nodes.d.delayTime, Math.min(1.9, (60 / samplerTempo()) * settings.et));
	glideTo(nodes.dry.gain, 1 - lofi);
	glideTo(nodes.wet.gain, lofi);
	glideTo(nodes.rs.gain, rev * 0.9);
}
