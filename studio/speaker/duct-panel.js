// The controls of back-loaded horns and resonance pipes, the way through their ducts, and the start by Nagaoka's rules.

/** What such a design is, wherever it is shown. */
const NAGAOKA_LINE =
	"本や解説で公表されている長岡鉄男氏の計算式から、このスタジオが寸法を出しています。氏の設計図ではありません。";
const squareText = (v) => `${v < 100 ? +v.toFixed(1) : Math.round(v)} cm²`;
const meterText = (v) => `${v.toFixed(2)} m`;
const rangeText = ([low, high], format) => `${format(low).replace(/ [^ ]+$/, "")}〜${format(high)}`;

const lowestUnit = (design) => {
	const [main] = design.ways;
	return { main, solved: solveUnit(design.units.find((unit) => unit.id === main?.unit)?.ts) };
};
/** The measures the rules give for the design's own unit, with their ranges; null without its figures. */
function rulesOf(design, type = design.box.type) {
	const { main, solved } = lowestUnit(design);
	if (!solved.complete) return null;
	return (type === "pipe" ? nagaokaPipe : nagaokaHorn)(solved.values, main.count);
}

function ductControls(motor) {
	const { design } = speaker;
	const pipe = design.box.type === "pipe";
	const cone = motor.sd * 1e4;
	const { duct: middle, ranges } = rulesOf(design);
	const slide = (key, label, min, max, format, hint, more = {}) =>
		spkSlider({
			key: `duct-${key}`,
			label,
			hint,
			min,
			max,
			log: true,
			format,
			get: (one) => one.box.duct[key],
			put: (one, value) => (one.box.duct[key] = value),
			...more,
		});
	const advice = (name, title, values) =>
		el(
			"button",
			{ title, onclick: () => setDesign((one) => Object.assign(one.box.duct, middle, values), false) },
			el("b", { textContent: name }),
			el("small", { textContent: `${meterText(values.len)} ${squareText(values.s0 ?? middle.s0)}` }),
		);
	const [shortest, longest] = ranges.len;
	return [
		el(
			"div",
			{ className: "spkadvice" },
			advice("長岡式", "計算式の幅の、まん中の値", { len: middle.len }),
			advice("小さく", "短い管と小さめの断面積。低音は高めで止まります", {
				len: shortest,
				s0: +meanOf([ranges.s0[0], middle.s0]).toPrecision(3),
			}),
			advice("低くのばす", "長い管。箱は大きくなります", { len: longest }),
		),
		pipe
			? slide("s0", "管の断面積", cone, cone * 5, squareText, "太いほど共鳴が強く、鋭くなります")
			: slide("s0", "のど（入口）の断面積", cone * 0.3, cone * 1.2, squareText, "空気室からホーンへ入る所の広さ"),
		spkNote(() =>
			pipe
				? `振動板の ${(speaker.design.box.duct.s0 / cone).toFixed(1)} 倍。2〜3 倍が目安です。`
				: `振動板の ${Math.round((speaker.design.box.duct.s0 / cone) * 100)} %。Q0 ${motor.qts.toFixed(2)} のユニットの目安は ${Math.round((ranges.s0[0] / cone) * 100)}〜${Math.round((ranges.s0[1] / cone) * 100)} %。資料で幅があります。`,
		),
		slide(
			"len",
			pipe ? "管の長さ" : "ホーンの長さ",
			0.8,
			5,
			meterText,
			"折りたたんだ通り道の、まん中を通って測った長さ",
		),
		pipe
			? null
			: slide(
					"k",
					"広がり方（10 cm ごと）",
					1.03,
					1.16,
					(v) => `× ${v.toFixed(3).replace(/0$/, "")}`,
					"10 cm 進むごとに、断面積がこの倍率で増えます",
				),
		pipe
			? null
			: slide(
					"vc",
					"空気室の容積",
					middle.vc * 0.35,
					middle.vc * 3,
					literText,
					"コーンの後ろの部屋。大きいほど、ホーンに入る中音が減ります",
				),
		spkNote(() => {
			const { duct } = speaker.design.box;
			const fold = speaker.result?.box.fold;
			if (!fold) return "";
			return pipe
				? `目安は ${rangeText(ranges.len, meterText)}。いちばん低い共鳴は ${hzText(pipeTone(fold))} あたりです。`
				: `長さの目安は ${rangeText(ranges.len, meterText)}、倍率は ${ranges.k.join("〜")}。空気室は、ホーンが受け持つ上の端が 200 Hz あたり（100〜300 Hz）になる大きさにします。いまは ${hzText(hornCross(duct.s0, fold.chamber))}、口の広さは ${squareText((fold.opening.h * speaker.result.cabinet.size.inner.w) / 100)} です。`;
		}),
		spkNote(NAGAOKA_LINE),
	].filter(Boolean);
}
/** The lowest tone of a pipe closed at one end, with the air that moves along at its mouth. */
const pipeTone = ({ pieces, stub }) => {
	const straight = [...stub, ...pieces].reduce((sum, { length }) => sum + length, 0);
	return SOUND_SPEED / 4 / (straight + 0.6 * Math.sqrt(pieces.at(-1).area / Math.PI));
};

