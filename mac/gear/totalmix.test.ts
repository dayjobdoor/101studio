import assert from "node:assert/strict";
import { createSocket } from "node:dgram";
import { once } from "node:events";
import { after, it } from "node:test";
import { oscMessage, oscMessages, TotalMix } from "./totalmix.ts";

const mixer = createSocket("udp4");
const totalMix = new TotalMix();
after(() => {
	mixer.close();
	totalMix.close();
});
const text = (address: string, value: string) => {
	const pad = (one: string) => Buffer.from(one.padEnd((one.length + 4) & ~3, "\0"));
	return Buffer.concat([pad(address), pad(",s"), pad(value)]);
};
const bundle = (...messages: Buffer[]) =>
	Buffer.concat([
		Buffer.from("#bundle\0"),
		Buffer.alloc(8),
		...messages.flatMap((message) => {
			const size = Buffer.alloc(4);
			size.writeInt32BE(message.length);
			return [size, message];
		}),
	]);

it("reads OSC, bundled, single or broken", () => {
	assert.deepEqual(oscMessages(oscMessage("/1/volume1", 0.5)), [{ at: "/1/volume1", value: 0.5 }]);
	assert.deepEqual(oscMessages(bundle(text("/1/trackname1", "AN 1/2"), oscMessage("/1/mainDim", 1))), [
		{ at: "/1/trackname1", value: "AN 1/2" },
		{ at: "/1/mainDim", value: 1 },
	]);
	assert.deepEqual(oscMessages(Buffer.from("rubbish")), []);
	assert.deepEqual(oscMessages(bundle(text("/a", "b")).subarray(0, 22)), []);
});

it("works a TotalMix, its phantom power excepted", async () => {
	mixer.bind(0, "127.0.0.1");
	await once(mixer, "listening");
	const heard: { at: string; value: number | string }[] = [];
	const answerTo = createSocket("udp4");
	answerTo.bind(0, "127.0.0.1");
	await once(answerTo, "listening");
	const from = answerTo.address().port;
	answerTo.close();
	mixer.on("message", (packet) => {
		heard.push(...oscMessages(packet));
		mixer.send(bundle(text("/1/trackname1", "Main"), oscMessage("/1/volume1", 0.8)), from, "127.0.0.1");
	});
	const to = mixer.address().port;
	const sync = (sends: { at: string; value: number }[], since = 0) => totalMix.sync({ to, from, sends, since });
	assert.equal(sync([]).status, "waiting");
	let now = sync([]);
	for (let i = 0; i < 100 && now.status !== "on"; i++) {
		await new Promise((resolve) => setTimeout(resolve, 20));
		now = sync([]);
	}
	assert.equal(now.status, "on");
	assert.equal(now.values.find(({ at }) => at === "/1/trackname1")?.value, "Main");
	assert.deepEqual(sync([], now.version).values, [], "only what is new");
	sync([
		{ at: "/1/volume3", value: 0.25 },
		{ at: "/1/phantom/1/1", value: 1 },
		{ at: "/3/snapshots/8/1", value: 1 },
	]);
	// The last one sent: what came before it has arrived by then.
	const isLastHeard = () => heard.some(({ at }) => at === "/3/snapshots/8/1");
	for (let i = 0; i < 100 && !isLastHeard(); i++) await new Promise((resolve) => setTimeout(resolve, 20));
	assert.ok(isLastHeard());
	assert.ok(heard.some(({ at, value }) => at === "/1/volume3" && value === 0.25));
	assert.ok(!heard.some(({ at }) => at.includes("phantom")));
});

it("opens the line once the port another program had is free", async () => {
	const other = createSocket("udp4");
	other.bind(0, "127.0.0.1");
	await once(other, "listening");
	const from = other.address().port;
	const line = new TotalMix(0);
	const sync = () => line.sync({ to: 1, from, sends: [], since: 0 });
	const until = async (status: string) => {
		for (let i = 0; i < 200 && sync().status !== status; i++) await new Promise((resolve) => setTimeout(resolve, 10));
		return sync();
	};
	try {
		assert.match((await until("failed")).words, /EADDRINUSE/);
		other.close();
		await once(other, "close");
		assert.deepEqual(await until("waiting"), { status: "waiting", words: "", version: 0, values: [] });
	} finally {
		line.close();
	}
});
