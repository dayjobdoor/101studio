// MOTU's interfaces of CueMix 5, through the program MOTU's driver runs on this Mac (MOTUWebSocketProxy, 127.0.0.1:1281).
//
// MOTU does not document it. What is known is from people who tried it on their own device:
// - UltraLite mk5: motu-volume-controller (docs/phase1-verification.md, firmware 2.1.2; MIT, Copyright (c) 2026 sho):
//   the frames, the password, the main volume and its mute, and that a change is told to every line but the one it came
//   by. motu-monitor-control (MIT, Copyright (c) 2026 licanccc): the buses' mutes, the pad, mono, the phones' trim.
//   ultralite-mk5-lib (no licence, used for its facts only; firmware 2.0.9): the mixer, its channels and the meters.
// - 828 (2024): CueMix-Bridge (MIT, Copyright (c) 2026 RadekPilich): gains, trims, mutes, phase and pad. Its mixer has more
//   channels than the UltraLite's, and nobody wrote down which is which: it is left out.
// Other models have places of their own. Nothing is guessed: they are said not to be known.
import { Board, decibels, type Ended, type Line, linear, type Mix, named, reason, SILENT } from "./desk-line.ts";
import type { Control, ControlWhat, DeskNow, Strip } from "./desks.ts";
import { LocalWebSocket } from "./local-websocket.ts";

const NAME = 3;
const RATE = 10;
const MODEL = 21;
const LINKED = 1000;
const BUS_LINKED = 1001;
const FADER = 1016;
const PAN = 1017;
const SOLO = 1018;
const MUTE = 1019;
const BUS_FADER = 1027;
const BUS_MUTE = 1028;
const TRIM = 5000;
const GAIN = 5001;
const PHASE = 5002;
const PAD = 5003;
const PHANTOM = 5004;
const JACK = 5005;
const OPTICAL = 5006;
const MAIN_TRIM = 5011;
const MONO = 5018;
const MAIN_MUTE = 5019;
const METERS = 6000;
const PROXY = 0xfffe;
const PROXY_STATUS = 0xffff;

type Form = "byte" | "long" | "fixed" | "text";
/** The parameters that are read, with how their value is written: a byte, 32 bits, 8.24 fixed point, or text. */
const FORMS = new Map<number, Form>([
	[NAME, "text"],
	[RATE, "long"],
	[MODEL, "text"],
	...[LINKED, BUS_LINKED, SOLO, MUTE, BUS_MUTE, TRIM, GAIN, PHASE, PAD, PHANTOM].map((id) => [id, "byte"] as const),
	...[JACK, OPTICAL, MAIN_TRIM, MONO, MAIN_MUTE].map((id) => [id, "byte"] as const),
	...[FADER, PAN, BUS_FADER].map((id) => [id, "fixed"] as const),
]);
/** All that is ever written. 48 V is only read. */
const WRITABLE = new Set([
	RATE,
	FADER,
	PAN,
	SOLO,
	MUTE,
	BUS_FADER,
	BUS_MUTE,
	TRIM,
	GAIN,
	PHASE,
	PAD,
	MAIN_TRIM,
	MONO,
	MAIN_MUTE,
]);
const ONE = 0x01000000;
/** Meters come twenty times a second: without anything for this long the device is gone. */
const GONE = 5_000;
const PLACES_MOST = 65_536;

type Raw = number | string;
type Model = "ultralite" | "828";
/** The serial number and the model's name of the UltraLite mk5 and the 828 (2024) begin like this. */
const modelOf = (text: string): Model | undefined =>
	/^(?:UL5L|ULM5)/i.test(text) ? "ultralite" : /^828E/i.test(text) ? "828" : undefined;

const at = (id: number, index: number): string => `${id}/${index}`;
const count = (from: number, many: number): number[] => Array.from({ length: many }, (_, i) => from + i);

// MARK: the UltraLite mk5's mixer: 32 channels into 14 buses, one behind the other

