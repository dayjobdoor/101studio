import assert from "node:assert/strict";
import { it } from "node:test";
import { readJapanese } from "./japanese-readings.ts";

it("reads kanji as they are sung", { skip: process.platform !== "darwin" }, async () => {
	const [one, two, three] = await readJapanese(["低く鳴らせよ このリズム", "今日も一人 $(x) \"'", ""]);
	assert.equal(one?.map(({ kana }) => kana).join(""), "ひくくならせよこのりずむ");
	assert.match(two?.map(({ kana }) => kana).join("") ?? "", /^きょうもひとり/);
	assert.deepEqual(three, []);
});
