// Back-loaded horns and resonance pipes, folded into a cabinet of straight ducts as Tetsuo Nagaoka built them: his rules for
// the measures, the boards that follow, and the sound by the very ducts those boards leave.
//
// The rules, as others quote his books (the drawings are nobody's but this program's):
// - minor-audio.com/bibou/speaker/backroadhorn.html: throat = cone / (5·Q0), about 0.8 of the cone in his D-55 and 1.0 in the
//   D-58; chamber in L = 10 · throat in cm² / the tone where the horn takes over; area = throat · K^(cm/10), K 1.05 to 1.1 (1.1
//   in the D-55); 2 to 3 m long.
// - kanon5d.web.fc2.com/audio, lessons 15, 19, 23 and 33: throat 0.8 to 1 of the cone for a Q0 below 0.2, 0.7 to 0.85 up to 0.3,
//   at most 0.75 above; the horn takes over near 200 Hz; m 0.7 to 1.0 a meter for 8 to 12 cm, 0.6 to 0.8 above; 1.5 to 3 m;
//   a pipe has 2 to 3 times the cone and is folded once at most, with lengths by the unit's size.
// - audifill.hatenablog.com, 2014/01/26, 2021/05/05: he advised 100 to 300 Hz, his own designs have 200 to 250; 0.8 of the cone.
// - FOSTEX's sheets of the FE108-Sol and FE103-Sol: 0.81 and 0.86 of the cone, K 1.08 and 1.12.
// Where they differ, `low` and `high` hold the range and the value lies in its middle.

/** Worked out duct by duct, with all their boards. */
const DUCTED_BOXES = ["backload", "pipe"];

function nagaokaThroat(q0) {
	const told = [Math.min(1, Math.max(0.3, 1 / (5 * q0)))];
	const [least, most] = q0 < 0.2 ? [0.8, 1] : q0 < 0.3 ? [0.7, 0.85] : [0.5, 0.75];
	const usual = 0.8;
	return {
		share: (told[0] + (least + most) / 2 + usual) / 3,
		low: Math.min(told[0], least, usual),
		high: Math.max(told[0], most, usual),
	};
}
/** Where the horn takes over from the cone, in Hz, and the chamber that makes it so. */
const HORN_CROSS = 200;
const hornChamber = (throat, cross) => (10 * throat) / cross;
const hornCross = (throat, liters) => (10 * throat) / liters;
/** The usual lengths by the unit's size in cm: [up to, horn from, to, pipe from, to] in m. */
const DUCT_LENGTHS = [
	[9, 1.5, 2.2, 1.2, 2],
	[11, 1.7, 2.5, 1.5, 2.3],
	[14, 1.8, 2.6, 1.8, 2.5],
	[18, 2, 2.7, 2, 2.7],
	[1000, 2.2, 3, 2, 2.7],
];
const meanOf = ([a, b]) => (a + b) / 2;
/** A unit's own size in cm: as named, else by its cone. */
const sizeOfUnit = ({ size, sd }) => (size ? size * 2.54 : (2 * Math.sqrt(sd / Math.PI)) / 0.8);

/** The measures his rules give for `count` units of these figures (cm², L): with their ranges. */
function nagaokaHorn(values, count = 1) {
	const { share, low, high } = nagaokaThroat(values.qts);
	const cone = values.sd * count;
	const size = sizeOfUnit(values);
	const row = DUCT_LENGTHS.find(([most]) => size <= most);
	const flare = size < 14 ? [1.07, 1.11] : [1.06, 1.1];
	const s0 = +(cone * share).toPrecision(3);
	return {
		duct: {
			s0,
			k: meanOf(flare),
			len: +meanOf(row.slice(1, 3)).toFixed(2),
			vc: +hornChamber(s0, HORN_CROSS).toPrecision(3),
		},
		ranges: {
			s0: [cone * low, cone * high],
			k: flare,
			len: row.slice(1, 3),
			vc: [hornChamber(s0, 300), hornChamber(s0, 100)],
		},
	};
}
function nagaokaPipe(values, count = 1) {
	const cone = values.sd * count;
	const row = DUCT_LENGTHS.find(([most]) => sizeOfUnit(values) <= most);
	return {
		duct: { s0: +(cone * 2.5).toPrecision(3), k: 1, len: +meanOf(row.slice(3)).toFixed(2), vc: 2, at: 0 },
		ranges: { s0: [cone * 2, cone * 3], len: row.slice(3) },
	};
}

// MARK: the cabinet

