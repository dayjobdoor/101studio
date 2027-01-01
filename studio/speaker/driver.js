// A loudspeaker unit by its Thiele/Small parameters, in the units data sheets use: what follows from the entered figures,
// where they contradict each other, reading them from a data sheet's text, and measured curves (FRD, ZMA).

/** Every figure of a unit: how it is measured in SI (`si` times the entered value) and the range that can be meant. */
const UNIT_FIGURES = {
	fs: { unit: "Hz", si: 1, low: 5, high: 20_000 },
	qts: { unit: "", si: 1, low: 0.05, high: 5 },
	qes: { unit: "", si: 1, low: 0.05, high: 10 },
	qms: { unit: "", si: 1, low: 0.2, high: 50 },
	vas: { unit: "L", si: 1e-3, low: 0.001, high: 5000 },
	sd: { unit: "cm²", si: 1e-4, low: 1, high: 5000 },
	xmax: { unit: "mm", si: 1e-3, low: 0.01, high: 100 },
	re: { unit: "Ω", si: 1, low: 0.2, high: 100 },
	le: { unit: "mH", si: 1e-3, low: 0, high: 30 },
	bl: { unit: "T·m", si: 1, low: 0.2, high: 100 },
	mms: { unit: "g", si: 1e-3, low: 0.02, high: 3000 },
	cms: { unit: "mm/N", si: 1e-3, low: 0.0005, high: 20 },
	spl: { unit: "dB", si: 1, low: 60, high: 125 },
	pe: { unit: "W", si: 1, low: 0.5, high: 10000 },
	z: { unit: "Ω", si: 1, low: 1, high: 64 },
	size: { unit: "inch", si: 0.0254, low: 0.3, high: 40 },
	fhi: { unit: "Hz", si: 1, low: 50, high: 60000 },
	vd: { unit: "L", si: 1e-3, low: 0, high: 100 },
};

/** The level at 1 m into half a room, for `volts` on a unit of these values (SI), where neither mass nor coil matters yet. */
function midbandLevel({ bl, sd, re, mms }, volts = 2.83) {
	return inDecibels((AIR_DENSITY * sd * bl * volts) / (2 * Math.PI * re * mms) / HEARING_THRESHOLD);
}

/** How a figure follows from others, all in SI. Of several ways the first whose figures are known is taken. */
const FIGURE_RULES = [
	["qts", ["qes", "qms"], ({ qes, qms }) => (qes * qms) / (qes + qms)],
	["qes", ["qts", "qms"], ({ qts, qms }) => (qms > qts ? (qts * qms) / (qms - qts) : NaN)],
	["qms", ["qts", "qes"], ({ qts, qes }) => (qes > qts ? (qts * qes) / (qes - qts) : NaN)],
	["cms", ["vas", "sd"], ({ vas, sd }) => vas / (AIR_DENSITY * SOUND_SPEED ** 2 * sd * sd)],
	["cms", ["fs", "mms"], ({ fs, mms }) => 1 / ((2 * Math.PI * fs) ** 2 * mms)],
	["vas", ["cms", "sd"], ({ cms, sd }) => AIR_DENSITY * SOUND_SPEED ** 2 * sd * sd * cms],
	["sd", ["vas", "cms"], ({ vas, cms }) => Math.sqrt(vas / cms / (AIR_DENSITY * SOUND_SPEED ** 2))],
	["mms", ["fs", "cms"], ({ fs, cms }) => 1 / ((2 * Math.PI * fs) ** 2 * cms)],
	["fs", ["mms", "cms"], ({ mms, cms }) => 1 / (2 * Math.PI * Math.sqrt(mms * cms))],
	["bl", ["fs", "mms", "re", "qes"], ({ fs, mms, re, qes }) => Math.sqrt((2 * Math.PI * fs * mms * re) / qes)],
	["qes", ["fs", "mms", "re", "bl"], ({ fs, mms, re, bl }) => (2 * Math.PI * fs * mms * re) / (bl * bl)],
	["re", ["fs", "mms", "bl", "qes"], ({ fs, mms, bl, qes }) => (qes * bl * bl) / (2 * Math.PI * fs * mms)],
	["spl", ["bl", "sd", "re", "mms"], (values) => midbandLevel(values)],
];
/** A coil measures about this much of its name. */
const COIL_SHARE = 0.8;
/** The mechanical Q taken for a unit that names only its whole one, as old catalogs do. Twice or half of it moves Qes by a tenth. */
const USUAL_QMS = 5;
/** Guesses for what nothing else tells: a cone moves over about 0.85 of its frame. */
const FIGURE_GUESSES = [
	["sd", ["size"], ({ size }) => (Math.PI / 4) * (0.85 * size) ** 2],
	["re", ["z"], ({ z }) => COIL_SHARE * z],
	["qms", ["qts"], ({ qts }) => (qts < USUAL_QMS * 0.8 ? USUAL_QMS : NaN)],
	// The nearest name by ratio. Each is twice the one before, so its reach ends √2 above its own coil: 8 Ω at 9.05 Ω.
	["z", ["re"], ({ re }) => [4, 8, 16, 32].find((ohms) => ohms * COIL_SHARE * Math.SQRT2 >= re) ?? Math.round(re)],
];
/** The figures compared with what the others say, and how far they may be apart: as a share, or for `spl` in dB. */
const FIGURE_CHECKS = [
	["qts", ["qes", "qms"], 0.06],
	["vas", ["cms", "sd"], 0.12],
	["fs", ["mms", "cms"], 0.08],
	["bl", ["fs", "mms", "re", "qes"], 0.1],
	["spl", ["bl", "sd", "re", "mms"], 3],
];