/** How the ducts are laid: for the page of measures, in the place of the box's proportions. */
function foldControls() {
	const pipe = speaker.design.box.type === "pipe";
	return [
		spkSlider({
			key: "duct-w",
			label: "内側の幅",
			hint: "天板から見た左右の幅。ユニットの外径より広く",
			min: 0,
			max: 600,
			format: (v) => (v < 40 ? "おまかせ" : `${Math.round(v)} mm`),
			get: (one) => one.box.duct.w,
			put: (one, value) => (one.box.duct.w = value < 40 ? 0 : Math.round(value)),
		}),
		spkChoice({
			key: "duct-n",
			label: pipe ? "折り返し" : "前後に並ぶ音道の数",
			options: pipe
				? [
						[2, "1 回"],
						[1, "まっすぐ"],
					]
				: [
						[0, "おまかせ"],
						[3, "3"],
						[5, "5"],
						[7, "7"],
					],
			get: (one) => (pipe ? (one.box.duct.n === 1 ? 1 : 2) : one.box.duct.n),
			put: (one, value) => (one.box.duct.n = value),
		}),
		pipe
			? spkSlider({
					key: "duct-at",
					label: "閉じた端からユニットまで",
					hint: "管の長さの ⅓ に置くと、3倍の高さの共鳴が弱くなります",
					min: 0,
					max: 1500,
					format: (v) => (v < 30 ? "いちばん端" : `${Math.round(v)} mm`),
					get: (one) => one.box.duct.at,
					put: (one, value) => (one.box.duct.at = value < 30 ? 0 : value),
				})
			: null,
		spkNote("「おまかせ」は、1820 × 910 mm の板1枚から側板が4枚取れる大きさ（905 × 453 mm まで）を目ざします。"),
	];
}