/** Four sides up to this size, in mm, come out of a board of 1820 × 910 mm: what he cut his cabinets from. */
const SIDE_LIMIT = { h: 905, d: 453 };
/** The least that is left behind a unit, and beside its frame, in mm. */
const UNIT_BEHIND = 20;
const UNIT_BESIDE = 5;
/** A duct between two corners is no shorter than this, in mm. */
const LEAST_RUN = 20;

/**
 * A horn of `columns` ducts beside each other (odd), all as wide as the inside, in mm. The chamber lies on top of the first at
 * the front; the last comes down at the back and opens below all others to the front. `upper` is how high the ducts are.
 * `x` runs from the front's inner side to the back, `y` from the inner top down.
 */
function hornFolds(duct, wide, columns, upper, cab, unit) {
	const { t } = cab;
	const front = t * (cab.front || 1);
	const areaAt = (mm) => duct.s0 * 100 * duct.k ** (mm / 100);
	const first = Math.max(8, Math.round(areaAt(0) / wide));
	// The chamber: room for the frame and the magnet, about as high as the frame, and the rest in its depth.
	const cubic = (duct.vc + unit.taken) * 1e6;
	const least = {
		h: unit.count * unit.frame + 2 * UNIT_BESIDE,
		d: Math.max(first, Math.ceil(unit.deep - front + UNIT_BEHIND)),
	};
	let deep = Math.max(least.d, Math.round(cubic / wide / (least.h * 1.25)));
	// Before the first duct lies nothing, one board, or a closed space of its own.
	if (deep - first < t / 2 && least.d <= first) deep = first;
	else if (deep - first < 2 * t + 10) deep = least.d <= first + t ? first + t : Math.max(deep, first + 2 * t + 10);
	const high = Math.max(least.h, Math.round(cubic / wide / deep));
	const depths = [first, ...Array.from({ length: columns - 1 }, () => first)];
	let gaps = [];
	let mouth = first;
	let length = 0;
	for (let round = 0; round < 14; round++) {
		gaps = depths.slice(1).map((d, i) => Math.round((d + depths[i]) / 2));
		// Along the middle of the ducts from the throat on: where each column's own middle lies.
		let at = upper - high - gaps[0] / 2;
		const middles = [];
		for (let i = 1; i < columns; i++) {
			at += depths[i - 1] / 2 + t + depths[i] / 2;
			const run = i < columns - 1 ? upper - gaps[i - 1] / 2 - gaps[i] / 2 : upper - gaps[i - 1] / 2 + t + mouth / 2;
			middles[i] = at + run / 2;
			at += run;
		}
		const inner = deep + depths.slice(1).reduce((sum, d) => sum + d + t, 0);
		length = at + inner - depths.at(-1) / 2 + front;
		for (let i = 1; i < columns; i++) depths[i] = Math.round(areaAt(middles[i]) / wide);
		mouth = Math.round(areaAt(length) / wide);
		// Depths and length that drive each other up without end are no cabinet.
		if (!(length < 50_000)) break;
	}
	return { wide, columns, upper, front, deep, high, depths, gaps, mouth, length };
}

/** The horn that is `duct.len` long: how high its ducts have to be. */
function hornOfLength(duct, wide, columns, cab, unit) {
	const at = (upper) => hornFolds(duct, wide, columns, upper, cab, unit);
	const { high, depths } = at(1000);
	let [low, top] = [high + 2 * depths[0] + 40, 4000];
	const wanted = duct.len * 1000;
	if (at(low).length < wanted)
		for (let i = 0; i < 24; i++) {
			const middle = (low + top) / 2;
			if (at(middle).length < wanted) low = middle;
			else top = middle;
		}
	return at(Math.round(low));
}
/** Whether the ducts can be built: each a way of its own between two corners, none without end. */
const goesTogether = ({ upper, high, depths, gaps, length }) =>
	length < 50_000 &&
	depths.every((d) => d > 0) &&
	upper - high - gaps[0] >= LEAST_RUN &&
	gaps.every((gap, i) => upper - gap - (gaps[i + 1] ?? 0) >= LEAST_RUN);