const LANES = 32;
/** The levels of its eight analog inputs, among the 128 meters. */
const INPUT_METERS = [37, 32, 38, 39, 35, 36, 33, 34];
const REVERB = 30;
/** What the Mac plays: two channels each, and the bus it belongs to (undefined: all). */
const HOSTS = [
	{ lane: 18, name: "Host 1-2", bus: undefined, meters: [0, 1] },
	{ lane: 28, name: "Host Phones", bus: 10, meters: [] },
	{ lane: 20, name: "Host 3-4", bus: 2, meters: [] },
	{ lane: 22, name: "Host 5-6", bus: 4, meters: [] },
	{ lane: 24, name: "Host 7-8", bus: 6, meters: [] },
	{ lane: 26, name: "Host 9-10", bus: 8, meters: [] },
];
const PAIRS = [
	{ bus: 0, name: "Main 1-2", meters: [46, 47] },
	{ bus: 10, name: "Phones", meters: [64, 65] },
	{ bus: 2, name: "Line 3-4", meters: [48, 49] },
	{ bus: 4, name: "Line 5-6", meters: [54, 55] },
	{ bus: 6, name: "Line 7-8", meters: [56, 57] },
	{ bus: 8, name: "Line 9-10", meters: [62, 63] },
	{ bus: 12, name: "Reverb", meters: [] },
];
const RATES = [44_100, 48_000, 88_200, 96_000, 176_400, 192_000];

/** The outputs' trims, by socket. */
const ULTRALITE_TRIMS = [
	["Main Out 1", 6],
	["Main Out 2", 7],
	["Line Out 3", 8],
	["Line Out 4", 9],
	["Line Out 5", 0],
	["Line Out 6", 1],
	["Line Out 7", 2],
	["Line Out 8", 3],
	["Line Out 9", 4],
	["Line Out 10", 5],
] as const;
const E828_TRIMS = [12, 8, 1, 3, 5, 7, 6, 4, 2, 0].map((index, i) => [`Output ${i + 1}`, index] as const);
const E828_BUSES = [
	["Mix 1-2", 0],
	["Mix 3-4", 2],
	["Mix 5-6", 4],
	["Mix 7-8", 6],
	["Phones 1 Mix", 10],
	["Phones 2 Mix", 12],
] as const;

type Bus = {
	readonly bus: number;
	readonly name: string;
	readonly meters: readonly number[];
	readonly isPair: boolean;
};

class CueMixLine implements Line {
	status: DeskNow["status"] = "waiting";
	words = "";
	over = false;
	pause: number | undefined;
	readonly board = new Board<Raw>();
	/** A change is told to every line but the one it came by: one writes, the other hears what the device made of it. */
	#hears: LocalWebSocket | undefined;
	#writes: LocalWebSocket | undefined;
	#canWrite = false;
	#heardAt = Date.now();
	#serial = "";
	readonly #timer: NodeJS.Timeout;

