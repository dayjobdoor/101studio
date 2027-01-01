import assert from "node:assert/strict";
import { it } from "node:test";
import { macDesk } from "./desk-mac.ts";
import type { Gear, Order } from "./gear.ts";

/** A device's line as the studio's program would be: it keeps the orders, and says what the test has it say. */
function device() {
	const orders: Order[] = [];
	let listener: ((said: Record<string, unknown>) => void) | undefined;
	const line = {
		runs: true,
		device: (id: string) => (id === "usb" ? { name: "Any Interface" } : undefined),
		listen: (one: typeof listener) => {
			listener = one;
		},
		order: (some: readonly Order[]) => orders.push(...some),
	};
	return {
		desk: macDesk(() => line as unknown as Gear),
		line,
		orders,
		say: (said: object) => listener?.({ ...said }),
	};
}
const control = (id: string, what: string, more = {}) => ({
	id,
	what,
	name: "",
	kind: "slider",
	low: -60,
	high: 0,
	choices: [],
	locked: false,
	...more,
});
const MIXER = {
	t: "mixer",
	id: "usb",
	strips: [
		{
			id: "input-1",
			side: "input",
			name: "Mic 1",
			controls: [
				control("gain", "gain"),
				control("48", "phantom", { kind: "switch", low: 0, high: 1, locked: true }),
				control("blank", "other"),
			],
		},
		{ id: "input-2", side: "input", name: "", controls: [control("nameless", "other")] },
	],
	values: { gain: -20, "48": 1 },
};
const ask = (more = {}) => ({ device: "usb", mix: "", sends: [], since: 0, ...more });
const told = async (one: ReturnType<typeof device>) => {
	await one.desk.sync(ask());
	one.say(MIXER);
	return one;
};

it("shows what a device lets one set, without controls that say nothing", async () => {
	const { desk } = await told(device());
	const { status, name, strips, values } = await desk.sync(ask());
	assert.deepEqual([status, name], ["on", "Any Interface"]);
	assert.deepEqual(
		strips?.map(({ name, controls }) => [name, controls.map(({ what }) => what)]),
		[["Mic 1", ["gain", "phantom"]]],
	);
	assert.deepEqual(values, [
		{ id: "48", value: 1 },
		{ id: "gain", value: -20 },
	]);
});
it("tells only what changed since, also when the change was made on the device", async () => {
	const { desk, say } = await told(device());
	const { version } = await desk.sync(ask());
	say({ t: "level", id: "usb", values: { gain: -12 } });
	const { strips, values } = await desk.sync(ask({ since: version }));
	assert.equal(strips, undefined);
	assert.deepEqual(values, [{ id: "gain", value: -12 }]);
});
it("sets a control within its range, and never 48 V nor one it does not know", async () => {
	const { desk, orders } = await told(device());
	await desk.sync(
		ask({
			sends: [
				{ id: "gain", value: 40 },
				{ id: "48", value: 0 },
				{ id: "made up", value: 1 },
			],
		}),
	);
	assert.deepEqual(
		orders.filter((order) => order.do === "set"),
		[{ do: "set", id: "usb", control: "gain", value: 0 }],
	);
});
it("sets nothing before the device said how it stands", async () => {
	const { desk, orders } = device();
	const { status } = await desk.sync(ask({ sends: [{ id: "gain", value: -3 }] }));
	assert.equal(status, "waiting");
	assert.ok(!orders.some((order) => order.do === "set"));
});
it("says so when the device is gone, and shows it whole when it is back", async () => {
	const one = await told(device());
	assert.equal((await one.desk.sync(ask({ device: "gone" }))).status, "missing");
	one.desk.close();
	await one.desk.sync(ask());
	one.say(MIXER);
	const { strips, values } = await one.desk.sync(ask({ since: 1 }));
	assert.deepEqual([strips?.length, values.length], [1, 2]);
});
