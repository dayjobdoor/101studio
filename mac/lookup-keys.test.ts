import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, it } from "node:test";

const home = join(await mkdtemp(join(tmpdir(), "101-keys-")), "101 Studio");
process.env.STUDIO101_HOME = home;
process.env.AUDD_TOKEN = "from-the-environment";
delete process.env.DISCOGS_TOKEN;
const { lookupKey, lookupKeys } = await import("./lookup-keys.ts");
after(() => rm(join(home, ".."), { recursive: true, force: true }));

it("keeps a token in a file that only this person may read, and tells where it is, never what it is", async () => {
	assert.deepEqual(await lookupKeys(), { discogs: "none", audd: "env" });
	assert.equal(await lookupKey("audd"), "from-the-environment");
	// Both at once: neither may write over the other.
	await Promise.all([lookupKeys({ discogs: " Abc123 " }), lookupKeys({ audd: "typed" })]);
	assert.deepEqual(await lookupKeys(), { discogs: "file", audd: "file" });
	assert.deepEqual([await lookupKey("discogs"), await lookupKey("audd")], ["Abc123", "typed"]);
	const [file, ...others] = await readdir(home);
	assert.deepEqual(others, []);
	assert.equal((await stat(join(home, file ?? ""))).mode & 0o777, 0o600);
	assert.equal((await stat(home)).mode & 0o777, 0o700);
});
it("takes a token away when it is saved empty, and refuses what is none", async () => {
	await assert.rejects(lookupKeys({ audd: "two\nlines" }), /not a token/);
	assert.equal(await lookupKey("audd"), "typed");
	assert.deepEqual(await lookupKeys({ audd: "", discogs: "" }), { discogs: "none", audd: "env" });
	assert.doesNotMatch(await readFile(join(home, "lookup-keys.json"), "utf8"), /typed|Abc123/);
	await writeFile(join(home, "lookup-keys.json"), "{ broken");
	assert.equal(await lookupKey("discogs"), "");
});
