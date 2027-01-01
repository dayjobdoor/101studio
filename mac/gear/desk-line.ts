// What the desks of makers have in common: a line that opens at the first question, opens anew when it broke and closes
// when nobody asks, what is known of the mixer behind it, and the check every change goes through. A desk of a maker
// says how to open its line (`Line`) and keeps what it heard on a `Board`.

import { connect, type Socket } from "node:net";
import { plainText, run } from "../programs.ts";
import { type Control, type Desk, type DeskNow, MOST_CONTROLS, MOST_STRIPS, type Strip } from "./desks.ts";

export type Mix = { readonly id: string; readonly name: string };
/** Told the value of a control or meter, or that it is not known any more. */
export type Tell = (id: string, value: number | undefined) => void;
/** One line to a maker's program or device. It never opens itself again: one that is `over` is followed by a new one. */
export interface Line {
	readonly status: DeskNow["status"];
	readonly words: string;
	readonly name: string;
	readonly board: { readonly revision: number; follow(tell: Tell): void };
	/** Nothing comes of it any more. It is opened anew after `pause` ms, or the desk's own time. */
	readonly over: boolean;
	readonly pause?: number;
	mixes(): readonly Mix[];
	strips(mix: string): readonly Strip[];
	/** `value` was checked: the control is on the mixer now, not locked, its value known, and `value` within its range. */
	write(id: string, value: number): void;
	close(): void;
}

export const LOCAL = "127.0.0.1";
/** Faders down there are off. Makers' programs have silence at -100, -128 or -144. */
export const SILENT = -100;

/** A name as the device has it, fit to be shown. */
export const named = (text: unknown): string => (typeof text === "string" ? plainText(text).slice(0, 60) : "");

type Param<Raw> = {
	readonly places: readonly string[];
	readonly read: (raws: readonly Raw[]) => number | undefined;
	readonly form: ((value: number) => Raw) | undefined;
};
type Spec<Raw> = Omit<Control, "choices" | "locked" | "name"> & {
	readonly name?: string;
	readonly choices?: readonly string[];
	readonly locked?: boolean;
	/** Where the maker keeps it, the first being the one that is read; the others are written along (the right side). */
	readonly at: readonly string[];
	readonly read: (raw: Raw) => number | undefined;
	/** What is written for a value. Without it the control is locked. */
	readonly form?: (value: number) => Raw;
};

/** What was heard of a mixer: the maker's raw values by place, and the controls and meters made of them. */
export class Board<Raw> {
	/** Grows when the strips may look different. */
	revision = 0;
	readonly #most: number;
	readonly #raws = new Map<string, Raw>();
	readonly #params = new Map<string, Param<Raw>>();
	/** Which params a place moves. */
	readonly #moves = new Map<string, Set<string>>();
	/** Places the strips were built from: a change there builds them anew. */
	readonly #looked = new Set<string>();
	/** Places the strips had no value of: the first one builds them anew. */
	readonly #missed = new Set<string>();
	#tell: Tell = () => {};

	constructor(most = 20_000) {
		this.#most = most;
	}

	follow(tell: Tell): void {
		this.#tell = tell;
	}