/**
 * All figures of a unit from the entered ones (in the units of `UNIT_FIGURES`).
 * Answers `values` in the same units, `si`, `source` of each ("entered", "computed", "guessed"), `problems`
 * [{key, entered, expected, from}], which figures a cabinet still needs (`missing`), and whether none is (`complete`).
 */
function solveUnit(entered = {}) {
	const si = {};
	const source = {};
	const problems = [];
	for (const [key, { si: factor, low, high }] of Object.entries(UNIT_FIGURES)) {
		const value = entered[key];
		if (value == null || value === "" || !Number.isFinite(+value)) continue;
		if (+value < low || +value > high) {
			problems.push({ key, entered: +value, range: [low, high] });
			continue;
		}
		si[key] = +value * factor;
		source[key] = "entered";
	}
	const fill = (rules, name) => {
		for (const [key, needs, rule] of rules) {
			if (si[key] !== undefined || needs.some((need) => si[need] === undefined)) continue;
			const value = rule(si);
			if (!Number.isFinite(value) || value <= 0) continue;
			si[key] = value;
			// What rests on a guess is one.
			source[key] = needs.some((need) => source[need] === "guessed") ? "guessed" : name;
			return true;
		}
		return false;
	};
	while (fill(FIGURE_RULES, "computed") || fill(FIGURE_GUESSES, "guessed"));
	for (const [key, needs, tolerance] of FIGURE_CHECKS) {
		if (source[key] !== "entered" || needs.some((need) => si[need] === undefined)) continue;
		const rule = FIGURE_RULES.find(([target, from]) => target === key && from.join() === needs.join())[2];
		const expected = rule(si);
		const apart = key === "spl" ? Math.abs(expected - si[key]) : Math.abs(expected / si[key] - 1);
		// A guessed figure can't accuse an entered one.
		if (apart > tolerance && needs.every((need) => source[need] !== "guessed"))
			problems.push({
				key,
				entered: si[key] / UNIT_FIGURES[key].si,
				expected: expected / UNIT_FIGURES[key].si,
				from: needs,
			});
	}
	if (source.qts === "entered" && source.qes === "entered" && entered.qms == null && si.qes <= si.qts)
		problems.push({ key: "qes", entered: si.qes, above: si.qts });
	const values = Object.fromEntries(Object.entries(si).map(([key, value]) => [key, value / UNIT_FIGURES[key].si]));
	const missing = ["fs", "qes", "qms", "vas", "sd", "re"].filter((key) => si[key] === undefined);
	const complete = !missing.length;
	const efficiency = complete ? ((4 * Math.PI ** 2) / SOUND_SPEED ** 3) * ((si.fs ** 3 * si.vas) / si.qes) : null;
	return { values, si, source, problems, missing, complete, efficiency, ebp: si.fs && si.qes ? si.fs / si.qes : null };
}

/**
 * The unit (or several alike in one cabinet) as one motor, one mass and one spring. Built from Fs, Q, Vas, Sd and Re, so that
 * the cabinet comes out as the usual formulas say even where Mms or BL of the data sheet are a little off.
 */
