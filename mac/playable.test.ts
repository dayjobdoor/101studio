// What an agent may play: when the Music folder is not there (a drive that was taken out, a folder that was renamed), and
// when its words are a name in it.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { playableTargets } from "./playable.ts";

let folder = "";
let gone = "";
before(async () => {
	folder = await mkdtemp(join(tmpdir(), "101-playable-"));
	gone = join(folder, "Music");
	await writeFile(join(folder, "there.mp3"), "x");
});
after(() => rm(folder, { recursive: true, force: true }));
const asItIs = async (address: string) => address;

it("searches an agent's words without a Music folder", async () => {
	assert.equal((await playableTargets("king tubby", gone, gone, asItIs))[0]?.at, "ytdl://ytsearch1:king tubby");
});

it("plays an agent nothing beside a Music folder that is not there", async () => {
	for (const what of ["..", "../there.mp3", join(folder, "there.mp3")])
		await assert.rejects(playableTargets(what, gone, gone, asItIs), /only files in/, what);
});

it("searches an agent's words that are also the name of a folder without songs, or of another file, in Music", async () => {
	const music = join(folder, "Shelf");
	await mkdir(join(music, "Jazz", "Kind of Blue"), { recursive: true });
	await mkdir(join(music, "Dub"));
	await writeFile(join(music, "Dub", "one.mp3"), "x");
	await writeFile(join(music, "notes"), "x");
	const at = async (what: string) => (await playableTargets(what, music, music, asItIs)).map((one) => one.at);
	assert.deepEqual(await at("Jazz"), ["ytdl://ytsearch1:Jazz"]);
	assert.deepEqual(await at("notes"), ["ytdl://ytsearch1:notes"]);
	assert.match((await at("Dub"))[0] ?? "", /Shelf\/Dub\/one\.mp3$/);
	await assert.rejects(at("./Jazz"), /no songs in/, "written as a path");
	await assert.rejects(playableTargets("Jazz", music), /no songs in/, "a person's own terminal");
});
