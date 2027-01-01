// The mixers of MOTU's interfaces. Two families, two ways:
// - The AVB and Pro interfaces (1248, 16A, 828es, 8M, UltraLite AVB and so on) answer HTTP themselves, as MOTU's "AVB
//   Datastore API" (cdn-data.motu.com, "MOTU AVB Web API.pdf", version 0.0.0) has it. A person gives their address.
// - Those of CueMix 5 are reached through MOTU's program on this Mac (`desk-cuemix.ts`).
//
// Not in MOTU's document, but found on a 1248 by motu_server (docs/meters.md; MIT, Copyright (c) 2024 Chris Johnston): the
// levels at /meters, and that of a linked pair only the left channel's settings count ("2:0" and "2:1" in its capture).
import { lookup } from "node:dns/promises";
import { Agent, type IncomingMessage, request } from "node:http";
import { BlockList, isIPv4 } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { cueMixLine } from "./desk-cuemix.ts";
import {
	Board,
	decibels,
	type Ended,
	type Line,
	linear,
	lineDesk,
	type Mix,
	named,
	reason,
	SILENT,
} from "./desk-line.ts";
import type { Control, ControlWhat, Desk, DeskNow, Strip } from "./desks.ts";
import { gear } from "./gear.ts";

/** The whole of a 1248's datastore is about 300 KB. */
const ANSWER_MOST = 8 * 1024 * 1024;
const TEXT_MOST = 2_000;
/** The device answers a waiting question after 15 seconds at the latest. */
/** How long a change may wait to be sent. */
const STALE = 2_000;
const PATIENCE = 20_000;
const METERS_EVERY = 125;

// MARK: the address

const near = new BlockList();
for (const [net, bits] of [
	["10.0.0.0", 8],
	["127.0.0.0", 8],
	["169.254.0.0", 16],
	["172.16.0.0", 12],
	["192.168.0.0", 16],
] as const)
	near.addSubnet(net, bits, "ipv4");
/** Whether an address is this Mac or in the network it is in: nothing else is asked, whatever a person enters. */
export const isNearAddress = (address: string): boolean => isIPv4(address) && near.check(address, "ipv4");

type Place = { readonly host: string; readonly port: number; readonly path: string };
/** `192.168.1.20`, `my-1248.local`, either with a port, and the device's id behind it as MOTU's own pages write it. */
export function motuPlace(text: string): Place | undefined {
	const found = /^(?:http:\/\/)?([a-z0-9.-]{1,253}?)\.?(?::(\d{1,5}))?(\/[0-9a-z]{1,32})?\/?$/i.exec(text.trim());
	if (found === null) return undefined;
	const [, host = "", port = "80", path = ""] = found;
	const number = Number(port);
	// No other service of the network is spoken to by mistake.
	if (number !== 80 && (number < 1_024 || number > 65_535)) return undefined;
	const isName = /^(?:localhost|[a-z0-9-]+\.local)$/i.test(host);
	return isName || isNearAddress(host) ? { host, port: number, path } : undefined;
}
type Look = (host: string) => Promise<string>;
const lookHere: Look = async (host) => (await lookup(host, { family: 4 })).address;

// MARK: the datastore