/** The measures as the design sheet lists them: [name, value]. */
function ductTexts({ design, box, cabinet }) {
	const { fold } = box;
	if (!fold) return [];
	const { duct } = design.box;
	const wide = cabinet.size.inner.w;
	const area = (high) => squareText((high * wide) / 100);
	const pipe = design.box.type === "pipe";
	return [
		[pipe ? "管の長さ" : "ホーンの長さ", meterText(fold.length / 1000)],
		[pipe ? "管の断面積" : "のど（入口）の断面積", area(fold.depths[0])],
		...(pipe
			? [["閉じた端からユニットの中心まで", `${Math.round(fold.unitAt[0])} mm`]]
			: [
					["広がり方（10 cm ごと）", `× ${+duct.k.toFixed(3)}`],
					[
						"空気室の容積",
						`${literText(fold.chamber)}（ホーンが受け持つ上の端 ${hzText(hornCross((fold.depths[0] * wide) / 100, fold.chamber))}）`,
					],
				]),
		["口（出口）の断面積", area(fold.opening.h)],
	];
}
/** Each straight duct from the cone on, as one checks it with a ruler: [name, long, high, area]. */
function ductRows({ box, cabinet }) {
	const { fold } = box;
	const { columns, depths, path, opening } = fold;
	const wide = cabinet.size.inner.w;
	const rows = [];
	for (let i = 0; i < columns; i++) {
		const [from, to] = [path[i * 2], path[i * 2 + 1]];
		rows.push([i + 1, Math.abs(to[1] - from[1]), depths[i]]);
	}
	if (opening.side === "front") rows.push([columns + 1, Math.abs(path.at(-1)[0] - path.at(-2)[0]), opening.h]);
	return rows.map(([name, long, high]) => [name, Math.round(long), Math.round(high), (high * wide) / 100]);
}
function ductsPanel() {
	const table = el("table", { className: "spktable ducts" });
	spkLive(() => {
		if (!speaker.result?.box.fold) return;
		table.replaceChildren(
			el(
				"thead",
				{},
				el(
					"tr",
					{},
					...["音道", "長さ (mm)", "高さ (mm)", "断面積"].map((name) =>
						el("th", { textContent: name, scope: "col" }),
					),
				),
			),
			el(
				"tbody",
				{},
				...ductRows(speaker.result).map(([name, long, high, area]) =>
					el("tr", {}, ...[name, long, high, squareText(area)].map((value) => el("td", { textContent: value }))),
				),
			),
		);
	});
	return el(
		"div",
		{ className: "panel" },
		el("h3", { textContent: "音の通り道" }),
		el("div", { className: "spkscroll" }, table),
		spkText("p", "spknote", () => {
			const { cabinet, box } = speaker.result ?? {};
			return box?.fold
				? `番号は図と同じで、コーンの側から数えます。高さは板と板のあいだ、長さは通り道のまん中で測った値。幅はどれも ${Math.round(cabinet.size.inner.w)} mm です。`
				: "";
		}),
		placeSwitch(),
	);
}

/** The lowest tone at which the coil sees the horn or pipe hold the cone, in Hz: the first dip of its impedance. */
function firstDip(motor, box) {
	const freqs = frequencyGrid(12, 200, 500);
	const sizes = cabinetCurves({ ...motor, le: 0 }, box, freqs).z.map(cAbs);
	const at = sizes.findIndex((size, i) => i > 0 && size <= sizes[i - 1] && size < sizes[i + 1]);
	return at < 0 ? null : freqs[at];
}
/** The ducts worked out by other ways: the air between the boards as cut, and the horn or pipe as one smooth one of its length. */
function ductChecks({ design, box, cabinet, motor }) {
	const { fold } = box;
	const { inner, front } = cabinet.size;
	const { t } = design.cab;
	const wide = inner.w / 1000;
	const within = cabinet.boards.filter(({ name }) => !["top", "side", "front", "back"].includes(name));
	const left =
		(inner.w * inner.h * inner.d - within.reduce((sum, { a, b, n }) => sum + a * b * n * t, 0)) / 1e6 -
		fold.dead -
		cabinet.taken;
	const beyond = fold.opening.side === "front" ? front : t;
	const stub = fold.stub ?? [];
	const ducts =
		[...fold.pieces, ...stub].reduce((sum, { length, area }) => sum + length * area, 0) * 1000 -
		wide * (beyond / 1000) * (fold.opening.h / 1000) * 1000;
	// A pipe's units stand in it, a horn's in the chamber, whose air is already without them.
	const counted = fold.chamber + ducts - (fold.stub ? cabinet.taken : 0);
	const checks = [
		{
			what: "板のあいだに残る空気",
			value: literText(left),
			wanted: `箱の内側から板の分を引いたもの。空気室と音道を1本ずつ足すと ${literText(counted)}`,
			ok: Math.abs(left / counted - 1) < 0.01,
		},
	];
	const dip = motor && firstDip(motor, box);
	if (!dip) return checks;
	const area = (high) => (high * inner.w) / 100;
	const smooth = fold.stub
		? pipeTone(fold)
		: firstDip(motor, {
				type: "scoop",
				line: {
					shape: "exp",
					len: fold.pieces.reduce((sum, { length }) => sum + length, 0),
					s1: area(fold.depths[0]),
					s2: area(fold.opening.h),
					vc: fold.chamber,
				},
			});
	if (smooth)
		checks.push({
			what: "インピーダンスの最初の谷",
			value: hzText(dip),
			wanted: `出来上がった箱を測ると、ここに谷が出ます。${fold.stub ? "管の長さだけから求めると" : "なめらかに広がるホーンとして求めると"} ${hzText(smooth)}`,
			ok: Math.abs(dip / smooth - 1) < 0.15,
		});
	return checks;
}

