// Step two: the cabinet. How it works, how large, how it is tuned; its measures; its boards.

const BOX_PICTURES = {
	sealed: "M4 4h24v32H4zM28 13v14M28 13l-5 3v8l5 3",
	vented: "M4 4h24v32H4zM28 9v12M28 9l-5 3v6l5 3M28 27h-10M28 32h-10",
	passive: "M4 4h24v32H4zM28 8v11M28 8l-5 3v5l5 3M28 24v9M26 24v9",
	bandpass: "M4 4h24v32H4zM4 19h7M21 19h7M11 19h10M11 19l3-5h4l3 5M28 27h-8M28 31h-8",
	tl: "M4 4h24v32H4zM28 7v9M28 7l-5 3v3l5 3M10 20h18M4 28h16",
	scoop: "M4 4h24v32H4M28 7v10M28 7l-5 3v4l5 3M28 20h-8q-9 1-9 9 0 5 5 7",
	horn: "M4 4h24M4 4v32M4 36h24M11 15v10M11 15l5 3v4l-5 3M16 18q8-2 12-14M16 22q8 2 12 14",
	backload: "M28 28H22M28 4H4v32h24M28 4v24M28 8v7M28 8l-4 2v3l4 2M22 4v18M16 28V10M22 28h-6M10 0",
	pipe: "M4 4h24v32H4zM28 8v7M28 8l-4 2v3l4 2M16 4v24M4 4v7",
};
const boxPicture = (type) => {
	const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
	const path = document.createElementNS(svg.namespaceURI, "path");
	svg.setAttribute("viewBox", "0 0 32 40");
	svg.setAttribute("class", "s");
	svg.setAttribute("aria-hidden", "true");
	path.setAttribute("d", BOX_PICTURES[type]);
	svg.append(path);
	return svg;
};

/** Where to cut off the bottom: a little below what the cabinet holds. */
const subsonicFor = ({ box }, motor) =>
	+Math.max(12, (["vented", "passive"].includes(box.type) ? box.fb : motor.fs) * 0.8).toPrecision(2);

/** Sets a volume and a tuning that suit the unit in a cabinet of this kind: what one sees first after choosing it. */
function suitBox(design, type) {
	const { box } = design;
	box.type = type;
	const main = design.ways[0];
	const solved = solveUnit(design.units.find((unit) => unit.id === main?.unit)?.ts);
	if (!solved.complete) return;
	const motor = motorOf(solved.si, main.count, main.wire);
	const area = solved.si.sd * 1e4 * main.count;
	if (type === "sealed") box.vb = sealedVolume(motor, Math.SQRT1_2) ?? motor.vas * 1000 * 3;
	if (type === "vented" || type === "passive") {
		const flat = ventedAlignment(motor, box.ql);
		box.vb = Math.min(flat?.vb ?? motor.vas * 1000, 3000);
		box.fb = flat?.fb ?? motor.fs;
	}
	if (type === "bandpass") {
		const one = bandpassAlignment(motor, 0.7, 0) ?? bandpassAlignment(motor, 0.7, 6);
		if (one) Object.assign(box, one);
	}
	if (type === "passive")
		Object.assign(box.pr, {
			sd: solved.si.sd * 1e4,
			vas: solved.si.vas * 1000 * 1.2,
			fs: solved.si.fs * 0.6,
			n: main.count,
		});
	if (type === "vented" || type === "bandpass") {
		// Openings large enough for the watts chosen: about a fifth of the cone.
		const total = area * 0.22;
		box.port.n = area > 700 ? 2 : 1;
		box.port.d = +(2 * Math.sqrt(total / box.port.n / Math.PI)).toFixed(1);
		box.port.rh = +Math.sqrt(total / box.port.n / 1.6).toFixed(1);
		box.port.rw = +(total / box.port.n / box.port.rh).toFixed(1);
		box.port.h = +Math.max(2, (area * 0.25) / 45).toFixed(1);
	}
	if (type === "tl")
		box.line = { shape: "line", len: +(SOUND_SPEED / 4 / solved.si.fs).toFixed(2), s1: area * 1.2, s2: area, vc: 0 };
	if (type === "tl") box.fill = 0.3;
	if (type === "scoop")
		box.line = { shape: "exp", len: 2.3, s1: area * 0.55, s2: area * 2.8, vc: +(area * 0.012).toFixed(1) };
	if (DUCTED_BOXES.includes(type)) {
		// Its own folds and place again with another unit; what the rules say of the rest.
		Object.assign(box.duct, { w: 0, n: 0 }, rulesOf(design, type).duct);
		design.cab.brace = 0;
	}
	if (type === "horn") {
		box.line = { shape: "exp", len: 2.2, s1: area * 0.5, s2: area * 4, vc: +(area * 0.004).toFixed(1) };
		box.vb = (motor.vas * 1000) / 3;
	}
	if (type !== "tl" && type !== "sealed") box.fill = 0;
	if (design.net.sub) design.net.sub = subsonicFor(design, motor);
}

