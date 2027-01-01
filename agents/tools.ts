// Implements the tools of `tool-list.ts`. Tools for the Mac's player run here; the others are passed through the hub to the
// open page (`studio/pi/remote-actions.js`).
import type { JsonValue } from "@earendil-works/pi-roam/v1";
import { musicHome } from "../mac/music-home.ts";
import { playableTargets } from "../mac/playable.ts";
import { type Player, type PlayerNow, player } from "../mac/player.ts";
import { stations } from "../mac/radio-stations.ts";
import { followPublicAddress } from "../mac/score-fetch.ts";
import { hub } from "./hub.ts";
import { type Field, SPECS } from "./tool-list.ts";

export type Tool = {
	readonly name: string;
	readonly description: string;
	readonly inputSchema: {
		type: "object";
		properties: Record<string, Field>;
		required: string[];
		additionalProperties: false;
	};
	/** Reads only. */
	readonly reads: boolean;
};
type Args = Record<string, unknown>;
type Work = (args: Args, cwd: string | undefined, within: string | undefined) => Promise<JsonValue>;

const text = (args: Args, name: string) => (typeof args[name] === "string" ? args[name].slice(0, 20_000) : "");
const number = (args: Args, name: string) => {
	const value = args[name];
	return typeof value === "number" && Number.isFinite(value) ? value : undefined;
};
const plainJson = (value: unknown) => JSON.parse(JSON.stringify(value)) as JsonValue;

/** The player's state without empty fields. */
function playing({ status, title, artist, station, live, position, duration, volume, queue, problem }: PlayerNow) {
	return {
		status,
		volume,
		...(title === "" ? {} : { title }),
		...(artist === "" ? {} : { artist }),
		...(station === "" ? {} : { station }),
		...(status === "playing" || status === "paused"
			? { seconds: Math.round(position), ...(live ? { live } : { of: Math.round(duration) }) }
			: {}),
		...(queue.length === 0 ? {} : { queue: queue.map(({ name, current }) => (current ? `▶ ${name}` : name)) }),
		...(problem === "" ? {} : { problem }),
	};
}

/** Waits until the requested song plays and returns the player's state; throws when it cannot be played. */
async function opened(on: () => Pick<Player, "now"> = player): Promise<JsonValue> {
	for (const end = Date.now() + 45_000; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 100))) {
		const { now } = on();
		if (now.status === "playing" || now.status === "paused") return playing(now);
		if (now.problem !== "") throw new Error(`mpv could not play it: ${now.problem}`);
	}
	throw new Error("it did not open within 45 seconds");
}

const WORK = new Map<string, Work>();
const work = (name: string, does: Work) => void WORK.set(name, does);

work("status", async () =>
	plainJson({ mac: playing(player().now), studio: hub().report, requests: hub().requestCount }),
);
work("play", async (args, cwd, within) => {
	const targets = await playableTargets(text(args, "what"), cwd, within);
	const add = args.add === true && player().now.status !== "idle";
	await player().play(targets, { add: args.add === true });
	return add ? { queued: targets.length === 1 ? (targets[0]?.name ?? "") : `${targets.length} songs` } : opened();
});
/** Plays a station of the directory. `by`: what it asks and plays with, which a test puts something else in the place of. */
export async function tuneIn(
	args: Args,
	_cwd: string | undefined,
	within: string | undefined,
	by: {
		find: (query: string) => ReturnType<typeof stations>;
		follow: (address: string) => Promise<string>;
		player: () => Pick<Player, "play" | "now">;
	} = { find: stations, follow: followPublicAddress, player },
): Promise<JsonValue> {
	const found = await by.find(text(args, "query"));
	if (found.length === 0) throw new Error("no working station fits");
	if (args.look === true) return plainJson({ stations: found });
	const station = found[Math.min(found.length, number(args, "pick") ?? 1) - 1];
	if (station === undefined) throw new Error("no such station");
	// The directory is anybody's to write in: an agent's station must lie on the open internet.
	const at = within === undefined ? station.url : await by.follow(station.url);
	await by.player().play([{ at, name: station.name }]);
	const now = await opened(by.player);
	return plainJson({ station, now, others: found.map(({ name }) => name).slice(0, 8) });
}
work("radio", tuneIn);
work("control", async (args) => {
	const action = ["pause", "resume", "toggle", "stop", "next", "back"].find((known) => known === args.action);
	if (action === undefined) throw new Error("unknown action");
	const done = await player().control(action as "pause");
	if (done && (action === "next" || action === "back")) return opened();
	if (done) await new Promise((resolve) => setTimeout(resolve, 120));
	return plainJson({ done, ...playing(player().now) });
});
work("volume", async (args) => {
	const level = number(args, "level");
	if (level === undefined) throw new Error("a volume from 0 to 130 is needed");
	await player().volume(level);
	return { volume: player().now.volume };
});
work("seek", async (args) => {
	const [to, by] = [number(args, "to"), number(args, "by")];
	if (to === undefined && by === undefined) throw new Error("`to` or `by` is needed");
	if (!(await player().seek(to ?? by ?? 0, to === undefined)))
		throw new Error("nothing here that can be moved within");
	return { done: true };
});
work("queue", async (args) => {
	await player().entry((number(args, "place") ?? 0) - 1, args.remove === true ? "remove" : "go");
	return args.remove === true ? { done: true } : opened();
});

