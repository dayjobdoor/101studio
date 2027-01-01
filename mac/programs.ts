// Finds and runs the Mac's optional programs (mpv, ffmpeg, yt-dlp, uv, pi). The Pi server may run without the shell's PATH, so
// common install folders are searched too.
import { type ChildProcess, spawn } from "node:child_process";
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

export type Program = "mpv" | "ffmpeg" | "yt-dlp" | "uv" | "pi";

const FOLDERS = [
	...(process.env.PATH ?? "").split(delimiter),
	join(homedir(), ".local/share/mise/shims"),
	join(homedir(), ".local/bin"),
	"/opt/homebrew/bin",
	"/usr/local/bin",
	"/usr/bin",
	"/bin",
].filter((folder) => folder !== "");

/** The environment programs run in: with the folders above on PATH, so that yt-dlp and mpv find each other and ffmpeg. */
export const programEnv = (): NodeJS.ProcessEnv => ({
	...process.env,
	PATH: [...new Set(FOLDERS)].join(delimiter),
});

const found = new Map<Program, string>();
/** Where `name` is; `undefined` when this Mac lacks it. A program found stays found; a missing one is looked for again. */
export async function locate(name: Program): Promise<string | undefined> {
	const known = found.get(name);
	if (known !== undefined) return known;
	for (const folder of FOLDERS) {
		const path = join(folder, name);
		if (
			await access(path, constants.X_OK).then(
				() => true,
				() => false,
			)
		) {
			found.set(name, path);
			return path;
		}
	}
	return undefined;
}

/** Removes control, bidirectional and zero-width characters from text of streams, tags and programs. */
export const plainText = (text: string): string =>
	text
		.replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ")
		.replace(/\p{Cf}/gu, "")
		.trim();

/** How many characters of a program's output are kept: its last ones. */
const TAIL = 200_000;

export type Run = { readonly done: Promise<{ stdout: string; stderr: string }>; readonly stop: () => void };

/** Runs `file` with `args` (never through a shell), its input closed. `done` rejects when it fails, runs past
 * `timeoutMs`, or is stopped. `line` is told each line it prints. */
export function run(
	file: string,
	args: readonly string[],
	{ timeoutMs, line }: { timeoutMs: number; line?: (text: string) => void },
): Run {
	let child: ChildProcess | undefined;
	let why: string | undefined;
	const stop = (reason = "stopped") => {
		why ??= reason;
		if (child?.pid !== undefined && child.exitCode === null && child.signalCode === null) {
			// Runs in its own process group, so that yt-dlp's ffmpeg is stopped with it.
			try {
				process.kill(-child.pid, "SIGKILL");
			} catch {
				child.kill("SIGKILL");
			}
		}
	};
	const done = new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
		const out = { stdout: "", stderr: "" };
		const made = spawn(file, args, {
			env: programEnv(),
			cwd: homedir(),
			detached: true,
			stdio: ["ignore", "pipe", "pipe"],
		});
		child = made;
		const quit = () => stop();
		process.once("exit", quit);
		const timer = setTimeout(() => stop("took too long"), timeoutMs);
		const settle = () => {
			clearTimeout(timer);
			process.off("exit", quit);
		};
		for (const which of ["stdout", "stderr"] as const) {
			let rest = "";
			made[which].setEncoding("utf8");
			made[which].on("data", (chunk: string) => {
				out[which] = (out[which] + chunk).slice(-TAIL);
				if (line === undefined) return;
				const lines = (rest + chunk).split(/[\r\n]+/);
				rest = (lines.pop() ?? "").slice(-10_000);
				for (const text of lines) line(text);
			});
			made[which].on("end", () => rest !== "" && line?.(rest));
		}
		made.once("error", (error) => {
			settle();
			reject(error);
		});
		made.once("close", (code) => {
			settle();
			if (why !== undefined) reject(new Error(why));
			else if (code === 0) resolve(out);
			else {
				const said = out.stderr
					.split("\n")
					.map((text) => plainText(text))
					.filter((text) => text !== "");
				reject(
					new Error((said.findLast((text) => /error/i.test(text)) ?? said.at(-1) ?? `exit ${code}`).slice(0, 400)),
				);
			}
		});
	});
	return { done, stop: () => stop() };
}
