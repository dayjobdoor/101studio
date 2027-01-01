// The studio's signal processing against sounds whose answers are known: node --test studio/test/dsp.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import vm from "node:vm";
import { CORE } from "../parts.mjs";
import { deckOf } from "./offline.mjs";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const core = CORE.map(read).join("\n");
const w = vm.createContext({ console, performance, setTimeout, TextDecoder });
vm.runInContext(
	`class AudioBuffer{constructor(o){Object.assign(this,o);this.c=Array.from({length:o.numberOfChannels},()=>new Float32Array(o.length))}copyToChannel(d,i){this.c[i].set(d)}getChannelData(i){return this.c[i]}}\n${core}\nglobalThis.T={measureLoudness,limitPeaks,splitStems,straightenTempo,timeStretch,shiftPitch,detectPitch,renderSong,BUILTIN_SONGS,asMonoBuffer,detectTempo,findBarStart,truePeakAt,synthDrum,enlivenVoice,followRecord,findVoiceNotes,renderVoiceNotes,voiceNoteCurve,singSyllables,SAMPLE_RATE};`,
	w,
);
const {
	measureLoudness,
	limitPeaks,
	splitStems,
	straightenTempo,
	detectPitch,
	renderSong,
	BUILTIN_SONGS,
	asMonoBuffer,
	detectTempo,
	findBarStart,
	truePeakAt,
	synthDrum,
	enlivenVoice,
	followRecord,
	findVoiceNotes,
	renderVoiceNotes,
	voiceNoteCurve,
	singSyllables,
} = w.T;
const sr = 44100;
const sine = (f, s, a = 1, rate = sr) =>
	Float32Array.from({ length: Math.round(s * rate) }, (_, i) => a * Math.sin((2 * Math.PI * f * i) / rate));
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a}, not ${b} ± ${by}`);
it("limits only what is too loud", () => {
	const x = sine(80, 4, 0.9).map((v, i) => v + 0.6 * Math.sin(i * 0.31) * (i % 9000 < 900));
	const [y] = limitPeaks([x], sr, 2, 0.891);
	let m = 0;
	for (let i = 2; i < y.length - 3; i++) m = Math.max(m, truePeakAt(y, i));
	assert.ok(m <= 0.9, `peak ${m}`);
	const q = sine(200, 2, 0.3);
	const [z] = limitPeaks([q], sr, 1, 0.891);
	let e = 0;
	for (let i = 0; i < q.length; i++) e = Math.max(e, Math.abs(q[i] - z[i]));
	assert.ok(e < 1e-4, `changed by ${e}`);
});
it("splits a song in three that add up to it", async () => {
	const s = { ...BUILTIN_SONGS[2], bpm: 90 };
	const form = [[6, ["kick", "snare", "hat", "bass", "chords", "lead"]]];
	const get = async (p) => Array.from((await renderSong(s, { form, only: p, gain: 0.5 })).buffer.c);
	const sum = (xs) => xs.reduce((a, b) => a.map((c, k) => c.map((v, i) => v + b[k][i])));
	const D = sum([await get("kick"), await get("snare"), await get("hat")]);
	const Ba = await get("bass");
	const M = sum([await get("chords"), await get("lead")]);
	const mix = sum([D, Ba, M]);
	const t = performance.now();
	const p = splitStems(mix, sr);
	const ms = performance.now() - t;
	let off = 0;
	for (let i = 5000; i < mix[0].length - 5000; i++)
		off = Math.max(off, Math.abs(p.drums[0][i] + p.bass[0][i] + p.music[0][i] - mix[0][i]));
	assert.ok(off < 1e-3, `the parts miss the whole by ${off}`);
	const sdr = (est, ref) => {
		let a = 0;
		let e = 0;
		for (let i = 5000; i < ref.length - 5000; i++) {
			a += ref[i] ** 2;
			e += (est[i] - ref[i]) ** 2;
		}
		return 10 * Math.log10(a / e);
	};
	const was = (ref) => sdr(mix[0], ref);
	const got = {
		drums: sdr(p.drums[0], D[0]) - was(D[0]),
		bass: sdr(p.bass[0], Ba[0]) - was(Ba[0]),
		music: sdr(p.music[0], M[0]) - was(M[0]),
	};
	console.log(
		`# split: better than the mix by ${Object.entries(got)
			.map(([k, v]) => `${k} ${v.toFixed(1)} dB`)
			.join(", ")}; ${(ms / (mix[0].length / sr)).toFixed(0)} ms a second`,
	);
	assert.ok(got.bass > 4 && got.music > 8);
});
it("lays a wandering tempo on a steady grid", () => {
	const x = new Float32Array(sr * 70);
	const beats = [];
	const k = synthDrum("kick");
	let t = 0.8;
	let b = 0;
	while (t < 69) {
		beats.push(t);
		for (let i = 0; i < k.length && t * sr + i < x.length; i++) x[Math.round(t * sr) + i] += k[i] * 0.7;
		t += 60 / (82 * (1 + 0.04 * Math.sin(b++ / 13)));
	}
	const { chs, first } = straightenTempo([x], sr, beats, 60 / 90);
	const g = detectTempo(asMonoBuffer(chs[0], sr));
	near(g.bpm, 90, 0.05, "tempo");
	assert.equal(g.beats, null, "steady now");
	const off = beats
		.slice(2, -2)
		.map((_, i) => {
			const at = Math.round((first + i + 2) * (60 / 90) * sr);
			let p = at - 900;
			while (p < at + 2000 && Math.abs(chs[0][p]) < 0.1) p++;
			return ((p - at) / sr) * 1000;
		})
		.sort((a, b) => a - b);
	assert.ok(off.at(-3) - off[2] < 3, `beats spread ${off[2].toFixed(1)}..${off.at(-3).toFixed(1)} ms`);
});
it("keeps a held bass whole while the key is held", () => {
	const x = sine(49, 14, 0.4);
	const d = deckOf(x);
	d.hits = Float32Array.from({ length: 40 }, (_, i) => 0.33 * i + 0.2);
	const y = d.hear(1, 10, 8);
	const n = Math.round(sr / 49);
	let low = 9;
	let jump = 0;
	for (let i = sr; i + n < y.length - sr * 0.3; i += n >> 2) {
		let e = 0;
		for (let j = 0; j < n; j++) e += y[i + j] ** 2;
		low = Math.min(low, 10 * Math.log10(e / n / 0.08));
	}
	for (let i = sr; i < y.length - sr * 0.3; i++) jump = Math.max(jump, Math.abs(y[i + 1] - y[i]));
	assert.ok(low > -2.2, `falls by ${low} dB`);
	assert.ok(jump < 0.4 * 2 * Math.PI * (49 / sr) * 1.6, `a step of ${jump}`);
});
it("starts and leaves a loop at its beats while the key is held", () => {
	const ramp = Float32Array.from({ length: sr * 40 }, (_, i) => i / sr / 100); // A sample says where in the song it lies.
	/** Where the song is heard, `at` seconds into playing from second 10 at +8 %, with `act` done at one of the 25 ms steps. */
	const heard = (act) => {
		const d = deckOf(ramp, { bpm: 120 });
		d.hits = new Float32Array(0);
		const grains = d.grains.bind(d);
		let step = 0;
		d.grains = () => {
			act(d, step++);
			grains();
		};
		const y = d.hear(10, 8, 1.2);
		return (at) => y[Math.round(at * sr)] * 100;
	};
	// A loop of one beat, from 10 to 10.5 s, set when its end is less than a tenth of a second away.
	const set = heard((d, step) => step === 15 && d.setLoop(1));
	for (const at of [0.5, 0.55, 0.6, 0.7, 0.8])
		assert.ok(set(at) > 9.97 && set(at) < 10.5, `set: at ${at} s the song is heard at ${set(at).toFixed(3)} s`);
	// The same loop left in its first round, shortly before its end: the song goes straight on.
	const left = heard((d, step) => (step === 2 || step === 17) && d.setLoop(1));
	for (const at of [0.55, 0.6, 0.65, 0.75])
		near(left(at), 10 + at * 1.08, 0.03, `left: where the song is heard at ${at} s`);
});
it("finds where the bar starts", async () => {
	for (const s of BUILTIN_SONGS) {
		const r = await renderSong(s);
		const b = asMonoBuffer(r.buffer.c[0], sr);
		for (const sh of [0, 1, 2, 3]) {
			const q = findBarStart(
				b,
				Float32Array.from({ length: 200 }, (_, i) => ((i + sh) * 60) / s.bpm),
			);
			assert.equal(q.down, (4 - sh) % 4, `${s.name} from beat ${sh}`);
		}
	}
});
it("reshapes a voice's melody within its length", () => {
	// A voice that sits on 200 Hz, and on 252 Hz (4 semitones up) in the middle third.
	const at = (t) => (t > 0.5 && t < 1 ? 252 : 200);
	let phase = 0;
	const voice = Float32Array.from({ length: sr * 1.5 }, (_, i) => {
		phase += at(i / sr) / sr;
		return [1, 2, 3, 4].reduce((sum, k) => sum + Math.sin(2 * Math.PI * k * phase) / k, 0) * 0.2;
	});
	const livelier = enlivenVoice(voice, sr, 1.5, 1);
	assert.equal(livelier.length, voice.length);
	const pitchAt = (t) => detectPitch(livelier.slice(t * sr, (t + 0.08) * sr), sr, 70, 900).hz;
	const semis = (hz, from) => 12 * Math.log2(hz / from);
	near(semis(pitchAt(0.2), 200), 1, 0.4, "the low part, a semitone higher");
	near(semis(pitchAt(0.7), pitchAt(0.2)), 6, 0.6, "4 semitones made 6");
	assert.equal(enlivenVoice(new Float32Array(5000), sr, 1.5, 1).length, 5000);
});

// A voice that sings `notes`: [from, to, MIDI number, vibrato in cents], with silence between.
const sung = (notes, seconds) => {
	const x = new Float32Array(sr * seconds);
	for (const [from, to, midi, vibrato = 0] of notes) {
		let phase = 0;
		for (let i = Math.round(from * sr); i < to * sr; i++) {
			const t = i / sr - from;
			phase += (440 * 2 ** ((midi - 69 + (vibrato / 100) * Math.sin(2 * Math.PI * 5.5 * t)) / 12)) / sr;
			const level = Math.min(1, t / 0.02, (to - from - t) / 0.02);
			x[i] = [1, 2, 3, 4].reduce((sum, k) => sum + Math.sin(2 * Math.PI * k * phase) / k, 0) * 0.2 * level;
		}
	}
	return x;
};
const midiAt = (x, t) => 69 + 12 * Math.log2(detectPitch(x.slice(t * sr, (t + 0.06) * sr), sr, 70, 900).hz / 440);
it("finds a voice's notes: a step, a wide vibrato as one note, and one pitch sung twice", () => {
	const voice = sung(
		[
			[0.2, 0.6, 57],
			[0.6, 1, 59],
			[1.2, 2.2, 62.3, 70],
			[2.4, 2.7, 60],
			[2.73, 3.1, 60],
		],
		3.4,
	);
	const { notes } = findVoiceNotes(voice, sr);
	assert.equal(notes.length, 5, JSON.stringify(notes));
	for (const [i, [from, to, midi]] of [
		[0.2, 0.6, 57],
		[0.6, 1, 59],
		[1.2, 2.2, 62.3],
		[2.4, 2.7, 60],
		[2.73, 3.1, 60],
	].entries()) {
		near(notes[i].a, from, 0.05, `start of ${i}`);
		near(notes[i].b, to, 0.05, `end of ${i}`);
		near(notes[i].m, midi, 0.12, `pitch of ${i}`);
	}
});
it("keeps a note of a voice whole however long it is held", () => {
	const { notes } = findVoiceNotes(sung([[0.2, 9.2, 57], [9.2, 10, 60]], 10.3), sr); // biome-ignore format: two notes
	assert.equal(notes.map(({ m }) => Math.round(m)).join(), "57,60");
	near(notes[0].b - notes[0].a, 9, 0.1, "the long note");
});
it("moves one note of a voice without touching the rest", () => {
	const voice = sung(
		[
			[0.2, 0.7, 57.4],
			[0.8, 1.5, 60, 60],
			[1.7, 2.3, 64],
		],
		2.6,
	);
	const track = findVoiceNotes(voice, sr);
	const [first, second, third] = track.notes;
	const render = (notes) => renderVoiceNotes([voice], sr, track, notes)[0];
	assert.deepEqual([...render(track.notes)], [...voice], "no edit, no change");
	const up = render([{ ...first, s: 3 - 0.4 }, second, third]);
	assert.equal(up.length, voice.length);
	near(midiAt(up, 0.4), 60, 0.1, "the moved note");
	for (let i = Math.round(sr * 1); i < up.length; i++) if (up[i] !== voice[i]) assert.fail(`changed at ${i / sr}`);
	const power = (x, from, to) => Math.sqrt(x.slice(from * sr, to * sr).reduce((sum, v) => sum + v * v, 0));
	near(power(up, 0.3, 0.6) / power(voice, 0.3, 0.6), 1, 0.25, "its level");
	// A steady note: neither drift nor vibrato.
	const still = render([first, { ...second, d: 0, v: 0, g: -6 }, third]);
	const pitches = [1, 1.05, 1.1, 1.15, 1.2, 1.25].map((t) => midiAt(still, t));
	near(Math.max(...pitches) - Math.min(...pitches), 0, 0.2, "vibrato left");
	near(20 * Math.log10(power(still, 1, 1.3) / power(voice, 1, 1.3)), -6, 1.2, "its volume");
	// Later and longer, the pitch as before.
	const late = render([first, second, { ...third, at: third.a + 0.15, to: third.b + 0.2 }]);
	near(midiAt(late, 2.38), 64, 0.1, "the moved end");
	assert.ok(power(late, 1.62, 1.78) < power(voice, 1.72, 1.82) * 0.2, "silence where it was");
});
it("sings a held vowel over two notes, with breath and a larger body", () => {
	const ra = sung([[0.03, 0.3, 57]], 0.33);
	const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
	const events = [{ m: "ら", at: 0.1, dur: 1.2, hz: hz(60), steps: [{ at: 0.6, hz: hz(64), depth: 0 }], depth: 0 }];
	for (const voice of [{}, { breath: 0.6 }, { body: -4 }]) {
		const x = singSyllables({ ら: ra }, events, sr, 1.6, voice);
		near(midiAt(x, 0.4), 60, 0.12, `first note ${JSON.stringify(voice)}`);
		near(midiAt(x, 1), 64, 0.12, `second note ${JSON.stringify(voice)}`);
		assert.deepEqual([...singSyllables({ ら: ra }, events, sr, 1.6, voice)], [...x], "the same every time");
	}
});
it("tells a playing record from a hand on it and from a still one", () => {
	let state = { mode: "stop", speed: 0, steady: 0, still: 1, off: 0 };
	const move = (seconds, speedAt, level = 0.2) => {
		for (let i = 0; i < seconds * 200; i++)
			state = followRecord(state, { speed: speedAt(i / 200), over: 0.005, level });
		return state.mode;
	};
	assert.equal(
		move(0.05, () => 0.4),
		"scratch",
	);
	assert.equal(
		move(1, () => 1.02),
		"play",
	);
	near(state.speed, 1.02, 0.005, "the pitch fader's speed");
	// Wow of a worn deck is still playing; a stab is a scratch within two readings.
	assert.equal(
		move(1, (t) => 1.02 + 0.02 * Math.sin(t * 12)),
		"play",
	);
	assert.equal(
		move(0.005, () => 3),
		"play",
		"one odd reading is dust",
	);
	move(0.3, () => 1.02);
	assert.equal(
		move(0.01, () => -1),
		"scratch",
	);
	assert.equal(
		move(0.4, (t) => Math.sin(t * 30) * 2),
		"scratch",
	);
	assert.equal(
		move(0.5, () => 0),
		"stop",
	);
	assert.equal(
		move(0.6, () => 1),
		"play",
	);
	assert.equal(
		move(0.05, () => 1, 0),
		"scratch",
		"the needle lifted",
	);
	assert.equal(
		move(0.5, () => 1, 0),
		"stop",
	);
});

// How much of a sound is not the tones expected, in dB: what is left when they are taken out, a quarter second at a time.
function besides(x, tones) {
	const size = 11025;
	let rest = 0;
	let all = 0;
	for (let from = 22050; from + size < x.length - 22050; from += size) {
		const y = x.slice(from, from + size);
		const waves = tones.flatMap((hz) =>
			[Math.sin, Math.cos].map((wave) => y.map((_, i) => wave((2 * Math.PI * hz * i) / 44100))),
		);
		for (const v of y) all += v * v;
		// Each wave is taken out in turn until nothing changes.
		for (let round = 0; round < 60; round++)
			for (const wave of waves) {
				let dot = 0;
				let own = 0;
				for (let i = 0; i < size; i++) {
					dot += y[i] * wave[i];
					own += wave[i] * wave[i];
				}
				for (let i = 0; i < size; i++) y[i] -= (dot / own) * wave[i];
			}
		for (const v of y) rest += v * v;
	}
	return 10 * Math.log10(rest / all);
}
const chordOf = (tones, seconds = 3) =>
	Float32Array.from({ length: 44100 * seconds }, (_, i) =>
		tones.reduce((sum, hz, k) => sum + (0.4 / tones.length) * Math.sin((2 * Math.PI * hz * i) / 44100 + k), 0),
	);
it("stretches bass, chords and hits without roughness", () => {
	for (const tones of [[45], [60, 120, 180], [110, 130.8, 164.8, 220], [196, 246.9, 293.7]])
		for (const times of [0.88, 1.14]) {
			const x = chordOf(tones);
			const [y] = w.T.timeStretch([x], 44100, Math.round(x.length * times));
			const noise = besides(y, tones);
			assert.ok(noise < -35, `${tones} x${times}: ${noise} dB`);
		}
	// Clicks over a held note: loud right after each hit's new place, quiet right before.
	const x = chordOf([196], 4);
	const gap = 11025;
	for (let at = gap; at < x.length; at += gap)
		for (let i = 0; i < 1500 && at + i < x.length; i++) x[at + i] += Math.sin(i * 1.1) * 0.6 * Math.exp(-i / 200);
	const [y] = w.T.timeStretch([x], 44100, Math.round(x.length * 1.14));
	const edgeEnergy = (from, to) => {
		let sum = 0;
		for (let i = from; i < to; i++) sum += (y[i] - y[i - 1]) ** 2;
		return sum / (to - from);
	};
	for (let k = 2; k < 14; k++) {
		const at = Math.round(k * gap * 1.14);
		const sharp = 10 * Math.log10(edgeEnergy(at, at + 265) / edgeEnergy(at - 300, at - 60));
		assert.ok(sharp > 18, `hit ${k}: ${sharp} dB`);
	}
});
it("moves hits to their places also when they are on the right side alone", () => {
	const clicks = new Float32Array(44100 * 4);
	for (const at of [1, 2, 3])
		for (let i = 0; i < 400; i++) clicks[at * 44100 + i] = 0.8 * Math.sin(i) * Math.exp(-i / 80);
	// Twice as fast after the second.
	const to = (sample) => Math.min(sample, 88200) + Math.max(0, sample - 88200) / 2;
	const [, right] = w.T.timeStretch([new Float32Array(clicks.length), clicks], 44100, to(clicks.length), to);
	for (const wanted of [1, 2, 2.5]) {
		const from = Math.round((wanted - 0.05) * 44100);
		const at = from + right.subarray(from).findIndex((v) => Math.abs(v) > 0.2);
		near(at / 44100, wanted, 0.005, "a hit");
	}
});
it("shifts pitch without folding what is too high back into the sound", () => {
	const [y] = w.T.shiftPitch([chordOf([400, 19500])], 44100, 5);
	const noise = besides(y, [400 * 2 ** (5 / 12)]);
	assert.ok(noise < -40, `${noise} dB`);
	const stereo = w.T.timeStretch([chordOf([220]), chordOf([220]).map((v) => -v)], 44100, 150000);
	assert.ok(
		stereo[0].every((v, i) => Math.abs(v + stereo[1][i]) < 1e-4),
		"both channels turn alike",
	);
});
it("tunes chords in whole-number ratios to the A chosen", () => {
	const heard = vm.runInContext(
		`(()=>{const was=TUNING;TUNING={a4:444,just:1,root:9};const a=noteFrequency(69);
		const v=[a,noteFrequency(73)/a,noteFrequency(76)/a,noteFrequency(81)/a,justFrequency(noteFrequency(62),7)/noteFrequency(62)];TUNING=was;return v.join()})()`,
		w,
	);
	const wanted = [444, 5 / 4, 3 / 2, 2, 3 / 2];
	for (const [i, value] of heard.split(",").entries()) near(+value, wanted[i], 1e-6, `ratio ${i}`);
});
it("shifts by half a semitone within the length", () => {
	const tone = sine(220, 1.5, 0.3);
	const [y] = w.T.shiftPitch([tone], sr, 3.5);
	const { hz } = detectPitch(y.slice(sr * 0.5, sr * 0.6), sr, 70, 1000);
	near(12 * Math.log2(hz / 220), 3.5, 0.03, "semitones");
	assert.equal(y.length, tone.length);
});
