// The DAW's signal path: each track runs through a channel strip, a dub echo and a spring reverb, then the master. The same
// nodes are built live and for a mixdown, so an export sounds like playback.
//
// Project keys: `dub` the echo and the big knob, `mst` the master, `dubrec` {ev: [[beat, key, value]]} recorded dub moves.

const DUB_DEFAULTS = {
	time: 0.75,
	fb: 0.45,
	tone: 0.55,
	wow: 0.25,
	ret: 0.8,
	tank: 0.7,
	big: 0,
	lc: 150,
	drv: 0.5,
	rate: 0.55,
	slc: 180,
	slen: 1,
	sirF: 720,
	sirR: 3.2,
	sirD: 260,
	sirV: 0.12,
	sirW: "square",
};

const MASTER_DEFAULTS = {
	on: 0,
	target: -14,
	low: 0,
	mid: 0,
	high: 0,
	width: 0,
	glue: 0.25,
	gain: 0,
	lowF: 110,
	midF: 240,
	midQ: 0.9,
	highF: 5200,
	ceil: -1,
};

const TRACK_DEFAULTS = {
	tr: 0,
	hp: 0,
	lo: 0,
	loF: 160,
	md: 0,
	mdF: 900,
	mdQ: 0.7,
	hi: 0,
	hiF: 4200,
	lp: 20000,
	cp: 0,
	es: 0,
	rs: 0,
	pan: 0,
	vol: 0.8,
};

const COMPRESSOR_DEFAULTS = { th: 0, ra: 1, at: 6, re: 140, kn: 6, mk: 0 };

// The one-knob compressor's values, unless they were set in detail.
const compressorOf = (track) => {
	const amount = clamp(track?.cp || 0, 0, 1);
	return track?.c
		? { ...COMPRESSOR_DEFAULTS, ...track.c }
		: { ...COMPRESSOR_DEFAULTS, th: -amount * 38, ra: +(1 + amount * 7).toFixed(2) };
};

const glueCompressorOf = (master) =>
	master.gc ?? { th: -master.glue * 26, ra: +(1 + master.glue * 2.2).toFixed(2), at: 18, re: 200, kn: 8 };

const applyCompressor = (node, values, time, smoothing) => {
	rampTo(node.threshold, values.th, time, smoothing);
	rampTo(node.ratio, values.ra, time, smoothing);
	node.knee.value = values.kn;
	node.attack.value = values.at / 1000;
	node.release.value = values.re / 1000;
};

const dubSettings = () => ({ ...DUB_DEFAULTS, ...(project.dub || {}) });
const masterSettings = () => ({ ...MASTER_DEFAULTS, ...(project.mst || {}) });
/** The master with these changes. If they change how it sounds, the loudness measured of it (`lufs`) is no longer its own. */
const masterWith = (changes) => {
	const now = masterSettings();
	const next = { ...now, ...changes };
	const sound = ({ lufs: _lufs, target: _target, ...rest }) => JSON.stringify(rest);
	if (sound(next) !== sound(now)) delete next.lufs;
	return next;
};
const BIG_KNOB_HZ = [0, 70, 100, 150, 250, 500, 1000, 2000, 3000, 5000, 7500]; // The steps of the big low-cut knob.

// A track's low cut: a step of the big knob, or a frequency in Hz.
const lowCutHz = (value) => (value >= 20 ? +value : BIG_KNOB_HZ[Math.round(value)] || 10);

/**
 * A low cut keeps the lift at its corner while it is turned. At rest it has none, as three in a row raised the bass, and
 * lies at 5 Hz: without the lift a filter turns the waves of the bass further, and from 5 Hz no more than it did from 10.
 */
const LOW_CUT_AT_REST_HZ = 5;
const turnLowCut = (filter, hz, time, smoothing) => {
	rampTo(filter.frequency, hz > 10 ? hz : LOW_CUT_AT_REST_HZ, time, smoothing);
	rampTo(filter.Q, hz > 10 ? 1 : FLAT_Q, time, smoothing);
};

