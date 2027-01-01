// The tokens a person has for the services that look songs up. They lie in a file of this Mac that only this person may
// read: the page's frame has no storage of its own, and a project is seen by everybody it is shared with, and by agents.
// The environment's `DISCOGS_TOKEN` and `AUDD_TOKEN` stand in where none was typed. No method gives a token back.
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const HOME = process.env.STUDIO101_HOME ?? join(homedir(), "Library/Application Support/101 Studio");
const FILE = join(HOME, "lookup-keys.json");
const ENVIRONMENT = { discogs: "DISCOGS_TOKEN", audd: "AUDD_TOKEN" } as const;
export type Service = keyof typeof ENVIRONMENT;
const SERVICES = Object.keys(ENVIRONMENT) as Service[];
/** Where a service's token is: typed in, in the environment, or nowhere. */
export type KeyPlace = "file" | "env" | "none";

/** Tokens go into headers and forms: letters, digits and signs of ASCII, without spaces. */
const clean = (token: unknown) =>
	typeof token === "string" && /^[\x21-\x7e]{1,200}$/.test(token.trim()) ? token.trim() : "";

async function kept(): Promise<Partial<Record<Service, string>>> {
	const text = await readFile(FILE, "utf8").catch((error: NodeJS.ErrnoException) => {
		if (error.code === "ENOENT") return "{}";
		throw error;
	});
	let all: Record<string, unknown> = {};
	try {
		all = (JSON.parse(text) ?? {}) as Record<string, unknown>;
	} catch {
		// What can't be read holds no token.
	}
	return Object.fromEntries(SERVICES.flatMap((name) => (clean(all[name]) ? [[name, clean(all[name])]] : [])));
}

/** The token to ask `service` with; empty when there is none. */
export const lookupKey = async (service: Service): Promise<string> =>
	(await kept())[service] ?? clean(process.env[ENVIRONMENT[service]]);

let last: Promise<unknown> = Promise.resolve();
/** Keeps the tokens of `changes`, an empty one takes the kept one away, and answers where each is now. */
export function lookupKeys(changes: Partial<Record<Service, string>> = {}): Promise<Record<Service, KeyPlace>> {
	const done = last.then(async () => {
		const keys = await kept();
		const changed = SERVICES.filter((name) => changes[name] !== undefined);
		for (const name of changed) {
			const token = clean(changes[name]);
			if (!token && changes[name]?.trim()) throw new Error("not a token");
			if (token) keys[name] = token;
			else delete keys[name];
		}
		if (changed.length) {
			await mkdir(HOME, { recursive: true, mode: 0o700 });
			const draft = `${FILE}.${randomUUID()}`;
			try {
				await writeFile(draft, JSON.stringify(keys), { mode: 0o600 });
				await rename(draft, FILE);
			} finally {
				await rm(draft, { force: true });
			}
		}
		const place = (name: Service): KeyPlace =>
			keys[name] ? "file" : clean(process.env[ENVIRONMENT[name]]) ? "env" : "none";
		return { discogs: place("discogs"), audd: place("audd") };
	});
	last = done.catch(() => {});
	return done;
}