function soundOfBox() {
	const { design, result } = speaker;
	const { box } = design;
	const kinds = el(
		"div",
		{ className: "spkkinds", role: "group", ariaLabel: "箱の種類" },
		...BOX_TYPES.map((type) => {
			const [name, hint, short] = BOX_WORDS[type];
			const button = el(
				"button",
				{ title: `${name}: ${hint}`, onclick: () => box.type !== type && setDesign((one) => suitBox(one, type)) },
				boxPicture(type),
				el("b", { textContent: short ?? name }),
			);
			button.dataset.spk = `box-${type}`;
			setPressed(button, box.type === type);
			return button;
		}),
	);
	const motor = result?.motor;
	const parts = [
		spkGroup(
			"箱の種類",
			kinds,
			spkNote(
				`${BOX_WORDS[box.type][0]}: ${BOX_WORDS[box.type][1]}。${ROUGH_BOXES.includes(box.type) ? "管を1本にのばした、目安の計算です。" : ""}`,
			),
		),
	];
	if (!motor)
		return [
			...parts,
			el("p", {
				className: "spkwarn",
				textContent: lackingText(solveUnit(design.units.find((unit) => unit.id === design.ways[0]?.unit)?.ts)),
			}),
		];
	const volume = (key, label, more = {}) =>
		spkSlider({
			key,
			label,
			min: Math.max(1, motor.vas * 1000 * 0.06),
			max: Math.min(3000, Math.max(motor.vas * 1000 * 5, 20)),
			log: true,
			format: literText,
			get: (one) => one.box[key],
			put: (one, value) => (one.box[key] = value),
			...more,
		});
	const tuning = (label, hint) =>
		spkSlider({
			key: "fb",
			label,
			hint,
			min: Math.max(8, motor.fs * 0.35),
			max: Math.min(300, motor.fs * 4),
			log: true,
			format: hzText,
			get: (one) => one.box.fb,
			put: (one, value) => (one.box.fb = value),
		});
	const advice = [];
	const suggest = (name, title, values) =>
		values &&
		advice.push(
			el(
				"button",
				{ title, onclick: () => setDesign((one) => Object.assign(one.box, values), false) },
				el("b", { textContent: name }),
				el("small", {
					textContent: [
						values.vr && `${literText(values.vr)}+`,
						values.vb && literText(values.vb),
						values.fb && hzText(values.fb),
					]
						.filter(Boolean)
						.join(" ")
						.replace("+ ", " + "),
				}),
			),
		);
	const sound = [];
	if (box.type === "sealed") {
		for (const [name, qtc, title] of [
			["締まった Qtc 0.58", 0.577, "Bessel。立ち上がりがいちばんきれい。低音は早めに下がる"],
			["平ら Qtc 0.71", Math.SQRT1_2, "Butterworth。山を作らずに、いちばん低くまで平ら"],
			["太め Qtc 0.9", 0.9, "少し盛り上がる。箱は小さい"],
		]) {
			const vb = sealedVolume(motor, qtc, box.fill);
			if (vb && vb < 3000) suggest(name, title, { vb: +vb.toPrecision(3) });
		}
		sound.push(volume("vb", "箱の容積"), ...filling());
		sound.push(
			spkNote(() => {
				const { fc, qtc } = sealedFigures(speaker.result.motor, speaker.design.box.vb, speaker.design.box.fill);
				return `箱に入れると共振は ${hzText(fc)}、Qtc は ${qtc.toFixed(2)}。0.71 で平ら、大きいほど低音が盛り上がって響きが残ります。`;
			}),
		);
	}
	if (box.type === "vented" || box.type === "passive") {
		const flat = ventedAlignment(motor, box.ql);
		if (flat && flat.vb < 3000) {
			const round = (vb, fb) => ({ vb: +vb.toPrecision(3), fb: +fb.toPrecision(3) });
			suggest(`平ら（${flat.name}）`, "山も谷もない低音。まずはこれ", round(flat.vb, flat.fb));
			suggest(
				"低くのばす",
				"大きな箱を低く共振させる。低音はなだらかに下がり、いちばん下まで出る",
				round(flat.vb * 1.6, flat.fb * 0.8),
			);
			suggest("小さい箱", "容積を 6 割に。低音の下がり始めは高くなる", round(flat.vb * 0.6, flat.fb * 1.12));
		}
		sound.push(
			volume("vb", "箱の容積"),
			tuning("共振の高さ (Fb)", "ポートの空気がいちばんよく動く高さ。この下では音が急に小さくなります"),
			el("button", {
				className: "spkwide",
				textContent: "この容積で、いちばん低くまで出す",
				onclick: () => {
					const best = deepestTuning(speaker.result.motor, speaker.design.box);
					if (best) setDesign((one) => (one.box.fb = +best.toPrecision(3)), false);
				},
			}),
		);
	}
	if (box.type === "bandpass") {
		for (const [name, title, s, gain] of [
			["広い帯域", "能率はユニットのまま", 0.7, 0],
			["3 dB 大きく", "帯域は少しせまい", 0.7, 3],
			["6 dB 大きく", "せまい帯域を大きく。少し波打つ", 0.6, 6],
		]) {
			const one = bandpassAlignment(motor, s, gain);
			if (one && one.vr < 3000 && one.vb < 3000)
				suggest(
					name,
					title,
					Object.fromEntries(Object.entries(one).map(([key, value]) => [key, +value.toPrecision(3)])),
				);
		}
		sound.push(
			volume("vr", "閉じた部屋の容積"),
			volume("vb", "ポートのある部屋の容積"),
			tuning("共振の高さ (Fb)", "ポートのある部屋の共振。出る帯域の真ん中になります"),
		);
	}
	if (ROUGH_BOXES.includes(box.type)) sound.push(...lineControls(motor));
	if (DUCTED_BOXES.includes(box.type)) sound.push(...ductControls(motor));
	parts.push(
		spkGroup("大きさと共振", advice.length ? el("div", { className: "spkadvice" }, ...advice) : null, ...sound),
	);
	if (box.type === "vented" || box.type === "bandpass") parts.push(portControls());
	if (["vented", "passive", "bandpass"].includes(box.type)) parts.push(spkGroup("吸音材", ...filling()));
	if (box.type === "passive") parts.push(passiveControls());
	parts.push(
		spkGroup(
			"",
			spkSwitch({
				key: "sub",
				label: "いちばん下を切る（サブソニックフィルター）",
				hint: "箱が支えられない低い音を、アンプの前で止めます。コーンの動きすぎを防ぎます。1オクターブ 24 dB",
				get: (one) => one.net.sub > 0,
				put: (one, value) => (one.net.sub = value ? subsonicFor(one, motor) : 0),
			}),
			design.net.sub
				? spkSlider({
						key: "sub-f",
						label: "切る高さ",
						min: 10,
						max: 80,
						log: true,
						format: hzText,
						get: (one) => one.net.sub,
						put: (one, value) => (one.net.sub = value),
					})
				: null,
		),
	);
	if (["vented", "passive", "bandpass"].includes(box.type))
		parts.push(
			spkFold(
				"loss",
				"細かい条件",
				spkSlider({
					key: "ql",
					label: "箱のもれ (QL)",
					hint: "小さいほど、すき間や板の動きで失う",
					min: 3,
					max: 30,
					log: true,
					format: (v) => String(+v.toFixed(1)),
					get: (one) => one.box.ql,
					put: (one, value) => (one.box.ql = value),
				}),
				spkNote("よく作った箱で 7 くらい、大きな箱では 5 くらいまで下がります。"),
			),
		);
	return parts;
}
/** How much of the box the wadding fills, in words with its weight. */
const fillText = (v) => (v < 0.02 ? "なし" : `箱の ${Math.round(v * 100)} %`);
/** The wadding of a design: {grams of loose fibers, liters filled, layer: how thick in mm it lies on all sides but the front}. */
function waddingOf({ design, cabinet }) {
	const { fill, vb } = design.box;
	const { w, h, d } = cabinet.size.inner;
	const liters = fill * vb;
	let [low, high] = [0, Math.min(w / 2, h / 2, d)];
	for (let i = 0; i < 40; i++) {
		const layer = (low + high) / 2;
		if ((w * h * d - (w - 2 * layer) * (h - 2 * layer) * (d - layer)) / 1e6 < fill * ((w * h * d) / 1e6)) low = layer;
		else high = layer;
	}
	return { grams: liters * WADDING_DENSITY, liters, layer: high };
}
const waddingText = (result) => {
	const { grams, layer } = waddingOf(result);
	return `およそ ${grams < 100 ? Math.round(grams / 5) * 5 : Math.round(grams / 10) * 10} g（ほぐした綿状のもの、1 L あたり ${WADDING_DENSITY} g）。前板以外の5面に貼るなら、厚さ ${Math.round(layer / 5) * 5} mm くらい`;
};
const filling = () => [
	spkSlider({
		key: "fill",
		label: "吸音材の量",
		min: 0,
		max: 1,
		format: fillText,
		get: (one) => one.box.fill,
		put: (one, value) => (one.box.fill = value < 0.02 ? 0 : value),
		marks: [
			["なし", 0],
			["¼", 0.25],
			["半分", 0.5],
			["いっぱい", 1],
		],
	}),
	spkNote(() => {
		const { result, design } = speaker;
		if (!result || !design.box.fill)
			return "グラスウール、ポリエステル綿、羊毛など。箱が少し大きく見え、響きが減ります。";
		if (design.box.type === "tl")
			return "管の中に、ゆるく均等に入れます。多いほど高い音の響きが減り、低音も少し減ります。";
		const gain = (seemingVolume(1, design.box.fill) - 1) * 100;
		return `${waddingText(result)}。箱は ${gain.toFixed(0)} % 大きく見え、共振の山は低くなります。${design.box.type === "vented" || design.box.type === "bandpass" ? "ポートの口はふさがないでください。" : ""}`;
	}),
];

