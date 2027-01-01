// The words and numbers of the loudspeaker designer: how figures are written, what they are called, and generic units and
// designs to start from. The example units are made up of typical figures; none is a product.

const hzText = (f) => (f == null ? "–" : f >= 1000 ? `${+(f / 1000).toPrecision(3)} kHz` : `${+f.toPrecision(3)} Hz`);
const literText = (v) => `${v >= 100 ? Math.round(v) : +v.toFixed(1)} L`;
const ohmText = (v) => `${+v.toFixed(1)} Ω`;
const wattText = (v) => (v < 10 ? `${+v.toFixed(1)} W` : `${Math.round(v)} W`);
const dbText = (v, digits = 1) => `${signed(+v.toFixed(digits)).replace("-", "−")} dB`;
const centimeterText = (v) => `${+v.toFixed(1)} cm`;
/** A part's value as it is printed on it. */
const partText = (kind, v) =>
	kind === "R"
		? `${+v.toPrecision(3)} Ω`
		: kind === "L"
			? `${+(v * 1e3).toPrecision(3)} mH`
			: `${+(v * 1e6).toPrecision(3)} µF`;

/** What a figure of a unit is called and means. */
const FIGURE_WORDS = {
	fs: ["Fs", "共振周波数", "支えのない状態でコーンが最も揺れやすい高さ"],
	qts: ["Qts", "全体の Q", "共振の鋭さ。小さいほど磁気回路が強く、バスレフやホーンに向く"],
	qes: ["Qes", "電気の Q", "磁気回路とコイルによるブレーキ"],
	qms: ["Qms", "機械の Q", "エッジとダンパーによるブレーキ"],
	vas: ["Vas", "等価容積", "サスペンションと同じ柔らかさを持つ空気の量"],
	sd: ["Sd", "振動板面積", "空気を押す面積"],
	xmax: ["Xmax", "最大振幅（片側）", "ひずまずに動ける片側の幅"],
	re: ["Re", "直流抵抗", "テスターで測れるコイルの抵抗"],
	le: ["Le", "コイルのインダクタンス", "高い音ほど電流を通しにくくする量"],
	bl: ["BL", "力係数", "磁石とコイルの強さ"],
	mms: ["Mms", "動く部分の重さ", "コーン、コイルと、一緒に動く空気の重さ"],
	cms: ["Cms", "柔らかさ", "サスペンションの柔らかさ"],
	spl: ["能率", "2.83 V、1 m", "2.83 V をかけ、1 m の所で測った音の大きさ"],
	pe: ["許容入力", "連続", "コイルが熱に耐えられる電力"],
	z: ["公称 Ω", "インピーダンス", "アンプから見た大きさの呼び名"],
	size: ["口径", "呼び径", "フレームの大きさの呼び名"],
	fhi: [
		"上の限界",
		"再生帯域",
		"データシートの再生帯域の高い方。これより上は 1 オクターブ 12 dB で下がるものとして計算します",
	],
	vd: ["占める容積", "箱の中", "ユニットが箱の中でふさぐ容積。空なら口径から見積もります"],
};

/** The measures one needs to build a unit in. */
const FIT_WORDS = {
	cut: ["穴", "取付穴の直径", "前板に開ける穴。メーカーの図面の値"],
	outer: ["外径", "フレームの大きさ", "前板に並べるときの大きさ"],
	deep: ["奥行き", "板の面から後ろ", "箱の奥行きに入るかを確かめます"],
};
/** A figure that can't be meant, or that the others contradict. */
function problemText({ key, entered, expected, range, above, from }) {
	const [sign] = FIGURE_WORDS[key];
	const mark = UNIT_FIGURES[key].unit;
	if (range)
		return `${sign} = ${entered} ${mark} は、ありえる範囲（${range[0]}〜${range[1]}）の外です。単位を確かめてください。計算には使っていません。`;
	if (above) return `Qes（${entered}）は Qts（${above}）より大きいはずです。`;
	return `${sign} は ${from.map((other) => FIGURE_WORDS[other][0]).join("、")} から計算すると ${+expected.toPrecision(3)} ${mark} ですが、入力は ${+entered.toPrecision(3)} ${mark} です。どれかが違います。`;
}

