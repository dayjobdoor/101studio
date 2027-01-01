// Known cabinets to start from: JBL's first ones for the home, those for the stage and the studio monitors of the 43 series,
// and ALTEC's DIG.
//
// Volumes, tunings, openings, outer measures and crossovers are the makers' own, from JBL's specification sheets (jblpro.com),
// else from the catalogs as audio-heritage.jp has written them down. What was never published is worked out here and named so
// (`own`): the 43 series' tuning from the level JBL gives at 31.5 Hz, the throats and chambers of the 4530 and 4520 from the
// response curves in their sheet (2.5 and 3.5 dB off on average, `speaker.test.mjs`), those of the older C34 and C40 from the
// 4530, shorter as they are lower, and the DIG's volume from its outer measures, tuned to where its sheet has the bass end.
// These are no copies of drawings: boards, braces and the network are this studio's.
//
// Most units of the time have no published Thiele-Small figures. Where the maker gives them for the one that came after it, that
// one plays here in its place, and is said to.

/** Four inches: the duct of JBL's own multipurpose cabinets EN3 to EN8, for want of the monitors' own. */
const FOUR_INCHES = 10.2;
const SHEET = (page) => `https://jblpro.com/en/site_elements/${page}-information`;
const WRITTEN = (page) => `https://audio-heritage.jp/JBL/${page}.html`;

const CABINET_GROUPS = [
	["early", "初期の家庭用"],
	["stage", "ステージと劇場"],
	["43", "43シリーズ"],
	["altec", "ALTEC（エレクトリの設計）"],
];
/**
 * `units`: from the lowest, [the catalog's or an example's name, how many, liters of its own, the unit JBL built in]. `outer` is
 * [width, height, depth] in mm, `fb` in Hz, `ports` [how many, cm across]. `own`: what the maker does not say: "vb", "fb",
 * "ports", "horn". `also`: a second page, for what `source` leaves out. No `maker`: JBL.
 */
