// Crossovers: the filters' shapes, the parts of a passive one, and what it really does with a loudspeaker instead of a
// resistor behind it. The ladder is solved with the unit's own complex impedance at every frequency.
//
// An element is {id, at: "line" (in the way of the current) or "across" (to the return), joined: "row" or "beside" (how its
// parts hang together), parts: [{k: "L", "C" or "R", v in H, F or Ω, r: the wire's own resistance}]}.

/** Which orders each shape of filter has. */
const FILTER_ORDERS = { lr: [2, 4], bw: [1, 2, 3, 4], be: [2, 3, 4] };

const timesPolynomial = (a, b) => {
	const out = new Array(a.length + b.length - 1).fill(0);
	for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) out[i + j] += a[i] * b[j];
	return out;
};
/** A polynomial (rising powers) at s = jw. */
const polynomialAt = (coefficients, w) => {
	let value = [0, 0];
	for (let i = coefficients.length - 1; i >= 0; i--) value = cAdd(cMul(value, [0, w]), [coefficients[i], 0]);
	return value;
};

/** The denominator of the low pass, for a corner at 1 rad/s: -3 dB there, -6 dB for Linkwitz-Riley. */
function filterPolynomial(kind, order) {
	if (kind === "lr") {
		const half = filterPolynomial("bw", order / 2);
		return timesPolynomial(half, half);
	}
	if (kind === "bw") {
		let out = order % 2 ? [1, 1] : [1];
		for (let i = 0; i < Math.floor(order / 2); i++)
			out = timesPolynomial(out, [1, 2 * Math.sin(((2 * i + 1) * Math.PI) / (2 * order)), 1]);
		return out;
	}
	const bessel = { 2: [1, 1, 1 / 3], 3: [1, 1, 2 / 5, 1 / 15], 4: [1, 1, 3 / 7, 2 / 21, 1 / 105] }[order];
	let low = 0.5;
	let high = 5;
	for (let i = 0; i < 50; i++) {
		const w = (low + high) / 2;
		if (cAbs(polynomialAt(bessel, w)) < Math.SQRT2) low = w;
		else high = w;
	}
	return bessel.map((value, i) => value * low ** i);
}

/** What the ideal filter lets through at `f`: complex. */
function filterAt(kind, order, corner, high, f) {
	const w = f / corner;
	const below = polynomialAt(filterPolynomial(kind, order), high ? -1 / w : w);
	return cDiv([1, 0], below);
}

/**
 * The ladder that makes this low pass between an amplifier (no resistance) and 1 Ω, at 1 rad/s: its values from the load back
 * to the amplifier. The one nearest the amplifier is always in the line.
 */
function ladderValues(polynomial) {
	const order = polynomial.length - 1;
	// The impedance seen from the load splits into the even and the odd powers; dividing them again and again gives the parts.
	let top = polynomial.map((value, i) => (i % 2 === order % 2 ? value : 0));
	let bottom = polynomial.map((value, i) => (i % 2 === order % 2 ? 0 : value));
	const values = [];
	for (let degree = order; degree > 0; degree--) {
		const value = top[degree] / bottom[degree - 1];
		values.push(value);
		const rest = top.map((coefficient, i) => coefficient - value * (i ? bottom[i - 1] : 0));
		top = bottom;
		bottom = rest;
	}
	return values;
}

/** The ladder's elements from the amplifier to the load, for a load of `ohms`. */
function filterElements(kind, order, corner, high, ohms, name) {
	const w = 2 * Math.PI * corner;
	const values = ladderValues(filterPolynomial(kind, order));
	return values
		.map((g, i) => {
			// Counted from the load, so that the last one is next to the amplifier and in the line.
			const inLine = (values.length - 1 - i) % 2 === 0;
			const coil = inLine !== high;
			const v = high ? (inLine ? 1 / (g * ohms * w) : ohms / (g * w)) : inLine ? (g * ohms) / w : g / (ohms * w);
			return {
				id: `${name}${values.length - i}`,
				role: name,
				at: inLine ? "line" : "across",
				joined: "row",
				parts: [{ k: coil ? "L" : "C", v }],
			};
		})
		.reverse();
}

