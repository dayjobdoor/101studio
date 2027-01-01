// What a controller can do: every action has a name for the panel and a kind. A "press" gets 1 and 0, a "level" 0 to 1, a
// "turn" the steps moved. `deck` actions are for deck A or B; `lamp` says whether the button lights.

const PAD_MODE_NAMES = ["CUE", "LOOP", "JUMP", "ROLL", "FX", "STEM", "KEY", "PAD"];
const beatEffect = { i: 0, on: false, deck: null };

const levelOf = (param) => (value, deck) => {
	const [, min, max, middle] = MIXER_PARAMS[param];
	const centred = min < 0 && param !== "vol";
	setMixerParam(
		deck,
		param,
		!centred ? value : value < 0.5 ? min + (middle - min) * value * 2 : middle + (max - middle) * (value * 2 - 1),
	);
};

const onPress = (action) => (value, deck) => {
	if (value) action(deck);
};

// Turning the platter while it is touched scratches; its rim, or a platter not touched, pushes the beat a little.
const RIM_PUSH = 0.0009;
const rimTurned = { A: 0, B: 0 };

setInterval(() => {
	for (const deck of [deckA, deckB]) {
		const steps = rimTurned[deck.id];
		if (!steps) continue;
		rimTurned[deck.id] = 0;
		if (!deck.buffer || deck.scr) continue;
		if (deck.playing) deck.nudge(steps * RIM_PUSH);
		else deck.seek(deck.at + steps * 0.004);
	}
}, 70);

function setBeatEffect(on) {
	if (on === beatEffect.on) return;
	if (on) {
		beatEffect.deck = deckOnAir() ?? deckA;
		startDeckEffect(beatEffect.deck, beatEffect.i);
	} else if (beatEffect.deck) stopDeckEffect(beatEffect.deck, beatEffect.i);
	beatEffect.on = on;
	showToast(`${DECK_EFFECTS[beatEffect.i]} ${on ? "オン" : "オフ"}`);
}

