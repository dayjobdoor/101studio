// The song shelves in a browser: node --test studio/test/library.test.mjs [BROWSER=webkit|chromium]
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, it } from "node:test";
import { studio } from "./harness.mjs";

const skip = spawnSync("ffmpeg", ["-version"]).status !== 0;
const folder = mkdtempSync(join(tmpdir(), "101-shelf-"));
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} is not within ${by} of ${b}`);
/** An MP3 of twenty seconds, `db` under full scale. */
function song(name, db) {
	const path = join(folder, name);
	const tone = `sine=frequency=440:duration=20,volume=${db + 18}dB`; // ffmpeg's sine lies 18 dB under full scale.
	execFileSync("ffmpeg", [
		"-v",
		"error",
		"-y",
		"-f",
		"lavfi",
		"-i",
		tone,
		"-metadata",
		"title=Old name",
		"-metadata",
		"album=First",
		path,
	]);
	return [name, readFileSync(path).toString("base64")];
}
const SONGS = skip ? [] : [song("loud.mp3", -3), song("quiet.mp3", -24)];
let session;
before(async () => {
	session = await studio(process.env.BROWSER ?? "webkit", { width: 1100, height: 760 });
});
after(async () => {
	await session.close();
	rmSync(folder, { recursive: true, force: true });
});
beforeEach(async () => {
	await session.fresh();
	await session.page.evaluate((songs) => {
		window.music = songs.map(([name, base64]) => [
			name,
			new Blob([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], { type: "audio/mpeg" }),
		]);
	}, SONGS);
	await session.ev(() => commit({ "dir:r": { path: "riddim", name: "riddim", ord: 1 } }));
	await session.until(() => folderSongs.length === 2 && folderSongs.every((song) => songLoudness(song)), 60_000);
});
afterEach(() => assert.deepEqual(session.errors, [], "the page met an error"));
const row = (name) => session.frame.locator(`#list tr[data-id="m:riddim/${name}"]`);
/** What a file in the Music folder says now, read by ffmpeg, and its sound's own checksum. */
async function fileNow(name) {
	const base64 = await session.page.evaluate(async (name) => {
		const bytes = new Uint8Array(await music.find(([known]) => known === name)[1].arrayBuffer());
		let text = "";
		for (const byte of bytes) text += String.fromCharCode(byte);
		return btoa(text);
	}, name);
	const path = join(folder, "now.mp3");
	writeFileSync(path, Buffer.from(base64, "base64"));
	const { format } = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_format", "-of", "json", path]));
	const sound = execFileSync("ffmpeg", ["-v", "error", "-i", path, "-map", "0:a", "-c", "copy", "-f", "md5", "-"]);
	return { tags: format.tags, sound: String(sound) };
}

/** Plays a song on deck A for good; answers how loud a full second of it comes out, in dB. */
const playing = async (name) => {
	await session.ev(async (name) => {
		deckA.pause();
		await deckA.load(folderSongs.find((song) => song.file.name === name));
		deckA.play();
	}, name);
	await session.sounds(0.8);
	return heard();
};
const heard = () =>
	session.ev(async () => {
		const wave = new Float32Array(masterAnalyser.fftSize);
		let sum = 0;
		for (let i = 0; i < 20; i++) {
			masterAnalyser.getFloatTimeDomainData(wave);
			sum += wave.reduce((all, value) => all + value * value, 0) / wave.length;
			await new Promise((resolve) => requestAnimationFrame(resolve));
		}
		return 10 * Math.log10(sum / 20);
	});