	constructor(port: number, serials: () => Promise<string[]>) {
		this.#timer = setInterval(() => {
			if (Date.now() - this.#heardAt > GONE) this.#end({ status: "waiting", words: "" });
		}, 1_000);
		this.#timer.unref();
		void this.#open(port, serials).catch((error: unknown) => this.#end({ status: "failed", words: reason(error) }));
	}
	get name(): string {
		return named(this.board.peek(at(NAME, 0))) || (this.#model() === "828" ? "828" : "UltraLite mk5");
	}
	#model(): Model | undefined {
		return modelOf(String(this.board.peek(at(MODEL, 0)) ?? "")) ?? modelOf(this.#serial);
	}

	async #open(port: number, serials: () => Promise<string[]>): Promise<void> {
		const all = (await serials()).filter((serial) => /^[0-9A-Z]{10}$/.test(serial));
		if (this.over) return;
		const serial = all.find((one) => modelOf(one) !== undefined) ?? all[0];
		if (serial === undefined) return this.#end({ status: "missing", words: "" });
		this.#serial = serial;
		this.#heardAt = Date.now();
		const ended = (why: Ended) => this.#end(why);
		this.#hears = new LocalWebSocket(port, `/${serial}`, {
			open: () => {},
			message: (bytes) => this.#hear(bytes),
			ended,
		});
		this.#writes = new LocalWebSocket(port, `/${serial}`, {
			open: () => {
				this.#canWrite = true;
				this.#look();
			},
			message: () => {},
			ended,
		});
	}
	#end({ status, words }: Ended): void {
		if (this.over) return;
		this.status = status;
		this.words = words;
		this.close();
	}
	close(): void {
		this.over = true;
		clearInterval(this.#timer);
		this.#hears?.close();
		this.#writes?.close();
	}

	// MARK: messages

	/** A message is `id`, `index` (16 bits each) and a value; several may come in one. */
	#hear(bytes: Buffer): void {
		this.#heardAt = Date.now();
		for (let from = 0; from + 4 < bytes.length && !this.over; ) {
			const id = bytes.readUInt16BE(from);
			const index = bytes.readUInt16BE(from + 2);
			const rest = bytes.subarray(from + 4);
			const form = FORMS.get(id);
			if (form === undefined) {
				this.#hearOther(id, index, rest);
				return;
			}
			const end = rest.indexOf(0);
			const length = form === "byte" ? 1 : form === "text" ? (end < 0 ? rest.length : end + 1) : 4;
			if (rest.length < length) return;
			if (index < PLACES_MOST)
				this.board.hear(
					at(id, index),
					form === "byte"
						? rest.readUInt8(0)
						: form === "long"
							? rest.readInt32BE(0)
							: form === "fixed"
								? rest.readInt32BE(0) / ONE
								: rest.toString("utf8", 0, end < 0 ? Math.min(200, rest.length) : Math.min(200, end)),
				);
			from += 4 + length;
		}
		this.#look();
	}
	#hearOther(id: number, index: number, rest: Buffer): void {
		if (id === METERS)
			for (const [i, peak] of rest.subarray(0, 128).entries()) this.board.hear(`meter/${i}`, -peak / 2);
		else if (id === PROXY_STATUS && rest[0] === 0) this.#end({ status: "missing", words: "" });
		// 2 says whether the device has a password; 0 asks for it.
		else if (id === PROXY && (index === 0 || (index === 2 && rest[0] !== 0))) {
			this.pause = 10_000;
			this.#end({ status: "asking", words: "the MOTU has a password" });
		}
	}
	#look(): void {
		if (this.status === "on" || this.over || !this.board.peek(at(MAIN_TRIM, 0))?.toString() || !this.#canWrite)
			return;
		if (this.#model() !== undefined) this.status = "on";
		else {
			this.pause = 60_000;
			const model = named(this.board.peek(at(MODEL, 0))) || this.#serial.slice(0, 4);
			this.#end({ status: "failed", words: `this MOTU's mixer is not known yet: ${model}` });
		}
	}

	// MARK: the mixer

	#one(id: number, indexes: readonly number[], what: ControlWhat, high = 1, isLocked = false): Control[] {
		const [first = 0] = indexes;
		const form = FORMS.get(id);
		const isTrim = id === TRIM || id === MAIN_TRIM;
		const isFader = id === FADER || id === BUS_FADER;
		const kind = isTrim || isFader || id === GAIN || id === PAN ? "slider" : "switch";
		const control = this.board.control({
			id: at(id, first),
			what,
			kind,
			low: isTrim ? -100 : isFader ? SILENT : id === PAN ? -1 : 0,
			high: isTrim ? 0 : isFader ? 12 : high,
			locked: isLocked || !WRITABLE.has(id),
			at: indexes.map((index) => at(id, index)),
			read: (raw) => {
				if (typeof raw !== "number") return undefined;
				// A trim is how much is taken away in dB, 100 being silence. Pan goes from 0 to 1.
				if (isTrim) return raw <= 100 ? -raw : undefined;
				if (isFader) return decibels(raw);
				if (id === PAN) return raw * 2 - 1;
				return kind === "switch" ? (raw === 0 ? 0 : 1) : raw;
			},
			form: (value) => {
				if (isTrim) return Math.round(-value);
				if (isFader) return linear(value);
				if (id === PAN) return (value + 1) / 2;
				return form === "byte" ? Math.round(value) : value;
			},
		});
		return control === undefined ? [] : [control];
	}
	#meter(id: string, slots: readonly number[]): string {
		return this.board.meter(
			`${id}/level`,
			slots.map((slot) => `meter/${slot}`),
			(raw) => Number(raw),
		);
	}
	#isOn(id: number, index: number, otherwise = 0): boolean {
		return (this.board.look(at(id, index)) ?? otherwise) !== 0;
	}

	/** The UltraLite's buses: a pair of line outputs may be two single ones. */
	#buses(): Bus[] {
		return PAIRS.flatMap(({ bus, name, meters }): Bus[] => {
			if (bus < 2 || bus > 9 || this.#isOn(BUS_LINKED, bus, 1)) return [{ bus, name, meters, isPair: true }];
			const [, first = "", second = ""] = /(\d+)-(\d+)/.exec(name) ?? [];
			return [
				{ bus, name: `Line ${first}`, meters: meters.slice(0, 1), isPair: false },
				{ bus: bus + 1, name: `Line ${second}`, meters: meters.slice(1), isPair: false },
			];
		});
	}
	mixes(): Mix[] {
		if (this.#model() !== "ultralite") return [];
		return this.#buses().map(({ bus, name }) => ({ id: bus === 0 ? "" : String(bus), name }));
	}
	strips(mix: string): Strip[] {
		return this.#model() === "ultralite" ? this.#ultralite(mix === "" ? 0 : Number(mix)) : this.#e828();
	}

	#monitor(): Strip {
		return {
			id: "monitor",
			side: "output",
			name: "Main Out",
			controls: [
				...this.#one(MAIN_TRIM, [0], "level"),
				...this.#one(MAIN_MUTE, [0], "mute"),
				...this.#one(MONO, [0], "mono"),
			],
			meter: "",
		};
	}
	#preamp(index: number, high: number): Control[] {
		return [
			...this.#one(GAIN, [index], "gain", high),
			...(index < 2
				? [
						...this.#one(PHANTOM, [index], "phantom", 1, true),
						// Without a microphone plugged in, CueMix does not let the pad be set either.
						...this.#one(PAD, [index], "pad", 1, this.#isOn(JACK, index)),
					]
				: []),
		];
	}

	#ultralite(bus: number): Strip[] {
		const { board } = this;
		const rate = Number(board.look(at(RATE, 0)) ?? 48_000);
		const isAdat = !this.#isOn(OPTICAL, 0);
		const optical = rate > 96_000 ? 0 : !isAdat ? 2 : rate > 48_000 ? 4 : 8;
		const lane = (
			index: number,
			name: string,
			pairName: string,
			meters: readonly number[],
			{ side = "input", gain = 0 }: { side?: Strip["side"]; gain?: number } = {},
		): Strip[] => {
			const isLinked = index < REVERB && this.#isOn(LINKED, index & ~1);
			const isRight = isLinked && index % 2 === 1;
			const preamp = gain > 0 ? this.#preamp(index, gain) : [];
			// The right side of a pair is on its left one's strip, but its preamp is its own.
			if (isRight && preamp.length === 0) return [];
			const both = (isLinked ? [index, index + 1] : [index]).map((one) => bus * LANES + one);
			return [
				{
					id: `lane/${index}`,
					side,
					name: isLinked && gain === 0 ? pairName : name,
					controls: isRight
						? preamp
						: [
								...this.#one(FADER, both, "level"),
								...(isLinked ? [] : this.#one(PAN, both, "pan", 1)),
								...this.#one(MUTE, both, "mute"),
								...this.#one(SOLO, both, "solo"),
								...preamp,
							],
					meter: this.#meter(
						`lane/${index}`,
						isLinked && gain === 0 ? [...meters, ...meters.map((one) => one + 1)] : meters,
					),
				},
			];
		};
		const pair = (kind: string, from: number, i: number) => `${kind} ${(i & ~1) + from}-${(i & ~1) + from + 1}`;
		const rates = board.control({
			id: at(RATE, 0),
			what: "rate",
			kind: "choice",
			low: 0,
			high: RATES.length - 1,
			choices: RATES.map((one) => `${one / 1_000} kHz`),
			at: [at(RATE, 0)],
			read: (raw) => {
				const index = RATES.indexOf(Number(raw));
				return index < 0 ? undefined : index;
			},
			form: (value) => RATES[value] ?? 48_000,
		});
		const strips: Strip[] = [
			{ id: "device", side: "device", name: this.name, controls: rates === undefined ? [] : [rates], meter: "" },
			...count(0, 8).flatMap((i) =>
				lane(i, i < 2 ? `Mic In ${i + 1}` : `Line In ${i + 1}`, "", [INPUT_METERS[i] ?? 0], {
					gain: i < 2 ? 74 : 20,
				}),
			),
			...(rate > 96_000 ? [] : count(0, 2)).flatMap((i) => lane(8 + i, `S/PDIF ${i + 1}`, "S/PDIF 1-2", [44 + i])),
			...count(0, optical).flatMap((i) => lane(10 + i, `Optical ${i + 1}`, pair("Optical", 1, i), [24 + i])),
			...HOSTS.filter((host) => host.bus === undefined || host.bus === bus).flatMap((host) =>
				[0, 1].flatMap((side) =>
					lane(
						host.lane + side,
						`${host.name} ${side === 0 ? "L" : "R"}`,
						host.name,
						host.meters.slice(side, side + 1),
						{
							side: "playback",
						},
					),
				),
			),
			...(rate > 96_000 ? [] : lane(REVERB, "Reverb", "", [68], { side: "playback" })),
			this.#monitor(),
			{ id: "phones", side: "output", name: "Phones", controls: this.#one(TRIM, [10, 11], "level"), meter: "" },
			...this.#buses().map(
				({ bus: one, name, meters, isPair }): Strip => ({
					id: `bus/${one}`,
					side: "output",
					name: `${name} Mix`,
					controls: [
						...this.#one(BUS_FADER, [one], "level"),
						...this.#one(BUS_MUTE, isPair ? [one, one + 1] : [one], "mute"),
					],
					meter: this.#meter(`bus/${one}`, meters),
				}),
			),
			...ULTRALITE_TRIMS.map(([name, index]) => this.#trim(name, [index])),
		];
		return strips.filter(({ controls }) => controls.length > 0);
	}
	#trim(name: string, indexes: readonly number[]): Strip {
		return { id: `trim/${indexes[0]}`, side: "output", name, controls: this.#one(TRIM, indexes, "level"), meter: "" };
	}

	#e828(): Strip[] {
		return [
			...count(0, 10).map(
				(i): Strip => ({
					id: `lane/${i}`,
					side: "input",
					name: i < 2 ? `Mic ${i + 1}` : `In ${i + 1}`,
					controls: [...this.#preamp(i, i < 2 ? 74 : 20), ...this.#one(PHASE, [i], "phase")],
					meter: "",
				}),
			),
			this.#monitor(),
			this.#trim("Phones 1", [15, 11]),
			this.#trim("Phones 2", [13, 9]),
			...E828_BUSES.map(
				([name, bus]): Strip => ({
					id: `bus/${bus}`,
					side: "output",
					name,
					controls: [
						...(bus >= 2 && bus <= 6 ? this.#one(BUS_FADER, [bus], "level") : []),
						...this.#one(BUS_MUTE, [bus], "mute"),
					],
					meter: "",
				}),
			),
			...E828_TRIMS.map(([name, index]) => this.#trim(name, [index])),
		].filter(({ controls }) => controls.length > 0);
	}

	write(id: string, value: number): void {
		for (const { place, raw } of this.board.writes(id, value)) {
			const [param = 0, index = 0] = place.split("/").map(Number);
			if (WRITABLE.has(param) && typeof raw === "number") this.#writes?.send(message(param, index, raw));
		}
	}
}

/** What sets a parameter: `id`, `index`, how many bytes the value has, and the value. */
function message(id: number, index: number, value: number): Buffer {
	const form = FORMS.get(id);
	const bytes = Buffer.alloc(form === "byte" ? 7 : 10);
	bytes.writeUInt16BE(id, 0);
	bytes.writeUInt16BE(index, 2);
	bytes.writeUInt16BE(form === "byte" ? 1 : 4, 4);
	if (form === "byte") bytes.writeUInt8(value, 6);
	else bytes.writeInt32BE(form === "fixed" ? Math.round(value * ONE) : value, 6);
	return bytes;
}

export const cueMixLine = (port: number, serials: () => Promise<string[]>): Line => new CueMixLine(port, serials);
