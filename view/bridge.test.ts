// What the view takes from its frame: the asks it knows, whole, and nothing else.
import assert from "node:assert/strict";
import { it } from "node:test";
import { OPS_MAX } from "../contract.ts";
import { CHANNEL, isPressed, parseAsk } from "./bridge.ts";

const say = (message: Record<string, unknown>) => parseAsk({ channel: CHANNEL, ...message });

it("takes the asks it knows", () => {
	assert.deepEqual(say({ kind: "ready" }), { kind: "ready" });
	assert.deepEqual(say({ kind: "change", id: 1, ops: [{ key: "bpm", json: "120" }] })?.kind, "change");
	assert.deepEqual(say({ kind: "get", id: 2, file: "f1", more: 1 }), { kind: "get", id: 2, file: "f1" });
	const play = { from: "web", what: "x", name: "", at: 0 };
	assert.deepEqual(say({ kind: "desk", id: 4, name: "airPlay", args: play }), {
		kind: "desk",
		id: 4,
		name: "airPlay",
		args: play,
	});
	assert.deepEqual(say({ kind: "mic", id: 5, on: true, device: "UCX", input: 2 }), {
		kind: "mic",
		id: 5,
		on: true,
		from: { device: "UCX", channel: 2 },
	});
	assert.deepEqual(say({ kind: "mic", id: 6, on: false }), {
		kind: "mic",
		id: 6,
		on: false,
		from: { device: "", channel: "all" },
	});
	const put = say({ kind: "put", id: 3, file: { id: "f", name: "a.mp3", use: "elsewhere" }, blob: new Blob(["x"]) });
	assert.equal(put?.kind === "put" && put.file.use, "library");
});

it("takes a change as large as the server does, and no larger", () => {
	const ops = Array.from({ length: OPS_MAX + 1 }, (_, i) => ({ key: `clip:${i}`, json: "1" }));
	assert.equal(say({ kind: "change", id: 1, ops: ops.slice(1) })?.kind, "change");
	assert.equal(say({ kind: "change", id: 1, ops }), undefined);
});

it("refuses the rest", () => {
	for (const message of [
		{ kind: "change", id: 1, ops: [] },
		{ kind: "change", id: 1, ops: [{ key: "", json: "1" }] },
		{ kind: "change", ops: [{ key: "a", json: "1" }] },
		{ kind: "put", id: 1, file: { id: "f", name: "a" }, blob: "not a blob" },
		{ kind: "get", id: 1, file: "" },
		{ kind: "save", id: 1, name: "a.wav" },
		{ kind: "desk", id: 1, name: "change", args: {} },
		{ kind: "desk", id: 1, name: "deskNow" },
		{ kind: "desk-take", id: 1, up: "a", blob: "x" },
		{ kind: "folder-choose", id: 1, ask: "/Volumes/USB" },
		{ kind: "folder-back", id: 1 },
		{ kind: "eval", id: 1, code: "1" },
	])
		assert.equal(say(message), undefined, JSON.stringify(message));
	assert.equal(parseAsk({ kind: "ready" }), undefined);
	assert.equal(parseAsk("ready"), undefined);
});

it("takes a press for one only while the browser says there was one", () => {
	const before = Object.getOwnPropertyDescriptor(navigator, "userActivation");
	const pressed = (isActive: boolean) =>
		Object.defineProperty(navigator, "userActivation", { configurable: true, value: { isActive } });
	try {
		pressed(false);
		assert.equal(isPressed(), false);
		pressed(true);
		assert.equal(isPressed(), true);
	} finally {
		if (before === undefined) Reflect.deleteProperty(navigator, "userActivation");
		else Object.defineProperty(navigator, "userActivation", before);
	}
});

it("hears that the page records, and takes silence about it for no", () => {
	assert.deepEqual(say({ kind: "now", now: null, recording: true }), { kind: "now", now: undefined, recording: true });
	assert.deepEqual(say({ kind: "now", now: null }), { kind: "now", now: undefined, recording: false });
});
