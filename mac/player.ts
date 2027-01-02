// The Mac's player: one mpv process controlled over its JSON IPC socket. It plays on its own output, so the next song can be
// previewed while the decks play, and it goes on when the studio's page is closed.
import { type ChildProcess, spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { VOLUME_MAX } from "../contract.ts";
import { locate, plainText, programEnv, run } from "./programs.ts";

/** What mpv opens: a file placed by the server, or a target `webPlayable` made. */
export type Target = { readonly at: string; readonly name: string };

export type PlayerNow = {
	readonly status: "idle" | "loading" | "playing" | "paused";
	readonly title: string;
	readonly artist: string;
	readonly station: string;
	readonly live: boolean;
	readonly queue: readonly { readonly name: string; readonly current: boolean }[];
	readonly position: number;
	readonly duration: number;
	readonly volume: number;
	readonly output: string;
	readonly place: number;
	readonly count: number;
	readonly problem: string;
};

const SEARCH = "ytdl://ytsearch1:";
/** http(s) addresses as they are, other words as a YouTube search. Rejects mpv's other schemes and local paths. */
export function webPlayable(words: string): Target {
	const text = plainText(words);
	if (/^https?:\/\//i.test(text)) return { at: new URL(text).href, name: text };
	if (text === "" || /^[a-z][a-z0-9+.-]*:\/\//i.test(text)) throw new Error("not an address or a search");
	return { at: SEARCH + text, name: text };
}

// ytdl_hook leaves the result of each yt-dlp run here and takes it away again: it can only be watched, not read.
const YTDL = "user-data/mpv/ytdl/json-subprocess-result";
const OBSERVED = [
	"media-title",
	"pause",
	"volume",
	"time-pos",
	"duration",
	"playlist-pos",
	"playlist",
	"metadata",
	YTDL,
] as const;

/** A file's name without its extension. */
const bare = (name: string) =>
	name.replace(/(?<=.)\.(?:aac|aiff?|flac|m4a|mka|mkv|mp3|mp4|oga|ogg|opus|wav|webm|wma|part)$/i, "");
/** A queue entry in words: a search's words, a file's name, else the address. */
const entryName = (at: string) =>
	plainText(at.startsWith(SEARCH) ? at.slice(SEARCH.length) : /^[a-z]+:\/\//i.test(at) ? at : bare(basename(at)));
type Waiting = { resolve: (value: unknown) => void; reject: (error: Error) => void };
/** The number mpv gives a queue entry, in its answer to `loadfile` and in what it tells of a file; none before mpv 0.33. */
const entryOf = (said: unknown): number | undefined => {
	const entry = (said as { playlist_entry_id?: unknown } | null)?.playlist_entry_id;
	return typeof entry === "number" ? entry : undefined;
};

export class Player {
	#child: ChildProcess | undefined;
	#socket: Socket | undefined;
	#starting: Promise<Socket> | undefined;
	#release: (() => void) | undefined;
	#waiting = new Map<number, Waiting>();
	#ids = 0;
	#rest = "";
	#state: "idle" | "loading" | "loaded" = "idle";
	#seen: Partial<Record<(typeof OBSERVED)[number], unknown>> = {};
	#sounding = false;
	/** How many songs mpv has begun to open. */
	#begun = 0;
	#names = new Map<string, string>();
	#output = "auto";
	#volume = 80;
	#problem = "";
	#reason = "";
	// mpv keeps `start` for every song that follows. The entry it was set for, until that one sounds or ends.
	#late: number | undefined;
	#entry: number | undefined;
	readonly #extra: readonly string[];

	constructor(extra: readonly string[] = []) {
		this.#extra = extra;
	}

	get now(): PlayerNow {
		const numberOf = (key: (typeof OBSERVED)[number]) => {
			const value = this.#seen[key];
			return typeof value === "number" && Number.isFinite(value) ? value : 0;
		};
		const title = this.#seen["media-title"];
		const shown = typeof title === "string" ? plainText(title) : "";
		const tags = Object.entries((this.#seen.metadata ?? {}) as Record<string, unknown>).map(
			([key, value]) =>
				[key.toLowerCase(), typeof value === "string" ? plainText(value).slice(0, 300) : ""] as const,
		);
		const tag = (...names: string[]) => tags.find(([key, value]) => names.includes(key) && value !== "")?.[1] ?? "";
		const station = this.#state === "loaded" ? tag("icy-name") : "";
		const list = Array.isArray(this.#seen.playlist) ? (this.#seen.playlist as Record<string, unknown>[]) : [];
		const queue = list.slice(0, 500).map((entry) => {
			const at = String(entry.filename ?? "");
			return {
				name: (
					this.#names.get(at) ?? (typeof entry.title === "string" ? plainText(entry.title) : entryName(at))
				).slice(0, 300),
				current: entry.current === true && this.#state !== "idle",
			};
		});
		const current = queue.find((entry) => entry.current)?.name;
		return {
			status:
				this.#state === "loaded"
					? this.#seen.pause === true
						? "paused"
						: "playing"
					: (this.#state as "idle" | "loading"),
			// While opening, mpv still reports the previous song: show the one being opened.
			title:
				this.#state === "idle"
					? ""
					: this.#state === "loading"
						? (current ?? "")
						: station !== "" ||
								!list.some((entry) => entry.current === true && this.#names.has(String(entry.filename)))
							? bare(shown).slice(0, 300)
							: (current ?? bare(shown).slice(0, 300)),
			artist: this.#state === "loaded" ? tag("artist", "album_artist", "uploader", "channel") : "",
			station,
			live: this.#state === "loaded" && (station !== "" || numberOf("duration") <= 0),
			queue,
			position: this.#state === "loaded" && this.#sounding ? Math.max(0, numberOf("time-pos")) : 0,
			// A stream reports how much it has buffered as its length.
			duration: this.#state === "loaded" && station === "" ? Math.max(0, numberOf("duration")) : 0,
			volume: this.#volume,
			output: this.#output,
			place: this.#state === "idle" ? 0 : Math.max(0, numberOf("playlist-pos")) + 1,
			count: queue.length,
			problem: this.#problem,
		};
	}

	/** Plays `targets` in order, the first from `at` seconds; `add` puts them at the end of the queue instead. */
	async play(targets: readonly Target[], { at = 0, add = false }: { at?: number; add?: boolean } = {}): Promise<void> {
		const [first, ...rest] = targets;
		if (first === undefined) return;
		this.#problem = "";
		const idle = this.#state === "idle";
		// The songs of a queue that has ended are still listed before the one that is added.
		if (!add) this.#names.clear();
		for (const target of targets) this.#names.set(target.at, target.name);
		// mpv keeps the pause state across songs: a new request should always sound.
		if (!add || idle) await this.command("set_property", "pause", false);
		if (!add) await this.command("set_property", "start", at > 0 ? String(at) : "none");
		if (add) await this.command("loadfile", first.at, "append-play");
		else {
			const loaded = await this.#opening("loadfile", first.at, "replace");
			this.#late = at > 0 ? entryOf(loaded) : undefined;
			// It may sound already: mpv tells so in the same breath as it answers.
			if (this.#sounding) this.#startedLate();
		}
		for (const target of rest) await this.command("loadfile", target.at, "append");
	}

	/**
	 * Sends a command that opens a song. Until mpv speaks of that song, the one before is no answer. When this process was
	 * busy, mpv may have told all of it by the time the answer is read here: then what it told stands.
	 */
	async #opening(...command: unknown[]): Promise<unknown> {
		const before = this.#begun;
		const answer = await this.command(...command);
		if (this.#begun === before) this.#state = "loading";
		return answer;
	}

	/** Returns whether there was anything to control. */
	async control(action: "pause" | "resume" | "toggle" | "stop" | "next" | "back"): Promise<boolean> {
		if (this.#socket === undefined || (this.#state === "idle" && action !== "stop")) return false;
		if (action === "stop") await this.command("stop");
		else if (action === "next" || action === "back") {
			await this.command("set_property", "start", "none");
			return this.#opening(action === "next" ? "playlist-next" : "playlist-prev").then(
				() => true,
				(error: unknown) => {
					if (this.#socket === undefined) throw error;
					return false; // the first or last song
				},
			);
		} else if (action === "toggle") await this.command("cycle", "pause");
		else await this.command("set_property", "pause", action === "pause");
		return true;
	}

	/** Goes to song `place` (from 0) of the queue, or takes it out. */
	async entry(place: number, action: "go" | "remove"): Promise<void> {
		if (place < 0 || place >= this.now.count) throw new Error("no such song in the queue");
		if (action === "go") {
			await this.command("set_property", "start", "none");
			await this.#opening("playlist-play-index", place);
		} else await this.command("playlist-remove", place);
	}

	/** Moves to `to` seconds, or by `to` when `by`; nothing on a live stream. */
	async seek(to: number, by = false): Promise<boolean> {
		if (this.#state !== "loaded" || this.now.live) return false;
		await this.command("seek", by ? to : Math.max(0, to), by ? "relative" : "absolute");
		return true;
	}

	/** From 0 to 130; 100 is the song as it is. */
	async volume(to: number): Promise<void> {
		this.#volume = Math.round(Math.min(VOLUME_MAX, Math.max(0, to)));
		if (this.#socket !== undefined) await this.command("set_property", "volume", this.#volume);
	}

	/** Selects the output device; `auto` follows the Mac's setting. */
	async output(id: string): Promise<void> {
		this.#output = id;
		if (this.#socket !== undefined) await this.command("set_property", "audio-device", id);
	}

	async command(...command: unknown[]): Promise<unknown> {
		if (this.#socket === undefined && this.#starting === undefined) {
			// Concurrent calls share one start.
			this.#starting = this.#start().finally(() => {
				this.#starting = undefined;
			});
		}
		const socket = this.#starting === undefined ? this.#socket : await this.#starting;
		if (socket === undefined) throw new Error("mpv is not running");
		return new Promise((resolve, reject) => {
			const id = ++this.#ids;
			const timer = setTimeout(() => {
				this.#waiting.delete(id);
				reject(new Error("mpv does not answer"));
			}, 8_000);
			this.#waiting.set(id, {
				resolve: (value) => {
					clearTimeout(timer);
					resolve(value);
				},
				reject: (error) => {
					clearTimeout(timer);
					reject(error);
				},
			});
			socket.write(`${JSON.stringify({ command, request_id: id })}\n`);
		});
	}

	quit(): void {
		this.#gone(new Error("mpv quit"));
	}

	async #start(): Promise<Socket> {
		const mpv = await locate("mpv");
		if (mpv === undefined) throw new Error("mpv is not installed");
		const ytdl = await locate("yt-dlp");
		const path = join(tmpdir(), `101studio-${crypto.randomUUID().slice(0, 8)}.sock`);
		const child = spawn(
			mpv,
			[
				"--no-config",
				"--idle=yes",
				"--no-video",
				"--no-terminal",
				"--gapless-audio=weak",
				`--volume-max=${VOLUME_MAX}`,
				"--ytdl-format=bestaudio/best",
				`--ytdl-raw-options-append=js-runtimes=node:${process.execPath}`,
				...(ytdl === undefined ? [] : [`--script-opts=ytdl_hook-ytdl_path=${ytdl}`]),
				`--audio-device=${this.#output}`,
				`--volume=${this.#volume}`,
				`--input-ipc-server=${path}`,
				...this.#extra,
			],
			{ env: programEnv(), cwd: homedir(), stdio: "ignore" },
		);
		let failed: Error | undefined;
		child.once("error", (error) => {
			failed = error;
		});
		this.#child = child;
		const release = () => {
			process.off("exit", release);
			if (child.exitCode === null) child.kill("SIGKILL");
			rmSync(path, { force: true });
		};
		this.#release = release;
		process.once("exit", release);
		child.once("exit", () => this.#child === child && this.#gone(new Error("mpv ended")));
		for (const end = Date.now() + 20_000; ; ) {
			const socket = await new Promise<Socket | undefined>((resolve) => {
				const tried = connect(path);
				tried.once("connect", () => resolve(tried));
				tried.once("error", () => resolve(undefined));
			});
			if (socket !== undefined) {
				socket.setEncoding("utf8");
				socket.on("data", (chunk) => this.#heard(String(chunk)));
				socket.on("error", () => {});
				socket.on("close", () => this.#socket === socket && this.#gone(new Error("mpv ended")));
				this.#socket = socket;
				for (const [i, name] of OBSERVED.entries()) {
					socket.write(`${JSON.stringify({ command: ["observe_property", i + 1, name] })}\n`);
				}
				// Ignore cover images in folders. Older versions of mpv lack this option, which is fine.
				socket.write(
					`${JSON.stringify({ command: ["set_property", "directory-filter-types", "video,audio,playlist"] })}\n`,
				);
				return socket;
			}
			if (failed !== undefined || this.#child !== child || Date.now() > end) {
				const error = failed ?? new Error("mpv did not start");
				this.#gone(error);
				throw error;
			}
			await new Promise((resolve) => setTimeout(resolve, 60));
		}
	}

	/** Takes `start` back once the entry it was set for has begun, so that the songs after it play from their beginning. */
	#startedLate(): void {
		if (this.#late === undefined || this.#late !== this.#entry) return;
		this.#late = undefined;
		this.#socket?.write(`${JSON.stringify({ command: ["set_property", "start", "none"] })}\n`);
	}

	#heard(chunk: string): void {
		const lines = (this.#rest + chunk).split("\n");
		this.#rest = lines.pop() ?? "";
		for (const line of lines) {
			let message: Record<string, unknown>;
			try {
				message = JSON.parse(line) as Record<string, unknown>;
			} catch {
				continue;
			}
			if (typeof message.request_id === "number" && message.event === undefined) {
				const waiting = this.#waiting.get(message.request_id);
				this.#waiting.delete(message.request_id);
				if (message.error === "success") waiting?.resolve(message.data);
				else waiting?.reject(new Error(`mpv: ${String(message.error)}`));
			} else if (message.event === "property-change") {
				const name = OBSERVED.find((key) => key === message.name);
				if (name === YTDL) {
					const said = (message.data as { status?: number; stderr?: string } | null) ?? {};
					const why = said.status ? said.stderr?.split("\n").find((text) => text.startsWith("ERROR:")) : undefined;
					if (why !== undefined) this.#reason = plainText(why.slice(6)).slice(0, 300);
				} else if (name !== undefined) this.#seen[name] = message.data;
			} else if (message.event === "start-file") {
				this.#state = "loading";
				this.#begun++;
				this.#sounding = false;
				this.#entry = entryOf(message);
			} else if (message.event === "playback-restart") {
				// Until here the place told is the previous song's.
				if (!this.#sounding) delete this.#seen["time-pos"];
				this.#sounding = true;
				this.#startedLate();
			} else if (message.event === "file-loaded") {
				this.#state = "loaded";
				this.#problem = "";
			} else if (message.event === "end-file") {
				this.#state = "idle";
				// It could not be opened, or was skipped before it sounded.
				if (entryOf(message) === this.#entry) this.#startedLate();
				if (message.reason === "error") {
					// mpv itself only says "unrecognized file format" when yt-dlp could not open it.
					this.#problem = this.#reason || plainText(String(message.file_error ?? "unknown")).slice(0, 200);
					this.#reason = "";
				}
			}
		}
	}

	#gone(error: Error): void {
		this.#socket?.destroy();
		this.#socket = undefined;
		this.#child = undefined;
		this.#release?.();
		this.#release = undefined;
		this.#state = "idle";
		this.#seen = {};
		this.#rest = "";
		this.#late = undefined;
		this.#entry = undefined;
		for (const waiting of this.#waiting.values()) waiting.reject(error);
		this.#waiting.clear();
	}
}

/** The Mac's sound outputs as mpv names them, the Mac's own choice first. */
export async function outputs(): Promise<{ id: string; name: string }[]> {
	const mpv = await locate("mpv");
	if (mpv === undefined) return [];
	const { stdout } = await run(mpv, ["--no-config", "--audio-device=help"], { timeoutMs: 15_000 }).done;
	return outputsIn(stdout);
}
export function outputsIn(text: string): { id: string; name: string }[] {
	return [...text.matchAll(/^\s*'([^']+)' \((.*)\)\s*$/gm)]
		.map((match) => ({ id: match[1] ?? "", name: plainText(match[2] ?? "") }))
		.filter(({ id }) => id === "auto" || !id.startsWith("avfoundation/"));
}

/** The one player of this process. A reloaded plugin replaces the previous instance. */
const KEY = Symbol.for("hotmilk.dj.player");
const kept = globalThis as unknown as Record<symbol, Player | undefined>;
kept[KEY]?.quit();
kept[KEY] = undefined;
export function player(): Player {
	kept[KEY] ??= new Player();
	return kept[KEY];
}
