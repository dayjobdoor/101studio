// The Mac's own programs, for real where this Mac has them: mixes written and measured, a foreign sound opened, mpv
// played without a sound; and what the studio never hands them.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, it } from "node:test";
import {
	currentJob,
	fetchArgs,
	fileName,
	saveUploadPiece,
	showWrittenFile,
	startExport,
	startFetch,
	startFilm,
	startMix,
	stopJob,
	uploadedPath,
} from "./jobs.ts";
import { musicFolder, musicPiece } from "./music-folder.ts";
import { outputsIn, Player, webPlayable } from "./player.ts";
import { locate, run } from "./programs.ts";

let music = "";
before(async () => {
	music = await mkdtemp(join(tmpdir(), "101-music-"));
});
after(() => rm(music, { recursive: true, force: true }));

const settled = async () => {
	for (let i = 0; i < 600; i++) {
		const job = currentJob();
		if (job !== undefined && job.status !== "running") return job;
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	throw new Error("the job never ended");
};
const ffmpeg = await locate("ffmpeg");
const mpv = await locate("mpv");
const tone = async (to: string, more: string[] = []) => {
	const source = ["-f", "lavfi", "-i", "sine=frequency=440:duration=4:sample_rate=44100"];
	await run(ffmpeg ?? "", ["-y", ...source, "-af", "volume=6dB", "-ac", "2", ...more, to], { timeoutMs: 60_000 }).done;
};

it("names files so that they stay where they are put", () => {
	assert.equal(fileName("../../etc/passwd"), "-..-etc-passwd");
	assert.equal(fileName(" .hidden\u202e "), "hidden");
	assert.equal(fileName("///"), "---");
	assert.equal(fileName(" . "), "101 Studio");
});

it("opens addresses and searches, and nothing else mpv could", () => {
	assert.equal(webPlayable("https://example.com/a b").at, "https://example.com/a%20b");
	assert.equal(webPlayable("king tubby dub").at, "ytdl://ytsearch1:king tubby dub");
	for (const bad of ["file:///etc/passwd", "edl://x", "lavfi://sine", ""]) assert.throws(() => webPlayable(bad));
	assert.throws(() => startFetch("--exec=rm", music));
	assert.throws(() => startFetch("file:///etc/passwd", music));
	assert.deepEqual(fetchArgs("https://a.b/", "/m", "/t", "/n").slice(-2), ["--", "https://a.b/"]);
});

it("lists each output once", () => {
	const text =
		"List of detected audio devices:\n  'auto' (Autoselect device)\n  'coreaudio/A-1' (Ann's (left) Buds)\n  'avfoundation/A-1' (Ann's Buds)\n";
	assert.deepEqual(outputsIn(text), [
		{ id: "auto", name: "Autoselect device" },
		{ id: "coreaudio/A-1", name: "Ann's (left) Buds" },
	]);
});

it("leaves nothing in the temporary folder when it ends", () => {
	const code = `const { saveUploadPiece, uploadedPath } = await import(${JSON.stringify(new URL("./jobs.ts", import.meta.url).href)});
		await saveUploadPiece("t", 0, "AAAA"); console.log(await uploadedPath("t"));`;
	const path = execFileSync(process.execPath, ["--no-warnings", "--input-type=module", "-e", code], {
		encoding: "utf8",
	});
	assert.match(path, /101studio-.*\.part/);
	assert.equal(existsSync(dirname(path.trim())), false);
});

it("takes a sound in pieces, in order only", async () => {
	assert.equal(await saveUploadPiece("t", 0, Buffer.from("abc").toString("base64")), 3);
	await assert.rejects(saveUploadPiece("t", 5, "AAAA"));
	assert.equal(await saveUploadPiece("t", 3, Buffer.from("def").toString("base64")), 6);
	assert.equal(await readFile(await uploadedPath("t"), "utf8"), "abcdef");
	await assert.rejects(uploadedPath("never"));
});

it("clears away sounds that were brought more than a day ago", async () => {
	for (const id of ["old", "today"]) await saveUploadPiece(id, 0, "AAAA");
	const before = new Date(Date.now() - 25 * 60 * 60_000);
	await utimes(await uploadedPath("old"), before, before);
	await saveUploadPiece("next", 0, "AAAA");
	await assert.rejects(uploadedPath("old"));
	assert.match(await uploadedPath("today"), /\.part$/);
});

const NO_TAGS = { title: "", artist: "", album: "" };
it("keeps nothing of a sound that was brought for a job it refuses", { skip: ffmpeg === undefined }, async () => {
	const [taken, refused] = [join(music, "taken.wav"), join(music, "refused.wav")];
	await tone(taken);
	await tone(refused);
	startExport(taken, "taken", "wav", NO_TAGS, music);
	assert.throws(() => startExport(refused, "refused", "wav", NO_TAGS, music), /busy/);
	assert.equal(existsSync(refused), false, "the sound of the job that was refused");
	assert.equal((await settled()).file, "taken.wav");
	assert.equal(existsSync(taken), false, "the sound of the job that was done");
	await rm(join(music, "101 Studio"), { recursive: true });
});

it("stops a job that has not begun its first program yet", { skip: ffmpeg === undefined }, async () => {
	const wav = join(music, "stopped.wav");
	await tone(wav);
	startExport(wav, "stopped", "wav", NO_TAGS, music);
	stopJob();
	const job = await settled();
	assert.deepEqual([job.status, job.words], ["failed", "stopped"]);
	assert.equal(existsSync(join(music, "101 Studio", "stopped.wav")), false);
});

it("shows the file a job wrote, and nothing else", { skip: ffmpeg === undefined }, async () => {
	const [wav, asked, open] = [join(music, "shown.wav"), join(music, "asked"), join(music, "open")];
	await writeFile(open, `#!/bin/sh\nprintf '%s\\n' "$@" > '${asked}'\n`);
	await chmod(open, 0o755);
	await tone(wav);
	const job = startExport(wav, "-R /etc", "wav", NO_TAGS, music);
	await settled();
	await showWrittenFile(job, open);
	const file = join(music, "101 Studio", "-R -etc.wav");
	assert.equal(await readFile(asked, "utf8"), `-R\n${file}\n`);
	await assert.rejects(showWrittenFile(job + 1, open), /not known/);
	await rm(join(music, "101 Studio"), { recursive: true });
	await assert.rejects(showWrittenFile(job, open), /no longer there/);
});

it("writes a measured mix beside those there are", { skip: ffmpeg === undefined }, async () => {
	const wav = join(music, "mix.wav");
	for (const format of ["mp3", "flac", "m4a", "opus", "wav"] as const) {
		await tone(wav);
		startExport(wav, "Dub/1", format, { title: "Dub 1", artist: "Hot; milk", album: "" }, music);
		assert.throws(() => startExport(join(music, "other.wav"), "x", format, NO_TAGS, music), /busy/);
		const job = await settled();
		assert.equal(job.status, "done", job.words);
		assert.equal(job.file, `Dub-1.${format}`);
		assert.ok(job.lufs > -25 && job.lufs < -8, `${format}: ${job.lufs} LUFS`);
		assert.ok(job.peak > -17 && job.peak < -5, `${format}: a peak of ${job.peak} dB`);
	}
	await tone(wav);
	startExport(wav, "Dub/1", "mp3", { title: "Dub 1", artist: "Hot; milk", album: "" }, music);
	assert.equal((await settled()).file, "Dub-1 2.mp3");
	const { stderr } = await run(ffmpeg ?? "", ["-i", join(music, "101 Studio", "Dub-1.mp3"), "-f", "null", "-"], {
		timeoutMs: 60_000,
	}).done;
	assert.match(stderr, /artist\s+: Hot; milk/);
	assert.equal((await readdir(join(music, "101 Studio"))).length, 6);
});

it("sets a film to its sound", { skip: ffmpeg === undefined }, async () => {
	const [video, audio] = [join(music, "v.h264"), join(music, "a.wav")];
	const picture = ["-f", "lavfi", "-i", "testsrc=size=320x180:rate=30:duration=4"];
	const coded = ["-c:v", "libx264", "-bf", "0", "-pix_fmt", "yuv420p", "-f", "h264"];
	await run(ffmpeg ?? "", ["-y", ...picture, ...coded, video], { timeoutMs: 60_000 }).done;
	await tone(audio);
	startFilm({ video, audio, name: "夜明け", fps: 30, tags: { title: "夜明け", artist: "", album: "" } }, music);
	const job = await settled();
	assert.equal(job.file, "夜明け.mp4", job.words);
	const { stderr } = await run(ffmpeg ?? "", ["-i", join(music, "101 Studio", job.file), "-f", "null", "-"], {
		timeoutMs: 60_000,
	}).done;
	assert.match(stderr, /Duration: 00:00:04/);
	assert.match(stderr, /h264[\s\S]*320x180[\s\S]*aac/);
	await rm(join(music, "101 Studio", job.file));
});

it("writes a long mix with its songs as chapters", { skip: ffmpeg === undefined }, async () => {
	const folder = join(music, "mixes");
	await mkdir(folder);
	const raw = join(folder, "mix.raw");
	const pcm = Buffer.alloc(8 * 44_100 * 4);
	for (let i = 0; i < pcm.length / 4; i++)
		for (const c of [0, 2]) pcm.writeInt16LE(Math.round(Math.sin(i * 0.05) * 32_000), i * 4 + c);
	await writeFile(raw, pcm);
	const chapters = [
		{ at: 0, title: "Come Home", artist: "Sly & Robbie" },
		{ at: 4.5, title: 'Half "Moon"; =x', artist: "" },
	];
	startMix(raw, { name: "夜明けMix", format: "mp3", rate: 44_100, artist: "Hotmilk", chapters }, folder);
	const job = await settled();
	assert.equal(job.status, "done", job.words);
	assert.ok(job.peak < 0.2, `peak ${job.peak}`);
	const home = join(folder, "101 Studio");
	assert.deepEqual((await readdir(home)).sort(), ["夜明けMix.cue", "夜明けMix.mp3", "夜明けMix.txt"]);
	assert.match(await readFile(join(home, "夜明けMix.txt"), "utf8"), /1\. 0:00 {2}Sly & Robbie - Come Home\n2\. 0:04/);
	assert.match(await readFile(join(home, "夜明けMix.cue"), "utf8"), /INDEX 01 00:04:37/);
	const { stderr } = await run(ffmpeg ?? "", ["-i", join(home, "夜明けMix.mp3"), "-f", "null", "-"], {
		timeoutMs: 60_000,
	}).done;
	assert.match(stderr, /Chapter #0:1[\s\S]*Half "Moon"; =x/);
	assert.ok((await stat(join(home, "夜明けMix.mp3"))).size > 100_000);
	assert.match(await readFile(join(home, "夜明けMix.cue"), "utf8"), /^FILE "夜明けMix\.mp3" MP3$/m);
	await writeFile(raw, pcm);
	startMix(raw, { name: "夜明けMix", format: "flac", rate: 44_100, artist: "Hotmilk", chapters }, folder);
	assert.equal((await settled()).file, "夜明けMix.flac");
	assert.match(await readFile(join(home, "夜明けMix 2.cue"), "utf8"), /^FILE "夜明けMix\.flac" WAVE$/m);
});

it("reads a sound no browser opens as FLAC", { skip: ffmpeg === undefined }, async () => {
	await tone(join(music, "old.aiff"));
	await writeFile(join(music, "broken.wma"), "not a sound");
	const names = (await musicFolder("", music)).files.map(({ name }) => name);
	assert.ok(names.includes("old.aiff"));
	const piece = await musicPiece("old.aiff", 0, music);
	assert.equal(piece.type, "audio/flac");
	assert.equal(Buffer.from(piece.base64, "base64").subarray(0, 4).toString(), "fLaC");
	await assert.rejects(musicPiece("broken.wma", 0, music));
});

/** Waits for `player` to be as `test` says. */
const untilPlayer = async (player: Player, what: string, test: () => boolean) => {
	for (let i = 0; i < 300; i++) {
		if (test()) return;
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	throw new Error(`never ${what}: ${JSON.stringify(player.now)}`);
};

it("works mpv through a queue of songs", { skip: mpv === undefined || ffmpeg === undefined }, async () => {
	const [a, b] = [join(music, "a.wav"), join(music, "b.wav")];
	await tone(a);
	await tone(b);
	const player = new Player(["--ao=null"]);
	const until = (what: string, test: () => boolean) => untilPlayer(player, what, test);
	try {
		await player.volume(55);
		await player.play(
			[
				{ at: a, name: "One" },
				{ at: b, name: "Two" },
			],
			{ at: 1 },
		);
		await until("playing", () => player.now.status === "playing" && player.now.position >= 1);
		assert.equal(player.now.title, "One");
		assert.equal(player.now.volume, 55);
		assert.ok(Math.abs(player.now.duration - 4) < 0.2);
		await player.control("pause");
		await until("paused", () => player.now.status === "paused");
		await player.seek(3);
		await until("there", () => Math.abs(player.now.position - 3) < 0.2);
		await player.control("resume");
		await until("the second", () => player.now.title === "Two" && player.now.place === 2);
		assert.ok(player.now.position < 1);
		assert.equal(await player.control("back"), true);
		assert.notEqual(player.now.status, "playing");
		await until("the first again", () => player.now.status === "playing" && player.now.title === "One");
		assert.equal(await player.control("back"), false);
		await player.entry(1, "go");
		await until("the second again", () => player.now.status === "playing" && player.now.title === "Two");
		await player.volume(200);
		assert.equal(player.now.volume, 130);
		await player.control("stop");
		await until("idle", () => player.now.status === "idle");
		await player.play([{ at: join(music, "none.wav"), name: "None" }]);
		await until("a problem", () => player.now.problem !== "");
	} finally {
		player.quit();
	}
	assert.equal(player.now.status, "idle");
});

it(
	"starts a queued song at its beginning after one played from its middle",
	{ skip: mpv === undefined || ffmpeg === undefined },
	async () => {
		const [heard, queued] = [join(music, "heard.wav"), join(music, "queued.wav")];
		await tone(heard);
		await tone(queued);
		const player = new Player(["--ao=null"]);
		try {
			await player.play([{ at: heard, name: "Heard" }], { at: 3 });
			await untilPlayer(player, "heard from its middle", () => player.now.position >= 3);
			await player.play([{ at: queued, name: "Queued" }], { add: true });
			await untilPlayer(player, "the queued song", () => player.now.title === "Queued" && player.now.position > 0);
			assert.ok(player.now.position < 1, `it starts at ${player.now.position} s`);
		} finally {
			player.quit();
		}
	},
);

it(
	"knows that a song sounds when it was busy while mpv said so",
	{ skip: mpv === undefined || ffmpeg === undefined },
	async () => {
		const [one, two] = [join(music, "one.wav"), join(music, "two.wav")];
		await tone(one);
		await tone(two);
		/** Hears mpv only after a while, when mpv has told all there is to tell. */
		class Busy extends Player {
			override command(...command: unknown[]): Promise<unknown> {
				const answer = super.command(...command);
				if (/^(loadfile|playlist-)/.test(String(command[0])))
					for (const end = Date.now() + 300; Date.now() < end; );
				return answer;
			}
		}
		const player = new Busy(["--ao=null"]);
		const sounds = (title: string) =>
			untilPlayer(player, `playing ${title}`, () => player.now.status === "playing" && player.now.title === title);
		try {
			await player.command("get_property", "pid");
			await player.play([
				{ at: one, name: "One" },
				{ at: two, name: "Two" },
			]);
			await sounds("One");
			await player.control("next");
			await sounds("Two");
			await player.entry(0, "go");
			await sounds("One");
		} finally {
			player.quit();
		}
	},
);

it(
	"keeps the names of a queue that has ended when a song is added",
	{ skip: mpv === undefined || ffmpeg === undefined },
	async () => {
		const [one, two] = [join(music, "3f2a.wav"), join(music, "9c41.wav")];
		await tone(one);
		await tone(two);
		const player = new Player(["--ao=null"]);
		try {
			await player.play([{ at: one, name: "My Song" }]);
			await untilPlayer(player, "playing", () => player.now.status === "playing" && player.now.duration > 3);
			await player.seek(3.8);
			await untilPlayer(player, "idle", () => player.now.status === "idle");
			await player.play([{ at: two, name: "Next Song" }], { add: true });
			await untilPlayer(player, "the next", () => player.now.status === "playing");
			assert.deepEqual(
				player.now.queue.map(({ name }) => name),
				["My Song", "Next Song"],
			);
		} finally {
			player.quit();
		}
	},
);
