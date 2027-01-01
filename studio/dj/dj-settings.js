// Fine settings of the decks and the DJ mixer.

function openDjSettings() {
	// Only what was chosen is kept: kept with all the rest, a setting that is better from the start one day would reach nobody.
	const keep = (chosen) => commit({ djp: chosen }, false).then(() => applyDjSettings());
	const set = (changes) => keep({ ...(project.djp || {}), ...changes });
	const knob = (key, label, min, max, stepSize, format, extra = {}) =>
		fineKnob({
			l: label,
			min,
			max,
			st: stepSize,
			f: format,
			def: DJ_DEFAULTS[key],
			get: () => djSettings()[key],
			live: (value) => applyDjSettings({ ...djSettings(), [key]: value }),
			set: (value) => set({ [key]: value }),
			...extra,
		});
	const deckControls = (deck) => [
		fineNumber({
			l: `デッキ${deck.id} の BPM`,
			f: (value) => value.toFixed(2),
			get: () => (deck.buffer ? deck.pace : 0),
			set: (value) => {
				if (!deck.buffer) return;
				const percentChange = (value / deck.tempoAt(deck.pos()) - 1) * 100;
				if (Math.abs(percentChange) > 16) {
					showToast(
						`この曲で合わせられるのは ${(deck.tempoAt(deck.pos()) * 0.84).toFixed(1)} から ${(deck.tempoAt(deck.pos()) * 1.16).toFixed(1)} までです。`,
						true,
					);
					return;
				}
				deck.setPct(percentChange);
			},
		}),
		fineKnob({
			l: `デッキ${deck.id} の入力`,
			min: -12,
			max: 12,
			st: 0.1,
			def: 0,
			f: formatDb,
			mid: 0,
			get: () => deck.trim || 0,
			live: (value) => {
				deck.trim = value;
				applyTrim(deck);
			},
			set: (value) => {
				deck.trim = value;
				applyTrim(deck);
			},
		}),
	];
	openFinePanel(
		"dj",
		"DJ ミキサーの細かい調整",
		() => [
			fineGroup(
				"デッキ",
				...deckControls(deckA),
				...deckControls(deckB),
				fineSelect({
					l: "BPM の数え方",
					opts: [
						["auto", "曲に合わせる"],
						["slow", "遅く（60–120）"],
						["fast", "速く（88–176）"],
						["asis", "そのまま"],
					],
					get: () => project.count || "auto",
					set: (value) =>
						commit({ count: value === "auto" ? null : value }, false).then(() => {
							slowShelfCache = null;
							songCache.clear();
							for (const song of [...localSongs, ...folderSongs]) song.bpm = undefined;
							renderSongList();
							renderDj();
						}),
				}),
				fineSelect({
					l: "テンポの幅",
					opts: [
						[4, "±4%"],
						[8, "±8%"],
						[16, "±16%"],
					],
					get: () => String(djSettings().rng),
					set: (value) => set({ rng: +value }),
				}),
			),
			fineGroup(
				"イコライザーの分かれ目",
				knob("lowF", "LOW", 60, 500, 1, formatHz, { log: true }),
				knob("midF", "MID", 300, 4000, 1, formatHz, { log: true }),
				knob("midQ", "MID の幅 Q", 0.2, 5, 0.01, (value) => value.toFixed(2), { log: true }),
				knob("hiF", "HI", 1500, 12000, 1, formatHz, { log: true }),
			),
			fineGroup(
				"フィルターとフェーダー",
				knob("res", "フィルターのくせ", 0, 18, 0.1, (value) => value + " dB"),
				knob(
					"curve",
					"クロスフェーダー",
					0,
					1,
					0.01,
					(value) => (value <= 0 ? "なめらか" : value >= 1 ? "カット" : Math.round(value * 100) + "%"),
					{ raw: false },
				),
			),
			fineGroup(
				"エコー",
				knob("efb", "くり返し", 0, 0.9, 0.01, (value) => Math.round(value * 100) + "%", { raw: false }),
				knob("etone", "高音カット", 500, 16000, 1, formatHz, { log: true }),
			),
			fineGroup(
				"出口",
				knob("lim", "リミッター", -12, -0.5, 0.1, (value) => value + " dB"),
			),
		],
		{ ok: () => currentPage === "dj", reset: () => keep(null) },
	);
}
