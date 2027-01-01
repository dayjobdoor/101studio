// Plays a melody clip's instrument live, for as long as a key is held. Synthesis writes a clip's notes knowing their length;
// here the same layers, filters and envelopes are made of oscillators, so that a note starts at once and ends when let go.

/** Instruments that are a sound with settings of its own, so that they are saved as an ordinary clip's `sound` and `p`. */
const INSTRUMENT_PRESETS = {
	bubble: ["バブルオルガン", "organ", { at: 2, de: 150, su: 0.3, re: 45, cut: 0.3, env: 0.8 }],
	guitar: ["スカンクギター", "skank", { at: 1, de: 70, su: 0.25, re: 70, cut: 0.7, res: 0.3, env: 1.4, det: 1.6 }],
	melodica: [
		"メロディカ",
		"lead",
		{ at: 38, de: 500, su: 0.9, re: 90, cut: -0.3, env: 0.2, det: 0.6, vib: 13, vr: 5.2 },
	],
	rubber: ["ラバーベース", "bass", { at: 3, de: 220, su: 0.5, re: 60, cut: 0.7, res: 0.3, env: 1.5 }],
	deep: ["ディープサブ", "sub", { at: 5, de: 900, su: 0.9, re: 110, env: 0.4 }],
	strings: ["ストリングス", "pad", { at: 180, de: 900, su: 0.9, re: 480, cut: 0.4, env: 0.3, det: 1.4, vib: 5 }],
	piano: ["グランドピアノ", "piano", { at: 2, de: 680, su: 0.18, re: 240, cut: 0.55, env: 1.15 }],
	epiano: ["エレピ（ローズ）", "epiano", { at: 3, de: 760, su: 0.28, re: 280, cut: 0.25, env: 0.9, vib: 7, vr: 4.4 }],
	acguitar: ["アコギ", "acguitar", { at: 2, de: 420, su: 0.14, re: 150, cut: 0.45, env: 1.25, det: 0.7 }],
	rockguitar: [
		"エレキギター",
		"eguitar",
		{ at: 3, de: 360, su: 0.55, re: 130, cut: 0.75, res: 0.25, env: 0.8, det: 1.5 },
	],
	upright: ["ウッドベース", "upright", { at: 4, de: 320, su: 0.22, re: 110, cut: -0.25, env: 0.85 }],
	fingerbass: ["フィンガーベース", "bass", { at: 2, de: 260, su: 0.45, re: 90, cut: 0.35, res: 0.18, env: 1.1 }],
	sax: ["サックス", "sax", { at: 32, de: 380, su: 0.82, re: 120, cut: 0.2, res: 0.22, env: 0.45, vib: 14, vr: 5.4 }],
	trumpet: [
		"トランペット",
		"brass",
		{ at: 18, de: 320, su: 0.86, re: 95, cut: 0.45, res: 0.15, env: 0.65, vib: 10, vr: 5.8 },
	],
};

const instrumentShape = (settings) => ({ ...SYNTH_DEFAULTS, ...settings });

/** The choice in the instrument menu that a clip's `sound` and `p` amount to. */
function instrumentOf({ sound = "lead", p: shape }) {
	if (shape && !isMkSound(sound))
		for (const [key, [, presetSound, settings]] of Object.entries(INSTRUMENT_PRESETS)) {
			const wanted = instrumentShape(settings);
			if (presetSound === sound && Object.keys(wanted).every((name) => wanted[name] === shape[name])) return key;
		}
	return sound;
}

/** What a choice in the instrument menu writes into a clip's `src`. */
const instrumentSource = (choice) =>
	INSTRUMENT_PRESETS[choice]
		? { sound: INSTRUMENT_PRESETS[choice][1], p: instrumentShape(INSTRUMENT_PRESETS[choice][2]) }
		: { sound: choice, p: undefined };

const ONE_SHOT_SECONDS = { pluck: 0.22, skank: 0.11 };
const DARKENING_CENTS = 1200 * Math.log2(0.35); // How far a note's filter closes: to 0.35 of where it starts.

// The synthesis' saw and triangle as partials: a browser's own ones have another phase and level, and layers would add up
// where the written ones cancel.
const oscillatorWaves = new WeakMap();

function oscillatorWave(context, type) {
	if (!oscillatorWaves.has(context)) oscillatorWaves.set(context, {});
	const waves = oscillatorWaves.get(context);
	if (!waves[type]) {
		const cosines = new Float32Array(1024);
		const sines = new Float32Array(1024);
		for (let i = 1; i < 1024; i++)
			if (type === "saw") sines[i] = -2 / (Math.PI * i);
			else if (type === "sine") sines[i] = i === 1 ? 1 : 0;
			else if (i % 2) cosines[i] = 8 / (Math.PI * i) ** 2;
		waves[type] = context.createPeriodicWave(cosines, sines, { disableNormalization: true });
	}
	return waves[type];
}