/** A small full-range cone does not go further than this without harm, in mm: where its maker names no limit, a word of care. */
const SMALL_TRAVEL = 3;
/** What such a cabinet asks one to check: [kind, step, text]. */
function ductNotes({ design, box, cabinet, motor }, figures) {
	const { fold } = box;
	const notes = [];
	const { duct, type } = design.box;
	if (fold.changed)
		notes.push([
			"bad",
			"box",
			`選んだ音道の数や幅では、この長さと広がりを折りたためません。代わりに、作れる形（音道 ${fold.columns} 本、内側の幅 ${Math.round(cabinet.size.inner.w)} mm）を出しています。`,
		]);
	if (fold.fault)
		notes.push([
			"bad",
			"box",
			fold.fault === "short"
				? `この幅と音道の数では、${meterText(duct.len)} まで短くできません。いまの寸法は ${meterText(fold.length / 1000)} です。音道の数を減らすか、長くしてください。`
				: `${meterText(duct.len)} の長さは、この箱に入りません。いまの寸法は ${meterText(fold.length / 1000)} です。`,
		]);
	if (motor && type === "backload" && motor.qts > 0.5)
		notes.push([
			"care",
			"units",
			`Q0 が ${motor.qts.toFixed(2)} です。バックロードホーンは、磁石が強く Q0 の小さいユニット（およそ 0.4 まで）のための箱です。このユニットでは低音がふくらみやすくなります。`,
		]);
	if (motor && type === "pipe" && motor.qts > 0.7)
		notes.push([
			"care",
			"units",
			`Q0 が ${motor.qts.toFixed(2)} です。共鳴管では 0.6 くらいまでのユニットが目安です。`,
		]);
	const { travel } = figures.whole;
	if (travel && !motor.xmax && !design.net.sub && travel.mm > SMALL_TRAVEL)
		notes.push([
			"care",
			"box",
			`音の出口より低い音では、コーンに支えがありません。${wattText(design.net.watts)} の ${hzText(travel.f)} では ${travel.mm.toFixed(0)} mm 動く計算です。このユニットの最大振幅は公表されていないので、低い音の多い曲では「鳴り方」のサブソニックフィルターを入れてください。`,
		]);
	if (type === "backload" && fold.chamber > duct.vc * 1.15)
		notes.push([
			"care",
			"box",
			`ユニットが入る大きさにすると、空気室は ${literText(fold.chamber)} になります（狙いは ${literText(duct.vc)}）。グラフは実際の大きさで計算しています。木片や砂袋を入れると、狙いに近づけられます。`,
		]);
	if (fold.opening.side === "back")
		notes.push([
			"care",
			"box",
			"音の出口が裏の上にあります。壁から 20 cm 以上離して置き、低音の量を見て決めてください。",
		]);
	if (design.ways.length > 1)
		notes.push([
			"care",
			"box",
			"高い音のユニットは、箱の上に置くものとしています。前板の図と板の一覧には入っていません。",
		]);
	if (cabinet.size.outer.h > cabinet.size.outer.w * 4.5)
		notes.push([
			"care",
			"box",
			"細長い箱です。倒れないように、広い台座を付けてください。板の一覧には入っていません。",
		]);
	notes.push([
		"care",
		"box",
		"吸音材と板の響きは計算に入っていません。組んだら、空気室と折り返しに少しずつ入れ、音を聴いて決めてください。",
	]);
	return notes;
}