work("requests", async () =>
	plainJson(
		hub()
			.takeRequests()
			.map(({ at, text: said }) => ({ at: new Date(at).toISOString(), text: said })),
	),
);

export const toolList = (): Tool[] =>
	SPECS.map(({ name, description, fields, reads = false }) => {
		const entries = Object.entries(fields);
		return {
			name,
			description,
			inputSchema: {
				type: "object",
				properties: Object.fromEntries(entries.map(([key, { optional: _, ...field }]) => [key, field])),
				required: entries.flatMap(([key, { optional }]) => (optional ? [] : [key])),
				additionalProperties: false,
			},
			reads,
		};
	});
const isWhole = (value: unknown) => typeof value === "number" && Number.isInteger(value);
/** What `field` takes, in words, when `value` is something else. Numbers out of range are drawn in by the tool itself. */
function misfit({ type, enum: words, items }: Field, value: unknown): string | undefined {
	if (words !== undefined) return words.includes(value as string) ? undefined : `one of ${words.join(", ")}`;
	if (type === "integer") return isWhole(value) ? undefined : "a whole number";
	if (type === "number") return typeof value === "number" && Number.isFinite(value) ? undefined : "a number";
	if (type === "array") {
		const fits = Array.isArray(value) && value.every((one) => items === undefined || typeof one === items.type);
		return fits ? undefined : `a list of ${items?.type ?? "value"}s`;
	}
	if (type === "object")
		return typeof value === "object" && value !== null && !Array.isArray(value) ? undefined : "an object";
	return typeof value === type ? undefined : type === "string" ? "a text" : "true or false";
}

export async function callTool(name: string, args: Args, cwd?: string, within?: string): Promise<JsonValue> {
	const known = SPECS.find((one) => one.name === name);
	if (known === undefined) throw new Error(`no tool "${name}"`);
	for (const key of Object.keys(args)) {
		if (!Object.hasOwn(known.fields, key)) throw new Error(`${name} takes no "${key}"`);
	}
	for (const [key, { optional }] of Object.entries(known.fields))
		if (optional !== true && args[key] === undefined) throw new Error(`${name} needs "${key}"`);
	for (const [key, value] of Object.entries(args)) {
		const field = known.fields[key];
		const wanted = field === undefined || value === undefined ? undefined : misfit(field, value);
		if (wanted !== undefined) throw new Error(`${name}: "${key}" must be ${wanted}`);
	}
	const does = WORK.get(name);
	if (does !== undefined) return does(args, cwd, within);
	return hub().ask(name, plainJson(args), known.page);
}

// A tool may take minutes (exporting a video). Each call returns quickly, and the caller polls with `toolWait`.
type Run = { readonly done: boolean; readonly ok: boolean; readonly value: string };
const runs = new Map<number, Promise<Run>>();
let ids = 0;
const PATIENCE = 8_000;
/** Starts a tool for an agent of Pi; answers as `toolWait` does. */
export function toolRun(name: string, args: string): Promise<Run & { run: number }> {
	const run = ++ids;
	const going = (async () => callTool(name, JSON.parse(args) as Args, musicHome(), musicHome()))().then(
		(value) => ({ done: true, ok: true, value: JSON.stringify(value ?? null) }),
		(error: unknown) => ({ done: true, ok: false, value: error instanceof Error ? error.message : String(error) }),
	);
	runs.set(run, going);
	return toolWait(run);
}
/** The state of run `run`, waiting briefly for it to end. A finished run is reported once. */
export async function toolWait(run: number): Promise<Run & { run: number }> {
	const going = runs.get(run);
	if (going === undefined)
		return { run, done: true, ok: false, value: "that call is gone: the studio's plugin was reloaded" };
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<Run>((resolve) => {
		timer = setTimeout(() => resolve({ done: false, ok: false, value: "" }), PATIENCE);
	});
	const now = await Promise.race([going, late]);
	clearTimeout(timer);
	if (now.done) runs.delete(run);
	return { run, ...now };
}
