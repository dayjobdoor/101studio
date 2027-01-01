// The frame's microphone: one at a time, and none left open that was told to close.
import assert from "node:assert/strict";
import { it } from "node:test";
import { type Microphone, microphoneSwitch, oneVoice } from "./microphone.ts";

/** Inputs that open when the test says so, and the names of those open now. */
function inputs() {
	const live = new Set<string>();
	const opening = new Map<string, () => void>();
	const open = (async ({ device }: { device: string }): Promise<Microphone> => {
		await new Promise<void>((opened) => opening.set(device, opened));
		live.add(device);
		return { device, channels: 1, close: () => void live.delete(device) };
	}) as Parameters<typeof microphoneSwitch>[0];
	return { live, open, opened: (device: string) => opening.get(device)?.() };
}
const from = (device: string) => ({ device, channel: "all" as const });

it("closes a microphone that opens after it was told to close", async () => {
	const { live, open, opened } = inputs();
	const mic = microphoneSwitch(open);
	const asked = mic.open(from("slow"), () => {});
	mic.close();
	opened("slow");
	assert.equal(await asked, undefined);
	assert.deepEqual([...live], []);
});

it("keeps only the microphone asked for last, whichever opens first", async () => {
	const { live, open, opened } = inputs();
	const mic = microphoneSwitch(open);
	const first = mic.open(from("first"), () => {});
	const second = mic.open(from("second"), () => {});
	opened("second");
	assert.equal((await second)?.device, "second");
	opened("first");
	await first;
	assert.deepEqual([...live], ["second"]);
});

it("closes the open microphone for the next", async () => {
	const { live, open, opened } = inputs();
	const mic = microphoneSwitch(open);
	const first = mic.open(from("first"), () => {});
	opened("first");
	await first;
	const second = mic.open(from("second"), () => {});
	opened("second");
	await second;
	assert.deepEqual([...live], ["second"]);
});

const steady = (value: number) => new Float32Array(4).fill(value);
it("keeps a voice as loud as it is, however many inputs an interface has beside it", () => {
	const inputs = (count: number, voices: number) =>
		Array.from({ length: count }, (_, i) => steady(i < voices ? 0.5 : 0));
	assert.deepEqual(oneVoice(inputs(1, 1), "all"), steady(0.5));
	assert.deepEqual(oneVoice(inputs(2, 2), "all"), steady(0.5), "a stereo microphone");
	assert.deepEqual(oneVoice(inputs(18, 1), "all"), oneVoice(inputs(2, 1), "all"), "eighteen inputs and two alike");
});
it("takes one channel, or some of them, and none that was not wanted", () => {
	const inputs = [0.1, 0.2, 0.4, 0.8].map(steady);
	const first = (wanted: Parameters<typeof oneVoice>[1]) => +(oneVoice(inputs, wanted)[0] ?? 0).toFixed(3);
	assert.equal(first(2), 0.4);
	assert.equal(first([0, 1]), 0.15);
	assert.equal(first(9), 0.1, "one that is not there any more: the first");
});
