// Fine settings of a DAW track.

const CHANNEL_PRESETS = {
	声: {
		hp: 3,
		lo: -2,
		loF: 200,
		md: 2,
		mdF: 2800,
		mdQ: 0.8,
		hi: 2.5,
		hiF: 9000,
		c: { th: -24, ra: 3.5, at: 8, re: 120, kn: 8, mk: 0 },
		rs: 0.12,
	},
	キック: {
		hp: 0,
		lo: 3,
		loF: 70,
		md: -4,
		mdF: 350,
		mdQ: 1.2,
		hi: 2,
		hiF: 4500,
		c: { th: -16, ra: 4, at: 22, re: 90, kn: 4, mk: 0 },
	},
	スネア: {
		hp: 3,
		lo: 0,
		loF: 180,
		md: -2,
		mdF: 600,
		mdQ: 1.4,
		hi: 3,
		hiF: 6000,
		c: { th: -18, ra: 4, at: 12, re: 110, kn: 6, mk: 0 },
	},
	ベース: {
		hp: 1,
		lo: 2,
		loF: 90,
		md: -3,
		mdF: 300,
		mdQ: 1,
		hi: 0,
		hiF: 3000,
		c: { th: -22, ra: 4, at: 25, re: 180, kn: 6, mk: 0 },
	},
	"ギター・スカンク": {
		hp: 5,
		lo: -4,
		loF: 250,
		md: 1.5,
		mdF: 1800,
		mdQ: 0.9,
		hi: 1,
		hiF: 7000,
		c: { th: -20, ra: 3, at: 10, re: 120, kn: 8, mk: 0 },
		rs: 0.15,
	},
	"鍵盤・上もの": { hp: 4, lo: -2, loF: 220, md: -1.5, mdF: 500, mdQ: 0.8, hi: 1.5, hiF: 8000 },
};

let copiedTone = null;
const TONE_KEYS = ["tr", "hp", "lo", "loF", "md", "mdF", "mdQ", "hi", "hiF", "lp", "cp", "c", "es", "rs", "pan"];
const channelSettings = (overrides = {}) => Object.fromEntries(TONE_KEYS.map((key) => [key, overrides[key]]));

