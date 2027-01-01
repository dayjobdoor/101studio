// The microKORG in a real browser: that it is heard, that the vocoder hears the microphone and gives it back, and that a clip
// sounds in the DAW. BROWSER=webkit|chromium node --test studio/test/microkorg-view.test.mjs
import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, it } from "node:test";
import { studio } from "./harness.mjs";

let session;
before(async () => {
	session = await studio(process.env.BROWSER ?? "webkit", { width: 1360, height: 900 });
});
after(() => session?.close());
beforeEach(() => session.ev(() => openGearPage("mk")));
afterEach(() =>
	// Chromium notes that the way sound is computed here is an old one.
	assert.deepEqual(
		session.errors.splice(0).filter((error) => !/ScriptProcessor/.test(error)),
		[],
		"the page met an error",
	),
);
const heard = () => analyserPeak(routing.sources.daw.meter);

it("sounds while a key is held with the mouse, and ends when it is let go", async () => {
	await session.ev(() => chooseMkProgram("mk-4"));
	await session.ev(() => setMkValue("all", "arp", 0));
	const key = await (await session.frame.$('#gvMk .mkkeys [data-midi="60"]')).boundingBox();
	await session.page.mouse.move(key.x + key.width / 2, key.y + key.height * 0.85);
	await session.page.mouse.down();
	await session.until(() => analyserPeak(routing.sources.daw.meter) > 0.01);
	await session.page.mouse.up();
	await session.until(() => mk.player.synth.isSilent);
});
it("turns a dial with the mouse and hears the difference", async () => {
	await session.ev(() => {
		mk.view = "all";
		setMkProgram({ mode: "single", one: { cutoff: 127 } }, "");
	});
	await session.ev(() => pressMk(48));
	await session.until(() => analyserPeak(routing.sources.daw.meter) > 0.03);
	const open = await session.ev(heard);
	await session.ev(() => {
		const dial = document.querySelector('[data-mkkey="one.cutoff"]');
		dial.value = 20;
		dial.dispatchEvent(new Event("input"));
	});
	await session.until((open) => analyserPeak(routing.sources.daw.meter) < open * 0.35, 15_000, open);
	await session.ev(() => releaseMk(48));
});
it("speaks with the microphone's voice, and gives the microphone back when the page is left", async () => {
	await session.page.evaluate(() => (window.voice = 300));
	await session.ev(() => {
		chooseMkProgram("mk-22");
		return useMkMic(true);
	});
	assert.equal(await session.ev(() => sendOf("mic", "main")[0] <= SILENT_DB), true, "the voice itself is not heard");
	await session.ev(() => pressMk(48));
	await session.until(() => analyserPeak(routing.sources.daw.meter) > 0.01);
	await session.ev(() => holdMkVoice(true));
	assert.ok(await session.ev(() => mk.program.held.some((level) => level > 0.001)), "its bands are held");
	await session.ev(() => showPage("dj"));
	await session.until(() => !routing.mic && microphone.users.size === 0);
});
it("sounds in a clip of the DAW, also when played on its keyboard", async () => {
	await session.ev(() => {
		chooseMkProgram("mk-13");
		setMkValue("one", "cutoff", 70);
		playMkInDaw();
	});
	await session.ev(() => pressKey(48, 100));
	await session.until(() => [...mkPlayers.values()].some(({ player }) => player.level > 0.01));
	await session.ev(() => releaseKey(48));
	await session.ev(() => updateNoteClip({ notes: [[0, 4, 48, 100]] }));
	const peak = await session.ev(async () => {
		const { buffer } = await ensureSource(selectedNoteClip().src);
		return [
			buffer.numberOfChannels,
			buffer.getChannelData(0).reduce((most, one) => Math.max(most, Math.abs(one)), 0),
		];
	});
	assert.equal(peak[0], 2);
	assert.ok(peak[1] > 0.05, `${peak[1]}`);
});
