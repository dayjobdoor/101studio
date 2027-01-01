// Background jobs with ffmpeg and yt-dlp: exporting mixes and videos, converting audio browsers cannot open, and fetching
// songs. Jobs only add files, and only to `Music/101 Studio`.
import { createHash } from "node:crypto";
import { constants, rmSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, open, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { shiftMp3GlobalGain } from "./lossless-gain.ts";
import { musicHome } from "./music-home.ts";
import { installKokoro } from "./natural-voices.ts";
import { locate, plainText, type Run, run } from "./programs.ts";

export const HOME_NAME = "101 Studio";
const MINUTE = 60_000;
const UPLOAD_MAX = 4 * 1024 * 1024 * 1024;

const missing = (name: string) => new Error(`${name} is not installed`);
const SCRATCH = Symbol.for("hotmilk.dj.scratch");
const kept = globalThis as { [SCRATCH]?: string };
let scratch: Promise<string> | undefined;
/** This process's temporary folder. It goes when the process exits normally, and when newer code makes its own. */
const scratchFolder = () => {
	scratch ??= (async () => {
		const before = kept[SCRATCH];
		if (before !== undefined) await rm(before, { recursive: true, force: true });
		else process.once("exit", () => rmSync(kept[SCRATCH] ?? "", { recursive: true, force: true }));
		kept[SCRATCH] = await mkdtemp(join(tmpdir(), "101studio-"));
		return kept[SCRATCH];
	})();
	return scratch;
};

/** Turns `name` into a safe file name: no path separators, no leading dot, nothing macOS or Windows rejects. */
export function fileName(name: string): string {
	const text = plainText(name)
		.replace(/[/\\:*?"<>|]/g, "-")
		.replace(/^[.\s]+|[.\s]+$/g, "")
		.slice(0, 100)
		.trim();
	return text === "" ? "101 Studio" : text;
}

/** Copies `from` into `folder` as `name.ext`, or `name 2.ext`, …; never overwrites a file. */
async function saveAsNewFile(from: string, folder: string, name: string, ext: string): Promise<string> {
	await mkdir(folder, { recursive: true });
	for (let n = 1; ; n++) {
		const to = join(folder, `${name}${n === 1 ? "" : ` ${n}`}${ext}`);
		try {
			await copyFile(from, to, constants.COPYFILE_EXCL);
			return to;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST" || n > 999) throw error;
		}
	}
}

/* ---- sounds from the page: brought in pieces, then played or written ---- */
const partOf = async (id: string) =>
	join(await scratchFolder(), `${createHash("sha256").update(id).digest("hex")}.part`);
const PART_KEPT = 24 * 60 * MINUTE;
/** Songs brought over for the player beside the decks stay while its queue may still play them, a day at most. */
async function clearOldParts(): Promise<void> {
	const folder = await scratchFolder();
	for (const name of (await readdir(folder)).filter((one) => one.endsWith(".part"))) {
		const at = (await stat(join(folder, name)).catch(() => undefined))?.mtimeMs ?? Date.now();
		if (Date.now() - at > PART_KEPT) await rm(join(folder, name), { force: true });
	}
}
/** Writes one piece of upload `id`; the piece at 0 starts it anew. Answers the length so far. */
export async function saveUploadPiece(id: string, at: number, base64: string): Promise<number> {
	if (at === 0) await clearOldParts();
	const path = await partOf(id);
	const bytes = Buffer.from(base64, "base64");
	const size = at === 0 ? 0 : ((await stat(path).catch(() => undefined))?.size ?? -1);
	if (size !== at || at + bytes.length > UPLOAD_MAX) throw new Error("the pieces do not follow each other");
	const file = await open(path, at === 0 ? "w" : "a");
	try {
		await file.write(bytes);
	} finally {
		await file.close();
	}
	return at + bytes.length;
}
export async function uploadedPath(id: string): Promise<string> {
	const path = await partOf(id);
	if ((await stat(path).catch(() => undefined)) === undefined) throw new Error("the sound did not arrive");
	return path;
}

/* ---- one job at a time ---- */
export type JobStatus = {
	readonly id: number;
	readonly kind: "export" | "fetch";
	readonly status: "running" | "done" | "failed";
	readonly share: number;
	readonly file: string;
	readonly words: string;
	readonly lufs: number;
	readonly peak: number;
};
let job: JobStatus | undefined;
let running: Run | undefined;
/** Jobs are numbered from the time of the start: a number from before a restart never names a file of another job. */
let ids = Date.now();
/** The files the last jobs wrote, by the job's number. */
const written = new Map<number, string>();
const WRITTEN_KEPT = 100;
export const currentJob = (): JobStatus | undefined => job;
/** Set by a stop, for the job that runs then: it may be between two programs, with none to end. */
let isStopped = false;
export function stopJob(): void {
	isStopped = true;
	running?.stop();
}
/**
 * Starts `work` as the one job. `brought`: the sounds brought over for it, which go when it has ended, however it ended, and
 * when it is refused: the page brings them again for another try.
 */
function begin(
	kind: JobStatus["kind"],
	brought: readonly string[],
	work: (tell: (now: Partial<JobStatus>) => void) => Promise<Partial<JobStatus> & { readonly path?: string }>,
): number {
	if (job?.status === "running") {
		for (const file of brought) rmSync(file, { force: true });
		throw new Error("busy");
	}
	const id = ++ids;
	isStopped = false;
	job = { id, kind, status: "running", share: 0, file: "", words: "", lufs: 0, peak: 0 };
	const tell = (now: Partial<JobStatus>) => {
		if (job?.id === id) job = { ...job, ...now };
	};
	const worked = work(tell).finally(() => Promise.all(brought.map((file) => rm(file, { force: true }))));
	worked.then(
		({ path, ...end }) => {
			if (path !== undefined) {
				written.set(id, path);
				for (const old of [...written.keys()].slice(0, -WRITTEN_KEPT)) written.delete(old);
			}
			tell({ ...end, ...(path === undefined ? {} : { file: basename(path) }), status: "done", share: 1 });
		},
		(error: unknown) =>
			tell({ status: "failed", words: plainText(error instanceof Error ? error.message : "failed").slice(0, 400) }),
	);
	return id;
}
/**
 * Shows in Finder the file that job `id` wrote. Only what this server wrote itself can be shown: the page names a job, never
 * a path. `open` is the Mac's own program; a test puts its own in its place.
 */
export async function showWrittenFile(id: number, open = "/usr/bin/open"): Promise<void> {
	const path = written.get(id);
	if (path === undefined) throw new Error("the file of that job is not known");
	if ((await stat(path).catch(() => undefined)) === undefined) throw new Error("the file is no longer there");
	await run(open, ["-R", path], { timeoutMs: 10_000 }).done;
}
async function step(file: string, args: readonly string[], timeoutMs: number, line?: (text: string) => void) {
	if (isStopped) throw new Error("stopped");
	running = run(file, args, { timeoutMs, ...(line === undefined ? {} : { line }) });
	return running.done;
}

/* ---- ffmpeg ---- */
const FORMATS = {
	mp3: { ext: ".mp3", args: ["-c:a", "libmp3lame", "-b:a", "320k", "-id3v2_version", "3"], art: true },
	m4a: { ext: ".m4a", args: ["-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart"], art: true },
	flac: { ext: ".flac", args: ["-c:a", "flac", "-compression_level", "8"], art: true },
	alac: { ext: ".m4a", args: ["-c:a", "alac", "-movflags", "+faststart"], art: true },
	aiff: { ext: ".aiff", args: ["-c:a", "pcm_s16be", "-write_id3v2", "1", "-id3v2_version", "3"], art: true },
	flac24: {
		ext: ".flac",
		args: ["-c:a", "flac", "-compression_level", "8", "-sample_fmt", "s32", "-bits_per_raw_sample", "24"],
		art: true,
	},
	wav24: { ext: ".wav", args: ["-c:a", "pcm_s24le"], art: false },
	aiff24: { ext: ".aiff", args: ["-c:a", "pcm_s24be", "-write_id3v2", "1", "-id3v2_version", "3"], art: true },
	opus: { ext: ".opus", args: ["-c:a", "libopus", "-b:a", "160k", "-ar", "48000"], art: false },
	wav: { ext: ".wav", args: ["-c:a", "pcm_s16le"], art: false },
} as const;
export type Format = keyof typeof FORMATS;
export type LosslessFormat = "flac" | "alac" | "aiff" | "wav" | "flac24" | "wav24" | "aiff24";
export type Tags = { readonly title: string; readonly artist: string; readonly album: string };
const QUIET = ["-hide_banner", "-nostdin", "-y"];

/** Measures a finished file: integrated loudness (LUFS) and true peak (dBTP). */
async function measureLoudness(ffmpeg: string, file: string): Promise<{ lufs: number; peak: number }> {
	const { stderr } = await step(
		ffmpeg,
		[...QUIET, "-i", file, "-map", "0:a:0", "-af", "ebur128=peak=true:framelog=quiet", "-f", "null", "-"],
		10 * MINUTE,
	);
	const end = stderr.slice(stderr.lastIndexOf("Summary:"));
	const read = (at: RegExp) => Number(at.exec(end)?.[1] ?? Number.NaN);
	const [lufs, peak] = [read(/I:\s+(-?[\d.]+) LUFS/), read(/Peak:\s+(-?[\d.]+) dBFS/)];
	return { lufs: Number.isFinite(lufs) ? lufs : -99, peak: Number.isFinite(peak) ? peak : -99 };
}

/** Starts writing upload `from` into Music as `name` in `format`. */
export function startExport(from: string, name: string, format: Format, tags: Tags, music = musicHome()): number {
	return begin("export", [from], async (tell) => {
		const ffmpeg = await locate("ffmpeg");
		if (ffmpeg === undefined) throw missing("ffmpeg");
		const { ext, args } = FORMATS[format];
		const made = join(await scratchFolder(), `export${ext}`);
		const words = (Object.entries(tags) as [string, string][]).flatMap(([key, value]) =>
			plainText(value) === "" ? [] : ["-metadata", `${key}=${plainText(value).slice(0, 300)}`],
		);
		try {
			await step(
				ffmpeg,
				[...QUIET, "-f", "wav", "-i", from, "-map", "0:a:0", "-map_metadata", "-1", ...words, ...args, made],
				15 * MINUTE,
			);
			tell({ share: 0.6 });
			const loud = await measureLoudness(ffmpeg, made);
			return { ...loud, path: await saveAsNewFile(made, join(music, HOME_NAME), fileName(name), ext) };
		} finally {
			await rm(made, { force: true });
		}
	});
}

/**
 * Losslessly converts an existing audio file (or uploaded mix) into FLAC, ALAC, AIFF, WAV, or 24-bit lossless,
 * keeping its original sample rate, metadata tags, and embedded cover artwork without re-sampling.
 */
export function startLosslessConvert(
	from: string,
	name: string,
	format: LosslessFormat,
	tags: Partial<Tags> = {},
	removeAfter = false,
	music = musicHome(),
): number {
	return begin("export", removeAfter ? [from] : [], async (tell) => {
		const ffmpeg = await locate("ffmpeg");
		if (ffmpeg === undefined) throw missing("ffmpeg");
		const { ext, args, art } = FORMATS[format];
		const made = join(await scratchFolder(), `convert${ext}`);
		const words = (Object.entries(tags) as [string, string | undefined][]).flatMap(([key, value]) =>
			value && plainText(value) !== "" ? ["-metadata", `${key}=${plainText(value).slice(0, 300)}`] : [],
		);
		// `V` is a moving picture, which none of these files can hold; a cover is `v` alone.
		const artArgs = art
			? ["-map", "0:v?", "-map", "-0:V?", "-c:v", "copy", "-disposition:v", "attached_pic"]
			: ["-vn"];
		try {
			await step(
				ffmpeg,
				[...QUIET, "-i", from, "-map", "0:a:0", ...artArgs, "-map_metadata", "0", ...words, ...args, made],
				15 * MINUTE,
			);
			tell({ share: 0.65 });
			const loud = await measureLoudness(ffmpeg, made);
			return { ...loud, path: await saveAsNewFile(made, join(music, HOME_NAME), fileName(name), ext) };
		} finally {
			await rm(made, { force: true });
		}
	});
}

/**
 * Saves a true lossless MP3 copy adjusted by integer `steps` (each 1.505 dB) via MPEG-1 Layer III `global_gain`,
 * with zero decoding/re-encoding. Leaves the original file untouched.
 */
export async function applyMp3LosslessGainFile(
	from: string,
	name: string,
	steps: number,
	removeAfter = false,
	music = musicHome(),
): Promise<{
	readonly file: string;
	readonly steps: number;
	readonly appliedDb: number;
	readonly frames: number;
	readonly lufs: number;
	readonly peak: number;
}> {
	try {
		const bytes = new Uint8Array(await readFile(from));
		const shifted = shiftMp3GlobalGain(bytes, steps);
		const temp = join(await scratchFolder(), `gain-${Date.now()}.mp3`);
		try {
			await writeFile(temp, shifted.data);
			const saved = await saveAsNewFile(temp, join(music, HOME_NAME), fileName(name), ".mp3");
			let loud = { lufs: -99, peak: -99 };
			const ffmpeg = await locate("ffmpeg");
			if (ffmpeg !== undefined) {
				try {
					const { stderr } = await run(
						ffmpeg,
						[
							...QUIET,
							"-i",
							saved,
							"-map",
							"0:a:0",
							"-af",
							"ebur128=peak=true:framelog=quiet",
							"-f",
							"null",
							"-",
						],
						{ timeoutMs: 3 * MINUTE },
					).done;
					const end = stderr.slice(stderr.lastIndexOf("Summary:"));
					const read = (at: RegExp) => Number(at.exec(end)?.[1] ?? Number.NaN);
					const [lufs, peak] = [read(/I:\s+(-?[\d.]+) LUFS/), read(/Peak:\s+(-?[\d.]+) dBFS/)];
					loud = { lufs: Number.isFinite(lufs) ? lufs : -99, peak: Number.isFinite(peak) ? peak : -99 };
				} catch {}
			}
			return {
				file: basename(saved),
				steps: shifted.steps,
				appliedDb: shifted.appliedDb,
				frames: shifted.frames,
				...loud,
			};
		} finally {
			await rm(temp, { force: true });
		}
	} finally {
		if (removeAfter) await rm(from, { force: true });
	}
}

/** File types browsers may not open. ffmpeg converts them losslessly to FLAC (in 24 bits only what has more than 16). */
export const CONVERTED_EXTENSIONS = new Set(
	".aif .aiff .aifc .caf .ogg .oga .opus .wma .ape .wv .mka .webm .mkv .mp4 .mov .mp2 .ac3 .dsf .tta .au".split(" "),
);
const turning = new Map<string, Promise<string>>();
const turned: string[] = [];
/** `file` as FLAC, made once for each state of the file; the last twelve are kept. */
export async function convertToFlac(file: string): Promise<string> {
	const ffmpeg = await locate("ffmpeg");
	if (ffmpeg === undefined) throw missing("ffmpeg");
	const { size, mtimeMs } = await stat(file);
	const key = createHash("sha256").update(`${file}\0${size}\0${mtimeMs}`).digest("hex");
	const had = turning.get(key);
	if (had !== undefined) return had;
	const made = (async () => {
		const to = join(await scratchFolder(), `${key}.flac`);
		const look = ["-i", file, "-map", "0:a:0", "-t", "0", "-f", "null", "-"];
		const { stderr } = await run(ffmpeg, [...QUIET, ...look], { timeoutMs: MINUTE }).done;
		// Opus and AAC come out of ffmpeg as floats: kept in 24 bits, two hours of them grow beyond what a page may open.
		const depth = /Audio: (?:pcm_[sf](?:24|32|64)|dsd_|[^\n]*\bs32p?\b)/.test(stderr) ? [] : ["-sample_fmt", "s16"];
		const args = ["-i", file, "-map", "0:a:0", "-vn", "-t", "7200", "-ac", "2", "-c:a", "flac", ...depth];
		await run(ffmpeg, [...QUIET, ...args, `${to}.half.flac`], { timeoutMs: 5 * MINUTE }).done;
		await rename(`${to}.half.flac`, to);
		turned.push(key);
		if (turned.length > 12) {
			const old = turned.shift() ?? "";
			turning.delete(old);
			await rm(join(await scratchFolder(), `${old}.flac`), { force: true });
		}
		return to;
	})();
	turning.set(key, made);
	made.catch(() => turning.delete(key));
	return made;
}

/* ---- yt-dlp ---- */
export const fetchArgs = (address: string, folder: string, temp: string, node: string): string[] => [
	"--no-playlist",
	"--no-overwrites",
	"--newline",
	"--progress",
	"--js-runtimes",
	`node:${node}`,
	"--match-filters",
	"!is_live & duration <? 7200",
	"--max-filesize",
	"400M",
	"-f",
	"bestaudio[ext=m4a]/bestaudio/best",
	"-x",
	"--audio-format",
	"m4a",
	"--embed-metadata",
	"--paths",
	`home:${folder}`,
	"--paths",
	`temp:${temp}`,
	"-o",
	"%(title).100B.%(ext)s",
	"--print",
	"after_move:101FILE %(filepath)s",
	"--",
	address,
];
/** Starts fetching the sound at `address` (an http or https address) into Music. */
export function startFetch(address: string, music = musicHome()): number {
	if (!/^https?:\/\//i.test(address)) throw new Error("not an address");
	const url = new URL(address).href;
	return begin("fetch", [], async (tell) => {
		const ytdl = await locate("yt-dlp");
		if (ytdl === undefined) throw missing("yt-dlp");
		const folder = join(music, HOME_NAME);
		await mkdir(folder, { recursive: true });
		let file = "";
		await step(ytdl, fetchArgs(url, folder, await scratchFolder(), process.execPath), 30 * MINUTE, (line) => {
			const share = /^\[download\]\s+([\d.]+)%/.exec(line)?.[1];
			if (share !== undefined) tell({ share: Number(share) / 110 });
			if (line.startsWith("101FILE ")) file = basename(line.slice(8).trim());
		});
		if (file === "") throw new Error("nothing was fetched: live, longer than two hours, or there already");
		return { file };
	});
}

/** Starts setting film `video` (raw H.264, `fps` frames a second) to sound `audio` (WAV) as an MP4 in Music. */
export function startFilm(
	{ video, audio, name, fps, tags }: { video: string; audio: string; name: string; fps: number; tags: Tags },
	music = musicHome(),
): number {
	return begin("export", [video, audio], async (tell) => {
		const ffmpeg = await locate("ffmpeg");
		if (ffmpeg === undefined) throw missing("ffmpeg");
		const made = join(await scratchFolder(), "film.mp4");
		const words = (Object.entries(tags) as [string, string][]).flatMap(([key, value]) =>
			plainText(value) === "" ? [] : ["-metadata", `${key}=${plainText(value).slice(0, 300)}`],
		);
		try {
			await step(
				ffmpeg,
				[
					...QUIET,
					...["-r", String(fps), "-f", "h264", "-i", video, "-f", "wav", "-i", audio],
					...["-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac", "-b:a", "256k"],
					...["-map_metadata", "-1", ...words, "-movflags", "+faststart", made],
				],
				20 * MINUTE,
			);
			tell({ share: 0.7 });
			const loud = await measureLoudness(ffmpeg, made);
			return { ...loud, path: await saveAsNewFile(made, join(music, HOME_NAME), fileName(name), ".mp4") };
		} finally {
			await rm(made, { force: true });
		}
	});
}

/** The `file` of a finished job that installed the natural voices; the page checks for this value. */
export const VOICES_JOB = "自然な声";
export function startVoices(): number {
	return begin("fetch", [], async (tell) => {
		await installKokoro(
			(share) => tell({ share }),
			(going) => {
				running = going;
			},
		);
		return { file: VOICES_JOB };
	});
}

const stamp = (seconds: number, frames = false) => {
	const at = Math.max(0, seconds);
	const [m, s] = [Math.floor(at / 60), Math.floor(at % 60)];
	const two = (n: number) => String(n).padStart(2, "0");
	return frames
		? `${two(m)}:${two(s)}:${two(Math.floor((at % 1) * 75))}`
		: `${Math.floor(m / 60) ? `${Math.floor(m / 60)}:${two(m % 60)}` : m}:${two(s)}`;
};
export type Chapter = { readonly at: number; readonly title: string; readonly artist: string };
/** Starts writing a long mix `from` (raw 16-bit stereo) with its songs as chapters, one limiter through the whole, and
 * its track list beside it: as text, and as a CUE sheet. */
export function startMix(
	from: string,
	{
		name,
		format,
		rate,
		chapters,
		artist,
	}: { name: string; format: Format; rate: number; chapters: readonly Chapter[]; artist: string },
	music = musicHome(),
): number {
	return begin("export", [from], async (tell) => {
		const ffmpeg = await locate("ffmpeg");
		if (ffmpeg === undefined) throw missing("ffmpeg");
		const { ext, args } = FORMATS[format];
		const folder = await scratchFolder();
		const [made, meta] = [join(folder, `mix${ext}`), join(folder, "mix.txt")];
		const length = ((await stat(from)).size / 4 / rate) * 1000;
		const safe = (text: string) =>
			plainText(text)
				.replace(/([=;#\\])/g, "\\$1")
				.slice(0, 300);
		const marks = chapters.map(({ at, title }, i) =>
			[
				"[CHAPTER]",
				"TIMEBASE=1/1000",
				`START=${Math.round(at * 1000)}`,
				`END=${Math.round(chapters[i + 1] === undefined ? length : (chapters[i + 1] as Chapter).at * 1000)}`,
				`title=${safe(title)}`,
			].join("\n"),
		);
		await writeFile(meta, `;FFMETADATA1\ntitle=${safe(name)}\nartist=${safe(artist)}\n${marks.join("\n")}\n`);
		try {
			// First pass measures the loudness, second pass applies the gain, so the limiter only catches peaks.
			const raw = ["-f", "s16le", "-ar", String(rate), "-ac", "2", "-i", from];
			const { stderr } = await step(
				ffmpeg,
				[...QUIET, ...raw, "-af", "ebur128=framelog=quiet", "-f", "null", "-"],
				20 * MINUTE,
			);
			const heard = Number(
				/I:\s+(-?[\d.]+) LUFS/.exec(stderr.slice(stderr.lastIndexOf("Summary:")))?.[1] ?? Number.NaN,
			);
			const lift = Number.isFinite(heard) ? Math.min(14, Math.max(-6, -11.5 - heard)) : 0;
			tell({ share: 0.3 });
			await step(
				ffmpeg,
				[
					...QUIET,
					...["-f", "s16le", "-ar", String(rate), "-ac", "2", "-i", from, "-i", meta],
					...["-map", "0:a:0", "-map_metadata", "1", "-map_chapters", "1"],
					...["-af", `volume=${lift.toFixed(2)}dB,alimiter=limit=0.785:attack=4:release=80:level=disabled`],
					...[...args, made],
				],
				60 * MINUTE,
			);
			tell({ share: 0.75 });
			const loud = await measureLoudness(ffmpeg, made);
			const home = join(music, HOME_NAME);
			const file = await saveAsNewFile(made, home, fileName(name), ext);
			const line = ({ title, artist: by }: Chapter) => plainText(by === "" ? title : `${by} - ${title}`);
			const list = join(folder, "list");
			await writeFile(
				list,
				`${name}\n\n${chapters.map((one, i) => `${i + 1}. ${stamp(one.at)}  ${line(one)}`).join("\n")}\n`,
			);
			await saveAsNewFile(list, home, basename(file, ext), ".txt");
			const quote = (text: string) => `"${plainText(text).replaceAll('"', "'")}"`;
			const cue = chapters.flatMap(({ at, title, artist: by }, i) => [
				`  TRACK ${String(i + 1).padStart(2, "0")} AUDIO`,
				`    TITLE ${quote(title)}`,
				...(by === "" ? [] : [`    PERFORMER ${quote(by)}`]),
				`    INDEX 01 ${stamp(at, true)}`,
			]);
			await writeFile(
				list,
				[
					`TITLE ${quote(name)}`,
					// A CUE sheet knows few kinds of file: programs that read it take WAVE for all that is not MP3.
					`FILE ${quote(basename(file))} ${ext === ".mp3" ? "MP3" : "WAVE"}`,
					...cue,
					"",
				].join("\n"),
			);
			await saveAsNewFile(list, home, basename(file, ext), ".cue");
			return { ...loud, path: file };
		} finally {
			for (const file of [made, meta]) await rm(file, { force: true });
		}
	});
}