type Raw = string | number;
const CHAN = "mix/chan/\\d+/";
const KEPT = new RegExp(
	`^(?:uid|ext/caps/(?:mixer|meters)|avb/\\w+/(?:entity_name|model_name|acquired_id|current_configuration|cfg/\\d+/(?:current_sampling_rate|sample_rates|clock_source_index|clock_sources/\\d+/object_name))|ext/[io]bank/\\d+/(?:name|calcCh|ch/\\d+/(?:name|defaultName|src|phase|pad|48V|trim|trimRange|stereoTrim|stereoTrimRange))|${CHAN}(?:config/format|hpf/enable|matrix/(?:fader|pan|mute|solo|(?:aux|group|reverb)/\\d+/(?:send|pan)))|mix/(?:main|aux|group|reverb|monitor)/\\d+/(?:config/format|matrix/(?:fader|mute|solo)))$`,
);
/** All that is ever written. 48 V is only read. */
const WRITABLE = new RegExp(
	`^(?:avb/\\w+/cfg/\\d+/(?:current_sampling_rate|clock_source_index)|ext/ibank/\\d+/ch/\\d+/(?:phase|pad|trim)|ext/obank/\\d+/ch/\\d+/(?:trim|stereoTrim)|${CHAN}(?:hpf/enable|matrix/(?:fader|pan|mute|solo|(?:aux|group|reverb)/\\d+/(?:send|pan)))|mix/(?:main|aux|group|reverb|monitor)/\\d+/matrix/(?:fader|mute|solo))$`,
);
/** The mixer's buses that channels are sent to, with what their bank of inputs is called. */
const BUSES = { aux: "Mix Aux", group: "Mix Group", reverb: "Mix Reverb" } as const;
/** `mix/level` lists the banks of the mixer in the order they have among the inputs. */
const METERED = new Set(["Mix Post FX", "Mix Reverb", "Mix Group", "Mix Main", "Mix Aux", "Mix Monitor"]);

const range = (text: Raw | undefined): [number, number] | undefined => {
	const found = /^(-?\d+):(-?\d+)$/.exec(String(text));
	const [low, high] = [Number(found?.[1]), Number(found?.[2])];
	return found !== null && low < high ? [low, high] : undefined;
};
const numeric = (raw: Raw): number | undefined => {
	const value = typeof raw === "number" ? raw : raw.trim() === "" ? Number.NaN : Number(raw);
	return Number.isFinite(value) ? value : undefined;
};
const isOn = (raw: Raw): number | undefined => {
	const value = numeric(raw);
	return value === undefined ? undefined : value === 0 ? 0 : 1;
};

type Answer = { readonly status: number; readonly etag: string; readonly body: string };

class AvbLine implements Line {
	status: DeskNow["status"] = "waiting";
	words = "";
	over = false;
	pause: number | undefined;
	readonly board = new Board<Raw>();
	readonly #agent = new Agent({ keepAlive: true, maxSockets: 3 });
	readonly #stop = new AbortController();
	/** What is to be written, by path: the last value of each. */
	readonly #writes = new Map<string, { raw: number; at: number }>();
	#isWriting = false;
	#place: Place | undefined;
	#address = "";
	readonly #look: Look;