function motorOf(si, count = 1, wire = "parallel") {
	const cms = si.vas / (AIR_DENSITY * SOUND_SPEED ** 2 * si.sd * si.sd);
	const ws = 2 * Math.PI * si.fs;
	const mms = 1 / (ws * ws * cms);
	const inLine = seriesCount(count, wire);
	const beside = count / inLine;
	return {
		count,
		sd: si.sd * count,
		cms: cms / count,
		mms: mms * count,
		rms: ((ws * mms) / si.qms) * count,
		bl: Math.sqrt((ws * mms * si.re) / si.qes) * inLine,
		re: (si.re * inLine) / beside,
		le: ((si.le ?? 0) * inLine) / beside,
		xmax: si.xmax ?? null,
		z: ((si.z ?? si.re) * inLine) / beside,
		pe: si.pe ? si.pe * count : null,
		fs: si.fs,
		qts: (si.qes * si.qms) / (si.qes + si.qms),
		qes: si.qes,
		qms: si.qms,
		vas: si.vas * count,
	};
}
/** Whether so many units can be wired two and two in series. */
const canMix = (count) => count >= 4 && count % 2 === 0;
/** How many of `count` units follow one another: all in series, none, or half of them ("mixed", from four on). */
function seriesCount(count, wire) {
	return wire === "series" ? count : wire === "mixed" && canMix(count) ? 2 : 1;
}

// MARK: a data sheet's text

const SHEET_LABELS = [
	// Figures that only look like the unit's own: taken first, and left out.
	[
		"other",
		/\bmin(?:imum|\.)? impedance\b|\bimpedance min(?:imum)?\b|\b(?:voice coil|magnet|bolt circle) (?:diameter|size)\b|\bx\s?lim\b|\bmax(?:imum|\.)? input\b|\bpower compression\b|\bpeak\b|\b(?:continuous |continous )?music\b|\bprogram(?:me)?\b|最[低小]インピーダンス|ボイスコイル(?:口|直)?径|マグネット(?:重量|質量)|総(?:重量|質量)|総磁束|磁束密度|最大入力/,
	],
	["cut", /\bbaffle (?:hole|cut-?out)(?: diameters?)?\b|バッフル(?:開口|穴)(?:寸法|径)?|取付穴径/],
	["outer", /\boverall diameter\b|外径/],
	["radius", /\b(?:equivalent|effective) (?:diaphragm|piston) radius\b|(?:実効|有効)振動半径/],
	["piston", /\beffective piston diameter\b/],
	["qts", /\bq\s?ts\b|\bq\s?[0o]\b|\btotal q\b|総合\s?q/],
	["qes", /\bq\s?es\b|\belectrical q\b|電気(?:系|的)?\s?q/],
	["qms", /\bq\s?ms\b|\bmechanical q\b|機械(?:系|的)?\s?q/],
	["vas", /\bv\s?as\b|\bequivalent (?:air )?volume\b|\bcompliance equivalent volume\b|等価(?:空気)?容積/],
	[
		"sd",
		/\bs\s?d\b|\b(?:effective )?(?:piston|cone|radiating|diaphragm) area\b|(?:有効)?振動(?:板)?面積|振動板(?:有効)?面積/,
	],
	["xmax", /\bx\s?-?max\b|\bmax(?:imum|\.)? linear excursion\b|\blinear excursion\b|最大(?:線形|直線)?(?:振幅|変位)/],
	["re", /\br\s?e\b|\bd\.?c\.? resistance\b|\brdc\b|\bdcr\b|直流抵抗/],
	["le", /\bl\s?e\b|\bvoice coil inductance\b|\binductance\b|インダクタンス/],
	["bl", /\bb\s?[x×·.*]?\s?l\b|\bforce factor\b|\bmotor strength\b|力係数/],
	["mms", /\bm\s?m[sd]\b|\bm[0o]\b|\bmoving mass\b|\bm\s?ms\b|(?:等価|実効)?(?:振動系)?(?:等価)?質量/],
	["cms", /\bc\s?ms\b|\b(?:mechanical |suspension )compliance\b|コンプライアンス/],
	["spl", /\bspl\b|\bsensitivity\b|\befficiency\b|出力音圧(?:レベル)?|能率|感度/],
	[
		"pe",
		/\bp\s?e\b|\brated input\b|\bnbr\b|\b(?:rated |nominal |continuous |aes )?power(?: handling| rating| capacity)?\b|\brms power\b|(?:定格|許容)入力|耐入力/,
	],
	["z", /\b(?:nominal |rated )?impedance\b|\bznom\b|(?:公称|定格)?インピーダンス/],
	["size", /\b(?:nominal )?(?:diameter|size)\b|口径/],
	["range", /\b(?:usable )?frequency (?:range|response)\b|\bresponse\b|(?:再生)?周波数(?:帯域|特性)/],
	["fs", /\bf\s?[s0o]\b|\bresonan(?:ce|t)(?: frequency)?\b|\bfree air resonance\b|(?:最低)?共振周波数/],
];
/** What a unit's sign turns a number into, for the figure it stands behind: the units of `UNIT_FIGURES`. */
const SHEET_UNITS = {
	fs: { hz: 1, khz: 1000 },
	range: { hz: 1, khz: 1000 },
	vas: {
		l: 1,
		lt: 1,
		ltr: 1,
		ltrs: 1,
		lit: 1,
		liter: 1,
		liters: 1,
		litre: 1,
		litres: 1,
		dm3: 1,
		m3: 1000,
		ft3: 28.3168,
		"cu.ft": 28.3168,
		"cu ft": 28.3168,
		cuft: 28.3168,
		"cu.ft.": 28.3168,
		"cubic feet": 28.3168,
		in3: 0.0163871,
		cm3: 0.001,
	},
	sd: { cm2: 1, "sq.cm": 1, "sq cm": 1, m2: 1e4, mm2: 0.01, in2: 6.4516, "sq.in": 6.4516, "sq in": 6.4516 },
	xmax: { mm: 1, cm: 10, in: 25.4, inch: 25.4, inches: 25.4, '"': 25.4 },
	// Some PDFs set Ω as a W of a symbol font.
	re: { ohm: 1, ohms: 1, ω: 1, w: 1 },
	z: { ohm: 1, ohms: 1, ω: 1, w: 1 },
	le: { mh: 1, µh: 0.001, uh: 0.001, h: 1000 },
	bl: { t·m: 1, tm: 1, "t.m": 1, "t m": 1, "t*m": 1, "n/a": 1, "wb/m": 1, "t-m": 1 },
	mms: { g: 1, gr: 1, gm: 1, grams: 1, gram: 1, kg: 1000, oz: 28.3495 },
	cms: { "mm/n": 1, "µm/n": 0.001, "um/n": 0.001, "m/n": 1000, "cm/n": 10 },
	spl: { db: 1, "db spl": 1 },
	pe: { w: 1, watt: 1, watts: 1, kw: 1000, wrms: 1 },
	size: { in: 1, inch: 1, inches: 1, '"': 1, mm: 1 / 25.4, cm: 1 / 2.54 },
	cut: { mm: 1, cm: 10, in: 25.4, inch: 25.4 },
	outer: { mm: 1, cm: 10, in: 25.4, inch: 25.4 },
	radius: { mm: 1, cm: 10 },
	piston: { mm: 1, cm: 10 },
	qts: {},
	qes: {},
	qms: {},
	other: {},
};
const SHEET_UNIT_SIGNS = [...new Set(Object.values(SHEET_UNITS).flatMap(Object.keys))].sort(
	(a, b) => b.length - a.length,
);

