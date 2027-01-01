// The MT-40 in a real browser: that what is played sounds as what is written, and that a real one's sound gets into the DAW.
// BROWSER=webkit|chromium node --test studio/test/mt40-view.test.mjs
import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, it } from "node:test";
import { studio } from "./harness.mjs";

let session;
before(async () => {
	session = await studio(process.env.BROWSER ?? "webkit");
});
after(() => session?.close());
beforeEach(() => session.ev(() => openGearPage("mt40")));
afterEach(() => assert.deepEqual(session.errors.splice(0), [], "the page met an error"));

for (const [sound, midi] of [
	["mt40-1", 60],
	["mt40-12", 55],
	["mt40-20", 72],
	["mt40-bass", 36],
	["mt40-bass-short", 36],
	["mt40-drums", 38],
])
	it(`sounds the same played live as written into a clip: ${sound}`, async () => {
		const difference = await session.ev(
			async ([sound, midi]) => {
				const context = new OfflineAudioContext(1, SAMPLE_RATE, SAMPLE_RATE);
				startMt40Voice(context, context.destination, { sound, midi, when: 0, seconds: 0.5 });
				const live = (await context.startRendering()).getChannelData(0);
				const written = mt40Sound(sound, midi, 0.5);
				let [apart, whole] = [0, 0];
				for (let i = 0; i < SAMPLE_RATE * 0.45; i++) {
					apart += (live[i] - (written[i] ?? 0)) ** 2;
					whole += live[i] ** 2;
				}
				return { whole, decibels: 10 * Math.log10(apart / whole + 1e-12) };
			},
			[sound, midi],
		);
		assert.ok(difference.whole > 0.01, "it sounds");
		assert.ok(difference.decibels < -20, `${difference.decibels} dB`);
	});
it("is heard: the riddim runs, and a key pressed with the mouse lights and sounds", async () => {
	await session.frame.click('[data-mt="dancehall"]');
	await session.until(() => mt40.tick > 24 && analyserPeak(routing.sources.daw.meter) > 0.02);
	await session.frame.click('[data-mt="run"]');
	const key = await (await session.frame.$('#gvMt40 .high [data-midi="62"]')).boundingBox();
	await session.page.mouse.move(key.x + key.width / 2, key.y + key.height * 0.85);
	await session.page.mouse.down();
	await session.until(() => document.querySelector('#gvMt40 .high [data-midi="62"]').classList.contains("on"));
	const color = (midi) => session.ev((midi) => getComputedStyle(document.querySelector(`#gvMt40 .high [data-midi="${midi}"]`)).backgroundImage, midi); // biome-ignore format: one value
	assert.notEqual(await color(62), await color(64), "the key held down looks like the others");
	await session.page.mouse.up();
	await session.until(() => !mt40.voices.size);
});
it("records what comes in at the input and lays it on the timeline", async () => {
	await session.ev(async () => {
		await commit(Object.fromEntries(clips().map((clip) => ["clip:" + clip.id, null])));
		mt40.view = "real";
		renderMt40();
	});
	await session.page.evaluate(() => (window.voice = 220));
	const press = (words) =>
		session.ev(
			(words) => [...document.querySelectorAll("#gvMt40 button")].find((one) => one.textContent === words).click(),
			words,
		);
	await press("録音する");
	await session.until(() => lineIn.recorder && lineIn.recorder.n > lineIn.recorder.rate * 1.2);
	await press("止めて DTM に置く");
	await session.until(() => clips().some(({ name, src }) => name === "MT-40" && src.t === "file"));
	await session.until(() => !lineIn.recorder && !memoRecording);
	assert.equal(await session.ev(() => microphone.users.size), 0, "the input is closed again");
});
it("closes the input's channel again once the instrument is no longer heard through the studio", async () => {
	const heard = () => session.ev(() => [!!routing.mic, sendOf("mic", "main")[0]]);
	const before = await heard();
	await session.ev(() => {
		mt40.view = "real";
		renderMt40();
	});
	await session.ev(() => toggleLineInMonitor());
	assert.deepEqual(await heard(), [true, 0]);
	await session.ev(() => showPage("dj"));
	await session.until(() => !routing.mic && !lineIn.monitors);
	assert.deepEqual(await heard(), before);
});
