import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer as createHttp, type ServerResponse } from "node:http";
import { it, type TestContext } from "node:test";
import { ask, controlOf, isOn, move, portOf, reads, stripOf, told, until } from "./desk-made-up.ts";
import { isNearAddress, motuDesk, motuPlace } from "./desk-motu.ts";

it("knows which addresses are of this network", () => {
	for (const good of ["192.168.1.20", "10.0.0.3", "172.31.9.9", "169.254.13.223", "127.0.0.1"])
		assert.ok(isNearAddress(good), good);
	for (const bad of ["8.8.8.8", "172.32.0.1", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "192.168.1", ""])
		assert.ok(!isNearAddress(bad), bad);
	assert.deepEqual(motuPlace(" http://169.254.13.223/0001f2fffe000001/ "), {
		host: "169.254.13.223",
		port: 80,
		path: "/0001f2fffe000001",
	});
	assert.deepEqual(motuPlace("my-1248.local.:8080"), { host: "my-1248.local", port: 8080, path: "" });
	for (const bad of [
		"motu.com",
		"8.8.8.8",
		"192.168.1.20:22",
		"https://10.0.0.3",
		"a@10.0.0.3",
		"10.0.0.3/a/b",
		"0x7f.1",
		"",
	])
		assert.equal(motuPlace(bad), undefined, bad);
});

const UID = "0001f2fffe000001";
const datastore = (): Record<string, string | number> => ({
	uid: UID,
	"ext/caps/mixer": "1.1.0",
	"ext/caps/meters": "0.0.0",
	[`avb/${UID}/entity_name`]: "Studio 1248",
	[`avb/${UID}/current_configuration`]: 0,
	[`avb/${UID}/cfg/0/sample_rates`]: "44100:48000",
	[`avb/${UID}/cfg/0/current_sampling_rate`]: 48_000,
	"ext/ibank/0/name": "Mic",
	"ext/ibank/0/calcCh": 2,
	"ext/ibank/0/ch/0/name": "Vox",
	"ext/ibank/0/ch/0/trim": 20,
	"ext/ibank/0/ch/0/trimRange": "0:63",
	"ext/ibank/0/ch/0/48V": 1,
	"ext/ibank/0/ch/0/pad": 0,
	"ext/ibank/0/ch/1/defaultName": "Mic 2",
	"ext/ibank/0/ch/1/trim": 5,
	"ext/ibank/0/ch/1/trimRange": "0:63",
	"ext/ibank/1/name": "Mix Post FX",
	"ext/ibank/1/calcCh": 3,
	"ext/ibank/2/name": "Mix Main",
	"ext/ibank/2/calcCh": 2,
	"ext/ibank/3/name": "Mix Aux",
	"ext/ibank/3/calcCh": 2,
	"ext/ibank/3/ch/0/name": "Vox phones",
	"ext/obank/0/name": "Phones",
	"ext/obank/0/calcCh": 2,
	"ext/obank/0/ch/0/defaultName": "Phones L",
	"ext/obank/0/ch/0/stereoTrim": -24,
	"ext/obank/0/ch/0/stereoTrimRange": "-127:0",
	"ext/obank/1/name": "Mix In",
	"ext/obank/1/calcCh": 3,
	"ext/obank/1/ch/0/name": "Voice",
	"ext/obank/1/ch/0/src": "0:0",
	"ext/obank/1/ch/1/name": "Mac",
	"ext/obank/1/ch/1/src": "",
	...Object.fromEntries(
		["1:0", "2:0", "2:1"].flatMap((format, i) => [
			[`mix/chan/${i}/config/format`, format],
			[`mix/chan/${i}/matrix/fader`, i === 0 ? 0.5 : 0],
			[`mix/chan/${i}/matrix/pan`, 0],
			[`mix/chan/${i}/matrix/mute`, 0],
			[`mix/chan/${i}/matrix/solo`, 0],
			[`mix/chan/${i}/matrix/aux/0/send`, 1],
		]),
	),
	"mix/main/0/matrix/fader": 1,
	"mix/main/0/matrix/mute": 0,
	"mix/aux/0/config/format": "2:0",
	"mix/aux/0/matrix/fader": 1,
	"mix/aux/1/config/format": "2:1",
	"mix/aux/1/matrix/fader": 0,
});

