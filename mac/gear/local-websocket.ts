// A small WebSocket client (RFC 6455) for programs on this Mac. Node's own keeps a message of any size in memory; this one
// ends when a message is larger than `MESSAGE_MOST`. Binary messages only, nothing compressed.
import { createHash, randomBytes } from "node:crypto";
import { type Ended, LOCAL, LocalSocket } from "./desk-line.ts";

const MESSAGE_MOST = 1024 * 1024;
const HEAD_MOST = 16 * 1024;
const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

export class LocalWebSocket {
	readonly #socket: LocalSocket;
	readonly #on: { open(): void; message(bytes: Buffer): void; ended(why: Ended): void };
	readonly #key = randomBytes(16).toString("base64");
	#isOpen = false;
	#pieces: Buffer[] = [];
	#size = 0;
	/** How many bytes the next step needs: without it every small piece would join all before it. */
	#needs = 1;
	/** The parts of a message that comes in several frames. */
	#parts: Buffer[] = [];
	#partsSize = 0;

	constructor(
		port: number,
		path: string,
		on: { open(): void; message(bytes: Buffer): void; ended(why: Ended): void },
	) {
		this.#on = on;
		this.#socket = new LocalSocket(port, {
			open: () =>
				this.#socket.send(
					`GET ${path} HTTP/1.1\r\nHost: ${LOCAL}:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${this.#key}\r\nSec-WebSocket-Version: 13\r\n\r\n`,
				),
			data: (bytes) => this.#data(bytes),
			ended: (why) => on.ended(why),
		});
	}

	close(): void {
		this.#pieces = [];
		this.#parts = [];
		this.#socket.close();
	}
	send(bytes: Buffer): void {
		if (this.#isOpen) this.#socket.send(frame(2, bytes));
	}

	#data(bytes: Buffer): void {
		this.#pieces.push(bytes);
		this.#size += bytes.length;
		if (this.#size < this.#needs) return;
		let rest = Buffer.concat(this.#pieces);
		if (!this.#isOpen) {
			const end = rest.indexOf("\r\n\r\n");
			if (end < 0) {
				if (rest.length > HEAD_MOST) throw new Error("this is not a WebSocket");
				this.#pieces = [rest];
				return;
			}
			this.#greeted(rest.subarray(0, end).toString("latin1"));
			rest = rest.subarray(end + 4);
		}
		this.#needs = 2;
		for (;;) {
			const taken = this.#frame(rest);
			if (taken === 0) break;
			rest = rest.subarray(taken);
		}
		this.#pieces = rest.length > 0 ? [Buffer.from(rest)] : [];
		this.#size = rest.length;
	}

	#greeted(head: string): void {
		const [first = "", ...lines] = head.split("\r\n");
		const status = Number(/^HTTP\/1\.1 (\d{3})/.exec(first)?.[1]);
		const accept = lines.find((line) => /^sec-websocket-accept:/i.test(line))?.replace(/^[^:]*:/, "");
		const right = createHash("sha1").update(`${this.#key}${GUID}`).digest("base64");
		if (status !== 101 || accept?.trim() !== right) {
			// MOTU's proxy answers 404 for a device that is not there.
			this.#socket.end(
				status === 404 ? { status: "missing", words: "" } : { status: "failed", words: first.slice(0, 100) },
			);
			return;
		}
		this.#isOpen = true;
		this.#on.open();
	}

	/** Reads one frame at the start of `bytes`: answers its length, or 0 when it is not all there. */
	#frame(bytes: Buffer): number {
		if (bytes.length < 2) return 0;
		const [first = 0, second = 0] = bytes;
		// A server never masks, and nothing was agreed on that would use the reserved bits.
		if ((first & 0x70) !== 0 || (second & 0x80) !== 0) throw new Error("this is not a WebSocket");
		const short = second & 0x7f;
		const head = short === 126 ? 4 : short === 127 ? 10 : 2;
		if (bytes.length < head) {
			this.#needs = head;
			return 0;
		}
		const length = short === 126 ? bytes.readUInt16BE(2) : short === 127 ? Number(bytes.readBigUInt64BE(2)) : short;
		if (length + this.#partsSize > MESSAGE_MOST) throw new Error("the message is too large");
		if (bytes.length < head + length) {
			this.#needs = head + length;
			return 0;
		}
		const body = bytes.subarray(head, head + length);
		const kind = first & 0x0f;
		if (kind === 8) this.#socket.end({ status: "waiting", words: "" });
		else if (kind === 9) this.#socket.send(frame(10, body.subarray(0, 125)));
		else if (kind === 0 || kind === 2 || kind === 1) {
			if (kind !== 0) {
				this.#parts = [];
				this.#partsSize = 0;
			}
			if ((first & 0x80) !== 0) {
				const whole = this.#parts.length === 0 ? body : Buffer.concat([...this.#parts, body]);
				this.#parts = [];
				this.#partsSize = 0;
				this.#on.message(whole);
			} else if (length > 0) {
				this.#parts.push(Buffer.from(body));
				this.#partsSize += length;
				if (this.#parts.length > 4_096) throw new Error("the message is too large");
			}
		}
		return head + length;
	}
}

/** A frame as a client sends it: masked. Never longer than 64 KB here. */
function frame(kind: number, body: Buffer): Buffer {
	const head = body.length < 126 ? Buffer.from([0x80 | kind, 0x80 | body.length]) : Buffer.alloc(4);
	if (body.length >= 126) {
		head.set([0x80 | kind, 0x80 | 126]);
		head.writeUInt16BE(body.length, 2);
	}
	const mask = randomBytes(4);
	return Buffer.concat([head, mask, body.map((byte, i) => byte ^ (mask[i & 3] ?? 0))]);
}
