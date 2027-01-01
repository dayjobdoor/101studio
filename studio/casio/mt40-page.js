// The page of the Casiotone MT-40, under "gear": an instrument to play as the real one is played, and the way of the real one
// into the studio. Its panel follows photographs of a real one and Casio's flier of 1981: every switch is where it is there and
// does what it does there. What is written of how it behaves is from weltenschule.de/TableHooters (Casio MT-30, MT-40).

const MT40_TEMPO = [40, 220];
/** Ticks to a beat: steps of two, three and four to a beat fall on whole ones. */
const MT40_TICKS = 12;
const MT40_VOICES = 8;
/** While a tone is chosen it is heard only from a key held longer than this. */
const MT40_HINT = 200;
const MT40_MEMORY = [0, 5, 9, 19];
/** The tones in its four memories when it is switched on, as they are in the instrument. */
const mt40 = {
	view: "sim",
	power: true,
	/** -1: no tone at all, as the black keys choose. */
	memory: [...MT40_MEMORY],
	slot: 0,
	setting: false,
	sustain: false,
	vibrato: false,
	/** What people add with a switch or a pedal inside: its chip knows these, the panel does not. */
	mods: { mild: false, fast: false, low: false, pedal: false },
	/** Keys let go while the pedal is down. */
	kept: new Set(),
	volume: 0.8,
	drumVolume: 0.8,
	/** The trimmer on its back, in cents. How far the real one goes was not measured. */
	pitch: 0,
	/** "line", as measured, or "speaker"; `drive` and the two effects are added to either. */
	output: "line",
	drive: false,
	dubEcho: 0,
	dubSpring: 0,
	rhythm: "rock",
	bpm: MT40_RHYTHMS.rock.bpm,
	/** Whether the bass plays by itself: always, or because a bass key began this rhythm; and the key it plays in. */
	auto: false,
	synchro: false,
	root: 36,
	/** "stopped", "armed" (starts with the next bass key) or "running". */
	state: "stopped",
	tick: 0,
	nextAt: 0,
	/** Which of the two fills plays, "kick" or "snare", and whether its button is held. */
	fill: null,
	fillHeld: false,
	lastFill: "snare",
	voices: new Map(),
	bassKeys: new Map(),
	typed: new Map(),
	/** What the rhythm sounds and when, for the lights: {at, bass, beat}. */
	shown: [],
	out: null,
	/** Waits for the lowest key of a real one, to know how high it counts. */
	learns: false,
};
const MT40_WHITES = Array.from({ length: MT40_KEYS[1] - MT40_KEYS[0] + 1 }, (_, i) => MT40_KEYS[0] + i).filter(
	(midi) => !isBlackKey(midi),
);
const MT40_TYPED_BASS = [
	"Digit1",
	"Digit2",
	"Digit3",
	"Digit4",
	"Digit5",
	"Digit6",
	"Digit7",
	"Digit8",
	"Digit9",
	"Digit0",
];
const isMt40Shown = () => currentPage === "gear" && gearView.view === "mt40";
const mt40Tone = () => mt40.memory[mt40.slot];
const isMt40BassAuto = () => mt40.auto || mt40.synchro;

/** How hard the added drive pushes into its curve. */
const MT40_DRIVE = 1.18;
/**
 * The way out. "line" passes on what was measured of a real one (`mt40.js`), untouched. Everything else is seasoning that a
 * person adds, set by ear and measured of nothing: `drive`, the small loudspeaker, the echo and the spring.
 */