/** What a unit still lacks for a cabinet, in words. Of the three Q two are enough: the third follows. */
function lackingText({ missing, values }) {
	const lacks = (key) => missing.includes(key);
	const known = values.qts !== undefined;
	const words = missing.filter((key) => key !== "qes" && key !== "qms").map((key) => FIGURE_WORDS[key][0]);
	let q = "";
	if (lacks("qes") && lacks("qms")) q = known ? "Qes か Qms" : "Q（Qts、Qes、Qms のうち2つ）";
	else if (lacks("qes")) q = known ? "Qes" : "Qts か Qes";
	else if (lacks("qms")) q = known ? "Qms" : "Qts か Qms";
	if (q) words.splice(lacks("fs") ? 1 : 0, 0, q);
	return `低音のユニットに足りない数値: ${words.join("、")}。箱の計算には必要です。`;
}

/** That a slot is made narrower than asked, or nothing. */
function narrowedText({ design, port, cabinet }) {
	const asked = design.box.port.w;
	if (port?.shape !== "slot" || asked <= port.w + 0.1) return "";
	return `スリットの幅 ${centimeterText(asked)} は、内側の幅が ${centimeterText(cabinet.size.inner.w / 10)} の箱では作れないので、${centimeterText(port.w)} で計算しています。`;
}

const BOX_WORDS = {
	sealed: ["密閉", "素直で、締まった低音"],
	vented: ["バスレフ", "ポートで低音を助ける"],
	passive: ["パッシブラジエーター", "ポートの代わりに、重りを付けた振動板", "パッシブ"],
	bandpass: ["バンドパス", "決まった帯域だけを大きく"],
	tl: ["トランスミッションライン", "長い管で低音をのばす", "長い管"],
	scoop: ["スクープ", "コーンの後ろにホーン。レゲエの低音"],
	horn: ["フロントホーン", "コーンの前にホーン", "前ホーン"],
	backload: ["バックロードホーン", "コーンの後ろに、折りたたんだホーン。板の音道まで計算", "バックロード"],
	pipe: ["共鳴管", "片側を閉じた、太さの同じ管"],
};
const PORT_WORDS = {
	round: ["円", "塩ビ管や紙の筒を差し込む"],
	rect: ["四角", "板で作った四角いダクト"],
	slot: ["スリット", "箱の底と1枚の板のすき間"],
};
/** What a unit is for, by the catalog's kinds. */
const KIND_WORDS = {
	full: "フルレンジ",
	woofer: "ウーファー",
	mid: "ミッドレンジ",
	tweeter: "ツイーター",
	horn: "ホーンドライバー",
	coax: "同軸",
};
const FILTER_WORDS = {
	lr: ["Linkwitz-Riley", "2つを足すと平らになる。迷ったらこれ"],
	bw: ["Butterworth", "角まで平らで、そこから下がる"],
	be: ["Bessel", "ゆるやかに下がり、立ち上がりがきれい"],
};
const WOOD_WORDS = {
	birch: "シナ・バーチ合板",
	mdf: "MDF",
	lauan: "ラワン合板",
	particle: "パーティクルボード",
	pine: "パイン集成材",
};
const SHAPE_WORDS = {
	third: "1 : 1.26 : 1.59",
	golden: "黄金比",
	tall: "細長い",
	cube: "立方体",
	stack: "積みやすい横長",
	free: "自分で決める",
};
const SHEET_WORDS = {
	"1820x910": "1820×910（サブロク）",
	"2430x1210": "2430×1210（シハチ）",
	"2440x1220": "2440×1220",
	"1530x1530": "1530×1530（バーチ）",
	"910x600": "910×600",
};
const BOARD_WORDS = {
	top: "天板と底板",
	side: "側板",
	front: "前板（バッフル）",
	back: "裏板",
	brace: "補強（窓あき）",
	bracefront: "前の部屋の補強（窓あき）",
	braceback: "後ろの部屋の補強（窓あき）",
	slot: "ポートの仕切り板",
	slotside: "ポートの横板",
	duct: "ダクトの上下の板",
	ductside: "ダクトの左右の板",
	divider: "部屋の仕切り板",
	shelf: "空気室の底板",
	lining: "音道の内張り",
	floor: "音道の底板",
};
/** What a board is called; those between the ducts are counted from the front. */
const boardName = (name) => (name.startsWith("wall") ? `音道の仕切り ${name.slice(4)}` : BOARD_WORDS[name]);
const WIRE_WORDS = { parallel: "並列", series: "直列", mixed: "直列と並列" };
const WAY_WORDS = [["全帯域"], ["低音", "高音"], ["低音", "中音", "高音"], ["低音", "中低音", "中高音", "高音"]];
const WAY_COLORS = ["#4aaef5", "#5fd38a", "#ffb02e", "#d78bff"];
const COMPARE_COLORS = ["#f0cf4a", "#3fe0d0", "#ff7ab8", "#a9b4c4"];
const wayName = (i, count) => WAY_WORDS[count - 1][i];

