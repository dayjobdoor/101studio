// Works RME's TotalMix FX on this Mac through OSC, as RME's table of commands (version 1.96) has it. TotalMix sends every
// change it makes, and what it shows is kept here by address. It is reached on this Mac only.
import { createSocket, type Socket } from "node:dgram";

export type Value = number | string;
export type Sent = { readonly at: string; readonly value: number };
export type TotalMixNow = {
	readonly status: "off" | "waiting" | "on" | "failed";
	readonly words: string;
	readonly version: number;
	readonly values: { readonly at: string; readonly value: Value }[];
};

const HERE = "127.0.0.1";
/** TotalMix answers something every second (its meters or a sign of life); without it for this long it is gone. */
const GONE = 5_000;
/** Of page 1 and 3, and the page-less commands. Phantom power is left out: switched by mistake it can hurt a microphone. */
const ALLOWED =
	/^\/(?:setSubmix|setBankStart|loadQuickWorkspace|1\/(?:bus(?:Input|Playback|Output)|(?:track|bank)[+-]|global(?:Mute|Solo)|main(?:Dim|Mono|Talkback|SpeakerB|Recall|ExtIn)|mastervolume|(?:volume|pan)\d{1,2}|(?:mute|solo|cue)\/1\/\d{1,2})|3\/(?:snapshots\/[1-8]\/1|reverbEnable|echoEnable|undo|redo))$/;

const padded = (text: string): Buffer => {
	const bytes = Buffer.from(`${text}\0`, "utf8");
	return Buffer.concat([bytes, Buffer.alloc((4 - (bytes.length % 4)) % 4)]);
};
export function oscMessage(address: string, value: number): Buffer {
	const number = Buffer.alloc(4);
	number.writeFloatBE(value);
	return Buffer.concat([padded(address), padded(",f"), number]);
}

/** The messages of an OSC packet: one, or a bundle of them. Anything malformed is passed over. */
export function oscMessages(packet: Buffer): { at: string; value: Value }[] {
	const text = (from: number): [string, number] | undefined => {
		const end = packet.indexOf(0, from);
		return end < 0 ? undefined : [packet.toString("utf8", from, end), (end + 4) & ~3];
	};
	const first = text(0);
	if (first === undefined) return [];
	if (first[0] === "#bundle") {
		const found: { at: string; value: Value }[] = [];
		for (let at = 16; at + 4 <= packet.length; ) {
			const size = packet.readInt32BE(at);
			if (size <= 0 || at + 4 + size > packet.length) break;
			found.push(...oscMessages(packet.subarray(at + 4, at + 4 + size)));
			at += 4 + size;
		}
		return found;
	}
	const types = text(first[1]);
	if (!first[0].startsWith("/") || types === undefined) return [];
	const [kind, start] = types;
	if (kind[1] === "s") {
		const value = text(start);
		return value === undefined ? [] : [{ at: first[0], value: value[0] }];
	}
	if (start + 4 > packet.length) return [];
	if (kind[1] === "f") return [{ at: first[0], value: packet.readFloatBE(start) }];
	return kind[1] === "i" ? [{ at: first[0], value: packet.readInt32BE(start) }] : [];
}

export class TotalMix {
	#socket: Socket | undefined;
	#ports = "";
	#to = 0;
	#status: TotalMixNow["status"] = "off";
	#words = "";
	#heardAt = 0;
	#version = 0;
	#values = new Map<string, { value: Value; version: number }>();
	#idle: NodeJS.Timeout | undefined;
	#failedAt = 0;
	readonly #again: number;

	/** `again`: how long after a line could not be opened it is tried anew. */
	constructor(again = 3_000) {
		this.#again = again;
	}

	#open(to: number, from: number): void {
		// A line that is tried anew says why it failed until it is open.
		const [failed, words] = [this.#status === "failed", this.#words];
		this.close();
		this.#to = to;
		this.#ports = `${to}:${from}`;
		this.#status = failed ? "failed" : "waiting";
		this.#words = failed ? words : "";
		const socket = createSocket("udp4");
		this.#socket = socket;
		socket.on("error", (error) => {
			if (this.#socket !== socket) return;
			this.#status = "failed";
			this.#words = error.message.slice(0, 300);
			this.#failedAt = Date.now();
			this.#socket = undefined;
			socket.close();
		});
		socket.on("message", (packet, { address }) => {
			if (address !== HERE) return;
			this.#heardAt = Date.now();
			this.#version++;
			for (const { at, value } of oscMessages(packet))
				if (this.#values.get(at)?.value !== value && (this.#values.has(at) || this.#values.size < 2_000))
					this.#values.set(at, { value, version: this.#version });
		});
		socket.bind(from, HERE, () => {
			if (this.#socket === socket) [this.#status, this.#words] = ["waiting", ""];
			// Choosing a page makes TotalMix send all of it: first the snapshots, then the mixer, which stays chosen.
			this.#send("/3/globalMute", undefined);
			this.#send("/1/busOutput", 1);
		});
	}

	#send(at: string, value: number | undefined): void {
		this.#socket?.send(oscMessage(at, value ?? 0), this.#to, HERE, () => {});
	}

	/** Sends `sends`, and answers what changed since `since`. The line closes by itself when nobody asks for a while. */
	sync({ to, from, sends, since }: { to: number; from: number; sends: readonly Sent[]; since: number }): TotalMixNow {
		// The port may have been another program's for a while: a line that could not be opened is tried again.
		const isDue = this.#status !== "failed" || Date.now() - this.#failedAt >= this.#again;
		if (this.#ports !== `${to}:${from}` || (this.#socket === undefined && isDue)) this.#open(to, from);
		clearTimeout(this.#idle);
		this.#idle = setTimeout(() => this.close(), 60_000);
		this.#idle.unref();
		for (const { at, value } of sends) if (ALLOWED.test(at)) this.#send(at, value);
		const silent = Date.now() - this.#heardAt > GONE;
		const status = this.#status === "failed" ? "failed" : silent ? "waiting" : "on";
		if (status === "waiting" && sends.length === 0 && this.#socket !== undefined) this.#knock();
		return {
			status,
			words: this.#words,
			version: this.#version,
			values: [...this.#values].flatMap(([at, one]) => (one.version > since ? [{ at, value: one.value }] : [])),
		};
	}

	#knocked = 0;
	/** TotalMix may start after the studio: asks for its page again now and then. */
	#knock(): void {
		if (Date.now() - this.#knocked < 2_000) return;
		this.#knocked = Date.now();
		this.#send("/1/busOutput", 1);
	}

	close(): void {
		clearTimeout(this.#idle);
		const socket = this.#socket;
		this.#socket = undefined;
		socket?.close();
		this.#status = "off";
		this.#words = "";
		this.#ports = "";
		this.#heardAt = 0;
		this.#values.clear();
	}
}

const KEY = Symbol.for("hotmilk.dj.totalmix");
const kept = globalThis as unknown as Record<symbol, TotalMix | undefined>;
kept[KEY]?.close();
kept[KEY] = new TotalMix();
export const totalMix = (): TotalMix => kept[KEY] as TotalMix;
