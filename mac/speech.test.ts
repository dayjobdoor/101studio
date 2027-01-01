import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, it } from "node:test";

// The Mac's own voices are what is tested: without this, natural voices a person has installed would speak instead.
const folder = mkdtempSync(join(tmpdir(), "101-speech-"));
process.env.STUDIO101_VOICES = folder;
const { pronounce, speak, speakable, speakMorae, voicesIn } = await import("./speech.ts");
after(() => rmSync(folder, { recursive: true, force: true }));

it("speaks with the Mac's voices", { skip: process.platform !== "darwin" }, async () => {
	const text =
		"Kyoko (日本語（日本）)     ja_JP    # こんにちは\nKyoko (日本語（日本）)     ja_JP    # x\nDaniel              en_GB    # Hello\nAnna  de_DE # Hallo\n";
	assert.deepEqual(voicesIn(text), [
		{ id: "Kyoko (日本語（日本）)", name: "Kyoko", lang: "ja-JP" },
		{ id: "Daniel", name: "Daniel", lang: "en-GB" },
	]);
	assert.equal(speakable("a [[volm 1]] b\u0007"), "a  volm 1  b");
	assert.equal(pronounce("101 ラジオ、オンエア！", "ja"), "ワンゼロワン ラジオ、オンエア！");
	assert.equal(pronounce("101 Studio へようこそ", "ja"), "ワンゼロワン Studio へようこそ");
	assert.equal(pronounce("Welcome to 101 Studio!", "en"), "Welcome to one zero one Studio!");
	assert.equal(pronounce("BPM 101 でいくよ", "ja"), "BPM 101 でいくよ");
	assert.equal(pronounce("101% の力で", "ja"), "101% の力で");
	const wav = Buffer.from(await speak("-o /tmp/x 101ラジオ", "no such voice", 200), "base64");
	assert.equal(wav.subarray(0, 4).toString(), "RIFF");
	assert.ok(wav.length > 40_000);
	// A name alone is said by the voice of the words around it, not spelled out by another one.
	const inJapanese = await speak("Dolly My Baby", "", 200, "ja");
	assert.notEqual(inJapanese, await speak("Dolly My Baby", "", 200));
});

it("speaks beats apart, kana only", { skip: process.platform !== "darwin" }, async () => {
	const wav = Buffer.from(await speakMorae(["あ", "きゃ", "x", "[[volm 9]]"]), "base64");
	assert.equal(wav.subarray(0, 4).toString(), "RIFF");
	assert.ok(wav.length > 44 + 44_100);
	await assert.rejects(speakMorae(["x"]));
});
