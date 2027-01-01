// Live streaming: pipes the page's recording into ffmpeg, which sends it to an RTMP service (YouTube, Twitch), an Icecast
// server or a file. The address contains the stream key, so it is kept in memory only, never stored and never returned.
import { type ChildProcess, spawn } from "node:child_process";
import { access, mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { fileName, HOME_NAME } from "./jobs.ts";
import { musicHome } from "./music-home.ts";
import { locate, plainText, programEnv } from "./programs.ts";

export type BroadcastStatus = {
	readonly status: "idle" | "starting" | "live" | "failed";
	readonly seconds: number;
	readonly kbps: number;
	readonly words: string;
	readonly to: string;
};
type Cast = {
	child: ChildProcess;
	at: number;
	bytes: number;
	status: BroadcastStatus["status"];
	words: string;
	to: string;
	isFile: boolean;
	/** Runs out when the page sends nothing. */
	quiet?: NodeJS.Timeout;
};
const KEY = Symbol.for("hotmilk.dj.cast");
const kept = globalThis as unknown as Record<symbol, Cast | undefined>;
/** Every ffmpeg that has not ended yet: one that still writes its end too, after a stop or behind a newer broadcast. */
const running = new Set<ChildProcess>();
// Newer code takes over: what the code before it sent out is closed as a stop closes it, a file whole.
if (kept[KEY] !== undefined) close(kept[KEY]);
kept[KEY] = undefined;

/** Parses a stream address; only RTMP and Icecast are allowed. */
export function broadcastTarget(address: string): { kind: "rtmp" | "icecast"; url: string; shown: string } {
	const text = address.trim();
	if (!/^(rtmps?|icecast):\/\/[^\s]+$/i.test(text))
		throw new Error("an rtmp://, rtmps:// or icecast:// address is needed");
	const url = new URL(text);
	return { kind: url.protocol === "icecast:" ? "icecast" : "rtmp", url: text, shown: plainText(url.hostname) };
}

const VIDEO = ["-c:v", "libx264", "-preset", "veryfast", "-tune", "zerolatency", "-pix_fmt", "yuv420p", "-r", "30"];
export function broadcastArgs(
	target: ReturnType<typeof broadcastTarget> | { kind: "file"; url: string },
	video: boolean,
): string[] {
	const head = ["-hide_banner", "-nostdin", "-loglevel", "warning", "-stats", "-fflags", "+genpts+discardcorrupt"];
	const from = [...head, "-i", "pipe:0"];
	if (target.kind === "icecast") {
		const mp3 = ["-vn", "-c:a", "libmp3lame", "-b:a", "192k", "-ar", "44100", "-content_type", "audio/mpeg"];
		return [...from, ...mp3, "-f", "mp3", target.url];
	}
	if (target.kind === "file") {
		return [...from, ...(video ? [...VIDEO, "-crf", "20"] : ["-vn"]), "-c:a", "aac", "-b:a", "256k", target.url];
	}
	// These services reject audio without video, so a black picture is added.
	const picture = video ? [] : ["-f", "lavfi", "-i", "color=c=black:s=1280x720:r=30"];
	const maps = video ? [] : ["-map", "1:v:0", "-map", "0:a:0", "-shortest"];
	const rate = ["-b:v", video ? "4500k" : "600k", "-maxrate", "4500k", "-bufsize", "9000k", "-g", "60"];
	return [
		...from,
		...picture,
		...maps,
		...VIDEO,
		...rate,
		"-c:a",
		"aac",
		"-b:a",
		"160k",
		"-ar",
		"44100",
		"-f",
		"flv",
		target.url,
	];
}

export const broadcastStatus = (): BroadcastStatus => {
	const cast = kept[KEY];
	if (cast === undefined) return { status: "idle", seconds: 0, kbps: 0, words: "", to: "" };
	const seconds = (Date.now() - cast.at) / 1000;
	const kbps = Math.round((cast.bytes * 8) / 1000 / Math.max(1, seconds));
	return { status: cast.status, seconds: Math.round(seconds), kbps, words: cast.words, to: cast.to };
};

/** A moment as a recording's name says it: by the person's own clock, to the second. */
function stampOf(at: Date): string {
	const two = (part: number) => String(part).padStart(2, "0");
	const day = [at.getFullYear(), two(at.getMonth() + 1), two(at.getDate())];
	return [...day, two(at.getHours()), two(at.getMinutes()), two(at.getSeconds())].join("-");
}
/** `name.ext` in `folder`, or `name 2.ext`, …: the first that no file has. ffmpeg would refuse a name that is taken. */
async function freeFile(folder: string, name: string, ext: string): Promise<string> {
	for (let n = 1; ; n++) {
		const file = join(folder, `${name}${n === 1 ? "" : ` ${n}`}${ext}`);
		const isTaken = await access(file).then(
			() => true,
			() => false,
		);
		if (!isTaken || n > 999) return file;
	}
}

/** The page sends a piece every second. One that sends none for this long is gone: loaded anew, closed, or broken. */
const PAGE_GONE = 15_000;
/** Lets ffmpeg take what waits and write its end; one that does not end by itself is ended. */
function close(cast: Cast): void {
	clearTimeout(cast.quiet);
	cast.child.stdin?.end();
	// A file's index is written at its end, after all that waits: cut off before, nobody can open it.
	setTimeout(() => cast.child.kill("SIGKILL"), cast.isFile ? 60_000 : 8_000).unref();
}
/** Nobody else would end the broadcast of a page that is gone: no other could start, and a file would never be whole. */
function expectPiece(cast: Cast): void {
	clearTimeout(cast.quiet);
	cast.quiet = setTimeout(() => {
		if (cast.status !== "starting" && cast.status !== "live") return;
		cast.status = "failed";
		cast.words = "the page sent nothing for 15 seconds";
		close(cast);
	}, PAGE_GONE);
	cast.quiet.unref();
}

/** Set while one is being opened, which takes a moment: a second must not start beside it. */
let opening = false;
export async function startBroadcast({ to, video, name }: { to: string; video: boolean; name: string }): Promise<void> {
	const now = broadcastStatus().status;
	if (now === "starting" || now === "live" || opening) throw new Error("busy");
	opening = true;
	try {
		await openBroadcast({ to, video, name });
	} finally {
		opening = false;
	}
}
async function openBroadcast({ to, video, name }: { to: string; video: boolean; name: string }): Promise<void> {
	const ffmpeg = await locate("ffmpeg");
	if (ffmpeg === undefined) throw new Error("ffmpeg is not installed");
	let target: Parameters<typeof broadcastArgs>[0];
	let shown: string;
	if (to.trim() === "") {
		const folder = join(musicHome(), HOME_NAME);
		await mkdir(folder, { recursive: true });
		const file = await freeFile(folder, `${fileName(name)} ${stampOf(new Date())}`, video ? ".mp4" : ".m4a");
		target = { kind: "file", url: file };
		shown = basename(file);
	} else {
		const asked = broadcastTarget(to);
		target = asked;
		shown = asked.shown;
	}
	const secret = target.url;
	const child = spawn(ffmpeg, broadcastArgs(target, video), {
		env: programEnv(),
		cwd: homedir(),
		stdio: ["pipe", "ignore", "pipe"],
	});
	const cast: Cast = {
		child,
		at: Date.now(),
		bytes: 0,
		status: "starting",
		words: "",
		to: shown,
		isFile: target.kind === "file",
	};
	kept[KEY] = cast;
	expectPiece(cast);
	running.add(child);
	// A recording is left to end by itself: its input closes with this process, and then it writes the file's end.
	const end = () => {
		if (!cast.isFile) child.kill("SIGKILL");
	};
	process.once("exit", end);
	child.stdin.on("error", () => {});
	let last = "";
	child.stderr.setEncoding("utf8");
	child.stderr.on("data", (chunk: string) => {
		if (/time=\d/.test(chunk) && cast.status === "starting") cast.status = "live";
		const line = chunk
			.split(/[\r\n]+/)
			.filter((text) => text.trim() !== "" && !/^(frame|size)=/.test(text.trim()))
			.at(-1);
		// ffmpeg's error messages contain the address: remove it so that the key does not leak.
		if (line !== undefined)
			last = plainText(line.replaceAll(secret, "…").replace(/(rtmps?|icecast):\/\/\S+/gi, "…")).slice(0, 300);
	});
	child.once("error", () => {
		process.off("exit", end);
		running.delete(child);
		cast.status = "failed";
		cast.words = "ffmpeg did not start";
	});
	child.once("exit", (code) => {
		process.off("exit", end);
		running.delete(child);
		clearTimeout(cast.quiet);
		if (kept[KEY] !== cast) return;
		if (cast.status === "idle") kept[KEY] = undefined;
		else if (code === 0 && cast.status !== "failed") cast.status = "idle";
		else {
			cast.status = "failed";
			cast.words ||= last || `exit ${code}`;
		}
	});
}
/** One piece of the page's recording, in order. */
export function sendBroadcastPiece(base64: string): BroadcastStatus {
	const cast = kept[KEY];
	if (cast === undefined || cast.status === "failed") return broadcastStatus();
	const bytes = Buffer.from(base64, "base64");
	// When the service stops accepting data, end the stream instead of buffering without limit.
	if ((cast.child.stdin?.writableLength ?? 0) > 64_000_000) {
		cast.child.kill("SIGKILL");
		cast.words = "the service takes the stream too slowly";
		return broadcastStatus();
	}
	cast.bytes += bytes.length;
	cast.child.stdin?.write(bytes);
	expectPiece(cast);
	return broadcastStatus();
}
export function stopBroadcast(): void {
	const cast = kept[KEY];
	if (cast === undefined) return;
	if (cast.status === "failed") {
		kept[KEY] = undefined;
		return;
	}
	cast.status = "idle";
	close(cast);
}
/** Stops the broadcast and waits until every ffmpeg has written its end, `ms` at most: for when the studio itself ends. */
export async function broadcastEnded(ms: number): Promise<void> {
	stopBroadcast();
	const gone = [...running].map((child) => new Promise((resolve) => child.once("exit", resolve)));
	if (gone.length === 0) return;
	let late: NodeJS.Timeout | undefined;
	await Promise.race([
		Promise.all(gone),
		new Promise((resolve) => {
			late = setTimeout(resolve, ms);
		}),
	]);
	clearTimeout(late);
}
