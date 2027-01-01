// Composes a whole song by rules: chords, bass, drums and a tune, laid out as ordinary clips. The same plan with the same seed
// gives the same song.
//
// What a composed song keeps in the project: `made` {plan, key, mode, trk} and `marks`, its sections, each with the material
// its parts were made of ({at, bars, kind, chords, feel, low, lines?}), so that one part can be made anew later. Its clips
// say which part they are (`part`: d, b, c, m or p), by which a part is found again, and a sung tune's clip has its `lines`.

// name, BPM from-to, progressions, chord rhythm, bass rhythm, chord instrument, tune instrument, bass instrument, drums by pad
const SONG_GENRES = {
	onedrop: [
		"レゲエ（ワンドロップ）",
		[70, 80],
		["ワンドロップ（i–VII）", "ルーツ（I–IV）", "哀愁"],
		"裏打ち（スカンク）",
		"ワンドロップ",
		"guitar",
		"melodica",
		"deep",
		{ 0: "........X.......", 5: "........x.......", 3: "x.o.x.o.x.o.x.o." },
	],
	steppers: [
		"ステッパーズ・ダブ",
		[72, 82],
		["ステッパーズ", "ワンドロップ（i–VII）"],
		"裏打ち（スカンク）",
		"ステッパー",
		"guitar",
		"strings",
		"deep",
		{ 0: "X...x...X...x...", 5: "........x......2", 3: "..x...x...x...x." },
	],
	dancehall: [
		"ダンスホール",
		[92, 104],
		["アンダルシア", "哀愁", "ワンドロップ（i–VII）"],
		"ダンスホール",
		"ダンスホール",
		"pluck",
		"brass",
		"rubber",
		{ 0: "x..x....x..x....", 1: "......x.......x.", 3: "x.o.x.o.x.o.x.2.", 5: "...x..x....x..x." },
	],
	lovers: [
		"ラヴァーズロック",
		[74, 84],
		["ラヴァーズ", "丸の内", "カノン"],
		"裏打ち 2つ",
		"ワンドロップ",
		"bubble",
		"lead",
		"sub",
		{ 0: "x.......x.......", 5: "....x.......x...", 3: "x.x.x.x.x.x.x.x." },
	],
	lofi: [
		"ローファイ・ヒップホップ",
		[72, 86],
		["丸の内", "ツーファイブ", "ラヴァーズ"],
		"のばす",
		"ルート",
		"pad",
		"pluck",
		"sub",
		{ 0: "x......x..x.....", 1: "....x.......x...", 3: "x.o.x.o.x.o.x.o." },
	],
	hiphop: [
		"ヒップホップ",
		[84, 96],
		["哀愁", "アンダルシア"],
		"四つ打ち",
		"ダンスホール",
		"pluck",
		"lead",
		"sub",
		{ 0: "X..x..x...x.....", 1: "....X.......X..o", 3: "x.x.x.2.x.x.x.3." },
	],
	house: [
		"ハウス",
		[120, 126],
		["ポップパンク", "小室進行", "丸の内"],
		"裏打ち 2つ",
		"ステッパー",
		"organ",
		"pluck",
		"bass",
		{ 0: "X...X...X...X...", 2: "....x.......x...", 4: "..x...x...x...x." },
	],
	pop: [
		"ポップ",
		[96, 124],
		["王道進行", "ポップパンク", "カノン"],
		"四つ打ち",
		"ルート",
		"pluck",
		"lead",
		"bass",
		{ 0: "X.......X.x.....", 1: "....X.......X...", 3: "x.x.x.x.x.x.x.x." },
	],
	ambient: [
		"アンビエント",
		[60, 72],
		["ルーツ（I–IV）", "カノン", "丸の内"],
		"のばす",
		"なし",
		"pad",
		"organ",
		"sub",
		{ 7: "....o.......o..." },
	],
	jazz: [
		"ジャズ",
		[108, 128],
		["ツーファイブ", "丸の内", "ラヴァーズ"],
		"裏打ち 2つ",
		"ルート",
		"epiano",
		"sax",
		"upright",
		{ 0: "x.......o.......", 1: "....o.......o...", 3: "x...x..ox...x..o", 4: "....o.......o..." },
	],
	funk: [
		"ファンク",
		[98, 112],
		["ワンドロップ（i–VII）", "ステッパーズ", "ブルース12"],
		"ダンスホール",
		"ダンスホール",
		"epiano",
		"trumpet",
		"fingerbass",
		{ 0: "X.....x...x.....", 1: "....X..o....X..o", 3: "x.x.x.x.x.x.x.x.", 4: "..............o." },
	],
	rock: [
		"ロック",
		[112, 132],
		["ポップパンク", "ブルース12", "王道進行"],
		"四つ打ち",
		"ステッパー",
		"rockguitar",
		"rockguitar",
		"fingerbass",
		{ 0: "X.......X.x.....", 1: "....X.......X...", 3: "x.x.x.x.x.x.x.x.", 4: "..............x." },
	],
	bossa: [
		"ボサノバ",
		[114, 130],
		["ツーファイブ", "丸の内", "カノン"],
		"ダンスホール",
		"ルート",
		"acguitar",
		"epiano",
		"upright",
		{ 0: "X.....x.X.....x.", 5: "x..x..x...x..x..", 7: "x.o.x.o.x.o.x.o." },
	],
};

