// The Casiotone MT-40's sound against what was measured of a real one, and its rhythms against Casio's own patent:
// node --test studio/test/mt40.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { CORE } from "../parts.mjs";

const core = CORE.map((f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8")).join("\n");
const mt = new Function(
	`${core}\nreturn {MT40_LEVEL,MT40_NAMES,MT40_RHYTHMS,MT40_TONES,mt40Drum,mt40Notes,mt40Sound,mt40Step,mt40Steps,synthNotes}`,
)();
const RATE = 44100;
/** How loud `samples` are at `hertz` around `at` seconds, in dB. */
function levelAt(samples, hertz, at, seconds = 0.08) {
	const count = Math.round(seconds * RATE);
	const from = Math.max(0, Math.round((at - seconds / 2) * RATE));
	let [re, im, sum] = [0, 0, 0];
	for (let i = 0; i < count; i++) {
		const weight = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / count);
		const turn = (2 * Math.PI * hertz * (from + i)) / RATE;
		re += (samples[from + i] ?? 0) * weight * Math.cos(turn);
		im += (samples[from + i] ?? 0) * weight * Math.sin(turn);
		sum += weight;
	}
	return 20 * Math.log10((2 * Math.hypot(re, im)) / sum + 1e-9);
}
const peakOf = (samples, from = 0, to = samples.length / RATE) =>
	samples.slice(from * RATE, to * RATE).reduce((most, one) => Math.max(most, Math.abs(one)), 0);

// The levels of the first partials in dB, 0.1 s and 0.6 s after the key, measured in recordings of a real MT-40.
// [tone, key, octave it sounds above the key, levels at 0.1 s, levels at 0.6 s]
const MEASURED = [
	[1, 60, -1, [-21.2, -18.7, -17.6, -18, -19.8, -23.5], [-25, -25.2, -25.9, -26.9, -28.3, -30.3]],
	[8, 60, 0, [-20.6, -18.8, -23.8, -20.6, -30.5, -32.7], [-20.6, -18.8, -23.8, -20.6, -30.5, -32.7]],
	[14, 55, -1, [-19.3, -22.1, -28.5], [-34.1, null, -29.7, -24.3, -21.9, -21.3]],
	[16, 60, 0, [-21, -24.3, -30, -30.4, -27.7], [-22.7, -24.4, -26.5, -27.9, -28.5]],
	[7, 55, 1, [-18, null, -18.9, null, -25.2], [-27.2]],
	[19, 48, 0, [-10.8, null, -19.3, null, -21.2], [-8, null, -22.6, null, -23.2]],
	[22, 48, 1, [-11.2, null, -18.1, null, -24], [-11.8, null, -16.3, null, -26.5]],
	[12, 67, -1, [-27.4, -22.8, -21.3, -21.9, -24.7], [-20.7, -20.8, -21.4, -22.5, -24.4]],
];
for (const [number, key, octave, early, late] of MEASURED)
	it(`plays ${mt.MT40_NAMES[number - 1]} as the real one does, within 1.5 dB in each partial`, () => {
		const hertz = 440 * 2 ** ((key - 69) / 12);
		const samples = mt.mt40Sound(`mt40-${number}`, key, 1.2, hertz);
		for (const [at, levels] of [
			[0.1, early],
			[0.6, late],
		])
			for (const [i, wanted] of levels.entries()) {
				if (wanted === null) continue;
				const level = levelAt(samples, hertz * 2 ** octave * (i + 1), at) - 20 * Math.log10(mt.MT40_LEVEL);
				assert.ok(
					Math.abs(level - wanted) < 1.5,
					`partial ${i + 1} at ${at} s: ${level.toFixed(1)}, real ${wanted}`,
				);
			}
	});
it("has 22 tones that sound, end once the key is let go, and never fill the range", () => {
	assert.equal(mt.MT40_TONES.length, 22);
	for (const [i, name] of mt.MT40_NAMES.entries())
		for (const key of [48, 66, 84]) {
			const samples = mt.mt40Sound(`mt40-${i + 1}`, key, 0.5);
			const peak = peakOf(samples);
			assert.ok(peak > 0.04 && peak < 0.6, `${name} at ${key}: ${peak}`);
			assert.ok(samples.length < 0.55 * RATE && Math.abs(samples.at(-1)) < 0.005, name);
		}
});
it("has no partial above what the sample rate can carry", () => {
	// Folded back, one of the highest key's partials would sound between its own.
	const hertz = 440 * 2 ** ((84 - 69) / 12) * 2;
	const samples = mt.mt40Sound("mt40-7", 84, 0.5);
	assert.ok(levelAt(samples, hertz * 1.5, 0.05) < levelAt(samples, hertz, 0.05) - 50);
});

// MARK: rhythms

it("plays pops as the tables of Casio's patent US 4561338 have it", () => {
	const { pops } = mt.MT40_RHYTHMS;
	// Fig. 4, steps 0 to 7: bass drum, snare, hi-hat. The hats under a snare's stroke can't be told apart in a recording.
	const patent = [
		["kick", "10011000"],
		["snare", "00110010"],
		["hat", "11011101"],
	];
	for (const [kind, bits] of patent)
		assert.equal(
			pops[kind]
				.slice(0, 8)
				.replace(/./g, (mark, i) => (kind === "hat" && i === 3 ? "1" : mark === "x" ? "1" : "0")),
			bits,
			kind,
		);
	// Fig. 6: the bass on C.
	assert.deepEqual(
		mt.mt40Notes("pops", 36).bass.map(([at, , midi]) => [at / 2, midi]),
		[
			[0, 36],
			[3, 36],
			[4, 43],
			[7, 43],
			[8, 36],
			[10, 31],
			[12, 33],
			[14, 35],
		],
	);
});
it("plays the bass of the rock rhythm: three times a run up to the key, then the fourth and the third", () => {
	const { bass } = mt.mt40Notes("rock", 38);
	const bar = [37, 38, 38, 38, 37, 38, 38, 38, 37, 38, 38, 38, 43, 42];
	assert.deepEqual(
		bass.map(([, , midi]) => midi),
		[...bar, ...bar],
	);
	assert.deepEqual(
		bass.slice(0, 14).map(([at]) => at),
		[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14],
	);
});
it("every rhythm has two whole bars for each of its drums, and a bass within them", () => {
	assert.equal(Object.keys(mt.MT40_RHYTHMS).length, 6);
	for (const [name, rhythm] of Object.entries(mt.MT40_RHYTHMS)) {
		for (const kind of ["kick", "snare", "hat", "cymbal", "clave"])
			if (rhythm[kind]) assert.equal(rhythm[kind].length, mt.mt40Steps(rhythm), `${name}: ${kind}`);
		assert.ok(
			rhythm.bass.every(([at]) => at < mt.mt40Steps(rhythm)),
			name,
		);
		const { drums, bass, steps } = mt.mt40Notes(name, 36);
		for (const [at] of [...drums, ...bass]) assert.ok(at >= 0 && at < steps, name);
	}
});

// MARK: drums and bass

it("has a bass drum of 99 Hz that dies away with 17 ms, and claves of 1.6 kHz", () => {
	const kick = mt.mt40Drum("kick");
	assert.ok(levelAt(kick, 99, 0.02, 0.04) > levelAt(kick, 180, 0.02, 0.04) + 10);
	const fall = 20 * Math.log10(peakOf(kick, 0.01, 0.02) / peakOf(kick, 0.05, 0.06));
	assert.ok(Math.abs(fall - (0.04 / 0.0175) * 8.686) < 2, `${fall} dB in 40 ms`);
	const clave = mt.mt40Drum("clave");
	assert.ok(levelAt(clave, 1610, 0.005, 0.01) > levelAt(clave, 800, 0.005, 0.01) + 12);
});
it("has a cymbal that rings on where the hi-hat has ended", () => {
	assert.ok(peakOf(mt.mt40Drum("hat"), 0.06) < 0.002);
	assert.ok(peakOf(mt.mt40Drum("cymbal"), 0.1, 0.2) > 0.002);
});
it("lets a rhythm's bass die away by itself, twice as fast in rock, and a held one stay", () => {
	const long = mt.mt40Sound("mt40-bass-long", 36, 2);
	const short = mt.mt40Sound("mt40-bass-short", 36, 2);
	assert.ok(Math.abs(long.length / short.length - 2) < 0.01);
	assert.ok(long.length < 0.7 * RATE);
	const held = mt.mt40Sound("mt40-bass", 36, 2);
	assert.ok(Math.abs(peakOf(held, 0.2, 0.4) / peakOf(held, 1.6, 1.8) - 1) < 0.02);
	assert.ok(Math.abs(held.at(-1)) < 0.01);
});
it("makes a clip of its drums by their notes, and leaves out notes that are no drum", () => {
	const clip = (notes) => mt.synthNotes({ sound: "mt40-drums", bars: 1, notes }, 0.1);
	const samples = clip([
		[0, 1, 36, 100],
		[8, 1, 60, 100],
	]);
	assert.ok(peakOf(samples, 0, 0.05) > 0.2);
	assert.equal(peakOf(samples, 0.8, 1.6), 0);
});
/** The partial of `samples` near `hertz`: its exact pitch and size, over the second from 0.2 s on. */
function partialNear(samples, hertz) {
	const from = Math.round(0.2 * RATE);
	const size = (hertz) => {
		let [re, im] = [0, 0];
		for (let i = 0; i < RATE; i++) {
			const value = samples[from + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / RATE));
			re += value * Math.cos((2 * Math.PI * hertz * i) / RATE);
			im += value * Math.sin((2 * Math.PI * hertz * i) / RATE);
		}
		return (Math.hypot(re, im) * 4) / RATE;
	};
	let best = [hertz, 0];
	for (let cents = -14; cents <= 6; cents += 0.5) {
		const at = hertz * 2 ** (cents / 1200);
		const found = size(at);
		if (found > best[1]) best = [at, found];
	}
	return { cents: 1200 * Math.log2(best[0] / hertz), size: best[1] };
}
it("is out of tune as the real one is: its low keys flat by some cents against its high ones", () => {
	// Against the G of the third octave; measured on the recordings.
	for (const [midi, cents] of [
		[48, -5.4],
		[60, -3.5],
		[67, 0],
	]) {
		const { cents: found } = partialNear(mt.mt40Sound("mt40-8", midi, 1.5), 440 * 2 ** ((midi - 69) / 12));
		assert.ok(Math.abs(found - cents) < 0.8, `${midi}: ${found}`);
	}
});
it("lets the bass's square lean a little: faint even partials that grow with the pitch", () => {
	// Measured: the second lies 44 dB below the first on the lowest C, 37 dB on the D above.
	for (const [midi, db] of [
		[36, -44],
		[50, -37],
	]) {
		const hertz = 440 * 2 ** ((midi - 69) / 12);
		const samples = mt.mt40Sound("mt40-bass", midi, 1.5);
		const found = 20 * Math.log10(partialNear(samples, hertz * 2).size / partialNear(samples, hertz).size);
		assert.ok(Math.abs(found - db) < 2.5, `${midi}: ${found} dB`);
	}
});
