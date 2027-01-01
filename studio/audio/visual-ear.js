// What the visuals hear: smooth levels, the hits of kick, snare and hi-hat, the beat, and where a song's next part begins.
// The live view and the film feed it the same way, so that the same sound always moves the picture alike.

const EAR_FFT = 2048;
const EAR_COLUMNS = 128;
const EAR_ROWS = 64;
/** Rows of spectrum history a second. */
const EAR_ROW_RATE = 30;
const EAR_WAVE = 1024;
/** Hz. The first three carry a reggae tune's weight, the last its hi-hats. */
const EAR_BANDS = [
	[30, 60],
	[60, 120],
	[120, 250],
	[250, 600],
	[600, 1800],
	[1800, 5000],
	[5000, 9000],
	[9000, 15000],
];
/** Where each drum shows itself first, the shortest time between two of its hits, and how long its light stays (s). */
const EAR_DRUMS = {
	kick: { hz: [35, 130], hold: 0.14, fade: 0.17, least: 0.1 },
	snare: { hz: [1600, 6500], hold: 0.13, fade: 0.13, least: 0.1 },
	hat: { hz: [7500, 15000], hold: 0.07, fade: 0.055, least: 0.09 },
};
/** Beats a second where nothing gives a beat: a slow walk, so that the picture still moves. */
const EAR_IDLE_PACE = 1.25;

const createEar = () => ({
	previous: null,
	top: new Float32Array(EAR_BANDS.length).fill(-55),
	bands: new Float32Array(EAR_BANDS.length),
	bass: 0,
	mid: 0,
	high: 0,
	energy: 0,
	kick: 0,
	snare: 0,
	hat: 0,
	hits: { kick: 0, snare: 0, hat: 0 },
	drums: Object.fromEntries(Object.keys(EAR_DRUMS).map((name) => [name, { mean: 0, spread: 0, most: 0, since: 9 }])),
	columns: new Float32Array(EAR_COLUMNS),
	history: new Uint8Array(EAR_COLUMNS * EAR_ROWS),
	scroll: 0,
	wave: new Float32Array(EAR_WAVE),
	loudest: 0.05,
	beat: 0,
	section: 0,
	sectionAge: 0,
	near: null,
	far: null,
	time: 0,
});

/** The decibels of each frequency around sample `end` of `samples`, as an AnalyserNode without smoothing gives them. */
function decibelsAt(samples, end, out = new Float32Array(EAR_FFT / 2)) {
	const re = new Float64Array(EAR_FFT);
	const im = new Float64Array(EAR_FFT);
	for (let i = 0; i < EAR_FFT; i++) {
		const turn = (2 * Math.PI * i) / EAR_FFT;
		re[i] = (samples[end - EAR_FFT + i] || 0) * (0.42 - 0.5 * Math.cos(turn) + 0.08 * Math.cos(2 * turn));
	}
	fourierOf(EAR_FFT)(re, im, 1);
	for (let i = 0; i < out.length; i++) out[i] = 20 * Math.log10(Math.hypot(re[i], im[i]) / EAR_FFT + 1e-10);
	return out;
}

/** Where to start drawing a wave so that it stands still: its steepest rise through zero, by its low tones. */
function steadyWaveStart(samples, room) {
	const width = 24;
	let sum = 0;
	for (let i = 0; i < width; i++) sum += samples[i] || 0;
	let best = 0;
	let steepest = 0;
	let before = sum;
	for (let i = 1; i < room; i++) {
		sum += (samples[i + width - 1] || 0) - (samples[i - 1] || 0);
		if (before <= 0 && sum > 0) {
			let rise = 0;
			for (let k = 0; k < width; k++) rise += samples[i + width + k] || 0;
			if (rise > steepest * 1.02) {
				steepest = rise;
				best = i;
			}
		}
		before = sum;
	}
	return best;
}

/** Moves `from` towards `to`, reaching two thirds of the way in `rise` or `fall` seconds. */
const eased = (from, to, seconds, rise, fall) => to + (from - to) * Math.exp(-seconds / (to > from ? rise : fall));

/**
 * One frame's sound: `decibels` (1024 bins), `samples` (the last 2048), `rate`, the `seconds` since the frame before, and
 * the `beat` of what plays, or null.
 */
