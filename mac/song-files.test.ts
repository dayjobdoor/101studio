import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, it, mock } from "node:test";
import { coverOf, lookUpDiscogs, lookUpLyrics, lookUpSong, recognizeAudio } from "./song-lookup.ts";

const folder = mkdtempSync(join(tmpdir(), "101-songs-"));
process.env.STUDIO101_TAGS = join(folder, "kept");
process.env.STUDIO101_TAGS_ROOM = "40000";
const { restoreSongHead, writeSongHead } = await import("./song-head.ts");
after(() => rmSync(folder, { recursive: true, force: true }));

const tag = (words: string) => Buffer.from(`ID3\x03\0\0\0\0\0${String.fromCharCode(words.length)}${words}`, "latin1");
const SOUND = Buffer.from("\xff\xfb the sound itself", "latin1");
let songs = 0;
/** A song of its own in the folder, with `head` before its sound. */
function song(head: Buffer, ext = ".mp3"): string {
	const path = join(folder, `song-${++songs}${ext}`);
	writeFileSync(path, Buffer.concat([head, SOUND]));
	return path;
}

it("replaces a song's tag before the same sound", async () => {
	const path = song(tag("old"));
	const size = await writeSongHead(path, 13 + SOUND.length, tag("a longer new one"));
	assert.equal(size, 26 + SOUND.length);
	assert.deepEqual(readFileSync(path), Buffer.concat([tag("a longer new one"), SOUND]));
});
it("puts the tag back that was replaced", async () => {
	const path = song(tag("old"));
	const before = readFileSync(path);
	await writeSongHead(path, before.length, tag("new"));
	await restoreSongHead(path);
	assert.deepEqual(readFileSync(path), before);
});
it("puts the first tag back however many songs were written since", async () => {
	const path = song(tag("the first"));
	const before = readFileSync(path);
	await writeSongHead(path, before.length, tag("new"));
	for (let i = 0; i < 520; i++) await writeSongHead(song(tag("old")), 13 + SOUND.length, tag("new"));
	await restoreSongHead(path);
	assert.deepEqual(readFileSync(path), before);
});
it("gives kept tags a limited room", async () => {
	const large = Buffer.concat([Buffer.from("ID3\x03\0\0\0\0\x76\0", "latin1"), Buffer.alloc(118 * 128)]);
	for (let i = 0; i < 6; i++) await writeSongHead(song(large), large.length + SOUND.length, tag("new"));
	const kept = join(folder, "kept");
	const size = readdirSync(kept).reduce((sum, name) => sum + statSync(join(kept, name)).size, 0);
	assert.ok(size > 0 && size <= 40_000, `${size} bytes are kept`);
});
it("puts no tag back on another song that took the place of the first", async () => {
	const path = song(tag("old"));
	await writeSongHead(path, 13 + SOUND.length, tag("new"));
	const other = Buffer.concat([tag("mine"), SOUND, SOUND]);
	writeFileSync(path, other);
	assert.equal(await restoreSongHead(path), undefined);
	assert.deepEqual(readFileSync(path), other);
});
it("refuses a song whose tag is longer than its file", async () => {
	const path = join(folder, "short.mp3");
	writeFileSync(path, Buffer.from("ID3\x03\0\0\0\0\x0f\x50 cut", "latin1"));
	await assert.rejects(writeSongHead(path, 14, tag("new")), /damaged/);
});
for (const [what, lock, unlock] of [
	["locked in Finder", ["/usr/bin/chflags", "uchg"], ["/usr/bin/chflags", "nouchg"]],
	["set to read only", ["/bin/chmod", "444"], ["/bin/chmod", "644"]],
] as const)
	it(`leaves nothing beside a song ${what}`, { skip: process.platform !== "darwin" }, async () => {
		const path = song(tag("old"));
		const before = readdirSync(folder);
		execFileSync(lock[0], [lock[1], path]);
		try {
			await assert.rejects(writeSongHead(path, 13 + SOUND.length, tag("new")), /locked/);
			assert.deepEqual(readdirSync(folder), before);
		} finally {
			execFileSync(unlock[0], [unlock[1], path]);
		}
	});
