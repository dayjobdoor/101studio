// The visuals' settings, looks and keys, in jsdom: WEBAUDIO=<folder with node-web-audio-api>/ node --test studio/test/visual-looks.test.mjs
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { SPECS } from "../../agents/tool-list.ts";
import { page } from "./jsdom.mjs";

let studio;
/** The studio with `state` in its project and the visuals' controls on the screen (jsdom draws no picture). */
async function visuals(state = {}) {
	studio = page({ state });
	await studio.until('typeof booted!=="undefined"&&booted');
	await studio.run(() => {
		HTMLElement.prototype.scrollTo ??= () => {}; // jsdom lays nothing out.
		visualState.on = true;
		$("viz").hidden = false;
		toggleLookPanel(true);
	});
}
afterEach(() => {
	const { errors } = studio;
	studio.close();
	assert.deepEqual(errors, [], "the page met an error");
});
const press = (code) =>
	studio.run((code) => document.body.dispatchEvent(new KeyboardEvent("keydown", { code, bubbles: true })), code);

it("keeps what an older project says of its visuals", async () => {
	await visuals({ vz: { pal: "neon", every: 32, bloom: 2 } });
	const settings = await studio.run(() => visualSettings());
	assert.deepEqual([settings.pal, settings.every, settings.bloom, settings.quality], ["neon", 32, 2, "standard"]);
});
it("brings a kept look back with its scene", async () => {
	await visuals({ "vlook:a": { name: "夜", at: 1, scene: 7, set: { pal: "ice", trail: 1.7 } } });
	await studio.run(() => [...document.querySelectorAll(".vgo")].find((row) => row.textContent === "夜").click());
	await studio.until('visualSettings().pal==="ice"');
	const now = await studio.run(() => [visualState.scene, visualSettings().trail, visualSettings().scene]);
	assert.deepEqual(now, [7, 1.7, 7]);
});
it("leaves the quality of this machine alone when a look is chosen", async () => {
	await visuals({ vz: { quality: "eco" }, "vlook:a": { name: "夜", at: 1, scene: 7, set: { quality: "best" } } });
	await studio.run(() => applyLook(keptLooks()[0]));
	await studio.until("visualSettings().scene===7");
	assert.equal(await studio.run(() => visualSettings().quality), "eco");
});
it("saves the look on the screen under the name given", async () => {
	await visuals({ vz: { pal: "gold", sens: 2 } });
	await studio.run(() => {
		visualState.scene = 4;
		$("vizSave").click();
	});
	await studio.until('$("sure").open');
	await studio.run(() => {
		$("sureF").value = " 金の夜 ";
		$("sureY").click();
	});
	await studio.until("keptLooks().length===1");
	const [look] = await studio.run(() => keptLooks());
	assert.deepEqual([look.name, look.scene, look.set.pal, look.set.sens], ["金の夜", 4, "gold", 2]);
});
it("writes kept looks into a project file", async () => {
	await visuals({ "vlook:a": { name: "夜", at: 1, scene: 7, set: {} } });
	assert.deepEqual(await studio.run(() => Object.keys(projectKeysMatching(EXPORTED_KEYS))), ["vlook:a"]);
});
it("takes a scene out of the auto mode with its mark", async () => {
	await visuals();
	await studio.run(() => document.querySelectorAll(".vuse")[2].click());
	await studio.until("visualSettings().among.length>0");
	assert.deepEqual(await studio.run(() => visualSettings().among), [0, 1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
});
it("keeps the last scene of the auto mode in it", async () => {
	await visuals({ vz: { among: [5] } });
	await studio.run(() => document.querySelectorAll(".vuse")[5].click());
	assert.deepEqual(await studio.run(() => visualSettings().among), [5]);
});
it("steps through the scenes with comma and period", async () => {
	await visuals();
	await press("Comma");
	const before = await studio.run(() => visualState.scene);
	await press("Period");
	assert.deepEqual([before, await studio.run(() => visualState.scene)], [13, 0]);
});
it("leaves the keys of the pads to the pads", async () => {
	await visuals();
	const taken = await studio.run(() => {
		showPage("pads");
		return visualKey(new KeyboardEvent("keydown", { code: "KeyF" }));
	});
	assert.equal(taken, false);
});
it("closes the panel first on escape", async () => {
	await visuals();
	await press("Escape");
	assert.deepEqual(await studio.run(() => [$("vizK").hidden, visualState.on]), [true, true]);
});
it("lets an agent ask for every scene there is", async () => {
	await visuals();
	const { scene } = SPECS.find(({ name }) => name === "film").fields;
	assert.equal(scene.maximum, (await studio.run(() => VISUAL_SCENES.length)) - 1);
});
it("breaks a line between words", async () => {
	await visuals();
	const lines = await studio.run(() => wrapWords("roots rock reggae", 8, (part) => part.length));
	assert.deepEqual(lines, ["roots", "rock", "reggae"]);
});
it("breaks a line without spaces anywhere", async () => {
	await visuals();
	assert.deepEqual(await studio.run(() => wrapWords("ひとつの音で", 4, (part) => part.length)), ["ひとつの", "音で"]);
});
/** Lets the visuals write words over the picture without a graphics chip; `written` has [words, width, font size]. */
const wordStage = () =>
	studio.run(() => {
		window.written = [];
		const sizeOf = (font) => +/([\d.]+)px/.exec(font)[1];
		const pen = {
			font: "",
			measureText: (text) => ({ width: text.length * sizeOf(pen.font) }),
			fillText: (text) => written.push([text, text.length * sizeOf(pen.font), sizeOf(pen.font)]),
		};
		visualState.wordCanvas = { getContext: () => pen };
		visualState.gl = { bindTexture() {}, pixelStorei() {}, texImage2D() {} };
	});
it("keeps a long phrase after a space within a tall picture, to its last letter", async () => {
	await visuals();
	await wordStage();
	const line = "君を忘れない 曲がりくねった道を行く生まれたての太陽と夢を渡る黄色い砂";
	const written = await studio.run((line) => {
		for (let frame = 0; frame < 3; frame++) drawSceneWords(line, 1080, 1920, VISUAL_DEFAULTS, 1 / 30);
		return written;
	}, line);
	assert.ok(
		written.every(([, width]) => width <= 1080 * 0.86 + 1),
		JSON.stringify(written),
	);
	// Written twice: once for each of its two shadows.
	const once = written.slice(0, written.length / 2).map(([text]) => text);
	assert.equal(once.join(""), line.replace(" ", ""));
});
it("shows nothing of the last line when a new one comes after a pause", async () => {
	await visuals();
	await wordStage();
	const seen = await studio.run(() => {
		const show = (text) => {
			drawSceneWords(text, 1920, 1080, VISUAL_DEFAULTS, 1 / 30);
			return [visualState.words.shown > 0, written.at(-1)?.[0]];
		};
		for (let frame = 0; frame < 20; frame++) show("old");
		for (let frame = 0; frame < 20; frame++) show("");
		return Array.from({ length: 5 }, () => show("new")).filter(([isShown]) => isShown);
	});
	assert.ok(seen.length > 0);
	assert.ok(
		seen.every(([, words]) => words === "new"),
		JSON.stringify(seen),
	);
});
it("keeps the keyboard's place when a palette is chosen", async () => {
	await visuals();
	await studio.run(() => {
		const palette = document.querySelectorAll(".vpal")[2];
		palette.focus();
		palette.click();
	});
	await studio.until('visualSettings().pal==="roots"');
	assert.equal(await studio.run(() => document.activeElement.textContent), "ルーツ");
});
it("does not begin on a graphics chip that is not back yet, and says so", async () => {
	await visuals();
	const seen = await studio.run(() => {
		visualState.on = false;
		$("vizC").getContext = () => ({ isContextLost: () => true });
		openVisuals();
		const film = makeFilm({}).catch(() => {});
		return [visualState.on, visualState.gl, $("msg").textContent, !!film && visualState.film];
	});
	assert.deepEqual([seen[0], seen[1], seen[3]], [false, null, null]);
	assert.match(seen[2], /少し待ってから、もう一度/);
});
it("leaves out a cover that is ready only after the next song came on", async () => {
	await visuals();
	const shown = await studio.run(async () => {
		const shown = [];
		let ready;
		visualState.gl = {};
		listedTags = () => ({ art: { bytes: new Uint8Array(1), type: "image/png" } });
		useCoverPicture = (picture) => shown.push(picture);
		coverColors = () => null;
		const asked = new Promise((resolve) => {
			window.createImageBitmap = () => {
				resolve();
				return new Promise((done) => (ready = done));
			};
		});
		const first = updateCoverColors({ id: "a", file: { arrayBuffer: async () => new ArrayBuffer(0) } });
		await asked;
		updateCoverColors({ id: "b" });
		ready("cover of a");
		await first;
		visualState.gl = null;
		return shown;
	});
	assert.deepEqual(shown, []);
});