function mt40Out() {
	ensureAudio();
	if (mt40.out?.context !== audioCtx) {
		const ctx = audioCtx;
		const main = newGain(mt40.volume);
		const drums = newGain(mt40.drumVolume);
		const clean = newGain(1);
		const driven = newGain(0);
		const played = newGain(1);
		const line = newGain(1);
		const speaker = newGain(0);
		const sum = newGain(1);
		const filter = (type, hertz, more = {}) => {
			const node = ctx.createBiquadFilter();
			node.type = type;
			node.frequency.value = hertz;
			for (const [name, value] of Object.entries(more)) node[name].value = value;
			return node;
		};
		const curve = ctx.createWaveShaper();
		// What is soft comes out as loud as it went in: only the loud is rounded.
		curve.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * MT40_DRIVE) / MT40_DRIVE);
		curve.oversample = "2x";
		// The sound of a loudspeaker 10 cm wide in a box of plastic, by ear.
		const small = [
			filter("highpass", 210, { Q: FLAT_Q }),
			filter("peaking", 380, { Q: 1.4, gain: 3.2 }),
			filter("peaking", 1450, { Q: 1.1, gain: 4.4 }),
			filter("lowpass", 5200, { Q: FLAT_Q }),
		];

		const echoSend = newGain(0);
		const delay = ctx.createDelay(2);
		const echoFb = newGain(0.48);
		// Flat up to their corners: with a peak there, each round of the echo would make it louder.
		const echoLp = filter("lowpass", 2100, { Q: FLAT_Q });
		const echoHp = filter("highpass", 240, { Q: FLAT_Q });

		const springSend = newGain(0);
		const spring = ctx.createConvolver();
		const sLen = Math.round(ctx.sampleRate * 1.65);
		const ir = ctx.createBuffer(2, sLen, ctx.sampleRate);
		for (let ch = 0; ch < 2; ch++) {
			const data = ir.getChannelData(ch);
			let lpState = 0;
			for (let i = 0; i < sLen; i++) {
				const t = i / ctx.sampleRate;
				const chirp = Math.sin(2 * Math.PI * (900 - 450 * Math.min(1, t * 4)) * t) * Math.exp(-t * 18) * 0.35;
				const noise = (Math.random() * 2 - 1) * Math.exp(-t * 3.8);
				lpState += 0.28 * (noise - lpState);
				data[i] = (lpState + chirp) * (ch ? 0.94 : 1);
			}
		}
		spring.buffer = ir;

		const dest = sourceInput("daw");
		drums.connect(main);
		main.connect(clean).connect(played);
		main.connect(curve).connect(driven).connect(played);
		played.connect(line).connect(sum);
		small
			.reduce((from, to) => from.connect(to), played)
			.connect(speaker)
			.connect(sum);
		sum.connect(dest);
		sum.connect(echoSend).connect(delay).connect(echoLp).connect(echoHp).connect(dest);
		echoHp.connect(echoFb).connect(delay);
		sum.connect(springSend).connect(spring).connect(dest);

		mt40.out = { context: ctx, main, drums, clean, driven, line, speaker, echoSend, delay, springSend, sum };
		for (const [param, value] of mt40Stage()) param.value = value;
	}
	return mt40.out;
}

/** Each setting of the way out, and what it is now. */
const mt40Stage = () => {
	const { clean, driven, line, speaker, echoSend, delay, springSend } = mt40.out;
	return [
		[clean.gain, +!mt40.drive],
		[driven.gain, +mt40.drive],
		[line.gain, +(mt40.output === "line")],
		[speaker.gain, +(mt40.output === "speaker")],
		[echoSend.gain, mt40.dubEcho * 0.65],
		[delay.delayTime, clamp((60 / mt40.bpm) * 0.75, 0.14, 1.5)],
		[springSend.gain, mt40.dubSpring * 0.65],
	];
};
function applyMt40Stage() {
	if (!mt40.out) return;
	for (const [param, value] of mt40Stage()) glideTo(param, value, 0.02);
}

/** What sounds goes along, as with the trimmer of the real one; the rhythm's bass from its next tone. */
function setMt40Pitch(cents) {
	mt40.pitch = cents;
	for (const voice of [...mt40.voices.values(), ...mt40.bassKeys.values()]) voice?.tune(cents);
	paintMt40();
}

// MARK: keys

function pressMt40(midi) {
	if (!mt40.power || midi < MT40_KEYS[0] || midi > MT40_KEYS[1]) return;
	// The white keys choose the tone, from the left; the black ones choose none, and the memory falls silent.
	if (mt40.setting) chooseMt40Tone(MT40_WHITES.indexOf(midi));
	const { main } = mt40Out();
	mt40.kept.delete(midi);
	mt40.voices.get(midi)?.stop(now());
	mt40.voices.delete(midi);
	// It has eight voices: a ninth key takes that of the first.
	if (mt40.voices.size >= MT40_VOICES) releaseMt40(mt40.voices.keys().next().value, true);
	const { mild, fast, low } = mt40.mods;
	const start = () =>
		mt40Tone() < 0
			? null
			: startMt40Voice(audioCtx, main, {
					sound: `mt40-${mt40Tone() + 1}`,
					midi: low ? midi - 12 : midi,
					when: now(),
					sustain: mt40.sustain,
					vibrato: mt40.vibrato && { deep: mild ? 0.5 : 1, fast: fast ? 1.6 : 1 },
					cents: mt40.pitch,
				});
	if (mt40.setting) {
		let voice = null;
		const timer = setTimeout(() => (voice = start()), MT40_HINT);
		mt40.voices.set(midi, {
			stop: (at) => {
				clearTimeout(timer);
				voice?.stop(at);
			},
			tune: (cents) => voice?.tune(cents),
		});
	} else mt40.voices.set(midi, start());
	paintMt40();
}
function releaseMt40(midi, isForced = false) {
	if (mt40.mods.pedal && !isForced) {
		if (mt40.voices.has(midi)) mt40.kept.add(midi);
		return;
	}
	mt40.kept.delete(midi);
	mt40.voices.get(midi)?.stop(now());
	mt40.voices.delete(midi);
	paintMt40();
}

