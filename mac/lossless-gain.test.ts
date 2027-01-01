import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, it } from "node:test";
import { convertToFlac, currentJob, startLosslessConvert } from "./jobs.ts";
import { MP3_GAIN_STEP_DB, shiftMp3GlobalGain } from "./lossless-gain.ts";

const folder = mkdtempSync(join(tmpdir(), "101-lossless-gain-"));
after(() => rmSync(folder, { recursive: true, force: true }));

const hasFfmpeg = (() => {
	try {
		execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
		return true;
	} catch {
		return false;
	}
})();

const sha256 = (buf: Uint8Array) => createHash("sha256").update(buf).digest("hex");

function measureLufs(path: string): number {
	const out = execFileSync(
		"ffmpeg",
		["-hide_banner", "-i", path, "-af", "ebur128=framelog=quiet", "-f", "null", "-"],
		{ encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
	);
	void out;
	// ffmpeg writes ebur128 summary to stderr
	try {
		execFileSync("sh", [
			"-c",
			`ffmpeg -hide_banner -i "$1" -af ebur128=framelog=quiet -f null - 2>"$1.log"`,
			"_",
			path,
		]);
	} catch {}
	const log = readFileSync(`${path}.log`, "utf8");
	const summary = log.slice(log.lastIndexOf("Summary:"));
	return Number(/I:\s+(-?[\d.]+) LUFS/.exec(summary)?.[1] ?? Number.NaN);
}

it("shifts MP3 global_gain losslessly by exact 1.505 dB steps and reverses byte-for-byte", { skip: !hasFfmpeg }, () => {
	const origPath = join(folder, "tone.mp3");
	execFileSync("ffmpeg", [
		"-hide_banner",
		"-loglevel",
		"error",
		"-y",
		"-f",
		"lavfi",
		"-i",
		"sine=frequency=440:duration=2",
		"-af",
		"volume=-12dB",
		"-c:a",
		"libmp3lame",
		"-b:a",
		"192k",
		origPath,
	]);
	const orig = new Uint8Array(readFileSync(origPath));
	const origLufs = measureLufs(origPath);

	const up = shiftMp3GlobalGain(orig, 2);
	assert.equal(up.steps, 2);
	assert.ok(up.frames > 50);
	assert.equal(up.appliedDb, +(2 * MP3_GAIN_STEP_DB).toFixed(2));
	const upPath = join(folder, "up.mp3");
	writeFileSync(upPath, up.data);
	const upLufs = measureLufs(upPath);
	const diff = upLufs - origLufs;
	assert.ok(Math.abs(diff - 2 * MP3_GAIN_STEP_DB) < 0.15, `expected +3.01 dB, got ${diff.toFixed(2)} dB`);

	// Reverse by -2 steps: MUST be byte-for-byte identical to the original MP3!
	const back = shiftMp3GlobalGain(up.data, -2);
	assert.equal(sha256(back.data), sha256(orig));
});

it("refuses an MP3 of another kind instead of changing bytes that only look like a frame", { skip: !hasFfmpeg }, () => {
	const path = join(folder, "low.mp3");
	const source = ["-f", "lavfi", "-i", "sine=440:duration=3", "-ac", "2", "-ar", "22050", "-b:a", "64k"];
	execFileSync("ffmpeg", ["-v", "error", "-y", ...source, path]);
	assert.throws(() => shiftMp3GlobalGain(new Uint8Array(readFileSync(path)), 1), /no MPEG-1 Layer III frames/);
});
it("leaves what stands behind the sound as it is", { skip: !hasFfmpeg }, () => {
	const sound = new Uint8Array(readFileSync(join(folder, "tone.mp3")));
	const trailer = new Uint8Array(4000);
	trailer.set([0xff, 0xfb, 0x90, 0x64], 100);
	const changed = shiftMp3GlobalGain(Uint8Array.from([...sound, ...trailer]), 2);
	assert.deepEqual(changed.data.slice(sound.length), trailer);
	assert.equal(changed.frames, shiftMp3GlobalGain(sound, 2).frames);
});

it(
	"converts 24-bit audio losslessly to FLAC, ALAC, and AIFF preserving metadata and sample rate",
	{ skip: !hasFfmpeg },
	async () => {
		const src = join(folder, "hi24.wav");
		execFileSync("ffmpeg", [
			"-hide_banner",
			"-loglevel",
			"error",
			"-y",
			"-f",
			"lavfi",
			"-i",
			"sine=frequency=440:sample_rate=48000:duration=1",
			"-c:a",
			"pcm_s24le",
			src,
		]);
		const outMusic = join(folder, "music");
		for (const [format, expectedCodec] of [
			["flac24", "flac"],
			["alac", "alac"],
			["aiff24", "pcm_s24be"],
		] as const) {
			const id = startLosslessConvert(
				src,
				`test-${format}`,
				format,
				{ title: "HiRes", artist: "101" },
				false,
				outMusic,
			);
			while (currentJob()?.id === id && currentJob()?.status === "running") {
				await new Promise((r) => setTimeout(r, 30));
			}
			const done = currentJob();
			assert.equal(done?.status, "done", done?.words);
			const written = join(outMusic, "101 Studio", done?.file ?? "");
			const probe = JSON.parse(
				execFileSync("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", written], {
					encoding: "utf8",
				}),
			);
			assert.equal(probe.streams[0].codec_name, expectedCodec);
			assert.equal(probe.streams[0].sample_rate, "48000");
			const tags = Object.fromEntries(Object.entries(probe.format.tags ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
			assert.equal(tags.title, "HiRes");
		}
	},
);

it("takes the sound out of a film, and leaves its picture", { skip: !hasFfmpeg }, async () => {
	const film = join(folder, "film.mp4");
	const picture = ["-f", "lavfi", "-i", "color=c=red:s=64x64:d=1", "-f", "lavfi", "-i", "sine=440:duration=1"];
	execFileSync("ffmpeg", ["-v", "error", "-y", ...picture, "-c:v", "mpeg4", "-c:a", "aac", film]);
	for (const format of ["alac", "aiff", "flac"] as const) {
		const id = startLosslessConvert(film, `film-${format}`, format, {}, false, join(folder, "films"));
		while (currentJob()?.id === id && currentJob()?.status === "running") await new Promise((r) => setTimeout(r, 30));
		assert.equal(currentJob()?.status, "done", `${format}: ${currentJob()?.words}`);
	}
});
it("keeps the cover of a song it converts", { skip: !hasFfmpeg }, async () => {
	const song = join(folder, "covered.flac");
	const parts = ["-f", "lavfi", "-i", "sine=440:duration=1", "-f", "lavfi", "-i", "color=c=red:s=64x64:d=0.04"];
	const cover = ["-map", "0:a", "-map", "1:v", "-c:v", "mjpeg", "-frames:v", "1", "-disposition:v", "attached_pic"];
	execFileSync("ffmpeg", ["-v", "error", "-y", ...parts, ...cover, song]);
	const id = startLosslessConvert(song, "covered", "alac", {}, false, join(folder, "covers"));
	while (currentJob()?.id === id && currentJob()?.status === "running") await new Promise((r) => setTimeout(r, 30));
	const made = join(folder, "covers/101 Studio", currentJob()?.file ?? "");
	const streams = execFileSync("ffprobe", [
		"-v",
		"error",
		"-show_entries",
		"stream=codec_type",
		"-of",
		"csv=p=0",
		made,
	]);
	assert.deepEqual(streams.toString().trim().split("\n").sort(), ["audio", "video"]);
});
it("opens what was pressed small in 16 bits, and keeps 24 where there are more", { skip: !hasFfmpeg }, async () => {
	for (const [name, codec, bits] of [
		["a.opus", ["-c:a", "libopus"], "16"],
		["b.mp4", ["-c:a", "aac"], "16"],
		["c.aiff", ["-c:a", "pcm_s16be"], "16"],
		["d.aiff", ["-c:a", "pcm_s24be"], "24"],
		["e.wv", ["-c:a", "wavpack", "-sample_fmt", "s32p"], "24"],
	] as const) {
		const from = join(folder, name);
		const tone = ["-f", "lavfi", "-i", "sine=440:duration=1", "-ar", "48000"];
		execFileSync("ffmpeg", ["-v", "error", "-y", ...tone, ...codec, from]);
		const look = [
			"-v",
			"error",
			"-show_entries",
			"stream=bits_per_raw_sample",
			"-of",
			"csv=p=0",
			await convertToFlac(from),
		];
		assert.equal(execFileSync("ffprobe", look).toString().trim(), bits, name);
	}
});
