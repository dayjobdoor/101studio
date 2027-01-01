// Hears the syllables of quickly spoken Japanese, one by one, and compares them with the beat they were spoken to. It hears
// that a syllable begins, how strong it is and when: not which one it is.

const DICTION_HOP = 0.005;
const DICTION_WINDOW = 1024;
const DICTION_BANDS = 20;
/** How much the sound's colour must change for a syllable to begin, in powers of ten on average over the bands. */
const SYLLABLE_CHANGE = 0.18;

/** Where syllables begin: [{at, level}] in seconds, at least `apart` seconds from each other. `level` 0-1. */
function hearSyllables(samples, rate, apart = 0.07) {
	const hop = Math.round(rate * DICTION_HOP);
	const frames = Math.floor((samples.length - DICTION_WINDOW) / hop);
	if (frames < 3) return [];
	const transform = fourierOf(DICTION_WINDOW);
	const edges = Array.from({ length: DICTION_BANDS + 1 }, (_, i) =>
		Math.round((150 * (7000 / 150) ** (i / DICTION_BANDS) * DICTION_WINDOW) / rate),
	);
	const window = Float64Array.from(
		{ length: DICTION_WINDOW },
		(_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / DICTION_WINDOW),
	);
	const powers = [];
	const levels = new Float32Array(frames);
	for (let t = 0; t < frames; t++) {
		const re = new Float64Array(DICTION_WINDOW);
		const im = new Float64Array(DICTION_WINDOW);
		let energy = 0;
		for (let i = 0; i < DICTION_WINDOW; i++) {
			const value = samples[t * hop + i];
			energy += value * value;
			re[i] = value * window[i];
		}
		transform(re, im, 1);
		const bands = new Float64Array(DICTION_BANDS);
		for (let k = 0; k < DICTION_BANDS; k++) {
			const to = Math.max(edges[k] + 1, edges[k + 1]);
			for (let bin = edges[k]; bin < to; bin++) bands[k] += re[bin] ** 2 + im[bin] ** 2;
			bands[k] /= to - edges[k];
		}
		powers.push(bands);
		levels[t] = Math.sqrt(energy / DICTION_WINDOW);
	}
	const loudest = levels.reduce((most, one) => Math.max(most, one), 0);
	if (loudest < 0.004) return [];
	// What lies far below the loudest is the room, not the voice.
	const floor = (loudest * 20) ** 2 * 4e-4;
	const colours = powers.map((bands) => bands.map((power) => Math.log10(power + floor)));
	const change = colours.map((_, t) => {
		const [before, after] = [colours[Math.max(0, t - 4)], colours[Math.min(frames - 1, t + 4)]];
		let sum = 0;
		for (let k = 0; k < DICTION_BANDS; k++) sum += Math.max(0, after[k] - before[k]);
		return sum / DICTION_BANDS;
	});
	const reach = Math.max(1, Math.round(apart / DICTION_HOP));
	const found = [];
	for (let t = 1; t < frames - 1; t++) {
		if (change[t] < SYLLABLE_CHANGE) continue;
		let isPeak = true;
		for (let other = Math.max(0, t - reach); isPeak && other <= Math.min(frames - 1, t + reach); other++)
			isPeak = change[other] < change[t] || (change[other] === change[t] && other >= t);
		if (!isPeak) continue;
		let level = 0;
		for (let k = t; k < Math.min(frames, t + reach + 2); k++) level = Math.max(level, levels[k]);
		found.push({ at: (t * hop + DICTION_WINDOW / 2) / rate, level: level / loudest });
	}
	return found;
}

const DICTION_NEAR = 0.45; // Of a syllable's length: nearer to its beat than this it counts as that syllable.
const DICTION_SPARE = 0.34; // Of the syllables written: so many more are not held against a speaker.
const DICTION_WEAK = 0.28; // Of the usual strength: below, a syllable is swallowed.

/**
 * Compares syllables with the times they were due, `slot` seconds each. A speaker who is late or early as a whole, or whose
 * microphone is, isn't told so: only what is uneven counts. `lean` is how late the times before were.
 * More syllables than are written take from the score too, but for a few: a hard consonant may be heard twice.
 * Answers {score 0-100, marks: for each due time "ok" | "early" | "late" | "weak" | "missed", isOver: too many, lean}.
 */
function judgeSyllables(heard, due, slot, lean = 0.05) {
	const near = slot * DICTION_NEAR;
	const matchAt = (shift) => {
		const used = new Set();
		let sum = 0;
		const pairs = due.map((time) => {
			let best = null;
			for (const [i, { at }] of heard.entries()) {
				const off = at - shift - time;
				if (Math.abs(off) <= near && !used.has(i) && (!best || Math.abs(off) < Math.abs(best.off)))
					best = { i, off };
			}
			if (best) {
				used.add(best.i);
				sum += 1 - Math.abs(best.off) / near;
			}
			return best;
		});
		return { pairs, sum };
	};
	let best = null;
	for (let shift = -0.25; shift <= 0.45; shift += 0.005) {
		const { pairs, sum } = matchAt(shift);
		// Of two that fit alike the one like before: a word of equal syllables fits a syllable later just as well.
		const worth = sum - Math.abs(shift - lean) * 1.5;
		if (!best || worth > best.worth) best = { pairs, worth, shift };
	}
	const strengths = best.pairs
		.filter(Boolean)
		.map(({ i }) => heard[i].level)
		.sort((one, other) => one - other);
	const usual = strengths[strengths.length >> 1] ?? 0;
	let points = 0;
	const marks = best.pairs.map((pair) => {
		if (!pair) return "missed";
		if (heard[pair.i].level < usual * DICTION_WEAK) {
			points += 0.4;
			return "weak";
		}
		// A tenth of a syllable is what a good speaker is off.
		const off = Math.abs(pair.off) / slot;
		points += 1 - clamp((off - 0.1) / 0.5, 0, 1);
		return off < 0.22 ? "ok" : pair.off < 0 ? "early" : "late";
	});
	const [first, last] = [due[0] + best.shift - near, due.at(-1) + best.shift + near];
	const paired = new Set(best.pairs.map((pair) => pair?.i));
	const extra = heard.filter(
		({ at, level }, i) => !paired.has(i) && at > first && at < last && level > usual * DICTION_WEAK,
	).length;
	const isOver = extra > due.length * DICTION_SPARE;
	if (isOver) points = Math.max(0, points - extra);
	const isSpoken = strengths.length >= Math.min(2, due.length);
	return {
		score: isSpoken ? Math.round((points / Math.max(1, due.length)) * 100) : null,
		marks,
		isOver,
		lean: isSpoken ? best.shift : lean,
	};
}