function earHears(ear, { decibels, samples, rate, seconds, beat }) {
	const binHz = rate / EAR_FFT;
	const binsOf = ([from, until]) => [
		Math.max(1, Math.round(from / binHz)),
		Math.min(decibels.length, Math.max(2, Math.round(until / binHz) + 1)),
	];
	ear.time += seconds;
	// Levels are measured against the loudest of the last seconds: a quiet song moves the picture as a loud one does.
	EAR_BANDS.forEach((band, i) => {
		const [from, until] = binsOf(band);
		let power = 1e-12;
		for (let k = from; k < until; k++) power += 10 ** (decibels[k] / 10);
		const level = 10 * Math.log10(power);
		ear.top[i] = Math.max(-55, level, ear.top[i] - 1.5 * seconds);
		ear.bands[i] = clamp(1 + (level - ear.top[i]) / 30, 0, 1) ** 1.6;
	});
	const [sub, low, warm, body, voice, bright, air, hiss] = ear.bands;
	ear.bass = eased(ear.bass, Math.max(sub, low) * 0.8 + warm * 0.2, seconds, 0.018, 0.16);
	ear.mid = eased(ear.mid, (body + voice + bright) / 3, seconds, 0.03, 0.22);
	ear.high = eased(ear.high, (bright + air + hiss) / 3, seconds, 0.012, 0.11);
	ear.energy = eased(ear.energy, (sub + low + warm + body + voice + bright + air + hiss) / 8, seconds, 0.35, 1.1);

	// A hit is a sudden rise over a drum's bins that stands out from the rises of the last second.
	const loudness = new Float32Array(decibels.length);
	for (let k = 0; k < loudness.length; k++) loudness[k] = Math.max(0, decibels[k] + 80) / 10;
	for (const [name, { hz, hold, fade, least }] of Object.entries(EAR_DRUMS)) {
		const drum = ear.drums[name];
		const [from, until] = binsOf(hz);
		let rise = 0;
		if (ear.previous) for (let k = from; k < until; k++) rise += Math.max(0, loudness[k] - ear.previous[k]);
		rise /= until - from;
		drum.since += seconds;
		drum.most = Math.max(rise, drum.most * Math.exp(-seconds / 5));
		const hit = drum.since > hold && rise > least && rise > drum.mean + 1.6 * drum.spread && rise > drum.most * 0.32;
		const away = Math.abs(rise - drum.mean);
		drum.mean = eased(drum.mean, rise, seconds, 0.9, 0.9);
		drum.spread = eased(drum.spread, away, seconds, 0.9, 0.9);
		ear[name] *= Math.exp(-seconds / fade);
		if (hit) {
			drum.since = 0;
			ear.hits[name]++;
		}
		// The window of a spectrum is longer than a frame: a hit goes on rising for a moment.
		if (drum.since < 0.045) ear[name] = Math.max(ear[name], clamp(0.35 + (0.65 * rise) / drum.most, 0, 1));
	}
	ear.previous = loudness;

	const before = ear.beat;
	ear.beat = beat ?? before + seconds * EAR_IDLE_PACE;
	hearSection(ear, seconds, beat == null || Math.floor(ear.beat / 4) !== Math.floor(before / 4));

	// Silence has a level of -Infinity, and an output at a low rate has no high bins: neither can be reckoned with.
	const levelOf = (bin) => Math.max(-200, decibels[bin] ?? -200);
	for (let i = 0; i < EAR_COLUMNS; i++) {
		// Even steps to the ear, from 40 Hz to 14 kHz, between bins where they lie closer than those.
		const place = (40 * 350 ** (i / (EAR_COLUMNS - 1))) / binHz;
		const next = (40 * 350 ** ((i + 1) / (EAR_COLUMNS - 1))) / binHz;
		const bin = Math.floor(place);
		let level = levelOf(bin) + (levelOf(bin + 1) - levelOf(bin)) * (place - bin);
		for (let k = bin + 1; k < next && k < decibels.length; k++) level = Math.max(level, decibels[k]);
		// Music falls off by some 4 dB an octave: lifted, its high end is as tall as its low.
		const lifted = level + (i / EAR_COLUMNS) * 26;
		const height = clamp((lifted + 78) / 58, 0, 1);
		ear.columns[i] = eased(ear.columns[i], height, seconds, 0.02, 0.13);
	}
	ear.scroll += seconds * EAR_ROW_RATE;
	while (ear.scroll >= 1) {
		ear.scroll -= 1;
		ear.history.copyWithin(EAR_COLUMNS, 0, EAR_COLUMNS * (EAR_ROWS - 1));
	}
	for (let i = 0; i < EAR_COLUMNS; i++) ear.history[i] = Math.round(ear.columns[i] * 255);

	if (samples) {
		let peak = 0;
		for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
		ear.loudest = Math.max(0.05, peak, eased(ear.loudest, peak, seconds, 0.01, 2.5));
		const start = steadyWaveStart(samples, samples.length - EAR_WAVE);
		for (let i = 0; i < EAR_WAVE; i++) ear.wave[i] = (samples[start + i] || 0) / ear.loudest;
	}
	return ear;
}

// Another part of the song: the sound of the last two seconds has moved away from that of the last twelve. It counts from
// a bar line, as arrangements do.
function hearSection(ear, seconds, onBar) {
	const now = ear.top.map((top, i) => (ear.bands[i] > 0.01 ? top - 30 * (1 - ear.bands[i] ** (1 / 1.6)) : top - 30));
	ear.near ??= now.slice();
	ear.far ??= now.slice();
	ear.sectionAge += seconds;
	let apart = 0;
	for (let i = 0; i < now.length; i++) {
		ear.near[i] = eased(ear.near[i], now[i], seconds, 1.6, 1.6);
		// While a part is new it is what the next one is compared with.
		ear.far[i] = ear.sectionAge < 4 ? ear.near[i] : eased(ear.far[i], now[i], seconds, 12, 12);
		apart += Math.min(15, Math.abs(ear.near[i] - ear.far[i])) / now.length;
	}
	if (apart < 4.5 || !onBar || ear.sectionAge < 9) return;
	ear.section++;
	ear.sectionAge = 0;
	ear.far.set(ear.near);
}
