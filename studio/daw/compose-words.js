// Turns a wish in words into the settings of a song. Nothing here understands language: words are looked up in these lists, in
// Japanese and English alike, and a word that is not in them changes nothing.

// Specific genres stand before "reggae", which many of them are called as well.
const GENRE_WORDS = [
	["dancehall", /ダンスホール|リディム|デンボウ|dance ?hall|riddim|dembow|bashment/],
	["steppers", /ステッパー|ステッパ|ダブ|steppers?|\bdub\b/],
	["lovers", /ラ[ヴブバ]ァ?ーズ|lovers? ?rock|\blovers\b/],
	["onedrop", /ワン・?ドロップ|ルーツ|one ?drop|\broots\b/],
	["lofi", /ロー?ファイ|lo-?fi/],
	["hiphop", /ヒップ・?ホップ|ラップ|トラップ|ブーンバップ|hip ?-?hop|\brap\b|\btrap\b|boom ?bap/],
	["house", /ハウス|四つ打ち|クラブ|house|\bedm\b/],
	["ambient", /アンビエント|環境音楽|ヒーリング|ambient|healing/],
	["pop", /ポップス?|アイドル|歌謡|\bj-?pop\b|\bpop\b/],
	["onedrop", /レゲエ|reggae/],
];
const MOOD_WORDS = [
	[
		"sad",
		/切な|せつな|悲し|かなし|哀愁|哀し|寂し|さみし|さびし|泣ける|泣き|失恋|別れ|\bsad\b|melanchol\w*|lonely|heartbroken/,
	],
	["dark", /暗[いくめ]|ダーク|重[いくめ]|不穏|怖[いく]|硬派|\bdark\b|heavy|moody/],
	["fierce", /激し|攻撃的|熱[いく]|ハード|怒り|荒々し|aggressive|fierce|\bhard\b|angry/],
	["dreamy", /幻想|浮遊|夢見|ふわふわ|宇宙|dreamy|spacey|floating/],
	["sweet", /甘[いくめ]|恋|ロマンチック|ラブソング|\bsweet\b|romantic|love song/],
	["calm", /静か|穏やか|おだやか|落ち着[いくき]|ゆったり|チル|癒[しや]|のんびり|\bcalm\b|chill\w*|relax\w*|mellow/],
	["bright", /明る|楽し|ハッピー|元気|爽やか|さわやか|陽気|お祭り|\bhappy\b|bright|cheerful|sunny|upbeat/],
];
const LEAD_WORDS = [
	["melodica", /メロディカ|ピアニカ|鍵盤ハーモニカ|melodica/],
	["brass", /ブラス|ホーン|ラッパ|トランペット|\bbrass\b|\bhorns?\b|trumpet/],
	["strings", /ストリングス|弦楽?|strings/],
	["lead", /シンセリード|synth lead/],
];
const COMP_WORDS = [
	["bubble", /オルガン|\borgan\b/],
	["guitar", /ギター|guitar/],
	["pad", /シンセパッド|\bpads?\b/],
];
const PART_WORDS = [
	["d", /ドラム|ビート|\bdrums?\b|\bbeat\b/],
	["b", /ベース|\bbass\b/],
	["c", /コード|伴奏|\bchords?\b/],
	["m", /メロディー?(?!カ)|\bmelody\b/],
];
const ABSENT_AFTER = /^(ー|は|を|も|が)?(なし|無し|ナシ|抜き|ぬき|いらない|要らない|不要)/;
const DENIED_AFTER = /^(く|では|じゃ|すぎ|過ぎ)?(ない|なく|無い)/;
const DENIED_BEFORE = /(\bno|\bnot|\bwithout|n't)( too| the| any)? $/;

const JAPANESE_PITCHES = "ハニホヘトイロ"; // C D E F G A B
// A key in letters, the first of these that is found: with its mode, after a word for "key", or with a sharp or flat.
const KEY_LETTERS = [
	/(?<![a-z])([a-g])([#♯b♭]?)\s*(m(?![a-z])|minor|マイナー|major|maj|メジャー)(?![a-z])/dg,
	/(?:キー|key|\bin)\s*(?:は|of|:|=)?\s*([a-g])([#♯b♭]?)(?![a-z])()/dg,
	/(?<![a-z])([a-g])([#♯♭])(?![a-z])()/dg,
];
const KEY_BEFORE = /(?:キー|key)\s*(?:は|of|:|=)?\s*$/;

/**
 * What a wish asks for: `plan` with only the settings that words were found for, and `found`, those words' places in the
 * `text`, the wish in one kind of letters: [from, to].
 */
function planFromWords(wish) {
	const written = String(wish).normalize("NFKC").slice(0, 600);
	const text = written.toLowerCase();
	const plan = {};
	const found = [];
	const mark = (match) => found.push([match.index, match.index + match[0].length]);
	const allowed = (match) =>
		!DENIED_AFTER.test(text.slice(match.index + match[0].length)) &&
		!ABSENT_AFTER.test(text.slice(match.index + match[0].length)) &&
		!DENIED_BEFORE.test(text.slice(0, match.index));
	const choose = (field, lists) => {
		for (const [value, words] of lists) {
			const match = words.exec(text);
			if (!match || !allowed(match)) continue;
			mark(match);
			plan[field] ??= value;
		}
	};
	const take = (pattern, use) => {
		const match = pattern.exec(text);
		if (match && allowed(match) && use(match) !== false) mark(match);
		return match;
	};
	choose("genre", GENRE_WORDS);
	choose("mood", MOOD_WORDS);
	choose("lead", LEAD_WORDS);
	choose("comp", COMP_WORDS);
	choose("voice", [
		["female", /女性(ボーカル|の?声|歌手)?|女声|女の子|\bfemale\b( vocals?)?|\bwom[ae]n\b/],
		["male", /男性(ボーカル|の?声|歌手)?|男声|男の子|\bmale\b( vocals?)?|\bm[ae]n\b/],
	]);
	choose("notes", [
		["few", /音数?(は|が|を)?少な(め|く|い)|シンプル|すっきり|スカスカ|隙間|minimal|sparse|simple/],
		["many", /音数?(は|が|を)?多(め|く|い)|にぎやか|賑やか|派手|細か[いく]|\bbusy\b|dense/],
	]);
	choose("form", [
		["short", /短[いくめ]|(?<!\d)1分(?![音打の])|ショート|\bshort\b|1 ?min/],
		["full", /長[いくめ]|(?<!\d)[345]分(?![音打の])|フルサイズ|\blong\b|full length|[345] ?min/],
		["mid", /(?<!\d)2分(?![音打の])|2 ?min/],
	]);
	take(/深夜|真夜中|夜|雨|エコー|残響|リバーブ|night|\brain\w*|echo\w*|reverb/, () => {
		plan.deep = 1;
	});
	for (const [part, words] of PART_WORDS) {
		const match = words.exec(text);
		if (!match) continue;
		const absent = ABSENT_AFTER.exec(text.slice(match.index + match[0].length));
		if (!absent && !DENIED_BEFORE.test(text.slice(0, match.index))) continue;
		found.push([match.index, match.index + match[0].length + (absent?.[0].length ?? 0)]);
		plan.without = [...(plan.without ?? []), part];
	}
	const tempo =
		/bpm\s*[:=は]?\s*(\d{2,3})(?!\d)/.exec(text) ??
		/(?<!\d)(\d{2,3})\s*bpm/.exec(text) ??
		/(?:テンポ|tempo)\s*[:=は]?\s*(\d{2,3})(?!\d)/.exec(text);
	if (tempo && +tempo[1] >= 60 && +tempo[1] <= 200) {
		plan.bpm = +tempo[1];
		mark(tempo);
	} else {
		const range = SONG_GENRES[plan.genre ?? PLAN_DEFAULTS.genre][1];
		choose("bpm", [
			[range[0], /ゆっくり|スロー|遅[いくめ]|\bslow\w*/],
			[range[1], /速[いくめ]|早い|アップテンポ|疾走|\bfast\w*|uptempo/],
		]);
	}
	const setKey = (key, minor, match) => {
		plan.key = mod(key, 12);
		if (minor != null) plan.mode = minor ? "minor" : "major";
		mark(match);
	};
	// A chord's small m is not the M of "FM" or "9 AM", and a lone "a" is a word of English unless it is written large
	// or follows "key".
	const namesNote = (match) => {
		const [noteAt] = match.indices[1];
		if (match[3] === "m" && written[match.indices[3][0]] === "M") return false;
		if (match[1] !== "a" || match[2]) return true;
		return written[noteAt] === "A" || KEY_BEFORE.test(text.slice(0, noteAt));
	};
	const letters = KEY_LETTERS.map((pattern) => [...text.matchAll(pattern)].find(namesNote)).find(Boolean);
	const named = /([嬰変]?)([ハニホヘトイロ])([長短])調/.exec(text);
	if (letters)
		setKey(
			{ c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[letters[1]] +
				(/[#♯]/.test(letters[2]) ? 1 : letters[2] ? -1 : 0),
			letters[3] ? /^(m|minor|マイナー)$/.test(letters[3]) : null,
			letters,
		);
	else if (named)
		setKey(
			SCALE_DEGREES.major[JAPANESE_PITCHES.indexOf(named[2])] +
				(/嬰/.test(named[1]) ? 1 : /変/.test(named[1]) ? -1 : 0),
			/短/.test(named[3]),
			named,
		);
	else
		choose("mode", [
			["minor", /マイナー|短調|\bminor\b/],
			["major", /メジャー|長調|\bmajor\b/],
		]);
	return { plan, found: found.sort((one, other) => one[0] - other[0]), text: written };
}
