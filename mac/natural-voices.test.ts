// The program that speaks, with one standing in for it: one that never says it is ready, ends as it is spoken to, or
// stops answering does not keep the studio waiting.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, it } from "node:test";

const folder = mkdtempSync(join(tmpdir(), "101-voice-"));
const stand = join(folder, "env/bin/python");
mkdirSync(join(folder, "env/bin"), { recursive: true });
// Ready at once, it answers every line with a sound; with `mute` beside it, with nothing.
writeFileSync(
	stand,
	`#!/bin/sh
echo started >> "$0.starts"
echo '{"ready": true}'
while read line; do
	[ -e "$0.mute" ] && continue
	echo "{\\"id\\": $(echo "$line" | sed 's/.*"id":\\([0-9]*\\).*/\\1/'), \\"wav\\": \\"UklGRg==\\"}"
done
`,
);
chmodSync(stand, 0o755);
process.env.STUDIO101_VOICES = folder;
const { kokoro, quietKokoro, untilReady } = await import("./natural-voices.ts");
after(() => {
	quietKokoro();
	rmSync(folder, { recursive: true, force: true });
});

it("ends a voice that hangs before it is ready", async () => {
	const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
	const ready = new Promise<void>((_, reject) =>
		child.once("exit", () => reject(new Error("the voice did not start"))),
	);
	await assert.rejects(untilReady(child, ready, 100), /did not start/);
	assert.equal(child.signalCode, "SIGKILL");
});

it("says that the voice stopped when its program ends as words are sent, and speaks the next ones", async () => {
	assert.equal(await kokoro("one", "jf_alpha", 1), "UklGRg==");
	quietKokoro();
	// More than a pipe holds: the program is gone before it has taken them.
	await assert.rejects(kokoro("two".repeat(100_000), "jf_alpha", 1), /the voice stopped/);
	assert.equal(await kokoro("three", "jf_alpha", 1), "UklGRg==");
});

it("starts the voice anew for the next words once it has stopped answering", async () => {
	const starts = () => readFileSync(`${stand}.starts`, "utf8").split("\n").length;
	writeFileSync(`${stand}.mute`, "");
	await assert.rejects(kokoro("one", "jf_alpha", 1, 200), /took too long/);
	const before = starts();
	rmSync(`${stand}.mute`);
	assert.equal(await kokoro("two", "jf_alpha", 1), "UklGRg==");
	assert.equal(starts(), before + 1);
});
