// The whiteboard of voice training with a microphone, in a real browser and in real time.
// BROWSER=webkit|chromium node --test studio/test/diction-view.test.mjs
import assert from "node:assert/strict";
import { after, afterEach, before, it } from "node:test";
import { studio } from "./harness.mjs";

let session;
before(async () => {
	session = await studio(process.env.BROWSER ?? "webkit");
});
after(() => session?.close());
afterEach(() => assert.deepEqual(session.errors.splice(0), [], "the page met an error"));

/** Practises one line three times with a speaker who is 80 ms late and leaves out the syllable `without`. */
const practise = (without) =>
	session.ev(async (without) => {
		showPage("voice");
		showVoicePage("train");
		await saveDiction({ lines: "じゃじじゅじぇじょ ×3", speed: 5, demo: false, listen: true });
		const { mic } = pi;
		pi.mic = async () => ({});
		await startDiction([0]);
		const { reps, line } = diction.take;
		const rate = 48_000;
		let spoken = now();
		const speaker = setInterval(() => {
			const until = now();
			const samples = new Float32Array(Math.max(0, Math.round((until - spoken) * rate)));
			for (let i = 0; i < samples.length; i++) {
				const time = spoken + i / rate - outputLag() - 0.08;
				for (const rep of reps)
					for (let k = 0; k < line.morae.length; k++) {
						const t = time - rep.at - k * rep.slot;
						if (k === without || t < 0 || t > 0.15) continue;
						for (let n = 1; n < 9; n++)
							samples[i] +=
								(0.12 * Math.sin(2 * Math.PI * 150 * n * t) * Math.min(1, t / 0.004, (0.15 - t) / 0.02)) /
								(1 + Math.abs(n - 2 - ((k * 2) % 5)));
					}
			}
			spoken = until;
			if (samples.length) hearDiction(samples, rate);
		}, 40);
		while (diction.on) await new Promise((resolve) => setTimeout(resolve, 50));
		clearInterval(speaker);
		pi.mic = mic;
		return diction.results.get(0);
	}, without);

it("scores an even speaker high, though late as a whole", async () => {
	const { score, heard } = await practise(null);
	assert.equal(heard, 3);
	assert.ok(score >= 90, `${score}`);
});
it("names the syllable that is always left out", async () => {
	const { score, advice } = await practise(3);
	assert.ok(score < 85, `${score}`);
	assert.match(advice, /「じぇ」が聞こえません（3回のうち3回）/);
});
