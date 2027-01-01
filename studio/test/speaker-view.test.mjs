// The loudspeaker designer in a browser: hands on the graph, focus, and its sound.
// node --test studio/test/speaker-view.test.mjs [BROWSER=webkit|chromium]
import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, it } from "node:test";
import { studio } from "./harness.mjs";

let session;
before(async () => {
	session = await studio(process.env.BROWSER ?? "webkit", { width: 1100, height: 760 });
});
after(() => session.close());
beforeEach(async () => {
	await session.fresh();
	await session.ev(() => openGearPage("speaker"));
});
afterEach(() =>
	assert.deepEqual(
		session.errors.filter((error) => !/ScriptProcessor/.test(error)),
		[],
		"the page met an error",
	),
);
/** The page's place of a frequency on the graph. */
const placeOf = async (f) => {
	const { x, y, width, height } = await session.frame.locator(".spkcv").boundingBox();
	return [x + 40 + (Math.log(f / 20) / Math.log(1000)) * (width - 52), y + height / 2];
};

it("the tuning follows the hand that drags its line", async () => {
	const { mouse } = session.page;
	await mouse.move(...(await placeOf(42)));
	await mouse.down();
	await mouse.move(...(await placeOf(50)), { steps: 4 });
	await mouse.move(...(await placeOf(60)), { steps: 4 });
	await mouse.up();
	const saved = await session.until(() => Object.entries(project).find(([key]) => key.startsWith("spk:"))?.[1].box.fb);
	assert.ok(Math.abs(saved - 60) < 1.5, String(saved));
});
it("a slider keeps the focus while the arrow keys move it", async () => {
	await session.frame.focus('input[data-spk="vb"]');
	const before = await session.ev(() => speaker.design.box.vb);
	for (let i = 0; i < 5; i++) await session.page.keyboard.press("ArrowRight");
	assert.equal(await session.ev(() => document.activeElement.dataset.spk), "vb");
	assert.ok((await session.ev(() => speaker.design.box.vb)) > before);
});
it("a design is there again after a reload", async () => {
	await session.ev(() => setDesign((design) => (design.name = "庭の箱")));
	await session.until(() => !pendingSaves);
	await session.open();
	await session.ev(() => openGearPage("speaker"));
	assert.equal(await session.ev(() => $("spkPick").selectedOptions[0].textContent), "庭の箱");
});
it("leaving the page ends the audition", async () => {
	await session.ev(() => showSpeakerStep("done"));
	await session.frame.click("#spkHear");
	await session.until(() => analyserPeak(masterAnalyser) > 0.001);
	await session.ev(() => showPage("dj"));
	assert.equal(await session.ev(() => audition.on), false);
	await session.until(() => analyserPeak(masterAnalyser) < 0.0005);
});
it("a deck sounds through the design, then as before", async () => {
	await session.ev(() => showPage("dj"));
	await session.frame.click(".deck.a .go");
	await session.ev(() => {
		openGearPage("speaker");
		// A bass box alone: nothing of a hi-hat is left.
		openDesign(null, "sub");
		audition.source = "A";
		startAudition();
	});
	const highs = () =>
		session.ev(async () => {
			const bins = new Float32Array(masterAnalyser.frequencyBinCount);
			let loudest = -200;
			for (let i = 0; i < 40; i++) {
				masterAnalyser.getFloatFrequencyData(bins);
				loudest = Math.max(loudest, ...bins.subarray(200, 400));
				await new Promise((resolve) => setTimeout(resolve, 25));
			}
			return loudest;
		});
	await session.sounds(0.6);
	const through = await highs();
	await session.ev(() => stopAudition());
	await session.sounds(0.3);
	const after = await highs();
	assert.ok(after > through + 25, `${through} dB through, ${after} dB after`);
});
