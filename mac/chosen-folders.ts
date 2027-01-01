// Folders outside Music that a person let the studio read: a USB drive, a disk of songs. Only the Mac's own window for
// choosing a folder adds one, opened for a person's press. No agent has a tool for it, and a page can name a folder only by
// the id it gets here. What was chosen is allowed and nothing above it. The list is this file's own, for this person only.
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, sep } from "node:path";
import { invalid, type Static } from "@earendil-works/pi-roam/v1";
import type { GivenFolder } from "../contract.ts";
import { messages } from "../messages.ts";
import { musicHome } from "./music-home.ts";
import { type Run, run } from "./programs.ts";

const HOME = process.env.STUDIO101_HOME ?? join(homedir(), "Library/Application Support/101 Studio");
const LIST = join(HOME, "folders.json");
/** The Mac's window waits this long for the person. */
const CHOOSING = 15 * 60_000;
/** One question about it is answered after this long at most: a call that says nothing for minutes looks lost. */
const PATIENCE = 20_000;
/** A disk in the network that does not answer is away. */
const DISK_ANSWERS = 3_000;

type Folder = { readonly id: string; readonly path: string };
type Given = Static<typeof GivenFolder>;

/** The list as it is on the disk: Pi's studio and the one without Pi may both run, and share it. */
async function folders(): Promise<Folder[]> {
	const text = await readFile(LIST, "utf8").catch((error: NodeJS.ErrnoException) => {
		if (error.code === "ENOENT") return "[]";
		throw error;
	});
	const isFolder = (one: unknown): one is Folder => {
		const { id, path } = (one ?? {}) as Partial<Folder>;
		return typeof id === "string" && typeof path === "string" && id === idOf(path);
	};
	try {
		const list: unknown = JSON.parse(text);
		return Array.isArray(list) ? list.filter(isFolder).map(({ id, path }) => ({ id, path })) : [];
	} catch {
		// What can't be read allows nothing.
		return [];
	}
}

let last: Promise<unknown> = Promise.resolve();
/** Changes the list, one change after the other, and replaces the file whole. */
function change(edit: (list: Folder[]) => Folder[]): Promise<void> {
	const done = last.then(async () => {
		const next = edit(await folders());
		await mkdir(HOME, { recursive: true, mode: 0o700 });
		const draft = `${LIST}.${randomUUID()}`;
		try {
			await writeFile(draft, JSON.stringify(next), { mode: 0o600 });
			await rename(draft, LIST);
		} finally {
			await rm(draft, { force: true });
		}
	});
	last = done.catch(() => {});
	return done;
}

/** A folder's name for the page. The same folder has the same one again, so that playlists find its songs. */
const idOf = (path: string) => createHash("sha256").update(path).digest("hex").slice(0, 16);

const isIn = (folder: string, path: string) =>
	path === folder || path.startsWith(folder.endsWith(sep) ? folder : folder + sep);

/** Whether a folder is where it was. An empty folder may stand where a drive was pulled out: that is no drive. */
export async function isThere(path: string): Promise<boolean> {
	const look = async () => {
		if ((await realpath(path)) !== path || !(await stat(path)).isDirectory()) return false;
		const drive = /^\/Volumes\/[^/]+/.exec(path)?.[0];
		return drive === undefined || (await stat(drive)).dev !== (await stat("/Volumes")).dev;
	};
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<boolean>((resolve) => {
		timer = setTimeout(() => resolve(false), DISK_ANSWERS);
	});
	return Promise.race([look().catch(() => false), late]).finally(() => clearTimeout(timer));
}

const shown = (path: string) => (isIn(homedir(), path) ? `~${path.slice(homedir().length)}` : path);
const toldOf = async ({ id, path }: Folder): Promise<Given> => ({
	id,
	name: basename(path),
	path: shown(path),
	here: await isThere(path),
});

/** The folders a person chose, for the page to show. */
export const givenFolders = async (): Promise<Given[]> => Promise.all((await folders()).map(toldOf));