// What a mood changes: harmony (`mode`, `progs`), tempo within the genre (0-1), the number of notes (-1, 0, 1), the register of
// the tune in scale steps, instruments, chord rhythm, room and accents.
const SONG_MOODS = {
	sad: {
		name: "切ない",
		mode: "minor",
		progs: ["泣きの進行", "哀愁", "夜更け"],
		tempo: 0.2,
		busy: -1,
		up: 0,
		lead: "melodica",
		pad: true,
	},
	bright: {
		name: "明るい",
		mode: "major",
		progs: ["お祭り", "王道進行", "ルーツ（I–IV）", "ポップパンク"],
		tempo: 0.75,
		busy: 1,
		up: 3,
		lead: "brass",
	},
	dark: {
		name: "暗い",
		mode: "minor",
		progs: ["ステッパーズ", "霧", "ワンドロップ（i–VII）"],
		tempo: 0.35,
		busy: -1,
		up: -7,
		lead: "organ",
		low: "deep",
		deep: true,
	},
	calm: {
		name: "おだやか",
		mode: "major",
		progs: ["ラヴァーズ", "丸の内", "ツーファイブ"],
		tempo: 0.05,
		busy: -1,
		up: 0,
		lead: "strings",
		feel: "のばす",
		soft: true,
	},
	fierce: {
		name: "激しい",
		mode: "minor",
		progs: ["アンダルシア", "ステッパーズ", "ワンドロップ（i–VII）"],
		tempo: 0.95,
		busy: 1,
		up: 0,
		lead: "brass",
		low: "rubber",
		hard: true,
	},
	sweet: {
		name: "甘い",
		mode: "major",
		progs: ["ラヴァーズ", "夕暮れ", "丸の内"],
		tempo: 0.4,
		busy: 0,
		up: 2,
		lead: "bubble",
		pad: true,
	},
	dreamy: {
		name: "夢見ごこち",
		mode: "major",
		progs: ["夕暮れ", "カノン", "丸の内"],
		tempo: 0.15,
		busy: -1,
		up: 4,
		lead: "strings",
		feel: "のばす",
		pad: true,
		deep: true,
		soft: true,
	},
};

const SECTION_NAMES = { intro: "イントロ", verse: "A", hook: "サビ", bridge: "間奏", end: "終わり" };
const SONG_FORMS = {
	short: ["1分ほど", ["intro", "verse", "hook", "end"]],
	mid: ["2分ほど", ["intro", "verse", "hook", "verse", "hook", "end"]],
	full: ["3分ほど", ["intro", "verse", "hook", "verse", "hook", "bridge", "hook", "end"]],
};
const sectionBars = (kind) => (kind === "intro" || kind === "end" ? 4 : 8);

const VOICE_RANGES = { female: [57, 74], male: [48, 67] };
const NOTE_COUNTS = { few: -1, some: 0, many: 1 };

const PLAN_DEFAULTS = {
	genre: "onedrop",
	mood: "",
	form: "mid",
	bpm: 0,
	key: -1,
	mode: "",
	notes: "",
	voice: "",
	lead: "",
	comp: "",
	deep: 0,
	without: [],
	lyric: "",
	seed: 0,
};

