// The MC's voice as WAV data, from the Mac's `say` command or a natural voice (`natural-voices.ts`).
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KOKORO, kokoro, kokoroReady, speakWithVoicevox, voicevoxVoices } from "./natural-voices.ts";
import { plainText, run } from "./programs.ts";

const SAY = "/usr/bin/say";
export const SPEECH_MAX = 600;

/** Parses the Japanese and English voices from the output of `say -v ?`. */
export function voicesIn(text: string): { id: string; name: string; lang: string }[] {
	const seen = new Set<string>();
	return text.split("\n").flatMap((line) => {
		const [, id = "", lang = ""] = /^(.+?)\s+([a-z]{2,3}_[A-Z0-9]{2,3})\s+#/.exec(line) ?? [];
		if (!/^(ja|en)_/.test(lang) || seen.has(id)) return [];
		seen.add(id);
		return [{ id, name: id.replace(/\s*\(.*\)\s*$/, ""), lang: lang.replace("_", "-") }];
	});
}
let known: Promise<{ id: string; name: string; lang: string }[]> | undefined;
export function voices() {
	known ??= run(SAY, ["-v", "?"], { timeoutMs: 60_000 }).done.then(({ stdout }) => voicesIn(stdout));
	known.catch(() => {
		known = undefined;
	});
	return known;
}

/** Cleans text for `say`, which treats `[[…]]` as commands. */
export const speakable = (text: string): string =>
	plainText(text)
		.replace(/\[\[|\]\]/g, " ")
		.slice(0, SPEECH_MAX);

/**
 * Pronounces the studio/station name "101" as "ワンゼロワン" (Japanese) or "one zero one" (English),
 * while leaving numeric measurements such as "BPM 101" or "101%" untouched.
 */
export function pronounce(text: string, lang: "ja" | "en"): string {
	const reading = lang === "en" ? "one zero one" : "ワンゼロワン";
	return text.replace(
		/(?<![0-9.])101(?![0-9.]|\s*(?:%|％|BPM|bpm|Hz|kHz|dB|MB|KB|GB|円|秒|分|時|回|曲|小節|拍|番|人|個|本|枚))/g,
		(match, offset, whole) => {
			const before = whole.slice(Math.max(0, offset - 8), offset);
			if (/(?:BPM|bpm|No\.?|#|第)\s*$/.test(before)) return match;
			return reading;
		},
	);
}

/** Every voice there is now, the natural ones first. */
export async function allVoices(): Promise<{ id: string; name: string; lang: string }[]> {
	const [ready, apps, mac] = await Promise.all([kokoroReady(), voicevoxVoices(), voices()]);
	return [...(ready ? KOKORO.map((one) => ({ ...one })) : []), ...apps, ...mac];
}

/** Speaks Japanese morae (か, きゃ) one by one with pauses, as source material for guide vocals. */
export async function speakMorae(morae: readonly string[]): Promise<string> {
	const kana = morae.filter((one) => /^[ぁ-ゖー]{1,2}$/.test(one)).slice(0, 160);
	if (kana.length === 0) throw new Error("nothing to say");
	const all = await voices();
	const chosen =
		all.find(({ name, lang }) => name === "Kyoko" && lang === "ja-JP") ?? all.find(({ lang }) => lang === "ja-JP");
	if (chosen === undefined) throw new Error("this Mac has no Japanese voice");
	return sayToWav(kana.map((one) => `${one}[[slnc 420]]`).join(" "), chosen.id, 150);
}

/** Text with these characters needs a Japanese voice; other text gets an English one. */
const JAPANESE = /[\u3040-\u30ff\u4e00-\u9fff]/;

/** The natural voices taken without a choice: for each language, the usual one and the `low` one. */
const NATURAL = { ja: { "": "jf_alpha", low: "jm_kumo" }, en: { "": "am_michael", low: "bm_george" } } as const;

/**
 * `text` spoken by `voice` at `rate` words a minute. The voice `""` is the most natural one for the language, `"low"`
 * the most natural deep one. `lang` settles the language of a text that is only a name.
 */
export async function speak(text: string, voice: string, rate: number, lang?: "ja" | "en"): Promise<string> {
	const raw = speakable(text);
	if (raw === "") throw new Error("nothing to say");
	const speed = Math.min(1.7, Math.max(0.6, rate / 200));
	const language = lang ?? (JAPANESE.test(raw) ? "ja" : "en");
	const words = pronounce(raw, language);
	const natural = voice.startsWith("kk:")
		? voice.slice(3)
		: (voice === "" || voice === "low") && (await kokoroReady())
			? NATURAL[language][voice]
			: undefined;
	if (natural !== undefined && KOKORO.some(({ id }) => id === `kk:${natural}`)) return kokoro(words, natural, speed);
	if (voice.startsWith("vv:")) return speakWithVoicevox(voice, words, speed);
	const all = await voices();
	const theirs = language === "ja" ? "ja-JP" : "en-";
	const chosen =
		all.find(({ id }) => id === voice) ??
		all.find(({ name, lang }) => /^(Kyoko|Samantha)$/.test(name) && lang.startsWith(theirs)) ??
		all.find(({ lang }) => lang.startsWith(theirs)) ??
		all[0];
	return sayToWav(words, chosen?.id, rate);
}

async function sayToWav(words: string, voice: string | undefined, rate: number): Promise<string> {
	const folder = await mkdtemp(join(tmpdir(), "101-voice-"));
	try {
		const [from, to] = [join(folder, "words.txt"), join(folder, `${randomUUID()}.wav`)];
		await writeFile(from, words);
		await run(
			SAY,
			[
				...(voice === undefined ? [] : ["-v", voice]),
				...["-r", String(Math.round(Math.min(360, Math.max(90, rate))))],
				...["--file-format=WAVE", "--data-format=LEI16@44100", "-o", to, "-f", from],
			],
			{ timeoutMs: 60_000 },
		).done;
		return (await readFile(to)).toString("base64");
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
}
