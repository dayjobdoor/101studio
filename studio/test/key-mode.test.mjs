// The keyboard mode in a browser: node --test studio/test/key-mode.test.mjs [BROWSER=webkit|chromium]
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
	await session.ev(() => commit({ bpm: 120, vkey: { key: 0, mode: "major" }, keymode: { scale: "major" } }));
	await session.frame.click("[data-go=daw]");
	await session.frame.click("#dKeyMode");
});
afterEach(() => assert.deepEqual(session.errors, [], "the page met an error"));
const notes = () => session.ev(() => clips()[0]?.src.notes.map(([start, , midi]) => [start, midi]) ?? []);

it("sounds a note for as long as its key is down", async () => {
	await session.page.keyboard.down("KeyZ");
	await session.until(() => keyState.voices.has(48));
	await session.page.keyboard.up("KeyZ");
	await session.until(() => !keyState.voices.size);
});
it("holds notes while the pedal is down", async () => {
	await session.page.keyboard.down("Space");
	await session.page.keyboard.press("KeyZ");
	assert.equal(await session.ev(() => keyState.voices.has(48)), true);
	await session.page.keyboard.up("Space");
	await session.until(() => !keyState.voices.size);
});
it("puts notes into a clip one by one, rests between them", async () => {
	await session.frame.click("#kmStep");
	await session.page.keyboard.press("KeyZ");
	await session.until(() => keyMode.place === 2);
	await session.page.keyboard.press("ArrowRight");
	await session.until(() => keyMode.place === 4);
	await session.page.keyboard.press("KeyC");
	await session.until(() => keyMode.place === 6);
	assert.deepEqual(await notes(), [
		[0, 48],
		[4, 52],
	]);
});
it("takes the last note back", async () => {
	await session.frame.click("#kmStep");
	await session.page.keyboard.press("KeyZ");
	await session.until(() => keyMode.place === 2);
	await session.page.keyboard.press("KeyX");
	await session.until(() => keyMode.place === 4);
	await session.page.keyboard.press("Backspace");
	await session.until(() => clips()[0].src.notes.length === 1);
	assert.deepEqual(await notes(), [[0, 48]]);
	assert.equal(await session.ev(() => keyMode.place), 2);
});
it("records a chord played with one key", async () => {
	await session.frame.click("[data-km=chord]");
	await session.ev(() => {
		takeSettings.countIn = 0;
	});
	await session.frame.click("#kmRec");
	await session.until(() => noteTake.ready && dawPosition() > 0.3);
	await session.page.keyboard.down("KeyA");
	await session.sounds(0.3);
	await session.page.keyboard.up("KeyA");
	await session.frame.click("#kmRec");
	await session.until(() => clips().length === 1);
	assert.deepEqual(
		(await notes()).map(([, midi]) => midi % 12).sort((a, b) => a - b),
		[0, 4, 7],
	);
});
it("runs held notes as an arpeggio of even sixteenths", async () => {
	await session.frame.click("#kmArp");
	await session.ev(() => {
		window.runs = [];
		const start = startVoice;
		startVoice = (context, to, note) => {
			runs.push([note.midi, note.when]);
			return start(context, to, note);
		};
	});
	await session.page.keyboard.down("KeyZ");
	await session.page.keyboard.down("KeyB");
	await session.until(() => runs.length >= 6);
	await session.page.keyboard.up("KeyZ");
	await session.page.keyboard.up("KeyB");
	const runs = await session.ev(() => runs.slice(1, 6));
	for (const [i, [, when]] of runs.slice(1).entries()) {
		const gap = when - runs[i][1];
		assert.ok(Math.abs(gap - 0.125) < 1e-6, `a sixteenth apart: ${gap}`);
	}
});
it("keeps the arpeggio on the beat of the song that plays", async () => {
	await session.ev(async () => {
		await commit({ "clip:one": { trk: "t", at: 0, len: 16, off: 0, src: { t: "hit", k: "kick" } } });
		window.beats = [];
		const start = startVoice;
		startVoice = (context, to, note) => {
			if (note.midi === 48) beats.push(dawPosition() + (note.when - now()) / secondsPerBeat());
			return start(context, to, note);
		};
	});
	await session.frame.click("#kmArp");
	await session.page.keyboard.press("Enter");
	await session.until(() => daw.playing && dawPosition() > 0.1);
	await session.page.keyboard.down("KeyZ");
	await session.until(() => beats.length >= 4);
	await session.page.keyboard.up("KeyZ");
	const off = await session.ev(() => beats.map((beat) => Math.abs(beat * 4 - Math.round(beat * 4))));
	assert.ok(Math.max(...off) < 0.05, `in sixteenths off the beat: ${off}`);
});
it("lets go of every note when it is closed", async () => {
	await session.page.keyboard.down("KeyZ");
	await session.until(() => keyState.voices.size === 1);
	await session.page.keyboard.press("Escape");
	await session.until(() => !$("keymode").open && !keyState.voices.size);
});