/** A button of the bass: a tone of its own, or the key of the bass that plays by itself. */
function pressMt40Bass(midi) {
	if (!mt40.power || midi < MT40_BASS_KEYS[0] || midi > MT40_BASS_KEYS[1] || mt40.bassKeys.has(midi)) return;
	mt40.root = midi;
	if (mt40.state === "armed") {
		startMt40Rhythm();
		mt40.synchro = true;
	}
	const plays = mt40.state === "running" && isMt40BassAuto();
	const { drums } = mt40Out();
	// The instrument has one bass voice: the new tone takes it.
	for (const voice of mt40.bassKeys.values()) voice?.stop(now());
	mt40.bassKeys.set(
		midi,
		plays ? null : startMt40Voice(audioCtx, drums, { sound: "mt40-bass", midi, when: now(), cents: mt40.pitch }),
	);
	paintMt40();
}
function releaseMt40Bass(midi) {
	mt40.bassKeys.get(midi)?.stop(now());
	mt40.bassKeys.delete(midi);
	paintMt40();
}
function releaseMt40Keys() {
	for (const midi of [...mt40.voices.keys()]) releaseMt40(midi, true);
	for (const midi of [...mt40.bassKeys.keys()]) releaseMt40Bass(midi);
	mt40.typed.clear();
	mt40.fillHeld = false;
}
addEventListener("blur", () => {
	releaseMt40Fill();
	if (mt40.voices.size || mt40.bassKeys.size || mt40.typed.size) releaseMt40Keys();
});

function chooseMt40Tone(tone) {
	mt40.memory[mt40.slot] = tone;
	paintMt40();
}

// MARK: the rhythm

function startMt40Rhythm() {
	if (!mt40.power) return;
	mt40Out();
	mt40.state = "running";
	mt40.synchro = false;
	mt40.tick = 0;
	mt40.fill = null;
	mt40.shown = [];
	mt40.nextAt = now() + 0.03;
	followMt40Rhythm();
	paintMt40();
}
function stopMt40Rhythm() {
	mt40.state = "stopped";
	mt40.synchro = false;
	mt40.fill = null;
	mt40.shown = [];
	paintMt40();
}
/** Leaves nothing sounding behind when the page is left. */
function stopMt40() {
	if (mt40.state !== "stopped") stopMt40Rhythm();
	if (mt40.voices.size || mt40.bassKeys.size) releaseMt40Keys();
	mt40.learns = false;
}

/** What the rhythm does at `tick`: strokes, a tone of the bass or null, and whether a beat begins. */
function mt40Tick(tick) {
	const rhythm = MT40_RHYTHMS[mt40.rhythm];
	const bar = rhythm.beats * MT40_TICKS;
	if (tick % bar === 0 && !mt40.fillHeld) mt40.fill = null;
	const beat = tick % MT40_TICKS === 0;
	if (mt40.fill) {
		const every = mt40.fill === "kick" ? MT40_TICKS / 2 : MT40_TICKS / 4;
		return { drums: tick % every ? [] : [mt40.fill], bass: null, beat };
	}
	const size = MT40_TICKS / rhythm.div;
	if (tick % size) return { drums: [], bass: null, beat };
	// While a bass key is held the first bar comes again; let go, the second answers it.
	const steps = mt40Steps(rhythm);
	const step = (tick / size) % (mt40.bassKeys.size && isMt40BassAuto() ? steps / 2 : steps);
	return { ...mt40Step(rhythm, step), beat };
}

/** Queues what sounds until a little ahead of the clock; further ahead while the page is hidden, where timers are slow. */
function followMt40Rhythm() {
	if (mt40.state !== "running" || !audioCtx) return;
	const { drums } = mt40Out();
	const until = now() + (document.hidden ? 1.3 : 0.12);
	// After the machine slept, the rhythm goes on from now instead of making up for what it missed.
	if (mt40.nextAt < now() - 0.2) mt40.nextAt = now() + 0.03;
	const { short } = MT40_RHYTHMS[mt40.rhythm];
	while (mt40.nextAt < until) {
		const { drums: struck, bass, beat } = mt40Tick(mt40.tick);
		for (const kind of struck) strikeMt40Drum(audioCtx, drums, kind, mt40.nextAt);
		const midi = isMt40BassAuto() && bass !== null ? mt40.root + bass : null;
		if (midi !== null)
			startMt40Voice(audioCtx, drums, {
				sound: short ? "mt40-bass-short" : "mt40-bass-long",
				midi,
				when: mt40.nextAt,
				cents: mt40.pitch,
			});
		if (beat || midi !== null) mt40.shown.push({ at: mt40.nextAt, midi, beat });
		mt40.tick++;
		mt40.nextAt += 60 / mt40.bpm / MT40_TICKS;
	}
	lastActiveAt = performance.now();
}
setInterval(followMt40Rhythm, 25);
setInterval(() => {
	if (audioCtx && isMt40Shown() && !document.hidden) lastActiveAt = performance.now();
}, 5000);