it("keeps nothing to put back for a song it never wrote", async () => {
	assert.equal(await restoreSongHead(song(tag("mine"))), undefined);
});
it("leaves the song as it is when the new tag is not whole", async () => {
	const path = song(tag("old"));
	const before = readFileSync(path);
	const cut = tag("new").subarray(0, 11);
	await assert.rejects(writeSongHead(path, before.length, cut), /not whole/);
	assert.deepEqual(readFileSync(path), before);
});
it("leaves a song alone that changed since it was read", async () => {
	const path = song(tag("old"));
	await assert.rejects(writeSongHead(path, 5, tag("new")), /has changed/);
});
it("writes into MP3 and FLAC files only", async () => {
	await assert.rejects(writeSongHead(song(tag("old"), ".m4a"), 13 + SOUND.length, tag("new")), /only/);
});
it("refuses a FLAC head that describes another sound", async () => {
	const flac = (rate: number) =>
		Buffer.concat([Buffer.from("fLaC"), Buffer.from([0x80, 0, 0, 34]), Buffer.alloc(34, rate)]);
	const path = song(flac(1), ".flac");
	await assert.rejects(writeSongHead(path, 42 + SOUND.length, flac(2)), /not whole/);
});
it("clears away the draft a writing left beside the songs when the studio ended in its middle", async () => {
	const left = join(folder, ".101studio-11111111-2222-3333-4444-555555555555.tmp");
	writeFileSync(left, "half a song");
	await writeSongHead(song(tag("old")), 13 + SOUND.length, tag("new"));
	assert.equal(existsSync(left), true, "a new draft may be another writing's");
	mock.timers.enable({ apis: ["Date"], now: Date.now() + 2 * 60 * 60_000 });
	try {
		await writeSongHead(song(tag("old")), 13 + SOUND.length, tag("new"));
	} finally {
		mock.timers.reset();
	}
	assert.equal(existsSync(left), false, "two hours later");
});
it("leaves no draft beside the songs", () => {
	assert.deepEqual(readdirSync(folder).filter((name) => name.endsWith(".tmp")), []); // biome-ignore format: a line
});
it("keeps the labels Finder put on a song", { skip: process.platform !== "darwin" }, async () => {
	const path = song(tag("old"));
	execFileSync("/usr/bin/xattr", ["-w", "com.example.label", "red", path]);
	await writeSongHead(path, 13 + SOUND.length, tag("a longer new one"));
	assert.equal(execFileSync("/usr/bin/xattr", ["-p", "com.example.label", path], { encoding: "utf8" }).trim(), "red");
});

/** Answers as the two catalogs do, each cut down to one song. */
const catalogs = (broken = "") =>
	(async (address: URL | string) => {
		const { host } = new URL(address);
		if (host === broken) return new Response("busy", { status: 503 });
		return host === "itunes.apple.com"
			? Response.json({
					results: [
						{
							trackName: "Bam Bam",
							artistName: "Sister <b>Nancy</b>",
							collectionName: "One Two",
							primaryGenreName: "レゲエ",
							releaseDate: "1982-01-01T12:00:00Z",
							trackNumber: 6,
							trackTimeMillis: 196_507,
							artworkUrl100: "https://is1-ssl.mzstatic.com/image/6041.jpg/100x100bb.jpg",
						},
					],
				})
			: Response.json({
					recordings: [
						{
							title: "Bam Bam",
							length: 197_000,
							"first-release-date": "1982",
							"artist-credit": [{ name: "Sister Nancy" }],
							releases: [{ id: "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d", title: "One, Two" }],
							tags: [
								{ name: "reggae", count: 2 },
								{ name: "dancehall", count: 5 },
							],
						},
					],
				});
	}) as typeof fetch;
