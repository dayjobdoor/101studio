// Fine settings of voice training.

function openTrainingSettings() {
	const knob = (key, label, min, max, stepSize, format, extra = {}) =>
		fineKnob({
			l: label,
			min,
			max,
			st: stepSize,
			f: format,
			def: TRAINING_DEFAULTS[key],
			get: () => trainingSettings()[key],
			set: (value) => commit({ trp: { ...trainingSettings(), [key]: value } }, false),
			...extra,
		});
	const savedRange = voiceRange;
	openFinePanel(
		"voice",
		"ボイトレの細かい調整",
		() => [
			fineGroup(
				"採点とテンポ",
				knob("tol", "正解とみなす幅", 5, 60, 1, (value) => "±" + value + " セント"),
				knob("bpm", "テンポ", 40, 180, 0.5, (value) => value + " BPM"),
			),
			fineGroup(
				"お手本",
				knob("gv", "お手本の音量", 0, 2, 0.01, (value) => Math.round(value * 100) + "%", { raw: false }),
				knob("cv", "カウントの音量", 0, 2, 0.01, (value) => Math.round(value * 100) + "%", { raw: false }),
			),
			fineGroup(
				"練習する音域",
				...[
					["lo", "いちばん低い音", 33, 72, 48],
					["hi", "いちばん高い音", 40, 88, 67],
				].map(([key, label, min, max, def]) =>
					fineKnob({
						l: label,
						min,
						max,
						st: 1,
						def,
						f: noteName,
						raw: false,
						get: () => savedRange()[key],
						set: (value) => {
							const nextRange = { ...savedRange(), [key]: value };
							if (nextRange.hi - nextRange.lo < 5)
								nextRange[key === "lo" ? "hi" : "lo"] = key === "lo" ? value + 5 : value - 5;
							commit({ voice: nextRange }, false).then(renderTraining);
						},
					}),
				),
			),
		],
		{ ok: () => currentPage === "voice", reset: () => commit({ trp: null }, false) },
	);
}