const lowCutStep = (value) =>
	value >= 20
		? BIG_KNOB_HZ.reduce(
				(a, x, i) =>
					i && (!a || Math.abs(Math.log(x / value)) < Math.abs(Math.log(BIG_KNOB_HZ[a] / value))) ? i : a,
				0,
			)
		: value || 0;

const ECHO_TIMES = [
	[0.25, "1/16"],
	[0.5, "1/8"],
	[0.75, "付点8分"],
	[1, "1/4"],
	[1.5, "付点4分"],
	[2, "1/2"],
];

// Ends each ramp with a set value: an engine computes every sample of a parameter while a ramp is active.
const rampTo = (param, value, time, smoothing = 0.012) => {
	if (smoothing <= 0.001 && !time) {
		param.value = value;
		return;
	}
	param.cancelScheduledValues(time);
	param.setTargetAtTime(value, time, smoothing);
	param.setValueAtTime(value, time + smoothing * 9);
};

const springTanks = new Map();

function springTank(context, len = 1) {
	const sampleRate = context.sampleRate;
	if (!springTanks.has(sampleRate)) {
		let seed = 101;
		const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
		const length = Math.round(sampleRate * 2.6);
		const chs = [0, 1].map((side) => {
			const x = new Float32Array(length);
			for (let echo = 0; echo < 26; echo++) {
				const delay = (0.031 + side * 0.0023) * (echo + 1) + echo * 0.0011 * (side + 1);
				const amplitude = 0.8 * 0.8 ** echo * (echo % 2 ? -1 : 1);
				for (let i = 0, phase = 0, m = Math.round(sampleRate * 0.045); i < m; i++) {
					const progress = i / m;
					const frequency = 3600 * (1 - progress) ** 2 + 90;
					phase += (2 * Math.PI * frequency) / sampleRate;
					const position = Math.round(delay * sampleRate) + i;
					if (position < length) x[position] += amplitude * Math.sin(phase) * Math.sin(Math.PI * progress) * 0.32;
				}
			} // Each pass along the spring: high frequencies arrive first.
			let lowPassed = 0;
			for (let i = 0; i < length; i++) {
				lowPassed += 0.32 * (rnd() - lowPassed);
				x[i] += lowPassed * 0.12 * Math.exp((-i / sampleRate) * 2.4) * Math.min(1, (i / sampleRate) * 18);
			}
			return x;
		});
		springTanks.set(sampleRate, chs);
	}
	const buffer = context.createBuffer(2, springTanks.get(sampleRate)[0].length, sampleRate);
	springTanks.get(sampleRate).forEach((x, i) => {
		if (len !== 1) {
			const length = x.length;
			const decay = ((1 / len - 1) * 2.4) / sampleRate;
			x = x.map((value, j) => value * Math.exp(-j * decay) * Math.min(1, (length - j) / sampleRate / 0.4));
		}
		buffer.copyToChannel(x, i);
	});
	return buffer;
}

const TAPE_CURVE = (() => {
	const points = 2049;
	const curve = new Float32Array(points);
	for (let i = 0; i < points; i++) {
		const x = (i / (points - 1)) * 4 - 2;
		curve[i] = Math.tanh(x * 1.15) / 1.15;
	}
	return curve;
})();

