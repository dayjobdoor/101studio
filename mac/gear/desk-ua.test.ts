import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type Socket } from "node:net";
import { it, type TestContext } from "node:test";
import { ask, controlOf, isOn, move, portOf, reads, serve, stripOf, told, until } from "./desk-made-up.ts";
import { uaDesk } from "./desk-ua.ts";
import type { Control } from "./desks.ts";

type Properties = Record<string, { value?: unknown } & Record<string, unknown>>;
const level = (value: number, more = {}) => ({ type: "float", min: -144, max: 12, default: 0, value, ...more });
const flag = (value: boolean, more = {}) => ({ type: "bool", value, ...more });
const words = (value: string, more = {}) => ({ type: "string", value, ...more });

/** An engine with two units. Nothing has the number it has on a real one: the tree alone says what is what. */
function apollo(): Map<string, Properties> {
	const tree = new Map<string, Properties>();
	const strip = (at: string, name: string, io: string, more: Properties = {}) => {
		tree.set(at, {
			Name: words(name),
			StereoName: words(`${name}/2`),
			Stereo: flag(false),
			IOType: words(io),
			Active: flag(true, { readonly: true }),
			ChannelHidden: flag(false),
			EnabledByUser: flag(true),
			FaderLevel: level(-6),
			Mute: flag(false),
			Solo: flag(false),
			Pan: { type: "float", min: -1, max: 1, value: 0 },
			Pan2: { type: "float", min: -1, max: 1, value: 0 },
			...more,
		});
		tree.set(`${at}/meters/0`, { MeterLevel: { type: "float", min: -77, max: 0, value: -20 } });
		tree.set(`${at}/meters/1`, { MeterLevel: { type: "float", min: -77, max: 0, value: -12 } });
		for (const [i, id] of ["cue3", "cue1", "aux1"].entries())
			tree.set(`${at}/sends/${i + 4}`, {
				ID: words(id),
				Name: words(id.toUpperCase()),
				Gain: level(-30),
				Pan: { type: "float", min: -1, max: 1, value: 0 },
				Bypass: flag(false),
			});
	};
	tree.set("", {
		SampleRate: {
			type: "int",
			value: 48_000,
			values: [
				{ value: 44_100, string: "44.1 kHz", enabled: true },
				{ value: 48_000, string: "48 kHz", enabled: true },
				{ value: 192_000, string: "192 kHz", enabled: false },
			],
		},
		ClockSource: words("Internal", { values: ["Internal", "ADAT"] }),
		AppCommand: { type: "int64", value: 0 },
	});
	for (const [i, order] of [
		[3, 1],
		[5, 0],
	] as const)
		tree.set(`/devices/${i}`, {
			DeviceName: words(order === 0 ? "Apollo A" : "Apollo B"),
			DeviceOnline: flag(true),
			MultiUnitOrder: { type: "int", value: order },
			CueBusCount: { type: "int", value: 2 },
		});
	strip("/devices/5/inputs/11", "VOX", "Mic");
	strip("/devices/5/inputs/2", "KEYS", "Line", {
		Stereo: flag(true),
		Pan: { type: "float", min: -1, max: 1, value: -1 },
		Pan2: { type: "float", min: -1, max: 1, value: 1 },
	});
	strip("/devices/5/inputs/3", "RIGHT", "Line", { Active: flag(false) });
	strip("/devices/5/inputs/7", "MAC", "Virtual");
	strip("/devices/3/inputs/0", "VOX", "Mic");
	tree.set("/devices/5/inputs/11/preamps/0", {
		Gain: { type: "float", min: -144, max: 65, default: 10, value: 30 },
		"48V": flag(true, { enabled: true }),
		Pad: flag(false, { enabled: true }),
		Phase: flag(false),
		LowCut: flag(false),
		HiZ: flag(false),
	});
	tree.set("/devices/5/outputs/0", {
		Name: words("MONITOR"),
		IOType: words("Monitor"),
		Active: flag(false),
		CRMonitorLevel: { type: "float", min: -96, max: 0, value: -30 },
		Mute: flag(false),
		DimOn: flag(false),
		MixToMono: flag(false),
		MixInSource: words("mon", { values: ["mon", "cue1", "cue2", "cue3"] }),
	});
	return tree;
}

