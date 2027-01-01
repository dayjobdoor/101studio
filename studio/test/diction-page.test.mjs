// The whiteboard of voice training, in jsdom: its lines, its rounds, what it says about them, and that it ends.
// WEBAUDIO=<folder with node-web-audio-api>/ node --test studio/test/diction-page.test.mjs
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { page } from "./jsdom.mjs";

let studio;
beforeEach(async () => {
	studio = page();
	await studio.until('typeof booted!=="undefined"&&booted');
	await studio.run(() => {
		showPage("voice");
		showVoicePage("train");
	});
});
afterEach(() => {
	const { errors } = studio;
	studio.close();
	assert.deepEqual(errors, [], "the page met an error");
});

it("has the whiteboard's lines in their order, ten times each, and shows them first", async () => {
	const { shown, lines } = await studio.run(() => ({
		shown: !$("trSay").hidden && $("trSing").hidden,
		lines: dictionLines().map((line) => [dictionName(line), line.morae.length, line.times, line.aside]),
	}));
	assert.ok(shown);
	assert.deepEqual(lines, [
		["じゃじじゅじぇじょ", 5, 10, false],
		["ぎゃぎぎゅげぎょ", 5, 10, false],
		["びゃびびゅべびょ", 5, 10, false],
		["ら行", 5, 10, false],
		["た行", 5, 10, false],
		["さ行", 5, 10, false],
		["な行", 5, 10, false],
		["ま行", 5, 10, false],
		["ば行", 5, 10, false],
		["ぱ行", 5, 10, false],
		["生むぎ 生ごめ 生たまご", 13, 10, true],
	]);
});
it("reads a board that was rewritten: times, readings, lines without kana", async () => {
	const lines = await studio.run(() =>
		dictionLines("かえるぴょこぴょこ x3\n東京特許許可局（とうきょうとっきょきょかきょく）×5\n123\n\nあめんぼ").map(
			({ text, morae, times, aside }) => [text, morae.join("|"), times, aside],
		),
	);
	assert.deepEqual(lines, [
		["かえるぴょこぴょこ", "か|え|る|ぴょ|こ|ぴょ|こ", 3, false],
		["東京特許許可局", "と|う|きょ|う|と|っ|きょ|きょ|か|きょ|く", 5, false],
		["あめんぼ", "あ|め|ん|ぼ", 10, true],
	]);
});
it("asks for the reading of a line it could not count", async () => {
	const saved = (text) =>
		studio.run((text) => {
			openDictionEditor();
			const dialog = document.querySelector(".dcedit");
			dialog.querySelector("textarea").value = text;
			dialog.querySelector(".hot").click();
			const isOpen = dialog.isConnected && dialog.open;
			if (isOpen) dialog.close();
			return [isOpen, $("msg").textContent];
		}, text);
	const [isOpen, said] = await saved("らりるれろ\n隣の客はよく柿食う客だ ×5");
	assert.ok(isOpen);
	assert.match(said, /隣の客はよく柿食う客だ.*読み/);
	assert.equal((await saved("らりるれろ、ラリルレロー！ ×5\n東京（とうきょう） ×3"))[0], false);
});
it("counts a line's rounds without a microphone, notes them for the day and goes on to the next line", async () => {
	const seen = await studio.run(async () => {
		await saveDiction({ lines: "らりるれろ ×2\nたちつてと ×1", speed: 9, demo: false, listen: false });
		await startDiction([0, 1]);
		const first = diction.take.index;
		while (diction.on && diction.take.index === first) await new Promise((resolve) => setTimeout(resolve, 20));
		const second = diction.take?.index;
		while (diction.on) await new Promise((resolve) => setTimeout(resolve, 20));
		return {
			first,
			second,
			log: project.voicelog.map(([, drill, score, times]) => [drill, score, times]),
			days: dictionDays(),
		};
	});
	assert.deepEqual(seen, {
		first: 0,
		second: 1,
		log: [
			["say:らりるれろ", null, 2],
			["say:たちつてと", null, 1],
		],
		days: { row: 1, times: 3 },
	});
});
it("says which syllable goes wrong most often, and how", async () => {
	const said = await studio.run(() => {
		const line = dictionLines()[0];
		const round = (marks, score) => ({ marks, score });
		const reps = [
			round(["ok", "ok", "ok", "missed", "ok"], 80),
			round(["ok", "late", "ok", "missed", "ok"], 70),
			round(["ok", "ok", "ok", "ok", "ok"], 99),
		];
		const result = dictionResult({ line, reps });
		return [result.score, dictionAdvice({ line }, result)];
	});
	assert.deepEqual(said, [83, "「じぇ」が聞こえません（3回のうち2回）"]);
});
it("counts days in a row, and a day that has only begun does not break them", async () => {
	const row = (days) =>
		studio.run((days) => {
			const today = new Date(2026, 5, 20, 9);
			return dictionDays(
				days.map((day) => [new Date(2026, 5, 20 - day, 12).getTime(), "say:ら", 90, 10]),
				today,
			).row;
		}, days);
	assert.equal(await row([0, 1, 2]), 3);
	assert.equal(await row([1, 2]), 2);
	assert.equal(await row([2, 3]), 0);
});
it("ends with its page, its side and a second press, and closes the microphone", async () => {
	const ends = (how) =>
		studio.run(async (how) => {
			await saveDiction({ demo: false, listen: true });
			await startDiction([0]);
			const began = [diction.on, microphone.users.size];
			if (how === "page") showPage("dj");
			else if (how === "side") showTrainingSide("sing");
			else await startDiction([0]);
			const ended = [diction.on, microphone.users.size];
			showPage("voice");
			showTrainingSide("say");
			return [began, ended];
		}, how);
	for (const how of ["page", "side", "press"])
		assert.deepEqual(
			await ends(how),
			[
				[true, 1],
				[false, 0],
			],
			how,
		);
});
