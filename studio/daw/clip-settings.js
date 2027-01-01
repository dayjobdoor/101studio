// Fine settings of a clip and of the instrument that plays its notes.

function openClipSettings() {
	const id = daw.sel;
	const currentClip = () => project["clip:" + id];
	if (!currentClip()) return;
	const set = (changes) => commit({ ["clip:" + id]: { ...deepCopy(currentClip()), ...changes } });
	const src = (changes) => set({ src: { ...deepCopy(currentClip().src), ...changes } });
	const srcType = currentClip().src.t;
	const sound = isRecordedSource(currentClip().src);
	const synthShape = () => ({ ...SYNTH_DEFAULTS, ...(currentClip().src.p || {}) });
	const synthKnob = (key, label, min, max, stepSize, format, extra = {}) =>
		fineKnob({
			l: label,
			min,
			max,
			st: stepSize,
			f: format,
			def: SYNTH_DEFAULTS[key],
			get: () => synthShape()[key],
			set: (value) => {
				src({ p: { ...synthShape(), [key]: value } });
				previewNote(currentClip().src.sound, 60, { ...synthShape(), [key]: value });
			},
			...extra,
		});
	openFinePanel(
		"clip:" + id,
		currentClip().name,
		() => [
			fineGroup(
				"位置と長さ",
				fineNumber({
					l: "位置",
					f: (value) => `${Math.floor(value / 4) + 1}小節 ${roundFine((value % 4) + 1)}拍`,
					get: () => currentClip().at,
					set: (value) => set({ at: Math.max(0, value) }),
				}),
				fineNumber({
					l: "長さ（拍）",
					f: (value) => roundFine(value) + " 拍",
					get: () => currentClip().len,
					set: (value) => set({ len: Math.max(0.01, value) }),
				}),
				fineNumber({
					l: "音の頭出し（拍）",
					f: (value) => roundFine(value) + " 拍",
					get: () => currentClip().off || 0,
					set: (value) => set({ off: Math.max(0, value) }),
				}),
			),
			fineGroup(
				"音量",
				fineKnob({
					l: "音量",
					min: -36,
					max: 12,
					st: 0.1,
					def: 0,
					f: formatDb,
					mid: 0,
					get: () => currentClip().g || 0,
					set: (value) => set({ g: value }),
				}),
				fineKnob({
					l: "フェードイン",
					min: 0,
					max: 32,
					st: 0.01,
					def: 0,
					f: (value) => value + " 拍",
					get: () => currentClip().fi || 0,
					set: (value) => set({ fi: value }),
				}),
				fineKnob({
					l: "フェードアウト",
					min: 0,
					max: 32,
					st: 0.01,
					def: 0,
					f: (value) => value + " 拍",
					get: () => currentClip().fo || 0,
					set: (value) => set({ fo: value }),
				}),
				...(sound
					? [
							fineKnob({
								l: "音の高さ",
								min: -12,
								max: 12,
								st: 0.01,
								def: 0,
								f: (value) => signed(value) + " 半音",
								mid: 0,
								get: () => currentClip().src.pit || 0,
								set: async (value) => {
									const pitched = ({ pit: _, ...src }) => deepCopy(value ? { ...src, pit: value } : src);
									showToast("高さを変えています…");
									try {
										await ensureSource(pitched(currentClip().src));
										// What was changed while this sound was made stays.
										if (!currentClip()) return;
										await set({ src: pitched(currentClip().src) });
										showToast(
											value
												? `${signed(value)} 半音にしました。長さは変わりません。`
												: "もとの高さに戻しました。",
										);
									} catch (error) {
										showToast("高さを変えられませんでした。" + error.message, true);
									}
								},
							}),
						]
					: []),
			),
			...(sound ? vocalControls(id) : []),
			...(srcType === "notes" && !isMt40Sound(currentClip().src.sound) && !isMkSound(currentClip().src.sound)
				? [
						fineGroup(
							"音の立ち上がりと消え方",
							synthKnob("at", "アタック", 0.5, 2000, 0.5, formatMs, { log: true }),
							synthKnob("de", "減衰", 5, 4000, 1, formatMs, { log: true }),
							synthKnob("su", "持続", 0, 1, 0.01, (value) => Math.round(value * 100) + "%", { raw: false }),
							synthKnob("re", "余韻", 3, 4000, 1, formatMs, { log: true }),
						),
						fineGroup(
							"音色",
							synthKnob("cut", "明るさ", -4, 4, 0.05, (value) => signed(value) + " oct", { mid: 0 }),
							synthKnob("res", "くせ", 0, 1, 0.01, (value) => Math.round(value * 100) + "%", { raw: false }),
							synthKnob("env", "閉じていく量", 0, 3, 0.01, (value) => value.toFixed(2) + "×"),
							synthKnob("det", "厚み", 0, 4, 0.01, (value) => value.toFixed(2) + "×"),
							synthKnob("vib", "ビブラート", 0, 100, 1, (value) => value + " セント"),
							synthKnob("vr", "ゆれの速さ", 0.5, 12, 0.1, (value) => value + " Hz"),
							synthKnob("lv", "音量", -24, 12, 0.1, formatDb, { mid: 0 }),
						),
						el(
							"div",
							{ className: "bar" },
							el("button", {
								textContent: "音色を元に戻す",
								onclick: () => {
									const { p: _, ...src } = deepCopy(currentClip().src);
									set({ src: src });
								},
							}),
						),
					]
				: []),
		],
		{ ok: () => currentPage === "daw" && !!currentClip() && daw.sel === id },
	);
}
