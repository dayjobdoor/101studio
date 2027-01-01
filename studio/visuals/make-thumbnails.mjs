// Draws the small pictures of the scene picker into thumbnails.js. After a scene was changed:
//   npm run build && GPU=1 node studio/visuals/make-thumbnails.mjs && npm run build
import { writeFileSync } from "node:fs";
import { studio } from "../test/harness.mjs";

/** What shows each scene best: seconds into the song, and a palette. */
const MOMENTS = {
	system: [17, "deck"],
	tunnel: [5, "neon"],
	hills: [17, "sunset"],
	aurora: [24, "ocean"],
	chrome: [8, "deck"],
	kaleido: [17, "deck"],
	record: [8, "deck"],
	galaxy: [8, "deck"],
	ink: [14, "neon"],
	coral: [17, "sunset"],
	dance: [8, "neon"],
	scope: [17, "roots"],
	whirl: [17, "neon"],
	words: [17, "gold"],
};
const page = await studio("chromium", { width: 1100, height: 700 });
const pictures = await page.ev(async (moments) => {
	const [width, height, small] = [992, 576, [248, 144]];
	$("viz").hidden = false;
	initVisuals();
	Object.assign($("vizC"), { width, height });
	const { buffer, bpm, off } = await prepareSong(BUILTIN_SONGS[1]);
	const sound = buffer.getChannelData(0);
	const rate = buffer.sampleRate;
	const out = {};
	for (const [i, scene] of VISUAL_SCENES.entries()) {
		const [until, pal] = moments[scene.id];
		visualState.scene = i;
		resetPictures();
		for (let time = 1; time <= until; time += 1 / 30) {
			const at = Math.round(time * rate);
			const beat = ((time - off) * bpm) / 60;
			const samples = sound.slice(at - EAR_FFT, at);
			const settings = { ...VISUAL_DEFAULTS, pal };
			hearFrame({ decibels: decibelsAt(sound, at), samples, rate, seconds: 1 / 30, beat }, settings);
			// The scenes that keep nothing need only their last frames.
			if (scene.parts || time > until - 1)
				renderScene(width, height, settings, {
					beat,
					text: scene.ownWords ? "101" : "",
					seconds: 1 / 30,
					twice: true,
				});
		}
		const { gl } = visualState;
		const pixels = new Uint8Array(width * height * 4);
		gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
		const [full, cut] = [el("canvas", { width, height }), el("canvas", { width: small[0], height: small[1] })];
		const image = new ImageData(new Uint8ClampedArray(pixels.buffer), width, height);
		full.getContext("2d").putImageData(image, 0, 0);
		const pen = cut.getContext("2d");
		pen.imageSmoothingQuality = "high";
		// The chip counts its rows from below.
		pen.setTransform(1, 0, 0, -1, 0, small[1]);
		pen.drawImage(full, 0, 0, ...small);
		out[scene.id] = cut.toDataURL("image/webp", 0.78);
	}
	return out;
}, MOMENTS);
await page.close();
const lines = Object.entries(pictures).map(([id, picture]) => `\t${id}: "${picture}",\n`);
writeFileSync(
	new URL("./thumbnails.js", import.meta.url),
	`// Small pictures of the scenes for the picker. Made by make-thumbnails.mjs.\n\nconst SCENE_THUMBNAILS = {\n${lines.join("")}};\n`,
);
console.log(`${Math.round(lines.join("").length / 1024)} KB`);