async function engine(t: TestContext) {
	const tree = apollo();
	const said: string[] = [];
	const kept = new Map<Socket, string>();
	const follows = new Set<string>();
	const reply = (line: Socket, what: unknown) => line.write(`${JSON.stringify(what)}\0`);
	const server = await serve(t, (line, bytes) => {
		const messages = `${kept.get(line) ?? ""}${bytes}`.split("\0");
		kept.set(line, messages.pop() ?? "");
		for (const message of messages) {
			const [verb, path = "", ...rest] = message.split(" ");
			if (verb !== "get") said.push(message);
			const at = path === "/" ? "" : path;
			if (verb === "get") {
				const children = new Set(
					[...tree.keys()]
						.filter((one) => one.startsWith(`${at}/`))
						.map((one) => one.slice(at.length + 1).split("/")[0]),
				);
				if (!tree.has(at) && children.size === 0) reply(line, { path, error: "Unable to resolve path for get." });
				else
					reply(line, {
						path,
						data: {
							properties: tree.get(at) ?? {},
							children: Object.fromEntries([...children].map((one) => [one, {}])),
						},
					});
			} else if (verb === "subscribe") follows.add(path);
			else if (verb === "set") change(path.replace(/\/value$/, ""), JSON.parse(rest.join(" ")));
		}
	});
	const change = (place: string, value: unknown) => {
		const cut = place.lastIndexOf("/");
		const one = tree.get(place.slice(0, cut))?.[place.slice(cut + 1)];
		assert.ok(one, place);
		one.value = value;
		if (follows.has(place)) for (const line of server.lines) reply(line, { path: `${place}/value`, data: value });
	};
	const sets = () => said.filter((message) => !message.startsWith("subscribe "));
	return { ...server, tree, change, sets };
}
const VOX = "/devices/5/inputs/11";

it("shows an Apollo by what its tree says: two units, linked channels, mixes, the monitor output", async (t) => {
	const { port, sets } = await engine(t);
	const desk = uaDesk({ port });
	t.after(() => desk.close());
	const now = await isOn(desk);
	assert.equal(now.name, "Apollo A + Apollo B");
	assert.deepEqual(
		now.strips?.map(({ side, name }) => `${side} ${name}`),
		["device Apollo A + Apollo B", "input KEYS/2", "playback MAC", "input VOX", "input VOX #2", "output MONITOR"],
	);
	assert.deepEqual(now.mixes, [
		{ id: "", name: "MONITOR" },
		{ id: "cue1", name: "CUE1" },
		{ id: "aux1", name: "AUX1" },
	]);
	assert.equal(reads(now, "VOX", "level"), -6);
	assert.equal(told(now, stripOf(now, "VOX").meter), -20);
	assert.equal(told(now, stripOf(now, "KEYS/2").meter), -12, "the louder side of a pair");
	assert.deepEqual(
		stripOf(now, "KEYS/2")
			.controls.filter(({ what }) => what === "pan")
			.map(({ id }) => told(now, id)),
		[-1, 1],
	);
	const gain = controlOf(now, "VOX", "gain");
	assert.deepEqual([gain.low, gain.high, told(now, gain.id)], [10, 65, 30]);
	assert.deepEqual([controlOf(now, "VOX", "phantom").locked, reads(now, "VOX", "phantom")], [true, 1]);
	const rate = controlOf(now, "Apollo A + Apollo B", "rate");
	assert.deepEqual([rate.choices, told(now, rate.id)], [["44.1 kHz", "48 kHz"], 1]);
	assert.deepEqual(controlOf(now, "MONITOR", "source").choices, ["mon", "cue1", "cue2"]);
	const cue = await desk.sync(ask({ mix: "cue1" }));
	assert.equal(reads(cue, "VOX", "level"), -30);
	assert.deepEqual(sets(), [], "looking changes nothing");
});