/** The button "synchro / fill-in": waits for a bass key, or while the rhythm runs breaks it up until the bar ends. */
function pressMt40Fill() {
	if (!mt40.power) return;
	if (mt40.state === "stopped") mt40.state = "armed";
	else if (mt40.state === "armed") mt40.state = "stopped";
	else {
		mt40.fillHeld = true;
		mt40.lastFill = mt40.lastFill === "kick" ? "snare" : "kick";
		mt40.fill = mt40.lastFill;
	}
	paintMt40();
}
const releaseMt40Fill = () => {
	mt40.fillHeld = false;
};

function chooseMt40Rhythm(name) {
	// The beat goes on. Where the bars have as many beats, so does the bar; else a new one begins with this beat.
	if (MT40_RHYTHMS[name].beats !== MT40_RHYTHMS[mt40.rhythm].beats) mt40.tick %= MT40_TICKS;
	mt40.rhythm = name;
	paintMt40();
}
function setMt40Tempo(bpm) {
	mt40.bpm = clamp(Math.round(bpm), ...MT40_TEMPO);
	applyMt40Stage();
	paintMt40();
}
const toggleMt40Rhythm = () => (mt40.state === "running" ? stopMt40Rhythm() : startMt40Rhythm());

/** Off, it forgets: its memories are as they were built when it is switched on. */
function switchMt40(on) {
	if (on === mt40.power) return;
	if (!on) stopMt40();
	mt40.power = on;
	if (on) Object.assign(mt40, { memory: [...MT40_MEMORY], lastFill: "snare", auto: false });
	paintMt40();
}

/** The rock rhythm, slowed down, with its bass on D. */
const playMt40Dancehall = () => playMt40Preset({ rhythm: "rock", bpm: 84, root: 38 });

function playMt40Preset({ rhythm, bpm, root, tone = null, sustain = false, echo = 0, spring = 0, pitch = 0 }) {
	switchMt40(true);
	mt40.rhythm = rhythm;
	mt40.auto = true;
	mt40.root = root;
	mt40.sustain = sustain;
	setMt40Pitch(pitch);
	mt40.dubEcho = echo;
	mt40.dubSpring = spring;
	if (tone !== null) chooseMt40Tone(tone);
	setMt40Tempo(bpm);
	startMt40Rhythm();
}

// MARK: into the DAW

/** Lays the rhythm and its bass on two tracks as notes one can change, eight bars long (twelve of a waltz). */
async function layMt40Rhythm() {
	const rhythm = MT40_RHYTHMS[mt40.rhythm];
	const { drums, bass, steps } = mt40Notes(mt40.rhythm, mt40.root);
	// A clip's loop is whole bars of four beats: two rounds of a waltz are three of them.
	const rounds = steps % 16 ? 2 : 1;
	const twice = (notes) =>
		Array.from({ length: rounds }, (_, i) =>
			notes.map(([at, ...note]) => [+(at + i * steps).toFixed(4), ...note]),
		).flat();
	const bars = (steps * rounds) / 16;
	const len = rhythm.beats * (rhythm.beats === 3 ? 12 : 8);
	const isFree = !clips().length;
	const changes = isFree ? { bpm: clamp(mt40.bpm, 60, 200) } : {};
	const at = isFree ? 0 : Math.max(0, snapToGrid(daw.pos, 4));
	const lay = (name, sound, notes, i) => {
		const [trackId, track] = createTrack(name, tracks().length + i);
		const clipId = createId();
		changes["trk:" + trackId] = { ...track, ord: track.ord + i };
		changes["clip:" + clipId] = {
			trk: trackId,
			at,
			len,
			off: 0,
			name,
			src: { t: "notes", sound, bars, notes: twice(notes) },
		};
		return clipId;
	};
	lay("キーボード ドラム", "mt40-drums", drums, 0);
	daw.sel = lay("キーボード ベース", rhythm.short ? "mt40-bass-short" : "mt40-bass-long", bass, 1);
	daw.oct = 24;
	stopMt40Rhythm();
	if (!(await commit(changes, true, "キーボードの伴奏を置く"))) return;
	showPage("daw");
	showToast(
		isFree
			? `キーボードの伴奏を置きました。${changes.bpm} BPM です。`
			: "キーボードの伴奏を、曲のテンポのまま置きました。",
		false,
		["戻す", undoChange],
	);
}

/** Opens the DAW's keyboard with the tone chosen here, where what is played can be recorded. */
function playMt40InDaw() {
	if (mt40Tone() < 0) {
		showToast("この記憶には音色がありません。SET にして、白鍵で選んでください。", true);
		return;
	}
	daw.sel = null;
	keyState.sound = `mt40-${mt40Tone() + 1}`;
	daw.view = "edit";
	daw.keys = true;
	showPage("daw");
	renderDaw();
}

// MARK: drawing

const mt40Button = (words, onclick, extra = {}) => el("button", { textContent: words, onclick, ...extra });
const mt40Named = (node, key, value) => {
	node.dataset[key] = value;
	return node;
};