function createDesk(context, dest, spring = true) {
	const createGain = (value = 1) => {
		const gain = context.createGain();
		gain.gain.value = value;
		return gain;
	};
	const createFilter = (type, freq, quality) => {
		const filter = context.createBiquadFilter();
		filter.type = type;
		filter.frequency.value = freq;
		if (quality) filter.Q.value = quality;
		return filter;
	};
	const nodes = {
		in: createGain(),
		big: createFilter("highpass", LOW_CUT_AT_REST_HZ, FLAT_Q),
		big2: createFilter("highpass", LOW_CUT_AT_REST_HZ, FLAT_Q),
		echoIn: createGain(),
		eh: createFilter("highpass", 150, FLAT_Q),
		pre: createGain(0.5),
		sat: context.createWaveShaper(),
		post: createGain(1),
		delay: context.createDelay(6),
		el: createFilter("lowpass", 3200, FLAT_Q),
		fb: createGain(0),
		eret: createGain(),
		revIn: createGain(),
		rh: createFilter("highpass", 180),
		rv: context.createConvolver(),
		rret: createGain(),
		lfo: context.createOscillator(),
		depth: createGain(0),
		glue: context.createDynamicsCompressor(),
		low: createFilter("lowshelf", 110),
		mid: createFilter("peaking", 240, 0.9),
		high: createFilter("highshelf", 5200),
		ls: createGain(),
		rs: createGain(),
		lr: createGain(0),
		rl: createGain(0),
		sp: context.createChannelSplitter(2),
		mg: context.createChannelMerger(2),
		out: createGain(),
		sir: context.createOscillator(),
		sirL: context.createOscillator(),
		sirD: createGain(260),
		sirF: createFilter("lowpass", 2600),
		sirG: createGain(0),
	};
	nodes.sir.type = "square";
	nodes.sir.frequency.value = 720;
	nodes.sirL.type = "triangle";
	nodes.sirL.frequency.value = 3.2;
	nodes.sirL.connect(nodes.sirD).connect(nodes.sir.frequency);
	nodes.sir.connect(nodes.sirF).connect(nodes.sirG);
	nodes.sirG.connect(nodes.echoIn);
	nodes.sirG.connect(nodes.big);
	nodes.sat.curve = TAPE_CURVE;
	nodes.rv.buffer = springTank(context, (nodes.slen = dubSettings().slen));
	nodes.lfo.frequency.value = 0.55;
	nodes.lfo.connect(nodes.depth).connect(nodes.delay.delayTime);
	nodes.lfo.start();
	nodes.echoIn
		.connect(nodes.eh)
		.connect(nodes.pre)
		.connect(nodes.sat)
		.connect(nodes.post)
		.connect(nodes.delay)
		.connect(nodes.el);
	nodes.el.connect(nodes.fb).connect(nodes.eh);
	nodes.el.connect(nodes.eret).connect(nodes.big);
	if (spring) nodes.revIn.connect(nodes.rh).connect(nodes.rv).connect(nodes.rret).connect(nodes.big);
	nodes.in
		.connect(nodes.big)
		.connect(nodes.big2)
		.connect(nodes.glue)
		.connect(nodes.low)
		.connect(nodes.mid)
		.connect(nodes.high)
		.connect(nodes.sp);
	nodes.sp.connect(nodes.ls, 0);
	nodes.sp.connect(nodes.lr, 0);
	nodes.sp.connect(nodes.rs, 1);
	nodes.sp.connect(nodes.rl, 1);
	nodes.ls.connect(nodes.mg, 0, 0);
	nodes.rl.connect(nodes.mg, 0, 0);
	nodes.rs.connect(nodes.mg, 0, 1);
	nodes.lr.connect(nodes.mg, 0, 1);
	nodes.mg.connect(nodes.out).connect(dest);
	nodes.set = (time = context.currentTime, smoothing = 0.02, dub = dubSettings(), master = masterSettings()) => {
		rampTo(nodes.eh.frequency, dub.lc, time, smoothing);
		rampTo(nodes.pre.gain, dub.drv, time, smoothing);
		rampTo(nodes.post.gain, 0.5 / dub.drv, time, smoothing);
		rampTo(nodes.lfo.frequency, dub.rate, time, smoothing);
		rampTo(nodes.rh.frequency, dub.slc, time, smoothing);
		if (dub.slen !== nodes.slen) nodes.rv.buffer = springTank(context, (nodes.slen = dub.slen));
		nodes.sir.type = dub.sirW;
		rampTo(nodes.sir.frequency, dub.sirF, time, smoothing);
		rampTo(nodes.sirL.frequency, dub.sirR, time, smoothing);
		rampTo(nodes.sirD.gain, Math.min(dub.sirD, dub.sirF * 0.95), time, smoothing);
		nodes.sirV = dub.sirV;
		rampTo(nodes.delay.delayTime, Math.min(5.8, dub.time * secondsPerBeat()), time, smoothing * 2);
		{
			const rest = context === audioCtx && !daw.playing && !dubState.held.has("fb") && dub.fb > IDLE_FEEDBACK;
			rampTo(
				nodes.fb.gain,
				(rest ? IDLE_FEEDBACK : dub.fb) * 2.02,
				time,
				rest ? Math.max(smoothing, 0.4) : smoothing,
			);
		}
		rampTo(nodes.el.frequency, 700 * 12 ** dub.tone, time, smoothing);
		rampTo(nodes.depth.gain, dub.wow * 0.0032, time, smoothing);
		rampTo(nodes.eret.gain, dub.ret * 1.6, time, smoothing);
		rampTo(nodes.rret.gain, dub.tank * 1.5, time, smoothing);
		nodes.turn(dub.big, time);
		nodes.master(master, time, smoothing);
	};
	nodes.turn = (step, time) => {
		const cutoff = BIG_KNOB_HZ[clamp(Math.round(step), 0, BIG_KNOB_HZ.length - 1)] || 10;
		turnLowCut(nodes.big, cutoff, time, 0.008);
		turnLowCut(nodes.big2, cutoff, time, 0.008);
	};
	nodes.master = (master, time, smoothing = 0.02) => {
		const on = !!master.on;
		const width = on ? 1 + master.width : 1;
		applyCompressor(nodes.glue, on ? glueCompressorOf(master) : glueCompressorOf({ glue: 0 }), time, smoothing);
		rampTo(nodes.low.frequency, master.lowF, time, smoothing);
		rampTo(nodes.mid.frequency, master.midF, time, smoothing);
		rampTo(nodes.mid.Q, master.midQ, time, smoothing);
		rampTo(nodes.high.frequency, master.highF, time, smoothing);
		rampTo(nodes.low.gain, on ? master.low : 0, time, smoothing);
		rampTo(nodes.mid.gain, on ? master.mid : 0, time, smoothing);
		rampTo(nodes.high.gain, on ? master.high : 0, time, smoothing);
		for (const [param, value] of [
			[nodes.ls, (1 + width) / 2],
			[nodes.rs, (1 + width) / 2],
			[nodes.lr, (1 - width) / 2],
			[nodes.rl, (1 - width) / 2],
		])
			rampTo(param.gain, value, time, smoothing);
	};
	// A hit on the spring reverb.
	nodes.slap = (time) => {
		const source = context.createBufferSource();
		const buffer = context.createBuffer(1, Math.round(context.sampleRate * 0.05), context.sampleRate);
		const x = buffer.getChannelData(0);
		let seed = 7;
		for (let i = 0; i < x.length; i++) {
			seed = (seed * 16807) % 2147483647;
			x[i] = ((seed / 2147483647) * 2 - 1) * (1 - i / x.length) ** 2 * 1.6;
		}
		source.buffer = buffer;
		const burstGain = createGain(1);
		source.connect(burstGain);
		burstGain.connect(nodes.revIn);
		burstGain.connect(nodes.echoIn);
		source.start(time);
	};
	return nodes;
}

