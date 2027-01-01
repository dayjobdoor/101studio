// The Music folder: its songs are read, and nothing outside it, however the path is written or its links lead.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { MUSIC_PIECE } from "../contract.ts";
import { musicFolder, musicPiece, musicSongPath } from "./music-folder.ts";

let root: string;
let music: string;
const long = Buffer.alloc(MUSIC_PIECE + 5, 7);
before(async () => {
	root = await mkdtemp(join(tmpdir(), "dj-music-"));
	music = join(root, "Music");
	await mkdir(join(music, "リディム", "deep"), { recursive: true });
	await mkdir(join(root, "Music2"));
	await writeFile(join(music, "リディム", "2 b.mp3"), long);
	await writeFile(join(music, "リディム", "10 a.MP3"), "x");
	await writeFile(join(music, "リディム", "notes.txt"), "secret");
	await writeFile(join(music, "リディム", ".hidden.mp3"), "x");
	await writeFile(join(root, "outside.mp3"), "secret");
	await writeFile(join(root, "Music2", "near.mp3"), "secret");
	await symlink(join(root, "outside.mp3"), join(music, "way-out.mp3"));
	await symlink(root, join(music, "up"));
});
after(() => rm(root, { recursive: true }));

it("lists folders and songs, by number and name", async () => {
	assert.deepEqual((await musicFolder("", music)).dirs, ["リディム"]);
	const folder = await musicFolder("リディム", music);
	assert.deepEqual(
		folder.files.map((file) => file.name),
		["2 b.mp3", "10 a.MP3"],
	);
});

it("lists folders with a dot in their name, but not what is an app's own", async () => {
	const named = [
		"Dr. Dre",
		"Vol. 2",
		"R.E.M.",
		"N.W.A",
		"2024.05 live",
		"GarageBand.app",
		"Music Library.musiclibrary",
	];
	const shelf = join(root, "Shelf");
	for (const name of named) await mkdir(join(shelf, name), { recursive: true });
	assert.deepEqual((await musicFolder("", shelf)).dirs, ["2024.05 live", "Dr. Dre", "N.W.A", "R.E.M.", "Vol. 2"]);
});

it("gives the player and the tags sound files only", async () => {
	assert.match(await musicSongPath("リディム/2 b.mp3", music), /2 b\.mp3$/);
	for (const path of ["リディム/notes.txt", "リディム", "../outside.mp3"])
		await assert.rejects(musicSongPath(path, music), /no such folder or song/, path);
});

it("reads a song whole, in pieces", async () => {
	const one = await musicPiece("リディム/2 b.mp3", 0, music);
	const two = await musicPiece("リディム/2 b.mp3", MUSIC_PIECE, music);
	assert.equal(one.size, long.length);
	assert.ok(Buffer.concat([Buffer.from(one.base64, "base64"), Buffer.from(two.base64, "base64")]).equals(long));
	assert.equal((await musicPiece("リディム/2 b.mp3", 9e9, music)).base64, "");
});

it("reads only sound, only within Music", async () => {
	for (const path of [
		"../outside.mp3",
		"リディム/../../outside.mp3",
		"way-out.mp3",
		"up/outside.mp3",
		"../Music2/near.mp3",
		join(root, "outside.mp3"),
		"リディム/notes.txt",
		"リディム",
		"nothing.mp3",
		"a\0.mp3",
	])
		await assert.rejects(musicPiece(path, 0, music), /no such folder or song/, path);
	for (const path of ["..", "up", "../Music2", "/", "リディム/2 b.mp3"])
		await assert.rejects(musicFolder(path, music), /no such folder or song/, path);
});
