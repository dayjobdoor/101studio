// Fine settings of the dub desk.

function openDubSettings() {
	const set = (changes) => commit({ dub: { ...dubSettings(), ...changes } });
	const knob = (key, label, min, max, stepSize, format, extra = {}) =>
		fineKnob({
			l: label,
			min,
			max,
			st: stepSize,
			f: format,
			def: DUB_DEFAULTS[key],
			get: () => dubSettings()[key],
			live:
				key === "slen"
					? null
					: (value) => {
							liveDesk?.set(now(), 0.02, { ...dubSettings(), [key]: value });
							if (key === "fb" && dubState.rec && daw.playing) playDubMove("fb", value);
						},
			set: (value) => set({ [key]: value }),
			...extra,
		});
	const formatBeats = (value) => `${Math.round(value * secondsPerBeat() * 1000)} ms`;
	openFinePanel(
		"dub",
		"テープエコーとスプリング",
		() => [
			fineGroup(
				"テープエコー",
				knob("time", "間隔", 0.05, 4, 0.001, formatBeats, { log: true, raw: false }),
				knob("fb", "くり返し", 0, 0.75, 0.005, (value) => Math.round(value * 100) + "%", { raw: false }),
				knob("ret", "返りの量", 0, 1, 0.005, (value) => Math.round(value * 100) + "%", { raw: false }),
				knob("lc", "低音カット", 20, 1000, 1, formatHz, { log: true }),
				knob("tone", "高音カット", 0, 1, 0.002, (value) => formatHz(700 * 12 ** value), { raw: false }),
				knob("drv", "テープの歪み", 0.1, 3, 0.01, (value) => value.toFixed(2) + "×", { log: true }),
				knob("wow", "ゆれの深さ", 0, 1, 0.005, (value) => (value * 3.2).toFixed(2) + " ms", { raw: false }),
				knob("rate", "ゆれの速さ", 0.05, 8, 0.01, (value) => value + " Hz", { log: true }),
			),
			fineGroup(
				"スプリング",
				knob("tank", "量", 0, 1, 0.005, (value) => Math.round(value * 100) + "%", { raw: false }),
				knob("slc", "低音カット", 20, 1500, 1, formatHz, { log: true }),
				knob("slen", "長さ", 0.3, 1.8, 0.05, (value) => value.toFixed(2) + "×"),
			),
			fineGroup(
				"サイレン",
				knob("sirF", "高さ", 80, 3000, 1, formatHz, { log: true }),
				knob("sirR", "速さ", 0.1, 20, 0.1, (value) => value + " Hz", { log: true }),
				knob("sirD", "うねりの幅", 0, 1200, 1, (value) => "±" + Math.round(value) + " Hz"),
				knob("sirV", "音量", 0, 0.4, 0.005, (value) => Math.round((value / 0.4) * 100) + "%", { raw: false }),
				fineSelect({
					l: "波形",
					opts: [
						["square", "四角"],
						["sawtooth", "のこぎり"],
						["triangle", "三角"],
						["sine", "サイン"],
					],
					get: () => dubSettings().sirW,
					set: (value) => set({ sirW: value }),
				}),
				(() => {
					const button = el("button", { className: "thr wild", textContent: "鳴らす" });
					bindHold(
						button,
						() => playDubMove("siren", 1),
						() => playDubMove("siren", 0),
					);
					return button;
				})(),
			),
		],
		{
			ok: () => currentPage === "daw" && daw.view === "dub",
			reset: () => commit({ dub: { ...DUB_DEFAULTS, big: dubSettings().big } }),
		},
	);
}
