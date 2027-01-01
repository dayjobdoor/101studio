// Fine settings of the master.

function openMasterSettings() {
	const set = (changes) => commit({ mst: masterWith({ ...changes, on: 1 }) });
	const live = (changes) => liveDesk?.master({ ...masterSettings(), on: 1, ...changes }, now());
	const knob = (key, label, min, max, stepSize, format, extra = {}) =>
		fineKnob({
			l: label,
			min,
			max,
			st: stepSize,
			f: format,
			def: MASTER_DEFAULTS[key],
			get: () => masterSettings()[key],
			live: (value) =>
				key === "gain" ? liveDesk && rampTo(liveDesk.out.gain, 10 ** (value / 20), now()) : live({ [key]: value }),
			set: (value) => set({ [key]: value }),
			...extra,
		});
	let analyser = null;
	openFinePanel(
		"mst",
		"マスタリング",
		() => {
			const graph = createEqGraph({
				bands: (changes) => {
					const master = { ...masterSettings(), ...changes };
					return [
						{
							id: "L",
							type: "lowshelf",
							f: master.lowF,
							g: master.low,
							lo: 30,
							hi: 500,
							col: "#ff8b6b",
							move: (frequency, gain) => ({ lowF: frequency, low: gain }),
							zero: { low: 0, lowF: MASTER_DEFAULTS.lowF },
						},
						{
							id: "M",
							type: "peaking",
							f: master.midF,
							g: master.mid,
							q: master.midQ,
							lo: 80,
							hi: 8000,
							col: "#ffd05c",
							move: (frequency, gain) => ({ midF: frequency, mid: gain }),
							wide: (width) => ({ midQ: width }),
							zero: { mid: 0, midF: MASTER_DEFAULTS.midF, midQ: MASTER_DEFAULTS.midQ },
						},
						{
							id: "H",
							type: "highshelf",
							f: master.highF,
							g: master.high,
							lo: 1500,
							hi: 16000,
							col: "#6fd0ff",
							move: (frequency, gain) => ({ highF: frequency, high: gain }),
							zero: { high: 0, highF: MASTER_DEFAULTS.highF },
						},
					];
				},
				live,
				set,
				an: () => {
					if (!analyser && audioCtx && liveDesk) {
						analyser = audioCtx.createAnalyser();
						analyser.fftSize = 4096;
						analyser.smoothingTimeConstant = 0.8;
						liveDesk.out.connect(analyser);
					}
					return analyser;
				},
			});
			const bar = gainReductionBar(() => liveDesk?.glue.reduction);
			const out = el("p", { className: "lb", style: "white-space:normal;margin:0" });
			const go = el("button", {
				textContent: "今の仕上がりを測る",
				onclick: async () => {
					if (!clips().length) {
						showToast("まだクリップがありません。", true);
						return;
					}
					go.disabled = true;
					out.textContent = "書き出して測っています…";
					const isSameSong = watchSongInWork();
					try {
						const buffer = await mixdown();
						const result = await runInWorker({
							kind: "plan",
							chs: [buffer.getChannelData(0).slice(), buffer.getChannelData(1).slice()],
							sr: SAMPLE_RATE,
							target: masterSettings().target,
						});
						if (!isSameSong()) throw new Error(LEFT_MEANWHILE);
						await commit({ mst: { ...masterSettings(), lufs: result.lufs } }, false);
						out.textContent = `平均の大きさ ${result.lufs.toFixed(1)} LUFS、いちばん高い山 ${result.peak.toFixed(2)} dBTP。目標との差は ${signed(+(result.lufs - masterSettings().target).toFixed(1))} dB です。`;
					} catch (error) {
						out.textContent = "測れませんでした。" + error.message;
					}
					go.disabled = false;
				},
			});
			finePanel.eq = () => {
				graph.draw();
				bar.draw();
			};
			return [
				graph.c,
				fineGroup(
					"音色",
					knob("low", "低音", -9, 9, 0.1, formatDb, { mid: 0 }),
					knob("lowF", "低音の位置", 30, 500, 1, formatHz, { log: true }),
					knob("mid", "中音", -9, 9, 0.1, formatDb, { mid: 0 }),
					knob("midF", "中音の位置", 80, 8000, 1, formatHz, { log: true }),
					knob("midQ", "中音の幅 Q", 0.2, 10, 0.01, (value) => value.toFixed(2), { log: true }),
					knob("high", "高音", -9, 9, 0.1, formatDb, { mid: 0 }),
					knob("highF", "高音の位置", 1500, 16000, 1, formatHz, { log: true }),
					knob(
						"width",
						"左右の広がり",
						-1,
						1,
						0.01,
						(value) => (value ? signed(Math.round(value * 100)) + "%" : "元"),
						{
							mid: 0,
							raw: false,
						},
					),
				),
				fineGroup(
					"全体をまとめるコンプ",
					bar.w,
					...compressorKnobs(
						() => glueCompressorOf(masterSettings()),
						(compressor) => live({ gc: compressor }),
						(compressor) => set({ gc: compressor }),
						glueCompressorOf(MASTER_DEFAULTS),
					),
				),
				fineGroup(
					"仕上げの大きさ",
					knob("target", "目標", -20, -6, 0.1, (value) => value + " LUFS"),
					knob("gain", "持ち上げ", -12, 20, 0.1, formatDb, { mid: 0 }),
					knob("ceil", "上限", -6, -0.1, 0.1, (value) => value + " dBTP"),
				),
				el("div", { className: "bar" }, go),
				out,
			];
		},
		{
			ok: () => currentPage === "daw",
			tick: () => finePanel.eq(),
			end: () => {
				if (analyser)
					try {
						liveDesk.out.disconnect(analyser);
					} catch {}
			},
			reset: () => commit({ mst: { ...MASTER_DEFAULTS, on: masterSettings().on } }),
		},
	);
}
