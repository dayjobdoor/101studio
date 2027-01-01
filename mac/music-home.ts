// Where this person's music lives. The XDG user directories say so on many machines; else it is Music in the home folder.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";

type Env = Readonly<Record<string, string | undefined>>;

/** `XDG_MUSIC_DIR` in user-dirs.dirs: a quoted path, from `$HOME` or absolute. */
function fromUserDirs(text: string, home: string): string | undefined {
	const value = /^\s*XDG_MUSIC_DIR\s*=\s*"([^"\n]*)"/m.exec(text)?.[1]?.replace(/^\$HOME(?=\/|$)/, home);
	return value !== undefined && isAbsolute(value) ? value : undefined;
}

/**
 * The music folder: `XDG_MUSIC_DIR` (or `XDG_MUSIC`) of the environment, else of the XDG user directories' file, which
 * holds for an app that was not started from a terminal, else `~/Music`. The home folder itself is what XDG calls "none".
 */
export function musicHome(env: Env = process.env, home = homedir()): string {
	const file = join(env.XDG_CONFIG_HOME || join(home, ".config"), "user-dirs.dirs");
	let listed: string | undefined;
	try {
		listed = fromUserDirs(readFileSync(file, "utf8"), home);
	} catch {}
	for (const named of [env.XDG_MUSIC_DIR, env.XDG_MUSIC, listed]) {
		const path = named?.replace(/^(~|\$HOME)(?=\/|$)/, home).replace(/(?<=.)\/+$/, "");
		if (path && isAbsolute(path) && path !== home && path !== "/") return path;
	}
	return join(home, "Music");
}