const seededRandom = (seed) => () => (seed = (seed * 16807 + 11) % 2147483647) / 2147483647;

// More bass lines than the chord panel's, for making the bass anew: [step, length, degrees above the root].
const BASS_VARIATIONS = [
	[
		[0, 3, 0],
		[6, 2, 0],
		[8, 3, 4],
		[14, 2, 2],
	],
	[
		[2, 3, 0],
		[6, 2, 2],
		[8, 4, 4],
	],
	[
		[0, 6, 0],
		[8, 2, 4],
		[10, 2, 2],
		[12, 3, 0],
	],
	[
		[4, 2, 0],
		[6, 2, 2],
		[8, 3, 4],
		[12, 3, 0],
	],
	[
		[0, 2, 0],
		[3, 2, 0],
		[6, 2, 4],
		[10, 2, 2],
		[12, 4, 0],
	],
];

/** Where a tune may move: scale steps around `base` as MIDI notes, and the lowest and highest step a voice reaches. */
function tuneSpace({ key, mode, chords }, { up = 0, range = null }) {
	const scale = SCALE_DEGREES[chords[0] ?? mode];
	let base = 60 + key + (key > 6 ? -12 : 0);
	if (range) {
		const middle = (range[0] + range[1]) / 2;
		while (base > middle) base -= 12;
		while (base + 6 < middle - 6) base += 12;
	}
	const at = (i) => base + scale[mod(i, 7)] + 12 * Math.floor(i / 7);
	let lowest = -3 + up;
	let highest = 10 + up;
	if (range) {
		lowest = -14;
		while (at(lowest) < range[0]) lowest++;
		highest = 14;
		while (at(highest) > range[1]) highest--;
	}
	return { at, lowest, highest };
}

/** The scale step of the chord on `degree` nearest to `position`. */
function nearestChordStep(degree, position, { lowest, highest }) {
	let best = position;
	let smallestGap = 99;
	for (const tone of [degree - 1, degree + 1, degree + 3])
		for (const octave of [-14, -7, 0, 7]) {
			const candidate = tone + octave;
			if (candidate < lowest || candidate > highest) continue;
			if (Math.abs(candidate - position) < smallestGap) {
				smallestGap = Math.abs(candidate - position);
				best = candidate;
			}
		}
	return best;
}

const songMood = (plan) => SONG_MOODS[plan.mood] ?? {};
const noteCount = (plan) => (plan.notes ? NOTE_COUNTS[plan.notes] : (songMood(plan).busy ?? 0));

/** The progressions that go with a plan, in the mode it asks for. */
function progressionsFor(plan) {
	const mode = plan.mode || songMood(plan).mode;
	const inMode = (names) => names.filter((name) => !mode || PROGRESSIONS[name][0] === mode);
	const wanted = inMode(songMood(plan).progs ?? SONG_GENRES[plan.genre][2]);
	if (wanted.length) return wanted;
	const ofGenre = inMode(SONG_GENRES[plan.genre][2]);
	return ofGenre.length
		? ofGenre
		: inMode(Object.keys(PROGRESSIONS)).filter((name) => PROGRESSIONS[name][1].length < 9);
}

/** Drums by pad for two bars, fitted to the mood and the number of notes. `rnd` varies them when they are made anew. */
function composeDrums(plan, kind, rnd = null) {
	const rows = SONG_GENRES[plan.genre][8];
	const mood = songMood(plan);
	const count = noteCount(plan);
	const steps = {};
	for (const [pad, row] of Object.entries(rows)) {
		let bars = row + (kind === "hook" && +pad === 3 ? row.slice(0, 12) + "x.2." : row);
		if (kind === "bridge" && +pad !== 0 && +pad !== 5) bars = ".".repeat(32);
		if (count < 0) bars = bars.replace(/[o234]/g, (mark) => (mark === "o" ? "." : "x"));
		if (count > 0 && (+pad === 3 || +pad === 7)) bars = bars.replace(/\./g, (_, i) => (i % 2 ? "o" : "."));
		if (mood.soft) bars = bars.replace(/X/g, "x");
		if (mood.hard && +pad < 3) bars = bars.replace(/x/g, "X");
		if (rnd)
			bars = [...bars]
				.map((mark, i) => {
					if (+pad === 0 || i % 8 === 0) return mark;
					const chance = rnd();
					if (mark === "." && i % 2 === 0 && chance < 0.1) return "o";
					if (mark === "x" && +pad >= 3 && chance < 0.12) return "2";
					return mark === "o" && chance < 0.25 ? "." : mark;
				})
				.join("");
		steps[pad] = bars;
	}
	if (kind === "hook" && plan.genre !== "ambient") steps[4] ??= "..............x." + "..............x.";
	if (rnd && plan.genre !== "ambient" && rnd() < 0.7) {
		const pad = [2, 6, 7, 9][Math.floor(rnd() * 4)];
		const line = ["......x.........", "...x......x.....", "..............x.", "..o...o...o...o."][
			Math.floor(rnd() * 4)
		];
		steps[pad] ??= line + line;
	}
	return steps;
}

