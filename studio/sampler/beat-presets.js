// Starter beats: the steps of the built-in kit's pads, never its sounds, and the tempo such a beat is played at, which is set
// only while there is no song. Those with a `genre` are the composer's (`SONG_GENRES`).

const BEAT_PRESETS = {
	ワンドロップ: { genre: "onedrop" },
	// As the one drop, but the kick is on the first beat too.
	ロッカーズ: {
		0: "X.......X.......",
		5: "........x.......",
		3: "x.o.x.o.x.o.x.o.",
		4: "..............x.",
		bpm: 78,
		isReggae: true,
	},
	ステッパーズ: { genre: "steppers" },
	ラヴァーズロック: { genre: "lovers" },
	ハウス: {
		0: "x...x...x...x...",
		2: "....x.......x...",
		3: "..x...x...x...x.",
		4: "..x...x...x...x.",
		7: "x.xxx.xxx.xxx.xx",
		bpm: 123,
	},
	テクノ: {
		0: "x...x...x...x...",
		3: "x.x.x.x.x.x.x.xx",
		4: "..x...x...x...x.",
		5: "...x..x....x..x.",
		10: "..xx..xx..xx..xx",
		bpm: 132,
	},
	ダンスホール: {
		0: "x..x....x..x....",
		1: "......x.......x.",
		3: "x.x.x.x.x.x.x.xx",
		5: "...x..x....x..x.",
		10: "x..x..x.x..x....",
		bpm: 98,
		isReggae: true,
	},
	ブレイク: { 0: "x.x.......xx....", 1: "....x..x.x..x..x", 3: "x.x.x.x.x.x.x.x.", 4: "..............x.", bpm: 130 },
	ヒップホップ: {
		0: "x......x..x.....",
		1: "....x.......x...",
		3: "x.x.x.x.x.x.x.x.",
		7: "...x......x....x",
		swing: 28,
		bpm: 90,
	},
};

$("sPre").append(
	el("option", { value: "", textContent: "ビート" }),
	...Object.keys(BEAT_PRESETS).map((name) => el("option", { value: name, textContent: name })),
);

/** A beat's steps by pad, its swing and its tempo. */
function beatPreset(name) {
	const { genre, ...own } = BEAT_PRESETS[name];
	if (!genre) return own;
	const [slow, fast] = SONG_GENRES[genre][1];
	return { ...SONG_GENRES[genre][8], bpm: Math.round((slow + fast) / 2) };
}

/** Puts a beat into the pattern and plays it, unless other music plays that it would run across. */
async function chooseBeat(name) {
	const preset = beatPreset(name);
	const isFree = !clips().length;
	const changes = { seqlen: 1, swing: preset.swing || 0, ...(isFree ? { bpm: preset.bpm } : {}) };
	for (let i = 0; i < 32; i++)
		if (preset[i]) changes[sequenceKey(i)] = preset[i];
		else if (project[sequenceKey(i)]) changes[sequenceKey(i)] = null;
	samplerState.page = 0;
	const isAlone = !daw.playing && !deckOnAir() && !isMacPlaying();
	if (isAlone && !samplerState.playing) ensureAudio(); // While the choice is handled, or the browser keeps silent.
	const saved = await commit(changes, true, `ビート「${name}」を入れる`);
	if (!saved) return;
	if (isAlone && !samplerState.playing) {
		await Promise.allSettled(Object.keys(preset).map((i) => padAt(i) && ensureSource(padAt(i).src)));
		playSequence();
	}
	showToast(
		isFree ? `「${name}」を入れました。${preset.bpm} BPM です。` : `「${name}」を、曲のテンポのまま入れました。`,
		false,
		["戻す", undoChange],
	);
}

$("sPre").onchange = (event) => {
	const name = event.target.value;
	event.target.value = "";
	if (BEAT_PRESETS[name]) chooseBeat(name);
};