const KNOWN_CABINETS = {
	c36: {
		group: "early",
		name: "C36 Viscount",
		year: 1952,
		units: [["E130-8", 1, 0, "D130"]],
		outer: [490, 730, 400],
		vb: 105,
		fb: 45,
		ports: [1, 15],
		t: 19,
		watts: 30,
		own: ["vb", "fb", "ports"],
		source: WRITTEN("unit/c36viscount"),
	},
	c38: {
		group: "early",
		name: "C38 Baron",
		year: 1955,
		units: [["E130-8", 1, 0, "D130"]],
		outer: [600, 610, 400],
		vb: 105,
		fb: 45,
		ports: [1, 15],
		t: 19,
		watts: 30,
		own: ["vb", "fb", "ports"],
		source: WRITTEN("unit/c38baron"),
	},
	c34: {
		group: "early",
		name: "C34",
		year: 1952,
		units: [["E130-8", 1, 0, "D130"]],
		outer: [603, 1010, 594],
		line: { len: 1.77, s1: 400, s2: 2650, vc: 10 },
		t: 19,
		watts: 30,
		own: ["horn"],
		source: WRITTEN("unit/c34"),
	},
	c40: {
		group: "early",
		name: "C40 Harkness",
		year: 1957,
		units: [["E130-8", 1, 0, "D130"]],
		outer: [950, 730, 500],
		line: { len: 1.77, s1: 400, s2: 2650, vc: 10 },
		t: 19,
		watts: 30,
		own: ["horn"],
		source: WRITTEN("unit/c40harkness"),
	},
	4530: {
		group: "stage",
		name: "4530",
		year: 1971,
		units: [["E140-8", 1, 0, "2205"]],
		outer: [603, 1213, 603],
		line: { len: 2.13, s1: 400, s2: 2650, vc: 10 },
		t: 19,
		watts: 150,
		own: ["horn"],
		source: SHEET("4508-4520-4530-4550a-4560a-en3-en5-en8"),
	},
	4520: {
		group: "stage",
		name: "4520",
		year: 1971,
		units: [["E140-8", 2, 0, "2205"]],
		outer: [908, 1276, 756],
		line: { len: 3.96, s1: 300, s2: 4800, vc: 10 },
		t: 19,
		watts: 300,
		own: ["horn"],
		source: SHEET("4508-4520-4530-4550a-4560a-en3-en5-en8"),
	},
	4507: {
		group: "stage",
		name: "4507",
		year: 1984,
		units: [["2225H", 1, 0, "2225"]],
		outer: [546, 775, 448],
		vb: 140,
		fb: 40,
		ports: [2, 12],
		t: 19,
		watts: 200,
		own: ["ports"],
		source: SHEET("4507-4508-4518-4550bka-4560bka"),
	},
	4508: {
		group: "stage",
		name: "4508",
		year: 1980,
		units: [["2225H", 2, 0, "2225"]],
		outer: [667, 1060, 464],
		vb: 225,
		fb: 40,
		ports: [2, 15],
		t: 19,
		watts: 400,
		own: ["fb", "ports"],
		source: SHEET("4507-4508-4518-4550bka-4560bka"),
	},
	4518: {
		group: "stage",
		name: "4518",
		year: 1984,
		units: [["2240H", 1, 0, "2240"]],
		outer: [667, 1060, 464],
		vb: 225,
		fb: 30,
		ports: [2, 15],
		t: 19,
		watts: 300,
		own: ["ports"],
		source: SHEET("4507-4508-4518-4550bka-4560bka"),
	},
	4311: {
		group: "43",
		name: "4311A",
		year: 1976,
		units: [
			["2213H", 1, 0, "2213"],
			["2105H", 1, 0, "LE5-2"],
			["dome1", 1, 0, "LE25"],
		],
		cross: [1500, 6000],
		outer: [362, 597, 298],
		vb: 42.5,
		fb: 40,
		ports: [1, 7.5],
		t: 19,
		watts: 40,
		own: ["fb", "ports"],
		source: SHEET("4311"),
		also: WRITTEN("speaker/4311a"),
	},
	4331: {
		group: "43",
		name: "4331A",
		year: 1976,
		units: [
			["2235H", 1, 0, "2231A"],
			["horn1", 1, 0, "2420 + 2312 + 2308"],
		],
		cross: [800],
		outer: [578, 781, 514],
		vb: 156,
		fb: 30,
		ports: [2, FOUR_INCHES],
		t: 19,
		watts: 75,
		own: ["fb", "ports"],
		source: SHEET("4331a-and-4333a"),
	},
	4333: {
		group: "43",
		name: "4333A",
		year: 1976,
		units: [
			["2235H", 1, 0, "2231A"],
			["horn1", 1, 0, "2420 + 2312 + 2308"],
			["2405H", 1, 0, "2405"],
		],
		cross: [800, 8500],
		outer: [578, 781, 514],
		vb: 156,
		fb: 30,
		ports: [2, FOUR_INCHES],
		t: 19,
		watts: 75,
		own: ["fb", "ports"],
		source: SHEET("4331a-and-4333a"),
	},
	4341: {
		group: "43",
		name: "4341",
		year: 1974,
		units: [
			["2235H", 1, 0, "2231A"],
			["2122H", 1, 8.5, "2121"],
			["horn1", 1, 0, "2420 + 2307 + 2308"],
			["2405H", 1, 0, "2405"],
		],
		cross: [300, 1250, 9500],
		outer: [600, 950, 500],
		vb: 156,
		fb: 30,
		ports: [2, FOUR_INCHES],
		t: 25,
		watts: 75,
		own: ["fb", "ports"],
		source: SHEET("4343b"),
	},
	4343: {
		group: "43",
		name: "4343",
		year: 1976,
		units: [
			["2235H", 1, 0, "2231A"],
			["2122H", 1, 14, "2121"],
			["horn1", 1, 0, "2420 + 2307 + 2308"],
			["2405H", 1, 0, "2405"],
		],
		cross: [300, 1250, 9500],
		outer: [635, 1051, 435],
		vb: 156,
		fb: 30,
		ports: [2, FOUR_INCHES],
		t: 25,
		watts: 75,
		own: ["fb", "ports"],
		source: WRITTEN("speaker/4343"),
	},
	4344: {
		group: "43",
		name: "4344",
		year: 1982,
		units: [
			["2235H", 1, 0, "2235H"],
			["2122H", 1, 14, "2122H"],
			["horn1", 1, 0, "2421B + 2307 + 2308"],
			["2405H", 1, 0, "2405"],
		],
		cross: [320, 1300, 10000],
		outer: [635, 1051, 435],
		vb: 156,
		fb: 30,
		ports: [2, FOUR_INCHES],
		t: 25,
		watts: 120,
		own: ["fb", "ports"],
		source: WRITTEN("speaker/4344"),
	},
	4345: {
		group: "43",
		name: "4345",
		year: 1981,
		units: [
			["2245H", 1, 0, "2245H"],
			["2122H", 1, 14, "2122H"],
			["horn1", 1, 0, "2421B + 2307 + 2308"],
			["2405H", 1, 0, "2405"],
		],
		cross: [320, 1300, 10000],
		outer: [765, 1096, 470],
		vb: 250,
		fb: 32,
		ports: [3, FOUR_INCHES],
		t: 25,
		watts: 120,
		own: ["ports"],
		source: SHEET("4345"),
		also: WRITTEN("speaker/4345"),
	},
	4350: {
		group: "43",
		name: "4350B",
		year: 1980,
		units: [
			["2235H", 2, 0, "2231H"],
			["2202H", 1, 45, "2202H"],
			["horn1", 1, 0, "2440 + 2311 + 2308"],
			["2405H", 1, 0, "2405"],
		],
		cross: [250, 1100, 9000],
		outer: [1210, 890, 510],
		vb: 265,
		fb: 25,
		ports: [6, 6.5],
		t: 19,
		watts: 200,
		split: true,
		own: ["ports"],
		source: SHEET("4350b"),
	},
	4355: {
		group: "43",
		name: "4355",
		year: 1981,
		units: [
			["2235H", 2, 0, "2235H"],
			["2202H", 1, 48, "2202H"],
			["horn1", 1, 0, "2441 + 2311 + 2308"],
			["2405H", 1, 0, "2405"],
		],
		cross: [290, 1200, 10000],
		outer: [1223, 901, 510],
		vb: 265,
		fb: 32,
		ports: [2, 17],
		t: 25,
		watts: 300,
		split: true,
		own: ["ports"],
		source: SHEET("4355"),
		also: WRITTEN("speaker/4355"),
	},
	dig: {
		group: "altec",
		maker: "ALTEC",
		name: "DIG",
		year: 1971,
		units: [["409-8D", 1, 0, "409B"]],
		outer: [370, 645, 310],
		vb: 53,
		fb: 50,
		ports: [1, 7.5],
		t: 18,
		// 16 W is for music: at 40 Hz the cone, that may go 1.5 mm, already does so with less than 2.
		watts: 2,
		own: ["vb", "fb", "ports"],
		source: "https://audio-heritage.jp/ALTEC/speaker/dig.html",
	},
	digmk2: {
		group: "altec",
		maker: "ALTEC",
		name: "DIG mkII",
		year: 1974,
		units: [["409-8D", 1, 0, "409B"]],
		outer: [372, 642, 286],
		vb: 48.5,
		fb: 50,
		ports: [1, 7.5],
		t: 18,
		watts: 2,
		own: ["vb", "fb", "ports"],
		source: "https://audio-heritage.jp/ALTEC/speaker/digmk2.html",
	},
};
/** The keys as they were written, group by group: an object puts names that are numbers first. */
const knownCabinetIds = () =>
	CABINET_GROUPS.flatMap(([group]) =>
		Object.keys(KNOWN_CABINETS)
			.filter((id) => KNOWN_CABINETS[id].group === group)
			.sort((a, b) => KNOWN_CABINETS[a].year - KNOWN_CABINETS[b].year),
	);