const DRUM_FILLS = ["............2.xx", "..........x.x.2x", "........x..x.xx.", "............x3.X"];

const drumSource = (plan, steps, bars, at = 0) => ({
	t: "seq",
	bars,
	swing: { lofi: 30, hiphop: 18, onedrop: 12, lovers: 12, jazz: 36, funk: 10 }[plan.genre] ?? 0,
	pads: Object.fromEntries(Object.keys(steps).map((i) => [i, deepCopy(DEFAULT_KIT[i])])),
	steps,
	feel: { ...GROOVES[plan.genre], seed: mod((plan.seed || 1) * 31 + at, 1e6) },
});

/**
 * The clips of one section by part (d drums, b bass, c chords, m tune, p pad), from the start of the song.
 * `section`: {at, bars, kind, chords, feel, low, drums, tune, fill}.
 */
function sectionClips(plan, { key, mode }, section) {
	const { at, bars, kind, chords, feel, low } = section;
	const genre = SONG_GENRES[plan.genre];
	const mood = songMood(plan);
	const plays = partInstruments(plan);
	const clipsOf = { d: [], b: [], c: [], m: [], p: [] };
	const beats = bars * 4;
	const put = (part, src, name, from = 0, length = beats) => {
		if (!plan.without.includes(part) && length > 0)
			clipsOf[part].push({ at: at + from, len: length, name, src, part });
	};
	const harmony = { key, mode, prog: chords };
	const part = chordPart({ ...harmony, feel, low, bars: 1 });
	const seed = mod((plan.seed || 1) * 17, 1e6);
	const strings = ["guitar", "pluck", "nylon", "ukulele"].includes(plan.comp || genre[5]);
	const played = { ...GROOVES[plan.genre], seed, strum: strings ? 0.07 : 0.015 };
	const [chordMode, degrees] = progressionOf(chords);
	const bass = walkBass(part.lows, { key, mode: chordMode ?? mode, degrees });
	const drums = section.drums && bars >= 4 ? fourBarDrums(section.drums, seed + at) : null;
	if (kind === "intro") {
		const hats = genre[8][3] ? { 3: genre[8][3] } : genre[8][7] ? { 7: genre[8][7] } : null;
		if (hats) put("d", drumSource(plan, hats, 1), "ハット", 8, 8);
	} else if (section.fill && bars >= 8) {
		put("d", drumSource(plan, drums, 4, at), "ドラム", 0, beats - 8);
		const steps = { ...section.drums };
		const hush = (text) => text.slice(0, 28) + "....";
		for (const pad of [3, 7]) if (steps[pad]) steps[pad] = hush(steps[pad]);
		steps[1] = (steps[1] ?? ".".repeat(32)).slice(0, 16) + section.fill;
		steps[4] = ".".repeat(32);
		put("d", drumSource(plan, steps, 2, at + 1), "フィル", beats - 8, 8);
	} else put("d", drumSource(plan, drums ?? section.drums, drums ? 4 : 2, at), "ドラム");
	if (part.lows.length && kind !== "intro")
		put(
			"b",
			{
				t: "notes",
				...instrumentSource(plays.b),
				bars: part.bars,
				notes: playedByHand(bass, { seed, soft: 0.08 }),
			},
			"ベース",
		);
	put(
		"c",
		{
			t: "notes",
			...instrumentSource(plays.c),
			bars: part.bars,
			notes: playedByHand(part.notes, played),
		},
		"コード",
	);
	if (kind === "hook" || kind === "bridge" || kind === "end" || (mood.pad && kind === "verse"))
		put(
			"p",
			{
				t: "notes",
				...instrumentSource("pad"),
				bars: part.bars,
				notes: chordPart({ ...harmony, feel: "のばす", low: "なし", bars: 1 }).notes.map(
					([start, length, midi]) => [start, length, midi, 58],
				),
			},
			"広がり",
		);
	if (section.tune)
		put(
			"m",
			{
				t: "notes",
				...instrumentSource(plays.m),
				bars: section.tuneBars,
				// A voice sings what is written; an instrument plays it.
				notes: section.lines ? section.tune : playedByHand(section.tune, { seed: seed + 1, soft: 0.1 }),
			},
			kind === "hook" ? "サビのメロディ" : "メロディ",
		);
	if (section.lines) for (const clip of clipsOf.m) clip.lines = section.lines.map((line) => line.text);
	return clipsOf;
}

