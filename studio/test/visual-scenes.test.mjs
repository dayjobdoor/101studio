// What the visuals draw, in a browser: node --test studio/test/visual-scenes.test.mjs [BROWSER=webkit|chromium]
// WebKit draws in software here. GPU=1 BROWSER=chromium draws on the Mac's graphics chip, which is much faster.
import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, it } from "node:test";
import { studio } from "./harness.mjs";

let session;
before(async () => {
	session = await studio(process.env.BROWSER ?? "webkit");
});
after(() => session.close());
afterEach(() => assert.deepEqual(session.errors, [], "the page met an error"));
beforeEach(async () => {
	await session.fresh();
	await session.ev(() => {
		$("viz").hidden = false;
		initVisuals();
		Object.assign($("vizC"), { width: 256, height: 144 });
		/** Draws scene `i` from its beginning to `count` made-up drum beats at 30 frames a second; answers the last picture. */
		window.drawBeats = (i, count = 20) => {
			resetPictures();
			visualState.scene = i;
			const settings = { ...VISUAL_DEFAULTS };
			for (let frame = 0; frame < count; frame++) {
				const loud = frame % 15 < 2 ? -18 : -60;
				const decibels = new Float32Array(1024).fill(loud);
				const samples = Float32Array.from({ length: 2048 }, (_, k) => 0.5 * Math.sin((k + frame * 1470) / 60));
				hearFrame({ decibels, samples, rate: 44100, seconds: 1 / 30, beat: frame / 15 }, settings);
				renderScene(256, 144, settings, { beat: frame / 15, text: "音", seconds: 1 / 30 });
			}
			return pictureNow();
		};
		window.pictureNow = () => {
			const { gl } = visualState;
			const pixels = new Uint8Array(256 * 144 * 4);
			gl.readPixels(0, 0, 256, 144, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
			return pixels;
		};
	});
});

it("keeps the first eight scenes at the numbers they were stored under", async () => {
	const ids = await session.ev(() => VISUAL_SCENES.slice(0, 8).map((scene) => scene.id));
	assert.deepEqual(ids, ["system", "tunnel", "hills", "aurora", "chrome", "kaleido", "record", "galaxy"]);
});
it("draws every scene with light and shade", async () => {
	const count = await session.ev(() => VISUAL_SCENES.length);
	assert.equal(count, 14);
	for (let i = 0; i < count; i++) {
		const [error, brightest, spread] = await session.ev((i) => {
			const pixels = drawBeats(i);
			let most = 0;
			let sum = 0;
			let squares = 0;
			for (let k = 0; k < pixels.length; k += 4) {
				const light = (pixels[k] + pixels[k + 1] + pixels[k + 2]) / 3;
				most = Math.max(most, light);
				sum += light;
				squares += light * light;
			}
			const mean = sum / (pixels.length / 4);
			return [visualState.gl.getError(), most, Math.sqrt(squares / (pixels.length / 4) - mean * mean)];
		}, i);
		assert.equal(error, 0, `scene ${i}`);
		assert.ok(brightest > 60, `scene ${i} is dark: ${brightest}`);
		assert.ok(spread > 5, `scene ${i} is flat: ${spread}`);
	}
});
// A painted scene, a fluid, particles and one that feeds itself: whatever is kept from frame to frame must begin anew.
for (const [i, name] of [
	[4, "painted"],
	[8, "flowing"],
	[7, "swarming"],
	[12, "self-feeding"],
])
	it(`draws a ${name} scene the same way every time`, async () => {
		const apart = await session.ev((i) => {
			const first = drawBeats(i);
			drawBeats(1, 3);
			const again = drawBeats(i);
			return first.reduce((sum, value, k) => sum + Math.abs(value - again[k]), 0);
		}, i);
		assert.equal(apart, 0);
	});
it("fades from one scene into the next", async () => {
	const [between, after] = await session.ev(() => {
		drawBeats(11, 3);
		enterScene(4, 0.2);
		const step = () => renderScene(256, 144, VISUAL_DEFAULTS, { beat: 1, seconds: 0.05 });
		step();
		const during = visualState.stages.size;
		for (let k = 0; k < 5; k++) step();
		return [during, [visualState.stages.size, visualState.fade]];
	});
	assert.deepEqual([between, after], [2, [1, null]]);
});
it("shows a chosen scene as soon as it is compiled", async () => {
	await session.ev(() => {
		openVisuals();
	});
	await session.until(() => $("viz").classList.contains("drawn"), 90_000);
	await session.ev(() => document.querySelectorAll(".vpick")[11].click());
	await session.until(() => visualState.scene === 11 && !visualState.fade, 90_000);
	assert.equal(await session.ev(() => $("vizN").textContent), await session.ev(() => VISUAL_SCENES[11].name));
});
it("goes on drawing while it saves power", async () => {
	await session.ev(async () => {
		await saveVisualSettings({ quality: "eco", scene: 11 });
		openVisuals();
	});
	await session.until(() => visualState.frames > 3, 90_000);
});
it("opens with the scene that was asked for before", async () => {
	await session.ev(() => {
		showScene(11);
		openVisuals();
	});
	assert.equal(await session.ev(() => visualState.scene), 11);
});
it("opens with the scene the project was left at", async () => {
	await session.ev(async () => {
		await saveVisualSettings({ scene: 11 });
		openVisuals();
	});
	assert.equal(await session.ev(() => visualState.scene), 11);
});
it("keeps the words of a scene while it fades into the next", async () => {
	const [before, during] = await session.ev(() => {
		const bright = (pixels) => pixels.filter((value, k) => k % 4 === 0 && value > 150).length;
		const before = bright(drawBeats(13, 40));
		enterScene(11, 1);
		renderScene(256, 144, VISUAL_DEFAULTS, { beat: 1, text: "", seconds: 1 / 60 });
		return [before, bright(pictureNow())];
	});
	assert.ok(during > before / 2, `${during} of ${before} bright points are left`);
	assert.ok(before > 50, `${before} bright points of words`);
});
it("draws as before after the graphics chip was lost and came back", async () => {
	const [lost, reopened, back] = await session.ev(async () => {
		const { gl, kit } = visualState;
		const { exact } = kit;
		const chip = gl.getExtension("WEBGL_lose_context");
		const canvas = $("vizC");
		const event = (name) => new Promise((done) => canvas.addEventListener(name, done, { once: true }));
		const gone = event("webglcontextlost");
		chip.loseContext();
		await gone;
		openVisuals();
		const lost = [visualState.on, visualState.gl];
		const restored = event("webglcontextrestored");
		// The page has to be done with the loss before it can come back.
		setTimeout(() => chip.restoreContext());
		await restored;
		openVisuals();
		return [lost, visualState.on, [visualState.kit.exact === exact, visualState.gl.getError()]];
	});
	assert.deepEqual([lost, reopened, back], [[false, null], true, [true, 0]]);
});