const EXAMPLE_UNITS = {
	sub18: [
		"例: 18インチ サブウーファー",
		{ size: 18, z: 8, fs: 32, qes: 0.36, qms: 7, vas: 270, sd: 1180, re: 5.2, le: 1.8, xmax: 10, pe: 900, fhi: 1000 },
	],
	bass15: [
		"例: 15インチ ウーファー",
		{ size: 15, z: 8, fs: 40, qes: 0.38, qms: 6, vas: 170, sd: 855, re: 5.4, le: 0.45, xmax: 8, pe: 500, fhi: 4500 },
	],
	mid12: [
		"例: 12インチ ミッドバス",
		{ size: 12, z: 8, fs: 52, qes: 0.31, qms: 5, vas: 78, sd: 530, re: 5.5, le: 0.3, xmax: 5, pe: 300, fhi: 5000 },
	],
	mid10: [
		"例: 10インチ ミッド",
		{
			size: 10,
			z: 8,
			fs: 75,
			qes: 0.33,
			qms: 4.5,
			vas: 32,
			sd: 346,
			re: 5.6,
			le: 0.25,
			xmax: 3.5,
			pe: 200,
			fhi: 6000,
		},
	],
	woofer6: [
		"例: 16 cm ウーファー",
		{ size: 6.5, z: 8, fs: 42, qes: 0.42, qms: 3.5, vas: 24, sd: 136, re: 5.8, le: 0.35, xmax: 5, pe: 60, fhi: 6500 },
	],
	full10: [
		"例: 10 cm フルレンジ",
		{ size: 4, z: 8, fs: 80, qes: 0.55, qms: 3.5, vas: 5, sd: 57, re: 6.8, le: 0.12, xmax: 2.5, pe: 20, fhi: 18000 },
	],
	horn1: [
		"例: 1インチ ドライバーとホーン",
		{ size: 8, z: 8, fs: 800, spl: 107, re: 5.8, le: 0.08, pe: 60, fhi: 17000 },
	],
	dome1: ["例: 25 mm ドームツイーター", { size: 4, z: 8, fs: 900, spl: 90, re: 5.6, le: 0.04, pe: 50, fhi: 25000 }],
};
const exampleUnit = (kind, id = kind) => ({
	id,
	name: EXAMPLE_UNITS[kind][0],
	example: true,
	ts: { ...EXAMPLE_UNITS[kind][1] },
});

/** The design with its ways as loud as each other, and turned so that they add up at the crossovers. */
function matched(design) {
	if (design.ways.length < 2) return design;
	const pads = levelPads(computeDesign(design, SPEAKER_FREQS));
	for (const [i, way] of design.ways.entries()) way.pad = pads[i];
	const flips = bestPolarity(computeDesign(design, SPEAKER_FREQS));
	for (const [i, way] of design.ways.entries()) way.flip = flips[i];
	return design;
}