it("finds a song in both catalogs", async () => {
	const [apple, brainz] = await lookUpSong("Bam Bam", "Sister Nancy", catalogs());
	assert.deepEqual(apple, {
		from: "itunes",
		title: "Bam Bam",
		artist: "Sister <b>Nancy</b>",
		album: "One Two",
		genre: "レゲエ",
		year: "1982",
		track: "6",
		seconds: 197,
		cover: "https://is1-ssl.mzstatic.com/image/6041.jpg/600x600bb.jpg",
	});
	assert.equal(brainz?.genre, "dancehall");
	assert.equal(brainz?.cover, "https://coverartarchive.org/release/9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d/front-500");
});
it("answers with one catalog while the other is busy", async () => {
	const found = await lookUpSong("Bam Bam", "", catalogs("musicbrainz.org"));
	assert.deepEqual(
		found.map(({ from }) => from),
		["itunes"],
	);
});
it("fetches pictures from the catalogs' own servers only", async () => {
	await assert.rejects(coverOf("https://example.com/a.jpg"), /no such picture/);
	await assert.rejects(coverOf("https://is1-ssl.mzstatic.com.example.com/a.jpg"), /no such picture/);
});
it("refuses what is no picture", async () => {
	for (const body of ["<html>", "abc", ""]) {
		const page = (async () => new Response(body)) as typeof fetch;
		await assert.rejects(coverOf("https://is1-ssl.mzstatic.com/a.jpg", page), /no picture/, JSON.stringify(body));
	}
});
it("looks up Discogs releases with a token and asks for one without", async () => {
	const saved = process.env.DISCOGS_TOKEN;
	delete process.env.DISCOGS_TOKEN;
	try {
		const without = await lookUpDiscogs("Bam Bam", "Sister Nancy");
		assert.deepEqual(without, { needsToken: true, results: [] });
		const discogs = (async (address: URL | string, init?: RequestInit) => {
			assert.equal(new URL(address).host, "api.discogs.com");
			assert.equal((init?.headers as Record<string, string>).Authorization, "Discogs token=secret-tok");
			return Response.json({
				results: [
					{
						title: "Sister Nancy (2) - One, Two",
						year: "1982",
						style: ["Dancehall", "Roots Reggae"],
						label: ["Techniques"],
						catno: "TECH-001",
						cover_image: "https://i.discogs.com/cover/test.jpeg",
						uri: "/release/12345",
					},
				],
			});
		}) as typeof fetch;
		const got = await lookUpDiscogs("Bam Bam", "Sister Nancy", "secret-tok", discogs);
		assert.equal(got.needsToken, false);
		assert.deepEqual(got.results[0], {
			from: "discogs",
			title: "Bam Bam",
			artist: "Sister Nancy",
			album: "One, Two",
			genre: "Dancehall",
			year: "1982",
			label: "Techniques",
			catno: "TECH-001",
			cover: "https://i.discogs.com/cover/test.jpeg",
			url: "https://www.discogs.com/release/12345",
		});
	} finally {
		if (saved !== undefined) process.env.DISCOGS_TOKEN = saved;
	}
});
it("looks up lyrics from LRCLIB and falls back to lyrics.ovh", async () => {
	const lrclib = (async () =>
		Response.json([
			{
				trackName: "One Love",
				artistName: "Bob Marley",
				albumName: "Exodus",
				duration: 171,
				syncedLyrics: "[00:10.00] One love, one heart",
				plainLyrics: "One love, one heart",
			},
		])) as typeof fetch;
	const found = await lookUpLyrics("One Love", "Bob Marley", "", lrclib);
	assert.equal(found[0]?.from, "lrclib");
	assert.equal(found[0]?.plain, "One love, one heart");
	assert.equal(found[0]?.synced, "[00:10.00] One love, one heart");

	const fallback = (async (address: URL | string) => {
		if (new URL(address).host === "lrclib.net") return Response.json([]);
		return Response.json({ lyrics: "Fallback line\r\nSecond line" });
	}) as typeof fetch;
	const other = await lookUpLyrics("One Love", "Bob Marley", "", fallback);
	assert.equal(other[0]?.from, "lyricsovh");
	assert.equal(other[0]?.plain, "Fallback line\nSecond line");
});
it("finds lyrics whatever album the song is from, its own album first", async () => {
	const row = (albumName: string) => ({
		trackName: "One Love",
		artistName: "Bob Marley",
		albumName,
		plainLyrics: "la",
	});
	const asked: URL[] = [];
	const lrclib = (async (address: URL) => {
		asked.push(address);
		return Response.json([row("Legend"), row("Exodus")]);
	}) as typeof fetch;
	const found = await lookUpLyrics("One Love", "Bob Marley", "exodus", lrclib);
	assert.deepEqual(
		found.map(({ album }) => album),
		["Exodus", "Legend"],
	);
	assert.equal(asked[0]?.searchParams.has("album_name"), false);
});
it("says that the lyrics' catalog did not answer, not that there are none", async () => {
	const offline = (async () => {
		throw new Error("offline");
	}) as typeof fetch;
	await assert.rejects(lookUpLyrics("One Love", "Bob Marley", "", offline), /offline/);
	const none = (async (address: URL) =>
		address.host === "lrclib.net" ? Response.json([]) : new Response("", { status: 404 })) as typeof fetch;
	assert.deepEqual(await lookUpLyrics("One Love", "Bob Marley", "", none), []);
});
it("recognizes short audio clips via AudD", async () => {
	const wav = Buffer.alloc(100, 0);
	wav.write("RIFF", 0);
	const b64 = wav.toString("base64");
	const savedAudd = process.env.AUDD_TOKEN;
	delete process.env.AUDD_TOKEN;
	try {
		const auddOk = (async (address: URL | string) => {
			assert.equal(String(address), "https://api.audd.io/");
			return Response.json({
				status: "success",
				result: {
					title: "One Love",
					artist: "Bob Marley",
					album: "Exodus",
					release_date: "1977-06-03",
					label: "Island",
					timecode: "00:32",
					song_link: "https://lis.tn/onelove",
					apple_music: {
						artwork: { url: "https://is1-ssl.mzstatic.com/image/thumb/a/{w}x{h}bb.jpg" },
					},
				},
			});
		}) as typeof fetch;
		const hit = await recognizeAudio(b64, "", auddOk);
		assert.equal(hit.found, true);
		assert.equal(hit.usedTestToken, true);
		assert.equal(hit.title, "One Love");
		assert.equal(hit.artist, "Bob Marley");
		assert.equal(hit.year, "1977");
		assert.equal(hit.label, "Island");
		assert.equal(hit.cover, "https://is1-ssl.mzstatic.com/image/thumb/a/600x600bb.jpg");
	} finally {
		if (savedAudd !== undefined) process.env.AUDD_TOKEN = savedAudd;
	}
});