/** What a sheet tells besides the figures of `UNIT_FIGURES`, in mm. */
const SHEET_EXTRAS = { cut: [20, 1200], outer: [20, 1200], radius: [5, 500], piston: [10, 1000] };

/** "0,38", "0,385", "1,200" and "1.2e-4" as the number they mean: no thousands begin with a 0. */
function sheetNumber(text) {
	if (/^[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(text)) return +text.replaceAll(",", "");
	return +text.replace(",", ".");
}

/** Reads Thiele/Small figures from a data sheet's text: {figures, fit: {cut, outer} in mm where it says so, read: how many figures, several}. */
function parseDataSheet(text) {
	const figures = {};
	const extras = {};
	let onOneWatt = false;
	const clean = String(text)
		.slice(0, 60_000)
		.replace(/℧/g, "ohm")
		.normalize("NFKC")
		.toLowerCase()
		.replace(/インチ/g, " inch")
		.replace(/[φ□ø⌀]/g, " ")
		// At which tone or over which band a figure was measured is no figure.
		.replace(/@\s*[\d.,]+\s?k?hz/g, " ")
		.replace(/\b(?:averaged |swept )?(?:from|between) [\d.,]+ (?:to|and|-) [\d.,]+ ?k?hz/g, " ")
		.replace(/\d+ ?% (?:thd|distortion)/g, " ")
		// The dots that lead from a name to its value.
		.replace(/(?:\.\s?){4,}/g, " : ")
		.replace(/μ/g, "µ")
		.replace(/[−–—]/g, "-")
		.replace(/²|\^2/g, "2")
		.replace(/³|\^3/g, "3")
		.replace(/(\d)\s*[x×]\s*10\s*\^?\s*(-?\d+)/g, "$1e$2");
	const pending = [];
	let before = "";
	// The table comes before the praise above it, where a magnet's or a frame's measure may stand beside a figure's name.
	const table = clean.search(/主な仕様|electrical parameters|thiele.{0,3}small|(?:^|\n)\s*specifications?\b/);
	const ordered = table > 0 ? `${clean.slice(table)}\n${clean.slice(0, table)}` : clean;
	for (const row of ordered.split(/[\r\n;|]+/)) {
		let line = row.slice(0, 2_000);
		// The level's name and its "dB/W" may stand on two rows, as cells of a table do.
		const level = `${before} ${line}`;
		if (
			/\b1\s?w\b|1\s?w\s?\/\s?1?\s?m|db\s?\/\s?w\b/.test(level) &&
			!/2\.83/.test(level) &&
			/spl|sensitiv|efficien|音圧|能率|感度/.test(level)
		)
			onOneWatt = true;
		before = line;
		line = line
			.replace(
				/(?<![\d.])[(@[]?\s*(?<![\d.])(?:2\.83\s?v(?:rms)?|1\s?w(?:att)?)\s*(?:[/,@ ]\s*1\s?m(?:eter)?)?\s*[)\]]?/g,
				" ",
			)
			.replace(/[(@/]\s*1\s?m\b\s*\)?/g, " ")
			// "x (y)" after a value repeats it in another unit; a bracket with a lone unit names the unit; others are notes.
			.replace(/[([]([^)\]]*)[)\]]/g, (_, inside) =>
				SHEET_UNIT_SIGNS.includes(inside.trim()) ? ` ${inside.trim()} ` : " ",
			);
		const tokens = [];
		for (const [key, label] of SHEET_LABELS)
			for (const match of line.matchAll(new RegExp(label.source, "g")))
				if (!tokens.some((one) => match.index < one.end && match.index + match[0].length > one.at))
					tokens.push({ at: match.index, end: match.index + match[0].length, key });
		for (const match of line.matchAll(/(?<![a-z\d.])(?:\d|\.\d)[\d.,]*(?:e-?\d+)?/g)) {
			if (tokens.some((one) => match.index < one.end && match.index + match[0].length > one.at)) continue;
			const value = sheetNumber(match[0].replace(/[.,]$/, ""));
			if (!Number.isFinite(value)) continue;
			const after = line.slice(match.index + match[0].length).trimStart();
			const sign = SHEET_UNIT_SIGNS.find(
				(one) => after.startsWith(one) && !/^[a-z\d]/.test(after.slice(one.length)),
			);
			tokens.push({ at: match.index, end: match.index + match[0].length, value, sign });
			// A row of a data sheet has a dozen; one with hundreds is something else, and slow to go through.
			if (tokens.length > 300) break;
		}
		tokens.sort((a, b) => a.at - b.at);
		if (tokens.some((one) => one.key)) pending.length = 0;
		for (const [i, token] of tokens.entries()) {
			if (token.key) {
				const next = tokens[i + 1]?.at ?? line.length;
				const between = line
					.slice(token.end, next)
					.trim()
					.replace(/^[:=,/.\s-]+|[:=,/\s-]+$/g, "");
				pending.push({ key: token.key, sign: SHEET_UNIT_SIGNS.find((one) => between.split(/\s+/).includes(one)) });
				continue;
			}
			const wanted = pending[0];
			if (!wanted) continue;
			if (wanted.key === "other") {
				pending.shift();
				continue;
			}
			const factor =
				SHEET_UNITS[wanted.key][token.sign] ?? (token.sign ? null : (SHEET_UNITS[wanted.key][wanted.sign] ?? 1));
			if (factor === null) continue;
			// "口径", "size" and "入力" stand in many a sentence: only a number with its unit is one.
			if ((wanted.key === "size" || wanted.key === "pe") && !token.sign && !wanted.sign) {
				pending.shift();
				continue;
			}
			if (wanted.key === "range") {
				// "40 - 2500 Hz": the sign behind the second number is meant for both. Without such a pair it is no range.
				const second = tokens[i + 1];
				pending.shift();
				const high = second?.sign ? second.value * SHEET_UNITS.range[second.sign] : Number.NaN;
				const low = token.value * (SHEET_UNITS.range[token.sign ?? second?.sign] ?? 1);
				if (!(high > low * 1.5 && high >= UNIT_FIGURES.fhi.low && high <= UNIT_FIGURES.fhi.high)) continue;
				figures.fhi ??= high;
				tokens[i + 1] = { at: second.at, end: second.end, value: undefined };
				continue;
			}
			if (token.value === undefined) continue;
			const value = +(token.value * factor).toPrecision(6);
			const extra = SHEET_EXTRAS[wanted.key];
			const [low, high] = extra ?? [UNIT_FIGURES[wanted.key].low, UNIT_FIGURES[wanted.key].high];
			if (value >= low && value <= high) (extra ? extras : figures)[wanted.key] ??= value;
			pending.shift();
		}
		// A label alone waits for the number on the next line, as text copied from a table has it.
		if (tokens.some((one) => one.value !== undefined)) pending.length = 0;
	}
	if (onOneWatt && figures.spl && figures.z && figures.z !== 8)
		figures.spl = +(figures.spl + 10 * Math.log10(8 / figures.z)).toFixed(1);
	// "fs to 20 kHz": from the unit's own resonance up.
	const top = /\bf[s0o] ?(?:to|~|〜|-) ?([\d.]+) ?(k?)hz/.exec(clean);
	if (top) figures.fhi = +top[1] * (top[2] ? 1000 : 1);
	const across = extras.radius ? extras.radius * 2 : extras.piston;
	if (figures.sd === undefined && across) figures.sd = +((Math.PI / 4) * (across / 10) ** 2).toPrecision(4);
	const { cut, outer } = extras;
	/** One sheet for several versions, "2.5 ohms (G), 5.0 ohms (H)": only the first of each was read. */
	const several = /\d[^()\n]{0,12}\([a-z]\)[,;\s]{1,3}\d[^()\n]{0,12}\([a-z]\)/.test(clean);
	return {
		figures,
		several,
		fit: { ...(cut ? { cut } : {}), ...(outer ? { outer } : {}) },
		read: Object.keys(figures).length,
	};
}

