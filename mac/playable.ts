// Resolves what a terminal or an agent names into something mpv can play: an address, a file or folder, or search words.
// Without a name, it is the bundled track.
import { readdir, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, resolve, sep } from "node:path";
import { pluginFile } from "@earendil-works/chord/plugins";
import { CONVERTED_EXTENSIONS } from "./jobs.ts";
import { type Target, webPlayable } from "./player.ts";
import { followPublicAddress } from "./score-fetch.ts";

const SOUNDS = new Set([".mp3", ".m4a", ".aac", ".wav", ".flac", ...CONVERTED_EXTENSIONS]);
const isSound = (name: string) => SOUNDS.has(extname(name).toLowerCase()) && !name.startsWith(".");
const called = (path: string) => basename(path, extname(path));

/** The real place of the deepest folder on the way to `path` that there is. */
async function deepestReal(path: string): Promise<string> {
	for (let at = path; ; at = dirname(at)) {
		const real = await realpath(at).catch(() => undefined);
		if (real !== undefined || dirname(at) === at) return real ?? at;
	}
}

/** The bundled track. Resolved on use, because only a loaded plugin knows its own folder. */
export const bundledTrack = (): Target => ({ at: pluginFile("assets/123.mp3"), name: "101 Studio Theme" });

/**
 * What `what` names: words, an address, or a file or folder (from `cwd`). With `within`, only files of that folder and
 * addresses of the open internet: agents may play music, but not probe the rest of the Mac or its network.
 */
export async function playableTargets(
	what: string,
	cwd = homedir(),
	within?: string,
	follow: (address: string) => Promise<string> = followPublicAddress,
): Promise<Target[]> {
	const text = what.trim();
	if (text === "") return [bundledTrack()];
	if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) {
		const target = webPlayable(text);
		return [within === undefined ? target : { ...target, at: await follow(target.at) }];
	}
	const path = resolve(isAbsolute(cwd) ? cwd : homedir(), text.replace(/^~(?=$|\/)/, homedir()));
	const isIn = (folder: string, inner: string) => (inner + sep).startsWith(folder + sep);
	const outside = new Error("only files in this Mac's Music folder, an address, or words to search");
	// The folder may not be there (a drive taken out): then nothing is within it, and words are still searched.
	const inside = within === undefined ? undefined : await realpath(within).catch(() => undefined);
	const isWithin = (inner: string) => within === undefined || (inside !== undefined && isIn(inside, inner));
	// Told before looking: whether something is there is not for an agent to know either.
	if (within !== undefined && /[/~]/.test(text) && !isIn(resolve(within), path) && !isWithin(path)) throw outside;
	const real = await realpath(path).catch(() => undefined);
	if (real === undefined) {
		// A link in the folder may lead out of it: there, too, nothing is told of what is missing.
		if (inside !== undefined && /[/~]/.test(text) && !isIn(inside, await deepestReal(path))) throw outside;
		// Search words, unless it clearly looks like a path.
		if (/^[~./]/.test(text)) throw new Error(`no such file: ${text}`);
		return [webPlayable(text)];
	}
	if (!isWithin(real)) throw outside;
	// An agent's words may happen to be a name in Music, where it did not look: with nothing to play there, they are searched.
	const isWords = within !== undefined && !/^[~./]|\//.test(text);
	if ((await stat(real)).isDirectory()) {
		const byName = new Intl.Collator("ja", { numeric: true });
		const names: string[] = [];
		for (const name of (await readdir(real)).filter(isSound).sort(byName.compare)) {
			if (names.length === 500) break;
			const file = inside === undefined ? undefined : await realpath(join(real, name)).catch(() => "");
			if (inside === undefined || isIn(inside, file ?? "")) names.push(name);
		}
		if (names.length === 0 && isWords) return [webPlayable(text)];
		if (names.length === 0) throw new Error(`no songs in ${text}`);
		return names.map((name) => ({ at: join(real, name), name: called(name) }));
	}
	if (!isSound(real) && isWords) return [webPlayable(text)];
	if (!isSound(real)) throw new Error(`not a sound file: ${text}`);
	return [{ at: real, name: called(real) }];
}