const GEAR_ACTIONS = {
	play: {
		name: "再生 / 一時停止",
		kind: "press",
		deck: true,
		run: onPress((deck) => deck.toggle()),
		lamp: (deck) => deck.playing,
	},
	cue: {
		name: "キュー",
		kind: "press",
		deck: true,
		run: onPress((deck) => deck.doCue()),
		lamp: (deck) => !!deck.buffer && !deck.playing,
	},
	sync: {
		name: "シンク",
		kind: "press",
		deck: true,
		run: onPress((deck) => deck.setSync(!deck.sync)),
		lamp: (deck) => deck.sync,
	},
	ear: { name: "ヘッドホンで聴く", kind: "press", deck: true, run: onPress(toggleEar), lamp: (deck) => !!deck.ear },
	load: {
		name: "選んだ曲を読み込む",
		kind: "press",
		deck: true,
		run: onPress((deck) => {
			const song = shownSongs.find((song) => song.id === selectedSongId);
			if (song) loadDeck(deck, song);
			else showToast("曲を選んでから押してください。");
		}),
	},
	lock: {
		name: "キーロック",
		kind: "press",
		deck: true,
		run: onPress((deck) => deck.setLock(!deck.lock)),
		lamp: (deck) => deck.lock,
	},
	slip: {
		name: "スリップ",
		kind: "press",
		deck: true,
		run: onPress((deck) => deck.setSlip(!deck.slipOn)),
		lamp: (deck) => deck.slipOn,
	},
	keySync: {
		name: "キーを合わせる",
		kind: "press",
		deck: true,
		run: onPress((deck) => deck.matchKey()),
		lamp: (deck) => !!deck.semi,
	},
	start: { name: "曲の頭へ", kind: "press", deck: true, run: onPress((deck) => deck.seek(deck.head || 0)) },
	loopIn: { name: "ループの始まり", kind: "press", deck: true, run: onPress((deck) => deck.markLoop("in")) },
	loopOut: {
		name: "ループの終わり",
		kind: "press",
		deck: true,
		run: onPress((deck) => deck.markLoop("out")),
		lamp: (deck) => !!deck.loop,
	},
	loop: {
		name: "4拍ループ",
		kind: "press",
		deck: true,
		run: onPress((deck) => deck.setLoop(deck.loop?.beats || 4)),
		lamp: (deck) => !!deck.loop,
	},
	loopHalf: { name: "ループを半分に", kind: "press", deck: true, run: onPress((deck) => deck.scaleLoop(0.5)) },
	loopDouble: { name: "ループを2倍に", kind: "press", deck: true, run: onPress((deck) => deck.scaleLoop(2)) },
	tempo: {
		name: "テンポ",
		kind: "level",
		deck: true,
		run: (value, deck) => {
			const pct = +((value * 2 - 1) * djSettings().rng).toFixed(2);
			// A resting slider flickers by a step, which must not end a sync.
			if (Math.abs(pct - (deck.slidTo ?? 99)) < (deck.sync ? 0.3 : 0.015)) return;
			deck.slidTo = pct;
			deck.setPct(Math.abs(pct) < 0.03 ? 0 : pct);
		},
	},
	trim: {
		name: "入力の音量",
		kind: "level",
		deck: true,
		run: (value, deck) => {
			deck.trim = (value * 2 - 1) * 12;
			applyTrim(deck);
		},
	},
	hi: { name: "HI", kind: "level", deck: true, run: levelOf("hi") },
	mid: { name: "MID", kind: "level", deck: true, run: levelOf("mid") },
	low: { name: "LOW", kind: "level", deck: true, run: levelOf("low") },
	flt: { name: "フィルター", kind: "level", deck: true, run: levelOf("flt") },
	vol: { name: "音量フェーダー", kind: "level", deck: true, run: levelOf("vol") },
	touch: {
		name: "ジョグに触れる",
		kind: "press",
		deck: true,
		run: (value, deck) => (value ? deck.grab() : deck.drop()),
	},
	jog: {
		name: "ジョグ",
		kind: "turn",
		deck: true,
		run: (steps, deck, { ticks = 720 } = {}) => {
			if (deck.scr) deck.drag((steps * 1.8) / ticks);
			else rimTurned[deck.id] += (steps * 720) / ticks;
		},
	},
	rim: {
		name: "ジョグの外周",
		kind: "turn",
		deck: true,
		run: (steps, deck, { ticks = 720 } = {}) => (rimTurned[deck.id] += (steps * 720) / ticks),
	},
	search: {
		name: "曲の中をすばやく移動",
		kind: "turn",
		deck: true,
		run: (steps, deck) => deck.buffer && deck.seek(deck.pos() + steps * 0.05),
	},
	needle: {
		name: "ニードルサーチ（止まっている曲）",
		kind: "level",
		deck: true,
		run: (value, deck) => deck.buffer && !deck.playing && deck.seek(value * deck.dur),
	},
	...Object.fromEntries(
		Array.from({ length: 8 }, (_, i) => [
			`pad${i + 1}`,
			{
				name: `パッド ${i + 1}`,
				kind: "press",
				deck: true,
				run: (value, deck, { mode, shift } = {}) => {
					if (mode && deck.mode !== mode && value) deck.mode = mode;
					value ? deck.down8(i, !!shift) : deck.up8(i);
					renderDj();
				},
				lamp: (deck, { mode, shift } = {}) => !shift && isPadLit(deck, i, mode ?? deck.mode),
			},
		]),
	),
	...Object.fromEntries(
		PAD_MODE_NAMES.map((mode) => [
			`mode${mode}`,
			{
				name: `パッドを ${mode} にする`,
				kind: "press",
				deck: true,
				run: onPress((deck) => {
					deck.mode = mode;
					renderDj();
				}),
				lamp: (deck) => deck.mode === mode,
			},
		]),
	),
	xf: {
		name: "クロスフェーダー",
		kind: "level",
		run: (value) => {
			if (Math.abs(value - crossfade) < 0.006) return;
			if (activeFade) stopAutoMix();
			setCrossfade(value);
		},
	},
	master: {
		name: "マスター音量",
		kind: "level",
		run: (value) => {
			masterKnobs[0].value = value;
			masterKnobs[0].oninput();
		},
	},
	phonesMix: { name: "ヘッドホン: CUE とマスターの割合", kind: "level", run: (value) => slidePhones("mix", value) },
	phonesLevel: { name: "ヘッドホン: 音量", kind: "level", run: (value) => slidePhones("level", value) },
	browse: {
		name: "曲を選ぶ",
		kind: "turn",
		run: (steps) => {
			if (currentPage !== "dj") showPage("dj");
			moveSongSelection(steps);
		},
	},
	browsePress: { name: "選んだ曲を空いたデッキへ", kind: "press", run: onPress(() => loadSelectedSong()) },
	quantize: { name: "クオンタイズ", kind: "press", run: onPress(() => $("qz").click()), lamp: () => quantizeOn },
	mix: { name: "次の曲へつなぐ", kind: "press", run: onPress(() => startAutoMix()), lamp: () => !!activeFade },
	autoDj: { name: "おまかせDJ", kind: "press", run: onPress(() => setAutoDj(!autoDjOn)), lamp: () => autoDjOn },
	fx: {
		name: "エフェクト オン / オフ",
		kind: "press",
		run: onPress(() => setBeatEffect(!beatEffect.on)),
		lamp: () => beatEffect.on,
	},
	fxNext: {
		name: "エフェクトを選ぶ",
		kind: "press",
		run: onPress(() => {
			setBeatEffect(false);
			beatEffect.i = (beatEffect.i + 1) % 6; // Brake and Out stop the deck: they stay on the pads.
			showToast(`エフェクト: ${DECK_EFFECTS[beatEffect.i]}`);
		}),
	},
	fxLevel: {
		name: "エフェクトの深さ",
		kind: "level",
		run: (value) => {
			const nodes = beatEffect.on && beatEffect.deck?.n;
			if (nodes) glideTo(beatEffect.i === 2 ? nodes.rs.gain : nodes.es.gain, value * 1.1);
		},
	},
	dawPlay: {
		name: "DTM: 再生 / 停止",
		kind: "press",
		run: onPress(() => $("dPlay").click()),
		lamp: () => daw.playing,
	},
	record: { name: "録音", kind: "press", run: onPress(() => $("rec").click()) },
};

// Levels from a knob change often: heard at once, saved when it rests.
let slidPhones = null;
let slidPhonesTimer = 0;

function slidePhones(key, value) {
	slidPhones = { ...(slidPhones ?? {}), [key]: value };
	applyPhones({ ...phonesSettings(), ...slidPhones });
	clearTimeout(slidPhonesTimer);
	slidPhonesTimer = setTimeout(() => {
		updatePhones(slidPhones);
		slidPhones = null;
	}, 400);
}

function isPadLit(deck, i, mode) {
	if (mode === "PAD") return !!padAt(i);
	if (!deck.buffer) return false;
	if (mode === "CUE") return deck.hot[i] != null;
	if (mode === "LOOP") return deck.loop?.beats === LOOP_BEATS[i];
	if (mode === "STEM") return isStemLit(deck, i);
	if (mode === "KEY") return KEY_SHIFTS[i] === deck.semi;
	return true;
}
