// Builds the decks' controls and wires the mixer, the crossfader and the library's buttons.

/** What the eight pads of a deck do, one of these at a time. */
const PAD_MODES = {
	CUE: "ホットキュー",
	LOOP: "ループ",
	JUMP: "拍ジャンプ",
	ROLL: "ループロール（押す間）",
	FX: "エフェクト（押す間）",
	STEM: "ステム: ドラム、ベース、上ものを別々に",
	KEY: "キーを半音ずつ変える。最後のパッドは、もう一方の曲に合わせる",
	PAD: "サンプラー",
};
const padModeName = (mode) => (mode === "CUE" ? "HOT CUE" : mode);

for (const deck of [deckA, deckB]) {
	const side = deck.id.toLowerCase();
	const controls = {};
	deck.q = controls;
	deck.in = {};
	const btn = (text, action, label) =>
		el("button", { textContent: text, onclick: action, ariaLabel: `デッキ${deck.id} ${label}` });
	controls.name = el("div", { className: "nm" });
	controls.info = el("button", { className: "lb inf", onclick: () => openGridEditor(deck) });
	controls.rem = el("div", { className: "rem" });
	controls.over = el("canvas", { className: "over", ariaLabel: `デッキ${deck.id} 全体波形` });
	controls.plat = el("canvas", { className: "plat", ariaLabel: `デッキ${deck.id} プラッター` });
	controls.cue = btn("CUE", () => deck.doCue(), "キュー");
	controls.cue.className = "am";
	controls.play = btn("", () => deck.toggle(), "再生");
	controls.play.className = "go";
	controls.sync = btn("SYNC", () => deck.setSync(!deck.sync), "シンク");
	controls.cue.title = "止まっているとき: 今の位置を頭出しの位置にする。流れているとき: そこへ戻って止まる";
	controls.sync.title = "もう一方の曲に、テンポと拍を合わせる";
	controls.modes = Object.entries(PAD_MODES).map(([mode, words]) => {
		const button = btn(
			// The transport's CUE is the cue point; the pads have the hot cues.
			padModeName(mode),
			() => {
				deck.mode = mode;
				renderDj();
			},
			words,
		);
		button.title = words;
		return button;
	});
	controls.pads = Array.from({ length: 8 }, (_, i) => {
		const button = el("button");
		bindPress(
			button,
			(event) => deck.down8(i, event.shiftKey),
			() => deck.up8(i),
		);
		button.oncontextmenu = (event) => {
			event.preventDefault();
			if (deck.mode === "CUE") deck.clearHot(i);
		};
		return button;
	});
	controls.key = btn("LOCK", () => deck.setLock(!deck.lock), "キーロック");
	controls.key.className = "keyb";
	controls.key.title = "テンポを変えても音程を保つ";
	controls.slip = btn("SLIP", () => deck.setSlip(!deck.slipOn), "スリップ");
	controls.slip.className = "keyb";
	controls.slip.title = "ループ、スクラッチ、押している間のホットキューのあと、曲が進んでいた位置へ戻る";
	controls.pct = el("button", {
		className: "pctb",
		title: "押して % を入力",
		ariaLabel: `デッキ${deck.id} テンポを数値で入力`,
		onclick: () =>
			openNumberInput(controls.pct, controls.pct.textContent, (text) => {
				const value = parseNumber(text);
				if (Number.isFinite(value)) deck.setPct(value);
			}),
	});
	const input = el("input", {
		type: "range",
		className: "f v",
		min: -16,
		max: 16,
		step: 0.01,
		value: 0,
		ariaLabel: `デッキ${deck.id} テンポ`,
		title: "テンポ（ダブルクリックで戻す）",
	});
	input.oninput = () => deck.setPct(+input.value);
	input.ondblclick = () => deck.setPct(0);
	controls.tempo = input;
	controls.sign = el("div", { className: "sign" }, el("b"), el("small"));
	$("rig").append(
		el(
			"section",
			{ className: "deck panel " + side, ariaLabel: "デッキ" + deck.id },
			controls.sign,
			el(
				"div",
				{ className: "hd" },
				el("b", { textContent: deck.id }),
				el("div", { style: "min-width:0" }, controls.name, controls.info),
				controls.rem,
				el(
					"div",
					{ className: "nud" },
					...[
						["prev", -0.01, "10ミリ秒戻す"],
						["next", 0.01, "10ミリ秒進める"],
					].map(([icon, seconds, label]) => {
						const nudgeButton = btn("", () => deck.nudge(seconds), label);
						nudgeButton.title = label + "（拍のずれを手で直す）";
						nudgeButton.append(createIcon(icon));
						return nudgeButton;
					}),
				),
			),
			controls.over,
			el(
				"div",
				{ className: "body" },
				el(
					"div",
					{ className: "turn" },
					el("div", { className: "pit" }, controls.pct, input, controls.key, controls.slip),
					controls.plat,
				),
				el(
					"div",
					{ className: "ctl" },
					el("div", { className: "trans" }, controls.cue, controls.play, controls.sync),
					el(
						"div",
						{},
						el("div", { className: "modes" }, ...controls.modes),
						el("div", { className: "p8" }, ...controls.pads),
					),
				),
			),
		),
	);
	let drag = false;
	let wentTo = null;
	const go = (event) => {
		const rect = controls.over.getBoundingClientRect();
		wentTo = event.clientX;
		deck.seek(((event.clientX - rect.left) / rect.width) * deck.dur);
	};
	controls.over.onpointerdown = (event) => {
		if (!deck.buffer) return;
		go(event);
		drag = true;
		controls.over.setPointerCapture(event.pointerId);
	};
	controls.over.onpointermove = (event) => {
		if (drag && !deck.playing) go(event);
	};
	controls.over.onpointerup = (event) => {
		// A click has gone there already: going again would sound the place twice.
		if (drag && deck.playing && event.clientX !== wentTo) go(event);
		drag = false;
	};
	controls.over.onpointercancel = () => (drag = false);
	let ang = null;
	const angleOf = (event) => {
		const rect = controls.plat.getBoundingClientRect();
		return Math.atan2(event.clientY - rect.top - rect.height / 2, event.clientX - rect.left - rect.width / 2);
	};
	controls.plat.onpointerdown = (event) => {
		if (!deck.buffer) return;
		ang = angleOf(event);
		controls.plat.setPointerCapture(event.pointerId);
		deck.grab();
	};
	controls.plat.onpointermove = (event) => {
		if (ang == null) return;
		const angle = angleOf(event);
		let turned = angle - ang;
		if (turned > Math.PI) turned -= 2 * Math.PI;
		if (turned < -Math.PI) turned += 2 * Math.PI;
		ang = angle;
		deck.drag((turned / (2 * Math.PI)) * 1.8);
	};
	controls.plat.onpointerup = controls.plat.onpointercancel = () => {
		if (ang != null) {
			ang = null;
			deck.drop();
		}
	};
}