/** Designs to start from: [name, what for, the design]. The first is what an empty studio shows. */
const EXAMPLE_DESIGNS = {
	stack: [
		"15インチ 2ウェイ",
		"歌もベースも1台で。小さなサウンドシステムに",
		{
			units: ["bass15", "horn1"],
			ways: [{ unit: "bass15", zobel: true }, { unit: "horn1" }],
			cross: [{ f: 1300, kind: "lr", order: 4 }],
			box: { type: "vented", vb: 125, fb: 42, port: { shape: "round", n: 2, d: 12.5 } },
			cab: { shape: "golden", t: 18, brace: 1, wood: "birch" },
			net: { kind: "passive", watts: 150, amp: 4, sub: 33, loud: 100 },
		},
	],
	sub: [
		"18インチ サブ",
		"低音だけを受け持つ箱。スリットのバスレフ",
		{
			units: ["sub18"],
			ways: [{ unit: "sub18" }],
			box: { type: "vented", vb: 210, fb: 36, port: { shape: "slot", h: 7.5 } },
			cab: { shape: "stack", t: 18, brace: 2, front: 2, wood: "birch" },
			net: { kind: "active", watts: 450, amp: 4, sub: 30, loud: 100 },
		},
	],
	scoop: [
		"18インチ スクープ",
		"レゲエのサウンドシステムで見る、後ろがホーンの低音箱。目安の計算",
		{
			units: ["sub18"],
			ways: [{ unit: "sub18" }],
			box: { type: "scoop", line: { len: 2.3, s1: 620, s2: 2900, vc: 14, shape: "exp" } },
			cab: { shape: "free", w: 620, d: 600, h: 0, t: 18, brace: 0, wood: "birch" },
			net: { kind: "active", watts: 400, amp: 4, sub: 33, loud: 100 },
		},
	],
	system: [
		"3ウェイ サウンドシステム",
		"18、12インチとホーンを、アンプ3台で鳴らす",
		{
			units: ["sub18", "mid12", "horn1"],
			ways: [{ unit: "sub18" }, { unit: "mid12", vol: 30 }, { unit: "horn1" }],
			cross: [
				{ f: 160, kind: "lr", order: 4 },
				{ f: 1600, kind: "lr", order: 4 },
			],
			box: { type: "vented", vb: 200, fb: 36, port: { shape: "round", n: 2, d: 16 } },
			cab: { shape: "free", w: 540, d: 400, h: 0, t: 18, brace: 2, wood: "birch" },
			net: { kind: "active", watts: 400, amp: 4, sub: 30, loud: 100 },
		},
	],
	shelf: [
		"ブックシェルフ 2ウェイ",
		"16 cm とドームの、部屋で聴くスピーカー",
		{
			units: ["woofer6", "dome1"],
			ways: [{ unit: "woofer6", zobel: true, step: true }, { unit: "dome1" }],
			cross: [{ f: 2600, kind: "lr", order: 4 }],
			box: { type: "vented", vb: 14, fb: 44, port: { shape: "round", n: 1, d: 5 } },
			cab: { shape: "free", w: 178, d: 240, h: 0, t: 18, brace: 0, wood: "mdf", place: "air" },
			net: { kind: "passive", watts: 20, amp: 4, sub: 38 },
		},
	],
	closed: [
		"密閉のサブ",
		"15インチを箱に入れて閉じるだけ。作りやすい",
		{
			units: ["bass15"],
			ways: [{ unit: "bass15" }],
			box: { type: "sealed", vb: 60, fill: 0.5 },
			cab: { shape: "cube", t: 18, brace: 1, wood: "mdf" },
			net: { kind: "active", watts: 150, amp: 4 },
		},
	],
};
const exampleDesign = (kind) => {
	if (kind.startsWith("known/")) return knownDesign(kind.slice(6));
	if (kind.includes("/")) return nagaokaDesign(kind);
	const [name, , design] = EXAMPLE_DESIGNS[kind];
	return matched(cleanDesign({ ...design, name, units: design.units.map((unit) => exampleUnit(unit)) }));
};