function mt40Knob(label, name, range, format, put) {
	const input = el("input", {
		type: "range",
		min: range[0],
		max: range[1],
		step: range[2],
		value: mt40[name],
		ariaLabel: label,
	});
	input.oninput = () => put(+input.value);
	const knob = createKnob(input, label, format);
	knob.dataset.mt = name;
	return knob;
}
const setMt40Volume = (name, bus) => (value) => {
	mt40[name] = value;
	if (mt40.out) glideTo(mt40.out[bus].gain, value);
};

/** A slide switch of several places: the words printed above are what one presses, and the knob can be dragged. */
function mt40Slide({ name, label, options, pick, className = "" }) {
	const track = mt40Named(el("div", { className: "mtslot" }, el("i")), "mt", name);
	track.style.setProperty("--n", options.length);
	const pickAt = ({ clientX }) => {
		const { left, width } = track.getBoundingClientRect();
		if (width) pick(clamp(Math.floor(((clientX - left) / width) * options.length), 0, options.length - 1));
	};
	track.onpointerdown = (event) => {
		if (event.button) return;
		event.preventDefault();
		track.setPointerCapture?.(event.pointerId);
		pickAt(event);
		track.onpointermove = pickAt;
	};
	track.onpointerup = track.onlostpointercapture = track.onpointercancel = () => (track.onpointermove = null);
	return el(
		"div",
		{ className: `mtslide ${className}`, role: "group", ariaLabel: label },
		el("div", { className: "mtplaces" }, ...options),
		track,
		el("small", { textContent: label }),
	);
}
/** A slide switch of two places. */
function mt40Switch(name, label, [off, on], title, className = "", press = null) {
	const button = mt40Named(
		mt40Button(
			"",
			press ??
				(() => {
					mt40[name] = !mt40[name];
					paintMt40();
				}),
			{ className: "mtslot two", ariaLabel: `${label}: ${on}`, title },
		),
		"mt",
		name,
	);
	button.append(el("i"));
	return el(
		"div",
		{ className: `mtslide ${className}` },
		el(
			"div",
			{ className: "mtplaces", ariaHidden: "true" },
			el("span", { textContent: off }),
			el("span", { textContent: on }),
		),
		button,
		el("small", { textContent: label }),
	);
}

function mt40Panel() {
	const fill = mt40Named(
		el("button", {
			className: "mtpush red",
			ariaLabel: "SYNCHRO / FILL-IN",
			title: "止まっているとき: 次に押すベースで始める。動いているとき: 小節の終わりまでフィルイン",
		}),
		"mt",
		"fill",
	);
	fill.onpointerdown = (event) => {
		if (!event.button) pressMt40Fill();
	};
	fill.onpointerup = fill.onpointerleave = fill.onpointercancel = releaseMt40Fill;
	// A key press on the button has no pointer.
	fill.onclick = (event) => {
		if (event.detail) return;
		pressMt40Fill();
		releaseMt40Fill();
	};
	const section = (name, ...parts) =>
		el(
			"section",
			{ className: `mtpart ${name}` },
			el("div", { className: "mtcontrols" }, ...parts),
			el("h4", { textContent: name }),
		);
	return el(
		"div",
		{ className: "mtcase" },
		el("div", { className: "mtgrille", ariaHidden: "true" }),
		el(
			"div",
			{ className: "mtpanel" },
			section("volume", mt40Knob("volume", "volume", [0, 1, 0.01], percent, setMt40Volume("volume", "main"))),
			section(
				"rhythm",
				mt40Knob(
					"tempo",
					"bpm",
					[...MT40_TEMPO, 1],
					(value) => `${Math.round(value)}`,
					(value) => {
						mt40.bpm = value;
						applyMt40Stage();
						paintMt40();
					},
				),
				mt40Knob("rhythm / bass volume", "drumVolume", [0, 1, 0.01], percent, setMt40Volume("drumVolume", "drums")),
				el(
					"div",
					{ className: "mtpushes" },
					mt40Named(el("i", { className: "mtlamp" }), "mt", "lamp"),
					el("label", {}, fill, el("small", { textContent: "synchro / fill-in" })),
					el(
						"label",
						{},
						mt40Named(
							mt40Button("", toggleMt40Rhythm, {
								className: "mtpush grey",
								ariaLabel: "START / STOP",
								title: "リズムを始める、止める（Space）",
							}),
							"mt",
							"run",
						),
						el("small", { textContent: "start / stop" }),
					),
				),
				mt40Slide({
					name: "rhythm",
					label: "rhythm",
					className: "red six",
					options: Object.keys(MT40_RHYTHMS).map((name) =>
						mt40Named(
							mt40Button(name, () => chooseMt40Rhythm(name)),
							"rhythm",
							name,
						),
					),
					pick: (at) => chooseMt40Rhythm(Object.keys(MT40_RHYTHMS)[at]),
				}),
			),
			section(
				"tone",
				mt40Slide({
					name: "memory",
					label: "tone memory",
					className: "blue",
					options: [0, 1, 2, 3].map((slot) =>
						mt40Named(
							mt40Button(String(slot + 1), () => chooseMt40Memory(slot), {
								ariaLabel: `音色の記憶 ${slot + 1}`,
								title: "音色の記憶。4つまで入れて、弾きながら切り替えられます",
							}),
							"slot",
							slot,
						),
					),
					pick: chooseMt40Memory,
				}),
				mt40Switch(
					"setting",
					"mode",
					["play", "set"],
					"set にして白鍵を押すと、左から順に22の音色を選べます。黒鍵は無音です。play に戻すと弾けます",
					"blue",
				),
			),
			section(
				"effect",
				mt40Switch(
					"sustain",
					"sustain",
					["off", "on"],
					"鍵盤を離しても、しばらく鳴らす（長さは見当です）",
					"brown",
				),
				mt40Switch("vibrato", "vibrato", ["off", "on"], "音をゆらす（深さと速さは見当です）", "brown"),
			),
			section(
				"power",
				el("i", { className: "mtlamp power" }),
				mt40Switch(
					"power",
					"power",
					["off", "on"],
					"切ると音が止まり、入れ直すと音色の記憶が元に戻ります",
					"black",
					() => switchMt40(!mt40.power),
				),
			),
			el(
				"div",
				{ className: "mtnames", ariaHidden: "true" },
				...MT40_NAMES.map((name, i) =>
					el("span", {}, el("b", { textContent: String(i + 1) }), el("i", { textContent: name })),
				),
			),
		),
		el(
			"div",
			{ className: "mtbass" },
			el("b", { className: "mtname" }, "101 ", el("i", { textContent: "KEYBOARD" })),
			keyRow({
				className: "mtkeys low",
				range: MT40_BASS_KEYS,
				press: pressMt40Bass,
				release: releaseMt40Bass,
				label: "ベースのボタン",
			}),
			el("small", { textContent: "bass" }),
		),
		keyRow({ className: "mtkeys high", range: MT40_KEYS, press: pressMt40, release: releaseMt40, label: "鍵盤" }),
	);
}
function chooseMt40Memory(slot) {
	mt40.slot = slot;
	paintMt40();
}
/** The switches some owners add. */
function toggleMt40Mod(name) {
	mt40.mods[name] = !mt40.mods[name];
	if (name === "pedal" && !mt40.mods.pedal) for (const midi of [...mt40.kept]) releaseMt40(midi, true);
	paintMt40();
}