const makerOf = ({ maker = "JBL" }) => maker;
const builtUnit = (by, name) =>
	Object.hasOwn(EXAMPLE_UNITS, name)
		? exampleUnit(name)
		: catalogUnit(
				UNIT_CATALOG.find((unit) => unit.maker === by && unit.name === name),
				name,
			);

/**
 * The cabinet as a design: as wide and high outside as the real one, and as deep as its volume then needs. A horn's cabinet has corners
 * that are no part of the horn, so its depth is the real one's too.
 */
function knownDesign(id) {
	const cabinet = KNOWN_CABINETS[id];
	const { name, units, cross = [], outer, vb, fb, ports, line, t, watts, split } = cabinet;
	// In a passive four-way the filters of neighbours load the amplifier together: a gentle one at the bottom keeps them above
	// what an amplifier for 4 Ω bears. Below its crossover a horn's driver needs the steeper one.
	const orders = cross.length === 3 && !split ? [1, 3, 2] : [2, 2, 2];
	const [wide, high, deep] = outer;
	return matched(
		cleanDesign({
			model: id,
			name: `${makerOf(cabinet)} ${name}`,
			units: units.map(([unit]) => builtUnit(makerOf(cabinet), unit)),
			ways: units.map(([unit, count, vol], i) => ({ unit, count, vol, zobel: cross.length > 0 && i < 2 })),
			cross: cross.map((f, i) => ({ f, kind: "bw", order: orders[i] })),
			box: line
				? { type: "scoop", line: { ...line, shape: "exp" } }
				: { type: "vented", vb, fb, port: { shape: "round", n: ports[0], d: ports[1] } },
			cab: {
				shape: "free",
				w: wide - 2 * t,
				h: high - 2 * t,
				d: line ? deep - 2 * t : 0,
				t,
				brace: 1,
				wood: "particle",
			},
			net: { kind: split ? "active" : "passive", watts, amp: units[0][1] > 1 ? 2 : 4 },
		}),
	);
}