/** How large the sides of a horn's cabinet are. */
const hornSide = ({ upper, mouth, deep, depths, front }, t) => ({
	h: upper + t + mouth,
	d: deep + depths.slice(1).reduce((sum, d) => sum + d + t, 0) + front + t,
});
/** Of several cabinets the narrowest whose sides are cut four from a board, else the one that misses it least. */
function bestFold(tries) {
	let best = null;
	for (const { fold, side, extra = 0 } of tries) {
		const over = (value, limit) => Math.max(0, value / limit - 1);
		const cost =
			3 * over(side.h, SIDE_LIMIT.h) +
			5 * over(side.d, SIDE_LIMIT.d) +
			fold.wide / 1000 +
			fold.columns * 0.03 +
			// A duct much wider than it is high is nearly all wall.
			0.12 * Math.max(0, fold.wide / (fold.depths?.[0] ?? fold.wide) - 4.5) +
			extra;
		if (!best || cost < best.cost) best = { fold, cost };
	}
	return best.fold;
}
const widthsFor = (duct, unit) => {
	const least = Math.max(80, Math.ceil((unit.frame + 2 * UNIT_BESIDE) / 10) * 10);
	if (duct.w > 0) return [Math.max(40, Math.round(duct.w))];
	return Array.from({ length: 22 }, (_, i) => least + i * 10);
};

/** Laid along the ducts: `runs` {length, high, wide} in mm between corners. */
function foldedHorn(duct, cab, unit) {
	const { t } = cab;
	const counts = [3, 5, 7].includes(duct.n) ? [duct.n] : [3, 5];
	const tries = (widths, numbers) =>
		widths
			.flatMap((wide) => numbers.map((columns) => hornOfLength(duct, wide, columns, cab, unit)))
			.filter(goesTogether)
			.map((one) => ({ fold: one, side: hornSide(one, t) }));
	const wished = tries(widthsFor(duct, unit), counts);
	// So many ducts, or this width, do not go: the nearest cabinet that does is shown, and said to be another.
	const possible = [
		() => wished,
		() => tries(widthsFor(duct, unit), [3]),
		() => tries(widthsFor({ ...duct, w: 0 }, unit), counts),
		() => tries(widthsFor({ ...duct, w: 0 }, unit), [3]),
	];
	let found = [];
	for (const some of possible) if (!found.length) found = some();
	const fold = found.length
		? bestFold(found)
		: hornFolds({ ...duct, k: 1 }, Math.max(80, unit.frame + 2 * UNIT_BESIDE), 3, 1000, cab, unit);
	const { wide, columns, upper, front, deep, high, depths, gaps, mouth } = fold;
	const inner = { w: wide, h: upper + t + mouth, d: hornSide(fold, t).d - front - t };
	const walls = [];
	const space = deep - depths[0];
	const add = (name, x, y, w, h) => walls.push({ name, x, y, w, h });
	if (space >= 2 * t) {
		add("shelf", 0, high, space, t);
		add("lining", space - t, high + t, t, upper - high - t);
	} else if (space > 0) add("lining", 0, high, space, upper - high);
	let left = deep;
	const runs = [{ length: upper - high - gaps[0], high: depths[0] }];
	const path = [
		[deep - depths[0] / 2, high],
		[deep - depths[0] / 2, upper - gaps[0] / 2],
	];
	for (let i = 1; i < columns; i++) {
		const last = i === columns - 1;
		const down = i % 2 === 0;
		const before = gaps[i - 1];
		// Open below when the duct before it comes down, else above.
		if (down) add(`wall${i}`, left, before, t, (last ? upper + t : upper) - before);
		else add(`wall${i}`, left, 0, t, upper - before);
		if (last) add("floor", 0, upper, left, t);
		left += t;
		runs.push({ length: t, high: before });
		runs.push({ length: last ? upper + t - before : upper - before - gaps[i], high: depths[i] });
		const middle = left + depths[i] / 2;
		path.push([middle, path.at(-1)[1]]);
		path.push([middle, last ? upper + t + mouth / 2 : down ? upper - gaps[i] / 2 : gaps[i] / 2]);
		left += depths[i];
	}
	runs.push({ length: inner.d - depths.at(-1) + front, high: mouth });
	path.push([-front, path.at(-1)[1]]);
	const chamber = (wide * deep * high) / 1e6 - unit.taken;
	return {
		inner,
		front,
		walls,
		runs,
		path,
		length: fold.length,
		chamber,
		changed: !wished.length,
		dead: space >= 2 * t ? ((space - t) * (upper - high - t) * wide) / 1e6 : 0,
		opening: { side: "front", y: upper + t, h: mouth },
		cover: { front: [0, upper + t], back: [0, inner.h] },
		unitAt: unitsAt(unit, 0, high),
		columns,
		depths,
		// The deepest a unit can be here.
		behind: deep,
		stub: null,
	};
}
/** The middles of `unit.count` units above each other between two heights. */
const unitsAt = (unit, from, to) =>
	Array.from({ length: unit.count }, (_, i) => from + ((to - from) * (i + 0.5)) / unit.count);