it("plays a loud and a quiet song equally loud", { skip }, async () => {
	const loud = await playing("loud.mp3");
	near(await playing("quiet.mp3"), loud, 0.5, "the quiet one beside the loud one, in dB");
});
it("lets a playing song go to its own level when levelling is switched off", { skip }, async () => {
	const levelled = await playing("quiet.mp3");
	await session.frame.click(".libr .mnb");
	await session.frame.click("#levelB");
	await session.frame.locator("#fine").getByLabel("音量をそろえる", { exact: true }).selectOption("0");
	await session.sounds(1);
	assert.ok((await heard()) < levelled - 5, `${await heard()} dB after ${levelled} dB`);
});
it("writes loudness for other players into the songs' files", { skip }, async () => {
	await session.frame.click(".libr .mnb");
	await session.frame.click("#levelB");
	await session.frame.getByText("曲のファイルにも書く", { exact: true }).click();
	await session.frame.click("#sureY");
	await session.until(() => $("msg").textContent.includes("書き込みました"));
	const gains = [];
	for (const name of ["loud.mp3", "quiet.mp3"])
		gains.push(parseFloat((await fileNow(name)).tags.replaygain_track_gain));
	near(gains[1] - gains[0], 21, 0.2, "the quiet one's gain over the loud one's");
});
it("rates a song with a press on a star", { skip }, async () => {
	await row("loud.mp3").getByLabel("星 4").click();
	await session.until(() => songStats(folderSongs[0]).r === 4);
	assert.equal(await row("loud.mp3").locator(".stars .lit").count(), 4);
});
it("gathers favorites on a shelf of their own", { skip }, async () => {
	await row("quiet.mp3").locator(".heart").click();
	await session.frame.locator("#shelf").getByText("お気に入り").click();
	await session.until(() => shownSongs.length === 1);
	assert.equal(await session.ev(() => shownSongs[0].file.name), "quiet.mp3");
});
it("counts a play once half of a song was heard", { skip }, async () => {
	await session.ev(async () => {
		await deckA.load(folderSongs[0]);
		deckA.play();
		// Far from the half: the page counts the time that passes here too, and a busy Mac takes seconds.
		countHeard(3);
	});
	assert.equal(await session.ev(() => songStats(folderSongs[0]).n ?? 0), 0);
	await session.ev(() => countHeard(8));
	await session.until(() => songStats(folderSongs[0]).n === 1);
	await session.ev(() => countHeard(20));
	assert.equal(await session.ev(() => songStats(folderSongs[0]).n), 1, "one play, however long");
});
it("fills the sheet with the tags found online", { skip }, async () => {
	await row("loud.mp3").getByLabel("の詳細").click();
	await session.frame.click("#sgFind");
	await session.frame.locator("#sgFound").getByText("Hot Milk", { exact: true }).click();
	assert.equal(await session.frame.locator("#sgArtist").inputValue(), "Jackie Mittoo");
	await session.frame.click("#sgSave");
	await session.until(() => folderSongs[0].name === "Hot Milk" && folderSongs[0].artist === "Jackie Mittoo");
});
it("writes tags into a song's file without touching its sound", { skip }, async () => {
	const before = await fileNow("loud.mp3");
	await row("loud.mp3").getByLabel("星 5").click();
	await row("loud.mp3").getByLabel("の詳細").click();
	await session.frame.fill("#sgTitle", "夜明け");
	await session.frame.click("#sgFile");
	await session.frame.click("#sureY");
	await session.until(() => $("msg").textContent.includes("書き込みました"));
	const now = await fileNow("loud.mp3");
	assert.equal(now.tags.title, "夜明け");
	assert.match(now.tags.replaygain_track_gain, /^-\d+\.\d\d dB$/);
	assert.equal(now.sound, before.sound);
	// The song is known by its length too: what is kept of it has moved along.
	assert.equal(await session.ev(() => songStats(folderSongs[0]).r), 5);
});
it("puts back the tags a file had", { skip }, async () => {
	await row("loud.mp3").getByLabel("の詳細").click();
	await session.frame.fill("#sgTitle", "夜明け");
	await session.frame.click("#sgFile");
	await session.frame.click("#sureY");
	await session.until(() => $("msg").textContent.includes("書き込みました"));
	await session.frame.click("#sgBack");
	await session.until(() => $("msg").textContent.includes("書き込む前に戻しました"));
	assert.equal((await fileNow("loud.mp3")).tags.title, "Old name");
});
it("changes only the edited field of several songs", { skip }, async () => {
	await session.ev(() => commit({ ["tag:" + fileKey(folderSongs[0])]: { artist: "Alton Ellis" } }));
	await row("loud.mp3").locator("td").first().click();
	await row("quiet.mp3")
		.locator("td")
		.first()
		.click({ modifiers: ["Meta"] });
	await session.frame.locator("#picked").getByText("タグをまとめて直す").click();
	await session.frame.fill("#sgGenre", "Rocksteady");
	await session.frame.click("#sgSave");
	await session.until(() => folderSongs.every((song) => songTags(song).genre === "Rocksteady"));
	assert.deepEqual(await session.ev(() => folderSongs.map((song) => songTags(song).artist)), ["Alton Ellis", ""]);
});
/** Presses "Write to file too" on the open sheet, and waits until it is done. */
const writeSheet = async () => {
	await session.ev(() => {
		$("msg").textContent = "";
	});
	await session.frame.click("#sgFile");
	await session.frame.click("#sureY");
	await session.until(() => $("msg").textContent.includes("書き込みました"));
};
const openSheet = () => row("loud.mp3").getByLabel("の詳細").click();
it("writes into the file only what was changed here", { skip }, async () => {
	// As the studio kept tags before 0.13: every field, also those it knew nothing of.
	await session.ev(() => commit({ ["tag:" + fileKey(folderSongs[0])]: { artist: "", album: "" } }));
	await openSheet();
	await session.frame.fill("#sgYear", "1979");
	await writeSheet();
	const { title, album, date } = (await fileNow("loud.mp3")).tags;
	assert.deepEqual({ title, album, date }, { title: "Old name", album: "First", date: "1979" });
});
it("takes a field out of the file that was emptied here", { skip }, async () => {
	await openSheet();
	await session.frame.fill("#sgAlbum", "Wrong");
	await writeSheet();
	assert.equal((await fileNow("loud.mp3")).tags.album, "Wrong");
	await session.frame.fill("#sgAlbum", "");
	await writeSheet();
	assert.equal((await fileNow("loud.mp3")).tags.album, undefined);
});
it("takes stars out of the file that were taken back here", { skip }, async () => {
	const starsInFile = () =>
		session.ev(async () => readSongTags(new Uint8Array(await folderSongs[0].file.arrayBuffer())).fields.rating);
	await openSheet();
	await session.frame.locator("#sgRate").getByLabel("星 4").click();
	await writeSheet();
	assert.equal(await starsInFile(), 4);
	await session.frame.locator("#sgRate").getByLabel("星 4").click();
	await writeSheet();
	assert.ok(!(await starsInFile()));
});
it(
	"shows the picture in a song's file in its row, also after the page is loaded again, and none once it is taken out",
	{ skip },
	async () => {
		const lit = () =>
			session.ev(() => [...$("list").querySelectorAll(".cov")].filter((box) => box.style.backgroundImage).length);
		await session.ev(async () => {
			const pen = el("canvas", { width: 300, height: 200 }).getContext("2d");
			pen.fillStyle = "#e33";
			pen.fillRect(0, 0, 300, 200);
			const picture = await new Promise((resolve) => pen.canvas.toBlob(resolve, "image/png"));
			const sound = new Uint8Array(await folderSongs[0].file.arrayBuffer());
			const art = { type: "image/png", bytes: new Uint8Array(await picture.arrayBuffer()) };
			const { head } = changedSongHead(sound, { art });
			const rest = sound.subarray(readSongTags(sound).length);
			await addFiles([new File([head, rest], "pictured.mp3", { type: "audio/mpeg" })]);
		});
		await session.until(() => localSongs[0]?.kept && !studying);
		await session.until(() => [...$("list").querySelectorAll(".cov")].some((box) => box.style.backgroundImage));
		assert.equal(await lit(), 1);
		await session.ev(() => saveFacts());
		await session.open();
		await session.until(() => [...$("list").querySelectorAll(".cov")].some((box) => box.style.backgroundImage));
		await session.ev(() => writeSongTags(localSongs[0], { art: null }));
		await session.ev(() => renderSongList());
		await session.until(() => songFactsKept.covers[fileKey(localSongs[0])] === 0);
		assert.equal(await lit(), 0);
	},
);
