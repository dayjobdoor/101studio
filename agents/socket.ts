// A Unix socket for programs of this Mac's user (the `101` command). Its folder is accessible only to that user, so no
// token is needed. One JSON message per line: `{ id, tool, args, cwd?, agent? }`, answered with `{ id, ok, value | error }`.
// `agent` marks the studio's own Pi (`standalone/pi-tools.mjs`), which plays only what an agent in Pi Roam may.
import { chmodSync, mkdirSync, rmSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { musicHome } from "../mac/music-home.ts";
import { callTool, toolList } from "./tools.ts";

const OWN_PATH = join(homedir(), ".local/state/101studio/studio.sock");
export const SOCKET_PATH = process.env.STUDIO101_SOCKET ?? OWN_PATH;
const LINE_MAX = 4_000_000;

async function answered(line: string): Promise<string> {
	let id: unknown = null;
	try {
		const asked = JSON.parse(line) as {
			id?: unknown;
			tool?: unknown;
			args?: unknown;
			cwd?: unknown;
			agent?: unknown;
		};
		id = asked.id ?? null;
		if (asked.tool === "tools") return JSON.stringify({ id, ok: true, value: toolList() });
		const args = typeof asked.args === "object" && asked.args !== null ? { ...asked.args } : {};
		const value =
			asked.agent === true
				? await callTool(String(asked.tool), args, musicHome(), musicHome())
				: await callTool(String(asked.tool), args, typeof asked.cwd === "string" ? asked.cwd : undefined);
		return JSON.stringify({ id, ok: true, value });
	} catch (error) {
		return JSON.stringify({ id, ok: false, error: error instanceof Error ? error.message : "failed" });
	}
}

/** Opens the socket at `path`, replacing an earlier one. */
export function openSocket(path = SOCKET_PATH): Server {
	mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
	// Its own folder only, whichever door lies in it: another place that was asked for may be shared.
	if (dirname(path) === dirname(OWN_PATH)) chmodSync(dirname(path), 0o700);
	rmSync(path, { force: true });
	const open = new Set<Socket>();
	const server = createServer((socket) => {
		open.add(socket);
		socket.on("close", () => open.delete(socket));
		socket.on("error", () => {});
		socket.setEncoding("utf8");
		let rest = "";
		socket.on("data", (chunk) => {
			rest += String(chunk);
			if (rest.length > LINE_MAX) return void socket.destroy();
			const lines = rest.split("\n");
			rest = lines.pop() ?? "";
			for (const line of lines) {
				if (line.trim() !== "") void answered(line).then((said) => socket.writable && socket.write(`${said}\n`));
			}
		});
	});
	server.on("error", (error) => console.error(`dj: the door for the 101 program: ${error.message}`));
	server.listen(path, () => chmodSync(path, 0o600));
	server.unref();
	// Node waits with closing until every caller has gone: they are told by being dropped, not left waiting for an answer.
	const close = server.close.bind(server);
	server.close = (done) => {
		for (const socket of open) socket.destroy();
		return close(done);
	};
	return server;
}

const KEY = Symbol.for("hotmilk.dj.gate");
const kept = globalThis as unknown as Record<symbol, Server | undefined>;
/** Keeps one socket per process: a reloaded plugin replaces the previous one's. */
export function keepSocketOpen(): void {
	// A test must not take over the running Pi's socket.
	if (process.env.NODE_TEST_CONTEXT !== undefined && process.env.STUDIO101_SOCKET === undefined) return;
	kept[KEY]?.close();
	kept[KEY] = openSocket();
}