function openTrackSettings(id) {
	const currentTrack = () => project["trk:" + id];
	const live = (changes) => channelStrips.get(id)?.set({ ...currentTrack(), id, ...changes }, tracks());
	const set = (changes) => updateTrack({ id }, changes);
	if (!currentTrack()) return;
	daw.trk = id;
	let analyser = null;
	const get = (key) => ({ ...TRACK_DEFAULTS, ...currentTrack() })[key];
	const knob = (key, label, min, max, stepSize, format, extra = {}) =>
		fineKnob({
			l: label,
			min,
			max,
			st: stepSize,
			f: format,
			def: TRACK_DEFAULTS[key],
			get: () => get(key),
			live: (value) => live({ [key]: value }),
			set: (value) => set({ [key]: value }),
			...extra,
		});
	openFinePanel(
		"trk:" + id,
		currentTrack().name,
		() => {
			const graph = createEqGraph({
				bands: (changes) => {
					const settings = { ...TRACK_DEFAULTS, ...currentTrack(), ...changes };
					return [
						{
							id: "LC",
							type: "highpass",
							f: settings.hp ? lowCutHz(settings.hp) : 22,
							off: !settings.hp,
							q: 1,
							lo: 20,
							hi: 7500,
							col: "#b8c0ca",
							move: (frequency) => ({ hp: frequency < 23 ? 0 : frequency }),
							zero: { hp: 0 },
						},
						{
							id: "L",
							type: "lowshelf",
							f: settings.loF,
							g: settings.lo,
							lo: 30,
							hi: 600,
							col: "#ff8b6b",
							move: (frequency, gain) => ({ loF: frequency, lo: gain }),
							zero: { lo: 0, loF: TRACK_DEFAULTS.loF },
						},
						{
							id: "M",
							type: "peaking",
							f: settings.mdF,
							g: settings.md,
							q: settings.mdQ,
							lo: 80,
							hi: 12000,
							col: "#ffd05c",
							move: (frequency, gain) => ({ mdF: frequency, md: gain }),
							wide: (width) => ({ mdQ: width }),
							zero: { md: 0, mdF: TRACK_DEFAULTS.mdF, mdQ: TRACK_DEFAULTS.mdQ },
						},
						{
							id: "H",
							type: "highshelf",
							f: settings.hiF,
							g: settings.hi,
							lo: 1000,
							hi: 16000,
							col: "#6fd0ff",
							move: (frequency, gain) => ({ hiF: frequency, hi: gain }),
							zero: { hi: 0, hiF: TRACK_DEFAULTS.hiF },
						},
						{
							id: "HC",
							type: "lowpass",
							f: settings.lp,
							off: settings.lp >= 20000,
							q: -3.01,
							lo: 300,
							hi: 20000,
							col: "#b8c0ca",
							move: (frequency) => ({ lp: frequency > 19000 ? 20000 : frequency }),
							zero: { lp: 20000 },
						},
					];
				},
				live,
				set,
				an: () => {
					const channel = channelStrips.get(id);
					if (!analyser && audioCtx && channel) {
						analyser = audioCtx.createAnalyser();
						analyser.fftSize = 4096;
						analyser.smoothingTimeConstant = 0.8;
						channel.mk.connect(analyser);
					}
					return analyser;
				},
			});
			const bar = gainReductionBar(() => channelStrips.get(id)?.cp.reduction);
			finePanel.eq = () => {
				graph.draw();
				bar.draw();
			};
			const pre = el(
				"select",
				{
					ariaLabel: "音づくりの出発点",
					onchange: () => {
						const preset = CHANNEL_PRESETS[pre.value];
						pre.value = "";
						if (preset) set({ ...channelSettings(), ...preset, pan: get("pan"), es: get("es") });
					},
				},
				el("option", { value: "", textContent: "出発点を選ぶ" }),
				...Object.keys(CHANNEL_PRESETS).map((key) => el("option", { value: key, textContent: key })),
			);
			return [
				el(
					"div",
					{ className: "bar" },
					pre,
					el("button", {
						textContent: "コピー",
						title: "このトラックの設定を覚える",
						onclick: () => {
							copiedTone = deepCopy(channelSettings(currentTrack()));
							showToast(`「${currentTrack().name}」の設定をコピーしました。`);
						},
					}),
					el("button", {
						textContent: "貼り付け",
						onclick: () => {
							if (!copiedTone) showToast("先に、ほかのトラックで「コピー」を押してください。", true);
							else set(copiedTone);
						},
					}),
				),
				graph.c,
				fineGroup(
					"イコライザー",
					knob("lo", "低音", -15, 12, 0.1, formatDb, { mid: 0 }),
					knob("loF", "低音の位置", 30, 600, 1, formatHz, { log: true }),
					knob("md", "中音", -15, 12, 0.1, formatDb, { mid: 0 }),
					knob("mdF", "中音の位置", 80, 12000, 1, formatHz, { log: true }),
					knob("mdQ", "中音の幅 Q", 0.2, 10, 0.01, (value) => value.toFixed(2), { log: true }),
					knob("hi", "高音", -15, 12, 0.1, formatDb, { mid: 0 }),
					knob("hiF", "高音の位置", 1000, 16000, 1, formatHz, { log: true }),
					fineKnob({
						l: "低音カット",
						min: 19,
						max: 7500,
						st: 1,
						def: 19,
						log: true,
						f: (value) => (value < 20 ? "OFF" : formatHz(value)),
						get: () => (get("hp") ? lowCutHz(get("hp")) : 19),
						live: (value) => live({ hp: value < 20 ? 0 : value }),
						set: (value) => set({ hp: value < 20 ? 0 : value }),
					}),
					knob("lp", "高音カット", 300, 20000, 1, (value) => (value >= 20000 ? "OFF" : formatHz(value)), {
						log: true,
					}),
				),
				fineGroup(
					"コンプレッサー",
					bar.w,
					...compressorKnobs(
						() => compressorOf(currentTrack()),
						(compressor) => live({ c: compressor }),
						(compressor) => set({ c: compressor }),
						COMPRESSOR_DEFAULTS,
					),
				),
				fineGroup(
					"レベルと送り",
					knob("tr", "入力", -24, 24, 0.1, formatDb, { mid: 0 }),
					fineKnob({
						l: "音量",
						min: 0,
						max: 1,
						st: 0.001,
						def: 0.8,
						f: volumeLabel,
						raw: false,
						get: () => get("vol"),
						live: (value) => live({ vol: value }),
						set: (value) => set({ vol: value }),
					}),
					knob(
						"pan",
						"パン",
						-1,
						1,
						0.01,
						(value) => (value ? (value < 0 ? "L " : "R ") + Math.round(Math.abs(value) * 100) : "C"),
						{ mid: 0, raw: false },
					),
					knob("es", "エコー", 0, 1, 0.005, (value) => (value * 100).toFixed(1) + "%", { raw: false }),
					knob("rs", "リバーブ", 0, 1, 0.005, (value) => (value * 100).toFixed(1) + "%", { raw: false }),
				),
			];
		},
		{
			ok: () => currentPage === "daw" && !!currentTrack(),
			tick: () => finePanel.eq(),
			end: () => {
				if (analyser)
					try {
						channelStrips.get(id)?.mk.disconnect(analyser);
					} catch {}
			},
			reset: () => set({ ...channelSettings(), pan: 0 }),
		},
	);
}