function lineControls(motor) {
	const type = speaker.design.box.type;
	const line = (key, label, min, max, format, hint) =>
		spkSlider({
			key,
			label,
			hint,
			min,
			max,
			log: min > 0,
			format,
			get: (one) => one.box.line[key],
			put: (one, value) => (one.box.line[key] = value),
		});
	const area = motor.sd * 1e4;
	return [
		line(
			"len",
			type === "tl" ? "管の長さ" : "ホーンの長さ",
			0.4,
			6,
			(v) => `${v.toFixed(2)} m`,
			"折りたたんだ通り道を、まっすぐにのばした長さ",
		),
		line(
			"s1",
			type === "tl" ? "ユニット側の断面積" : "のど（入口）の断面積",
			Math.max(10, area * 0.15),
			area * 4,
			(v) => `${Math.round(v)} cm²`,
		),
		line(
			"s2",
			"口（出口）の断面積",
			Math.max(10, area * 0.3),
			Math.min(60_000, area * 12),
			(v) => `${Math.round(v)} cm²`,
		),
		type === "tl"
			? null
			: line(
					"vc",
					type === "horn" ? "コーンの前の部屋" : "コーンの後ろの部屋",
					0,
					80,
					literText,
					"コーンとホーンの入口のあいだの空間",
				),
		type === "horn"
			? spkSlider({
					key: "vb",
					label: "コーンの後ろの箱",
					min: 5,
					max: 600,
					log: true,
					format: literText,
					get: (one) => one.box.vb,
					put: (one, value) => (one.box.vb = value),
				})
			: null,
		type === "tl"
			? null
			: spkChoice({
					key: "flare",
					label: "広がり方",
					options: [
						["exp", "指数（ホーン）"],
						["line", "まっすぐ"],
					],
					get: (one) => one.box.line.shape,
					put: (one, value) => (one.box.line.shape = value),
					again: false,
				}),
		...(type === "tl" ? filling() : []),
		spkNote(() => {
			const { line: now } = speaker.design.box;
			const quarter = SOUND_SPEED / 4 / now.len;
			return `この長さが ¼ 波長になるのは ${hzText(quarter)}。通り道の空気は ${literText(lineVolume(now))} です。`;
		}),
	].filter(Boolean);
}

