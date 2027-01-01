// The sound of a melody clip's notes: an instrument is layers of oscillators, a clip one loop of its notes.

const SOUND_LAYERS = {
	organ: [
		["sine", 9000, 0, 0.3, 0],
		["sine", 9000, 0, 0.2, 12],
		["sine", 9000, 0, 0.1, 19],
	],
	skank: [
		["saw", 3600, -6, 0.2, 0],
		["saw", 3600, 6, 0.2, 0],
	],
	sub: [["sine", 900, 0, 0.75, 0]],
	brass: [
		["saw", 3000, -5, 0.18, 0],
		["saw", 3000, 6, 0.18, 0],
		["saw", 1800, 0, 0.12, -12],
	],
	lead: [
		["tri", 4200, 0, 0.4],
		["saw", 2600, 7, 0.12],
	],
	pluck: [["saw", 5200, 0, 0.28]],
	bass: [
		["saw", 900, 0, 0.45],
		["sine", 2000, 0, 0.4],
	],
	pad: [
		["saw", 1700, -8, 0.18],
		["saw", 1700, 8, 0.18],
	],
	piano: [
		["tri", 5400, 0, 0.42, 0],
		["sine", 7800, 2, 0.22, 12],
		["sine", 6200, -2, 0.11, 19],
		["saw", 3800, 4, 0.12, 0],
	],
	epiano: [
		["sine", 4200, 0, 0.52, 0],
		["sine", 8800, 3, 0.18, 12],
		["tri", 6400, -3, 0.12, 24],
	],
	acguitar: [
		["tri", 4600, 0, 0.36, 0],
		["saw", 5200, 5, 0.2, 0],
		["sine", 6800, -4, 0.12, 12],
	],
	eguitar: [
		["saw", 3400, -7, 0.24, 0],
		["saw", 3400, 7, 0.24, 0],
		["tri", 2400, 0, 0.2, 0],
	],
	upright: [
		["sine", 1100, 0, 0.62, 0],
		["tri", 760, 0, 0.32, 0],
		["saw", 540, 0, 0.1, 12],
	],
	sax: [
		["saw", 2600, -4, 0.28, 0],
		["tri", 3200, 5, 0.26, 0],
		["sine", 1400, 0, 0.16, -12],
	],
};

function synthSound(sound, note, sec, root = 0, shape = null) {
	if (isMkSound(sound)) return synthMkNote(sound, note, sec, shape);
	if (isMt40Sound(sound)) return mt40Sound(sound, note, sec, noteFrequency(note, root));
	const long = sound === "pluck" ? Math.min(sec, 0.22) : sound === "skank" ? Math.min(sec, 0.11) : sec;
	if (shape) {
		const shaped = { ...SYNTH_DEFAULTS, ...shape };
		const level = 10 ** (shaped.lv / 20);
		let mixed = null;
		for (const [type, cutoff, detune, volume, up = 0] of SOUND_LAYERS[sound] || SOUND_LAYERS.lead) {
			const samples = synthNoteShaped(
				long,
				type,
				cutoff,
				TUNING.just ? 0 : detune,
				noteFrequency(note + up, root),
				shaped,
			);
			mixed ??= new Float32Array(samples.length);
			for (let i = 0; i < mixed.length; i++) mixed[i] += samples[i] * volume * level;
		}
		return mixed;
	}
	const parts = (SOUND_LAYERS[sound] || SOUND_LAYERS.lead).map(([type, cutoff, detune, volume, up = 0]) => [
		synthNote(note + up, long, type, cutoff, detune, noteFrequency(note + up, root)),
		volume,
	]);
	const mixed = new Float32Array(parts[0][0].length);
	for (const [samples, volume] of parts) for (let i = 0; i < mixed.length; i++) mixed[i] += (samples[i] || 0) * volume;
	return mixed;
}

/**
 * A clip's notes as one loop of sound. `src`: {sound, p, bars, notes: [[start, length, midi, velocity]]}, start and length in
 * steps of `stepSeconds`. A note that runs past the end goes on at the start.
 */
function synthNotes(src, stepSeconds) {
	const length = Math.ceil((src.bars || 1) * 16 * stepSeconds * SAMPLE_RATE);
	const samples = new Float32Array(length);
	for (const [start, stepLength, midi, vel = 100] of src.notes || []) {
		if (!(midi >= 12 && midi <= 108)) continue;
		const noteSamples = synthSound(src.sound, midi, Math.max(0.05, stepLength) * stepSeconds * 0.98, 0, src.p);
		const position = Math.round(start * stepSeconds * SAMPLE_RATE);
		const force = (vel / 100) ** 1.6;
		for (let i = 0; i < noteSamples.length; i++) samples[(position + i) % length] += noteSamples[i] * force;
	}
	return samples;
}
