// Passes requests from outside (a terminal, an agent) to the studio's open page and returns its answers. The page polls
// for requests, performs them, and reports what it plays. Everything is kept in memory only. With several pages open, the
// one that plays is asked, else the one viewed last.
import type { JsonValue } from "@earendil-works/pi-roam/v1";
import { NOT_OPEN } from "./tool-list.ts";

export type Ask = { readonly id: number; readonly action: string; readonly args: string };
export type Done = { readonly id: number; readonly ok: boolean; readonly value: string };
type Page = {
	seen: number;
	looked: number;
	playing: boolean;
	report: string;
	asks: Ask[];
	wake: (() => void) | undefined;
};

const GONE = 40_000;

export class Hub {
	#pages = new Map<string, Page>();
	#waiting = new Map<number, { resolve: (value: JsonValue) => void; reject: (error: Error) => void }>();
	#ids = 0;
	#requests: { at: number; text: string }[] = [];
	readonly #patience: number;

	constructor(patience = 20_000) {
		this.#patience = patience;
	}

	/** Called by a page with its state and the results of earlier requests. Returns new requests; with `wait`, waits for one. */
	async sync(
		id: string,
		{
			playing,
			shown,
			report,
			done,
			wait,
		}: { playing: boolean; shown: boolean; report: string; done: Done[]; wait: boolean },
	): Promise<Ask[]> {
		const now = Date.now();
		const page = this.#pages.get(id) ?? { seen: 0, looked: 0, playing, report, asks: [], wake: undefined };
		Object.assign(page, { seen: now, playing, report, ...(shown ? { looked: now } : {}) });
		this.#pages.set(id, page);
		for (const [other, { seen }] of this.#pages) if (now - seen > 10 * GONE) this.#pages.delete(other);
		for (const { id: ask, ok, value } of done) {
			const waiting = this.#waiting.get(ask);
			this.#waiting.delete(ask);
			if (ok) waiting?.resolve(JSON.parse(value) as JsonValue);
			else waiting?.reject(new Error(value));
		}
		if (wait && page.asks.length === 0) {
			page.wake?.();
			await new Promise<void>((resolve) => {
				const timer = setTimeout(resolve, this.#patience);
				page.wake = () => {
					clearTimeout(timer);
					resolve();
				};
			});
			page.seen = Date.now();
		}
		return page.asks.splice(0);
	}

	#chosen(): Page | undefined {
		const live = [...this.#pages.values()].filter(({ seen }) => Date.now() - seen < GONE);
		return live.sort((a, b) => Number(b.playing) - Number(a.playing) || b.looked - a.looked)[0];
	}

	/** What the chosen page plays; `null` when none is open. */
	get report(): JsonValue {
		const page = this.#chosen();
		return page === undefined ? null : (JSON.parse(page.report) as JsonValue);
	}

	/** Asks the open page to perform `action` and returns its answer. */
	ask(action: string, args: JsonValue, timeoutMs = 30_000): Promise<JsonValue> {
		const page = this.#chosen();
		if (page === undefined) return Promise.reject(new Error(`${NOT_OPEN}: open 101 Studio first`));
		const id = ++this.#ids;
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				this.#waiting.delete(id);
				reject(new Error("the studio's page did not answer"));
			}, timeoutMs);
			const end =
				<T>(then: (value: T) => void) =>
				(value: T) => {
					clearTimeout(timer);
					then(value);
				};
			this.#waiting.set(id, { resolve: end(resolve), reject: end(reject) });
			page.asks.push({ id, action, args: JSON.stringify(args) });
			page.wake?.();
		});
	}

	/** Stores a person's request from the studio until an agent takes it. */
	leaveRequest(text: string): number {
		this.#requests = [...this.#requests, { at: Date.now(), text }].slice(-20);
		return this.#requests.length;
	}
	takeRequests(): { at: number; text: string }[] {
		return this.#requests.splice(0);
	}
	get requestCount(): number {
		return this.#requests.length;
	}
}

const KEY = Symbol.for("hotmilk.dj.hub");
const kept = globalThis as unknown as Record<symbol, Hub | undefined>;
kept[KEY] = new Hub();
export const hub = (): Hub => kept[KEY] as Hub;
