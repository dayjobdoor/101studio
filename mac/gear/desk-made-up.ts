// What the tests of the desks have in common: they run against devices made up there, small servers on free ports of this
// Mac that speak as the makers' programs do, keep what they were told, and break off when a test says so.
import assert from "node:assert/strict";
import { once } from "node:events";
import { type AddressInfo, createServer, type Socket } from "node:net";
import type { TestContext } from "node:test";
import type { Control, Desk, DeskAsk, DeskNow, Strip } from "./desks.ts";

export const portOf = (server: { address(): string | AddressInfo | null }) => (server.address() as AddressInfo).port;
export const pause = () => new Promise((resolve) => setTimeout(resolve, 5));
/** Waits for something to come true, looking often. */
export async function until<T>(look: () => T | undefined | false | Promise<T | undefined | false>): Promise<T> {
	for (const end = Date.now() + 10_000; Date.now() < end; await pause()) {
		const found = await look();
		if (found) return found;
	}
	throw new Error("never");
}
export const ask = (more: Partial<DeskAsk> = {}): DeskAsk => ({ device: "", mix: "", sends: [], since: 0, ...more });
/** Moves controls as a page does: after it was shown how they stand. */
export async function move(desk: Desk, more: Partial<DeskAsk>): Promise<DeskNow> {
	const { version } = await desk.sync(ask({ ...more, sends: [] }));
	return desk.sync(ask({ ...more, since: version }));
}
export const isOn = (desk: Desk, more: Partial<DeskAsk> = {}) =>
	until(async () => {
		const now = await desk.sync(ask(more));
		return now.status === "on" && now;
	});
export const stripOf = (now: DeskNow, name: string): Strip => {
	const strip = now.strips?.find((one) => one.name === name);
	assert.ok(strip, `${name} among ${now.strips?.map((one) => one.name).join(", ")}`);
	return strip;
};
export const controlOf = (now: DeskNow, name: string, what: Control["what"]): Control => {
	const control = stripOf(now, name).controls.find((one) => one.what === what);
	assert.ok(control, `${what} of ${name}`);
	return control;
};
export const told = (now: DeskNow, id: string) => now.values.find((one) => one.id === id)?.value;
export const reads = (now: DeskNow, name: string, what: Control["what"]) => told(now, controlOf(now, name, what).id);
/** A TCP server of this test, closed with its lines at the end. */
export async function serve(
	t: TestContext,
	hear: (line: Socket, bytes: Buffer) => void,
	greet?: (line: Socket) => void,
) {
	const lines = new Set<Socket>();
	const server = createServer((line) => {
		lines.add(line);
		line.on("error", () => {});
		line.on("close", () => lines.delete(line));
		line.on("data", (bytes) => hear(line, bytes));
		greet?.(line);
	});
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	const cut = () => {
		for (const line of lines) line.destroy();
	};
	t.after(() => {
		cut();
		server.close();
	});
	return { port: portOf(server), lines, cut };
}
