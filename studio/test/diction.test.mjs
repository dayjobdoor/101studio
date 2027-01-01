// Whether the syllables of fast Japanese are heard one by one: tones and noises with known beginnings, and where the Mac has
// a Japanese voice, that voice. node --test studio/test/diction.test.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { CORE } from "../parts.mjs";

const core = CORE.map((f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8")).join("\n");
const { hearSyllables, judgeSyllables } = new Function(`${core}\nreturn {hearSyllables,judgeSyllables}`)();
const RATE = 44100;
const SLOT = 0.2;
const due = [0, 1, 2, 3, 4].map((i) => 0.3 + i * SLOT);
/** Syllables as a voice makes them: a short noise, then a buzz whose colour is another each time. */
function speak(times, { strengths = [] } = {}) {
	const out = new Float32Array(Math.round((due.at(-1) + 0.6) * RATE));
	let seed = 7;
	const chance = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
	for (const [k, at] of times.entries()) {
		const gain = strengths[k] ?? 1;
		const length = Math.round(0.15 * RATE);
		for (let i = 0; i < length; i++) {
			const t = i / RATE;
			const buzz = [1, 2, 3, 4, 5, 6, 7, 8].reduce(
				(sum, n) => sum + Math.sin(2 * Math.PI * 140 * n * t) / (1 + Math.abs(n - 2 - ((k * 2) % 5))),
				0,
			);
			const noise = i < 0.02 * RATE ? (chance() - 0.5) * 0.9 : 0;
			out[Math.round(at * RATE) + i] +=
				gain * (0.12 * buzz + noise * 0.4) * Math.min(1, i / 200, (length - i) / 900);
		}
	}
	return out;
}
const judge = (samples, lean) => judgeSyllables(hearSyllables(samples, RATE), due, SLOT, lean);

it("hears every syllable and when it begins", () => {
	const heard = hearSyllables(speak(due), RATE);
	assert.equal(heard.length, 5);
	for (const [i, { at }] of heard.entries()) assert.ok(Math.abs(at - due[i]) < 0.02, `${at} for ${due[i]}`);
});
it("gives an even speaker full marks, also one who is late as a whole", () => {
	for (const late of [0, 0.12]) {
		const { score, marks } = judge(speak(due.map((time) => time + late)));
		assert.ok(score >= 95, `${score}`);
		assert.deepEqual(marks, ["ok", "ok", "ok", "ok", "ok"]);
	}
});
it("tells which syllable is missing, swallowed or off the beat", () => {
	assert.deepEqual(judge(speak(due.filter((_, i) => i !== 3))).marks, ["ok", "ok", "ok", "missed", "ok"]);
	assert.equal(judge(speak(due, { strengths: [1, 1, 0.12, 1, 1] })).marks[2], "weak");
	const early = judge(speak(due.map((time, i) => (i === 2 ? time - 0.06 : time))));
	assert.equal(early.marks[2], "early");
	assert.ok(early.score < 95);
});
it("takes points from who says it twice over, not from a consonant heard twice", () => {
	const twice = judge(speak(due.flatMap((time) => [time, time + SLOT / 2])));
	assert.ok(twice.score < 60 && twice.isOver, `${twice.score}`);
	const once = judge(speak([...due, due[1] + SLOT / 2].sort((one, other) => one - other)));
	assert.ok(once.score >= 95 && !once.isOver, `${once.score}`);
});
it("gives no score to silence, a hum or a room's noise", () => {
	const room = new Float32Array(RATE * 2).map((_, i) => Math.sin(i * 12.9898) * 0.0015);
	assert.equal(judge(room).score, null);
	const hum = new Float32Array(RATE * 2).map((_, i) => 0.2 * Math.sin((2 * Math.PI * 180 * i) / RATE));
	const { score } = judge(hum);
	assert.ok(score === null || score < 40, `${score}`);
});

const voice = (() => {
	try {
		return execFileSync("/usr/bin/say", ["-v", "?"], { encoding: "utf8" }).match(/^Kyoko .*ja_JP/m) && "Kyoko";
	} catch {
		return null;
	}
})();
const SPOKEN = [
	["じゃじじゅじぇじょ。", 5],
	["ぎゃぎぎゅげぎょ。", 5],
	["びゃびびゅべびょ。", 5],
	["らりるれろ。", 5],
	["たちつてと。", 5],
	["さしすせそ。", 5],
	["なにぬねの。", 5],
	["まみむめも。", 5],
	["ばびぶべぼ。", 5],
	["ぱぴぷぺぽ。", 5],
	["なまむぎなまごめなまたまご。", 13],
];
/** What the Mac's voice says, `rate` words a minute. */
function said(words, rate, folder) {
	const file = join(folder, `${rate}.wav`);
	execFileSync("/usr/bin/say", ["-v", voice, "-r", String(rate), "--data-format=LEI16@44100", "-o", file, words]);
	const bytes = readFileSync(file);
	const at = bytes.indexOf("data") + 8;
	return new Float32Array((bytes.length - at) >> 1).map((_, i) => bytes.readInt16LE(at + i * 2) / 32768);
}
it(
	"hears the syllables of the whiteboard from the Mac's voice",
	{ skip: !voice && "this Mac has no Japanese voice" },
	() => {
		const folder = mkdtempSync(join(tmpdir(), "101-diction-"));
		try {
			let [due, missed] = [0, 0];
			const report = [];
			for (const [words, count] of SPOKEN)
				for (const rate of [120, 200]) {
					const heard = hearSyllables(said(words, rate, folder), RATE).length;
					// A slow ぎゃ opens twice, with its burst and its vowel. One too many does no harm: each is looked for on its beat.
					assert.ok(heard >= count - 1 && heard <= count + 1, `${words} ${heard} of ${count} at ${rate}`);
					due += count;
					missed += Math.max(0, count - heard);
					if (heard < count) report.push(`${words} at ${rate}`);
				}
			// Voices differ from one macOS to the next; most whisper し and す into one.
			assert.ok(missed <= due * 0.05, `${missed} of ${due} missed: ${report.join(", ")}`);
		} finally {
			rmSync(folder, { recursive: true });
		}
	},
);
