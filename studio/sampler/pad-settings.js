// Fine settings of a pad and of the effects shared by all pads.

function openPadSettings() {
	const currentPad = () => padAt(samplerState.sel) || {};
	const knob = (key, label, min, max, stepSize, def, format, extra = {}) =>
		fineKnob({
			l: label,
			min,
			max,
			st: stepSize,
			def,
			f: format,
			get: () => currentPad()[key] ?? def,
			set: (value) => {
				const pad = padAt(samplerState.sel);
				if (!pad) return;
				const isEdge = key === "start" || key === "end";
				updatePad(samplerState.sel, { [key]: isEdge ? padEdgeWithin(pad, key, value) : value });
				ensureAudio();
				triggerPad(samplerState.sel, now());
			},
			...extra,
		});
	const fxs = (key, label, min, max, stepSize, format, extra = {}) =>
		fineKnob({
			l: label,
			min,
			max,
			st: stepSize,
			f: format,
			def: SAMPLER_FX_DEFAULTS[key],
			get: () => samplerFxSettings()[key],
			live: key === "rl" ? null : (value) => applySamplerFx({ ...samplerFxSettings(), [key]: value }),
			set: (value) => commit({ sfx: { ...samplerFxSettings(), [key]: value } }).then(() => applySamplerFx()),
			...extra,
		});
	const pcf = (value) => Math.round(value * 100) + "%";
	const name = el("p", { className: "lb", style: "margin:0" });
	openFinePanel(
		"pad",
		"パッドの細かい調整",
		() => [
			name,
			fineGroup(
				"音の高さと形",
				knob("pitch", "高さ", -24, 24, 0.01, 0, (value) => signed(value) + " 半音", { mid: 0 }),
				knob("start", "開始", 0, 0.999, 0.0005, 0, (value) => (value * 100).toFixed(2) + "%", { raw: false }),
				knob("end", "終了", 0.001, 1, 0.0005, 1, (value) => (value * 100).toFixed(2) + "%", { raw: false }),
				knob("atk", "アタック", 0, 500, 0.5, 0, formatMs),
				knob("dec", "減衰", 0.05, 1, 0.005, 1, (value) => (value >= 1 ? "OFF" : pcf(value)), { raw: false }),
			),
			fineGroup(
				"音色と置き場所",
				knob(
					"cut",
					"高音カット",
					0,
					1,
					0.002,
					1,
					(value) => (value >= 0.995 ? "OFF" : formatHz(120 * 150 ** value)),
					{
						raw: false,
					},
				),
				knob("res", "くせ", 0, 24, 0.1, 0, (value) => value + " dB"),
				knob("lowc", "低音カット", 10, 4000, 1, 10, (value) => (value <= 10 ? "OFF" : formatHz(value)), {
					log: true,
				}),
				knob(
					"pan",
					"左右",
					-1,
					1,
					0.01,
					0,
					(value) => (value ? (value < 0 ? "L " : "R ") + Math.round(Math.abs(value) * 100) : "C"),
					{ mid: 0, raw: false },
				),
				knob(
					"vol",
					"音量",
					0,
					1,
					0.005,
					0.8,
					(value) => (value ? signed((20 * Math.log10(value * value * 1.3)).toFixed(1)) + " dB" : "−∞ dB"),
					{ raw: false },
				),
				fineSelect({
					l: "止め合うグループ",
					opts: [[0, "なし"], ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => [i, i])],
					get: () => String(currentPad().choke || 0),
					set: (value) => padAt(samplerState.sel) && updatePad(samplerState.sel, { choke: +value || undefined }),
				}),
			),
			fineGroup(
				"全パッドのエフェクト",
				fxs(
					"et",
					"ディレイの間隔",
					0.05,
					4,
					0.001,
					(value) => Math.round(((value * 60) / samplerTempo()) * 1000) + " ms",
					{
						log: true,
						raw: false,
					},
				),
				fxs("ef", "くり返し", 0, 0.95, 0.01, pcf, { raw: false }),
				fxs("bits", "粗さ", 2, 16, 0.5, (value) => value + " bit"),
				fxs("lr", "ローファイの上限", 500, 16000, 1, formatHz, { log: true }),
				fxs("rl", "リバーブの長さ", 0.2, 6, 0.1, (value) => value.toFixed(1) + " 秒", { log: true }),
			),
		],
		{
			ok: () => currentPage === "pads",
			tick: () => {
				const title = `${"AB"[samplerState.sel >> 4]}${(samplerState.sel % 16) + 1} ${currentPad().name || "空のパッド"}`;
				if (name.textContent !== title) name.textContent = title;
			},
			reset: () => {
				const pad = padAt(samplerState.sel);
				if (pad)
					commit({
						["pad:" + samplerState.sel]: {
							name: pad.name,
							src: deepCopy(pad.src),
							vol: 0.8,
							...(pad.choke ? { choke: pad.choke } : {}),
						},
						sfx: null,
					}).then(() => applySamplerFx());
			},
		},
	);
}
