// MIDI controllers and audio devices. The plugin's own small Swift program (`gear.swift`) speaks to CoreMIDI and
// CoreAudio; it is built here from that source once, with the Mac's command line tools, and runs while a page asks. Pages
// wait for what is new with `wait`; only the page used last gets what a controller plays.
import { type ChildProcess, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { access, mkdir, readFile, rename } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { pluginFile } from "@earendil-works/chord/plugins";
import { plainText, run } from "../programs.ts";

const HOME = process.env.STUDIO101_GEAR ?? join(homedir(), "Library/Application Support/101 Studio/gear");

export type Port = { readonly id: string; readonly name: string };
export type Device = {
	readonly id: string;
	readonly name: string;
	readonly kind: string;
	readonly ins: number;
	readonly outs: number;
	readonly rate: number;
	readonly rates: readonly number[];
	readonly maker: string;
	/** What the driver calls each channel, "" where it says nothing. */
	readonly inNames: readonly string[];
	readonly outNames: readonly string[];
};
export type GearState = {
	readonly status: "off" | "building" | "on" | "missing" | "failed";
	readonly words: string;
	readonly inputs: readonly Port[];
	readonly outputs: readonly Port[];
	readonly devices: readonly Device[];
	readonly output: string;
	readonly input: string;
};
/** A MIDI message: the port it came from, its bytes, and when it came (Unix ms). */
export type Played = { readonly port: string; readonly bytes: number[]; readonly at: number };

export type Order =
	| { readonly do: "send"; readonly id: string; readonly bytes: readonly number[] }
	| { readonly do: "output" | "input"; readonly id: string }
	| { readonly do: "rate"; readonly id: string; readonly rate: number }
	/** Tells the controls of the device `id` and their changes from now on, "" of none. */
	| { readonly do: "mixer"; readonly id: string }
	| { readonly do: "set"; readonly id: string; readonly control: string; readonly value: number }
	/** Reads control records on the input `id`, each deck's on two channels from `first`; none stops it. */
	| {
			readonly do: "records";
			readonly id: string;
			readonly decks: readonly { readonly deck: "A" | "B"; readonly first: number }[];
	  };
/** A record's movement over `over` seconds: its speed and level. `place` (-1) and `record` ("") are not read: the contract has them. */
export type Turned = {
	readonly deck: string;
	readonly speed: number;
	readonly over: number;
	readonly place: number;
	readonly level: number;
	readonly record: string;
	readonly at: number;
};

const there = (path: string) =>
	access(path).then(
		() => true,
		() => false,
	);

/** Builds the program unless this version of it is there already; answers its path. */
async function program(from: string, building: () => void): Promise<string> {
	const source = await readFile(from);
	const path = join(HOME, `101-gear-${createHash("sha256").update(source).digest("hex").slice(0, 16)}`);
	if (await there(path)) return path;
	// Without the tools, /usr/bin/swiftc opens an installer window: ask first.
	const tools = await run("/usr/bin/xcode-select", ["-p"], { timeoutMs: 10_000 }).done.catch(() => undefined);
	if (tools === undefined) throw new Error("no tools");
	building();
	await mkdir(HOME, { recursive: true });
	const half = `${path}.${process.pid}`;
	await run("/usr/bin/swiftc", ["-O", from, "-o", half], { timeoutMs: 180_000 }).done;
	await rename(half, path);
	return path;
}

type Page = {
	looked: number;
	seen: number;
	played: Played[];
	turned: Turned[];
	wake: (() => void) | undefined;
};

/** The most messages kept for a page that does not fetch them; the oldest go first. */
const KEPT = 2_000;
const GONE = 60_000;

export class Gear {
	#child: ChildProcess | undefined;
	#starting: Promise<void> | undefined;
	#state: GearState = {
		status: "off",
		words: "",
		inputs: [],
		outputs: [],
		devices: [],
		output: "",
		input: "",
	};
	#version = 1;
	#pages = new Map<string, Page>();
	#idle: NodeJS.Timeout | undefined;
	#listener: ((said: Record<string, unknown>) => void) | undefined;
	readonly #source: () => string;
	readonly #patience: number;

	/** `source` says where `gear.swift` is; a loaded plugin learns its own folder only then. */
	constructor(source: () => string, patience = 20_000) {
		this.#source = source;
		this.#patience = patience;
	}

	#set(changes: Partial<GearState>): void {
		this.#state = { ...this.#state, ...changes };
		this.#version++;
		for (const page of this.#pages.values()) page.wake?.();
	}

	#start(): void {
		if (this.#child !== undefined || this.#starting !== undefined || process.platform !== "darwin") return;
		this.#starting = (async () => {
			const path = await program(this.#source(), () => this.#set({ status: "building", words: "" }));
			const child = spawn(path, [], { stdio: ["pipe", "pipe", "ignore"] });
			this.#child = child;
			child.stdin?.on("error", () => {});
			child.once("error", () => {});
			child.once("exit", () => {
				if (this.#child !== child) return;
				this.#child = undefined;
				this.#set({ status: "off", inputs: [], outputs: [] });
			});
			createInterface({ input: child.stdout as NodeJS.ReadableStream }).on("line", (line) => this.#heard(line));
			if (this.#state.status !== "failed") this.#set({ status: "on", words: "" });
		})()
			.catch((error: unknown) => {
				const why = error instanceof Error ? error.message : String(error);
				this.#set({ status: why === "no tools" ? "missing" : "failed", words: plainText(why).slice(0, 300) });
			})
			.finally(() => {
				// A failed start is tried again a little later, not at every wait.
				setTimeout(
					() => {
						this.#starting = undefined;
					},
					this.#child === undefined ? 30_000 : 0,
				).unref();
			});
	}

	#heard(line: string): void {
		let said: Record<string, unknown>;
		try {
			said = JSON.parse(line) as Record<string, unknown>;
		} catch {
			return;
		}
		if (said.t === "midi") {
			const page = this.#front();
			if (page === undefined) return;
			page.played.push({ port: String(said.p), bytes: said.d as number[], at: Number(said.at) });
			if (page.played.length > KEPT) page.played.splice(0, page.played.length - KEPT);
			page.wake?.();
		} else if (said.t === "record") {
			const page = this.#front();
			if (page === undefined) return;
			page.turned.push({
				deck: String(said.d),
				speed: Number(said.s),
				over: Number(said.w),
				place: -1,
				level: Number(said.l),
				record: "",
				at: Number(said.at),
			});
			if (page.turned.length > 200) page.turned.splice(0, page.turned.length - 200);
			page.wake?.();
		} else if (said.t === "mixer" || said.t === "level") this.#listener?.(said);
		else if (said.t === "ports") this.#set({ inputs: named(said.in), outputs: named(said.out) });
		else if (said.t === "audio")
			this.#set({
				devices: (said.devices as Device[]).map((one) => ({
					...one,
					name: plainText(one.name),
					maker: plainText(one.maker ?? ""),
					inNames: (one.inNames ?? []).map((name) => plainText(name).slice(0, 60)),
					outNames: (one.outNames ?? []).map((name) => plainText(name).slice(0, 60)),
				})),
				output: String(said.output),
				input: String(said.input),
			});
		else if (said.t === "problem") {
			const words = String(said.words).slice(0, 300);
			// Without CoreMIDI nothing can be connected: the server outlived the person's login.
			this.#set(words.startsWith("CoreMIDI") ? { status: "failed", words } : { words });
		}
	}

	/** The page a controller plays: of those that still ask, the one used last. */
	#front(): Page | undefined {
		return [...this.#pages.values()]
			.filter(({ seen, wake }) => wake !== undefined || Date.now() - seen < 5_000)
			.sort((a, b) => b.looked - a.looked)[0];
	}

	/** What is new for `id`: messages played, and the state when it is newer than `state`. Waits for something to tell. */
	async wait(
		id: string,
		{ looked, state }: { looked: number; state: number },
	): Promise<{ state: number; now: GearState | undefined; played: Played[]; turned: Turned[] }> {
		const page = this.#pages.get(id) ?? { looked, seen: 0, played: [], turned: [], wake: undefined };
		page.looked = Math.max(page.looked, looked);
		page.seen = Date.now();
		this.#pages.set(id, page);
		for (const [other, { seen, wake }] of this.#pages)
			if (wake === undefined && Date.now() - seen > GONE) this.#pages.delete(other);
		this.#start();
		clearTimeout(this.#idle);
		page.wake?.();
		if (page.played.length === 0 && page.turned.length === 0 && state === this.#version)
			await new Promise<void>((resolve) => {
				// A later wait of the same page may have put its own here: only this one's is taken away.
				const wake = () => {
					clearTimeout(timer);
					if (page.wake === wake) page.wake = undefined;
					resolve();
				};
				const timer = setTimeout(wake, this.#patience);
				page.wake = wake;
			});
		page.seen = Date.now();
		clearTimeout(this.#idle);
		this.#idle = setTimeout(() => this.stop(), GONE);
		this.#idle.unref();
		return {
			state: this.#version,
			now: state === this.#version ? undefined : this.#state,
			played: page.played.splice(0),
			turned: page.turned.splice(0),
		};
	}

	/** Who hears of a device's controls. */
	listen(listener: ((said: Record<string, unknown>) => void) | undefined): void {
		this.#listener = listener;
	}
	get runs(): boolean {
		return this.#child !== undefined;
	}
	device(id: string): Device | undefined {
		return this.#state.devices.find((one) => one.id === id);
	}

	order(orders: readonly Order[]): void {
		if (this.#child === undefined) throw new Error("the controllers' program does not run");
		for (const order of orders) this.#child.stdin?.write(`${JSON.stringify(order)}\n`);
	}

	stop(): void {
		clearTimeout(this.#idle);
		const child = this.#child;
		this.#child = undefined;
		child?.kill();
		if (child !== undefined) this.#set({ status: "off", inputs: [], outputs: [] });
	}
}
const named = (rows: unknown): Port[] =>
	(rows as Port[]).map(({ id, name }) => ({ id, name: plainText(name).slice(0, 200) }));

const KEY = Symbol.for("hotmilk.dj.gear");
const kept = globalThis as unknown as Record<symbol, Gear | undefined>;
// Once for the process, however often newer code takes over: at its end the one that is there then is stopped.
if (!(KEY in kept)) process.once("exit", () => kept[KEY]?.stop());
kept[KEY]?.stop();
kept[KEY] = new Gear(() => pluginFile("mac/gear/gear.swift"));
export const gear = (): Gear => kept[KEY] as Gear;
