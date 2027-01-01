// The microKORG simulator: its programs as the instrument's own bytes, after KORG's MIDI implementation 1.4, and whether each
// part of its sound does what the manual says of it. node --test studio/test/microkorg.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { CORE } from "../parts.mjs";

const core = CORE.map((f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8")).join("\n");
const mk = new Function(
	`${core}\nreturn {MicroKorg,MK_BANKS,MK_COMMON,MK_DWGS,MK_NOTES,MK_PROGRAMS,MK_TIMBRE,MK_VOCODER,cleanMkProgram,mkAsk,mkBytesOf,mkControlled,mkControlOf,mkDumpOf,mkFromMidi,mkProgramFor,mkProgramOf,mkProgramsIn,mkToMidi,mkWave,synthMkClip}`,
)();
const RATE = 44100;
const init = (one = {}, all = {}, more = {}) => mk.cleanMkProgram({ one, all, ...more });
/** Plays `keys` for `seconds` and answers the left side; `input` [seconds] => the microphone. */
function play(program, keys, seconds = 0.6, { hold = seconds, input = null, both = false, set = () => {} } = {}) {
	const synth = new mk.MicroKorg(RATE);
	synth.setProgram(program);
	set(synth);
	const count = Math.ceil((seconds * RATE) / 32) * 32;
	const [left, right] = [new Float32Array(count), new Float32Array(count)];
	const voice = input && Float32Array.from({ length: count }, (_, i) => input(i / RATE));
	for (const key of keys) synth.noteOn(key, 100);
	const end = Math.min(count, Math.round((hold * RATE) / 32) * 32);
	synth.process(left.subarray(0, end), right.subarray(0, end), voice?.subarray(0, end));
	for (const key of keys) synth.noteOff(key);
	if (end < count) synth.process(left.subarray(end), right.subarray(end), voice?.subarray(end));
	return both ? [left, right] : left;
}
const part = (samples, from, to) => samples.subarray(Math.round(from * RATE), Math.round(to * RATE));
const rms = (samples) => Math.sqrt(samples.reduce((sum, one) => sum + one * one, 0) / samples.length);
/** The level at `hertz` in dB, over the middle of the samples. */
function levelAt(samples, hertz) {
	let [re, im, sum] = [0, 0, 0];
	for (const [i, value] of samples.entries()) {
		const weight = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / samples.length);
		re += value * weight * Math.cos((2 * Math.PI * hertz * i) / RATE);
		im += value * weight * Math.sin((2 * Math.PI * hertz * i) / RATE);
		sum += weight;
	}
	return 20 * Math.log10((2 * Math.hypot(re, im)) / sum + 1e-9);
}
const C4 = 261.63;

// MARK: KORG's data

it("writes each parameter where KORG's table has it", () => {
	const bytes = mk.mkBytesOf(
		init(
			{
				wave1: 5,
				dwgs: 41,
				cutoff: 77,
				eg1int: -20,
				wave2: 1,
				oscmod: 3,
				src2: 4,
				dst2: 5,
				int2: 63,
				lfo1wave: 3,
				lfo1sync: 2,
				dist: 1,
			},
			{
				deltype: 2,
				delsync: 1,
				delnote: 9,
				higain: -5,
				arp: 1,
				latch: 1,
				arptype: 4,
				range: 2,
				swing: -30,
				last: 5,
				steps: 0b1011,
			},
			{ name: "Table Check", tempo: 300 },
		),
	);
	assert.equal(bytes.length, 254);
	assert.equal(String.fromCharCode(...bytes.slice(0, 11)), "Table Check");
	const at = (place) => bytes[place];
	assert.deepEqual(
		{
			lastStep: at(14) & 7,
			steps: at(15),
			mode: at(16) >> 4,
			delay: at(19),
			delayType: at(22),
			highGain: at(27),
			tempo: at(30) * 256 + at(31),
			arp: at(32) >> 6,
			type: at(33) & 15,
			range: at(33) >> 4,
			swing: at(36),
		},
		{
			lastStep: 5,
			steps: 11,
			mode: 0,
			delay: 128 + 9,
			delayType: 2,
			highGain: 59,
			tempo: 300,
			arp: 3,
			type: 4,
			range: 2,
			swing: 226,
		},
	);
	const timbre = (place) => bytes[38 + place];
	assert.deepEqual(
		[
			timbre(0),
			timbre(7),
			timbre(10),
			timbre(12),
			timbre(20),
			timbre(22),
			timbre(27) & 1,
			timbre(38),
			timbre(46),
			timbre(47),
		],
		[255, 5, 41, 0x31, 77, 44, 1, 0x23, 0x54, 127],
	);
});
it("brings every program through the instrument's bytes and MIDI unchanged", () => {
	for (const raw of mk.MK_PROGRAMS) {
		const program = mk.cleanMkProgram(raw);
		assert.equal(program.name, raw.name, "a name fits the instrument's twelve letters");
		const message = mk.mkDumpOf(program, 3);
		assert.equal(message.length, 291 + 6, "KORG gives 291 bytes for one program, within the header and the end");
		assert.deepEqual(message.slice(0, 5), [0xf0, 0x42, 0x33, 0x58, 0x40]);
		assert.ok(
			message.slice(1, -1).every((byte) => byte < 128),
			"no byte within is a status",
		);
		assert.deepEqual(mk.mkProgramsIn(message), [program]);
	}
});
it("reads all 128 programs of a dump, with other messages around it", () => {
	const all = new Uint8Array(254 * 128);
	for (let i = 0; i < 128; i++) all.set(mk.mkBytesOf(init({ cutoff: i }, {}, { name: `P${i}` })), i * 254);
	const data = mk.mkToMidi(all);
	assert.equal(data.length, 37157, "as long as KORG says");
	const file = [0xf0, 0x7e, 0, 6, 1, 0xf7, 0xf0, 0x42, 0x30, 0x58, 0x4c, ...data, 0xf7];
	const programs = mk.mkProgramsIn(file);
	assert.equal(programs.length, 128);
	assert.deepEqual([programs[0].name, programs[127].name, programs[127].one.cutoff], ["P0", "P127", 127]);
	assert.deepEqual(mk.mkProgramsIn([0xf0, 0x41, 0x30, 0x58, 0x40, 1, 2, 0xf7]), []);
	assert.deepEqual(mk.mkProgramsIn([0xf0, 0x42, 0x30, 0x58, 0x40, 1, 2]), []);
});
it("asks the instrument with KORG's messages", () => {
	assert.deepEqual(mk.mkAsk("current", 0), [0xf0, 0x42, 0x30, 0x58, 0x10, 0xf7]);
	assert.deepEqual(mk.mkAsk("all", 15), [0xf0, 0x42, 0x3f, 0x58, 0x1c, 0xf7]);
});
it("understands the control changes the instrument ships with, both ways", () => {
	const program = init();
	const set = (controller, value) => mk.mkControlled(program, controller, value);
	assert.deepEqual(set(74, 64), { part: "one", key: "cutoff", value: 64 });
	assert.deepEqual(set(79, 64), { part: "one", key: "eg1int", value: 0 });
	assert.deepEqual(set(77, 95), { part: "one", key: "wave1", value: 5 });
	assert.deepEqual(set(83, 96), { part: "one", key: "filter", value: 3 });
	assert.deepEqual(set(82, 85), { part: "one", key: "oscmod", value: 2 });
	assert.deepEqual(set(94, 30), { part: "all", key: "deldepth", value: 30 });
	assert.equal(set(3, 1), null);
	// What is sent for a value sets that value again.
	for (const mode of ["single", "vocoder"])
		for (const [where, table] of [
			["one", mode === "vocoder" ? mk.MK_VOCODER : mk.MK_TIMBRE],
			["all", mk.MK_COMMON],
		])
			for (const [key, { min, max, cc }] of Object.entries(table)) {
				if (cc === undefined) continue;
				for (const value of [min, Math.round((min + max) / 2), max]) {
					const one = mk.cleanMkProgram({ mode, [where]: { [key]: value } });
					const [controller, sent] = mk.mkControlOf(one, where, key);
					const wanted = value + 0;
					assert.deepEqual(
						mk.mkControlled(one, controller, sent),
						{ part: where, key, value: wanted },
						`${mode} ${key} ${value}`,
					);
				}
			}
});
it("reads a knob as what it chooses while the program follows the tempo or plays a digital wave", () => {
	const program = init({ wave1: 5, lfo1tempo: 1 }, { delsync: 1 });
	// The last of KORG's notes *3-2, *3-9 and *3-10, and where their second one begins.
	for (const [controller, sent, part, key, value] of [
		[15, 127, "one", "dwgs", 63],
		[15, 2, "one", "dwgs", 1],
		[27, 127, "one", "lfo1note", 14],
		[27, 9, "one", "lfo1note", 1],
		[27, 8, "one", "lfo1note", 0],
		[13, 127, "all", "delnote", 14],
	]) {
		assert.deepEqual(mk.mkControlled(program, controller, sent), { part, key, value });
		const set = { ...program, [part]: { ...program[part], [key]: value } };
		const [back, again] = mk.mkControlOf(set, part, key);
		assert.equal(back, controller);
		assert.deepEqual(mk.mkControlled(program, back, again), { part, key, value });
	}
	assert.equal(mk.mkControlled(init(), 27, 127).key, "lfo1freq");
	assert.equal(mk.mkControlOf(init(), "one", "dwgs"), null);
});
it("lets a clip's notes end an arpeggio that is latched", () => {
	const { all } = mk.mkProgramFor("microkorg", init({}, { arp: 1, latch: 1 }));
	assert.deepEqual([all.arp, all.latch], [1, 0]);
});
it("makes a whole program of whatever it is given", () => {
	for (const raw of [
		null,
		{},
		{ mode: "x", tempo: 1e9, one: { cutoff: -5, wave1: "a" }, all: null, held: [1] },
		{ mode: "layer" },
	]) {
		const program = mk.cleanMkProgram(raw);
		assert.deepEqual(mk.cleanMkProgram(program), program);
		assert.ok(play(program, [60], 0.05).every(Number.isFinite));
	}
});

// MARK: sound

it("plays the key it is given, whichever wave", () => {
	for (const wave1 of [0, 1, 2, 3, 5]) {
		const sound = part(play(init({ wave1 }), [60]), 0.1, 0.5);
		assert.ok(levelAt(sound, C4) > levelAt(sound, C4 * 1.06) + 25, `wave ${wave1}`);
		assert.ok(levelAt(sound, C4) > -40, `wave ${wave1}`);
	}
});
it("turns a saw into one an octave higher, and a triangle into one a twelfth higher, by control 1", () => {
	const saw = part(play(init({ wave1: 0, ctrl1: 127 }), [60]), 0.1, 0.5);
	assert.ok(levelAt(saw, C4 * 2) > levelAt(saw, C4) + 25);
	const triangle = part(play(init({ wave1: 2, ctrl1: 127 }), [60]), 0.1, 0.5);
	assert.ok(levelAt(triangle, C4 * 3) > levelAt(triangle, C4) + 25);
});
it("makes a square's pulse narrower until nothing is left", () => {
	assert.ok(rms(part(play(init({ wave1: 1, ctrl1: 127 }), [60]), 0.1, 0.5)) < 1e-3);
	const square = part(play(init({ wave1: 1, ctrl1: 0 }), [60]), 0.1, 0.5);
	assert.ok(levelAt(square, C4 * 3) > levelAt(square, C4 * 2) + 25, "a half wide one has odd partials alone");
});
it("filters at 24 and 12 dB an octave, and from below", () => {
	// White noise through each type, an octave and two above the cutoff.
	const slope = (filter) => {
		const sound = part(play(init({ wave1: 3, level1: 0, noise: 127, filter, cutoff: 64 }), [60], 2.2), 0.2, 2.2);
		const around = (hertz) => {
			let sum = 0;
			for (let i = 0; i < 40; i++) sum += 10 ** (levelAt(sound, hertz * (0.9 + i * 0.005)) / 10);
			return 10 * Math.log10(sum / 40);
		};
		return around(5200) - around(2600);
	};
	const [steep, gentle, , high] = [0, 1, 2, 3].map(slope);
	assert.ok(steep < -19 && steep > -29, `24 dB: ${steep}`);
	assert.ok(gentle < -9 && gentle > -15, `12 dB: ${gentle}`);
	assert.ok(Math.abs(high) < 3, `high pass: ${high}`);
});
it("tracks the keyboard one to one at +48", () => {
	const ring = (key) => {
		const sound = part(
			play(init({ level1: 0, noise: 30, cutoff: 70, reso: 125, track: 48, filter: 1 }), [key], 1),
			0.3,
			1,
		);
		let best = 0;
		for (let hertz = 200; hertz < 6000; hertz *= 1.01)
			if (!best || levelAt(sound, hertz) > levelAt(sound, best)) best = hertz;
		return best;
	};
	const ratio = ring(72) / ring(60);
	assert.ok(Math.abs(Math.log2(ratio) - 1) < 0.08, `${ratio}`);
});
it("fades in and out by the amplifier's envelope", () => {
	const slow = play(init({ a2: 80, r2: 0 }), [60], 0.8, { hold: 0.6 });
	assert.ok(rms(part(slow, 0.0, 0.05)) < rms(part(slow, 0.45, 0.5)) * 0.4);
	assert.ok(rms(part(slow, 0.7, 0.8)) < 1e-4, "let go it ends");
	const ringing = play(init({ r2: 90 }), [60], 0.8, { hold: 0.3 });
	assert.ok(rms(part(ringing, 0.4, 0.5)) > 0.003);
});
it("syncs and rings the second oscillator to the first", () => {
	const only2 = (more) => part(play(init({ level1: 0, level2: 127, semi2: 7, ...more }), [60]), 0.1, 0.5);
	const [free, synced] = [only2({}), only2({ oscmod: 2 })];
	assert.ok(levelAt(free, C4) < levelAt(free, C4 * 1.4983) - 25, "free it has its own pitch");
	assert.ok(levelAt(synced, C4) > levelAt(synced, C4 * 1.4983) + 20, "synced that of the first");
	const ring = part(play(init({ wave1: 3, level1: 0, level2: 127, wave2: 2, semi2: 7, oscmod: 1 }), [60]), 0.1, 0.5);
	assert.ok(levelAt(ring, C4 * 0.4983) > levelAt(ring, C4) + 15, "the difference of the two");
});
it("patches a source onto a goal", () => {
	const bent = part(
		play(init({ wave1: 3, src1: 7, dst1: 0, int1: 63 }), [60], 0.6, { set: (synth) => (synth.wheel = 0.5) }),
		0.1,
		0.5,
	);
	assert.ok(levelAt(bent, C4 * 2) > levelAt(bent, C4) + 25, "the wheel at half, at full strength, is an octave");
	const [left, right] = play(init({ src1: 7, dst1: 6, int1: 63 }), [60], 0.4, {
		both: true,
		set: (synth) => (synth.wheel = 1),
	});
	assert.ok(rms(right) > rms(left) * 20);
});
it("has four voices, and a layer two to each timbre", () => {
	const count = (program) => {
		const synth = new mk.MicroKorg(RATE);
		synth.setProgram(program);
		for (const key of [60, 62, 64, 65, 67]) synth.noteOn(key, 100);
		return synth.voices.map(({ note, part: timbre }) => [timbre, note]);
	};
	assert.deepEqual(
		count(init())
			.map(([, note]) => note)
			.sort(),
		[62, 64, 65, 67],
	);
	const layer = count(mk.cleanMkProgram({ mode: "layer" }));
	assert.deepEqual(
		layer.map(([timbre]) => timbre),
		[0, 0, 1, 1],
	);
	assert.deepEqual(new Set(layer.map(([, note]) => note)), new Set([65, 67]));
});
it("goes back to the key still held in mono", () => {
	const synth = new mk.MicroKorg(RATE);
	synth.setProgram(init({ assign: 0 }));
	synth.noteOn(60, 100);
	synth.noteOn(64, 100);
	assert.equal(synth.voices[0].note, 64);
	synth.noteOff(64);
	assert.deepEqual([synth.voices[0].note, synth.voices[0].isHeld], [60, true]);
});

// MARK: the arpeggiator

/** The notes an arpeggio begins, and when, over `seconds`. */
function arpeggio(all, keys, seconds = 2) {
	const synth = new mk.MicroKorg(RATE);
	synth.setProgram(init({ s2: 0, d2: 10 }, { arp: 1, res: 3, ...all }, { tempo: 120 }));
	const begun = [];
	const start = synth.startNote.bind(synth);
	let time = 0;
	synth.startNote = (timbre, note, velocity) => {
		begun.push([+time.toFixed(2), note]);
		start(timbre, note, velocity);
	};
	for (const key of keys) synth.noteOn(key, 100);
	const [left, right] = [new Float32Array(32), new Float32Array(32)];
	for (; time < seconds; time += 32 / RATE) synth.process(left, right);
	return begun;
}
const notesOf = (begun) => begun.map(([, note]) => note);
it("runs up, down and both ways, over its octaves, in time", () => {
	const chord = [60, 64, 67];
	assert.deepEqual(
		arpeggio({ arptype: 0 }, chord, 0.9).map(([time]) => time),
		[0, 0.25, 0.5, 0.75],
		"eighths at 120",
	);
	assert.deepEqual(notesOf(arpeggio({ arptype: 0 }, chord, 1.7)), [60, 64, 67, 60, 64, 67, 60]);
	assert.deepEqual(notesOf(arpeggio({ arptype: 1 }, chord, 0.9)), [67, 64, 60, 67]);
	assert.deepEqual(notesOf(arpeggio({ arptype: 2 }, chord, 1.4)), [60, 64, 67, 64, 60, 64], "the ends once");
	assert.deepEqual(notesOf(arpeggio({ arptype: 3 }, chord, 1.7)), [60, 64, 67, 67, 64, 60, 60], "the ends twice");
	assert.deepEqual(notesOf(arpeggio({ arptype: 0, range: 1 }, [60, 64], 0.9)), [60, 64, 72, 76]);
	assert.deepEqual(notesOf(arpeggio({ arptype: 5 }, chord, 0.4)), [60, 64, 67, 60, 64, 67], "all keys at once");
});
it("leaves out the steps that are off, and swings", () => {
	assert.deepEqual(
		arpeggio({ steps: 0b0101, last: 3 }, [60], 1.4).map(([time]) => time),
		[0, 0.5, 1],
	);
	const [, second, third] = arpeggio({ swing: 50 }, [60], 0.8).map(([time]) => time);
	assert.ok(second > 0.29 && Math.abs(third - 0.5) < 0.02, "every second note comes later, the next on its beat");
});

// MARK: the vocoder and effects

it("lets the carrier speak with the voice's bands, and hold them", () => {
	const program = mk.cleanMkProgram({ mode: "vocoder", one: { hpf: 0, noise: 0 } });
	// A voice of 300 Hz alone, then one of 2 kHz.
	const voiceOf = (hertz) => (time) => 0.4 * Math.sin(2 * Math.PI * hertz * time);
	const balance = (samples) => {
		const sound = part(samples, 0.2, 0.6);
		const band = (from, to) => {
			let sum = 0;
			for (let n = Math.ceil(from / 130.81); n * 130.81 < to; n++) sum += 10 ** (levelAt(sound, n * 130.81) / 10);
			return 10 * Math.log10(sum + 1e-12);
		};
		return band(1700, 2500) - band(200, 420);
	};
	const [low, high] = [300, 2070].map((hertz) => balance(play(program, [48], 0.7, { input: voiceOf(hertz) })));
	assert.ok(high > low + 25, `${low} ${high}`);
	assert.ok(rms(play(program, [48], 0.4, { input: () => 0 })) < 1e-4, "no voice, no sound");
	assert.ok(rms(play(program, [], 0.4, { input: voiceOf(300) })) < 1e-3, "no key, no sound");
	const held = mk.cleanMkProgram({ ...program, one: { ...program.one, sense: 127 }, held: new Array(16).fill(0.1) });
	assert.ok(rms(part(play(held, [48], 0.4), 0.1, 0.4)) > 0.003, "held it speaks without the voice");
});
it("echoes at the length of a note when it follows the tempo", () => {
	const click = init({ d2: 1, s2: 0 }, { deldepth: 80, delsync: 1, delnote: 8 }, { tempo: 120 }); // a quarter: 0.5 s
	const sound = play(click, [60], 0.8, { hold: 0.05 });
	assert.ok(rms(part(sound, 0.35, 0.45)) < 1e-4);
	assert.ok(rms(part(sound, 0.5, 0.52)) > 0.005);
});
it("ends in silence and never in noise, whatever the program", () => {
	for (const raw of mk.MK_PROGRAMS) {
		const program = mk.cleanMkProgram({ ...raw, all: { ...raw.all, latch: 0 } });
		const [left, right] = play(program, [48, 55, 60], 1.2, {
			both: true,
			input: (time) => 0.3 * Math.sin(time * 2000),
		});
		for (const side of [left, right])
			assert.ok(
				side.every((one) => Math.abs(one) < 1.2),
				raw.name,
			);
		assert.ok(rms(left) > 0.002, `${raw.name} sounds`);
	}
	// Every dial at its end at once.
	const wild = init(
		Object.fromEntries(Object.entries(mk.MK_TIMBRE).map(([key, { max }]) => [key, max])),
		Object.fromEntries(Object.entries(mk.MK_COMMON).map(([key, { max }]) => [key, max])),
	);
	assert.ok(play(wild, [30, 90], 2).every((one) => Math.abs(one) < 1.3));
});
it("has 64 digital waves, each its own", () => {
	assert.equal(mk.MK_DWGS.length, 64);
	const seen = new Set();
	for (let i = 0; i < 64; i++) {
		const wave = mk.mkWave(i, 32);
		assert.ok(wave.every((one) => Math.abs(one) <= 1.0001));
		seen.add(Array.from(wave.slice(0, 64), (one) => one.toFixed(3)).join());
	}
	assert.equal(seen.size, 64);
});
it("renders a clip for both ears, alike each time, and lets it ring into its next round", () => {
	const src = { sound: "mk-8", bars: 1, notes: [[14, 2, 60, 100]] };
	const [left, right] = mk.synthMkClip(src, 0.125);
	assert.equal(left.length, 16 * 0.125 * RATE);
	assert.notDeepEqual(left, right);
	assert.deepEqual(mk.synthMkClip(src, 0.125)[0], left);
	assert.ok(rms(part(left, 0, 0.3)) > 0.001, "the end sounds on at the start");
});
/** How far below its own partials, in dB, lies what else a held note of `hertz` has: folded partials. */
function foldedIn(samples, hertz) {
	const size = 16_384;
	const from = Math.round(0.2 * RATE);
	const at = (k) => {
		let [re, im] = [0, 0];
		for (let i = 0; i < size; i++) {
			const turn = (2 * Math.PI * i) / size;
			const value = samples[from + i] * (0.42 - 0.5 * Math.cos(turn) + 0.08 * Math.cos(2 * turn));
			re += value * Math.cos(turn * k);
			im += value * Math.sin(turn * k);
		}
		return re * re + im * im;
	};
	let [own, other] = [0, 0];
	for (let k = 20; k < size * 0.4; k += 7) {
		const off = Math.abs((k * RATE) / size / hertz - Math.round((k * RATE) / size / hertz)) * hertz;
		if (off > 25) other += at(k) * 7;
	}
	for (let n = 1; n * hertz < RATE * 0.4; n++) own += at((n * hertz * size) / RATE);
	return 10 * Math.log10(other / own);
}
it("has no folded partials to speak of on its high keys, also with sync", () => {
	const hertz = 1760;
	for (const [name, one] of Object.entries({
		saw: { wave1: 0 },
		square: { wave1: 1, ctrl1: 40 },
		sync: { level1: 0, level2: 127, oscmod: 2, semi2: 7 },
		vox: { wave1: 4, ctrl1: 90 },
	})) {
		const found = foldedIn(play(init({ cutoff: 127, ...one }), [93], 0.8), hertz);
		assert.ok(found < -45, `${name}: ${found.toFixed(1)} dB`);
	}
});
it("halves a saw's height as control 1 turns it into one an octave higher (figure 3-1)", () => {
	const loud = (ctrl1) => rms(part(play(init({ wave1: 0, ctrl1 }), [48]), 0.1, 0.5));
	assert.ok(Math.abs(loud(127) / loud(0) - 0.5) < 0.04, `${loud(127) / loud(0)}`);
});
it("speeds up LFO 2 by a patch, also while all voices share it", () => {
	const program = (int1) => init({ lfo2wave: 1, lfo2freq: 40, src1: 7, dst1: 7, int1, src2: 3, dst2: 5, int2: 63 });
	const turns = (int1) => {
		const synth = new mk.MicroKorg(RATE);
		synth.setProgram(program(int1));
		synth.wheel = 1;
		synth.noteOn(60);
		let count = 0;
		let last = 0;
		const [left, right] = [new Float32Array(64), new Float32Array(64)];
		for (let i = 0; i < (RATE * 4) / 64; i++) {
			synth.process(left, right);
			const { phase } = synth.partLfos[0][1];
			if (phase < last) count++;
			last = phase;
		}
		return count;
	};
	assert.ok(turns(30) > turns(0) * 2, `${turns(0)} then ${turns(30)}`);
});
