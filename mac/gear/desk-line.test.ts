import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:net";
import { it, type TestContext } from "node:test";
import { Board, isOursOrTheMacs, type Line, lineDesk } from "./desk-line.ts";
import { ask, move, portOf, serve, told, until } from "./desk-made-up.ts";
import type { Control } from "./desks.ts";

function madeUp(t: TestContext, options?: { again?: number; idle?: number }) {
	const lines: { line: Line & { over: boolean }; board: Board<number>; writes: [string, number][] }[] = [];
	const desk = lineDesk(() => {
		const board = new Board<number>();
		board.hear("fader", -10);
		const writes: [string, number][] = [];
		const line = {
			status: "on" as const,
			words: "",
			name: "Test",
			board,
			over: false,
			mixes: () => [
				{ id: "", name: "Main" },
				{ id: "2", name: "Phones" },
			],
			strips: (mix: string) => {
				const one = (id: string, what: Control["what"], more: { locked?: boolean } = {}) => {
					const control = board.control({
						id,
						what,
						kind: what === "level" ? "slider" : "switch",
						low: what === "level" ? -60 : 0,
						high: what === "level" ? 6 : 1,
						at: [id],
						read: (raw) => raw,
						form: (value) => value,
						...more,
					});
					return control === undefined ? [] : [control];
				};
				const controls = [
					...one(mix === "2" ? "send" : "fader", "level"),
					...one("mute", "mute"),
					...one("power", "phantom"),
				];
				return [
					{ id: "1", side: "input" as const, name: "Mic", controls, meter: board.meter("m", ["m"], (raw) => raw) },
				];
			},
			write: (id: string, value: number) => void writes.push([id, value]),
			close: () => {
				line.over = true;
			},
		};
		lines.push({ line, board, writes });
		return line;
	}, options);
	t.after(() => desk.close());
	return { desk, lines };
}

it("tells everything once, then only what is new", async (t) => {
	const { desk, lines } = madeUp(t);
	const first = await desk.sync(ask());
	assert.deepEqual(
		first.strips?.[0]?.controls.map(({ id }) => id),
		["fader"],
	);
	assert.deepEqual(first.values, [{ id: "fader", value: -10 }]);
	const second = await desk.sync(ask({ since: first.version }));
	assert.equal(second.strips, undefined);
	assert.deepEqual(second.values, []);
	lines[0]?.board.hear("fader", -8);
	const third = await desk.sync(ask({ since: second.version }));
	assert.equal(third.strips, undefined, "a moved fader is no new mixer");
	assert.deepEqual(third.values, [{ id: "fader", value: -8 }]);
	// Another mix, and a control whose value came late.
	lines[0]?.board.hear("send", -20);
	lines[0]?.board.hear("mute", 1);
	const other = await desk.sync(ask({ since: third.version, mix: "2" }));
	assert.equal(other.mix, "2");
	assert.deepEqual(other.values, [
		{ id: "send", value: -20 },
		{ id: "mute", value: 1 },
	]);
	assert.equal((await desk.sync(ask({ since: other.version, mix: "gone" }))).mix, "");
	assert.ok((await desk.sync(ask({ since: other.version + 1e6 }))).strips, "a page that knows a later server");
});

it("sends only what a control takes, its last value, and never 48 V", async (t) => {
	const { desk, lines } = madeUp(t);
	lines[0]?.board.hear("mute", 0);
	await desk.sync(ask());
	const [made] = lines;
	assert.ok(made);
	made.board.hear("mute", 0);
	made.board.hear("power", 0);
	await desk.sync(ask());
	const send = (...sends: [string, number][]) => move(desk, { sends: sends.map(([id, value]) => ({ id, value })) });
	await send(["fader", 100], ["fader", 40]);
	await send(["fader", -500]);
	await send(["mute", 0.5], ["power", 1], ["send", -3], ["nothing", 1], ["fader", Number.NaN]);
	await send(["mute", 1]);
	assert.deepEqual(made.writes, [
		["fader", 6],
		["fader", -60],
		["mute", 1],
	]);
});

it("opens a broken line anew without repeating anything, and closes when nobody asks", async (t) => {
	const { desk, lines } = madeUp(t, { again: 0, idle: 30 });
	const before = await desk.sync(ask());
	await move(desk, { sends: [{ id: "fader", value: 3 }] });
	assert.equal(lines.length, 1);
	if (lines[0]) lines[0].line.over = true;
	const now = await desk.sync(ask({ since: before.version }));
	assert.equal(lines.length, 2);
	assert.ok(now.strips, "the mixer is told again");
	assert.equal(told(now, "fader"), -10, "what the device has, not what was sent before");
	assert.deepEqual(lines[1]?.writes, []);
	await until(() => lines[1]?.line.over);
	await desk.sync(ask());
	assert.equal(lines.length, 3);
});

it("does not send to a line that was opened anew what was moved while the last one was shown", async (t) => {
	const { desk, lines } = madeUp(t, { again: 0 });
	const { version } = await desk.sync(ask());
	if (lines[0]) lines[0].line.over = true;
	await desk.sync(ask({ since: version, sends: [{ id: "fader", value: 3 }] }));
	assert.deepEqual([lines.length, lines[1]?.writes], [2, []]);
});

it("knows a program of this person and a service of the Mac by its port, and trusts no other", async (t) => {
	const { port } = await serve(t, () => {});
	assert.equal(await isOursOrTheMacs(port, /no such program/), true);
	const closed = createServer().listen(0, "127.0.0.1");
	await once(closed, "listening");
	const free = portOf(closed);
	closed.close();
	assert.equal(await isOursOrTheMacs(free, /no such program/), false);
	assert.equal(await isOursOrTheMacs(free, /launchd/), true);
});
