import assert from "node:assert/strict";
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";

const folder = mkdtempSync(join(tmpdir(), "101-gear-"));
process.env.STUDIO101_GEAR = folder;
const { Gear } = await import("./gear.ts");

const tools =
	process.platform === "darwin" &&
	(() => {
		try {
			execFileSync("/usr/bin/xcode-select", ["-p"], { stdio: "ignore" });
			return true;
		} catch {
			return false;
		}
	})();
// A studio open on this Mac sees the test's device too: so it bears no name the studio knows a controller by, and sends a
// control that works nothing there.
const NAME = "101 test port";
let controller: ChildProcess;
const lamps: string[] = [];
const PATIENCE = 1_500;
const gear = new Gear(() => fileURLToPath(new URL("./gear.swift", import.meta.url)), PATIENCE);

before(() => {
	if (!tools) return;
	const program = join(folder, "virtual");
	execFileSync("/usr/bin/swiftc", [fileURLToPath(new URL("./virtual.swift", import.meta.url)), "-o", program]);
	controller = spawn(program, [NAME], { stdio: ["pipe", "pipe", "ignore"] });
	createInterface({ input: controller.stdout as NodeJS.ReadableStream }).on("line", (line) => lamps.push(line));
});
after(() => {
	gear.stop();
	controller?.kill();
	rmSync(folder, { recursive: true, force: true });
});

const until = async <T>(look: () => Promise<T | undefined>): Promise<T> => {
	for (let i = 0; i < 200; i++) {
		const found = await look();
		if (found !== undefined) return found;
	}
	throw new Error("never");
};

it("wakes the later of two waits of one page", async () => {
	const quiet = new Gear(() => "/nonexistent/gear.swift", 100_000);
	let { state, now } = await quiet.wait("page", { looked: 1, state: -1 });
	// Its program can't be built: once that is told, only another wait wakes one.
	while (process.platform === "darwin" && now?.status !== "failed")
		({ state, now } = await quiet.wait("page", { looked: 1, state }));
	const first = quiet.wait("page", { looked: 1, state });
	const second = quiet.wait("page", { looked: 1, state });
	await first;
	const third = quiet.wait("page", { looked: 1, state });
	const woken = second.then(() => "woken");
	assert.equal(await Promise.race([woken, new Promise((ok) => setTimeout(ok, 3000, "asleep").unref())]), "woken");
	await quiet.wait("page", { looked: 1, state: -1 });
	await third;
});

it("waits for the process's end once, however often its code is loaded anew", async () => {
	const before = process.listenerCount("exit");
	const anew = "./gear.ts?anew";
	await import(anew);
	assert.equal(process.listenerCount("exit"), before);
});

it("talks with a MIDI controller both ways", { skip: !tools }, async () => {
	let state = 0;
	const now = await until(async () => {
		const answer = await gear.wait("page", { looked: 1, state });
		state = answer.state;
		return answer.now?.status === "on" &&
			answer.now.devices.length > 0 &&
			answer.now.inputs.some((one) => one.name === NAME)
			? answer.now
			: undefined;
	});
	assert.ok(now.devices.every(({ name, ins, outs }) => name !== "" && ins + outs > 0));
	const [from, to] = [now.inputs, now.outputs].map((list) => list.find(({ name }) => name === NAME)?.id ?? "");
	// The page used last hears what is played, another one does not.
	const other = gear.wait("other", { looked: 0, state });
	const waiting = gear.wait("page", { looked: 2, state });
	const at = performance.now();
	controller.stdin?.write("176 119 1\n");
	const { played } = await waiting;
	assert.ok(performance.now() - at < PATIENCE / 2, "it arrives at once, not when the wait ends");
	assert.deepEqual(
		played.map(({ port, bytes }) => ({ port, bytes })),
		[{ port: from, bytes: [176, 119, 1] }],
	);
	assert.deepEqual((await other).played, []);
	gear.order([{ do: "send", id: to ?? "", bytes: [176, 119, 1, 176, 118, 2] }]);
	await until(async () => {
		await new Promise((resolve) => setTimeout(resolve, 20));
		return lamps.length >= 1 ? true : undefined;
	});
	assert.equal(lamps.join(" "), "176 119 1 176 118 2");

	// A program of an instrument: one message far longer than a packet is declared to be, whole both ways.
	const dump = [0xf0, 0x7d, ...Array.from({ length: 600 }, (_, i) => i % 128), 0xf7];
	controller.stdin?.write(`${dump.join(" ")}\n`);
	const heard: number[] = [];
	await until(async () => {
		const answer = await gear.wait("page", { looked: 3, state });
		state = answer.state;
		for (const { port, bytes } of answer.played) if (port === from) heard.push(...bytes);
		return heard.at(-1) === 0xf7 ? true : undefined;
	});
	assert.deepEqual(heard, dump);
	lamps.length = 0;
	gear.order([{ do: "send", id: to ?? "", bytes: dump }]);
	await until(async () => {
		await new Promise((resolve) => setTimeout(resolve, 20));
		return lamps.join(" ").endsWith(" 247") ? true : undefined;
	});
	assert.equal(lamps.join(" "), dump.join(" "));
});

it("tells what the Mac's own output lets one set", { skip: !tools }, async (t) => {
	const { macDesk } = await import("./desk-mac.ts");
	const desk = macDesk(() => gear);
	let state = 0;
	const output = await until(async () => {
		const { now, state: next } = await gear.wait("page", { looked: 1, state });
		state = next;
		return now?.devices.find(({ id }) => id === now.output);
	});
	assert.equal(output.outNames.length, output.outs);
	if (output.kind !== "built-in") return t.skip("another output is in use");
	const found = await until(async () => {
		const now = await desk.sync({ device: output.id, mix: "", sends: [], since: 0 });
		if (now.status !== "waiting") return now;
		await gear.wait("page", { looked: 1, state });
	});
	desk.close();
	const level = found.strips?.flatMap(({ controls }) => controls).find(({ what }) => what === "level");
	assert.ok(level !== undefined && level.low < level.high);
	const value = found.values.find(({ id }) => id === level.id)?.value ?? Number.NaN;
	assert.ok(value >= level.low && value <= level.high);
});
