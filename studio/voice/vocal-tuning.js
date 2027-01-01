// Pitch correction, harmonies and one-press polishing for recorded clips.

const SCALES = {
	major: ["メジャー", [0, 2, 4, 5, 7, 9, 11]],
	minor: ["マイナー", [0, 2, 3, 5, 7, 8, 10]],
	penta: ["メジャー5音", [0, 2, 4, 7, 9]],
	mpenta: ["マイナー5音", [0, 3, 5, 7, 10]],
	chrom: ["半音すべて", [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]],
};

const HARMONIES = [
	["third", "3度上", 2, 0],
	["sixth", "3度下", -2, 0],
	["fifth", "5度上", 4, 0],
	["low", "オクターブ下", 0, -1],
	["high", "オクターブ上", 0, 1],
];

const vocalKey = () => project.vkey || { key: 0, mode: "major" };
const scalePitches = (key) => SCALES[key.mode][1].map((x) => (x + key.key) % 12);

// Guesses the project's key from its notes and songs.
function guessKey() {
	const histogram = new Array(12).fill(0);
	for (const clip of clips())
		if (clip.src.t === "notes") for (const [, length, midi] of clip.src.notes || []) histogram[midi % 12] += length;
	if (histogram.some(Boolean)) {
		let best = null;
		let bestScore = -1;
		for (let k = 0; k < 12; k++)
			for (const mode of ["major", "minor"]) {
				const score = scalePitches({ key: k, mode }).reduce(
					(a, pitch, i) => a + histogram[pitch] * (i === 0 ? 1.5 : i === 4 ? 1.15 : 1),
					0,
				);
				if (score > bestScore) {
					bestScore = score;
					best = { key: k, mode };
				}
			}
		return best;
	}
	for (const clip of clips()) {
		const source = allSongs().find((song) => song.id === (clip.src.id ?? clip.src.track));
		const found = /^([A-G]#?b?)(m?)$/.exec(source ? source.key || songFacts(source).key || "" : "");
		if (found) {
			const i = NOTE_NAMES.indexOf(found[1]);
			if (i >= 0) return { key: i, mode: found[2] ? "minor" : "major" };
		}
	}
	return null;
}

const isAudioClip = (clip) => clip && isRecordedSource(clip.src);

/**
 * Changes what is done to the voice of a recorded clip. `change`: fields of its `src` (null takes one out), or what makes
 * them from the `src` as it is at that moment.
 */
async function updateVocalClip(id, change, words) {
	const changed = (src) => {
		const next = { ...deepCopy(src), ...(typeof change === "function" ? change(src) : change) };
		for (const key in next) if (next[key] == null) delete next[key];
		return next;
	};
	const clip = project["clip:" + id];
	if (!isAudioClip(clip)) return;
	showToast(words || "声を整えています…");
	try {
		await ensureSource(changed(clip.src));
		// Another dial may have been turned while this sound was made: the change goes into the clip as it is now.
		const clipNow = project["clip:" + id];
		if (!isAudioClip(clipNow)) return;
		if (!(await commit({ ["clip:" + id]: { ...deepCopy(clipNow), src: changed(clipNow.src) } }))) return;
		showToast("できました。「戻す」で元に戻せます。");
	} catch (error) {
		showToast("整えられませんでした。" + error.message, true);
	}
}

async function addHarmony(id, [harmonyKey, name, step, octave]) {
	const clip = project["clip:" + id];
	if (!isAudioClip(clip)) return;
	const key = vocalKey();
	const track = project["trk:" + clip.trk];
	const src = { ...deepCopy(clip.src), tn: { scale: scalePitches(key), amt: 1, ms: 18, step, oct: octave } };
	showToast(`「${name}」の声を作っています…`);
	try {
		await ensureSource(src);
		if (!isSame({ clip: project["clip:" + id] }, { clip }))
			throw new Error("作っている間に、元の録音が変わりました。");
		const trackId = createId();
		const clipId = createId();
		const isKept = await commit({
			["trk:" + trackId]: {
				...deepCopy(track),
				name: `${track.name} ${name}`.slice(0, 40),
				ord: (track.ord ?? 0) + 0.01 * (1 + HARMONIES.findIndex((kind) => kind[0] === harmonyKey)),
				vol: (track.vol ?? 0.8) * 0.62,
				pan: { third: -0.38, sixth: 0.38, fifth: 0.5, low: 0, high: -0.5 }[harmonyKey],
				rs: Math.max(track.rs || 0, 0.18),
			},
			["clip:" + clipId]: { ...deepCopy(clip), trk: trackId, name: `${clip.name} ${name}`, src },
		});
		if (isKept) showToast(`「${name}」を重ねました。`);
	} catch (error) {
		showToast("作れませんでした。" + error.message, true);
	}
}

// Cleans and lightly tunes the clip, and gives its track a vocal preset.
async function polishVoice(id) {
	const clip = project["clip:" + id];
	if (!isAudioClip(clip)) return;
	if (!project.vkey) {
		const guessed = guessKey();
		if (guessed) await commit({ vkey: guessed }, false);
	}
	await updateVocalClip(
		id,
		{ cl: 1, tn: { scale: scalePitches(vocalKey()), amt: 0.6, ms: 70 } },
		"雑音を抑え、音程と音量を整えています…",
	);
	const track = project["trk:" + clip.trk];
	if (track) await updateTrack({ id: clip.trk }, { ...CHANNEL_PRESETS["声"], es: track.es || 0.08 });
}

function vocalControls(id) {
	const currentClip = () => project["clip:" + id];
	const tuning = () => currentClip()?.src.tn;
	const key = () => vocalKey();
	const again = (changes) => {
		const nextKey = { ...key(), ...changes };
		commit({ vkey: nextKey }, false).then(() => {
			if (tuning())
				updateVocalClip(id, (src) => (src.tn ? { tn: { ...src.tn, scale: scalePitches(nextKey) } } : {}));
		});
	};
	const put = (changes) =>
		updateVocalClip(id, (src) => ({
			tn: { scale: scalePitches(key()), amt: 0.8, ms: 40, ...(src.tn || {}), ...changes },
		}));
	const bar = el(
		"div",
		{ className: "bar" },
		el("button", {
			textContent: "音ごとに直す",
			title: "声の音を1つずつ、高さや長さまで動かせる画面を開く",
			onclick: () => openVocalEditor(id, "tune"),
		}),
		el("button", {
			className: "on hot",
			textContent: "声をまとめて整える",
			title: "雑音、音程、音量、音色を一度に",
			onclick: () => polishVoice(id),
		}),
		el("button", {
			textContent: "キーを推定",
			onclick: () => {
				const guessed = guessKey();
				if (!guessed) {
					showToast("音符やキーの分かる曲がないので、推定できません。", true);
					return;
				}
				again(guessed);
				showToast(`キーは ${NOTE_NAMES[guessed.key]} ${SCALES[guessed.mode][0]} のようです。`);
			},
		}),
		el("button", {
			textContent: "素の声に戻す",
			onclick: () => updateVocalClip(id, { tn: null, cl: null, ve: null }, "元の声に戻しています…"),
		}),
	);
	return [
		fineGroup(
			"音程補正",
			fineKnob({
				l: "効き",
				min: 0,
				max: 1,
				st: 0.01,
				def: 0,
				raw: false,
				f: (value) => (value ? Math.round(value * 100) + "%" : "OFF"),
				get: () => tuning()?.amt ?? 0,
				set: (value) => (value ? put({ amt: value }) : updateVocalClip(id, { tn: null })),
			}),
			fineKnob({
				l: "合わせる速さ",
				min: 1,
				max: 400,
				st: 1,
				def: 40,
				log: true,
				f: (value) => (value < 6 ? value + " ms（ロボ）" : value + " ms"),
				get: () => tuning()?.ms ?? 40,
				set: (value) => put({ ms: value }),
			}),
			fineSelect({
				l: "キー",
				opts: NOTE_NAMES.map((nextKey, i) => [i, nextKey]),
				get: () => String(key().key),
				set: (value) => again({ key: +value }),
			}),
			fineSelect({
				l: "音階",
				opts: Object.entries(SCALES).map(([key, value]) => [key, value[0]]),
				get: () => key().mode,
				set: (value) => again({ mode: value }),
			}),
		),
		bar,
		el(
			"section",
			{},
			el("h3", { textContent: "ハモリを足す" }),
			el(
				"div",
				{ className: "bar" },
				...HARMONIES.map((harmony) =>
					el("button", { textContent: harmony[1], onclick: () => addHarmony(id, harmony) }),
				),
			),
		),
	];
}