// One track's channel strip: low cut, three-band EQ, compressor, mute gate, fader, pan, and two post-fader sends.
function createChannelStrip(context, track, desk, idle = 0) {
	const createGain = (value) => {
		const band = context.createGain();
		if (value != null) band.gain.value = value;
		return band;
	};
	const createFilter = (type, freq, quality) => {
		const band = context.createBiquadFilter();
		band.type = type;
		band.frequency.value = freq;
		if (quality) band.Q.value = quality;
		return band;
	};
	const nodes = {
		in: createFilter("highpass", LOW_CUT_AT_REST_HZ, FLAT_Q),
		lo: createFilter("lowshelf", 160),
		md: createFilter("peaking", 900, 0.7),
		hi: createFilter("highshelf", 4200),
		lp: createFilter("lowpass", context.sampleRate / 2, -3.01),
		tr: createGain(1),
		mk: createGain(1),
		au: createGain(1),
		cp: idle && !track.cp && !track.c ? context.createDelay(1) : context.createDynamicsCompressor(),
		v: createGain(0),
		gate: createGain(1),
		p: context.createStereoPanner(),
		es: createGain(0),
		rs: createGain(0),
		thr: createGain(0),
		spl: createGain(0),
	};
	if (nodes.cp.delayTime) nodes.cp.delayTime.value = idle; // An unused compressor costs as much as a used one. Offline, a delay of the same length replaces it.
	let last = nodes.in.connect(nodes.tr);
	for (const [band, on] of [
		[nodes.lo, track.lo],
		[nodes.md, track.md],
		[nodes.hi, track.hi],
		[nodes.lp, (track.lp || 20000) < 20000 || track.auto?.lp?.length],
	])
		if (!idle || on) last = last.connect(band); // Offline, flat EQ bands are left out.
	last.connect(nodes.cp).connect(nodes.mk).connect(nodes.au).connect(nodes.v);
	nodes.v.connect(nodes.gate).connect(nodes.p).connect(desk.in);
	nodes.p.connect(nodes.es).connect(desk.echoIn);
	nodes.p.connect(nodes.rs).connect(desk.revIn);
	nodes.v.connect(nodes.thr).connect(desk.echoIn);
	nodes.v.connect(nodes.spl).connect(desk.revIn); // Throws are taken before the mute gate, so a dropped track still feeds the echo.
	nodes.set = (changed, allTracks, time = context.currentTime, smoothing = 0.012) => {
		rampTo(nodes.v.gain, trackGain(changed, allTracks), time, smoothing);
		// A volume line that was taken away must not leave the level it had last.
		if (!changed.auto?.vol?.length) rampTo(nodes.au.gain, 1, time, smoothing);
		if (!changed.auto?.pan?.length) rampTo(nodes.p.pan, changed.pan || 0, time, smoothing);
		rampTo(nodes.lo.gain, changed.lo || 0, time, smoothing);
		rampTo(nodes.md.gain, changed.md || 0, time, smoothing);
		rampTo(nodes.hi.gain, changed.hi || 0, time, smoothing);
		rampTo(nodes.tr.gain, 10 ** ((changed.tr || 0) / 20), time, smoothing);
		rampTo(nodes.lo.frequency, changed.loF || 160, time, smoothing);
		rampTo(nodes.md.frequency, changed.mdF || 900, time, smoothing);
		rampTo(nodes.md.Q, changed.mdQ || 0.7, time, smoothing);
		rampTo(nodes.hi.frequency, changed.hiF || 4200, time, smoothing);
		if (!changed.auto?.lp?.length)
			rampTo(
				nodes.lp.frequency,
				(changed.lp || 20000) >= 20000 ? context.sampleRate / 2 : changed.lp,
				time,
				smoothing,
			);
		const compressor = compressorOf(changed);
		rampTo(nodes.mk.gain, 10 ** (compressor.mk / 20), time, smoothing);
		if (nodes.cp.threshold) applyCompressor(nodes.cp, compressor, time, smoothing);
		if (!changed.auto?.es?.length) rampTo(nodes.es.gain, changed.es || 0, time, smoothing);
		rampTo(nodes.rs.gain, changed.rs || 0, time, smoothing);
		turnLowCut(nodes.in, lowCutHz(changed.hp || 0), time, smoothing);
	};
	nodes.set(track, [], 0, 0.0001);
	return nodes;
}