/** The measures of a pipe or horn, [name, value]: what its sound was worked out from. */
function lineTexts({ type, line, vb }) {
	if (!ROUGH_BOXES.includes(type)) return [];
	const area = (value) => `${Math.round(value)} cm²`;
	const tube = type === "tl";
	return [
		[tube ? "管の長さ" : "ホーンの長さ", `${line.len.toFixed(2)} m`],
		[tube ? "ユニット側の断面積" : "のど（入口）の断面積", area(line.s1)],
		["口（出口）の断面積", area(line.s2)],
		...(tube
			? []
			: [
					[type === "horn" ? "コーンの前の部屋" : "コーンの後ろの部屋", literText(line.vc)],
					["広がり方", line.shape === "exp" ? "指数（ホーン）" : "まっすぐ"],
				]),
		...(type === "horn" ? [["コーンの後ろの箱", literText(vb)]] : []),
	];
}

function passiveControls() {
	const pr = (key, label, min, max, format, hint) =>
		spkSlider({
			key: `pr-${key}`,
			label,
			hint,
			min,
			max,
			log: true,
			format,
			get: (one) => one.box.pr[key],
			put: (one, value) => (one.box.pr[key] = value),
		});
	return spkGroup(
		"パッシブラジエーター",
		spkCount({
			key: "pr-n",
			label: "本数",
			min: 1,
			max: 4,
			get: (one) => Math.round(one.box.pr.n),
			put: (one, value) => (one.box.pr.n = value),
		}),
		pr("sd", "1本の振動板面積 (Sd)", 20, 2500, (v) => `${Math.round(v)} cm²`),
		pr("vas", "柔らかさ (Vas)", 1, 1500, literText),
		pr("fs", "重りなしの共振 (Fs)", 6, 80, hzText),
		pr(
			"xmax",
			"最大振幅 (Xmax、片側)",
			1,
			50,
			(v) => `${+v.toFixed(1)} mm`,
			"データシートの、片側に動ける幅。これを超えると「結果」で知らせます",
		),
		el(
			"p",
			{ className: "spkbig" },
			spkText("b", "", () => `${Math.round(speaker.result?.box.pr?.add ?? 0)} g`),
			el("span", { textContent: "1本に足す重り" }),
		),
	);
}

