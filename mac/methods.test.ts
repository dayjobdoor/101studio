// What the page calls on the Mac's side, where a method does more than pass its values on.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, it } from "node:test";

const folder = mkdtempSync(join(tmpdir(), "101-methods-"));
process.env.XDG_MUSIC_DIR = join(folder, "Music");
process.env.STUDIO101_TAGS = join(folder, "tags");
mkdirSync(join(folder, "Music"));
const { macMethods } = await import("./methods.ts");
const { saveUploadPiece, uploadedPath } = await import("./jobs.ts");
after(() => rmSync(folder, { recursive: true, force: true }));

const tag = (words: string) => Buffer.from(`ID3\x03\0\0\0\0\0${String.fromCharCode(words.length)}${words}`, "latin1");
const SOUND = Buffer.from("\xff\xfb the sound itself", "latin1");

it("writes a tag that was brought into a song, and keeps nothing of what was brought", async () => {
	const song = join(folder, "Music/song.mp3");
	writeFileSync(song, Buffer.concat([tag("old"), SOUND]));
	await saveUploadPiece("tags-1", 0, tag("a new one").toString("base64"));
	const { size } = await macMethods.songHead({ path: "song.mp3", size: 13 + SOUND.length, id: "tags-1" });
	assert.deepEqual(readFileSync(song), Buffer.concat([tag("a new one"), SOUND]));
	assert.equal(size, tag("a new one").length + SOUND.length);
	await assert.rejects(uploadedPath("tags-1"), /did not arrive/);
});
