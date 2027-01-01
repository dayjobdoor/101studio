// Stopping a job while its program runs, with one standing in for ffmpeg that would never end by itself.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { after, it } from "node:test";

const folder = mkdtempSync(join(tmpdir(), "101-stop-"));
const stand = join(folder, "bin/ffmpeg");
mkdirSync(join(folder, "bin"));
// It ends when the test's folder is gone, too.
writeFileSync(stand, `#!/bin/sh\necho begun > "$0.begun"\nwhile [ -e "$0" ]; do sleep 0.05; done\n`);
chmodSync(stand, 0o755);
process.env.PATH = `${join(folder, "bin")}${delimiter}${process.env.PATH ?? ""}`;
const { currentJob, startExport, stopJob } = await import("./jobs.ts");
after(() => {
	stopJob();
	rmSync(folder, { recursive: true, force: true });
});
const until = async (what: string, test: () => boolean) => {
	for (const end = Date.now() + 10_000; Date.now() < end; await new Promise((ok) => setTimeout(ok, 20)))
		if (test()) return;
	throw new Error(`never ${what}: ${JSON.stringify(currentJob())}`);
};
const exportNow = (name: string) => {
	rmSync(`${stand}.begun`, { force: true });
	const wav = join(folder, `${name}.wav`);
	writeFileSync(wav, "RIFF");
	return startExport(wav, name, "mp3", { title: "", artist: "", album: "" }, folder);
};

it("ends the program of a job that is stopped, writes nothing, and has room for the next", async () => {
	exportNow("one");
	await until("begun", () => existsSync(`${stand}.begun`));
	assert.throws(() => exportNow("two"), /busy/);
	stopJob();
	await until("stopped", () => currentJob()?.status === "failed");
	assert.equal(existsSync(join(folder, "101 Studio")), false);
	assert.equal(exportNow("three"), currentJob()?.id);
	assert.equal(currentJob()?.status, "running");
});