it("works an Apollo within its ranges, and hears what others change", async (t) => {
	const { port, sets, change } = await engine(t);
	const desk = uaDesk({ port });
	t.after(() => desk.close());
	const now = await isOn(desk);
	const id = (name: string, what: Control["what"]) => controlOf(now, name, what).id;
	const cue = controlOf(await desk.sync(ask({ mix: "cue1" })), "VOX", "level").id;
	await move(desk, { mix: "cue1", sends: [{ id: cue, value: -9 }] });
	await move(desk, {
		sends: [
			{ id: id("MONITOR", "level"), value: 20 },
			{ id: id("MONITOR", "dim"), value: 1 },
			{ id: id("VOX", "gain"), value: 0 },
			{ id: id("VOX", "phantom"), value: 0 },
			{ id: id("MONITOR", "source"), value: 1 },
			{ id: id("Apollo A + Apollo B", "rate"), value: 0 },
			{ id: "/AppCommand", value: 1 },
		],
	});
	const right = [
		`set ${VOX}/sends/5/Gain/value -9`,
		"set /devices/5/outputs/0/CRMonitorLevel/value 0",
		"set /devices/5/outputs/0/DimOn/value true",
		`set ${VOX}/preamps/0/Gain/value 10`,
		'set /devices/5/outputs/0/MixInSource/value "cue1"',
		"set /SampleRate/value 44100",
	];
	await until(() => sets().length >= right.length);
	assert.deepEqual(sets(), right);
	change(`${VOX}/Mute`, true);
	change(`${VOX}/Name`, "SINGER");
	const later = await until(async () => {
		const one = await desk.sync(ask());
		return one.strips?.some(({ name }) => name === "SINGER") && one;
	});
	assert.equal(reads(later, "SINGER", "mute"), 1);
	assert.deepEqual(sets(), right);
});

it("comes back after the engine did, and says when there is none", async (t) => {
	const { port, cut, sets } = await engine(t);
	const desk = uaDesk({ port, again: 0 });
	t.after(() => desk.close());
	const now = await isOn(desk);
	await move(desk, { sends: [{ id: `${VOX}/Mute`, value: 1 }] });
	await until(() => sets().length === 1);
	cut();
	await until(async () => (await desk.sync(ask({ since: now.version }))).status !== "on");
	assert.equal(reads(await isOn(desk, { since: now.version }), "VOX", "mute"), 1);
	assert.equal(sets().length, 1);
	const none = createServer().listen(0, "127.0.0.1");
	await once(none, "listening");
	const free = portOf(none);
	none.close();
	await once(none, "close");
	const alone = uaDesk({ port: free });
	t.after(() => alone.close());
	assert.equal(
		(
			await until(async () => {
				const one = await alone.sync(ask());
				return one.status !== "waiting" && one;
			})
		).status,
		"missing",
	);
});

it("survives rubbish and a message without an end", async (t) => {
	let sent = 0;
	const { port } = await serve(
		t,
		() => {},
		(line) => {
			line.write('nonsense\0{"path":\0[]\0{"path":"/","data":7}\0{"path":"/x/value","data":{"a":1}}\0');
			const more = () => {
				while (!line.destroyed && line.write(Buffer.alloc(256 * 1024, 65))) sent += 256 * 1024;
				sent += 256 * 1024;
			};
			line.on("drain", more);
			more();
		},
	);
	const desk = uaDesk({ port });
	t.after(() => desk.close());
	const now = await until(async () => {
		const one = await desk.sync(ask());
		return one.status === "failed" && one;
	});
	assert.match(now.words, /without an end/);
	assert.ok(sent < 40 * 1024 * 1024, `${sent} bytes were taken`);
});