/** The two resistors that turn a load of `ohms` down by `db` and still look like `ohms`. */
function padElements(db, ohms) {
	const k = 10 ** (-Math.abs(db) / 20);
	return [
		{ id: "pad1", role: "pad", at: "line", joined: "row", parts: [{ k: "R", v: ohms * (1 - k) }] },
		{ id: "pad2", role: "pad", at: "across", joined: "row", parts: [{ k: "R", v: (ohms * k) / (1 - k) }] },
	];
}
/** The Zobel part: it takes the coil's rise out of the impedance. */
function zobelElement(re, le) {
	return {
		id: "zobel",
		role: "zobel",
		at: "across",
		joined: "row",
		parts: [
			{ k: "R", v: re },
			{ k: "C", v: le / (re * re) },
		],
	};
}
/** The part that takes the peak at the resonance out of the impedance of a unit on its own. */
function peakElement({ re, fs, qes, qms }) {
	const w = 2 * Math.PI * fs;
	return {
		id: "peak",
		role: "peak",
		at: "across",
		joined: "row",
		parts: [
			{ k: "R", v: re * (1 + qes / qms) },
			{ k: "L", v: (qes * re) / w },
			{ k: "C", v: 1 / (w * qes * re) },
		],
	};
}
/** A trap in the line that takes `db` out around `f`; `q` how narrow. */
function notchElement(f, db, q, ohms) {
	const w = 2 * Math.PI * f;
	const r = ohms * (10 ** (Math.abs(db) / 20) - 1);
	// The width counts with the load beside the trap's own resistor.
	const seen = (r * ohms) / (r + ohms);
	return {
		id: "notch",
		role: "notch",
		at: "line",
		joined: "beside",
		parts: [
			{ k: "L", v: seen / (w * q) },
			{ k: "C", v: q / (w * seen) },
			{ k: "R", v: r },
		],
	};
}
/** A coil and a resistor in the line that turn everything above the cabinet's step down by `db`, half of it at the corner. */
function stepElement(corner, db, ohms) {
	const k = 10 ** (Math.abs(db) / 20);
	const r = ohms * (k - 1);
	return {
		id: "step",
		role: "step",
		at: "line",
		joined: "beside",
		parts: [
			// The fall begins at r/L and ends at k r/L: half of the dB lie at the root of both, √k r/L (√2 r/L for 6 dB).
			{ k: "L", v: r / (2 * Math.PI * corner * Math.sqrt(k)) },
			{ k: "R", v: r },
		],
	};
}

/** What a step with ideal parts lets through. */
function stepAt({ f: corner, db }, f) {
	const root = Math.sqrt(10 ** (Math.abs(db) / 20));
	return cDiv([1, f / corner / root], [1, (f / corner) * root]);
}

const E12 = [1, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2];
const E24 = [
	1, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2, 2.2, 2.4, 2.7, 3, 3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1,
];
/** The value of a series ("E12", "E24") nearest to `value` as the ear and the ladder count: by ratio. */
function nearestValue(value, series) {
	const steps = series === "E12" ? E12 : series === "E24" ? E24 : null;
	if (!steps || !(value > 0)) return value;
	const decade = 10 ** Math.floor(Math.log10(value));
	let best = steps[0] * decade;
	for (const step of [...steps, 10])
		if (Math.abs(Math.log((step * decade) / value)) < Math.abs(Math.log(best / value))) best = step * decade;
	return +best.toPrecision(3);
}

function partImpedance({ k, v, r = 0 }, w) {
	return k === "R" ? [v, 0] : k === "L" ? [r, w * v] : [r, -1 / (w * v)];
}
function elementImpedance(element, w) {
	const each = element.parts.map((part) => partImpedance(part, w));
	return each.reduce(element.joined === "beside" ? cBeside : cAdd);
}

/**
 * A ladder of elements (amplifier first) before `load` at `f`, for 1 V: `through` the voltage at the load, `z` what the
 * amplifier sees, and with `heat` the watts each resistor (and coil's wire) takes, by "element.part".
 */
function solveLadder(elements, f, load, heat = false) {
	const w = 2 * Math.PI * f;
	const own = elements.map((element) => elementImpedance(element, w));
	let z = load;
	let through = [1, 0];
	const behind = [];
	for (let i = elements.length - 1; i >= 0; i--) {
		behind[i] = z;
		if (elements[i].at === "across") z = cBeside(z, own[i]);
		else {
			const whole = cAdd(z, own[i]);
			through = cMul(through, cDiv(z, whole));
			z = whole;
		}
	}
	if (!heat) return { through, z };
	const watts = {};
	let volts = [1, 0];
	for (const [i, element] of elements.entries()) {
		const line = element.at === "line";
		const current = cDiv(volts, line ? cAdd(own[i], behind[i]) : own[i]);
		const drop = line ? cMul(current, own[i]) : volts;
		for (const part of element.parts) {
			const ohms = part.k === "R" ? part.v : (part.r ?? 0);
			if (!ohms) continue;
			const flow = element.joined === "beside" ? cDiv(drop, partImpedance(part, w)) : current;
			watts[`${element.id}.${part.k}`] = cAbs(flow) ** 2 * ohms;
		}
		if (line) volts = cMul(current, behind[i]);
	}
	return { through, z, watts };
}