for (const deck of [deckA, deckB])
	for (const param in MIXER_PARAMS) {
		const [label, min, max, def] = MIXER_PARAMS[param];
		const i = el("input", {
			type: "range",
			min,
			max,
			step: param === "flt" || param === "vol" ? 0.005 : 0.1,
			value: def,
			ariaLabel: `デッキ${deck.id} ${label}`,
		});
		i.oninput = () => setMixerParam(deck, param, +i.value);
		i.ondblclick = () => setMixerParam(deck, param, def);
		deck.in[param] = i;
		if (param === "vol") {
			i.className = "f v";
			const ear = el("button", {
				className: "ear",
				title: "ヘッドホンで聴く",
				ariaLabel: `デッキ${deck.id} をヘッドホンで聴く`,
				onclick: () => toggleEar(deck),
			});
			ear.append(createIcon("phones"), el("b", { textContent: deck.id }));
			deck.q.ear = ear;
			$("f" + deck.id).append(i, ear);
		} else {
			const dial = createKnob(
				i,
				label,
				param === "flt"
					? (value) => (value ? (value < 0 ? "LP " : "HP ") + percent(Math.abs(value)) : "OFF")
					: (value) => signed(value) + " dB",
				def,
			);
			$("k" + deck.id).append(dial);
			if (param !== "flt") {
				deck.kw ??= {};
				deck.kw[param] = dial;
				const button = el("button", {
					className: "kill",
					title: `${label} を切る / 戻す`,
					ariaLabel: `デッキ${deck.id} ${label} を切る`,
					onclick: () => {
						const off = deck.p[param] <= -26;
						if (!off) deck.beforeKill = { ...(deck.beforeKill || {}), [param]: deck.p[param] };
						setMixerParam(deck, param, off ? (deck.beforeKill?.[param] ?? 0) : -26);
					},
				});
				button.append(el("i", { textContent: label }), dial.querySelector("b"));
				dial.querySelector("span").replaceWith(button);
			}
		}
	}

