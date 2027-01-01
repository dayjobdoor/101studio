// Earlier versions of a song, in a browser: node --test studio/test/versions.test.mjs [BROWSER=webkit|chromium]
import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, it } from "node:test";
import { studio } from "./harness.mjs";

let session;
before(async () => {
	session = await studio(process.env.BROWSER ?? "webkit", { width: 1100, height: 760 });
});
after(() => session.close());
beforeEach(async () => {
	await session.fresh();
	await session.ev(() => commit({ "clip:one": { trk: "t", at: 0, len: 4, off: 0, src: { t: "hit", k: "kick" } } }));
});
afterEach(() => assert.deepEqual(session.errors, [], "the page met an error"));
const clipIds = () => session.ev(() => Object.keys(project).filter((key) => key.startsWith("clip:")));

it("goes back to a version the person named", async () => {
	await session.frame.click("[data-go=home]");
	await session.frame.click("#hVer");
	await session.frame.getByText("名前を付けて、いま残す").click();
	await session.frame.click("#sureY");
	await session.until(() => songVersions().length === 1);
	await session.ev(() =>
		commit({ "clip:one": null, "clip:two": { trk: "t", at: 0, len: 4, src: { t: "hit", k: "snare" } } }),
	);
	await session.frame.locator(".vers .arn").first().click();
	await session.until(() => $("msg").textContent.includes("版に戻しました"));
	assert.deepEqual(await clipIds(), ["clip:one"]);
});
it("keeps the song as it was before going back", async () => {
	const kept = await session.ev(async () => {
		const first = await keepVersion("最初");
		await commit({ bpm: 133 });
		await restoreVersion(first);
		return songVersions().map((version) => version.bpm);
	});
	assert.equal(kept[0], 133);
	assert.equal(kept.length, 2);
});
/** Loads the studio with a clock that can be put forward, and does so by `minutes` after `change`. */
const afterMinutes = async (minutes, change) => {
	await session.page.clock.install();
	await session.open();
	await session.ev(change);
	await session.page.clock.runFor(60_000);
	await session.page.clock.fastForward(minutes * 60_000);
};
it("keeps a changed song by itself after ten minutes", async () => {
	await afterMinutes(10, () => {});
	await session.ev(() => commit({ bpm: 141 }));
	await session.page.clock.fastForward(60_000);
	await session.until(() => songVersions().length === 1);
	assert.equal(await session.ev(() => songVersions()[0].bpm), 141);
});
it("keeps no version of a song that was only opened", async () => {
	await afterMinutes(30, () => {});
	// The first version there is comes from the first change.
	await session.ev(() => commit({ bpm: 141 }));
	await session.page.clock.fastForward(11 * 60_000);
	await session.until(() => songVersions().some((version) => version.bpm === 141));
	assert.equal(await session.ev(() => songVersions().length), 1);
});
it("drops the oldest unnamed version, never a named one", async () => {
	const names = await session.ev(async () => {
		await keepVersion("大事");
		for (let i = 0; i <= VERSIONS_KEPT; i++) await keepVersion();
		const files = (await pi.files.list()).filter((file) => file.id.startsWith("ver:"));
		return [songVersions().length, songVersions().at(-1).name, files.length];
	});
	assert.deepEqual(names, [31, "大事", 31]);
});
it("names a version even when its name was left empty", async () => {
	await session.frame.click("[data-go=home]");
	await session.frame.click("#hVer");
	await session.frame.getByText("名前を付けて、いま残す").click();
	await session.frame.fill("#sureF", "");
	await session.frame.click("#sureY");
	await session.until(() => songVersions().length === 1);
	assert.equal(await session.ev(() => songVersions()[0].name), "版 1");
});
