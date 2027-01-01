// A show sent out for real, to a listener on this Mac.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import {
	broadcastArgs,
	broadcastStatus,
	broadcastTarget,
	sendBroadcastPiece,
	startBroadcast,
	stopBroadcast,
} from "./broadcast.ts";
import { locate, programEnv, run } from "./programs.ts";

const ffmpeg = (await locate("ffmpeg")) ?? "";
let folder = "";
before(async () => {
	folder = await mkdtemp(join(tmpdir(), "101-cast-"));
});
let listener: ReturnType<typeof spawn> | undefined;
after(() => {
	listener?.kill("SIGKILL");
	stopBroadcast();
});
after(() => rm(folder, { recursive: true, force: true }));
const until = async (what: string, test: () => boolean, seconds = 40) => {
	for (const end = Date.now() + seconds * 1000; Date.now() < end; await new Promise((ok) => setTimeout(ok, 100)))
		if (test()) return;
	throw new Error(`never ${what}: ${JSON.stringify(broadcastStatus())}`);
};

/** A port nothing listens on. */
const freePort = () =>
	new Promise<number>((resolve, reject) => {
		const server = createServer().once("error", reject);
		server.listen(0, "127.0.0.1", () => {
			const address = server.address();
			server.close(() => resolve(typeof address === "object" && address ? address.port : 0));
		});
	});

it("sends only where a live stream goes, the key kept secret", () => {
	for (const bad of ["", "file:///etc/passwd", "http://a.b/x", "rtmp://", "tee:x", "rtmp://a b"])
		assert.throws(() => broadcastTarget(bad));
	const target = broadcastTarget("rtmp://live.example.com/app/SECRET");
	assert.equal(target.shown, "live.example.com");
	assert.equal(broadcastArgs(target, true).at(-1), "rtmp://live.example.com/app/SECRET");
	assert.ok(broadcastArgs(target, false).includes("color=c=black:s=1280x720:r=30"));
	assert.ok(broadcastArgs(broadcastTarget("icecast://source:x@h:8000/live"), false).includes("libmp3lame"));
});

it("reaches a listener with picture and sound", { skip: ffmpeg === "" }, async () => {
	const show = join(folder, "show.mp4");
	const picture = [
		"-f",
		"lavfi",
		"-i",
		"testsrc=size=320x180:rate=30:duration=6",
		"-f",
		"lavfi",
		"-i",
		"sine=duration=6",
	];
	const piped = [
		"-c:v",
		"libx264",
		"-g",
		"30",
		"-pix_fmt",
		"yuv420p",
		"-c:a",
		"aac",
		"-movflags",
		"frag_keyframe+empty_moov",
	];
	await run(ffmpeg, ["-y", ...picture, ...piped, show], { timeoutMs: 60_000 }).done;
	const [got, at] = [join(folder, "got.flv"), `rtmp://127.0.0.1:${await freePort()}/live/KEY123`];
	const hears = spawn(ffmpeg, ["-y", "-listen", "1", "-i", at, "-c", "copy", got], {
		env: programEnv(),
		stdio: "ignore",
	});
	listener = hears;
	const gone = new Promise((ok) => hears.once("exit", ok));
	await new Promise((ok) => setTimeout(ok, 1500));
	await startBroadcast({ to: at, video: true, name: "x" });
	const bytes = await readFile(show);
	for (let from = 0; from < bytes.length; from += 60_000) {
		sendBroadcastPiece(bytes.subarray(from, from + 60_000).toString("base64"));
		await new Promise((ok) => setTimeout(ok, 40));
	}
	await until("live", () => broadcastStatus().status === "live");
	assert.equal(broadcastStatus().to, "127.0.0.1");
	stopBroadcast();
	await gone;
	const { stderr } = await run(ffmpeg, ["-i", got, "-f", "null", "-"], { timeoutMs: 60_000 }).done;
	assert.match(stderr, /Video: h264[\s\S]*Audio: aac/);
	await until("over", () => broadcastStatus().status === "idle");
	await startBroadcast({ to: `rtmp://127.0.0.1:${await freePort()}/live/KEY`, video: false, name: "x" });
	sendBroadcastPiece(bytes.subarray(0, 200_000).toString("base64"));
	await until("refused", () => broadcastStatus().status === "failed");
	stopBroadcast();
});

it("starts one of two broadcasts asked for at once", { skip: ffmpeg === "" }, async () => {
	const to = `rtmp://127.0.0.1:${await freePort()}/live/KEY`;
	const start = () => startBroadcast({ to, video: false, name: "x" });
	const answers = await Promise.allSettled([start(), start()]);
	stopBroadcast();
	assert.deepEqual(
		answers.map((answer) => (answer.status === "rejected" ? answer.reason.message : "started")),
		["started", "busy"],
	);
	await until("over", () => broadcastStatus().status === "idle");
});
