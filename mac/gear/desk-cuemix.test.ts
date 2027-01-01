import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { Socket } from "node:net";
import { it, type TestContext } from "node:test";
import { ask, controlOf, isOn, move, reads, serve, stripOf, told, until } from "./desk-made-up.ts";
import { motuDesk } from "./desk-motu.ts";

const long = (value: number) => {
	const bytes = Buffer.alloc(4);
	bytes.writeInt32BE(value);
	return bytes;
};
const fixed = (value: number) => long(Math.round(value * 2 ** 24));
const parameter = (id: number, index: number, value: Buffer | number) => {
	const head = Buffer.alloc(4);
	head.writeUInt16BE(id, 0);
	head.writeUInt16BE(index, 2);
	return Buffer.concat([head, typeof value === "number" ? Buffer.from([value]) : value]);
};
const inFrame = (body: Buffer, first = 0x82) => {
	const head =
		body.length < 126
			? Buffer.from([first, body.length])
			: Buffer.from([first, 126, body.length >> 8, body.length & 255]);
	return Buffer.concat([head, body]);
};

/** MOTU's proxy: every line hears everything at the start, then the changes of the others. */
async function proxy(t: TestContext, serial: string, first: () => Buffer[]) {
	const heard: string[] = [];
	const ready = new Set<Socket>();
	const server = await serve(t, (line, bytes) => {
		if (!ready.has(line)) {
			const text = bytes.toString("latin1");
			const key = /Sec-WebSocket-Key: (.*)\r\n/.exec(text)?.[1] ?? "";
			if (!text.startsWith(`GET /${serial} `)) return void line.end("HTTP/1.1 404 Not Found\r\n\r\n");
			const accept = createHash("sha1").update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
			ready.add(line);
			line.write(
				`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
			);
			for (const one of first()) line.write(inFrame(one));
			return;
		}
		for (let at = 0; at + 6 <= bytes.length; ) {
			const length = (bytes[at + 1] ?? 0) & 127;
			const mask = bytes.subarray(at + 2, at + 6);
			const body = bytes.subarray(at + 6, at + 6 + length).map((byte, i) => byte ^ (mask[i & 3] ?? 0));
			heard.push(Buffer.from(body).toString("hex"));
			const told = Buffer.concat([body.subarray(0, 4), body.subarray(6)]);
			for (const one of ready) if (one !== line) one.write(inFrame(told));
			at += 6 + length;
		}
	});
	const tell = (...messages: Buffer[]) => {
		for (const line of ready) for (const one of messages) line.write(one);
	};
	return { ...server, heard, tell };
}
const text = (value: string) => Buffer.from(`${value}\0`);
const ultraLite = () => [
	Buffer.concat([parameter(21, 0, text("UL5L")), parameter(3, 0, text("UltraLite-mk5"))]),
	parameter(0xfffe, 2, 0),
	parameter(10, 0, long(48_000)),
	parameter(1000, 0, 0),
	parameter(1000, 2, 1),
	...[0, 1, 2, 3].flatMap((lane) =>
		[0, 10].flatMap((bus) => [
			parameter(1016, bus * 32 + lane, fixed(bus === 0 ? 1 : 0.25)),
			parameter(1017, bus * 32 + lane, fixed(0.5)),
			parameter(1019, bus * 32 + lane, 0),
		]),
	),
	parameter(5001, 0, 33),
	parameter(5003, 0, 0),
	parameter(5004, 0, 1),
	parameter(5000, 10, 20),
	parameter(5000, 11, 20),
	parameter(5011, 0, 45),
	parameter(5019, 0, 0),
	parameter(7777, 0, Buffer.alloc(9)),
	parameter(6000, 0, Buffer.alloc(128, 24)),
	parameter(0xffff, 0, 2),
];

it("shows and works an UltraLite mk5 through MOTU's program", async (t) => {
	const { port, heard, tell } = await proxy(t, "UL5L000001", ultraLite);
	const desk = motuDesk({ port, serials: async () => ["XX00000001", "UL5L000001"] });
	t.after(() => desk.close());
	const now = await until(async () => {
		const one = await desk.sync(ask());
		return one.status === "on" && one.strips?.some(({ name, meter }) => name === "Mic In 1" && meter !== "") && one;
	});
	assert.equal(now.name, "UltraLite-mk5");
	assert.deepEqual(
		[reads(now, "Mic In 1", "level"), reads(now, "Mic In 1", "pan"), reads(now, "Mic In 1", "gain")],
		[0, 0, 33],
	);
	assert.equal(told(now, stripOf(now, "Mic In 1").meter), -12);
	assert.equal(reads(now, "Main Out", "level"), -45);
	assert.equal(controlOf(now, "Mic In 1", "phantom").locked, true);
	assert.ok(
		!stripOf(now, "Main Out").controls.some(({ what }) => what === "mono"),
		"a value nobody told is not shown",
	);
	assert.ok(!now.strips?.some(({ name }) => name === "Line In 4"), "the right side of a pair");
	const phones = await desk.sync(ask({ mix: "10" }));
	assert.ok(Math.abs((reads(phones, "Mic In 1", "level") ?? 0) + 12.04) < 0.01);
	assert.deepEqual(heard, []);

	const send = (id: string, value: number) => move(desk, { sends: [{ id, value }] });
	await desk.sync(ask());
	await send(controlOf(now, "Main Out", "level").id, 12);
	await send(controlOf(now, "Phones", "level").id, -60);
	await send(controlOf(now, "Line In 3", "level").id, -100);
	await send(controlOf(now, "Mic In 1", "pan").id, 1);
	await send(controlOf(now, "Mic In 1", "phantom").id, 0);
	await send("5018/0", 1);
	const right = [
		"139300000001 00",
		"1388000a0001 3c",
		"1388000b0001 3c",
		"03f800020004 00000000",
		"03f800030004 00000000",
		"03f900000004 01000000",
	].map((one) => one.replace(" ", ""));
	await until(() => heard.length >= right.length);
	assert.deepEqual(heard, right);
	await until(async () => reads(await desk.sync(ask()), "Main Out", "level") === 0);
	// Turned on the device, in a message of two frames with a ping between them.
	const turned = parameter(5011, 0, 50);
	tell(inFrame(turned.subarray(0, 3), 0x02), inFrame(Buffer.from("x"), 0x89), inFrame(turned.subarray(3), 0x80));
	await until(async () => reads(await desk.sync(ask()), "Main Out", "level") === -50);
	tell(inFrame(parameter(0xffff, 0, 0)));
	await until(async () => (await desk.sync(ask())).status === "missing");
});

it("says of a MOTU that it has a password, is not known, or answers nonsense", async (t) => {
	const endsWith = async (serial: string, first: () => Buffer[]) => {
		const { port, heard } = await proxy(t, serial, first);
		const desk = motuDesk({ port, serials: async () => [serial] });
		t.after(() => desk.close());
		const now = await until(async () => {
			const one = await desk.sync(ask());
			return one.status !== "waiting" && one;
		});
		assert.deepEqual(heard, []);
		return now;
	};
	const locked = await endsWith("UL5L000002", () => [
		parameter(0xfffe, 2, 1),
		parameter(0xfffe, 0, text("UL5L000002")),
	]);
	assert.deepEqual([locked.status, /password/.test(locked.words)], ["asking", true]);
	const other = await endsWith("16A5000003", () => [parameter(21, 0, text("16A5")), parameter(5011, 0, 3)]);
	assert.deepEqual([other.status, other.words], ["failed", "this MOTU's mixer is not known yet: 16A5"]);
	const { port } = await serve(t, (line) => line.write("HTTP/1.1 101 OK\r\n\r\n"));
	const desk = motuDesk({ port, serials: async () => ["UL5L000004"] });
	t.after(() => desk.close());
	await until(async () => (await desk.sync(ask())).status === "failed");
});

it("ends when MOTU's program sends a message without measure", async (t) => {
	const { port, tell } = await proxy(t, "UL5L000005", ultraLite);
	const desk = motuDesk({ port, serials: async () => ["UL5L000005"], again: 60_000 });
	t.after(() => desk.close());
	await isOn(desk);
	tell(Buffer.from([0x82, 127, 0, 0, 1, 0, 0, 0, 0, 0]));
	const now = await until(async () => {
		const one = await desk.sync(ask());
		return one.status === "failed" && one;
	});
	assert.match(now.words, /too large/);
});

it("shows of an 828 what is known of it", async (t) => {
	const { port, heard } = await proxy(t, "828E000001", () => [
		parameter(5011, 0, 30),
		parameter(5001, 2, 6),
		parameter(5002, 2, 0),
		parameter(5000, 15, 10),
		parameter(5000, 11, 10),
		parameter(1016, 0, fixed(1)),
	]);
	const desk = motuDesk({ port, serials: async () => ["828E000001"] });
	t.after(() => desk.close());
	const now = await until(async () => {
		const one = await desk.sync(ask());
		return one.status === "on" && one.strips?.length === 3 && one;
	});
	assert.deepEqual(
		now.strips?.map(({ name }) => name),
		["In 3", "Main Out", "Phones 1"],
	);
	await move(desk, { sends: [{ id: controlOf(now, "In 3", "gain").id, value: 70 }] });
	await until(() => heard.length === 1);
	assert.deepEqual(heard, ["13890002000114"], "20 dB at most");
});