const mt40Simulator = () => [
	mt40Panel(),
	el(
		"div",
		{ className: "panel mttools" },
		el(
			"div",
			{ className: "bar" },
			mt40Named(
				mt40Button("ダンスホール", playMt40Dancehall, {
					className: "hot",
					title: "ROCK のリズムを 84 BPM に落とし、ベースをレ（D）で鳴らす",
				}),
				"mt",
				"dancehall",
			),
			mt40Button(
				"ダブ・スロー",
				() => playMt40Preset({ rhythm: "rock", bpm: 74, root: 38, tone: 7, echo: 0.45, spring: 0.3, pitch: -15 }),
				{ title: "74 BPM の重いダブ。テープエコーとスプリングリバーブ付き" },
			),
			mt40Button(
				"ラヴァーズ",
				() => playMt40Preset({ rhythm: "slow rock", bpm: 72, root: 41, tone: 0, sustain: true, spring: 0.25 }),
				{ title: "SLOW ROCK 72 BPM・キー F・エレピ＋サステイン" },
			),
			mt40Named(
				mt40Button(
					"ベースも自動",
					() => {
						mt40.auto = !isMt40BassAuto();
						mt40.synchro = false;
						paintMt40();
					},
					{ title: "リズムに合わせてベースが動く。キーは、左のベースのボタンで選ぶ" },
				),
				"mt",
				"auto",
			),
			el("span", { className: "push" }),
			mt40Button("この伴奏を DTM に置く", layMt40Rhythm, { title: "ドラムとベースを、直せる音符として置く" }),
			mt40Button("この音色を DTM で弾く", playMt40InDaw, { title: "DTM の鍵盤で弾いて、録音できる" }),
		),
		el(
			"div",
			{ className: "bar mtstage" },
			el(
				"div",
				{ className: "seg", role: "group", ariaLabel: "キーボードの出力" },
				...[
					["line", "LINE OUT (RCA)"],
					["speaker", "内蔵 10cm スピーカー"],
				].map(([mode, words]) =>
					mt40Named(
						mt40Button(
							words,
							() => {
								mt40.output = mode;
								applyMt40Stage();
								paintMt40();
							},
							{
								title:
									mode === "speaker"
										? "小さなスピーカーの鳴り方に寄せる。実機を測ったものではなく、耳で決めた見当"
										: "実機を測った音を、そのまま出す",
							},
						),
						"out",
						mode,
					),
				),
			),
			mt40Named(
				mt40Button(
					"飽和",
					() => {
						mt40.drive = !mt40.drive;
						applyMt40Stage();
						paintMt40();
					},
					{ title: "大きい音の角を丸くする味付け。実機を測ったものではなく、耳で決めた見当" },
				),
				"mt",
				"drive",
			),
			mt40Knob("ピッチ微調整", "pitch", [-100, 100, 1], (value) => `${signed(Math.round(value))}¢`, setMt40Pitch),
			mt40Knob("ダブエコー", "dubEcho", [0, 1, 0.01], percent, (value) => {
				mt40.dubEcho = value;
				applyMt40Stage();
				paintMt40();
			}),
			mt40Knob("スプリング", "dubSpring", [0, 1, 0.01], percent, (value) => {
				mt40.dubSpring = value;
				applyMt40Stage();
				paintMt40();
			}),
		),
		el(
			"div",
			{ className: "mttones", role: "group", ariaLabel: "音色" },
			...MT40_NAMES.map((name, i) =>
				mt40Named(
					mt40Button(name, () => {
						switchMt40(true);
						chooseMt40Tone(i);
						mt40Out();
						startMt40Voice(audioCtx, mt40.out.main, {
							sound: `mt40-${i + 1}`,
							midi: 60,
							when: now(),
							seconds: 0.5,
							cents: mt40.pitch,
						});
					}),
					"tone",
					i,
				),
			),
		),
		el(
			"details",
			{ className: "mtmods" },
			el("summary", { textContent: "改造で増えるスイッチ" }),
			gearNote("パネルにはなく、基板にスイッチを足した人だけが使えるものです。深さと速さは見当です。"),
			el(
				"div",
				{ className: "bar" },
				...[
					["mild", "弱いビブラート"],
					["fast", "速いビブラート"],
					["low", "1オクターブ下"],
					["pedal", "ペダル（離しても鳴らし続ける）"],
				].map(([name, words]) =>
					mt40Named(
						mt40Button(words, () => toggleMt40Mod(name)),
						"mt",
						`mod-${name}`,
					),
				),
			),
		),
		gearNote(
			"パソコンの鍵盤でも弾けます。A〜; が鍵盤、1〜0 がベース、Space で開始と停止です。MIDI 鍵盤では、ド3（48）から上が鍵盤、その下がベースです。",
		),
		gearNote(
			"音色、音程のわずかなずれ、ベース、ドラム、6つのリズムは、1981年の小型キーボードの録音を測った数値から、計算で作っています。録音そのものは入っていません。サステインの長さとビブラートは見当です。出典は THIRD_PARTY_NOTICES.md にあります。",
		),
	),
];