	/** Keeps what the maker said of `place`. */
	hear(place: string, raw: Raw): void {
		const was = this.#raws.get(place);
		if (was === raw) return;
		if (was === undefined && this.#raws.size >= this.#most) return;
		this.#raws.set(place, raw);
		if (this.#looked.has(place) || (was === undefined && this.#missed.delete(place))) this.revision++;
		for (const id of this.#moves.get(place) ?? []) this.#say(id);
	}

	/** What is at `place` now. The strips are built anew when it changes: this is for names, links and the like. */
	look(place: string): Raw | undefined {
		this.#looked.add(place);
		return this.#raws.get(place);
	}
	/** The same without following it. */
	peek(place: string): Raw | undefined {
		return this.#raws.get(place);
	}
	places(): IterableIterator<string> {
		return this.#raws.keys();
	}

	/** The control of `spec`, or nothing while its value is not known. */
	control(spec: Spec<Raw>): Control | undefined {
		const { at, read, form, name = "", choices = [], locked = false, ...rest } = spec;
		const there = at.filter((place) => this.#raws.has(place));
		if (there.length < at.length) for (const place of at) if (!this.#raws.has(place)) this.#missed.add(place);
		if (there[0] !== at[0] || at[0] === undefined) return undefined;
		if (read(this.#raws.get(at[0]) as Raw) === undefined) {
			// What is there now can't be read as this control. It may be later.
			this.#looked.add(at[0]);
			return undefined;
		}
		this.#follow(rest.id, { places: there, read: ([first]) => read(first as Raw), form: locked ? undefined : form });
		return { ...rest, name, choices, locked: locked || form === undefined };
	}

	/** A meter: the loudest of `places`. Answers its id, or "" when there is none. */
	meter(id: string, places: readonly string[], read: (raw: Raw) => number): string {
		const there = places.filter((place) => this.#raws.has(place));
		for (const place of places) if (!this.#raws.has(place)) this.#missed.add(place);
		if (there.length === 0) return "";
		this.#follow(id, { places: there, read: (raws) => Math.max(...raws.map(read)), form: undefined });
		return id;
	}

	#follow(id: string, param: Param<Raw>): void {
		this.#params.set(id, param);
		for (const place of param.places) {
			const moves = this.#moves.get(place) ?? new Set();
			this.#moves.set(place, moves.add(id));
		}
		this.#say(id);
	}
	#say(id: string): void {
		const param = this.#params.get(id);
		const raws = param?.places.flatMap((place) => {
			const raw = this.#raws.get(place);
			return raw === undefined ? [] : [raw];
		});
		const value = param === undefined || !raws?.length ? undefined : param.read(raws);
		const isKnown = value !== undefined && Number.isFinite(value);
		if (!isKnown) this.revision++;
		this.#tell(id, isKnown ? value : undefined);
	}

	/** The places and raw values that make the control `id` have `value`: none for one that can't be changed. */
	writes(id: string, value: number): readonly { readonly place: string; readonly raw: Raw }[] {
		const param = this.#params.get(id);
		if (param?.form === undefined) return [];
		const raw = param.form(value);
		return param.places.map((place) => ({ place, raw }));
	}
}

/** `value` as the control takes it, or nothing when it is not one of its values. */
export function settled(control: Control, value: number): number | undefined {
	if (control.locked || control.what === "phantom" || !Number.isFinite(value)) return undefined;
	if (control.kind === "slider") return Math.min(control.high, Math.max(control.low, value));
	const count = control.kind === "switch" ? 2 : control.choices.length;
	return Number.isInteger(value) && value >= 0 && value < count ? value : undefined;
}

type Held = { mix: string; revision: number; text: string; strips: readonly Strip[]; mixes: readonly Mix[] };

/**
 * The desk over the lines of `open`. Answers come from what is known; reading goes on by itself.
 * `again`: how long after a line ended the next one is opened. `idle`: how long it stays open without a question.
 */
export function lineDesk(open: (device: string) => Line, { again = 3_000, idle = 60_000 } = {}): Desk {
	let line: Line | undefined;
	let device = "";
	let endedAt = 0;
	/** What the last line ended with: said until the next one knows better. */
	let ended: Pick<DeskNow, "status" | "words"> | undefined;
	let timer: NodeJS.Timeout | undefined;
	let held: Held | undefined;
	// Versions go on from those of a server that ran before: a page may still have one of them.
	let version = Date.now();
	let stripsAt = version;
	let isNews = false;
	/** The version at which this line opened: what a page moved before it saw this one was meant for the last. */
	let openedAt = 0;
	const values = new Map<string, { value: number; at: number }>();

	const tell = (id: string, value: number | undefined): void => {
		if (value === undefined) values.delete(id);
		else if (values.get(id)?.value !== value) {
			values.set(id, { value, at: version + 1 });
			isNews = true;
		}
	};
	const drop = (): void => {
		const old = line;
		line = undefined;
		held = undefined;
		values.clear();
		old?.close();
	};
	const close = (): void => {
		clearTimeout(timer);
		ended = undefined;
		endedAt = 0;
		drop();
	};
	const look = (of: Line, mix: string): Held => {
		if (held?.mix === mix && held.revision === of.board.revision) return held;
		const revision = of.board.revision;
		const mixes = of.mixes().slice(0, 64);
		const isThere = mixes.some(({ id }) => id === mix);
		const strips = of
			.strips(isThere ? mix : "")
			.slice(0, MOST_STRIPS)
			.map((strip) => ({ ...strip, controls: strip.controls.slice(0, MOST_CONTROLS) }));
		const text = JSON.stringify([isThere ? mix : "", strips]);
		if (text !== held?.text) {
			stripsAt = version + 1;
			isNews = true;
		}
		held = { mix, revision, text, strips, mixes };
		return held;
	};

	return {
		close,
		sync: async ({ device: asked, mix, sends, since }) => {
			clearTimeout(timer);
			timer = setTimeout(close, idle);
			timer.unref();
			if (line !== undefined && device !== asked) close();
			if (line?.over) {
				ended = { status: line.status, words: line.words };
				endedAt = Date.now() + (line.pause ?? again) - again;
				drop();
			}
			if (line === undefined && Date.now() - endedAt >= again) {
				device = asked;
				line = open(asked);
				line.board.follow(tell);
				openedAt = ++version;
			}
			if (line?.status !== "on") {
				const own = line === undefined || line.status === "waiting" ? undefined : line;
				const { status, words } = own ?? ended ?? { status: "waiting", words: "" };
				return { status, words, name: "", version, mixes: [], mix: "", values: [] };
			}
			ended = undefined;
			// A change may still be for the mix that was shown before this question.
			const before = held;
			const now = look(line, mix);
			// The last value of a control is the one that counts; the steps before it were passed over.
			const isMeant = since >= openedAt && since <= version;
			for (const [id, value] of new Map(isMeant ? sends.map((one) => [one.id, one.value]) : [])) {
				const control = findControl(now.strips, id) ?? findControl(before?.strips ?? [], id);
				const right = control === undefined ? undefined : settled(control, value);
				if (right !== undefined && values.has(id)) line.write(id, right);
			}
			// A change that is known at once, such as a switch that links two channels.
			const shown = look(line, mix);
			if (isNews) version++;
			isNews = false;
			const isWhole = since < stripsAt || since > version;
			const isShown = new Set(
				shown.strips.flatMap(({ controls, meter }) => [...controls.map(({ id }) => id), meter]),
			);
			return {
				status: "on",
				words: line.words,
				name: line.name,
				version,
				mixes: shown.mixes,
				mix: shown.mixes.some(({ id }) => id === mix) ? mix : "",
				...(isWhole ? { strips: shown.strips } : {}),
				values: [...values].flatMap(([id, { value, at }]) =>
					(isWhole || at > since) && isShown.has(id) ? [{ id, value }] : [],
				),
			};
		},
	};
}
const findControl = (strips: readonly Strip[], id: string): Control | undefined => {
	for (const { controls } of strips) for (const control of controls) if (control.id === id) return control;
	return undefined;
};

/** Why a socket ended: "missing" when nobody listens there. */
export type Ended = { readonly status: "missing" | "waiting" | "asking" | "failed"; readonly words: string };

/** More than this waiting to be sent means the other side stopped reading. */
const BACKLOG = 512 * 1024;

/**
 * Whether who listens at `port` of this Mac is a program of this person, or a service of the Mac named `service`. The Mac
 * tells a person's program (`lsof`) only of that person's own; a service runs as root and is found by its name.
 */
export async function isOursOrTheMacs(port: number, service: RegExp): Promise<boolean> {
	const told = async (command: string, args: string[]) =>
		(await run(command, args, { timeoutMs: 5_000 }).done.catch(() => ({ stdout: "" }))).stdout;
	const ours = await told("/usr/sbin/lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"]);
	if (ours.trim() !== "") return true;
	const all = (await told("/bin/ps", ["-axo", "uid=,comm="])).split("\n");
	return all.some((line) => /^\s*0\s/.test(line) && service.test(line));
}

/** A TCP connection to a program on this Mac: nowhere else. `ended` is told once, unless it was closed from here. */
export class LocalSocket {
	readonly #socket: Socket;
	#over = false;
	readonly #ended: (why: Ended) => void;

	constructor(port: number, on: { open(): void; data(bytes: Buffer): void; ended(why: Ended): void }) {
		this.#ended = on.ended;
		const socket = connect({ port, host: LOCAL });
		this.#socket = socket;
		socket.setNoDelay(true);
		const timer = setTimeout(() => this.end({ status: "waiting", words: "" }), 5_000);
		timer.unref();
		socket.on("connect", () => {
			clearTimeout(timer);
			if (!this.#over) on.open();
		});
		socket.on("data", (bytes) => {
			if (this.#over) return;
			try {
				on.data(bytes);
			} catch (error) {
				// Whatever was sent, it must not take the studio along.
				this.end({ status: "failed", words: reason(error) });
			}
		});
		socket.on("error", (error: NodeJS.ErrnoException) =>
			this.end(
				error.code === "ECONNREFUSED"
					? { status: "missing", words: "" }
					: error.code === "ECONNRESET" || error.code === "EPIPE"
						? { status: "waiting", words: "" }
						: { status: "failed", words: reason(error) },
			),
		);
		socket.on("close", () => {
			clearTimeout(timer);
			this.end({ status: "waiting", words: "" });
		});
	}

	send(bytes: Buffer | string): void {
		if (this.#over) return;
		this.#socket.write(bytes);
		if (this.#socket.writableLength > BACKLOG) this.end({ status: "waiting", words: "" });
	}
	end(why: Ended): void {
		if (this.#over) return;
		this.close();
		this.#ended(why);
	}
	close(): void {
		this.#over = true;
		this.#socket.destroy();
	}
}
export const reason = (error: unknown): string =>
	plainText(error instanceof Error ? error.message : String(error)).slice(0, 300);

/** The level of a linear gain in dB, `SILENT` for none. */
export const decibels = (gain: number): number => (gain <= 0 ? SILENT : Math.max(SILENT, 20 * Math.log10(gain)));
export const linear = (db: number): number => (db <= SILENT ? 0 : 10 ** (db / 20));
