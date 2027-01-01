// Takes the pictures of the README anew, from the built page: docs/images/<name>.<en|ja>.jpg. The sound system and the scenes
// are not among them: they need a graphics card and a song, and are taken by hand.
//   npm run build && PAGE=en node scripts/screenshots.mjs && PAGE=ja node scripts/screenshots.mjs
import { fileURLToPath } from "node:url";
import { studio } from "../studio/test/harness.mjs";

const language = process.env.PAGE === "en" ? "en" : "ja";
const session = await studio("webkit", { width: 1440, height: 900 });
const { page, ev } = session;
async function take(name, prepare, clip) {
	await ev(prepare);
	await page.waitForTimeout(1800);
	// The message of what was just done is no part of the page.
	await ev(() => $("msg").hidePopover?.());
	await page.screenshot({
		path: fileURLToPath(new URL(`../docs/images/${name}.${language}.jpg`, import.meta.url)),
		type: "jpeg",
		quality: 84,
		...(clip ? { clip } : {}),
	});
}
await take("synthesizer", () => {
	openGearPage("mk");
	chooseMkProgram("mk-4");
	turnMkDial(0, 5);
});
await take("keyboard", () => {
	openGearPage("mt40");
	mt40.auto = true;
	mt40.root = 38;
	paintMt40();
});
await take("training", () => {
	showPage("voice");
	showVoicePage("train");
});
await take("speaker", () => {
	openGearPage("speaker");
	openDesign(null, "stack");
	showSpeakerStep("box");
	document.querySelector(".spkcutaway")?.scrollIntoView({ block: "center" });
});
await take("daw", async () => {
	await makeTakes({ ...PLAN_DEFAULTS });
	stopDaw?.();
	showSongInDaw();
});
console.log(session.errors.filter((error) => !/ScriptProcessor/.test(error)));
await session.close();