/** Where the folder with this id is; `undefined` when nobody allowed it, or it was taken back, or its drive is out. */
export async function givenFolder(id: string): Promise<string | undefined> {
	const path = (await folders()).find((one) => one.id === id)?.path;
	return path !== undefined && (await isThere(path)) ? path : undefined;
}

/** Takes a folder back: from then on nothing in it is read. */
export async function takeFolderBack(id: string): Promise<Given[]> {
	await change((list) => list.filter((one) => one.id !== id));
	return givenFolders();
}

const refusal = (english: string, key: "folderTooWide" | "folderLocked" | "noWindow") =>
	invalid("args", `dj: ${english}`, { message: messages.message(key) });

/**
 * Allows the folder a person chose at `chosen`. Answers how the page names it: below Music as everything there is, else
 * `/id`, or `/id/…` when it lies in a folder that is allowed already.
 */
export async function allowFolder(chosen: string, music = musicHome()): Promise<{ at: string; name: string }> {
	const path = await realpath(chosen);
	if (!(await stat(path)).isDirectory()) throw new Error("no folder");
	// The whole Mac, all drives at once, or all that a person has.
	if (isIn(path, await realpath(homedir())) || path === "/Volumes")
		throw refusal("that folder holds more than songs", "folderTooWide");
	// macOS asks the person once before a program reads a drive or the desktop: now, not at the first song.
	await readdir(path).catch(() => {
		throw refusal("macOS did not let the studio read it", "folderLocked");
	});
	const name = basename(path);
	const home = await realpath(music).catch(() => undefined);
	if (home !== undefined && isIn(home, path)) return { at: path.slice(home.length + 1), name };
	const within = (await folders()).find((one) => isIn(one.path, path));
	if (within !== undefined) return { at: `/${within.id}${path.slice(within.path.length)}`, name };
	await change((list) => [...list, { id: idOf(path), path }]);
	return { at: `/${idOf(path)}`, name };
}

/** Asks with the Mac's own window; a cancel is an empty answer. The words come as an argument, never into the script. */
const ASK = `on run argv
	activate
	try
		return POSIX path of (choose folder with prompt (item 1 of argv))
	on error number -128
		return ""
	end try
end run`;
const PROMPT = {
	ja: "曲の入ったフォルダを選んでください。中のフォルダの曲も使えます。",
	en: "Choose a folder of songs. The folders in it come along.",
};
const askTheMac = (words: string): Run =>
	run(process.env.STUDIO101_CHOOSER ?? "/usr/bin/osascript", ["-e", ASK, words], { timeoutMs: CHOOSING });

type Choice = { state: "open" } | { state: "none" } | { state: "done"; folder: { at: string; name: string } };
let asking: { readonly run: Run; readonly answer: Promise<Choice> } | undefined;

/**
 * The Mac's window for choosing a folder. "open" opens it (one that is still open is closed: its page may be gone), "wait"
 * asks how it stands, "stop" closes it.
 */
export async function chooseFolder(ask: "open" | "wait" | "stop", language: "ja" | "en"): Promise<Choice> {
	if (ask !== "wait") {
		asking?.run.stop();
		asking = undefined;
	}
	if (ask === "open") {
		const going = askTheMac(PROMPT[language]);
		const answer = going.done.then(
			async ({ stdout }): Promise<Choice> => {
				const path = stdout.replace(/\n$/, "");
				return path === "" ? { state: "none" } : { state: "done", folder: await allowFolder(path) };
			},
			(error: Error): Choice => {
				if (/^(stopped|took too long)$/.test(error.message)) return { state: "none" };
				throw refusal(error.message, "noWindow");
			},
		);
		answer.catch(() => {}); // Told to whoever waits for it.
		asking = { run: going, answer };
	}
	if (asking === undefined) return { state: "none" };
	const mine = asking;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<Choice>((resolve) => {
		timer = setTimeout(() => resolve({ state: "open" }), PATIENCE);
	});
	try {
		const now = await Promise.race([mine.answer, late]);
		if (now.state !== "open" && asking === mine) asking = undefined;
		return now;
	} catch (error) {
		if (asking === mine) asking = undefined;
		throw error;
	} finally {
		clearTimeout(timer);
	}
}
