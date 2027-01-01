// Fine settings of the MC.

function openMcSettings() {
	const knob = (key, label, min, max, stepSize, format, extra = {}) =>
		fineKnob({
			l: label,
			min,
			max,
			st: stepSize,
			f: format,
			def: MC_DEFAULTS[key],
			get: () => mcSettings()[key],
			live:
				key === "vol"
					? (value) => {
							if (mcBus) glideTo(mcBus.out.gain, masterVolume * value * 1.25);
						}
					: null,
			set: (value) => updateMcSettings({ [key]: value }).then(applyMcLevel),
			...extra,
		});
	const mem = memos();
	openFinePanel(
		"mc",
		"MC の細かい調整",
		() => [
			fineGroup(
				"声",
				knob("mood", "抑揚", 0, 1.5, 0.05, percent),
				knob("rate", "話す速さ", 120, 320, 5, (value) => value + " 語/分"),
				knob("vol", "声の大きさ", 0, 2, 0.01, percent, { raw: false }),
				knob("duck", "音楽を下げる量", -30, 0, 0.5, formatDb),
				knob("echo", "最後のエコー", 0, 1, 0.01, percent, { raw: false }),
			),
			fineGroup(
				"番組",
				fineSelect({
					l: "始まりのホーン",
					opts: [
						[1, "鳴らす"],
						[0, "鳴らさない"],
					],
					get: () => String(mcSettings().horn),
					set: (value) => updateMcSettings({ horn: +value }),
				}),
				fineSelect({
					l: "時報",
					opts: [
						[1, "入れる"],
						[0, "入れない"],
					],
					get: () => String(mcSettings().time),
					set: (value) => updateMcSettings({ time: +value }),
				}),
			),
			el(
				"section",
				{},
				el("h3", { textContent: "自分の声を番組に使う（メモの録音から）" }),
				el(
					"div",
					{ className: "bar" },
					...(mem.length
						? // Chosen ones first: they must be there to be taken out again.
							mem
								.toSorted((x, y) => mcSettings().own.includes(y.id) - mcSettings().own.includes(x.id))
								.slice(0, Math.max(12, mcSettings().own.length))
								.map((memo) => {
									const button = el("button", {
										className: "chip",
										textContent: memo.name,
										onclick: () => {
											const ownVoices = mcSettings().own;
											const on = ownVoices.includes(memo.id);
											updateMcSettings({
												own: on ? ownVoices.filter((x) => x !== memo.id) : [...ownVoices, memo.id],
											});
											setPressed(button, !on);
										},
									});
									setPressed(button, mcSettings().own.includes(memo.id));
									return button;
								})
						: [
								el("p", {
									className: "lb",
									style: "margin:0;white-space:normal",
									textContent: "「声」→「メモ」で番組名などを録ると、ここで選べます。曲の合間に流れます。",
								}),
							]),
				),
			),
			el(
				"div",
				{ className: "bar" },
				el("button", {
					textContent: "試しに話す",
					onclick: () => sayNow(pickPhrase("greet")),
				}),
			),
		],
		{
			reset: () =>
				updateMcSettings(
					Object.fromEntries(
						["mood", "rate", "vol", "duck", "echo", "horn", "time"].map((key) => [key, MC_DEFAULTS[key]]),
					),
				).then(applyMcLevel),
		},
	);
}