	constructor(text: string, look: Look) {
		this.#look = look;
		void this.#run(text).catch((error: unknown) => this.#end(why(error)));
	}
	get name(): string {
		const device = this.#device();
		return (
			named(this.board.peek(`${device}/entity_name`)) || named(this.board.peek(`${device}/model_name`)) || "MOTU"
		);
	}
	#device(): string {
		return `avb/${this.board.peek("uid") ?? ""}`;
	}

	#end({ status, words }: Ended): void {
		if (this.over) return;
		this.status = status;
		this.words = words;
		this.close();
	}
	close(): void {
		this.over = true;
		this.#writes.clear();
		this.#stop.abort();
		this.#agent.destroy();
	}

	async #run(text: string): Promise<void> {
		const place = motuPlace(text);
		if (place === undefined) {
			this.pause = 60_000;
			throw new Error("only an address in the local network can be used");
		}
		this.#address = isIPv4(place.host) ? place.host : await this.#look(place.host);
		if (!isNearAddress(this.#address)) throw new Error("only an address in the local network can be used");
		this.#place = place;
		let { status, etag, body } = await this.#ask("GET", "/datastore");
		if (status !== 200) throw new Error(`the MOTU answered ${status}`);
		this.#take(body);
		if (this.board.peek("uid") === undefined) throw new Error("this address is not a MOTU AVB interface");
		if (this.over) return;
		this.status = "on";
		if (this.board.peek("ext/caps/meters") !== undefined)
			// Without meters the mixer still works.
			void this.#meters().catch(() => {});
		while (!this.over) {
			// The device answers when something changed, or with 304 when nothing did for 15 seconds.
			const began = Date.now();
			const next: Answer = await this.#ask("GET", "/datastore", { "If-None-Match": etag });
			if (next.status === 200) {
				this.#take(next.body);
				etag = next.etag;
			} else if (next.status !== 304) throw new Error(`the MOTU answered ${next.status}`);
			// One that does not wait would be asked without end.
			const isHasty = Date.now() - began < 50;
			if (etag === "" || (isHasty && next.status === 304)) await this.#wait(1_000);
			else if (isHasty) await this.#wait(50);
		}
	}
	#wait(ms: number): Promise<void> {
		return sleep(ms, undefined, { signal: this.#stop.signal, ref: false }).catch(() => {});
	}

	#take(body: string): void {
		const said: unknown = JSON.parse(body);
		if (typeof said !== "object" || said === null) throw new Error("the MOTU's answer can't be read");
		for (const [path, raw] of Object.entries(said))
			if (KEPT.test(path) && (typeof raw === "number" || (typeof raw === "string" && raw.length <= TEXT_MOST)))
				this.board.hear(path, raw);
	}

	/** One request to the address that was checked. Redirects are not followed: they are an answer like any other. */
	#ask(method: "GET" | "PATCH", path: string, headers: Record<string, string> = {}, body = ""): Promise<Answer> {
		return new Promise((resolve, reject) => {
			const place = this.#place;
			if (place === undefined || this.over) return reject(new Error("closed"));
			const asked = request(
				{
					host: this.#address,
					port: place.port,
					path: `${place.path}${path}`,
					method,
					agent: this.#agent,
					signal: this.#stop.signal,
					headers: {
						Host: place.port === 80 ? place.host : `${place.host}:${place.port}`,
						...headers,
						...(body === ""
							? {}
							: {
									"Content-Type": "application/x-www-form-urlencoded",
									"Content-Length": String(Buffer.byteLength(body)),
								}),
					},
				},
				(answer) => {
					read(answer).then(
						(text) => {
							clearTimeout(timer);
							const etag = answer.headers.etag ?? "";
							resolve({ status: answer.statusCode ?? 0, etag: etag.slice(0, 200), body: text });
						},
						(error: unknown) => {
							clearTimeout(timer);
							asked.destroy();
							reject(error);
						},
					);
				},
			);
			const timer = setTimeout(() => asked.destroy(new Error("the MOTU took too long")), PATIENCE);
			asked.on("error", (error) => {
				clearTimeout(timer);
				reject(error);
			});
			asked.end(body);
		});
	}

	// MARK: meters

	async #meters(): Promise<void> {
		let etag = "";
		while (!this.over) {
			const answer = await this.#ask(
				"GET",
				"/meters?meters=mix/level",
				etag === "" ? {} : { "If-None-Match": etag },
			);
			if (answer.status !== 200 && answer.status !== 304) return;
			if (answer.status === 200) {
				etag = answer.etag;
				this.#hearLevels(JSON.parse(answer.body));
			}
			await this.#wait(METERS_EVERY);
		}
	}
	#hearLevels(said: unknown): void {
		if (typeof said !== "object" || said === null) return;
		const loudest: number[] = [];
		for (const [key, levels] of Object.entries(said).slice(0, 32))
			if (/^mix\/level\/\d+$/.test(key) && Array.isArray(levels))
				for (const [i, level] of levels.slice(0, 512).entries())
					if (typeof level === "number") loudest[i] = Math.max(loudest[i] ?? 0, level);
		let first = 0;
		for (const bank of this.#banks("ibank")) {
			if (!METERED.has(bank.name)) continue;
			for (let ch = 0; ch < bank.count; ch++) {
				const level = loudest[first + ch];
				if (level !== undefined) this.board.hear(`level/${bank.name}/${ch}`, level);
			}
			first += bank.count;
		}
	}
	#meter(id: string, bank: string, channels: readonly number[]): string {
		return this.board.meter(
			`${id}/level`,
			channels.map((ch) => `level/${bank}/${ch}`),
			// 1000 is full scale.
			(raw) => decibels((numeric(raw) ?? 0) / 1_000),
		);
	}

	// MARK: the mixer

	#banks(side: "ibank" | "obank"): { at: string; name: string; count: number }[] {
		const banks = [];
		for (let i = 0; i < 128; i++) {
			const name = this.board.peek(`ext/${side}/${i}/name`);
			if (name === undefined) continue;
			const count = numeric(this.board.look(`ext/${side}/${i}/calcCh`) ?? 0) ?? 0;
			banks.push({ at: `ext/${side}/${i}`, name: String(name), count: Math.min(256, Math.max(0, count)) });
		}
		return banks;
	}
	#nameOf(at: string): string {
		return named(this.board.look(`${at}/name`)) || named(this.board.look(`${at}/defaultName`));
	}
	/** Which side of a linked pair a channel is: `[2, 0]` is the left of two, `[1, 0]` one alone. */
	#pair(at: string): [number, number] {
		const [width, side] = String(this.board.look(`${at}/config/format`) ?? "1:0").split(":");
		return [Number(width) === 2 ? 2 : 1, Number(side) === 1 ? 1 : 0];
	}
	/** Channels of `kind` that are there, without the right sides of pairs. */
	#channels(kind: string, most: number): { at: string; index: number; isPair: boolean }[] {
		const channels = [];
		for (let index = 0; index < most; index++) {
			const at = `mix/${kind}/${index}`;
			if (this.board.look(`${at}/matrix/fader`) === undefined && this.board.peek(`${at}/matrix/mute`) === undefined)
				continue;
			const [width, side] = this.#pair(at);
			if (side === 0) channels.push({ at, index, isPair: width === 2 });
		}
		return channels;
	}
	#buses(): { id: string; name: string; at: string; index: number; bank: string; isPair: boolean }[] {
		const banks = this.#banks("ibank");
		return Object.entries(BUSES).flatMap(([kind, bank]) => {
			const from = banks.find(({ name }) => name === bank);
			return this.#channels(kind, 64).map(({ at, index, isPair }) => ({
				id: `${kind}/${index}`,
				// Only an aux can be a mono one.
				isPair: isPair || kind !== "aux",
				at,
				index,
				bank,
				name: (from && this.#nameOf(`${from.at}/ch/${index}`)) || `${kind} ${index + 1}`,
			}));
		});
	}
	mixes(): Mix[] {
		if (this.#channels("chan", 1).length === 0) return [];
		return [{ id: "", name: "Main" }, ...this.#buses().map(({ id, name }) => ({ id, name }))];
	}

	#one(place: string, what: ControlWhat, more: { low?: number; high?: number; name?: string } = {}): Control[] {
		const { low = 0, high = 1, name = "" } = more;
		const isLevel = /\/(?:fader|send)$/.test(place);
		const isWhole = /[tT]rim$/.test(place);
		const kind = isLevel || isWhole || what === "pan" ? "slider" : "switch";
		const control = this.board.control({
			id: place,
			what,
			name,
			kind,
			// Faders are linear, 0 to 4.
			low: isLevel ? SILENT : low,
			high: isLevel ? 12 : high,
			locked: what === "phantom" || !WRITABLE.test(place) || this.#isTaken(),
			at: [place],
			read: (raw) => {
				const value = kind === "switch" ? isOn(raw) : numeric(raw);
				return isLevel && value !== undefined ? decibels(value) : value;
			},
			form: (value) => (isLevel ? Math.min(4, linear(value)) : isWhole ? Math.round(value) : value),
		});
		return control === undefined ? [] : [control];
	}
	/** "You should avoid making changes on a device that has been acquired elsewhere", MOTU's document says. */
	#isTaken(): boolean {
		return (this.board.look(`${this.#device()}/acquired_id`) ?? "") !== "";
	}
	#trim(at: string, name: "trim" | "stereoTrim", what: "gain" | "level"): Control[] {
		const [low, high] = range(this.board.look(`${at}/${name}Range`)) ?? [];
		return low === undefined || high === undefined ? [] : this.#one(`${at}/${name}`, what, { low, high });
	}
	#preamp(at: string): Control[] {
		return [
			...this.#trim(at, "trim", "gain"),
			...this.#one(`${at}/48V`, "phantom"),
			...this.#one(`${at}/pad`, "pad"),
			...this.#one(`${at}/phase`, "phase"),
		];
	}
	#choice(place: string, what: "clock" | "rate", choices: readonly { raw: number; name: string }[]): Control[] {
		const control = this.board.control({
			id: place,
			what,
			kind: "choice",
			low: 0,
			high: choices.length - 1,
			choices: choices.map(({ name }) => name),
			locked: !WRITABLE.test(place) || this.#isTaken(),
			at: [place],
			read: (raw) => {
				const index = choices.findIndex((one) => one.raw === numeric(raw));
				return index < 0 ? undefined : index;
			},
			form: (value) => choices[value]?.raw ?? 0,
		});
		return control === undefined ? [] : [control];
	}

	strips(mix: string): Strip[] {
		const { board } = this;
		const strips: Strip[] = [];
		const device = this.#device();
		const configuration = `${device}/cfg/${board.look(`${device}/current_configuration`) ?? 0}`;
		const clocks = Array.from({ length: 64 }, (_, i) => ({
			raw: i,
			name: named(board.look(`${configuration}/clock_sources/${i}/object_name`)),
		})).filter(({ name }) => name !== "");
		const rates = String(board.look(`${configuration}/sample_rates`) ?? "")
			.split(":")
			.map(Number)
			.filter((rate) => rate > 0)
			.map((rate) => ({ raw: rate, name: `${rate / 1_000} kHz` }));
		strips.push({
			id: "device",
			side: "device",
			name: this.name,
			controls: [
				...this.#choice(`${configuration}/current_sampling_rate`, "rate", rates),
				...this.#choice(`${configuration}/clock_source_index`, "clock", clocks),
			],
			meter: "",
		});

		const inputs = this.#banks("ibank");
		const outputs = this.#banks("obank");
		const mixIn = outputs.find(({ name }) => name === "Mix In");
		const lanes = this.#channels("chan", mixIn?.count ?? 0);
		/** Inputs whose preamp is on a mixer channel already. */
		const isPlaced = new Set<string>();
		const [bus, number] = mix.split("/");
		for (const { at, index, isPair } of lanes) {
			const from = `${mixIn?.at}/ch/${index}`;
			const source = /^(\d+):(\d+)$/.exec(String(board.look(`${from}/src`) ?? ""));
			const input = source === null ? "" : `ext/ibank/${source[1]}/ch/${source[2]}`;
			const bank = source === null ? undefined : inputs.find((one) => one.at === `ext/ibank/${source[1]}`);
			const preamp = input === "" || isPlaced.has(input) ? [] : this.#preamp(input);
			if (preamp.length > 0) isPlaced.add(input);
			const send = mix === "" ? "" : `${at}/matrix/${bus}/${number}`;
			strips.push({
				id: at,
				side: bank?.name === "Computer" ? "playback" : "input",
				name: this.#nameOf(from),
				controls: [
					...this.#one(send === "" ? `${at}/matrix/fader` : `${send}/send`, "level"),
					...this.#one(send === "" ? `${at}/matrix/pan` : `${send}/pan`, "pan", { low: -1, high: 1 }),
					...this.#one(`${at}/matrix/mute`, "mute"),
					...this.#one(`${at}/matrix/solo`, "solo"),
					...this.#one(`${at}/hpf/enable`, "lowcut"),
					...preamp,
				],
				meter: this.#meter(at, "Mix Post FX", isPair ? [index, index + 1] : [index]),
			});
		}
		for (const bank of inputs)
			for (let ch = 0; ch < bank.count; ch++) {
				const at = `${bank.at}/ch/${ch}`;
				const controls = isPlaced.has(at) ? [] : this.#preamp(at);
				if (controls.length > 0)
					strips.push({ id: at, side: "input", name: this.#nameOf(at), controls, meter: "" });
			}

		const buses = [
			...this.#channels("main", 8).map((one) => ({ ...one, name: "Main", bank: "Mix Main", isPair: true })),
			...this.#channels("monitor", 8).map((one) => ({ ...one, name: "Monitor", bank: "Mix Monitor", isPair: true })),
			...this.#buses(),
		];
		for (const { at, index, name, bank, isPair } of buses)
			strips.push({
				id: at,
				side: "output",
				name,
				controls: [
					...this.#one(`${at}/matrix/fader`, "level"),
					...this.#one(`${at}/matrix/mute`, "mute"),
					...this.#one(`${at}/matrix/solo`, "solo"),
				],
				meter: this.#meter(at, bank, isPair ? [index, index + 1] : [index]),
			});
		for (const bank of outputs)
			for (let ch = 0; ch < bank.count; ch++) {
				const at = `${bank.at}/ch/${ch}`;
				const controls = [...this.#trim(at, "trim", "level"), ...this.#trim(at, "stereoTrim", "level")];
				if (controls.length > 0)
					strips.push({ id: at, side: "output", name: this.#nameOf(at), controls, meter: "" });
			}
		return strips;
	}

	write(id: string, value: number): void {
		for (const { place, raw } of this.board.writes(id, value))
			if (WRITABLE.test(place) && typeof raw === "number") this.#writes.set(place, { raw, at: Date.now() });
		void this.#send();
	}
	/** One request at a time. What changed meanwhile goes along in the next: a slow device gets fewer, not later ones. */
	async #send(): Promise<void> {
		if (this.#isWriting) return;
		this.#isWriting = true;
		try {
			while (this.#writes.size > 0 && !this.over) {
				// One that waited long behind a slow answer is not made any more: the hand is elsewhere by now.
				const fresh = [...this.#writes].filter(([, { at }]) => Date.now() - at < STALE);
				this.#writes.clear();
				if (fresh.length === 0) break;
				const body = `json=${JSON.stringify(Object.fromEntries(fresh.map(([place, { raw }]) => [place, raw])))}`;
				const { status } = await this.#ask("PATCH", "/datastore", {}, body);
				if (status < 200 || status > 299) throw new Error(`the MOTU answered ${status}`);
			}
		} catch (error) {
			// Never sent again: by then the person may have turned the knob on the device.
			this.#end(why(error));
		} finally {
			this.#isWriting = false;
		}
	}
}

async function read(answer: IncomingMessage): Promise<string> {
	const pieces: Buffer[] = [];
	let size = 0;
	for await (const piece of answer as AsyncIterable<Buffer>) {
		size += piece.length;
		if (size > ANSWER_MOST) throw new Error("the MOTU's answer is too large");
		pieces.push(piece);
	}
	return Buffer.concat(pieces).toString("utf8");
}
/** Nobody there is no failure to be explained: the device may be off. */
function why(error: unknown): Ended {
	const code = (error as NodeJS.ErrnoException | undefined)?.code ?? "";
	if (["ECONNREFUSED", "EHOSTUNREACH", "EHOSTDOWN", "ENETUNREACH", "ENOTFOUND", "ETIMEDOUT"].includes(code))
		return { status: "missing", words: "" };
	if (["ECONNRESET", "EPIPE"].includes(code)) return { status: "waiting", words: "" };
	return { status: "failed", words: reason(error) };
}

/** MOTU's interfaces on this Mac, by the serial number their driver ends the device's id with. */
async function serialsHere(): Promise<string[]> {
	const { now } = await gear().wait("mixers", { looked: 0, state: -1 });
	return (now?.devices ?? []).flatMap(({ id, name, maker }) => {
		const serial = id.split(":").at(-1) ?? "";
		return /motu|ultralite/i.test(`${maker} ${name}`) && /^[0-9a-z]{10}$/i.test(serial) ? [serial.toUpperCase()] : [];
	});
}

export const motuDesk = ({
	port = 1281,
	serials = serialsHere,
	look = lookHere,
	again,
	idle,
}: {
	port?: number;
	serials?: () => Promise<string[]>;
	look?: Look;
	again?: number;
	idle?: number;
} = {}): Desk =>
	lineDesk((device) => (device.trim() === "" ? cueMixLine(port, serials) : new AvbLine(device, look)), {
		again,
		idle,
	});
