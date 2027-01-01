// The mixer of Focusrite's Scarlett (1st to 3rd generation) and Clarett interfaces, through the server that "Focusrite
// Control" runs on this Mac: XML over TCP, each message behind its length in hexadecimal. A person allows the studio once,
// in Focusrite Control under Settings, Remote Devices; until then the server ignores what is sent.
//
// Focusrite does not document it. What is known: scarlett-midi-remote (docs/PROTOCOL.md, tried on a Scarlett 18i20 2nd
// Gen; MIT, Copyright (c) 2026 Scarlett MIDI Control contributors), companion-module-focusrite-clarett (MIT, Copyright
// (c) 2026 Linus Wileryd), and for facts only the messages of a Scarlett 18i8 2nd Gen in Focusrite-Midi-Control (Radu
// Varga) and Focusrite-Control-API (Mathieu2301). Every id is the device's own, read from what it says of itself.
//
// Focusrite Control 2 (4th generation) speaks another language, encrypted and after a pairing by QR code: not done here.
import { randomUUID } from "node:crypto";
import { createSocket, type Socket as UdpSocket } from "node:dgram";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import {
	Board,
	type Ended,
	isOursOrTheMacs,
	type Line,
	LOCAL,
	LocalSocket,
	lineDesk,
	type Mix,
	named,
	reason,
} from "./desk-line.ts";
import type { Control, ControlWhat, Desk, DeskNow, Strip } from "./desks.ts";

/** Where the server listens for the question at which port it speaks. */
const PORTS = [30096, 30097, 30098];
const HOME = process.env.STUDIO101_GEAR ?? join(homedir(), "Library/Application Support/101 Studio/gear");
/** What a Scarlett 18i8 says of itself is 48 KB. */
const MESSAGE_MOST = 2 * 1024 * 1024;
const TAGS_MOST = 20_000;
const KEEP_ALIVE = 3_000;
/** The server sends its own sign of life too. */
const GONE = 15_000;
/** Digital silence, on faders and meters. */
const SILENCE = -128;

// MARK: XML

export type Tag = { readonly name: string; readonly has: ReadonlyMap<string, string>; readonly inner: Tag[] };
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const plain = (text: string): string =>
	text.replace(/&(amp|lt|gt|quot|apos);/g, (_, name: string) => ENTITIES[name] ?? "");
