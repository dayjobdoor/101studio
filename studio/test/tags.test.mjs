// Tags in the head of a song: node --test studio/test/tags.test.mjs. With ffmpeg, real files are written and read back by it.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, it } from "node:test";
import { CORE } from "../parts.mjs";

const core = CORE.map((file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8")).join("\n");
const { readSongTags, changedSongHead, id3Frames, latin, listedTags } = new Function(
	`${core}\nreturn {readSongTags,changedSongHead,id3Frames,latin,listedTags}`,
)();
const folder = mkdtempSync(join(tmpdir(), "101-tags-"));
after(() => rmSync(folder, { recursive: true, force: true }));
const ffmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;
const bytesOf = (text) => Uint8Array.from(text, (char) => char.charCodeAt(0));
const SOUND = bytesOf("\xff\xfb\x90\x64sound");
const joined = (...parts) => new Uint8Array(Buffer.concat(parts.map((part) => Buffer.from(part))));
/** An ID3 tag of plain Latin frames, `spare` zero bytes after them. */
const tagged = (version, frames, spare = 0) => {
	const body = frames.map(([id, content]) =>
		version === 2
			? `${id}\0\0${String.fromCharCode(content.length)}${content}`
			: `${id}\0\0\0${String.fromCharCode(content.length)}\0\0${content}`,
	);
	const text = body.join("") + "\0".repeat(spare);
	return bytesOf(
		`ID3${String.fromCharCode(version)}\0\0\0\0${String.fromCharCode(text.length >> 7, text.length & 127)}${text}`,
	);
};

const idsIn = (head) => id3Frames(head).frames.map(({ id }) => id);
const contentsIn = (head) => Object.fromEntries(id3Frames(head).frames.map(({ id, content }) => [id, latin(content)]));

it("writes every field into an MP3 without a tag, and reads it again", () => {
	const { head } = changedSongHead(SOUND, {
		title: "ホットミルク", artist: "Jackie Mittoo", album: "Studio One", genre: "Reggae", year: "1967", track: "3",
		bpm: 71.2, key: "Ebm", comment: "夜の一曲", rating: 4, plays: 12, gain: -3.25, peak: 0.987654,
	}); // biome-ignore format: fields in rows
	const { kind, length, fields } = readSongTags(joined(head, SOUND));
	assert.equal(kind, "mp3");
	assert.equal(length, head.length);
	assert.deepEqual(fields, {
		title: "ホットミルク", artist: "Jackie Mittoo", album: "Studio One", genre: "Reggae", year: "1967", track: "3",
		bpm: "71", key: "Ebm", comment: "夜の一曲", rating: 4, plays: 12, gain: -3.25, peak: 0.987654,
	}); // biome-ignore format: fields in rows
});
it("keeps the frames it does not know, byte for byte", () => {
	const old = tagged(
		3,
		[
			["TIT2", "\0Old"],
			["PRIV", "app\0\x01\x02\xff"],
			["USLT", "\0eng\0words of the song"],
		],
		40,
	);
	const { head } = changedSongHead(joined(old, SOUND), { title: "New" });
	const frames = Object.fromEntries(id3Frames(head).frames.map(({ id, content }) => [id, latin(content)]));
	assert.deepEqual(frames, { PRIV: "app\0\x01\x02\xff", USLT: "\0eng\0words of the song", TIT2: "\0New" });
});
it("takes the room of the old tag when the new one fits", () => {
	const old = tagged(3, [["TIT2", "\0Old"]], 60);
	assert.equal(changedSongHead(joined(old, SOUND), { title: "A longer title", year: "1985" }).head.length, old.length);
});
it("takes a field out when it is emptied", () => {
	const old = tagged(
		3,
		[
			["TIT2", "\0Old"],
			["TALB", "\0Album"],
		],
		20,
	);
	assert.deepEqual(readSongTags(changedSongHead(joined(old, SOUND), { album: "" }).head).fields, { title: "Old" });
});
it("brings an ID3v2.2 tag over to 2.3 with all its frames", () => {
	const old = tagged(2, [
		["TT2", "\0Title"],
		["TCP", "\x001"],
		["UFI", "owner\0id"],
		["GEO", "blob"],
	]);
	const { head } = changedSongHead(joined(old, SOUND), { year: "1984" });
	assert.equal(head[3], 3);
	assert.deepEqual(idsIn(head), ["TIT2", "TCMP", "UFID", "GEOB", "TYER"]);
});
for (const [what, old] of [
	["a frame of 2.2 it can't bring over", () => tagged(2, [["XYZ", "?"]])],
	["a packed tag of 2.2", () => tagged(2, [["TT2", "\0Title"]]).with(5, 0x40)],
	["bytes that are no frame", () => tagged(3, [["TIT2", "\0Old"], ["\x01\x02\x03\x04", "?"], ["PRIV", "x"]])],
	["a frame longer than its tag", () => tagged(3, [["TIT2", "\0Old"]]).with(17, 99)],
]) // biome-ignore format: a table
	it(`writes nothing over a tag with ${what}`, () => {
		assert.throws(() => changedSongHead(joined(old(), SOUND), { title: "New" }), /読めない部分/);
	});
it("keeps frames whose names break the rules, and those after them", () => {
	const old = tagged(3, [["TIT2", "\0Old"], ["RVA ", "x"], ["Tcmp", "\x001"], ["TS2\0", "\0sort"], ["PRIV", "me\0x"]]); // biome-ignore format: a list
	assert.deepEqual(idsIn(changedSongHead(joined(old, SOUND), { album: "A" }).head), ["TIT2", "RVA ", "Tcmp", "TS2\0", "PRIV", "TALB"]); // biome-ignore format: a list
});
it("leaves a field byte for byte that already says what is written", () => {
	const old = tagged(4, [["TDRC", "\x002019-05-03"], ["TPE1", "\0A\0B"], ["TCON", "\0(16)"], ["POPM", "me@x\0\xc8\0\0\0\x07"]]); // biome-ignore format: a list
	const { year, artist, genre, rating, plays } = readSongTags(joined(old, SOUND)).fields;
	const { head } = changedSongHead(joined(old, SOUND), { year, artist, genre, rating, plays, album: "New" });
	assert.deepEqual(contentsIn(head), {
		TDRC: "\x002019-05-03", TPE1: "\0A\0B", TCON: "\0(16)", POPM: "me@x\0\xc8\0\0\0\x07", TALB: "\0New",
	}); // biome-ignore format: a table
});
it("changes the first player's stars and leaves the others' alone", () => {
	const old = tagged(3, [["POPM", "me@x\0\x40\0\0\0\x07"], ["POPM", "other@y\0\x01\0\0\0\x02"]]); // biome-ignore format: a list
	const { head } = changedSongHead(joined(old, SOUND), { rating: 5 });
	assert.deepEqual(
		id3Frames(head).frames.map(({ content }) => latin(content)),
		["me@x\0\xff\0\0\0\x07", "other@y\0\x01\0\0\0\x02"],
	);
});
it("takes the stars away that are shown, in whichever frame they are", () => {
	const old = tagged(3, [["POPM", "a@x\0\0\0\0\0\0"], ["POPM", "b@y\0\xff\0\0\0\0"]]); // biome-ignore format: a list
	const { head } = changedSongHead(joined(old, SOUND), { rating: 0 });
	assert.ok(!readSongTags(joined(head, SOUND)).fields.rating);
});
it("leaves a title out that was emptied, whatever the file is called", () => {
	const { head } = changedSongHead(SOUND, { missing: { title: "file name" }, title: "" });
	assert.equal(readSongTags(joined(head, SOUND)).fields.title, undefined);
});
it("replaces the picture that is shown and keeps the others", () => {
	const old = tagged(3, [["APIC", "\0image/png\0\x03\0front"], ["APIC", "\0image/png\0\x04\0back"]]); // biome-ignore format: a list
	const { head } = changedSongHead(joined(old, SOUND), { art: { type: "image/png", bytes: bytesOf("new") } });
	assert.deepEqual(
		id3Frames(head).frames.map(({ content }) => latin(content)),
		["\0image/png\0\x03\0new", "\0image/png\0\x04\0back"],
	);
});
it("fills in what is missing without touching what is there", () => {
	const old = tagged(3, [["TBPM", "\x0080"]]);
	const { head } = changedSongHead(joined(old, SOUND), { missing: { bpm: 142, key: "Am" } });
	const { bpm, key } = readSongTags(head).fields;
	assert.deepEqual({ bpm, key }, { bpm: "80", key: "Am" });
});
it("writes nothing over FLAC comments that are cut short", () => {
	const flac = bytesOf(`fLaC\0\0\0\x22${"\0".repeat(34)}\x84\0\0\x08\0\0\0\0\xff\xff\xff\x7f`);
	assert.deepEqual(readSongTags(flac).fields, {});
	assert.throws(() => changedSongHead(flac, { title: "x" }), /読めない部分/);
});
it("reads the stars and plays another player wrote", () => {
	const popm = tagged(3, [["POPM", "rating@winamp.com\0\xc4\0\0\0\x07"]]);
	assert.deepEqual(readSongTags(joined(popm, SOUND)).fields, { rating: 4, plays: 7 });
});
it("refuses a tag that says it is longer than the file", () => {
	assert.throws(() => changedSongHead(bytesOf("ID3\x03\0\0\0\0\x7f\x7fTIT2"), { title: "x" }), /壊れています/);
});
it("refuses a file it knows no head of", () => {
	assert.throws(() => changedSongHead(bytesOf("OggS...."), { title: "x" }), /書き込めません/);
});

const PNG = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
	"base64",
);
const probed = (path) =>
	JSON.parse(
		execFileSync("ffprobe", ["-v", "error", "-show_format", "-show_streams", "-of", "json", path], {
			encoding: "utf8",
		}),
	);
const soundOf = (path) =>
	execFileSync("ffmpeg", ["-v", "error", "-i", path, "-map", "0:a", "-c", "copy", "-f", "md5", "-"], {
		encoding: "utf8",
	});
/** Writes a second of tone as ffmpeg does, changes its tags, and answers what ffmpeg says of both files. */
function rewritten(name, options, changes) {
	const [from, to] = [join(folder, `old-${name}`), join(folder, `new-${name}`)];
	const tone = ["-f", "lavfi", "-i", "sine=frequency=440:duration=1"];
	execFileSync("ffmpeg", [
		"-v",
		"error",
		"-y",
		...tone,
		"-metadata",
		"title=Old",
		"-metadata",
		"composer=Someone",
		...options,
		from,
	]);
	const bytes = new Uint8Array(readFileSync(from));
	const { head } = changedSongHead(bytes, changes);
	writeFileSync(to, joined(head, bytes.subarray(readSongTags(bytes).length)));
	return { tags: probed(to).format.tags, same: soundOf(from) === soundOf(to), streams: probed(to).streams };
}
const CHANGES = {
	title: "夜明け",
	artist: "ホットミルク",
	albumArtist: "101 Studio",
	label: "Studio One",
	lyrics: "ワンゼロワン\n夜明けのうた",
	rating: 5,
	gain: -2.5,
	peak: 0.5,
	art: { type: "image/png", bytes: PNG },
};
for (const [name, options] of [
	["v23.mp3", ["-id3v2_version", "3"]],
	["v24.mp3", ["-id3v2_version", "4"]],
	["song.flac", []],
])
	it(`writes tags ffmpeg reads into ${name}, its sound unchanged`, { skip: !ffmpeg }, () => {
		const { tags, same, streams } = rewritten(name, options, CHANGES);
		const said = Object.fromEntries(Object.entries(tags).map(([key, value]) => [key.toLowerCase(), value]));
		assert.equal(said.title, "夜明け");
		assert.equal(said.artist, "ホットミルク");
		assert.equal(said.album_artist, "101 Studio");
		assert.equal(said.publisher || said.label, "Studio One");
		assert.equal(said["lyrics-jpn"] || said.lyrics, "ワンゼロワン\n夜明けのうた");
		assert.equal(said.composer, "Someone");
		assert.equal(said.replaygain_track_gain, "-2.50 dB");
		assert.equal(streams.filter((stream) => stream.codec_type === "video").length, 1, "one picture");
		assert.equal(same, true, "the sound");
	});
it("round-trips lyrics (USLT) and label (TPUB) in ID3 and FLAC", () => {
	const mp3 = changedSongHead(SOUND, {
		title: "One Love",
		label: "Island Records",
		lyrics: "One love, one heart\nLet's get together",
	});
	const mp3Fields = readSongTags(joined(mp3.head, SOUND)).fields;
	assert.equal(mp3Fields.label, "Island Records");
	assert.equal(mp3Fields.lyrics, "One love, one heart\nLet's get together");
	const cleared = changedSongHead(joined(mp3.head, SOUND), { lyrics: "" });
	assert.equal(readSongTags(joined(cleared.head, SOUND)).fields.lyrics, undefined);

	const flac = changedSongHead(bytesOf(`fLaC\x80\0\0\x22${"\0".repeat(34)}`), {
		title: "One Love",
		label: "Island Records",
		lyrics: "夜明けのメロディ\n2行目",
	});
	const flacFields = readSongTags(flac.head).fields;
	assert.equal(flacFields.label, "Island Records");
	assert.equal(flacFields.lyrics, "夜明けのメロディ\n2行目");
});
it("writes ReplayGain Album Gain and Apple Sound Check (iTunNORM) without touching user comments", () => {
	const mp3 = changedSongHead(SOUND, {
		comment: "User note",
		gain: -4.2,
		peak: 0.91,
		albumGain: -3.5,
		albumPeak: 0.95,
		soundCheck: { gain: -4.2, peak: 0.91 },
	});
	const f = readSongTags(joined(mp3.head, SOUND)).fields;
	assert.equal(f.comment, "User note");
	assert.equal(f.gain, -4.2);
	assert.equal(f.albumGain, -3.5);
	assert.equal(f.albumPeak, 0.95);
	const commFrames = id3Frames(mp3.head).frames.filter((frame) => frame.id === "COMM");
	assert.equal(commFrames.length, 2);
	assert.ok(latin(commFrames[1].content).includes("iTunNORM"));

	const flac = changedSongHead(bytesOf(`fLaC\x80\0\0\x22${"\0".repeat(34)}`), {
		gain: -4.2,
		peak: 0.91,
		albumGain: -3.5,
		albumPeak: 0.95,
	});
	const ff = readSongTags(flac.head).fields;
	assert.equal(ff.albumGain, -3.5);
	assert.equal(ff.albumPeak, 0.95);
});
it("agrees with the reader of the song list on a tag it wrote", () => {
	const { head } = changedSongHead(SOUND, { title: "夜明け", artist: "A", year: "1999", bpm: 80, key: "Am" });
	const { title, artist, year, bpm, key } = listedTags(joined(head, SOUND));
	assert.deepEqual(
		{ title, artist, year, bpm, key },
		{ title: "夜明け", artist: "A", year: "1999", bpm: 80, key: "Am" },
	);
});
/** A frame of 2.4 with its length written plainly, as iTunes once did. */
const plainFrame = (id, content) =>
	`${id}\0\0${String.fromCharCode(content.length >> 8, content.length & 255)}\0\0${content}`;
it("lists the title and artist of a tag with plain lengths, as the song's details do", () => {
	const picture = "\0image/png\0\x03\0" + "\x89\x01\xff".repeat(300);
	const text = plainFrame("APIC", picture) + plainFrame("TIT2", "\0Title") + plainFrame("TPE1", "\0Artist");
	const tag = bytesOf(`ID3\x04\0\0\0\0${String.fromCharCode(text.length >> 7, text.length & 127)}${text}`);
	assert.equal(readSongTags(joined(tag, SOUND)).fields.title, "Title");
	const { title, artist, art } = listedTags(joined(tag, SOUND));
	assert.deepEqual([title, artist, art.type, art.bytes.length], ["Title", "Artist", "image/png", 900]);
});
it("lists what a FLAC says of itself", () => {
	const { head } = changedSongHead(bytesOf(`fLaC\x80\0\0\x22${"\0".repeat(34)}`), { title: "夜明け", artist: "A" });
	const { title, artist } = listedTags(head);
	assert.deepEqual({ title, artist }, { title: "夜明け", artist: "A" });
});
// What the list showed of these before it shared the reader of the song's details.
for (const [what, bytes, wanted] of [
	["2.2 in Shift_JIS", () => tagged(2, [["TT2", "\0\x8e\x9f\x82\xcc"], ["TYE", "\x001984"]]), { title: "次の", year: "1984" }],
	["2.2 after a frame nobody knows", () => tagged(2, [["XYZ", "?"], ["TT2", "\0Title"]]), { title: "Title" }],
	["the letters of Windows", () => tagged(3, [["TIT2", "\0Wait\x85"]]), { title: "Wait…" }],
	["UTF-16 without a mark", () => tagged(3, [["TIT2", "\x01A\0b\0"]]), { title: "Ab" }],
	["words without a known encoding", () => tagged(3, [["TIT2", "\x09Title"]]), { title: "Title" }],
	["several artists", () => tagged(4, [["TPE1", "\0A\0B"]]), { artist: "A / B" }],
	["a genre by its number", () => tagged(3, [["TCON", "\0(16)"]]), { genre: "Reggae" }],
	["the second title, the first being empty", () => tagged(3, [["TIT2", "\0"], ["TIT2", "\0Two"]]), { title: "Two" }],
	["a comment that has a name, not iTunes' numbers", () => tagged(3, [
		["COMM", "\0engiTunNORM\0 00000A2B 00000C3D"], ["COMM", "\0engnote\0From 1967"]]), { comment: "From 1967" }],
	["a tag cut short", () => tagged(3, [["TIT2", "\0Title"]], 90).subarray(0, 60), { title: "Title" }],
	["the end of an old file where its head says nothing", () => {
		const old = new Uint8Array(128);
		old.set(bytesOf("TAG"));
		old.set(bytesOf("End"), 3);
		old.set(bytesOf("Artist"), 33);
		old.set(bytesOf("1967"), 93);
		return joined(tagged(3, [["TIT2", "\0Head"]]), old);
	}, { title: "Head", artist: "Artist", year: "1967" }],
	["a tag of a later form", () => tagged(5, [["TIT2", "\0Title"]]), {}],
]) // biome-ignore format: a table
	it(`lists as before: ${what}`, () => {
		const listed = Object.fromEntries(Object.entries(listedTags(bytes())).filter(([, value]) => value));
		assert.deepEqual(listed, wanted);
	});
for (const name of [
	"Björk",
	"Sigur Rós",
	"Sébastien Tellier",
	"Édith Piaf",
	"Mañana",
	"Ça va",
	"Céline à Paris",
	"Don’t Stop",
])
	it(`reads ${name}, written as Latin`, () => {
		const text = name.replace("’", "\x92");
		assert.equal(listedTags(tagged(3, [["TPE1", `\0${text}`]])).artist, name);
	});
// Shift_JIS whose bytes look most like Latin: katakana and kanji with a plain letter as their second byte.
for (const [name, bytes] of [
	["アイドル", "\x83A\x83C\x83h\x83\x8b"],
	["Aソ", "A\x83\\"],
	["痙", "\xe1z"],
	["DJ ｱｷﾗ", "DJ \xb1\xb7\xd7"],
	["地", "\x92n"],
])
	it(`still reads ${name}, written as Shift_JIS`, () => {
		assert.equal(listedTags(tagged(3, [["TPE1", `\0${bytes}`]])).artist, name);
	});
it("reads old and broken tags for the song list", () => {
	const shiftJis = String.fromCharCode(0x8e, 0x9f, 0x82, 0xcc);
	assert.equal(listedTags(tagged(2, [["TT2", `\0${shiftJis}`]])).title, "次の");
	const old = new Uint8Array(200);
	old.set(bytesOf("TAGHi"), 72);
	assert.equal(listedTags(old).title, "Hi");
	assert.equal(listedTags(bytesOf("ID3\x04\0\0\x7f\x7f\x7f\x7fTIT2")).title, undefined);
});