const masterKnobs = [];

function createMasterKnob(size) {
	const x = el("input", { type: "range", min: 0, max: 1, step: 0.01, value: masterVolume, ariaLabel: "マスター音量" });
	x.oninput = () => {
		masterVolume = +x.value;
		if (audioCtx) glideTo(masterGain.gain, masterVolume);
		applyMcLevel();
		for (const knob of masterKnobs) if (knob !== x) knob.value = masterVolume;
	};
	x.ondblclick = () => {
		x.value = 0.7;
		x.oninput();
	};
	masterKnobs.push(x);
	const dial = createKnob(x, "MASTER", percent);
	dial.style.setProperty("--k", size);
	return dial;
}

$("kM").append(createMasterKnob("46px"));

$("xf").oninput = (event) => {
	const value = +event.target.value;
	if (activeFade) stopAutoMix();
	setCrossfade(value);
};

$("xf").ondblclick = () => setCrossfade(0.5);
$("auto").onclick = () => startAutoMix();

$("find").oninput = () => {
	selectedSongId = null;
	renderSongList();
};

$("find").onkeydown = (event) => {
	if (isConverting(event)) return;
	if (event.key === "ArrowDown" || event.key === "ArrowUp") {
		event.preventDefault();
		moveSongSelection(event.key === "ArrowDown" ? 1 : -1);
	} else if (event.key === "Enter") {
		event.preventDefault();
		if (!selectedSongId) moveSongSelection(0);
		loadSelectedSong();
	} else if (event.key === "Escape") {
		event.target.value = "";
		renderSongList();
		event.target.blur();
	}
};

$("wide").onclick = () => {
	const on = $("v-dj").classList.toggle("wide");
	setPressed($("wide"), on);
	$("wide").title = on ? "ミキサーを表示" : "曲一覧を広げる";
	needsRedraw = true;
	drawSongRows();
};

$("add").onclick = () => {
	$("addD").close();
	$("file").click();
};

$("file").onchange = (event) => {
	addFiles(event.target.files);
	event.target.value = "";
};

$("dj").onclick = () => setAutoDj(!autoDjOn);

$("qz").onclick = () => {
	quantizeOn = !quantizeOn;
	renderDj();
	showToast(
		quantizeOn
			? "クオンタイズ オン: キューとループが拍に合います。"
			: "クオンタイズ オフ: 押した瞬間のまま動きます。",
	);
};

$("mixN").onchange = (event) => {
	mixBeats = +event.target.value;
	renderDj();
};

// The sound of a deck that keeps its key is laid out a little ahead, and synced decks are held together.
setInterval(() => {
	for (const deck of [deckA, deckB]) if (deck.playing) deck.grains();
}, 25);

setInterval(() => {
	deckA.follow();
	deckB.follow();
}, 100);
