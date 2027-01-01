// Counts Japanese morae and finds a line's final vowels.

const KANA_ROWS =
	"アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲガギグゲゴザジズゼゾダヂヅデドバビブベボパピプペポヴァィゥェォャュョ";

const KANA_VOWELS = "aiueoaiueoaiueoaiueoaiueoaiueoaiueoauoaiueoaoaiueoaiueoaiueoaiueoaiueouaiueoauo";
const toKatakana = (text) =>
	text.normalize("NFKC").replace(/[ぁ-ゖ]/g, (char) => String.fromCharCode(char.charCodeAt(0) + 96));

// Counts a line's morae: small kana join the one before, and a kanji without a reading counts as two.
function countMorae(line) {
	const katakana = toKatakana(line.replace(/\[.*?\]|（.*?）|\(.*?\)/g, ""));
	let count = 0;
	let guess = false;
	for (const token of katakana.match(/[ァ-ヴー]|[一-龯々]|[a-z']+|\d/gi) || []) {
		if (/[ァィゥェォャュョ]/.test(token)) continue;
		if (/[一-龯々]/.test(token)) {
			count += 2;
			guess = true;
		} else if (/[a-z]/i.test(token))
			count += Math.max(
				1,
				(
					token
						.toLowerCase()
						.replace(/e$/, "")
						.match(/[aeiouy]+/g) || []
				).length,
			);
		else count++;
	}
	return { n: count, guess };
}

function vowelEnding(line, length = 2) {
	const vowels = [];
	for (const char of toKatakana(line.replace(/\[.*?\]/g, ""))) {
		const i = KANA_ROWS.indexOf(char);
		if (char === "ー" && vowels.length) vowels.push(vowels.at(-1));
		else if (char === "ン") vowels.push("n");
		else if (/[ァィゥェォャュョ]/.test(char) && vowels.length) vowels[vowels.length - 1] = KANA_VOWELS[i];
		else if (i >= 0) vowels.push(KANA_VOWELS[i]);
		else if (/[一-龯々]/.test(char)) vowels.length = 0;
		else if (/[aeiou]/i.test(char)) vowels.push(char.toLowerCase());
	}
	return vowels.length >= length ? vowels.slice(-length).join("") : null;
}
