// Fine settings of the visuals.

function openVisualSettings() {
	toggleLookPanel(false);
	const knob = (key, label, min, max, stepSize, format = (value) => value.toFixed(2) + "×") =>
		fineKnob({
			l: label,
			min,
			max,
			st: stepSize,
			f: format,
			log: true,
			def: VISUAL_DEFAULTS[key],
			get: () => visualSettings()[key],
			live: (value) => {
				visualState.try = { ...visualSettings(), [key]: value };
			},
			set: (value) => {
				visualState.try = null;
				saveVisualSettings({ [key]: value });
			},
		});
	openFinePanel(
		"viz",
		"映像の細かい調整",
		() => [
			fineGroup(
				"動きと光",
				knob("sens", "音への反応", 0.2, 3, 0.01),
				knob("bright", "明るさ", 0.3, 2.5, 0.01),
				knob("speed", "速さ", 0.1, 4, 0.01),
				knob("res", "画質の上限", 0.3, 1, 0.01, (value) => Math.round(value * 100) + "%"),
				knob("bloom", "光のにじみ", 0.05, 4, 0.01),
				knob("trail", "残像", 0.05, 2, 0.01),
				knob("sat", "色の濃さ", 0.05, 2, 0.01),
				knob("font", "文字の大きさ", 0.4, 2.5, 0.01),
				fineSelect({
					l: "場面を変える間隔",
					opts: [
						[16, "16拍"],
						[32, "32拍"],
						[64, "64拍"],
						[128, "128拍"],
					],
					get: () => String(visualSettings().every),
					set: (value) => saveVisualSettings({ every: +value }),
				}),
			),
		],
		{
			ok: () => visualState.on,
			end: () => {
				visualState.try = null;
			},
			reset: () => commit({ vz: null }, false),
		},
	);
}
