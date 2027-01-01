// Chord progressions with bass patterns, placed as clips.

const SCALE_DEGREES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] };

const PROGRESSIONS = {
	王道進行: ["major", [4, 5, 3, 6]],
	カノン: ["major", [1, 5, 6, 3, 4, 1, 4, 5]],
	小室進行: ["major", [6, 4, 5, 1]],
	ポップパンク: ["major", [1, 5, 6, 4]],
	丸の内: ["major", [4, 3, 6, 1], 1],
	"ルーツ（I–IV）": ["major", [1, 4, 1, 4]],
	ラヴァーズ: ["major", [1, 6, 2, 5], 1],
	"ワンドロップ（i–VII）": ["minor", [1, 7, 1, 7]],
	ステッパーズ: ["minor", [1, 4, 1, 5]],
	哀愁: ["minor", [1, 6, 3, 7]],
	アンダルシア: ["minor", [1, 7, 6, 5]],
	ツーファイブ: ["major", [2, 5, 1, 1], 1],
	ブルース12: ["major", [1, 1, 1, 1, 4, 4, 1, 1, 5, 4, 1, 5]],
	夕暮れ: ["major", [4, 1, 5, 6]],
	お祭り: ["major", [1, 4, 5, 4]],
	夜更け: ["minor", [1, 6, 4, 5]],
	泣きの進行: ["minor", [4, 7, 3, 6]],
	霧: ["minor", [1, 3, 7, 4], 1],
};

/** A progression by its name, or one kept as it is: [mode, degrees, with sevenths]. */
const progressionOf = (progression) => (Array.isArray(progression) ? progression : PROGRESSIONS[progression]);

const CHORD_RHYTHMS = {
	のばす: [[0, 16]],
	四つ打ち: [
		[0, 3],
		[4, 3],
		[8, 3],
		[12, 3],
	],
	"裏打ち（スカンク）": [
		[4, 1],
		[12, 1],
	],
	"裏打ち 2つ": [
		[4, 1],
		[6, 1],
		[12, 1],
		[14, 1],
	],
	バブル: [
		[2, 1],
		[3, 1],
		[6, 1],
		[7, 1],
		[10, 1],
		[11, 1],
		[14, 1],
		[15, 1],
	],
	分散: "arp",
	ダンスホール: [
		[0, 2],
		[3, 2],
		[6, 2],
		[8, 2],
		[11, 2],
		[14, 2],
	],
};

const BASS_RHYTHMS = {
	なし: null,
	ルート: [[0, 14, 0]],
	ワンドロップ: [
		[2, 2, 0],
		[6, 3, 4],
		[10, 2, 0],
		[13, 2, 2],
	],
	ステッパー: [
		[0, 3, 0],
		[4, 3, 0],
		[8, 3, 4],
		[12, 3, 2],
	],
	ダンスホール: [
		[0, 2, 0],
		[3, 3, 0],
		[8, 2, 0],
		[11, 3, 4],
	],
};

const chordSettings = {
	key: 0,
	mode: "major",
	prog: "王道進行",
	feel: "のばす",
	low: "ルート",
	sound: "organ",
	bars: 1,
};

function chordVoicing(mode, degree, seven, key, oct = 4) {
	const scale = SCALE_DEGREES[mode];
	const at = (i) => key + scale[(((degree - 1 + i) % 7) + 7) % 7] + 12 * Math.floor((degree - 1 + i) / 7);
	const tri = [0, 2, 4, ...(seven ? [6] : [])].map((i) => at(i) + 12 * (oct + 1));
	return tri
		.map((midi) => {
			while (midi > 12 * (oct + 1) + 11) midi -= 12;
			return midi;
		})
		.sort((a, b) => a - b);
}

function chordPart({ key, mode, prog: progression, feel, low, bars = 1 }) {
	const [ownMode, degs, seven] = progressionOf(progression);
	const chordMode = ownMode ?? mode;
	const lowRhythm = Array.isArray(low) ? low : BASS_RHYTHMS[low];
	const notes = [];
	const lows = [];
	const voicings = leadVoices(degs.map((degree) => chordVoicing(chordMode, degree, seven, key)));
	degs.forEach((degree, i) => {
		const at = i * 16 * bars;
		const voicing = voicings[i];
		const rhythm = CHORD_RHYTHMS[feel];
		for (let b = 0; b < bars; b++) {
			const repeat = at + b * 16;
			if (rhythm === "arp")
				for (let k = 0; k < 8; k++)
					notes.push([
						repeat + k * 2,
						2,
						voicing[[0, 1, 2, 1][k % 4] % voicing.length] + (k >= 4 ? 12 : 0),
						k % 4 ? 84 : 104,
					]);
			else
				for (const [start, length] of rhythm)
					for (const midi of voicing) notes.push([repeat + start, length, midi, start % 8 ? 92 : 104]);
			if (lowRhythm) {
				const root = key + SCALE_DEGREES[chordMode][degree - 1];
				const base = key + 36 - (root > 7 ? 12 : 0);
				/** The bass note so many degrees of the scale above the chord's root. */
				const bassAt = (degrees) => {
					const i = degree - 1 + degrees;
					return base + SCALE_DEGREES[chordMode][i % 7] + 12 * Math.floor(i / 7);
				};
				for (const [start, length, degrees] of lowRhythm)
					lows.push([repeat + start, length, bassAt(degrees ?? 0), start ? 96 : 112]);
			}
		}
	});
	return { notes, lows, bars: degs.length * bars };
}

