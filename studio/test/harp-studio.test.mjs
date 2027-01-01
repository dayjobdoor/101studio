// The harmonica in a real browser: a hand on it, the microphone, and pictures of the sheet; each test on a fresh page.
// BROWSER=webkit node --test studio/test/harp-studio.test.mjs
import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, it } from "node:test";
import { studio } from "./harness.mjs";

let s;
before(async () => {
	s = await studio(process.env.BROWSER ?? "webkit", { width: 1100, height: 760 });
});
after(() => s.close());
beforeEach(async () => {
	await s.fresh();
	await s.ev(() => {
		showPage("voice");
		showVoicePage("harp");
	});
	await s.drawn();
});
afterEach(() => assert.deepEqual(s.errors, []));
/** The middle of an element within the frame, on the outer page. */
const middle = (selector) =>
	s.ev((selector) => {
		const box = document.querySelector(selector).getBoundingClientRect();
		return [box.x + box.width / 2, box.y + box.height / 2];
	}, selector);

it("bends a note that is pulled down with the mouse", async () => {
	const [x, y] = await middle('[aria-label="3番 吸う B4"]');
	await s.page.mouse.move(x, y);
	await s.page.mouse.down();
	await s.page.mouse.move(x, y + 200, { steps: 6 });
	await s.until(() => $("hpNow").textContent.startsWith("−3'''"));
	await s.page.mouse.up();
	await s.until(() => $("hpNow").textContent === "");
});
it("plays blown notes on the number keys and drawn ones below them", async () => {
	await s.page.mouse.click(...(await middle("#hpTitle")));
	const seen = [];
	for (const key of ["4", "r"]) {
		await s.page.keyboard.down(key);
		seen.push(await s.until(() => $("hpNow").textContent));
		await s.page.keyboard.up(key);
		await s.until(() => $("hpNow").textContent === "");
	}
	assert.deepEqual(seen, ["+4C5", "−4D5"]);
});
it("lights the hole that the microphone hears", async () => {
	await s.page.evaluate(() => {
		window.voice = 587.33;
	});
	await s.ev(() => $("hpMic").click());
	const lit = await s.until(() => document.querySelector(".hpo .lit")?.ariaLabel);
	assert.equal(lit, "4番 吸う D5");
});
it("goes on in wait mode when the microphone hears the right note", async () => {
	await s.page.evaluate(() => {
		window.voice = 659.26;
	});
	await s.ev(() => setHarp({ mode: "wait" }).then(startHarpRun));
	// The tune begins with E5 twice; a tone that never stops is one note.
	await s.until(() => harpRun.waiter?.at === 1);
	await s.page.evaluate(() => {
		window.voice = 0.001;
	});
	await s.until(() => harpLive.midi === null);
	await s.page.evaluate(() => {
		window.voice = 659.26;
	});
	await s.until(() => harpRun.waiter?.at === 2);
});
it("chooses bars by drawing over the sheet", async () => {
	const at = (id) => middle(`.hn[data-n="${id}"]`);
	await s.page.mouse.move(...(await at("1:1")));
	await s.page.mouse.down();
	await s.page.mouse.move(...(await at("2:2")), { steps: 5 });
	await s.page.mouse.up();
	assert.deepEqual(await s.ev(() => [harpView.loop, $("hpFrom").value, $("hpTo").value]), [true, "2", "3"]);
});
it("saves the sheet as a picture", async () => {
	await s.ev(() => saveSheet("png"));
	const [[name, size, type]] = await s.outside(() => saved.length && saved);
	assert.deepEqual([name, type], ["歓喜の歌.png", "image/png"]);
	assert.ok(size > 40_000, `${size} bytes`);
});
