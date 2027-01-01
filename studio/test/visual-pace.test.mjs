// When the visuals draw fewer pixels and when they change the scene: node --test studio/test/visual-pace.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";

const source = readFileSync(new URL("../visuals/pace.js", import.meta.url), "utf8");
const { createPace, isSceneOver, pacePicture, sceneAfter } = new Function(
	`${source}\nreturn {createPace,isSceneOver,pacePicture,sceneAfter}`,
)();
/** Shows `count` frames of `gap` ms where 16.7 are allowed; answers the sharpness after the last. */
const frames = (pace, count, gap) => {
	let share = 1;
	for (let i = 0; i < count; i++) share = pacePicture(pace, gap, 16.7);
	return share;
};

it("draws every pixel while frames are on time", () => {
	assert.equal(frames(createPace(), 600, 16.7), 1);
});
it("draws fewer pixels when frames come late", () => {
	assert.equal(frames(createPace(), 30, 25), 0.87);
});
it("goes down faster when frames are far too late", () => {
	assert.equal(frames(createPace(), 30, 45), 0.75);
});
it("comes back to every pixel after a smooth spell", () => {
	const pace = createPace();
	frames(pace, 30, 25);
	assert.equal(frames(pace, 360, 16.7), 1);
});
it("waits longer before it tries again what was too much", () => {
	const pace = createPace();
	frames(pace, 30, 25);
	frames(pace, 330, 16.7);
	frames(pace, 30, 25);
	assert.ok(frames(pace, 330, 16.7) < 1);
});
it("stays sharp on a screen of 30 frames a second, where fewer pixels gain nothing", () => {
	const pace = createPace();
	frames(pace, 150, 33.3);
	assert.equal(frames(pace, 3000, 33.3), 1);
});
it("goes down again when a slow chip is on a faster screen than before", () => {
	const pace = createPace();
	frames(pace, 150, 33.3);
	frames(pace, 60, 16.7);
	assert.ok(frames(pace, 60, 25) < 1);
});
for (const alone of [20, 30, 45, 60])
	it(`finds the pixels a chip can draw in time that takes ${alone} ms for all, on a screen of 60 frames`, () => {
		const pace = createPace();
		let share = 1;
		// The screen shows a picture that is late only at its next frame.
		const gapNow = () => Math.max(1, Math.ceil((alone * share ** 2) / 16.7)) * 16.7;
		let late = 0;
		for (let i = 0; i < 6000; i++) {
			if (i >= 3000 && gapNow() > 17) late++;
			share = pacePicture(pace, gapNow(), 16.7);
		}
		// Now and then it tries whether more has become possible.
		assert.ok(late < 300, `${late} of 3000 frames late, at ${share}`);
	});
it("takes a page that was away for no slowness", () => {
	const pace = createPace();
	assert.equal(frames(pace, 40, 1000), 1);
});

it("goes through all scenes in turn when none are chosen", () => {
	assert.deepEqual(
		[0, 5, 13].map((scene) => sceneAfter(scene, [], 14)),
		[1, 6, 0],
	);
});
it("keeps to the chosen scenes", () => {
	assert.deepEqual(
		[2, 7, 9].map((scene) => sceneAfter(scene, [9, 2, 7], 14)),
		[7, 9, 2],
	);
});
it("passes over chosen scenes there are none of", () => {
	assert.equal(sceneAfter(3, [3, 40, -1, "x"], 14), 3);
});

/** The beats at which the scene changes, while a song plays from `from` to `until`. */
const changes = (from, until, { every = 32, parts = false, sectionAt = Number.POSITIVE_INFINITY } = {}) => {
	const turn = {};
	const beats = [];
	for (let beat = from; beat < until; beat += 0.25)
		if (isSceneOver(turn, { beat, every, parts, section: beat >= sectionAt ? 1 : 0 })) beats.push(beat);
	return beats;
};
it("changes the scene on every eighth bar line", () => {
	assert.deepEqual(changes(0, 100), [32, 64, 96]);
});
it("changes with a new part of the song where that is wanted", () => {
	assert.deepEqual(changes(0, 40, { every: 64, parts: true, sectionAt: 20 }), [20]);
});
it("leaves a new part alone where it is not wanted", () => {
	assert.deepEqual(changes(0, 40, { every: 64, sectionAt: 20 }), []);
});
it("does not take a jump in the song for the end of a scene", () => {
	const turn = {};
	const at = (beat) => isSceneOver(turn, { beat, every: 32, parts: false, section: 0 });
	at(20);
	assert.equal(at(130), false);
});
it("gives a scene four bars at least", () => {
	assert.deepEqual(changes(28, 70), [64]);
});