/** What a filter with ideal parts of a way lets through: {hp, lp: {kind, order, f}, step: {f, db}}, `gain` in dB. */
function idealWay(way, f) {
	let value = [10 ** ((way.gain ?? 0) / 20), 0];
	if (way.hp) value = cMul(value, filterAt(way.hp.kind, way.hp.order, way.hp.f, true, f));
	if (way.lp) value = cMul(value, filterAt(way.lp.kind, way.lp.order, way.lp.f, false, f));
	if (way.step) value = cMul(value, stepAt(way.step, f));
	return value;
}

/** Solves the small set of equations `rows`·x = `right` by elimination. */
function solveEquations(rows, right) {
	const m = rows.map((row, i) => [...row, right[i]]);
	for (let i = 0; i < m.length; i++) {
		let pivot = i;
		for (let j = i + 1; j < m.length; j++) if (Math.abs(m[j][i]) > Math.abs(m[pivot][i])) pivot = j;
		[m[i], m[pivot]] = [m[pivot], m[i]];
		for (let j = 0; j < m.length; j++) {
			if (j === i) continue;
			const share = m[j][i] / m[i][i];
			for (let k = i; k <= m.length; k++) m[j][k] -= share * m[i][k];
		}
	}
	return m.map((row, i) => row[m.length] / row[i]);
}

/**
 * Moves the coils and capacitors of a ladder until it does into the real `load` (a function of f) what the ideal filter does
 * into a resistor: least squares over the frequencies around the crossover, after Levenberg and Marquardt. A step before the
 * filter is fitted with it: its resistor stands between the amplifier and the filter, which the textbook wants there without any.
 */
function fitLadder(elements, way, load) {
	const lowest = Math.min(way.hp?.f ?? way.lp.f, way.step?.f ?? Infinity);
	const freqs = frequencyGrid(
		Math.max(20, lowest / 5),
		Math.min(20_000, (way.lp?.f ?? way.hp.f) * 5),
		way.step ? 60 : 40,
	);
	const loads = freqs.map(load);
	const wanted = freqs.map((f) => inDecibels(cAbs(idealWay(way, f))));
	const parts = elements.filter((one) => ["hp", "lp", "step"].includes(one.role)).flatMap((one) => one.parts);
	const start = parts.map((part) => part.v);
	const set = (moves) => {
		for (const [i, part] of parts.entries()) part.v = start[i] * Math.exp(moves[i]);
	};
	const misses = (moves) => {
		set(moves);
		return [
			// Far down a few dB don't matter: what counts there is that it is quiet.
			...freqs.map(
				(f, i) =>
					(wanted[i] > -9 ? 1 : wanted[i] > -30 ? 0.5 : 0.1) *
					(inDecibels(cAbs(solveLadder(elements, f, loads[i]).through)) - wanted[i]),
			),
			// Held near the textbook's values, where nothing is gained by leaving them.
			...moves.map((move) => 0.4 * move),
		];
	};
	const total = (values) => values.reduce((sum, value) => sum + value * value, 0);
	let moves = parts.map(() => 0);
	let now = misses(moves);
	let damping = 1;
	for (let round = 0; round < 30 && damping < 1e6; round++) {
		const slopes = parts.map((_, i) =>
			misses(moves.map((move, j) => (i === j ? move + 1e-3 : move))).map((value, k) => (value - now[k]) / 1e-3),
		);
		const square = slopes.map((x) => slopes.map((y) => x.reduce((sum, value, k) => sum + value * y[k], 0)));
		const pull = slopes.map((x) => -x.reduce((sum, value, k) => sum + value * now[k], 0));
		let better = false;
		while (!better && damping < 1e6) {
			const step = solveEquations(
				square.map((row, i) => row.map((value, j) => (i === j ? value * (1 + damping) + 1e-9 : value))),
				pull,
			);
			// Never beyond six times or a sixth of the textbook's value: no part for sale is worth that.
			const next = moves.map((move, i) => Math.max(-1.8, Math.min(1.8, move + step[i])));
			const then = misses(next);
			better = total(then) < total(now) - 1e-6;
			if (better) [moves, now, damping] = [next, then, damping / 6];
			else damping *= 5;
		}
	}
	set(moves);
	return elements;
}

/** How much weaker the bass of a cabinet that stands free is: half of the sound goes round behind it. dB. */
const BAFFLE_STEP = 6;
/** The step of a cabinet `width` meters wide that stands free: 6 dB more above it than below, half of it at the corner. */
function baffleCorner(width) {
	return 115 / width;
}
function baffleAt(width, f) {
	const x = (Math.SQRT1_2 * f) / baffleCorner(width);
	return cDiv([0.5, x], [1, x]);
}