async function avb(t: TestContext) {
	const store = datastore();
	const asked: string[] = [];
	const writes: unknown[] = [];
	let tag = 100;
	const waiting = new Set<ServerResponse>();
	const change = (some: Record<string, string | number>) => {
		Object.assign(store, some);
		tag++;
		for (const one of waiting) one.setHeader("ETag", tag).end(JSON.stringify(some));
		waiting.clear();
	};
	/** Held back while a test wants a slow device. */
	const held: (() => void)[] = [];
	const state = { isSlow: false, redirect: "" };
	const server = createHttp((question, answer) => {
		asked.push(`${question.method} ${question.url}`);
		let body = "";
		question.on("data", (piece) => {
			body += piece;
		});
		question.on("end", () => {
			if (state.redirect !== "") return answer.writeHead(302, { Location: state.redirect }).end();
			if (question.url?.startsWith("/meters"))
				return answer
					.setHeader("ETag", 1)
					.end(JSON.stringify({ "mix/level/3": [500, 0, 0, 1000, 10, 0, 0], other: [9] }));
			if (question.method === "GET") {
				if (question.headers["if-none-match"] !== String(tag))
					return answer.setHeader("ETag", tag).end(JSON.stringify(store));
				waiting.add(answer);
				return undefined;
			}
			const done = () => {
				const some = JSON.parse(new URLSearchParams(body).get("json") ?? "") as Record<string, number>;
				writes.push(some);
				answer.end();
				change(some);
			};
			if (state.isSlow) held.push(done);
			else done();
			return undefined;
		});
	});
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	t.after(() => {
		server.closeAllConnections();
		server.close();
	});
	return { device: `127.0.0.1:${portOf(server)}`, asked, writes, change, held, state };
}

it("shows a MOTU of the network with preamps on the channels they feed", async (t) => {
	const { device, writes } = await avb(t);
	const desk = motuDesk({ serials: async () => [] });
	t.after(() => desk.close());
	await isOn(desk, { device });
	const now = await until(async () => {
		const one = await desk.sync(ask({ device }));
		return stripOf(one, "Voice").meter !== "" && one;
	});
	assert.equal(now.name, "Studio 1248");
	assert.deepEqual(
		now.strips?.map(({ side, name }) => `${side} ${name}`),
		[
			"device Studio 1248",
			"input Voice",
			"input Mac",
			"input Mic 2",
			"output Main",
			"output Vox phones",
			"output Phones L",
		],
	);
	assert.ok(Math.abs((reads(now, "Voice", "level") ?? 0) + 6.02) < 0.01, "half is -6 dB");
	assert.equal(reads(now, "Mac", "level"), -100);
	assert.deepEqual([controlOf(now, "Voice", "gain").high, reads(now, "Voice", "gain")], [63, 20]);
	assert.equal(controlOf(now, "Voice", "phantom").locked, true);
	assert.ok(Math.abs((told(now, stripOf(now, "Voice").meter) ?? 0) + 6.02) < 0.01);
	assert.equal(told(now, stripOf(now, "Main").meter), 0, "behind the three channels");
	assert.deepEqual(now.mixes, [
		{ id: "", name: "Main" },
		{ id: "aux/0", name: "Vox phones" },
	]);
	assert.deepEqual(writes, []);
});

it("writes to a MOTU one request at a time, the last value only", async (t) => {
	const { device, writes, held, state, change } = await avb(t);
	const desk = motuDesk({ serials: async () => [] });
	t.after(() => desk.close());
	await isOn(desk, { device });
	const send = (id: string, value: number) => move(desk, { device, sends: [{ id, value }] });
	state.isSlow = true;
	await send("mix/chan/0/matrix/fader", 0);
	await until(() => held.length === 1);
	for (let db = -1; db > -12; db--) await send("mix/chan/0/matrix/fader", db);
	await send("mix/main/0/matrix/fader", 99);
	await send("ext/ibank/0/ch/0/48V", 0);
	await send("ext/ibank/0/ch/0/trim", 30.4);
	await send("mix/chan/0/matrix/fader", -200);
	assert.equal(held.length, 1);
	state.isSlow = false;
	held[0]?.();
	await until(() => writes.length === 2);
	assert.deepEqual(writes, [
		{ "mix/chan/0/matrix/fader": 1 },
		{ "mix/chan/0/matrix/fader": 0, "mix/main/0/matrix/fader": 10 ** (12 / 20), "ext/ibank/0/ch/0/trim": 30 },
	]);
	change({ "mix/chan/0/matrix/mute": 1, "ext/obank/1/ch/0/name": "Singer" });
	const now = await until(async () => {
		const one = await desk.sync(ask({ device }));
		return one.strips?.some(({ name }) => name === "Singer") && one;
	});
	assert.equal(reads(now, "Singer", "mute"), 1);
	// Someone else holds the device: MOTU asks to leave it alone.
	change({ [`avb/${UID}/acquired_id`]: "0011" });
	await until(async () => controlOf(await desk.sync(ask({ device })), "Singer", "level").locked);
	await send("mix/chan/0/matrix/mute", 0);
	await until(() => writes.length === 2);
});

it("leads nowhere else than to the address in the network", async (t) => {
	const { device, state, asked } = await avb(t);
	const other = await avb(t);
	state.redirect = `http://${other.device}/datastore`;
	const ending = async (at: string, look?: (host: string) => Promise<string>) => {
		const desk = motuDesk({ serials: async () => [], ...(look ? { look } : {}) });
		t.after(() => desk.close());
		return until(async () => {
			const one = await desk.sync(ask({ device: at }));
			return one.status !== "waiting" && one;
		});
	};
	assert.match((await ending(device)).words, /answered 302/);
	assert.equal(asked.length, 1);
	assert.deepEqual(other.asked, []);
	assert.match((await ending("93.184.216.34")).words, /local network/);
	assert.match((await ending("my-1248.local", async () => "93.184.216.34")).words, /local network/);
});