/** The chords of a progression by name, as their notes sound: with sevenths, a major seventh is "M7". */
const chordNames = ({ key, mode, prog: progression }) => {
	const [ownMode, degs, seven] = progressionOf(progression);
	const scale = SCALE_DEGREES[ownMode ?? mode];
	return degs.map((degree) =>
		nameOfChord(
			[0, 2, 4, ...(seven ? [6] : [])].map((third) => {
				const step = degree - 1 + third;
				return key + scale[step % 7] + 12 * Math.floor(step / 7);
			}),
		),
	);
};

function openChordPanel() {
	const settings = chordSettings;
	const show = el("p", { className: "chs" });
	const sel = (label, opts, key) =>
		fineSelect({
			l: label,
			opts,
			get: () => String(settings[key]),
			set: (value) => {
				settings[key] = typeof settings[key] === "number" ? +value : value;
				paint();
			},
		});
	const paint = () => {
		show.replaceChildren(...chordNames(settings).map((name) => el("span", { textContent: name })));
	};
	paint();
	const hear = async () => {
		ensureAudio();
		const part = chordPart(settings);
		const built = await ensureSource({ t: "notes", sound: settings.sound, bars: part.bars, notes: part.notes });
		const lo = part.lows.length
			? await ensureSource({ t: "notes", sound: "bass", bars: part.bars, notes: part.lows })
			: null;
		try {
			settings.play?.forEach((playing) => playing.stop());
		} catch {}
		settings.play = [built, lo].filter(Boolean).map((x) => {
			const source = audioCtx.createBufferSource();
			source.buffer = x.buffer;
			source.connect(masterGain);
			source.start(now() + 0.05);
			return source;
		});
	};
	const stop = () => {
		try {
			settings.play?.forEach((playing) => playing.stop());
		} catch {}
		settings.play = null;
	};
	openFinePanel(
		"chord",
		"コード進行を作る",
		() => [
			fineGroup(
				"進行",
				sel(
					"キー",
					NOTE_NAMES.map((name, i) => [i, name]),
					"key",
				),
				el(
					"div",
					{ className: "wide2" },
					sel(
						"進行",
						Object.keys(PROGRESSIONS).map((key) => [key, key]),
						"prog",
					),
				),
				sel(
					"1コードの長さ",
					[
						[1, "1小節"],
						[2, "2小節"],
					],
					"bars",
				),
			),
			show,
			fineGroup(
				"鳴らし方",
				el(
					"div",
					{ className: "wide2" },
					sel(
						"リズム",
						Object.keys(CHORD_RHYTHMS).map((key) => [key, key]),
						"feel",
					),
				),
				sel(
					"音色",
					[
						["organ", "オルガン"],
						["skank", "スカンク"],
						["pad", "パッド"],
						["pluck", "プラック"],
						["brass", "ブラス"],
						["lead", "リード"],
					],
					"sound",
				),
				sel(
					"ベース",
					Object.keys(BASS_RHYTHMS).map((key) => [key, key]),
					"low",
				),
			),
			el(
				"div",
				{ className: "bar" },
				el("button", { textContent: "聴く", onclick: hear }),
				el("button", { textContent: "止める", onclick: stop }),
				el("button", {
					className: "on hot push",
					textContent: "DTM に置く",
					onclick: async () => {
						stop();
						const part = chordPart(settings);
						const changes = {};
						const trackCount = tracks().length;
						const at = Math.max(0, snapToGrid(daw.pos, 4));
						const ord = (tracks().at(-1)?.ord ?? -1) + 1;
						const put = (name, sound, notes, i) => {
							const trackId = createId();
							const clip = createId();
							changes["trk:" + trackId] = {
								name,
								ord: ord + i,
								vol: sound === "bass" ? 0.8 : 0.62,
								pan: 0,
								color: TRACK_COLORS[(trackCount + i) % TRACK_COLORS.length],
							};
							changes["clip:" + clip] = {
								trk: trackId,
								at,
								len: part.bars * 4,
								off: 0,
								name: settings.prog,
								src: { t: "notes", sound, bars: part.bars, notes },
							};
							return clip;
						};
						const clip = put("コード", settings.sound, part.notes, 0);
						if (part.lows.length) put("ベース", "bass", part.lows, 1);
						daw.sel = clip;
						daw.oct = 48;
						await commit(changes);
						showToast(
							`${NOTE_NAMES[settings.key]} の「${settings.prog}」を置きました。端を伸ばすとくり返します。`,
						);
					},
				}),
			),
		],
		{ ok: () => currentPage === "daw", end: stop },
	);
}