/** A pipe as thick all along: closed on top, where the unit is, straight with its mouth below, or turned once and open at the back above. */
function foldedPipe(duct, cab, unit) {
	const { t } = cab;
	const front = t * (cab.front || 1);
	const columns = duct.n === 1 ? 1 : 2;
	const wanted = duct.len * 1000;
	const fold = bestFold(
		widthsFor(duct, unit).map((wide) => {
			const deep = Math.max(10, Math.round((duct.s0 * 100) / wide));
			const high = Math.max(
				unit.count * unit.frame + 2 * deep,
				Math.round(columns === 1 ? wanted - front : (wanted - 2 * t) / 2),
			);
			const tight = Math.max(0, (unit.deep - front + UNIT_BEHIND) / deep - 1);
			return {
				fold: { wide, deep, high, columns },
				side: { h: columns === 1 ? 0 : high, d: columns * (deep + t) + front },
				extra: 8 * tight + 0.15 * Math.abs(Math.log(deep / wide / 0.8)),
			};
		}),
	);
	const { wide, deep, high } = fold;
	const inner = { w: wide, h: high, d: columns * deep + (columns - 1) * t };
	const nearest = unit.frame / 2 + UNIT_BESIDE;
	const at = Math.min(Math.max(duct.at, nearest + ((unit.count - 1) * unit.frame) / 2), high - deep - nearest);
	const middle = deep / 2;
	const straight = columns === 1;
	return {
		inner,
		front,
		walls: straight ? [] : [{ name: "wall1", x: deep, y: 0, w: t, h: high - deep }],
		runs: straight
			? [
					{ length: high - deep - at, high: deep },
					{ length: front, high: deep },
				]
			: [
					{ length: high - deep - at, high: deep },
					{ length: t, high: deep },
					{ length: high - 2 * deep, high: deep },
					{ length: t, high: deep },
				],
		path: straight
			? [
					[middle, 0],
					[middle, high - middle],
					[-front, high - middle],
				]
			: [
					[middle, 0],
					[middle, high - middle],
					[deep + t + middle, high - middle],
					[deep + t + middle, middle],
					[inner.d + t, middle],
				],
		length: straight ? high + front : 2 * high + 2 * t,
		chamber: 0,
		dead: 0,
		opening: straight ? { side: "front", y: high - deep, h: deep } : { side: "back", y: 0, h: deep },
		cover: straight ? { front: [0, high - deep], back: [0, high] } : { front: [0, high], back: [deep, high] },
		unitAt: Array.from({ length: unit.count }, (_, i) => at + (i - (unit.count - 1) / 2) * unit.frame),
		columns,
		depths: Array.from({ length: columns }, () => deep),
		behind: deep,
		stub: { length: at, high: deep },
	};
}

/**
 * Of a corner's two squares only so much counts as mass: the stream cuts it short. 0.559 is what a sheet of even width has at a
 * right angle; what air the corner holds is all of it.
 */
const CORNER_MASS = 0.559;
/**
 * The straight pieces and corners of `runs`, as tubes: [{length in m, area in m², round: its wall by its area, 1/m, top: the tone
 * in Hz half a wave of which fits across it}].
 */
function ductPieces(runs, wide) {
	const w = wide / 1000;
	const across = (high) => SOUND_SPEED / 2 / Math.max(high, w);
	const pieces = [];
	for (const [i, { length, high }] of runs.entries()) {
		const a = high / 1000;
		if (length > 0)
			pieces.push({ length: length / 1000, area: a * w, round: (2 * (a + w)) / (a * w), top: across(a) });
		const next = runs[i + 1];
		if (!next) continue;
		const b = next.high / 1000;
		const mass = (CORNER_MASS * (b / a + a / b)) / 2 / w;
		const air = a * b * w;
		const [area, side] = [Math.sqrt(air / mass), Math.sqrt(a * b)];
		pieces.push({ length: Math.sqrt(mass * air), area, round: (2 * (side + w)) / (side * w), top: across(side) });
	}
	return pieces;
}
/**
 * What bare boards take, per meter and wall: some eight times what smooth hard walls would, as the heights of the peaks say
 * that FOSTEX measured with two of its own cabinets. Above a piece's `top` the sound no longer runs along it as one wave: what
 * the corners scatter then is taken for lost, more and more; a guess, for which only the measured curves' look speaks.
 */
const BOARD_LOSS = 0.0015;
/** In neper: what comes through a piece that takes this much is nothing, and the hyperbolic functions of much more overflow. */
const LOSS_MOST = 40;

