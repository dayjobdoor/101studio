// The door for other programs, what an agent may play, and the hub to the open page.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, stat, symlink, writeFile } from "node:fs/promises";
import type { Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import { playableTargets } from "../mac/playable.ts";
import { Hub, hub } from "./hub.ts";
import { openSocket } from "./socket.ts";

let folder = "";
let gate: Server;
before(async () => {
	folder = await mkdtemp(join(tmpdir(), "101-air-"));
	gate = openSocket(join(folder, "in", "s.sock"));
});
after(async () => {
	gate.close();
	await rm(folder, { recursive: true, force: true });
});

/** Runs `101` against this test's door. */
const program = (args: string[], input = "") =>
	new Promise<{ code: number | null; out: string; err: string }>((resolve) => {
		const child = spawn(process.execPath, [fileURLToPath(new URL("../bin/101.mjs", import.meta.url)), ...args], {
			env: { ...process.env, STUDIO101_SOCKET: join(folder, "in", "s.sock"), STUDIO101_LANG: "ja" },
		});
		let [out, err] = ["", ""];
		child.stdout.on("data", (chunk) => {
			out += chunk;
		});
		child.stderr.on("data", (chunk) => {
			err += chunk;
		});
		child.on("close", (code) => resolve({ code, out, err }));
		child.stdin.end(input);
	});

it("takes words, addresses, files and folders", async () => {
	// Nothing named is the studio's own track, whose place only a loaded plugin knows: here, that it is shipped.
	assert.ok((await stat(fileURLToPath(new URL("../assets/123.mp3", import.meta.url)))).size > 1_000_000);
	assert.equal((await playableTargets("king tubby"))[0]?.at, "ytdl://ytsearch1:king tubby");
	for (const name of ["10 b.mp3", "2 a.mp3", "cover.jpg", ".hidden.mp3"]) await writeFile(join(folder, name), "x");
	assert.deepEqual(
		(await playableTargets(".", folder)).map(({ name }) => name),
		["2 a", "10 b"],
	);
	assert.equal((await playableTargets("2 a.mp3", folder))[0]?.name, "2 a");
	await assert.rejects(playableTargets("cover.jpg", folder), /not a sound/);
	await assert.rejects(playableTargets("./none.mp3", folder), /no such file/);
	await assert.rejects(playableTargets("file:///etc/passwd"));
});

it("tells an agent nothing of what lies outside the Music folder", async () => {
	const music = join(folder, "Music");
	await mkdir(join(music, "a"), { recursive: true });
	await writeFile(join(music, "a", "in.mp3"), "x");
	await writeFile(join(folder, "there.mp3"), "x");
	const said = (what: string) =>
		playableTargets(what, music, music).then(
			(found) => found[0]?.name,
			(error: Error) => error.message,
		);
	assert.equal(await said("a/in.mp3"), "in");
	const refusal = await said("../there.mp3");
	assert.match(refusal ?? "", /only files in/);
	for (const what of [
		"../not-there.mp3",
		join(folder, "there.mp3"),
		join(folder, "not-there.mp3"),
		"a/../../there.mp3",
		"a/../../no.mp3",
	])
		assert.equal(await said(what), refusal, what);
	await symlink(folder, join(music, "out"));
	await symlink(join(folder, "there.mp3"), join(music, "a", "linked.mp3"));
	for (const what of ["out/there.mp3", "out/not-there.mp3", "out/no/not-there.mp3", "a/linked.mp3"])
		assert.equal(await said(what), refusal, what);
	assert.deepEqual(
		(await playableTargets("a", music, music)).map(({ name }) => name),
		["in"],
		"a folder's links lead nowhere either",
	);
});

it("plays an agent only addresses of the open internet", async () => {
	for (const address of [
		"http://127.0.0.1:8080/x.mp3",
		"http://192.168.1.5/x",
		"http://[::1]/x",
		"http://localhost/x",
	])
		await assert.rejects(playableTargets(address, folder, folder), /public internet/, address);
	assert.equal(
		(await playableTargets("http://127.0.0.1:8080/x.mp3", folder))[0]?.at,
		"http://127.0.0.1:8080/x.mp3",
		"a person may",
	);
});

it("hands back the answer or refusal of the page that plays", async () => {
	const hub2 = new Hub(300);
	const page = (id: string, playing: boolean, more: object = {}) =>
		hub2.sync(id, { playing, shown: true, report: JSON.stringify({ id }), done: [], wait: false, ...more });
	await assert.rejects(hub2.ask("songs", {}), /not open/);
	await page("quiet", false);
	await page("loud", true);
	await page("quiet", false);
	assert.deepEqual(hub2.report, { id: "loud" });
	const waiting = page("loud", true, { wait: true });
	const answer = hub2.ask("songs", { query: "x" });
	const [ask] = await waiting;
	assert.deepEqual([ask?.action, ask?.args], ["songs", '{"query":"x"}']);
	await page("loud", true, { done: [{ id: ask?.id, ok: true, value: "[1]" }] });
	assert.deepEqual(await answer, [1]);
	const refused = assert.rejects(hub2.ask("deck", {}), /no song/);
	const [second] = await page("loud", true);
	await page("loud", true, { done: [{ id: second?.id, ok: false, value: "no song" }] });
	await refused;
	await assert.rejects(hub2.ask("deck", {}, 50), /did not answer/);
	assert.deepEqual(await page("quiet", false, { wait: true }), []);
});

it("lets only this person in", async () => {
	assert.equal((await stat(join(folder, "in"))).mode & 0o777, 0o700);
	assert.equal((await stat(join(folder, "in", "s.sock"))).mode & 0o777, 0o600);
});

it("serves a terminal", async () => {
	const now = await program([]);
	assert.equal(now.code, 0, now.err);
	assert.match(now.out, /何も流していません/);
	assert.match((await program(["help"])).out, /radio/);
	const none = await program(["call", "deck", '{"action":"play"}']);
	assert.equal(none.code, 1);
	assert.match(none.err, /not open/);
	assert.match((await program(["vol", "loud"])).err, /130/);
	assert.match((await program(["call", "volume", '{"level":40,"x":1}'])).err, /takes no "x"/);
	assert.match((await program(["vol", "200"])).out, /130/);
	// An option is no song.
	assert.match((await program(["studio", "--help"])).err, /Unknown option '--help'/);
	assert.match((await program(["studio", "--prot", "4777"])).err, /Unknown option '--prot'/);
});

it("serves an agent over MCP", async () => {
	hub().leaveRequest("夜明けまでの番組を作って");
	const messages = [
		{ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: {} } },
		{ method: "notifications/initialized" },
		{ id: 2, method: "tools/list" },
		{ id: 3, method: "tools/call", params: { name: "status", arguments: {} } },
		{ id: 4, method: "tools/call", params: { name: "requests", arguments: {} } },
		{ id: 5, method: "tools/call", params: { name: "nothing" } },
		{ id: 6, method: "resources/list" },
	];
	const { out } = await program(
		["mcp"],
		messages.map((message) => JSON.stringify({ jsonrpc: "2.0", ...message })).join("\n"),
	);
	const answers = new Map(
		out
			.trim()
			.split("\n")
			.map((line) => JSON.parse(line))
			.map((answer) => [answer.id, answer]),
	);
	assert.equal(answers.size, 6);
	assert.equal(answers.get(1).result.protocolVersion, "2025-06-18");
	const names = answers.get(2).result.tools.map(({ name }: { name: string }) => name);
	for (const name of ["play", "radio", "control", "volume", "status", "deck", "show", "say", "project_change"])
		assert.ok(names.includes(name), name);
	assert.equal(answers.get(3).result.structuredContent.mac.status, "idle");
	assert.match(answers.get(4).result.content[0].text, /夜明け/);
	assert.equal(answers.get(5).result.isError, true);
	assert.equal(answers.get(6).error.code, -32601);
});