// MARK: measures and boards

function measuresOfBox() {
	const free = speaker.design.cab.shape === "free";
	const ducted = DUCTED_BOXES.includes(speaker.design.box.type);
	const side = (key, label) =>
		spkSlider({
			key: `cab-${key}`,
			label,
			min: 0,
			max: 1600,
			digits: 4,
			format: (v) => (v < 20 ? "残りから決める" : `${Math.round(v)} mm`),
			get: (one) => one.cab[key],
			put: (one, value) => (one.cab[key] = value < 20 ? 0 : value),
		});
	return [
		spkGroup(
			"箱の形",
			...(ducted
				? foldControls()
				: [
						spkSelect({
							key: "shape",
							label: "幅、高さ、奥行きの比",
							options: Object.entries(SHAPE_WORDS),
							get: (one) => one.cab.shape,
							put: (one, value) => (one.cab.shape = value),
						}),
					]),
			...(free && !ducted
				? [
						side("w", "内側の幅"),
						side("h", "内側の高さ"),
						side("d", "内側の奥行き"),
						spkNote(() => {
							const { net } = speaker.result.cabinet.size;
							const { liters } = speaker.result.cabinet;
							return Math.abs(net / liters - 1) < 0.01
								? "容積は設計どおりです。"
								: `この寸法の容積は ${literText(Math.max(0, net))}。設計は ${literText(liters)} です。1つを「残りから決める」にすると合います。`;
						}),
					]
				: []),
			spkMeasures(),
		),
		spkGroup(
			"板",
			spkSelect({
				key: "wood",
				label: "材料",
				options: Object.entries(WOOD_WORDS),
				get: (one) => one.cab.wood,
				put: (one, value) => (one.cab.wood = value),
				again: false,
			}),
			spkSlider({
				key: "cab-t",
				label: "板の厚さ",
				min: 6,
				max: 40,
				digits: 2,
				format: (v) => `${+v.toFixed(1)} mm`,
				get: (one) => one.cab.t,
				put: (one, value) => (one.cab.t = Math.round(value)),
				marks: [
					["12", 12],
					["15", 15],
					["18", 18],
					["21", 21],
					["24", 24],
				],
			}),
			spkCount({
				key: "front",
				label: "前板を重ねる枚数",
				min: 1,
				max: 3,
				get: (one) => one.cab.front,
				put: (one, value) => (one.cab.front = value),
			}),
			ducted
				? null
				: spkCount({
						key: "brace",
						label: "中の補強",
						min: 0,
						max: 6,
						get: (one) => one.cab.brace,
						put: (one, value) => (one.cab.brace = value),
					}),
		),
	];
}
/** The two rooms of a bandpass, [name, air and depth]: they say where its divider stands. */
const roomTexts = ({ rooms }) =>
	rooms
		? [
				["前の部屋（ポート）", rooms.front],
				["後ろの部屋（閉じる）", rooms.back],
			].map(([name, { d, liters }]) => [name, `${literText(liters)}、奥行き ${Math.round(d)} mm`])
		: [];