/** A tune for a section: over its chords, or one note per syllable of its lyric. */
function composeTune(plan, harmony, section, rnd) {
	const range = VOICE_RANGES[plan.voice] ?? null;
	const up = range ? 0 : (songMood(plan).up ?? 0);
	if (section.lines) return composeSungTune(harmony, section, rnd, { range: range ?? [55, 74] });
	const busy = (section.kind === "hook" ? 0.65 : 0.35) + noteCount(plan) * 0.3;
	// Chords of four bars go round twice under one tune, open the first time and closed the second.
	const cycle = harmony.chords[1].length;
	const tuneBars = cycle <= 4 && section.bars % 8 === 0 ? 8 : cycle;
	return {
		tune: composeMelody(harmony, rnd, {
			bars: tuneBars,
			busy,
			up: up + (section.kind === "hook" && !range ? section.lift : 0),
			range,
		}),
		tuneBars,
	};
}

function composeParts(options) {
	const plan = { ...PLAN_DEFAULTS, ...options };
	const genre = SONG_GENRES[plan.genre];
	const mood = songMood(plan);
	const rnd = seededRandom(plan.seed || 1);
	const pick = (choices) => choices[Math.floor(rnd() * choices.length)];
	const key = plan.key >= 0 ? plan.key : pick([0, 2, 3, 5, 7, 9, 10]);
	const [slow, fast] = genre[1];
	const share = mood.tempo == null ? rnd() : clamp(mood.tempo + (rnd() - 0.5) * 0.2, 0, 1);
	const bpm = plan.bpm || Math.round(slow + share * (fast - slow));
	const names = progressionsFor(plan);
	const verseName = pick(names);
	const mode = PROGRESSIONS[verseName][0];
	const others = names.filter((name) => name !== verseName && PROGRESSIONS[name][0] === mode);
	const chordsOf = { verse: PROGRESSIONS[verseName], hook: PROGRESSIONS[others.length ? pick(others) : verseName] };
	const lift = rnd() < 0.5 ? 0 : 7; // Some choruses sing an octave higher.
	const song = { key, mode, bpm };
	const layout = plan.lines
		? lyricLayout(plan.lines, plan.form)
		: SONG_FORMS[plan.form][1].map((kind) => ({ kind, bars: sectionBars(kind) }));
	const tunes = {};
	const parts = { d: [], b: [], c: [], m: [], p: [] };
	const sections = [];
	let at = 0;
	layout.forEach(({ kind, bars, lines }, i) => {
		const chords = kind === "hook" ? chordsOf.hook : chordsOf.verse;
		const long = kind === "bridge" || (kind === "end" && plan.genre !== "house");
		const section = {
			at,
			bars,
			kind,
			chords,
			feel: long ? "のばす" : (mood.feel ?? genre[3]),
			low: genre[4],
			...(lines ? { lines } : {}),
		};
		const material = { ...section, lift, drums: composeDrums(plan, kind) };
		if (noteCount(plan) >= 0 && layout[i + 1]?.kind === "hook" && genre[8][0]) material.fill = pick(DRUM_FILLS);
		if (kind === "verse" || kind === "hook") {
			const harmony = { key, mode, chords };
			if (lines) Object.assign(material, composeTune(plan, harmony, material, rnd));
			else Object.assign(material, (tunes[kind] ??= composeTune(plan, harmony, material, rnd)));
		}
		const made = sectionClips(plan, song, material);
		for (const part in parts) parts[part].push(...made[part]);
		sections.push({ ...section, name: SECTION_NAMES[kind] });
		at += bars * 4;
	});
	return { bpm, key, mode, plan, tr: parts, secs: sections.map(({ name, at }) => [name, at]), sections, len: at };
}