/** Which note its lowest key sends: MIDI was added to these instruments later, and each maker of it counted as they liked. */
const mt40Shift = () => clamp(Math.round(project.mt40?.shift || 0), -48, 48);

function mt40Real() {
	const ports = [...controllers.values()].filter(({ model }) => !model);
	return [
		el(
			"div",
			{ className: "panel mtreal" },
			connectStep(
				"1",
				"MIDI でつなぐ",
				gearNote(
					"MIDI OUT のある MT-40 なら、MIDI インターフェースにつなぐだけで、このスタジオの鍵盤になります。ここではシミュレーターが、DTM では選んだ音色が鳴ります。",
				),
				ports.length
					? el(
							"div",
							{ className: "bar" },
							...ports.map(({ name }) => el("span", { className: "tag", textContent: name })),
							setPressedButton(
								el("button", {
									textContent: mt40.learns ? "いちばん低い鍵盤を押してください" : "鍵盤の高さを合わせる",
									onclick: () => {
										mt40.learns = !mt40.learns;
										renderMt40();
									},
								}),
								mt40.learns,
							),
							el("span", { className: "lb", textContent: mt40Shift() ? `${signed(mt40Shift())} 半音` : "" }),
						)
					: gearNote("MIDI の機器は、まだ見つかっていません。"),
				gearNote(
					"工場から出たままの MT-40（1981年）には MIDI がありません。そのときは、下のように音でつなぎます。",
				),
			),
			connectStep(
				"2",
				"音をつなぐ",
				gearNote(
					"MT-40 の LINE OUT（RCA）から、オーディオインターフェースのライン入力へつなぎます。インターフェースの端子が標準プラグなら、RCA と標準の変換ケーブルを使います。マイク端子とヘッドホン端子は避けてください。",
				),
			),
			...lineInSteps("MT-40", 3, renderMt40),
		),
	];
}

function renderMt40() {
	if (!isMt40Shown()) return;
	// Keys drawn anew never hear that the hand let go of the old ones.
	releaseMt40Keys();
	const page = $("gvMt40");
	redrawKeepingFocus(page, () =>
		page.replaceChildren(
			choiceButtons({
				className: "seg",
				options: [
					["sim", "シミュレーター"],
					["real", "実機をつなぐ"],
				],
				chosen: mt40.view,
				onPick: (view) => {
					if (view !== mt40.view) {
						stopMt40();
						leaveLineIn();
					}
					mt40.view = view;
					renderMt40();
				},
			}),
			...(mt40.view === "sim" ? mt40Simulator() : mt40Real()),
		),
	);
	paintMt40();
}