/** Starts a note. `seconds` ends it by itself; without it, call `stop`. */
function startVoice(context, destination, { sound, p: shape, midi, velocity = 100, when, seconds = null, level = 1 }) {
	if (isMkSound(sound))
		return startMkVoice(context, destination, { sound, p: shape, midi, velocity, when, seconds, level });
	if (isMt40Sound(sound))
		return startMt40Voice(context, destination, {
			sound,
			midi,
			when,
			seconds,
			level: (velocity / 100) ** 1.6 * level,
		});
	const limit = ONE_SHOT_SECONDS[sound];
	const length = limit ? Math.min(limit, seconds ?? limit) : seconds;
	const settings = shape ? instrumentShape(shape) : null;
	const attack = settings ? settings.at / 1000 : 300 / SAMPLE_RATE;
	const decay = settings ? settings.de / 1000 : 0;
	const peak = (velocity / 100) ** 1.6 * level * (settings ? 10 ** (settings.lv / 20) : 1);
	const envelopeAt = (time) => {
		if (time < attack) return Math.max(0, time / attack);
		return settings ? settings.su + (1 - settings.su) * Math.exp((-(time - attack) / decay) * 3) : 1;
	};
	const envelope = context.createGain();
	envelope.gain.setValueAtTime(0, when);
	envelope.gain.linearRampToValueAtTime(peak, when + attack);
	if (settings) envelope.gain.setTargetAtTime(peak * settings.su, when + attack, decay / 3);
	envelope.connect(destination);
	const oscillators = [];
	let vibrato = null;
	if (settings?.vib) {
		const wobble = context.createOscillator();
		vibrato = context.createGain();
		wobble.frequency.value = settings.vr;
		vibrato.gain.setValueAtTime(0, when);
		vibrato.gain.linearRampToValueAtTime(settings.vib, when + 0.25);
		wobble.connect(vibrato);
		wobble.start(when);
		oscillators.push(wobble);
	}
	for (const [type, cutoff, detune, volume, up = 0] of SOUND_LAYERS[sound] || SOUND_LAYERS.lead) {
		const oscillator = context.createOscillator();
		const filter = context.createBiquadFilter();
		const gain = context.createGain();
		oscillator.setPeriodicWave(oscillatorWave(context, type));
		oscillator.frequency.value = noteFrequency(midi + up);
		if (!TUNING.just) oscillator.detune.value = detune * (settings?.det ?? 1);
		vibrato?.connect(oscillator.detune);
		filter.type = "lowpass";
		filter.frequency.value = clamp(cutoff * 2 ** (settings?.cut ?? 0), 40, context.sampleRate * 0.45);
		// The synthesis' filter is two poles whose damping is `2 - 1.92 * res`; a lowpass's Q here is in decibels.
		filter.Q.value = -20 * Math.log10(2 - 1.92 * (settings?.res ?? 0));
		filter.detune.setValueAtTime(0, when);
		if (settings) filter.detune.setTargetAtTime(DARKENING_CENTS * settings.env, when, decay / 2);
		else filter.detune.linearRampToValueAtTime(DARKENING_CENTS, when + (length ?? 1.6));
		gain.gain.value = volume;
		oscillator.connect(filter).connect(gain).connect(envelope);
		oscillator.start(when);
		oscillators.push(oscillator);
	}
	const voice = {
		stop: (at, fade = null) => {
			if (voice.ended) return;
			voice.ended = true;
			const held = Math.max(0, at - when);
			const from = envelopeAt(held) * peak;
			const release = settings ? Math.max(0.003, settings.re / 1000) : (fade ?? clamp(held * 0.3, 0.02, 0.09));
			envelope.gain.cancelScheduledValues(at);
			if (held < attack) envelope.gain.linearRampToValueAtTime(from, at);
			else envelope.gain.setValueAtTime(from, at);
			for (let i = 1; i <= 6; i++)
				envelope.gain.linearRampToValueAtTime(from * (1 - i / 6) ** (settings ? 2 : 1), at + (release * i) / 6);
			for (const oscillator of oscillators) oscillator.stop(at + release + 0.02);
		},
	};
	// Without settings, synthesis fades a note over its last 30%, within its length.
	if (length != null) voice.stop(when + (settings ? length : length * 0.7), length * 0.3);
	return voice;
}