// MARK: measured curves

/** At most this many points of a measured curve are kept: enough for a 24th of an octave from 20 Hz to 20 kHz. */
const MEASURED_POINTS = 240;

/** An FRD (Hz, dB, degrees) or ZMA (Hz, ohms, degrees) file: {f, v, p} with p null without a phase. Throws when it is none. */
function parseMeasured(text) {
	const rows = [];
	for (const raw of String(text).slice(0, 5_000_000).split(/\r?\n/)) {
		const line = raw.trim();
		if (!/^[-+.\d]/.test(line)) continue;
		// With semicolons, tabs or spaces alone between, a comma is a decimal point.
		const parts =
			/[;\t]|\d\s+[-+.\d]/.test(line) && /\d,\d/.test(line)
				? line.replaceAll(",", ".").split(/[;\t\s]+/)
				: line.split(/[,;\s]+/);
		const [f, v, p] = parts.map(Number);
		if (f >= 1 && f <= 100_000 && Number.isFinite(v)) rows.push([f, v, Number.isFinite(p) ? p : null]);
	}
	rows.sort((a, b) => a[0] - b[0]);
	const clean = rows.filter(([f], i) => !i || f > rows[i - 1][0]);
	if (clean.length < 5) throw new Error("few points");
	const withPhase = clean.every(([, , p]) => p !== null) && clean.some(([, , p]) => p !== 0);
	const f = clean.map((row) => row[0]);
	const v = clean.map((row) => row[1]);
	const p = withPhase ? unwrapped(clean.map((row) => (row[2] * Math.PI) / 180)) : null;
	const low = Math.max(5, f[0]);
	const high = Math.min(40_000, f.at(-1));
	const count = Math.min(MEASURED_POINTS, clean.length);
	const grid = frequencyGrid(low, high, count);
	return {
		f: grid.map((x) => +x.toPrecision(5)),
		v: grid.map((x) => +readCurve(f, v, x).toFixed(2)),
		p: p && grid.map((x) => +((readCurve(f, p, x) * 180) / Math.PI).toFixed(1)),
	};
}

/** Lines of an FRD or ZMA file. */
function measuredText(freqs, curve, note) {
	const angles = anglesOf(curve.map((value) => value.at));
	return [
		`* ${note}`,
		...freqs.map((f, i) => {
			const degrees = (((((angles[i] * 180) / Math.PI + 180) % 360) + 360) % 360) - 180;
			return `${f.toFixed(3)}\t${curve[i].level.toFixed(3)}\t${degrees.toFixed(2)}`;
		}),
	].join("\n");
}