// MARK: the start

const NAGAOKA_STARTS = {
	backload: ["バックロードホーン", "コーンの後ろの音を、折りたたんだホーンで大きくする"],
	pipe: ["共鳴管", "片側を閉じた長い管の響きで、低音を足す"],
};
/** The units a start can be made with: full-range ones that have the figures. */
const nagaokaUnits = () =>
	UNIT_CATALOG.filter(({ kind, ts }) => kind === "full" && solveUnit(ts).complete && ts.sd !== undefined);

/** A whole design by the rules, for a unit of the catalog: `kind` is "backload/<unit's name>". */
function nagaokaDesign(kind) {
	const [type, name] = kind.split("/");
	const found = nagaokaUnits().find((unit) => unit.name === name) ?? nagaokaUnits()[0];
	const { values } = solveUnit(found.ts);
	const design = cleanDesign({
		name: `${found.name} ${NAGAOKA_STARTS[type][0]}`,
		units: [catalogUnit(found, "a")],
		ways: [{ unit: "a" }],
		box: { type },
		cab: { t: values.sd < 100 ? 15 : 18, brace: 0, wood: "lauan", sheet: "1820x910" },
		net: { kind: "passive", watts: values.pe ?? 10, amp: 4 },
	});
	suitBox(design, type);
	return cleanDesign(design);
}

/** In the dialog of new designs: a unit, and one press for the cabinet. */
function nagaokaStart(close) {
	const pick = el(
		"select",
		{ ariaLabel: "ユニット" },
		...[
			["いま売られているもの", true],
			["生産が終わったもの", false],
		].map(([label, now]) =>
			el(
				"optgroup",
				{ label },
				...nagaokaUnits()
					.filter((unit) => unit.now === now)
					.map(({ maker, name, cm }) =>
						el("option", { value: name, textContent: `${maker} ${name}（${cm} cm）` }),
					),
			),
		),
	);
	pick.value = "FE126NV2";
	pick.dataset.spk = "start-unit";
	const told = {};
	const buttons = Object.entries(NAGAOKA_STARTS).map(([type, [name, hint]]) => {
		told[type] = el("small", { className: "made" });
		const button = el(
			"button",
			{
				onclick: () => {
					close();
					openDesign(null, `${type}/${pick.value}`);
				},
			},
			boxPicture(type),
			el("span", {}, el("b", { textContent: name }), el("small", { textContent: hint }), told[type]),
		);
		button.dataset.spk = `start-${type}`;
		return button;
	});
	const show = () => {
		for (const type of Object.keys(NAGAOKA_STARTS)) {
			const { w, h, d } = computeDesign(nagaokaDesign(`${type}/${pick.value}`), [100]).cabinet.size.outer;
			told[type].textContent = `外側 ${measureText({ w, h, d })}`;
		}
	};
	pick.onchange = show;
	show();
	return [
		el("h3", { textContent: "長岡式で始める" }),
		el("label", { className: "spkch" }, el("span", { className: "spkl", textContent: "ユニット" }), pick),
		el("div", { className: "spkstart" }, ...buttons),
		el("p", { className: "spknote", textContent: `箱、板、板取りまで、ひと押しでできます。${NAGAOKA_LINE}` }),
	];
}