/** Brings the lights and buttons to what the instrument does, without drawing it anew under the hands. */
function paintMt40() {
	if (!isMt40Shown() || mt40.view !== "sim") return;
	const page = $("gvMt40");
	const find = (name) => page.querySelector(`[data-mt="${name}"]`);
	if (!find("run")) return;
	setPressed(find("run"), mt40.state === "running");
	setPressed(find("fill"), mt40.state === "armed" || !!mt40.fill);
	for (const name of ["power", "setting", "vibrato", "sustain"]) {
		setPressed(find(name), mt40[name]);
		find(name).style.setProperty("--at", +mt40[name]);
	}
	for (const [name, on] of Object.entries(mt40.mods)) setPressed(find(`mod-${name}`), on);
	setPressed(find("auto"), isMt40BassAuto());
	setPressed(find("drive"), mt40.drive);
	for (const button of page.querySelectorAll("[data-rhythm]"))
		setPressed(button, button.dataset.rhythm === mt40.rhythm);
	for (const button of page.querySelectorAll("[data-slot]")) setPressed(button, +button.dataset.slot === mt40.slot);
	find("rhythm").style.setProperty("--at", Object.keys(MT40_RHYTHMS).indexOf(mt40.rhythm));
	find("memory").style.setProperty("--at", mt40.slot);
	for (const button of page.querySelectorAll("[data-tone]")) setPressed(button, +button.dataset.tone === mt40Tone());
	for (const button of page.querySelectorAll("[data-out]")) setPressed(button, button.dataset.out === mt40.output);
	for (const name of ["bpm", "pitch", "dubEcho", "dubSpring"]) {
		const input = find(name)?.querySelector("input");
		if (input && +input.value !== mt40[name]) input.value = mt40[name];
	}
	page.querySelector(".mtcase").classList.toggle("setting", mt40.setting);
	page.querySelector(".mtcase").classList.toggle("off", !mt40.power);
	for (const key of page.querySelectorAll(".high [data-midi]"))
		key.classList.toggle("on", mt40.voices.has(+key.dataset.midi));
	for (const key of page.querySelectorAll(".low [data-midi]")) {
		key.classList.toggle("on", mt40.bassKeys.has(+key.dataset.midi));
		key.classList.toggle("root", isMt40BassAuto() && +key.dataset.midi === mt40.root);
	}
}

/** With every picture: the lamp of the beat, the level that comes in, the time recorded. */
function tickMt40() {
	const page = $("gvMt40");
	if (mt40.view === "sim") {
		const lamp = page.querySelector('[data-mt="lamp"]');
		if (!lamp) return;
		const time = audioCtx ? now() - outputLag() : 0;
		while (mt40.shown.length > 1 && mt40.shown[1].at <= time) mt40.shown.shift();
		const last = mt40.shown.findLast?.(({ at, beat }) => beat && at <= time) ?? mt40.shown[0];
		const lit =
			mt40.state === "running" ? !!last?.beat && time >= last.at && time - last.at < 0.1 : mt40.state === "armed";
		lamp.classList.toggle("lit", lit);
		return;
	}
	tickLineIn(page);
}

onPlayedNote(({ on, note: sent }) => {
	if (!isMt40Shown()) return false;
	if (mt40.learns) {
		if (on) {
			mt40.learns = false;
			commit({ mt40: { ...project.mt40, shift: MT40_KEYS[0] - sent } }, false).then(renderMt40);
		}
		return true;
	}
	// The simulator sounds beside the real one's page too: that is where one tries the connection.
	const note = sent + mt40Shift();
	const isLow = note < MT40_KEYS[0];
	if (on) (isLow ? pressMt40Bass : pressMt40)(note);
	else (isLow ? releaseMt40Bass : releaseMt40)(note);
	return true;
});

addEventListener(
	"keydown",
	(event) => {
		if (!isMt40Shown() || mt40.view !== "sim" || isTyping(event)) return;
		if (event.metaKey || event.ctrlKey || event.altKey) return;
		const step = TYPED_NOTES[event.code];
		const bass = MT40_TYPED_BASS.indexOf(event.code);
		if (event.code === "Space" && event.target.tagName !== "BUTTON") {
			event.preventDefault();
			if (!event.repeat) toggleMt40Rhythm();
			return;
		}
		if (step == null && bass < 0) return;
		event.preventDefault();
		if (event.repeat || mt40.typed.has(event.code)) return;
		if (bass >= 0) {
			const midi = MT40_BASS_KEYS[0] + bass;
			mt40.typed.set(event.code, () => releaseMt40Bass(midi));
			pressMt40Bass(midi);
		} else {
			const midi = 60 + step;
			mt40.typed.set(event.code, () => releaseMt40(midi));
			pressMt40(midi);
		}
	},
	true,
);
addEventListener("keyup", (event) => {
	mt40.typed.get(event.code)?.();
	mt40.typed.delete(event.code);
});