const quoted = (text: string): string =>
	text.replace(/[&<>"']/g, (one) => `&${Object.keys(ENTITIES).find((name) => ENTITIES[name] === one)};`);

/** The tags of a message, without its text, which Focusrite does not use. Whatever is malformed is passed over. */
export function readTags(xml: string): Tag {
	const root: Tag = { name: "", has: new Map(), inner: [] };
	const open = [root];
	let count = 0;
	for (let from = xml.indexOf("<"); from >= 0 && count < TAGS_MOST; count++) {
		// A ">" within quotes does not end the tag.
		let quote = "";
		let end = from + 1;
		for (; end < xml.length; end++) {
			const one = xml[end] ?? "";
			if (quote !== "") quote = one === quote ? "" : quote;
			else if (one === '"' || one === "'") quote = one;
			else if (one === ">") break;
		}
		if (end >= xml.length) break;
		const text = xml.slice(from + 1, Math.min(end, from + 4_000));
		from = xml.indexOf("<", end);
		const name = /^\/?([\w:.-]+)/.exec(text)?.[1];
		if (name === undefined) continue;
		if (text.startsWith("/")) {
			const at = open.findLastIndex((tag) => tag.name === name);
			if (at > 0) open.length = at;
			continue;
		}
		const has = new Map<string, string>();
		for (const [, key = "", double, single] of text.matchAll(/\s([\w:.-]{1,60})=(?:"([^"]*)"|'([^']*)')/g))
			has.set(key, plain(double ?? single ?? ""));
		const tag: Tag = { name, has, inner: [] };
		open.at(-1)?.inner.push(tag);
		if (!text.endsWith("/") && open.length < 32) open.push(tag);
	}
	return root;
}
const child = (tag: Tag | undefined, ...names: string[]): Tag | undefined =>
	names.reduce<Tag | undefined>((at, name) => at?.inner.find((one) => one.name === name), tag);
const idOf = (tag: Tag | undefined): string | undefined => {
	const id = tag?.has.get("id");
	return id !== undefined && /^\d{1,9}$/.test(id) ? id : undefined;
};
const framed = (xml: string): Buffer => {
	const body = Buffer.from(xml, "utf8");
	return Buffer.concat([Buffer.from(`Length=${body.length.toString(16).toUpperCase().padStart(6, "0")} `), body]);
};
const HEAD = "Length=000000 ".length;

// MARK: the line

/** The name this studio is known by to Focusrite Control, made once: another one would have to be allowed again. */
async function keptKey(folder: string): Promise<string> {
	const path = join(folder, "focusrite-key");
	const kept = await readFile(path, "utf8").catch(() => "");
	if (/^[0-9a-f-]{36}$/.test(kept)) return kept;
	const key = randomUUID();
	await mkdir(folder, { recursive: true });
	// Whoever has it may change the mixer in the studio's name.
	await writeFile(path, key, { mode: 0o600 });
	return key;
}

class FocusriteLine implements Line {
	status: DeskNow["status"] = "waiting";
	words = "";
	over = false;
	readonly board = new Board<string>();
	#socket: LocalSocket | undefined;
	#ask: UdpSocket | undefined;
	readonly #timers: NodeJS.Timeout[] = [];
	#pieces: Buffer[] = [];
	#size = 0;
	#needs = HEAD;
	#client = "";
	#isAllowed = false;
	#heardAt = Date.now();
	/** The interface: its number for the server, and what it says it has. */
	#device: { id: string; about: Tag; settings: Set<string>; isKnown: boolean } | undefined;

	constructor(ports: readonly number[], folder: string) {
		this.#timers.push(
			setInterval(() => this.#socket?.send(framed("<keep-alive/>")), KEEP_ALIVE),
			setInterval(() => {
				if (this.#socket !== undefined && Date.now() - this.#heardAt > GONE)
					this.#end({ status: "waiting", words: "" });
			}, 1_000),
			// Focusrite Control is not installed, or its server does not run.
			setTimeout(() => {
				if (this.#socket === undefined) this.#end({ status: "missing", words: "" });
			}, 2_000),
		);
		for (const timer of this.#timers) timer.unref();
		void keptKey(folder).then(
			(key) => this.#find(ports, key),
			(error: unknown) => this.#end({ status: "failed", words: reason(error) }),
		);
	}
	get name(): string {
		return named(this.#device?.about.has.get("model")) || "Focusrite";
	}

	#end({ status, words }: Ended): void {
		if (this.over) return;
		this.status = status;
		this.words = words;
		this.close();
	}
	close(): void {
		this.over = true;
		for (const timer of this.#timers) clearTimeout(timer);
		this.#pieces = [];
		this.#socket?.close();
		this.#ask?.close();
		this.#ask = undefined;
	}

	/** Asks on this Mac at which port the server speaks. */
	#find(ports: readonly number[], key: string): void {
		if (this.over) return;
		const ask = createSocket("udp4");
		this.#ask = ask;
		ask.on("error", (error) => this.#end({ status: "failed", words: reason(error) }));
		ask.on("message", (packet, { address }) => {
			if (address !== LOCAL || this.#socket !== undefined || this.over || packet.length > 4_000) return;
			const found = child(readTags(packet.toString("utf8")), "server-announcement");
			const port = Number(found?.has.get("port"));
			if (!Number.isInteger(port) || port < 1 || port > 65_535) return;
			this.#ask = undefined;
			ask.close();
			this.#open(port, key);
		});
		ask.bind(0, LOCAL, () => {
			if (this.over) return;
			const question = framed('<client-discovery app="SAFFIRE-CONTROL" version="4" device="iOS"/>');
			for (const port of ports) ask.send(question, port, LOCAL, () => {});
		});
	}
	#open(port: number, key: string): void {
		this.#heardAt = Date.now();
		this.#socket = new LocalSocket(port, {
			// The key is what Focusrite Control knows the studio by: no other person's program on this Mac may learn it.
			open: () =>
				void isOursOrTheMacs(port, /focusrite/i).then((may) => {
					if (this.over) return;
					if (may) this.#socket?.send(framed(`<client-details hostname="101 Studio" client-key="${key}"/>`));
					else this.#end({ status: "missing", words: "" });
				}),
			data: (bytes) => this.#data(bytes),
			ended: (why) => this.#end(why),
		});
	}

	#data(bytes: Buffer): void {
		this.#heardAt = Date.now();
		this.#pieces.push(bytes);
		this.#size += bytes.length;
		if (this.#size < this.#needs) return;
		let rest = Buffer.concat(this.#pieces);
		this.#needs = HEAD;
		while (rest.length >= HEAD && !this.over) {
			const length = /^Length=([0-9a-f]{6}) $/i.exec(rest.toString("latin1", 0, HEAD))?.[1];
			if (length === undefined) throw new Error("Focusrite Control sent something that can't be read");
			const end = HEAD + Number.parseInt(length, 16);
			if (end > MESSAGE_MOST) throw new Error("Focusrite Control sent a message that is too large");
			if (rest.length < end) {
				this.#needs = end;
				break;
			}
			for (const tag of readTags(rest.toString("utf8", HEAD, end)).inner) this.#hear(tag);
			rest = rest.subarray(end);
		}
		this.#pieces = rest.length > 0 ? [Buffer.from(rest)] : [];
		this.#size = rest.length;
	}

	#hear(tag: Tag): void {
		if (tag.name === "client-details") this.#client = tag.has.get("id") ?? this.#client;
		else if (tag.name === "approval") {
			// Other programs are allowed or not on the same line.
			if (this.#client !== "" && tag.has.get("id") === this.#client)
				this.#isAllowed = tag.has.get("authorised") === "true";
		} else if (tag.name === "device-arrival") {
			const about = child(tag, "device");
			const id = idOf(about);
			// Of several interfaces it is the first.
			if (about === undefined || id === undefined || (this.#device !== undefined && this.#device.id !== id)) return;
			const settings = new Set<string>();
			const walk = (one: Tag): void => {
				const setting = idOf(one);
				if (setting !== undefined) settings.add(setting);
				for (const inner of one.inner) walk(inner);
			};
			about.inner.forEach(walk);
			this.#device = { id, about, settings, isKnown: false };
			this.board.revision++;
			this.#socket?.send(framed(`<device-subscribe devid="${id}" subscribe="true"/>`));
		} else if (tag.name === "device-removal") {
			if (tag.has.get("id") === this.#device?.id) this.#end({ status: "waiting", words: "" });
		} else if (tag.name === "set" && this.#device !== undefined && tag.has.get("devid") === this.#device.id) {
			for (const item of tag.inner) {
				const id = idOf(item);
				const value = item.has.get("value");
				if (id !== undefined && value !== undefined && value.length <= 200 && this.#device.settings.has(id))
					this.board.hear(id, value);
			}
			if (!this.#device.isKnown) {
				// The first one tells everything, but leaves out what is off or empty.
				this.#device.isKnown = true;
				this.board.revision++;
			}
		}
		if (this.over) return;
		if (this.#device?.isKnown === true) this.status = this.#isAllowed ? "on" : "asking";
		else if (this.#client !== "" && !this.#isAllowed) this.status = "asking";
	}

	// MARK: the mixer

	/** A switch that was not told is off. */
	#isOn(id: string | undefined): boolean {
		return id !== undefined && this.board.look(id) === "true";
	}
	#switch(tags: readonly (Tag | undefined)[], what: ControlWhat, name = "", isLocked = false): Control[] {
		const ids = tags.flatMap((tag) => idOf(tag) ?? []);
		if (ids.length === 0) return [];
		if (this.#device?.isKnown === true)
			for (const id of ids) if (this.board.peek(id) === undefined) this.board.hear(id, "false");
		return this.#control({
			id: `item/${ids[0]}`,
			what,
			name,
			kind: "switch",
			low: 0,
			high: 1,
			at: ids,
			read: (raw) =>
				raw === "true" || raw === "1" ? 1 : raw === "false" || raw === "0" || raw === "" ? 0 : undefined,
			locked: isLocked,
			form: (value) => String(value === 1),
		});
	}
	#level(tags: readonly (Tag | undefined)[], low: number, high: number): Control[] {
		const [first, ...others] = tags.flatMap((tag) => idOf(tag) ?? []);
		if (first === undefined) return [];
		return this.#control({
			id: `item/${first}`,
			what: "level",
			kind: "slider",
			low,
			high,
			// The right side is only told, and written, where it is not the server's to follow the left.
			at: [first, ...others.filter((id) => this.board.look(id) !== undefined)],
			read: (raw) => (raw.trim() === "" ? undefined : Number(raw)),
			form: (value) => String(Math.round(value * 10) / 10),
		});
	}
	#choice(tag: Tag | undefined, what: ControlWhat, isLocked: boolean, name = ""): Control[] {
		const id = idOf(tag);
		const raws = (tag?.inner ?? []).filter((one) => one.name === "enum").map((one) => one.has.get("value") ?? "");
		if (id === undefined || raws.length < 2) return [];
		return this.#control({
			id: `item/${id}`,
			what,
			name,
			kind: "choice",
			low: 0,
			high: raws.length - 1,
			choices: raws.map(named),
			locked: isLocked,
			at: [id],
			read: (raw) => (raws.includes(raw) ? raws.indexOf(raw) : undefined),
			form: (value) => raws[value] ?? "",
		});
	}
	#control(spec: Parameters<Board<string>["control"]>[0]): Control[] {
		const control = this.board.control(spec);
		return control === undefined ? [] : [control];
	}
	/** Of the preamp, only what was seen set by a program: which other tags there are, and their ranges, nobody wrote down. */
	#preamp(source: Tag): Control[] {
		const mode = child(source, "mode");
		const modes = (mode?.inner ?? []).map((one) => one.has.get("value"));
		const id = idOf(mode);
		return [
			...(id !== undefined && modes.length === 2 && modes.includes("Inst") && modes.includes("Line")
				? this.#control({
						id: `item/${id}`,
						what: "hiz",
						kind: "switch",
						low: 0,
						high: 1,
						at: [id],
						read: (raw) => (raw === "Inst" ? 1 : raw === "Line" ? 0 : undefined),
						form: (value) => (value === 1 ? "Inst" : "Line"),
					})
				: this.#choice(mode, "other", false, "Mode")),
			...this.#switch([child(source, "pad")], "pad"),
			...this.#switch([child(source, "air")], "colour", "Air"),
			// Shown only.
			...this.#switch([child(source, "phantom") ?? child(source, "phantom-power")], "phantom", "", true),
		];
	}
	#meter(id: string, tags: readonly (Tag | undefined)[]): string {
		const places = tags.flatMap((tag) => idOf(child(tag, "meter")) ?? []);
		return this.board.meter(`${id}/level`, places, (raw) => Number(raw));
	}
	/** What a person called it, else what it is. */
	#nameOf(tag: Tag, isPair: boolean): string {
		return (
			named(this.board.look(idOf(child(tag, "nickname")) ?? "")) ||
			(isPair && named(tag.has.get("stereo-name"))) ||
			named(tag.has.get("name"))
		);
	}

	/** The mixes with the right side of each, which has the same name and none for the pair. */
	#mixes(): { left: Tag; right: Tag | undefined }[] {
		const all = child(this.#device?.about, "mixer", "mixes")?.inner.filter(({ name }) => name === "mix") ?? [];
		return all.flatMap((left, i) => {
			if (left.has.get("stereo-name") === "" || idOf(left) === undefined) return [];
			const next = all[i + 1];
			const isPair = next?.has.get("stereo-name") === "" && next.has.get("name") === left.has.get("name");
			return [{ left, right: isPair ? next : undefined }];
		});
	}
	mixes(): Mix[] {
		return this.#mixes().map(({ left }, i) => ({
			id: i === 0 ? "" : (idOf(left) ?? ""),
			name: named(left.has.get("name")),
		}));
	}

	strips(chosen: string): Strip[] {
		const about = this.#device?.about;
		if (about === undefined) return [];
		const strips: Strip[] = [];
		const clocking = child(about, "clocking");
		// Seen as choices, but never seen set by another program.
		const clock = [
			...this.#choice(child(clocking, "sample-rate"), "rate", true),
			...this.#choice(child(clocking, "clock-source"), "clock", true),
		];
		strips.push({ id: "device", side: "device", name: this.name, controls: clock, meter: "" });

		const sources = child(about, "inputs")?.inner ?? [];
		const slots = child(about, "mixer", "inputs")?.inner.filter(({ name }) => name === "input") ?? [];
		const mixes = this.#mixes();
		const mix = mixes.find(({ left }) => idOf(left) === chosen) ?? mixes[0];
		const lanes = (side: Tag | undefined) => side?.inner.filter(({ name }) => name === "input") ?? [];
		const [left, right] = [lanes(mix?.left), lanes(mix?.right)];
		const isPlaced = new Set<Tag>();
		const sourceOf = (slot: Tag | undefined) => this.board.look(idOf(child(slot, "source")) ?? "") ?? "";
		const isLinked = (slot: Tag | undefined) => this.#isOn(idOf(child(slot, "stereo")));
		/** The right sides: linked, without a source of their own. They follow their left ones, not always at once. */
		const rights = slots.flatMap((slot, i) => (isLinked(slot) && sourceOf(slot) === "" ? [i] : []));
		for (const [i, slot] of slots.entries()) {
			const from = sourceOf(slot);
			const at = sources.findIndex((one) => from !== "" && idOf(one) === from);
			const source = sources[at];
			if (source === undefined) continue;
			const next = isLinked(slot) ? rights.findIndex((one) => one > i) : -1;
			const both = [i, ...(next < 0 ? [] : rights.splice(next, 1))];
			const isPair = both.length > 1;
			const parts = (name: string) => [left, right].flatMap((side) => both.map((one) => child(side[one], name)));
			const partner = isPair ? sources[at + 1] : undefined;
			const preamp = isPlaced.has(source) ? [] : this.#preamp(source);
			isPlaced.add(source);
			strips.push({
				id: `lane/${i}`,
				side: source.name === "playback" ? "playback" : "input",
				name: this.#nameOf(source, isPair),
				controls: [
					...this.#level(parts("gain"), SILENCE, 6),
					...this.#switch(parts("mute"), "mute"),
					...this.#switch(parts("solo"), "solo"),
					...preamp,
				],
				meter: this.#meter(`lane/${i}`, [source, partner]),
			});
		}
		// Preamps that are not on a strip of the mix, such as the right side of a pair.
		for (const source of sources) {
			const id = idOf(source);
			if (id === undefined || isPlaced.has(source) || source.name === "playback") continue;
			const controls = this.#preamp(source);
			if (controls.length > 0)
				strips.push({
					id: `source/${id}`,
					side: "input",
					name: this.#nameOf(source, false),
					controls,
					meter: this.#meter(`source/${id}`, [source]),
				});
		}

		const knob = child(about, "monitoring", "hardware-controls");
		const [low, high] = [Number(knob?.has.get("min-gain") ?? SILENCE), Number(knob?.has.get("max-gain") ?? 0)];
		const isRange = Number.isFinite(low) && Number.isFinite(high) && low < high;
		// Not above 0 dB where the device does not say how far it goes.
		const [quiet, loud] = isRange ? [low, high] : [SILENCE, 0];
		const monitor = [
			...this.#level([child(knob, "gain")], quiet, loud),
			...this.#switch([child(knob, "mute")], "mute"),
			...this.#switch([child(knob, "dim")], "dim"),
		];
		if (monitor.length > 0)
			strips.push({ id: "monitor", side: "output", name: "Monitor", controls: monitor, meter: "" });
		const outputs = child(about, "outputs")?.inner ?? [];
		for (let i = 0; i < outputs.length; i++) {
			const output = outputs[i];
			const available = idOf(child(output, "available"));
			if (output === undefined || (available !== undefined && !this.#isOn(available))) continue;
			const isPair = this.#isOn(idOf(child(output, "stereo"))) && (output.has.get("stereo-name") ?? "") !== "";
			const both = isPair ? [output, outputs[i + 1]] : [output];
			if (isPair) i++;
			const id = `output/${idOf(child(output, "meter")) ?? i}`;
			const controls = [
				...this.#level(
					both.map((one) => child(one, "gain")),
					SILENCE,
					0,
				),
				...this.#switch(
					both.map((one) => child(one, "mute")),
					"mute",
				),
			];
			if (controls.length > 0)
				strips.push({
					id,
					side: "output",
					name: this.#nameOf(output, isPair),
					controls,
					meter: this.#meter(id, both),
				});
		}
		return strips;
	}

	write(id: string, value: number): void {
		const device = this.#device;
		const writes = this.board.writes(id, value);
		if (device === undefined || writes.length === 0 || !this.#isAllowed) return;
		const items = writes.map(({ place, raw }) => `<item id="${place}" value="${quoted(raw)}"/>`).join("");
		this.#socket?.send(framed(`<set devid="${device.id}">${items}</set>`));
		// The server does not say it to the one that said it.
		for (const { place, raw } of writes) this.board.hear(place, raw);
	}
}

export const focusriteDesk = ({
	ports = PORTS,
	folder = HOME,
	again,
	idle,
}: {
	ports?: readonly number[];
	folder?: string;
	again?: number;
	idle?: number;
} = {}): Desk => lineDesk(() => new FocusriteLine(ports, folder), { again, idle });
