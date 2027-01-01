// A recording to a file, a service that falls behind and one that refuses, with a program standing in for ffmpeg.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { after, afterEach, beforeEach, it, mock } from "node:test";

const folder = mkdtempSync(join(tmpdir(), "101-cast-file-"));
const stand = join(folder, "bin/ffmpeg");
mkdirSync(join(folder, "bin"));
// With `refused` beside it, it ends at once, its last words the address it was given. With `deaf`, it never takes what it is sent. Else it takes all of it, and writes the file it was told once `go` is
// there. It ends when the test's folder is gone.
writeFileSync(
	stand,
	`#!/bin/sh
for file; do :; done
if [ -e "$0.refused" ]; then
	echo "Connection refused" >&2
	echo "Error opening output file $file." >&2
	exit 1
fi
if [ -e "$0.deaf" ]; then
	echo "time=1 the service answers slowly" >&2
	while [ -e "$0" ]; do sleep 0.05; done
	exit
fi
cat > /dev/null
while [ -e "$0" ] && [ ! -e "$0.go" ]; do sleep 0.05; done
[ -e "$0.go" ] && echo whole > "$file"
`,
);
chmodSync(stand, 0o755);
process.env.PATH = `${join(folder, "bin")}${delimiter}${process.env.PATH ?? ""}`;
process.env.XDG_MUSIC_DIR = join(folder, "Music");
process.env.TZ = "Asia/Tokyo";
const { broadcastStatus, sendBroadcastPiece, startBroadcast, stopBroadcast } = await import("./broadcast.ts");

beforeEach(() => {
	for (const mark of ["go", "deaf", "refused"]) rmSync(`${stand}.${mark}`, { force: true });
});
afterEach(() => {
	stopBroadcast();
	writeFileSync(`${stand}.go`, "");
});
after(() => rmSync(folder, { recursive: true, force: true }));
const until = async (what: string, test: () => boolean) => {
	for (const end = Date.now() + 10_000; Date.now() < end; await new Promise((ok) => setTimeout(ok, 50)))
		if (test()) return;
	throw new Error(`never ${what}: ${JSON.stringify(broadcastStatus())}`);
};
/** Starts a recording; answers where its file will be. */
const recording = async (name: string) => {
	await startBroadcast({ to: "", video: false, name });
	return join(folder, "Music/101 Studio", broadcastStatus().to);
};
const PIECE = Buffer.alloc(1_000).toString("base64");

it("lets a recording write its end for longer than a stream gets to hang up", async () => {
	const file = await recording("long end");
	mock.timers.enable({ apis: ["setTimeout"] });
	try {
		stopBroadcast();
		mock.timers.tick(30_000);
	} finally {
		mock.timers.reset();
	}
	writeFileSync(`${stand}.go`, "");
	await until("written whole", () => existsSync(file));
});

it("ends the recording of a page that sends nothing for 15 seconds, its file whole, and starts another", async () => {
	mock.timers.enable({ apis: ["setTimeout"] });
	let file = "";
	try {
		file = await recording("page gone");
		sendBroadcastPiece(PIECE);
		mock.timers.tick(14_000);
		sendBroadcastPiece(PIECE);
		mock.timers.tick(14_000);
		assert.notEqual(broadcastStatus().status, "failed", "a piece came 14 seconds ago");
		mock.timers.tick(1_000);
		assert.equal(broadcastStatus().status, "failed");
		assert.match(broadcastStatus().words, /nothing for 15 seconds/);
	} finally {
		mock.timers.reset();
	}
	writeFileSync(`${stand}.go`, "");
	await until("written whole", () => existsSync(file));
	assert.equal(readFileSync(file, "utf8"), "whole\n");
	await recording("the next");
	assert.equal(broadcastStatus().status, "starting");
});

it("names a recording by the person's own clock, and a second one of the same second beside it", async () => {
	mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 11, 29, 6, 56, 7) });
	try {
		const first = await recording("show");
		assert.equal(broadcastStatus().to, "show 2026-12-29-15-56-07.m4a");
		writeFileSync(`${stand}.go`, "");
		stopBroadcast();
		await until("written", () => existsSync(first));
		await recording("show");
		assert.equal(broadcastStatus().to, "show 2026-12-29-15-56-07 2.m4a");
	} finally {
		mock.timers.reset();
	}
});

it("lets a recording write its end when the studio's own process ends without stopping it", async () => {
	writeFileSync(`${stand}.go`, "");
	const code = `const { broadcastStatus, sendBroadcastPiece, startBroadcast } = await import(${JSON.stringify(new URL("./broadcast.ts", import.meta.url).href)});
		await startBroadcast({ to: "", video: false, name: "cut off" });
		sendBroadcastPiece("AAAA");
		console.log(broadcastStatus().to);
		process.exit(0);`;
	const name = execFileSync(process.execPath, ["--no-warnings", "--input-type=module", "-e", code], {
		encoding: "utf8",
	}).trim();
	await until("written whole", () => existsSync(join(folder, "Music/101 Studio", name)));
});

it("says that the service takes the stream too slowly, whatever ffmpeg said last", async () => {
	writeFileSync(`${stand}.deaf`, "");
	await startBroadcast({ to: "", video: false, name: "show" });
	await until("live", () => broadcastStatus().status === "live");
	const piece = Buffer.alloc(4_000_000).toString("base64");
	for (let sent = 0; sent < 40; sent++) sendBroadcastPiece(piece);
	await until("failed", () => broadcastStatus().status === "failed");
	assert.match(broadcastStatus().words, /too slowly/);
});

it("says why a stream failed without the key in its address", async () => {
	writeFileSync(`${stand}.refused`, "");
	await startBroadcast({ to: "rtmp://live.example.com/app/SECRET", video: false, name: "show" });
	await until("failed", () => broadcastStatus().status === "failed");
	assert.match(broadcastStatus().words, /^Error opening output file/);
	assert.doesNotMatch(JSON.stringify(broadcastStatus()), /SECRET/);
});
