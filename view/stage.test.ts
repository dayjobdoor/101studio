// The frame's place: it follows the newest view, goes on without one, and a silent studio nobody sees is closed.
import assert from "node:assert/strict";
import { it, mock } from "node:test";
import {
	claimPlace,
	currentStage,
	handOverRequest,
	moveStudioTo,
	registerMessageBox,
	type StudioAt,
	setNowPlaying,
} from "./stage.ts";

const at = { workspace: "w", thing: "t" } as unknown as StudioAt;
const view = (name: string) => ({ name }) as unknown as HTMLElement;
const now = { on: true, title: "x", by: "", next: false };

it("stands in the newest view for as long as it plays", () => {
	mock.timers.enable({ apis: ["setTimeout", "Date"] });
	const [one, two] = [view("one"), view("two")];
	const leaveOne = claimPlace(one, at);
	const leaveTwo = claimPlace(two, at);
	assert.equal(currentStage().place, two);
	moveStudioTo(one);
	assert.equal(currentStage().place, one);
	leaveOne();
	assert.equal(currentStage().place, two);
	setNowPlaying(now);
	leaveTwo();
	mock.timers.tick(600_000);
	assert.deepEqual(currentStage(), { at, place: undefined, now, isBusy: false });
	setNowPlaying({ ...now, on: false });
	mock.timers.tick(60_000);
	setNowPlaying({ ...now, on: false, title: "y" });
	mock.timers.tick(61_000);
	assert.equal(currentStage().at, undefined);
	mock.timers.reset();
});

it("keeps a silent studio out of sight while it records or works, and closes it after", () => {
	mock.timers.enable({ apis: ["setTimeout", "Date"] });
	const leave = claimPlace(view("one"), at);
	setNowPlaying(undefined, true);
	leave();
	mock.timers.tick(600_000);
	assert.equal(currentStage().at, at);
	setNowPlaying(undefined);
	mock.timers.tick(121_000);
	assert.equal(currentStage().at, undefined);
	mock.timers.reset();
});

it("hands a request to the message box in sight, else to the next that opens, once and soon", () => {
	mock.timers.enable({ apis: ["Date"] });
	const got: string[] = [];
	assert.equal(handOverRequest("first", at), false);
	const close = registerMessageBox(({ text }) => got.push(text));
	assert.equal(handOverRequest("second", at), true);
	close();
	handOverRequest("late", at);
	mock.timers.tick(30_000);
	registerMessageBox(({ text }) => got.push(text))();
	assert.deepEqual(got, ["first", "second"]);
	mock.timers.reset();
});