const spkMeasures = () =>
	el(
		"dl",
		{ className: "spkdl" },
		...[
			["外側（幅 × 高さ × 奥行き）", () => measureText(speaker.result.cabinet.size.outer)],
			["内側", () => measureText(speaker.result.cabinet.size.inner)],
			["空気の容積", () => literText(speaker.result.cabinet.liters)],
			...roomTexts(speaker.result.cabinet.size).map(([name], i) => [
				name,
				() => roomTexts(speaker.result.cabinet.size)[i]?.[1] ?? "",
			]),
			[
				"ユニット、ポート、中の板の分",
				() => literText(speaker.result.cabinet.size.gross - speaker.result.cabinet.size.net),
			],
			["板の重さ（1台、およそ）", () => `${speaker.result.cabinet.weight.toFixed(1)} kg`],
		].flatMap(([name, text]) => [
			el("dt", { textContent: name }),
			spkText("dd", "", () => (speaker.result ? text() : "")),
		]),
	);
const measureText = ({ w, h, d }) => `${Math.round(w)} × ${Math.round(h)} × ${Math.round(d)} mm`;

/** The boards the list lacks, wherever it is shown: on the page, in the design sheet and in the drawing. */
const unlistedBoards = ({ box, ways }) => [
	...(ROUGH_BOXES.includes(box.type)
		? ["ホーンや管の中の仕切り板は、ここには入っていません。外側の箱だけです。"]
		: []),
	...ways.flatMap((way, i) =>
		i && way.vol ? [`${wayName(i, ways.length)}だけの部屋の板は、ここには入っていません。`] : [],
	),
];
/** The boards that the sheets one buys can't hold: a list of one text or none. */
const tooBigTexts = ({ tooBig }) =>
	tooBig.length ? [`この板に入らないもの: ${tooBig.map((name) => boardName(name)).join("、")}`] : [];

function boardsOfBox() {
	return [
		spkGroup(
			"板取り",
			spkCount({
				key: "made",
				label: "作る台数",
				min: 1,
				max: 24,
				get: (one) => one.cab.made,
				put: (one, value) => (one.cab.made = value),
			}),
			spkSelect({
				key: "sheet",
				label: "買う板の大きさ (mm)",
				options: Object.entries(SHEET_WORDS),
				get: (one) => one.cab.sheet,
				put: (one, value) => (one.cab.sheet = value),
				again: false,
			}),
			spkSlider({
				key: "kerf",
				label: "のこぎりの幅",
				min: 0,
				max: 6,
				digits: 2,
				format: (v) => `${v.toFixed(1)} mm`,
				get: (one) => one.cab.kerf,
				put: (one, value) => (one.cab.kerf = value),
			}),
			spkSwitch({
				key: "turn",
				label: "木目の向きを気にしない",
				hint: "板を回して置けるので、枚数が減ることがあります",
				get: (one) => one.cab.turn,
				put: (one, value) => (one.cab.turn = value),
				again: false,
			}),
		),
		spkNote(
			"天板と底板で側板をはさみ、前板と裏板はその内側に入る組み方です。寸法は仕上がりで、端から端まで一直線に切れる並べ方にしています。ユニットの穴は、メーカーの図面の寸法で開けてください。",
		),
		...unlistedBoards(speaker.design).map((text) => el("p", { className: "spkwarn", textContent: text })),
	];
}

/** The table of boards with the letters of the drawing. */
const boardTable = (plan) =>
	el(
		"table",
		{ className: "spktable" },
		el(
			"thead",
			{},
			el("tr", {}, ...["", "板", "寸法 (mm)", "枚数"].map((name) => el("th", { textContent: name, scope: "col" }))),
		),
		el(
			"tbody",
			{},
			...plan.pieces.map((piece) => {
				const letter = el("b", { textContent: piece.letter });
				letter.style.setProperty("--c", boardColor(piece.name));
				return el(
					"tr",
					{},
					el("td", {}, letter),
					el("td", { textContent: boardName(piece.name) }),
					el("td", { textContent: `${piece.a} × ${piece.b}` }),
					el("td", { textContent: piece.n }),
				);
			}),
		),
	);
