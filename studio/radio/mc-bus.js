// The MC's settings and audio path. The MC talks between songs with the Mac's speech or the person's voice memos; the music
// is ducked and the last word gets an echo. `project.mc` holds its settings and script.

const MC_DEFAULTS = {
	name: "101 ラジオ",
	style: LANG === "en" ? "english" : "radio",
	talk: "some",
	voice: "",
	rate: 200,
	duck: -12,
	vol: 1,
	echo: 0.5,
	horn: 1,
	time: 1,
	lines: [],
	songs: {},
	own: [],
	mood: 1,
};

// The one-touch words follow the style until the person writes their own. Projects made before kept a copy of the first
// ones, known by how they began.
// Whatever was saved, the page gets texts where it draws texts: a value of another shape must not stop the radio.
const mcSettings = () => {
	const saved = isRecord(project.mc) ? project.mc : {};
	const textOr = (key) => (isText(saved[key]) ? saved[key] : MC_DEFAULTS[key]);
	const textsOr = (key, none) => (isList(saved[key]) ? saved[key].filter(isText) : none);
	const settings = {
		...MC_DEFAULTS,
		...saved,
		name: textOr("name"),
		style: textOr("style"),
		lines: textsOr("lines", []),
		own: textsOr("own", []),
		songs: isRecord(saved.songs) ? saved.songs : {},
		quick: textsOr("quick", null),
	};
	if (!settings.quick || settings.quick[0]?.startsWith("ようこそ、今夜も最後まで"))
		settings.quick = MC_QUICK[settings.style] ?? MC_QUICK.radio;
	return settings;
};
const updateMcSettings = (changes, keep = false) =>
	commit({ mc: { ...(isRecord(project.mc) ? project.mc : {}), ...changes } }, keep).then((done) => {
		colorMcVoice();
		return done;
	});
const mcState = {
	on: false,
	song: null,
	count: 0,
	till: 0,
	said: [],
	lately: {},
	ready: null,
	making: 0,
	held: false,
	// The song on air, whether its next one and its shout were said, and the voices that sound or wait for their turn.
	track: null,
	nexted: false,
	shouted: false,
	voices: new Set(),
};
let mcBus = null;

function connectMc() {
	if (mcBus || !audioCtx) return mcBus;
	const createGain = (value) => {
		const gain = audioCtx.createGain();
		gain.gain.value = value;
		return gain;
	};
	const createFilter = (type, frequency, quality, gain) => {
		const filter = audioCtx.createBiquadFilter();
		filter.type = type;
		filter.frequency.value = frequency;
		if (quality) filter.Q.value = quality;
		if (gain) filter.gain.value = gain;
		return filter;
	};
	const bus = (mcBus = {
		in: createGain(1),
		hp: createFilter("highpass", 120),
		cp: audioCtx.createDynamicsCompressor(),
		warm: createFilter("lowshelf", 190, 0, 2.5),
		drive: audioCtx.createWaveShaper(),
		pr: createFilter("peaking", 3200, 0.8, 3),
		out: createGain(1),
		es: createGain(0),
		d: audioCtx.createDelay(2),
		fb: createGain(0.42),
		lp: createFilter("lowpass", 2600),
		hp2: createFilter("highpass", 300),
	});
	bus.cp.threshold.value = -24;
	bus.cp.ratio.value = 4;
	bus.cp.attack.value = 0.004;
	bus.cp.release.value = 0.12;
	bus.drive.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * 1.9) / 1.35);
	bus.drive.oversample = "2x";
	bus.in
		.connect(bus.hp)
		.connect(bus.warm)
		.connect(bus.cp)
		.connect(bus.drive)
		.connect(bus.pr)
		.connect(bus.out)
		.connect(sourceInput("mc"));
	bus.pr.connect(bus.es).connect(bus.d).connect(bus.lp).connect(bus.hp2).connect(bus.out);
	bus.hp2.connect(bus.fb).connect(bus.d);
	applyMcLevel();
	colorMcVoice();
	return bus;
}

// The sound of the microphone: close and warm on the radio, a sound system's hand-held one in the dance.
function colorMcVoice() {
	if (!mcBus) return;
	const inTheDance = mcSettings().style === "sound";
	glideTo(mcBus.hp.frequency, inTheDance ? 230 : 95);
	glideTo(mcBus.warm.gain, inTheDance ? 0 : 3);
	glideTo(mcBus.pr.frequency, inTheDance ? 2300 : 3400);
	glideTo(mcBus.pr.gain, inTheDance ? 6 : 3);
	glideTo(mcBus.fb.gain, inTheDance ? 0.55 : 0.36);
}

function applyMcLevel() {
	if (mcBus) glideTo(mcBus.out.gain, masterVolume * mcSettings().vol * 1.25);
}

// Ducks the music from `from` until `till`.
function duckMusic(from, till) {
	const low = 10 ** (mcSettings().duck / 20);
	const time = Math.max(now(), from - 0.12);
	for (const gain of duckedGains()) {
		gain.cancelScheduledValues(time);
		gain.setTargetAtTime(low, time, 0.07);
		if (till != null) gain.setTargetAtTime(1, till + 0.05, 0.28);
	}
}

/** Gives the music back its level at once; `seconds` says how softly. */
function endDucking(seconds) {
	const time = now();
	for (const gain of duckedGains()) {
		gain.cancelScheduledValues(time);
		gain.setTargetAtTime(1, time, seconds);
	}
}

const holdMusicDown = (on) => {
	ensureAudio();
	mcState.held = on;
	if (on) duckMusic(now(), null);
	else endDucking(0.2);
};
