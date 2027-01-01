// The studio without Pi, started as a person starts it: a program of its own, asked over HTTP and through the `101` door.
import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import {
	chmodSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { createServer, request } from "node:http";
import { type AddressInfo, connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { inspect } from "node:util";
import * as real from "@earendil-works/pi-roam/v1";
import { checkValue } from "@earendil-works/pi-roam/v1";
import * as own from "./base.ts";

const START = fileURLToPath(new URL("start.mjs", import.meta.url));
const running = new Set<ChildProcess>();
let home: string;
beforeEach(() => {
	home = mkdtempSync(join(tmpdir(), "101-alone-"));
	mkdirSync(join(home, "bin"));
	symlinkSync(fileURLToPath(new URL("fake-pi.mjs", import.meta.url)), join(home, "bin/pi"));
});
afterEach(async () => {
	for (const child of running) await ended(child);
	rmSync(home, { recursive: true, force: true });
});
after(() => {
	for (const child of running) child.kill("SIGKILL");
});
/**
 * A shell that takes its time, as a person's may: it says what it has set only once the test lets it, by `go`. The studio
 * asks it when it was not started from a terminal (no TERM), which is when Pi takes long to start.
 */
function slowShell() {
	const shell = join(home, "shell");
	const gate = join(home, "go");
	writeFileSync(shell, `#!/bin/sh\nwhile [ ! -e '${gate}' ]; do sleep 0.05; done\nexec /usr/bin/env -0\n`, {
		mode: 0o755,
	});
	return { env: { TERM: undefined, SHELL: shell }, go: () => writeFileSync(gate, "") };
}
const env = () => ({
	...process.env,
	STUDIO101_HOME: home,
	STUDIO101_SOCKET: join(home, "s.sock"),
	XDG_MUSIC_DIR: home,
	NODE_TEST_CONTEXT: undefined,
	NODE_OPTIONS: "",
	PATH: `${join(home, "bin")}:${process.env.PATH}`,
	TERM: "dumb",
});
function ended(child: ChildProcess, signal: NodeJS.Signals = "SIGTERM") {
	running.delete(child);
	if (child.exitCode !== null) return Promise.resolve();
	return new Promise((resolve) => child.once("exit", resolve) && child.kill(signal));
}
/** Starts it on a free port; answers its address and key once it says them. */
async function started(...more: (string | Record<string, string | undefined>)[]) {
	const [options, other] = [
		more.filter((one) => typeof one === "string"),
		more.find((one) => typeof one === "object"),
	];
	const child = spawn(process.execPath, [START, "--port", "0", "--no-open", ...options], {
		env: { ...env(), ...other },
	});
	running.add(child);
	let said = "";
	child.stderr?.on("data", (words) => {
		said += words;
	});
	const [, at = "", key = ""] = await new Promise<string[]>((resolve, reject) => {
		child.stdout?.on("data", (words) => {
			said += words;
			const found = /(http:\/\/127\.0\.0\.1:\d+)\/#key=([\w-]+)/.exec(said);
			if (found !== null) resolve([...found]);
		});
		child.once("exit", () => reject(new Error(said)));
	});
	const call = async (name: string, args: unknown, headers: Record<string, string> = {}) => {
		const answer = await fetch(`${at}/call/${name}`, {
			method: "POST",
			headers: { "x-studio-key": key, origin: at, ...headers },
			body: JSON.stringify(args),
		});
		return { status: answer.status, ...(await answer.json().catch(() => ({}))) } as Record<string, unknown>;
	};
	return { child, at, key, call };
}
const change = (key: string, value: unknown) => ({ ops: [{ key, json: JSON.stringify(value) }] });
/** The first line the studio tells its page: the project. */
async function project({ at, key }: { at: string; key: string }) {
	const answer = await fetch(`${at}/events`, { headers: { "x-studio-key": key, "x-take": "1" } });
	const reader = (answer.body as ReadableStream<Uint8Array>).getReader();
	const { value } = await reader.read();
	await reader.cancel();
	const lines = new TextDecoder().decode(value).split("\n");
	return JSON.parse(lines.find((line) => line.includes("revision")) ?? "");
}

it("keeps the project when it is started again", async () => {
	const first = await started();
	assert.deepEqual(await first.call("change", change("bpm", 97)), { status: 200, value: 1 });
	await ended(first.child, "SIGKILL");
	assert.deepEqual(await project(await started()), { revision: 1, text: '{"bpm":97}' });
});
it("goes back to the project of the last start when it can't be read, and says so", async () => {
	const first = await started();
	await first.call("change", change("bpm", 97));
	await ended(first.child);
	await ended((await started()).child);
	writeFileSync(join(home, "project.json"), '{"revision":4,"proj');
	const { at, key } = await started();
	const answer = await fetch(`${at}/events`, { headers: { "x-studio-key": key } });
	const { value } = await (answer.body as ReadableStream<Uint8Array>).getReader().read();
	assert.match(new TextDecoder().decode(value), /"trouble":"earlier"/);
	assert.deepEqual(await project({ at, key }), { revision: 1, text: '{"bpm":97}' });
});
it("still has the project it went back to after a quit without a change", async () => {
	const first = await started();
	await first.call("change", change("bpm", 97));
	await ended(first.child);
	await ended((await started()).child);
	writeFileSync(join(home, "project.json"), '{"revision":4,"proj');
	await ended((await started()).child);
	assert.deepEqual(await project(await started()), { revision: 1, text: '{"bpm":97}' });
});
it("reads a folder the person chose on the Mac, also after another start", async () => {
	const drive = join(home, "drive");
	mkdirSync(drive);
	writeFileSync(join(drive, "one.mp3"), "one");
	// In the place of the Mac's own window, which never opens in a test.
	const chooser = join(home, "chooser");
	writeFileSync(chooser, `#!/bin/sh\necho '${drive}'\n`, { mode: 0o755 });
	const env = { STUDIO101_CHOOSER: chooser, XDG_MUSIC_DIR: join(home, "bin") };
	const first = await started(env);
	const { value } = await first.call("folderChoose", { ask: "open", language: "ja" });
	const { state, folder } = value as { state: string; folder: { at: string } };
	assert.equal(state, "done");
	const refused = await first.call("folderChoose", { ask: "open", language: "ja", path: "/etc" });
	assert.equal(refused.status, 400, "a page can't name a place");
	await ended(first.child);
	const { call } = await started(env);
	const listing = (await call("musicFolder", { path: folder.at })).value as { files: { name: string }[] };
	assert.deepEqual(
		listing.files.map(({ name }) => name),
		["one.mp3"],
	);
	assert.equal((await call("musicFolder", { path: drive })).status, 400, "nor by its place");
});
it("saves nothing more once another studio has opened the folder", async () => {
	const hung = await started();
	hung.child.kill("SIGSTOP");
	const second = await started();
	hung.child.kill("SIGCONT");
	await second.call("change", change("bpm", 88));
	assert.match(String((await hung.call("change", change("bpm", 1))).error), /別の 101 Studio が/);
	assert.equal(JSON.parse(readFileSync(join(home, "project.json"), "utf8")).project.bpm, 88);
});
it("shows no change that could not be saved", async () => {
	const studio = await started();
	await studio.call("change", change("bpm", 97));
	writeFileSync(join(home, "owner"), "another studio");
	assert.equal((await studio.call("change", change("bpm", 1))).status, 400);
	assert.deepEqual(await project(studio), { revision: 1, text: '{"bpm":97}' });
});
it("saves the changes it was given just before it was quit", async () => {
	const { child, at, key } = await started();
	const { host, port } = new URL(at);
	const names = Array.from({ length: 20 }, (_, i) => `memo:${i}`);
	const asks = names.map((name) => {
		const body = JSON.stringify(change(name, 1));
		const head = `POST /call/change HTTP/1.1\r\nHost: ${host}\r\nOrigin: ${at}\r\nX-Studio-Key: ${key}`;
		return `${head}\r\nContent-Length: ${body.length}\r\n\r\n${body}`;
	});
	// All in one piece: once the first is answered, the others are there too, waiting to be written.
	const page = connect(Number(port), "127.0.0.1");
	page.on("error", () => {});
	const answered = new Promise((resolve) => page.once("data", resolve));
	page.write(asks.join(""));
	await answered;
	await ended(child);
	const saved = JSON.parse(readFileSync(join(home, "project.json"), "utf8")).project;
	assert.deepEqual(Object.keys(saved).sort(), names.sort());
});
it("keeps the project and the key from the other people of the Mac", async () => {
	chmodSync(home, 0o755);
	const { call } = await started();
	await call("change", change("bpm", 97));
	const rights = (name: string) => (statSync(join(home, name)).mode & 0o777).toString(8);
	assert.equal(rights("."), "700");
	for (const name of ["project.json", "key", "owner", "port"]) assert.equal(rights(name), "600", name);
});
it("does not take another program on its port for the studio, nor send a person there with the key", async () => {
	const stranger = createServer((_, answer) => answer.end("hello"));
	await new Promise<void>((resolve) => stranger.listen(0, "127.0.0.1", resolve));
	try {
		const { port } = stranger.address() as AddressInfo;
		writeFileSync(join(home, "port"), String(port));
		writeFileSync(join(home, "key"), "the-key-of-an-earlier-start");
		const { at, key } = await started();
		assert.notEqual(new URL(at).port, String(port));
		assert.notEqual(key, "the-key-of-an-earlier-start");
	} finally {
		stranger.close();
	}
});
it("opens for nobody with the key of an earlier start", async () => {
	const first = await started();
	await ended(first.child);
	const { at } = await started();
	assert.equal((await fetch(`${at}/events`, { headers: { "x-studio-key": first.key } })).status, 403);
});
it("puts a project it can't read aside, unharmed", async () => {
	writeFileSync(join(home, "project.json"), '{"revision":4,"proj');
	assert.deepEqual(await project(await started()), { revision: 0, text: "{}" });
	const aside = readdirSync(home).find((name) => name.startsWith("project broken"));
	assert.equal(readFileSync(join(home, aside ?? ""), "utf8"), '{"revision":4,"proj');
});
it("holds changes made at the same moment, one after the other", async () => {
	const studio = await started();
	const said = await Promise.all([1, 2, 3, 4, 5].map((n) => studio.call("change", change(`memo:${n}`, n))));
	assert.deepEqual(said.map(({ value }) => value).sort(), [1, 2, 3, 4, 5]);
	assert.equal(Object.keys(JSON.parse((await project(studio)).text)).length, 5);
});
it("answers with the running studio's address when it is started twice", async () => {
	const { at } = await started();
	assert.equal((await started()).at, at);
});
for (const [who, headers] of [
	["a caller without the key", { "x-studio-key": "" }],
	["another page of the browser", { origin: "http://127.0.0.1:1" }],
] as const)
	it(`refuses ${who}`, async () => {
		const studio = await started();
		assert.equal((await studio.call("change", change("bpm", 1), headers)).status, 403);
		assert.equal((await project(studio)).revision, 0);
	});
/** Another program of this Mac that listens, and is no studio. */
async function stranger() {
	const other = createServer((_request, response) => response.end("hello"));
	await new Promise<void>((resolve) => other.listen(0, "127.0.0.1", resolve));
	return { port: (other.address() as { port: number }).port, close: () => other.close() };
}
it("keeps the key and the project for this person alone", async () => {
	chmodSync(home, 0o755);
	const studio = await started();
	await studio.call("change", change("bpm", 97));
	assert.equal(statSync(home).mode & 0o777, 0o700);
	for (const name of ["key", "port", "owner", "project.json"])
		assert.equal(statSync(join(home, name)).mode & 0o777, 0o600, name);
});
it("takes no other program for a studio that runs already", async () => {
	await ended((await started()).child);
	const other = await stranger();
	writeFileSync(join(home, "port"), String(other.port));
	const { at } = await started();
	other.close();
	assert.notEqual(new URL(at).port, String(other.port));
});
it("says that the port is taken, and takes no other by itself", async () => {
	const other = await stranger();
	const child = spawn(process.execPath, [START, "--port", String(other.port), "--no-open"], { env: env() });
	running.add(child);
	let said = "";
	child.stderr?.on("data", (words) => {
		said += words;
	});
	const code = await new Promise((resolve) => child.once("exit", resolve));
	other.close();
	assert.deepEqual([code, /is taken by another program/.test(said)], [1, true], said);
});
it("lets the page around the frame load and reach nothing but the studio itself", async () => {
	const { at } = await started();
	const policy = ((await fetch(at)).headers.get("content-security-policy") ?? "").split("; ");
	const nonce = /'nonce-[\w+/=]+'/.exec(policy.join(" "))?.[0];
	for (const rule of [
		"default-src 'none'",
		`script-src 'self' ${nonce}`,
		"connect-src 'self'",
		"frame-src 'self' blob:",
		"frame-ancestors 'none'",
	])
		assert.ok(policy.includes(rule), rule);
});
it("lets the page of the Mac app alone ask for the files opened with it", async () => {
	const { at } = await started("--app");
	const policy = (await fetch(new URL("/", at))).headers.get("content-security-policy") ?? "";
	assert.ok(policy.split("; ").includes("connect-src 'self' studio-file:"), policy);
});
it("refuses a page whose name leads here from the outside", async () => {
	const { at } = await started();
	const status = await new Promise((resolve) =>
		request(at, { headers: { host: "evil.example" } }, (answer) => resolve(answer.statusCode)).end(),
	);
	assert.equal(status, 421);
});
it("tells the project to nobody without the key", async () => {
	const { at } = await started();
	assert.equal((await fetch(`${at}/events`)).status, 403);
});
it("gives the studio's frame no network, and the page around it nothing but this server", async () => {
	const { at } = await started();
	const policyOf = async (path: string) =>
		((await fetch(at + path)).headers.get("content-security-policy") ?? "").split("; ");
	for (const path of ["/studio", "/studio-en"]) {
		const policy = await policyOf(path);
		for (const rule of ["default-src 'none'", "sandbox allow-scripts", "frame-ancestors 'self'"])
			assert.ok(policy.includes(rule), `${path}: ${rule}`);
		assert.deepEqual(policy.filter((rule) => rule.startsWith("connect-src")), []); // biome-ignore format: a line
	}
	const policy = await policyOf("/");
	for (const rule of ["default-src 'none'", "connect-src 'self'", "frame-ancestors 'none'"])
		assert.ok(policy.includes(rule), rule);
	assert.match(policy.find((rule) => rule.startsWith("script-src")) ?? "", /^script-src 'self' 'nonce-[\w+/=]+'$/);
});
it("hands out the files of its page, and no other file of its own", async () => {
	const { at } = await started();
	const statusOf = async (path: string) => (await fetch(`${at}/m/${path}`)).status;
	assert.equal(await statusOf("standalone/page.ts"), 200);
	for (const path of ["package.json", "standalone/server.ts", "agents/socket.ts", "..%2f..%2fetc%2fhosts"])
		assert.equal(await statusOf(path), 404, path);
});
it("refuses a request larger than any change", async () => {
	const { call } = await started();
	const { status, error } = await call("change", change("memo:1", "a".repeat(9_000_000)));
	assert.deepEqual([status, error], [400, "too large"]);
});
it("ends when the app that started it is gone", async () => {
	const { child } = await started("--app");
	const end = new Promise((resolve) => child.once("exit", resolve));
	child.stdin?.end();
	assert.equal(await end, 0);
});
it("writes a recording whole before it ends", async () => {
	// Stands in for ffmpeg: takes what it is sent, then needs a moment to write the file it was told.
	const stand = join(home, "bin/ffmpeg");
	writeFileSync(stand, '#!/bin/sh\nfor file; do :; done\ncat > /dev/null\nsleep 0.3\necho whole > "$file"\n');
	chmodSync(stand, 0o755);
	const { child, call } = await started();
	const { value } = await call("castStart", { to: "", video: false, name: "show" });
	await call("castPiece", { base64: "AAAA" });
	await ended(child);
	const file = join(home, "101 Studio", (value as { to: string }).to);
	assert.equal(readFileSync(file, "utf8"), "whole\n");
});
it("tells the page while the Mac records, so that the app can ask before it quits", async (t) => {
	const { at, key, call } = await started();
	const answer = await fetch(`${at}/events`, { headers: { "x-studio-key": key, "x-take": "1" } });
	const lines = (answer.body as ReadableStream<Uint8Array>).getReader();
	/** The next time the page is told whether the Mac works. */
	const working = async () => {
		for (;;) {
			const { value, done } = await lines.read();
			const [, said] = /"working":(true|false)/.exec(new TextDecoder().decode(value)) ?? [];
			if (said !== undefined) return said === "true";
			if (done) throw new Error("the studio has gone");
		}
	};
	const begun = await call("castStart", { to: "", video: false, name: "night" });
	if (/ffmpeg is not installed/.test(String(begun.error))) return t.skip("no ffmpeg");
	assert.equal(await working(), true);
	await call("castStop", {});
	assert.equal(await working(), false);
	await lines.cancel();
});
it("knows every method the page may call", async () => {
	const studio = await started();
	const bridge = readFileSync(new URL("../view/bridge.ts", import.meta.url), "utf8");
	const names = [...(/const DESK = \[([\s\S]*?)\]/.exec(bridge)?.[1] ?? "").matchAll(/"(\w+)"/g)].map(
		([, name]) => name,
	);
	assert.ok(names.length > 20);
	for (const name of ["change", "musicFolder", "musicPiece", "deskTake", "castPiece", ...names]) {
		// An unknown field is refused before anything happens, by a method that exists.
		const { error } = await studio.call(String(name), { nothing: 1 });
		assert.match(String(error), /unknown field/, name);
	}
});
/** The talk with Pi once Pi has nothing more to do, as the page is told of it. */
async function talkAfter({ at, key, call }: Awaited<ReturnType<typeof started>>, text: string, until = "idle") {
	const answer = await fetch(`${at}/events`, { headers: { "x-studio-key": key, "x-take": "1" } });
	const reader = (answer.body as ReadableStream<Uint8Array>).getReader();
	assert.equal((await call("piSay", { text })).status, 200);
	let rest = "";
	let begun = false;
	for (;;) {
		const { value, done } = await reader.read();
		if (done) throw new Error("the studio has gone");
		const lines = (rest + new TextDecoder().decode(value)).split("\n");
		rest = lines.pop() ?? "";
		for (const line of lines) {
			const { talk } = line === "" ? {} : JSON.parse(line);
			if (talk === undefined) continue;
			begun ||= talk.lines.some((one: { text: string }) => one.text === text);
			if (!begun || talk.busy !== (until === "busy")) continue;
			if (until === "anew" && talk.lines.at(-1)?.key !== "piAnew") continue;
			await reader.cancel();
			return talk.lines as { who: string; text: string; key?: string }[];
		}
	}
}
it("shows Pi's answer as one text, however many pieces it comes in", async () => {
	assert.deepEqual(await talkAfter(await started(), "irie ☀"), [
		{ who: "person", text: "irie ☀" },
		{ who: "pi", text: "irie ☀" },
	]);
});
it("lets Pi work the studio", async () => {
	const lines = await talkAfter(await started(), "tool status {}");
	assert.equal(lines[1]?.text, "status");
	assert.equal(JSON.parse(lines[2]?.text ?? "").mac.status, "idle");
});
it("keeps Pi from files outside the Music folder", async () => {
	const lines = await talkAfter(await started(), 'tool play {"what":"/etc/hosts"}');
	// Nothing was put on: no line says so, only what went wrong.
	assert.deepEqual(
		lines.map(({ who }) => who),
		["person", "problem"],
	);
});
it("goes on with the talk after the person has stopped Pi", async () => {
	const studio = await started();
	await talkAfter(studio, "wait", "busy");
	assert.equal((await studio.call("piStop", {})).status, 200);
	// As the person does, whose button says Stop until then.
	await talkOnce(studio, (talk) => !talk.busy);
	const lines = await talkAfter(studio, "again");
	assert.equal(lines.at(-1)?.text, "again");
});
/** Follows what the page is told of the talk until it `fits`. */
async function talkOnce({ at, key }: { at: string; key: string }, fits: (talk: Talk) => boolean): Promise<Talk> {
	const answer = await fetch(`${at}/events`, { headers: { "x-studio-key": key, "x-take": "1" } });
	const reader = (answer.body as ReadableStream<Uint8Array>).getReader();
	for (let rest = ""; ; ) {
		const { value, done } = await reader.read();
		if (done) throw new Error("the studio has gone");
		const lines = (rest + new TextDecoder().decode(value)).split("\n");
		rest = lines.pop() ?? "";
		for (const line of lines) {
			const { talk } = (line === "" ? {} : JSON.parse(line)) as { talk?: Talk };
			if (talk === undefined || !fits(talk)) continue;
			await reader.cancel();
			return talk;
		}
	}
}
type Talk = { busy: boolean; missing: boolean; lines: { who: string; text: string }[] };
const says = (text: string) => (talk: Talk) => talk.lines.some((one) => one.text === text);
it("does only the request sent last when the one before was stopped while Pi started", async () => {
	const shell = slowShell();
	const studio = await started(shell.env);
	// What Pi does of it shows on the Mac's player, which stands at 80.
	const stopped = 'tool volume {"level":55}';
	const first = studio.call("piSay", { text: stopped });
	await talkOnce(studio, says(stopped));
	await studio.call("piStop", {});
	const second = studio.call("piSay", { text: "irie" });
	await talkOnce(studio, says("irie"));
	shell.go();
	// The answer says which was told to Pi: the page keeps the other in its box.
	assert.deepEqual([(await first).value, (await second).value], [false, true]);
	const { lines } = await talkOnce(studio, (talk) => !talk.busy && talk.lines.at(-1)?.who === "pi");
	assert.deepEqual(lines, [
		{ who: "person", text: stopped },
		{ who: "person", text: "irie" },
		{ who: "pi", text: "irie" },
	]);
	const { value } = (await studio.call("air", {})) as { value?: { player: { volume: number } } };
	assert.equal(value?.player.volume, 80);
});
it("says why Pi stopped and that it begins anew, and starts it again for the next request", async () => {
	const studio = await started();
	const [why, then] = (await talkAfter(studio, "die", "anew")).slice(-2);
	assert.deepEqual([why, then?.key], [{ who: "problem", text: "no sign-in" }, "piAnew"]);
	assert.equal((await talkAfter(studio, "hello")).at(-1)?.text, "hello");
});
it("finds Pi where only the person's shell leads, as in an app opened from the Finder", async () => {
	// Where Pi's installer puts it when no folder of the PATH suits.
	const folder = join(home, ".pi/agent/bin");
	mkdirSync(folder, { recursive: true });
	symlinkSync(fileURLToPath(new URL("fake-pi.mjs", import.meta.url)), join(folder, "pi"));
	rmSync(join(home, "bin/pi"));
	const shell = join(home, "shell");
	const asked = join(home, "asked");
	writeFileSync(shell, `#!/bin/sh\necho once >> '${asked}'\nPATH="${folder}:$PATH" exec /usr/bin/env -0\n`, {
		mode: 0o755,
	});
	// No folder that may hold the real pi: the home is this test's, the PATH an app's, with Node for the stand-in.
	const PATH = `${join(process.execPath, "..")}:/usr/bin:/bin`;
	const studio = await started({ TERM: undefined, SHELL: shell, HOME: home, PATH });
	assert.deepEqual(await talkAfter(studio, "irie"), [
		{ who: "person", text: "irie" },
		{ who: "pi", text: "irie" },
	]);
	// A Pi that is started again does not wait for the shell once more.
	await talkAfter(studio, "die");
	assert.equal((await talkAfter(studio, "again")).at(-1)?.text, "again");
	assert.equal(readFileSync(asked, "utf8"), "once\n");
});
it("goes on when Pi prints a line that is none of its records", async () => {
	const studio = await started();
	assert.deepEqual(await talkAfter(studio, "plain a new version is available"), [
		{ who: "person", text: "plain a new version is available" },
		{ who: "problem", text: "a new version is available" },
		{ who: "pi", text: "plain a new version is available" },
	]);
	assert.equal((await talkAfter(studio, "still here")).at(-1)?.text, "still here");
});
it("says in the reader's language why a request was not taken", async () => {
	const { call } = await started();
	await call("piSay", { text: "wait" });
	assert.match(String((await call("piSay", { text: "more" })).error), /まだ作業中/);
	assert.match(String((await call("piSay", { text: "more" }, { "x-language": "en" })).error), /still at work/);
	assert.match(String((await call("piSay", { text: "x".repeat(20_001) })).error), /20,000 文字まで/);
});
it("says that Pi has stopped when it ends without a word of its own", async () => {
	const lines = await talkAfter(await started(), "die quietly", "anew");
	assert.deepEqual(lines.at(-2), { who: "problem", text: "Pi has stopped.", key: "piStopped" });
});
for (const [when, end] of [
	["a new talk", (studio: Awaited<ReturnType<typeof started>>) => studio.call("piForget", {})],
	["the studio's own end", (studio: Awaited<ReturnType<typeof started>>) => ended(studio.child)],
] as const)
	it(`leaves no Pi behind that does not end when it is told to, after ${when}`, async () => {
		const studio = await started();
		await studio.call("piSay", { text: "stay" });
		const pi = Number((await talkOnce(studio, (talk) => talk.lines.at(-1)?.who === "pi")).lines.at(-1)?.text);
		const isThere = () => {
			try {
				return process.kill(pi, 0);
			} catch {
				return false;
			}
		};
		try {
			assert.equal(isThere(), true);
			await end(studio);
			// Within the five seconds it is given, and a little.
			for (const last = Date.now() + 15_000; isThere() && Date.now() < last; )
				await new Promise((resolve) => setTimeout(resolve, 100));
			assert.equal(isThere(), false);
		} finally {
			if (isThere()) process.kill(pi, "SIGKILL");
		}
	});
it("lets nobody without the key talk to Pi", async () => {
	const { call } = await started();
	assert.equal((await call("piSay", { text: "hi" }, { "x-studio-key": "" })).status, 403);
});
it("says what went wrong in the reader's language", async () => {
	const { call } = await started();
	const missing = { path: "no such folder" };
	assert.match(String((await call("musicFolder", missing)).error), /ミュージックの中に/);
	assert.match(String((await call("musicFolder", missing, { "x-language": "en" })).error), /no such folder or song/);
});

// `base.ts` stands for Pi Roam's own shapes: what one refuses, so must the other.
const shapeOf = ({ obj, str, int, num, opt, arr, bool, oneOf }: typeof real) =>
	obj({
		name: str({ min: 1, max: 3 }),
		count: opt(int({ min: 0, max: 9 })),
		share: opt(num({ min: 0, max: 1 })),
		on: opt(bool()),
		kind: opt(oneOf("x", "y")),
		list: opt(arr(num(), { min: 1, max: 2 })),
	});
for (const value of [
	{ name: "abc" },
	{ name: "" },
	{ name: "abcd" },
	{ name: "😀😀😀" },
	{ name: "😀😀😀😀" },
	{ name: 1 },
	{},
	null,
	[],
	"text",
	{ name: "a", more: 1 },
	{ name: "a", count: undefined },
	{ name: "a", count: null },
	{ name: "a", count: 1.5 },
	{ name: "a", count: -1 },
	{ name: "a", count: 10 },
	{ name: "a", share: Number.NaN },
	{ name: "a", share: Number.POSITIVE_INFINITY },
	{ name: "a", share: 1.1 },
	{ name: "a", on: 1 },
	{ name: "a", kind: "z" },
	{ name: "a", list: [] },
	{ name: "a", list: [1, 2, 3] },
	{ name: "a", list: ["1"] },
	{ name: "a", list: [1, 2], count: 3, share: 0.5, on: false, kind: "y" },
])
	it(`agrees with Pi on ${inspect(value, { breakLength: Infinity })}`, () => {
		const theirs = checkValue(shapeOf(real), value as never) === undefined;
		const ours = own.checkValue(shapeOf(own as unknown as typeof real) as never, value) === undefined;
		assert.equal(ours, theirs);
	});