/** Looks into the first of the pieces of a duct: its impedance, and how much of the flow comes out at its end. `end` is what lies there. */
function ductThroat(pieces, f, end = mouthImpedance(pieces.at(-1).area, f)) {
	const wave = (2 * Math.PI * f) / SOUND_SPEED;
	let z = end;
	let through = [1, 0];
	for (let i = pieces.length - 1; i >= 0; i--) {
		const { length, area, round, top } = pieces[i];
		const loss = Math.min(LOSS_MOST, BOARD_LOSS * round * Math.sqrt(f / 100) * (1 + (f / top) ** 2) * length);
		const [cosh, sinh] = [Math.cosh(loss), Math.sinh(loss)];
		const [turnCos, turnSin] = [Math.cos(wave * length), Math.sin(wave * length)];
		// cosh and sinh of (loss + j·turn).
		const even = [cosh * turnCos, sinh * turnSin];
		const odd = [sinh * turnCos, cosh * turnSin];
		const zc = (AIR_DENSITY * SOUND_SPEED) / area;
		const flow = cAdd(cMul([odd[0] / zc, odd[1] / zc], z), even);
		through = cDiv(through, flow);
		z = cDiv(cAdd(cMul(even, z), [odd[0] * zc, odd[1] * zc]), flow);
	}
	return { z, through };
}
/** What the cone's back works against in such a cabinet, and how much of its flow comes out at the mouth. */
function foldedLoad({ pieces, stub, chamber }, f) {
	const { z, through } = ductThroat(pieces, f);
	const beside = stub
		? ductThroat(stub, f, [1e12, 0]).z
		: [0, -(AIR_DENSITY * SOUND_SPEED ** 2) / (2 * Math.PI * f * Math.max(1e-6, chamber * 1e-3))];
	const load = cBeside(z, beside);
	return { load, out: cMul(cDiv(load, z), through) };
}

/** Of the unit that is built in, what the fold needs to know: {count, frame and deep in mm, taken in L}. */
function mountedUnit(unit, solved, count) {
	const { size, sd } = solved.values;
	const guess = size ? size * 25.4 : sd ? (2 * Math.sqrt(sd / Math.PI) * 10) / 0.85 : 120;
	const frame = unit.fit?.outer || Math.round(guess);
	return { count, frame, deep: unit.fit?.deep || Math.round(frame * 0.45), taken: unitVolume(solved) * count };
}

/**
 * The cabinet of a back-loaded horn or a pipe: its measures as `cabinetSize` gives them, with `fold`: the walls within, the ducts
 * as the model takes them, the path, and what misses the wish (`fault`: "short", "long" or "").
 */
function foldedCabinet(type, duct, cab, unit, far) {
	const fold = type === "pipe" ? foldedPipe(duct, cab, unit) : foldedHorn(duct, cab, unit);
	const { inner, front, walls, runs, stub, opening, unitAt } = fold;
	const { t } = cab;
	const cubic = (inner.w * inner.h * inner.d) / 1e6;
	const wood = walls.reduce((sum, { w, h }) => sum + (w * h * inner.w) / 1e6, 0);
	const net = cubic - wood - fold.dead - unit.taken;
	// To the ear at the unit's height, `far` meters away.
	const drop = (opening.y + opening.h / 2 - unitAt.reduce((sum, y) => sum + y, 0) / unitAt.length) / 1000;
	const behind = opening.side === "back" ? (inner.d + front + t) / 1000 : 0;
	const way = Math.hypot(far + behind, drop);
	const off = fold.length / (duct.len * 1000) - 1;
	return {
		inner,
		outer: { w: inner.w + 2 * t, h: inner.h + 2 * t, d: inner.d + t + front },
		front,
		extra: wood + fold.dead,
		gross: cubic,
		net,
		rooms: null,
		fold: {
			...fold,
			fault: off > 0.03 ? "short" : off < -0.03 ? "long" : "",
			away: way - far,
			weaker: far / way,
			pieces: ductPieces(runs, inner.w),
			stub: stub && ductPieces([stub], inner.w),
		},
	};
}
/** The boards of a folded cabinet: the outer ones as every cabinet has them, front and back only where they close. */
function foldedBoards({ inner, outer, fold }, cab) {
	const { front, back } = fold.cover;
	return [
		{ name: "top", a: outer.w, b: outer.d, n: 2 },
		{ name: "side", a: inner.h, b: outer.d, n: 2 },
		{ name: "front", a: front[1] - front[0], b: inner.w, n: cab.front || 1 },
		{ name: "back", a: back[1] - back[0], b: inner.w, n: 1 },
		...fold.walls.map(({ name, w, h }) => ({
			name,
			a: name === "shelf" || name === "floor" ? w : h,
			b: inner.w,
			n: 1,
		})),
	];
}
