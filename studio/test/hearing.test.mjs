// How well the studio hears, scored as the field scores it, on sounds whose answers are known: node --test studio/test/hearing.test.mjs
// Tempo and key as in MIREX, beats and onsets as in mir_eval, loudness with the signals of EBU Tech 3341.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { CORE } from "../parts.mjs";

const core = CORE.map((f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8")).join("\n");
const { asMonoBuffer, detectKey, detectOnsets, detectPitch, detectTempo, hummingToNotes, ...studio } = new Function(
	`${core}\nreturn {asMonoBuffer,detectKey,detectOnsets,detectPitch,detectTempo,hummingToNotes,findBarStart,findSamples,fingerprint,printTimes,recognizeSong,limitPeaks,measureLoudness,synthDrum,truePeak,tuneVoice}`,
)();
const RATE = 44100;
const hzOf = (midi) => 440 * 2 ** ((midi - 69) / 12);
const cents = (hz, wanted) => 1200 * Math.log2(hz / wanted);
const share = (list) => list.filter(Boolean).length / list.length;
function chance(seed) {
	let state = seed;
	return () => (state = (state * 16807 + 11) % 2147483647) / 2147483647;
}
const mixIn = (into, sound, at, gain = 1) => {
	const from = Math.round(at * RATE);
	for (let i = Math.max(0, -from); i < sound.length && from + i < into.length; i++) into[from + i] += sound[i] * gain;
};
/** A tone with the overtones of `partials`, faded at both ends. `hz` may be a function of the time. */
function tone(hz, seconds, partials, { decay = 0 } = {}) {
	const out = new Float32Array(Math.round(seconds * RATE));
	let phase = 0;
	for (let i = 0; i < out.length; i++) {
		const time = i / RATE;
		phase += (2 * Math.PI * (typeof hz === "function" ? hz(time) : hz)) / RATE;
		let sum = 0;
		for (let k = 0; k < partials.length; k++) sum += partials[k] * Math.sin((k + 1) * phase);
		out[i] = sum * Math.min(1, i / 400, (out.length - i) / 900) * Math.exp(-time * decay);
	}
	return out;
}

const BEATS = {
	house: { kick: "x...x...x...x...", clap: "....x.......x...", hat: "..x...x...x...x." },
	boombap: { kick: "x..x..x...x.....", snare: "....x.......x...", hat: "x.x.x.x.x.x.x.x." },
	onedrop: { kick: "........x.......", rim: "........x.......", hat: "x.x.x.x.x.x.x.x." },
	dancehall: { kick: "x..x....x..x....", snare: "......x.......x.", hat: "x.x.x.x.x.x.x.x." },
	dnb: { kick: "x.........x.....", snare: "....x.......x...", hat: "x.x.x.x.x.x.x.x." },
	rock: { kick: "x.......x.x.....", snare: "....x.......x...", hat: "x.x.x.x.x.x.x.x." },
	trap: { kick: "x......x..x.....", clap: "........x.......", hat: "xxxxxxxxxxxxxxxx" },
};
const TEMPOS = {
	house: [118.3, 126, 133.3],
	boombap: [84.3, 91, 97.3],
	onedrop: [68.3, 74, 80.3],
	dancehall: [92.3, 100, 107.3],
	dnb: [168.3, 174],
	rock: [104.3, 128, 146.3],
	trap: [68.3, 72],
};
/** Drums, bass and an offbeat chord, or drums alone, the first bar at 0.37 s. */
function band(style, bpm, seconds, withNotes = true) {
	const out = new Float32Array(RATE * seconds);
	const step = 60 / bpm / 4;
	const drums = Object.fromEntries(Object.keys(BEATS[style]).map((kind) => [kind, studio.synthDrum(kind)]));
	for (let k = 0; 0.37 + k * step < seconds; k++) {
		const at = 0.37 + k * step;
		for (const [kind, row] of Object.entries(BEATS[style]))
			if (row[k % 16] === "x") mixIn(out, drums[kind], at, kind === "hat" ? 0.25 : 0.7);
		if (!withNotes) continue;
		const root = [9, 2, 4, 9][Math.floor(k / 16) % 4];
		if (k % 8 === 0) mixIn(out, tone(hzOf(36 + root), step * 6, [0.35, 0.14], { decay: 2 }), at);
		if (k % 8 === 4)
			for (const third of [0, 3, 7])
				mixIn(out, tone(hzOf(60 + root + third), step * 3, [0.08, 0.03], { decay: 2 }), at);
	}
	return out;
}

it("DJ: finds tempo and beat in seven styles, half and double counted as right, as every DJ program does", () => {
	const found = [];
	const missed = [];
	for (const [style, tempos] of Object.entries(TEMPOS))
		for (const bpm of tempos) {
			const grid = detectTempo(asMonoBuffer(band(style, bpm, 40), RATE));
			const times = [1, 2, 0.5].find((times) => Math.abs(grid.bpm / (bpm * times) - 1) < 0.001);
			const beat = 60 / bpm / Math.max(1, times ?? 1);
			const away = Math.abs(((((grid.off - 0.37) % beat) + beat * 1.5) % beat) - beat / 2);
			found.push(!!times && away < 0.02);
			if (!found.at(-1)) missed.push(`${style} ${bpm}: ${grid.bpm}, ${(away * 1000).toFixed(0)} ms off`);
		}
	assert.equal(share(found), 1, missed.join("; "));
});

it("DJ: finds the key of all 24, sharp or flat records too", () => {
	const names = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
	const scales = { "": [0, 2, 4, 5, 7, 9, 11], m: [0, 2, 3, 5, 7, 8, 10] };
	const random = chance(3);
	const wrong = [];
	for (const [suffix, scale] of Object.entries(scales))
		for (let key = 0; key < 12; key++) {
			const detune = (key % 3) * 0.15 - 0.15;
			const x = new Float32Array(RATE * 16).map(() => (random() - 0.5) * 0.02);
			for (let bar = 0; bar < 8; bar++)
				for (const third of [0, 2, 4]) {
					const step = [0, 3, 4, 0][bar % 4] + third;
					const midi = 60 + key + detune + scale[step % 7] + 12 * Math.floor(step / 7);
					mixIn(x, tone(hzOf(midi), 2, [0.1, 0.05, 0.025]), bar * 2);
				}
			const heard = detectKey(asMonoBuffer(x, RATE));
			if (heard.key !== names[key] + suffix || Math.abs(heard.cents - detune * 100) > 4)
				wrong.push(`${names[key]}${suffix} ${detune}: ${heard.key} ${heard.cents}`);
		}
	assert.deepEqual(wrong, []);
});

it("sampler: finds a break whole, also in the last bar", () => {
	const x = band("rock", 120, 40.37);
	const beats = Float32Array.from({ length: 81 }, (_, i) => 0.37 + i / 2);
	// Drums alone in the last bar.
	const drums = band("rock", 120, 40.37, false);
	x.set(drums.subarray(Math.round(38.37 * RATE)), Math.round(38.37 * RATE));
	const last = studio.findSamples(asMonoBuffer(x, RATE), beats).breaks.find(({ a }) => Math.abs(a - 38.37) < 0.01);
	assert.ok(last, "the last bar is a break");
	assert.ok(Math.abs(last.b - last.a - last.beats / 2) < 0.01, `${last.beats} beats in ${last.b - last.a} s`);
});
it("sampler: finds where hits start among a held bass, to slice them", () => {
	const random = chance(11);
	const x = tone(55, 12, [0.1]);
	const hits = [];
	for (let at = 0.5; at < 11.5; at += 0.18 + random() * 0.35) {
		hits.push(at);
		mixIn(x, studio.synthDrum(["kick", "snare", "hat", "rim"][Math.floor(random() * 4)]), at, 0.3 + 0.6 * random());
	}
	const heard = [...detectOnsets(asMonoBuffer(x, RATE))];
	const right = hits.filter((at) => heard.some((time) => Math.abs(time - at) < 0.025)).length;
	const [precision, recall] = [right / heard.length, right / hits.length];
	const score = (2 * precision * recall) / (precision + recall);
	assert.ok(score > 0.93, `F ${score.toFixed(3)}`);
	// A slice may start a little before its hit, never after: that would cut the attack off.
	const late = hits.flatMap((at) => heard.filter((time) => Math.abs(time - at) < 0.025).map((time) => time - at));
	assert.ok(Math.max(...late) <= 0.001, `cut ${(Math.max(...late) * 1000).toFixed(1)} ms into a hit`);
});

it("voice: hears pitch to three cents from a low man to a high woman, in noise", () => {
	const random = chance(5);
	const partials = Array.from({ length: 10 }, (_, k) => 0.25 / (k + 1));
	for (const midi of [40, 45, 50, 55, 60, 64, 69, 74, 79, 83])
		for (const noise of [0, 0.02, 0.05]) {
			const x = tone(hzOf(midi), 0.1, partials)
				.subarray(700, 3700)
				.map((v) => v + (random() - 0.5) * 2 * noise);
			const { hz } = detectPitch(x, RATE);
			assert.ok(hz && Math.abs(cents(hz, hzOf(midi))) < 3, `${midi} in ${noise}: ${hz && cents(hz, hzOf(midi))}`);
		}
	assert.equal(detectPitch(new Float32Array(3000), RATE).hz, 0, "silence has none");
	assert.equal(
		detectPitch(
			Float32Array.from({ length: 3000 }, () => random() - 0.5),
			RATE,
		).hz,
		0,
		"noise has none",
	);
});

it("voice: writes down a hum, off key, wavering, and with one pitch sung twice", () => {
	const tune = [
		[0, 4, 60],
		[4, 4, 64],
		[8, 2, 67],
		[10, 2, 67],
		[12, 4, 65],
		[18, 2, 62],
		[20, 4, 60],
	];
	const step = 60 / 96 / 4;
	for (const [off, waver] of [
		[0, 0],
		[0.35, 0],
		[-0.3, 0.35],
	]) {
		const x = new Float32Array(RATE * 6);
		for (const [at, length, midi] of tune)
			mixIn(
				x,
				tone(
					(time) => hzOf(midi + off + waver * Math.sin(2 * Math.PI * 5.5 * time)),
					length * step * 0.92,
					[0.2, 0.1, 0.06],
				),
				0.4 + at * step,
			);
		assert.deepEqual(hummingToNotes(x, RATE, 96), tune, `${off} off, wavering ${waver}`);
	}
	// A long note that swells and wavers stays one.
	const long = tone((time) => hzOf(62 + 0.4 * Math.sin(2 * Math.PI * 5 * time)), 3, [0.2, 0.1]).map(
		(v, i) => v * (1 - 0.25 * Math.sin((2 * Math.PI * 5 * i) / RATE)),
	);
	assert.equal(hummingToNotes(long, RATE, 96).length, 1);
});

it("voice: tunes a note to the nearest of the scale", () => {
	const major = [0, 2, 4, 5, 7, 9, 11];
	for (const [sung, wanted] of [
		[57.4, 57],
		[59.65, 60],
		[63.2, 64],
		[69, 69],
	]) {
		const x = tone(hzOf(sung), 2, [0.3, 0.15, 0.1]);
		const tuned = studio.tuneVoice([x], RATE, { scale: major, ms: 20 });
		const [y] = tuned.chs ?? tuned;
		assert.equal(y.length, x.length);
		const { hz } = detectPitch(y.slice(RATE, RATE + 4000), RATE);
		assert.ok(
			Math.abs(cents(hz, hzOf(wanted))) < 5,
			`${sung}: ${cents(hz, hzOf(wanted)).toFixed(1)} cents from ${wanted}`,
		);
	}
});

it("master: measures the test signals of EBU Tech 3341 as a meter must", () => {
	const signal = (parts) => {
		const x = new Float32Array(parts.reduce((sum, [, seconds]) => sum + seconds, 0) * RATE);
		let i = 0;
		for (const [level, seconds] of parts)
			for (let until = i + seconds * RATE; i < until; i++)
				x[i] = 10 ** (level / 20) * Math.sin((2 * Math.PI * 1000 * i) / RATE);
		return [x, x];
	};
	for (const [wanted, parts] of [
		[-23, [[-23, 20]]],
		[-33, [[-33, 20]]],
		[-23, [[-36, 10], [-23, 60], [-36, 10]]], // biome-ignore format: a signal a line
		[-23, [[-72, 10], [-36, 10], [-23, 60], [-36, 10], [-72, 10]]], // biome-ignore format: a signal a line
	]) {
		const heard = studio.measureLoudness(signal(parts), RATE);
		assert.ok(Math.abs(heard - wanted) <= 0.1, `${JSON.stringify(parts)}: ${heard}, not ${wanted}`);
	}
	const full = tone(997, 6, [1]);
	const one = studio.measureLoudness([full], RATE);
	assert.ok(Math.abs(one + 3.01) <= 0.1, `full scale in one channel: ${one}, not -3.01`);
	// A quarter of the rate, 45 degrees on: every sample lies below the peak between them.
	const between = Float32Array.from({ length: RATE }, (_, i) => 0.5 * Math.sin((Math.PI * i) / 2 + Math.PI / 4));
	const peak = 20 * Math.log10(studio.truePeak([between]));
	assert.ok(peak > -6.4 && peak < -5.8, `true peak ${peak.toFixed(2)}, not -6 +0.2 -0.4`);
	// What the limiter lets out stays under its ceiling between the samples too, measured eight times as finely.
	const loud = Float32Array.from({ length: RATE * 2 }, (_, i) =>
		[997, 5513, 11025, 14003].reduce((sum, hz) => sum + 0.4 * Math.sin((2 * Math.PI * hz * i) / RATE + hz), 0),
	);
	const [held] = studio.limitPeaks([loud], RATE, 1.6, 0.891);
	let highest = 0;
	for (let i = 40; i < held.length - 40; i++)
		for (let eighth = 0; eighth < 8; eighth++) {
			let sum = 0;
			for (let k = -20; k <= 20; k++) {
				const away = Math.PI * (k - eighth / 8);
				sum += held[i + k] * (away ? (Math.sin(away) / away) * (0.5 + 0.5 * Math.cos(away / 21)) : 1);
			}
			highest = Math.max(highest, Math.abs(sum));
		}
	assert.ok(
		20 * Math.log10(highest / 0.891) < 0.3,
		`${(20 * Math.log10(highest / 0.891)).toFixed(2)} dB over the ceiling`,
	);
});
it("says where in a mix of more than 50 minutes a song is heard", () => {
	const random = chance(5);
	const clip = new Float32Array(RATE * 8);
	for (let k = 0; k < 32; k++) mixIn(clip, tone(200 + 1500 * random(), 0.4, [1, 0.5, 0.3], { decay: 4 }), k / 4, 0.4);
	const print = studio.fingerprint(clip, RATE);
	// As the print of a whole mix is kept: what sounds after 3200 seconds, after something that sounds after 3000.
	const places = [3000, 3200].map((seconds) => Math.round((seconds * 11025) / 512));
	const kept = { h: [1, ...print.h], t: Uint16Array.from([places[0], ...print.t.map((time) => time + places[1])]) };
	const book = new Map();
	studio.printTimes(kept).forEach((time, i) => {
		book.set(kept.h[i], [...(book.get(kept.h[i]) ?? []), 0, time]);
	});
	const found = studio.recognizeSong(book, clip, RATE);
	assert.equal(found.song, 0);
	assert.ok(found.sure);
	assert.ok(Math.abs(found.at - 3200) < 1, `at ${found.at} s`);
});