const OWN_WORDS = {
	vb: "容積（外側の寸法から）",
	fb: "共振",
	ports: "ポートの数と太さ",
	horn: "ホーンの寸法",
};
const STAND_INS = { horn1: "1インチドライバーとホーンの例", dome1: "ドームツイーターの例" };
/** JBL gives the length of the horns for the stage, in feet; that of the older ones is worked out here. */
const isLengthKnown = (id) => KNOWN_CABINETS[id].group === "stage";
/** Whether a design began as one of them. */
const isKnown = (design) => Object.hasOwn(KNOWN_CABINETS, design?.model || "-");
/** What the cabinet was, what of it JBL published and what was worked out here: [title, text]. */
function cabinetFacts(id) {
	const maker = makerOf(KNOWN_CABINETS[id]);
	const { name, year, units, cross, outer, vb, fb, line, own, source, also } = KNOWN_CABINETS[id];
	const [w, h, d] = outer;
	const known = [
		`外側 ${measureText({ w, h, d })}`,
		vb && !own.includes("vb") && `容積 ${literText(vb)}`,
		fb && !own.includes("fb") && `共振 ${hzText(fb)}`,
		line && isLengthKnown(id) ? `ホーンの長さ ${meterText(line.len)}` : "",
		cross && `クロスオーバー ${cross.map(hzText).join("、")}`,
	].filter(Boolean);
	const others = units.filter(([played, , , was]) => played !== was);
	return [
		["もとの箱", `${maker} ${name}（${year}年）`],
		["公表された値", known.join("、")],
		["このスタジオが求めた値", own.map((key) => OWN_WORDS[key]).join("、")],
		...(others.length
			? [
					[
						"当時のユニットと、代わりのもの",
						others.map(([played, , , was]) => `${was} → ${STAND_INS[played] ?? played}`).join("、"),
					],
				]
			: []),
		["出典", [source, also].filter(Boolean).join(" ")],
	];
}
/** In the design sheet and beside the results: where a design began. */
const KNOWN_LINE =
	"メーカーの図面の写しではありません。板の組み方、補強、ネットワークは、このスタジオのものです。バスレフの奥行きは容積から決めるので、本物と違うことがあります。";

const knownPanel = (id) =>
	spkGroup(
		"もとの箱",
		el(
			"dl",
			{ className: "spkfacts" },
			...cabinetFacts(id)
				.filter(([title]) => title !== "出典")
				.flatMap(([title, text]) => [el("dt", { textContent: title }), el("dd", { textContent: text })]),
		),
		el("p", { className: "spknote", textContent: KNOWN_LINE }),
		...[KNOWN_CABINETS[id].source, KNOWN_CABINETS[id].also].filter(Boolean).map(sourceLine),
	);

/** The start of a design from a known cabinet, in the window for a new one. */
function knownStart(close) {
	const summary = (id) => {
		const { units, vb, fb, line } = KNOWN_CABINETS[id];
		const ways = units.length > 1 ? `${units.length} ウェイ` : "";
		const length = line && meterText(line.len);
		const bass = line
			? isLengthKnown(id)
				? `ホーン ${length}`
				: `ホーン 約 ${line.len.toFixed(1)} m`
			: `${literText(vb)}、${hzText(fb)}`;
		const { cm } = UNIT_CATALOG.find(
			({ maker, name }) => maker === makerOf(KNOWN_CABINETS[id]) && name === units[0][0],
		);
		return [`${cm} cm${units[0][1] > 1 ? ` ×${units[0][1]}` : ""}`, ways, bass].filter(Boolean).join("、");
	};
	return [
		el("h3", { textContent: "JBL と ALTEC の箱で始める" }),
		...CABINET_GROUPS.flatMap(([group, title]) => [
			el("h4", { textContent: title }),
			el(
				"div",
				{ className: "spkstart known" },
				...knownCabinetIds()
					.filter((id) => KNOWN_CABINETS[id].group === group)
					.map((id) => {
						const { name, year } = KNOWN_CABINETS[id];
						const button = el(
							"button",
							{
								onclick: () => {
									close();
									openDesign(null, `known/${id}`);
								},
							},
							el("b", { textContent: name }),
							el("small", { textContent: `${year}年` }),
							el("small", { textContent: summary(id) }),
						);
						button.dataset.spk = `start-known-${id}`;
						return button;
					}),
			),
		]),
		el("p", {
			className: "spknote",
			textContent: `外形などの数値は、JBL の仕様書か、audio-heritage.jp が書き写したカタログから。公表のない値は計算で求め、「結果」に分けて書きます。${KNOWN_LINE}`,
		}),
	];
}
