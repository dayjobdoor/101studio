// What moves the visuals, on sounds whose hits and parts are known: node --test studio/test/visual-ear.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { CORE } from "../parts.mjs";

const core = CORE.map((f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8")).join("\n");
const { createEar, decibelsAt, earHears, steadyWaveStart, synthDrum } = new Function(
	`${core}\nreturn {createEar,decibelsAt,earHears,steadyWaveStart,synthDrum}`,
)();
const RATE = 44100;

const silence = (seconds) => new Float32Array(seconds * RATE);
const put = (into, sound, at, gain = 1) => {
	const from = Math.round(at * RATE);
	for (let i = 0; i < sound.length && from + i < into.length; i++) into[from + i] += sound[i] * gain;
};
const hum = (into, hz, from, until, gain) => {
	for (let i = Math.round(from * RATE); i < until * RATE; i++)
		into[i] += gain * Math.sin((2 * Math.PI * hz * i) / RATE);
};
/** Shows `samples` to a new ear as a film at `fps` does; `each` sees it after every frame. */
function listen(samples, { fps = 30, bpm = 120, each = () => {} } = {}) {
	const ear = createEar();
	for (let frame = 0; frame < (samples.length / RATE) * fps; frame++) {
		const at = Math.round((frame / fps) * RATE);
		const from = Math.max(0, at - 2048);
		const heard = new Float32Array(2048);
		heard.set(samples.subarray(from, at), 2048 - (at - from));
		const beat = bpm ? (frame / fps / 60) * bpm : null;
		earHears(ear, { decibels: decibelsAt(samples, at), samples: heard, rate: RATE, seconds: 1 / fps, beat });
		each(ear, frame / fps);
	}
	return ear;
}
/** When `drum` was hit, by the ear. */
function hitsOf(samples, drum, fps) {
	const times = [];
	let count = 0;
	listen(samples, {
		fps,
		each: (ear, time) => {
			if (ear.hits[drum] > count) times.push(time);
			count = ear.hits[drum];
		},
	});
	return times;
}
/** A one drop: the hi-hat on every half beat, rim and kick on the third beat. */
function oneDrop(seconds) {
	const out = silence(seconds);
	hum(out, 55, 0, seconds, 0.12);
	for (let bar = 0; bar * 2 < seconds; bar++) {
		put(out, synthDrum("kick"), bar * 2 + 1, 0.8);
		for (let i = 0; i < 8; i++) put(out, synthDrum("hat"), bar * 2 + i / 4, 0.3);
	}
	return out;
}
it("draws the spectrum of an output that reaches less high than it, and after silence", () => {
	for (const rate of [16000, 24000, 44100]) {
		const ear = createEar();
		for (const level of [-Infinity, -30, -30])
			earHears(ear, { decibels: new Float32Array(1024).fill(level), rate, seconds: 1 / 30, beat: null });
		assert.ok(
			ear.columns.every((height) => height >= 0 && height <= 1),
			`at ${rate} Hz: ${ear.columns}`,
		);
		assert.ok(ear.columns[60] > 0.3, "what is in it is seen");
	}
});
const near = (times, wanted, within) =>
	wanted.filter((time) => times.some((one) => one >= time - 0.001 && one - time < within)).length;

for (const fps of [30, 60])
	it(`hears each kick of a one drop within 70 ms at ${fps} frames a second`, () => {
		const kicks = hitsOf(oneDrop(12), "kick", fps);
		assert.equal(near(kicks, [3, 5, 7, 9, 11], 0.07), 5, String(kicks));
		assert.ok(kicks.length <= 7, String(kicks));
	});

it("hears a snare apart from the kick before it", () => {
	const out = silence(9);
	for (let beat = 0; beat < 18; beat++) put(out, synthDrum(beat % 2 ? "snare" : "kick"), beat / 2, 0.8);
	const snares = hitsOf(out, "snare");
	assert.equal(near(snares, [2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5], 0.07), 7, String(snares));
	assert.equal(near(snares, [3, 4, 5, 6, 7, 8], 0.2), 0, String(snares));
});

it("hears no hits in a held note", () => {
	const out = silence(6);
	hum(out, 60, 0, 6, 0.4);
	const late = hitsOf(out, "kick").filter((time) => time > 0.5);
	assert.deepEqual(late, []);
});

it("lets the light of a kick fall away before the next beat", () => {
	const out = silence(3);
	put(out, synthDrum("kick"), 1, 0.8);
	const lights = [];
	listen(out, { each: (ear, time) => lights.push([time, ear.kick]) });
	const at = (seconds) => lights.find(([time]) => time >= seconds)[1];
	assert.ok(at(1.04) > 0.7, `${at(1.04)}`);
	assert.ok(at(1.5) < 0.12, `${at(1.5)}`);
});

it("measures a quiet song by its own loudest", () => {
	const quiet = oneDrop(8).map((sample) => sample * 0.05);
	const [loud, low] = [oneDrop(8), quiet].map((samples) => listen(samples).energy);
	assert.ok(low > 0.1, `${low}`);
	assert.ok(Math.abs(loud - low) < 0.12, `${loud} ${low}`);
});

it("counts a new part when the band comes in, on the bar line", () => {
	const out = silence(32);
	hum(out, 440, 0, 32, 0.02);
	for (let beat = 32; beat < 64; beat++) put(out, synthDrum("kick"), beat / 2, 0.9);
	for (let i = 64; i < 128; i++) put(out, synthDrum("hat"), i / 4, 0.4);
	hum(out, 55, 16, 32, 0.4);
	const parts = [];
	let count = 0;
	listen(out, {
		each: (ear, time) => {
			if (ear.section > count) parts.push([time, ear.beat % 4]);
			count = ear.section;
		},
	});
	assert.equal(parts.length, 1, JSON.stringify(parts));
	assert.ok(parts[0][0] > 16 && parts[0][0] < 21, JSON.stringify(parts));
	assert.ok(parts[0][1] < 0.1, JSON.stringify(parts));
});

it("walks on by itself where nothing gives a beat", () => {
	assert.ok(Math.abs(listen(silence(8), { bpm: 0 }).beat - 10) < 0.1);
});

it("starts a held tone's wave at the same place of its swing", () => {
	const starts = [0, 300, 700].map((shift) => {
		const samples = Float32Array.from({ length: 2048 }, (_, i) => Math.sin((2 * Math.PI * (i + shift)) / 441));
		const start = steadyWaveStart(samples, 1024);
		return (((start + shift) % 441) + 441) % 441;
	});
	assert.ok(Math.max(...starts) - Math.min(...starts) < 4, String(starts));
});
