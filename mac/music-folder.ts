// Reads the Mac's music folder, and the folders a person chose outside it (`chosen-folders.ts`): lists folders and reads
// songs in pieces. Every path is resolved through its links first and must lie within its folder; only audio files are read.
import { open, readdir, realpath, stat } from "node:fs/promises";
import { extname, join, sep } from "node:path";
import type { Static } from "@earendil-works/pi-roam/v1";
import { invalid } from "@earendil-works/pi-roam/v1";
import { MUSIC_PIECE, type MusicFolder } from "../contract.ts";
import { messages } from "../messages.ts";
import { givenFolder } from "./chosen-folders.ts";
import { CONVERTED_EXTENSIONS, convertToFlac } from "./jobs.ts";
import { musicHome } from "./music-home.ts";
import { locate } from "./programs.ts";

const TYPES: Readonly<Record<string, string>> = {
	".mp3": "audio/mpeg",
	".m4a": "audio/mp4",
	".aac": "audio/aac",
	".wav": "audio/wav",
	".flac": "audio/flac",
	".ogg": "audio/ogg",
	".opus": "audio/ogg",
	".aif": "audio/aiff",
	".aiff": "audio/aiff",
};
const SONG_MAX = 400 * 1024 * 1024;
/** Folders that are an app's own: Finder shows each as one thing, and nobody keeps songs to play in them. */
const BUNDLES = new Set(
	".app .musiclibrary .band .logicx .photoslibrary .bundle .imovielibrary .tvlibrary .aplibrary .garageband".split(
		" ",
	),
);

const refused = () =>
	invalid("args", "dj: no such folder or song in Music", { message: messages.message("notInMusic") });

const outOfReach = () =>
	invalid("args", "dj: no such folder or song, or its drive is out", { message: messages.message("notOnDrive") });

/** A song's type, by its name; `undefined` for what isn't one here. With ffmpeg, more kinds of file are songs. */
const typeOf = (name: string, more: boolean): string | undefined => {
	const ext = extname(name).toLowerCase();
	return more && CONVERTED_EXTENSIONS.has(ext) ? "audio/flac" : TYPES[ext];
};

/** Whether a path lies in a folder chosen outside Music: `/`, that folder's id, and the names within. */
const isChosen = (path: string) => path.startsWith("/");

const refusalFor = (path: string) => (isChosen(path) ? outOfReach() : refused());

/** Where the folder is that `path` lies in, and the rest of the path within it. */
async function rootOf(path: string, music: string): Promise<{ root: string; rest: string }> {
	if (!isChosen(path)) {
		const root = await realpath(music).catch(() => {
			throw refused();
		});
		return { root, rest: path };
	}
	const [, id = "", ...names] = path.split("/");
	const root = await givenFolder(id);
	if (root === undefined) throw outOfReach();
	return { root, rest: names.join("/") };
}

/**
 * `path` where it really is: below Music ("" for Music itself), or in a folder a person chose. Refused outside of it,
 * wherever its links lead.
 */
async function resolveInMusic(path: string, music = musicHome()): Promise<string> {
	if (path.includes("\0")) throw refused();
	const { root, rest } = await rootOf(path, music);
	const real = await realpath(join(root, rest)).catch(() => {
		throw refusalFor(path);
	});
	if (real !== root && !real.startsWith(root + sep)) throw refusalFor(path);
	return real;
}

/** The folders and songs right in `path`, by name; hidden ones and apps' own bundles left out. A dot alone hides no folder. */
export async function musicFolder(path: string, music = musicHome()): Promise<Static<typeof MusicFolder>> {
	const dir = await resolveInMusic(path, music);
	const entries = await readdir(dir, { withFileTypes: true }).catch(() => {
		throw refusalFor(path);
	});
	const more = (await locate("ffmpeg")) !== undefined;
	const dirs: string[] = [];
	const files: { name: string; size: number; type: string }[] = [];
	for (const entry of entries) {
		if (entry.name.startsWith(".")) continue;
		if (entry.isDirectory()) {
			if (!BUNDLES.has(extname(entry.name).toLowerCase())) dirs.push(entry.name);
			continue;
		}
		const type = typeOf(entry.name, more);
		if (type === undefined || !entry.isFile()) continue;
		const size = (await stat(join(dir, entry.name)).catch(() => undefined))?.size ?? 0;
		if (size > 0 && size <= SONG_MAX) files.push({ name: entry.name, size, type });
	}
	const byName = new Intl.Collator("ja", { numeric: true });
	return { dirs: dirs.sort(byName.compare), files: files.sort((a, b) => byName.compare(a.name, b.name)) };
}

/** `MUSIC_PIECE` bytes of song `path` from `at`, as base64; `size` its whole length. */
export async function musicPiece(
	path: string,
	at: number,
	music = musicHome(),
): Promise<{ base64: string; size: number; type: string }> {
	const song = await resolveInMusic(path, music);
	const more = (await locate("ffmpeg")) !== undefined;
	const type = typeOf(song, more);
	if (type === undefined) throw refusalFor(path);
	const foreign = more && CONVERTED_EXTENSIONS.has(extname(song).toLowerCase());
	const file = foreign ? await convertToFlac(song) : song;
	const handle = await open(file, "r").catch(() => {
		throw refusalFor(path);
	});
	try {
		const { size } = await handle.stat();
		if (size > (foreign ? 3 * SONG_MAX : SONG_MAX)) throw refusalFor(path);
		const piece = Buffer.alloc(Math.max(0, Math.min(MUSIC_PIECE, size - at)));
		const { bytesRead } = await handle.read(piece, 0, piece.length, at);
		// A drive that went away in the middle: half a song is none.
		if (bytesRead < piece.length) throw outOfReach();
		return { base64: piece.subarray(0, bytesRead).toString("base64"), size, type };
	} finally {
		await handle.close();
	}
}

const TARGETS_MOST = 500;
/** The songs in folder `path` and the folders in it, where they really are, in their order: for the player beside the studio. */
export async function musicTargets(path: string, music = musicHome()): Promise<{ at: string; name: string }[]> {
	const targets: { at: string; name: string }[] = [];
	const waiting = [path];
	for (let next = waiting.shift(); next !== undefined && targets.length < TARGETS_MOST; next = waiting.shift()) {
		const { dirs, files } = await musicFolder(next, music);
		const dir = await resolveInMusic(next, music);
		targets.push(...files.map(({ name }) => ({ at: join(dir, name), name: name.replace(/\.[^.]+$/, "") })));
		waiting.unshift(...dirs.map((name) => (next === "" ? name : `${next}/${name}`)));
	}
	return targets.slice(0, TARGETS_MOST);
}

/** One song of Music where it really is, for the same player: a sound file, never a playlist or anything else. */
export async function musicSongPath(path: string, music = musicHome()): Promise<string> {
	const file = await resolveInMusic(path, music);
	if (typeOf(file, true) === undefined) throw refusalFor(path);
	return file;
}

/** The same for writing its tags: in Music only. A folder chosen elsewhere was chosen to be read. */
export async function taggedSongPath(path: string): Promise<string> {
	if (isChosen(path))
		throw invalid("args", "dj: tags are written into songs in Music only", {
			message: messages.message("tagsInMusicOnly"),
		});
	return musicSongPath(path);
}