const SONG_TRACKS = [
	["d", "ドラム", 0.82, {}],
	["b", "ベース", 0.8, { lo: 2, loF: 90 }],
	["c", "コード", 0.5, { hp: 200, pan: -0.18, rs: 0.12 }],
	["m", "メロディ", 0.52, { es: 0.22, rs: 0.14, pan: 0.08 }],
	["p", "広がり", 0.34, { hp: 250, rs: 0.3 }],
];

/**
 * What brings each instrument to the level its part has in a mix, in dB: the tune in front, the bass and the drums beside it,
 * the chords behind, and all of them together with hardly a peak over full scale. Measured in LUFS, each part alone.
 */
const PART_LEVELS = {
	d: { drums: -5.5 },
	b: { deep: -7.5, sub: -8, rubber: 5, bass: 1, upright: -2, fingerbass: 2 },
	c: { guitar: 6, organ: -2, pad: -4, strings: -3, piano: 0, epiano: -1, acguitar: 2, rockguitar: 1 },
	m: {
		melodica: 3.5,
		lead: 3.5,
		brass: 6.5,
		strings: 7,
		bubble: 8.5,
		pluck: 10,
		organ: 1.5,
		piano: 3,
		epiano: 2.5,
		acguitar: 4,
		rockguitar: 3,
		sax: 4,
		trumpet: 5,
	},
	p: { pad: 4 },
};
/** The instrument each part of a song is played on. */
const partInstruments = (plan) => {
	const genre = SONG_GENRES[plan.genre];
	const mood = songMood(plan);
	return {
		d: "drums",
		b: mood.low ?? genre[7],
		c: plan.comp || genre[5],
		m: plan.lead || mood.lead || genre[6],
		p: "pad",
	};
};

function songTrack(part, plan) {
	const i = SONG_TRACKS.findIndex(([key]) => key === part);
	const [, name, vol, settings] = SONG_TRACKS[i];
	const tr = PART_LEVELS[part][partInstruments(plan)[part]] ?? 0;
	const track = { name, ord: i, vol, pan: 0, color: TRACK_COLORS[i], ...(tr && { tr }), ...settings };
	if (plan.deep || songMood(plan).deep)
		for (const send of ["es", "rs"]) if (track[send]) track[send] = +Math.min(0.6, track[send] * 1.9).toFixed(3);
	return track;
}

const songName = ({ plan, key, mode }) =>
	`${SONG_GENRES[plan.genre][0].replace(/\s*[（(].*/, "")} ${NOTE_NAMES[key]}${mode === "minor" ? "m" : ""} #${plan.seed % 1000}`;

/** A composed song as the project's keys. */
function songKeys(song, id = createId()) {
	const { lines: _, ...plan } = song.plan;
	const made = { plan, key: song.key, mode: song.mode, trk: {} };
	const keys = {
		bpm: song.bpm,
		mst: { ...MASTER_DEFAULTS },
		vkey: { key: song.key, mode: song.mode },
		marks: song.sections.map((section) => ({ ...section })),
		made,
	};
	for (const [part] of SONG_TRACKS) {
		if (!song.tr[part].length) continue;
		const trackId = createId();
		made.trk[part] = trackId;
		keys["trk:" + trackId] = songTrack(part, plan);
		for (const clip of song.tr[part]) keys["clip:" + createId()] = { trk: trackId, off: 0, ...clip };
	}
	keys.proj = { id, name: songName(song), ...(plan.lyric ? { lyric: plan.lyric } : {}) };
	return keys;
}

async function composeSong(options) {
	const song = composeParts(options);
	const keep = await saveBeforeLeaving();
	const keys = songKeys(song);
	await swapProject(keys);
	daw.view = "edit";
	showPage("daw");
	needsRedraw = true;
	editClip("fit");
	return { ...song, name: keys.proj.name, kept: !!keep };
}
