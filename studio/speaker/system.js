// A whole loudspeaker design worked out: its units in their cabinet, the crossover before them, the boards, and the figures
// one judges it by. A design is plain data; `cleanDesign` says what it holds.

/** One number of a design: [default, lowest, highest]. */
const DESIGN_BOX = {
	vb: [100, 0.2, 3000],
	fb: [40, 8, 300],
	vr: [60, 0.2, 3000],
	ql: [7, 2, 100],
	fill: [0, 0, 1],
};
/** In cm: `d` of a round port, `w` (0: the whole width) and `h` of a slot, `rw` and `rh` of a duct with four sides. */
const DESIGN_PORT = {
	n: [1, 1, 8],
	d: [10, 1, 60],
	w: [0, 0, 200],
	h: [6, 0.5, 60],
	rw: [12, 1, 100],
	rh: [8, 1, 100],
};
/** Of a unit as a piece of hardware, in mm: the hole for it, its frame, how deep it is behind the board. 0: not known. */
const DESIGN_FIT = { cut: [0, 0, 1200], outer: [0, 0, 1200], deep: [0, 0, 600] };
const DESIGN_PASSIVE = {
	n: [1, 1, 4],
	sd: [530, 5, 5000],
	vas: [120, 0.1, 5000],
	fs: [20, 4, 200],
	qms: [8, 0.5, 50],
	xmax: [12, 0.5, 100],
};
const DESIGN_LINE = { len: [2.4, 0.2, 10], s1: [500, 5, 10000], s2: [2800, 5, 60000], vc: [12, 0, 500] };
/**
 * Of a back-loaded horn or a pipe: the throat or the pipe's own area (cm²), by how much it widens every 10 cm, its length (m), the
 * chamber (L), and in mm how wide it is inside (0: as it cuts best) and how far the unit is from a pipe's closed end (0: as near
 * as it goes); `n` ducts beside each other (0: as it cuts best).
 */
const DESIGN_DUCT = {
	s0: [40, 3, 5000],
	k: [1.09, 1, 1.3],
	len: [2, 0.4, 8],
	vc: [2, 0.1, 300],
	w: [0, 0, 1200],
	at: [0, 0, 4000],
	n: [0, 0, 7],
};
const DESIGN_CABINET = {
	w: [450, 0, 4000],
	h: [0, 0, 4000],
	d: [0, 0, 4000],
	t: [18, 3, 60],
	front: [1, 1, 3],
	brace: [1, 0, 6],
	made: [2, 1, 24],
	kerf: [3, 0, 10],
};
const DESIGN_NETWORK = {
	watts: [100, 0.1, 5000],
	amp: [4, 1, 16],
	dcr: [0.25, 0, 3],
	far: [2, 0.5, 30],
	sub: [0, 0, 200],
	loud: [85, 60, 120],
	cord: [3, 0.2, 200],
};
const DESIGN_WAY = {
	count: [1, 1, 8],
	vol: [0, 0, 500],
	pad: [0, -24, 24],
	delay: [0, 0, 20],
	back: [0, -500, 1000],
	up: [0, -3000, 3000],
};
const MAX_WAYS = 4;

const oneOf = (value, choices) => (choices.includes(value) ? value : choices[0]);
const plainName = (value, longest = 60) =>
	String(value ?? "")
		.replace(/[\p{Cc}<>]/gu, " ")
		.trim()
		.slice(0, longest);
function numbersOf(raw, fields) {
	return Object.fromEntries(
		Object.entries(fields).map(([key, [normal, low, high]]) => {
			const value = raw?.[key];
			return [
				key,
				value === null || value === "" || !Number.isFinite(+(value ?? NaN))
					? normal
					: Math.min(high, Math.max(low, +value)),
			];
		}),
	);
}
function cleanCurve(raw) {
	const valid = (list) => Array.isArray(list) && list.length >= 5 && list.length <= 400 && list.every(Number.isFinite);
	if (
		!raw ||
		!valid(raw.f) ||
		!valid(raw.v) ||
		raw.f.length !== raw.v.length ||
		raw.f.some((f, i) => f <= (raw.f[i - 1] ?? 0))
	)
		return null;
	return {
		name: plainName(raw.name, 80),
		f: raw.f,
		v: raw.v,
		p: valid(raw.p) && raw.p.length === raw.f.length ? raw.p : null,
	};
}

/** A design with every field there and within its range, whoever wrote it. */
function cleanDesign(raw) {
	const units = (Array.isArray(raw?.units) ? raw.units : []).slice(0, 24).map((unit, i) => ({
		id: plainName(unit?.id, 40) || `u${i + 1}`,
		name: plainName(unit?.name) || `${i + 1}`,
		example: !!unit?.example,
		maker: plainName(unit?.maker, 40),
		/** Where its figures are from: an address, or nothing. */
		source: /^https:\/\/[^\s"<>]{4,300}$/.test(unit?.source) ? unit.source : "",
		/** Figures that its maker does not give and that were worked out from others that he does. */
		rough: (Array.isArray(unit?.rough) ? unit.rough : []).filter((key) => Object.hasOwn(UNIT_FIGURES, key)),
		fit: numbersOf(unit?.fit, DESIGN_FIT),
		ts: Object.fromEntries(
			Object.keys(UNIT_FIGURES).flatMap((key) => (Number.isFinite(unit?.ts?.[key]) ? [[key, unit.ts[key]]] : [])),
		),
		frd: cleanCurve(unit?.frd),
		zma: cleanCurve(unit?.zma),
	}));
	const ways = (Array.isArray(raw?.ways) ? raw.ways : []).slice(0, MAX_WAYS).map((way) => {
		const count = Math.round(numbersOf(way, DESIGN_WAY).count);
		return {
			...numbersOf(way, DESIGN_WAY),
			count,
			unit: units.some((unit) => unit.id === way?.unit) ? way.unit : (units[0]?.id ?? null),
			wire: oneOf(way?.wire, canMix(count) ? ["parallel", "series", "mixed"] : ["parallel", "series"]),
			flip: !!way?.flip,
			zobel: !!way?.zobel,
			peak: !!way?.peak,
			step: !!way?.step,
			notch: way?.notch ? numbersOf(way.notch, { f: [3000, 30, 20000], db: [4, 0.5, 24], q: [2, 0.3, 12] }) : null,
			own: Object.fromEntries(
				Object.entries(way?.own ?? {}).filter(
					([key, value]) => /^[a-z\d]{1,8}\.[LCR]$/.test(key) && value > 0 && value < 1e6,
				),
			),
		};
	});
	const cross = Array.from({ length: Math.max(0, ways.length - 1) }, (_, i) => {
		const one = raw?.cross?.[i] ?? {};
		const kind = oneOf(one.kind, Object.keys(FILTER_ORDERS));
		return {
			f: numbersOf(one, { f: [[1200, 3500, 9000][i], 30, 18000] }).f,
			kind,
			order: FILTER_ORDERS[kind].includes(one.order) ? one.order : FILTER_ORDERS[kind].at(-1),
		};
	});
	const [box, cab, net] = [raw?.box ?? {}, raw?.cab ?? {}, raw?.net ?? {}];
	return {
		name: plainName(raw?.name) || "1",
		/** Which known cabinet it began as (`known-cabinets.js`), or "". */
		model: plainName(raw?.model, 12),
		units,
		ways,
		cross,
		box: {
			type: oneOf(box.type, ["vented", ...BOX_TYPES]),
			...numbersOf(box, DESIGN_BOX),
			port: { shape: oneOf(box.port?.shape, PORT_SHAPES), ...numbersOf(box.port, DESIGN_PORT) },
			pr: numbersOf(box.pr, DESIGN_PASSIVE),
			line: { shape: oneOf(box.line?.shape, ["exp", "line"]), ...numbersOf(box.line, DESIGN_LINE) },
			duct: { ...numbersOf(box.duct, DESIGN_DUCT), n: Math.round(numbersOf(box.duct, DESIGN_DUCT).n) },
		},
		cab: {
			shape: oneOf(cab.shape, ["third", "free", ...Object.keys(CABINET_SHAPES)]),
			...numbersOf(cab, DESIGN_CABINET),
			front: Math.round(numbersOf(cab, DESIGN_CABINET).front),
			brace: Math.round(numbersOf(cab, DESIGN_CABINET).brace),
			made: Math.round(numbersOf(cab, DESIGN_CABINET).made),
			wood: oneOf(cab.wood, Object.keys(BOARD_DENSITY)),
			sheet: oneOf(cab.sheet, Object.keys(SHEET_SIZES)),
			turn: cab.turn !== false,
			place: oneOf(cab.place, ["floor", "air"]),
		},
		net: {
			kind: oneOf(net.kind, ["passive", "active"]),
			values: oneOf(net.values, ["fit", "book"]),
			round: oneOf(net.round, ["E12", "E24", "exact"]),
			cable: oneOf(net.cable, ["4S8", ...Object.keys(SPEAKER_CABLES)]),
			matrix: !!net.matrix,
			...numbersOf(net, DESIGN_NETWORK),
		},
	};
}

/** Puts the crossover `i` at `f`, or as near as its neighbors let it: past them a middle way would have nothing to play. */
function moveCross(design, i, f) {
	const { cross } = design;
	const low = Math.max(30, (cross[i - 1]?.f ?? 0) * 1.3);
	const high = Math.min(18_000, (cross[i + 1]?.f ?? Infinity) / 1.3);
	cross[i].f = Math.max(low, Math.min(high, f));
}

/** What a unit takes away of the cabinet's air, in liters: as entered, else a guess by its size. */
function unitVolume(solved) {
	const { vd, size, sd } = solved.values;
	if (vd !== undefined) return vd;
	const inches = size ?? (sd ? (2 * Math.sqrt(sd / Math.PI)) / 2.54 / 0.85 : 0);
	return 5 * (inches / 15) ** 2.7;
}

/** One unit's own curves without a cabinet model, from its level and resonance alone: a tweeter or a horn driver. */
function simpleCurves(values, freqs) {
	const { spl = 90, fs = 20, re, z = 8, le = 0, qts = 0.7, qes, qms } = values;
	const pressure = (10 ** (spl / 20) * HEARING_THRESHOLD) / 2.83;
	const ohms = re ?? 0.8 * z;
	return {
		h: freqs.map((f) => {
			const w = f / fs;
			const high = cDiv([-w * w, 0], [1 - w * w, w / qts]);
			return [high[0] * pressure, high[1] * pressure];
		}),
		z: freqs.map((f) => {
			const coil = [ohms, 2 * Math.PI * f * le * 1e-3];
			if (!qes || !qms) return coil;
			// The resonance as the amplifier sees it.
			const peak = cDiv([(ohms * qms) / qes, 0], [1, qms * (f / fs - fs / f)]);
			return cAdd(coil, peak);
		}),
		x: freqs.map(() => 0),
		air: freqs.map(() => [0, 0]),
	};
}

/** The computed curve with a measured one in the place of it where there is one; beyond its ends the computed one goes on from there. */
function withMeasured(freqs, computed, measured, toSize) {
	const low = measured.f[0];
	const high = measured.f.at(-1);
	const own = computed.map((value) => inDecibels(cAbs(value)));
	const angles = anglesOf(computed);
	const levels = freqs.map((f) => inDecibels(toSize(readCurve(measured.f, measured.v, f))));
	const joined = freqs.map((f, i) => {
		const edge = f < low ? low : f > high ? high : 0;
		return edge ? levels[i] + own[i] - readCurve(freqs, own, edge) : levels[i];
	});
	let phase;
	if (measured.p) {
		const heard = freqs.map((f) => (readCurve(measured.f, measured.p, f) * Math.PI) / 180);
		phase = freqs.map((f, i) => {
			const edge = f < low ? low : f > high ? high : 0;
			return edge ? heard[i] + angles[i] - readCurve(freqs, angles, edge) : heard[i];
		});
	} else phase = minimumPhase(freqs, joined);
	return joined.map((db, i) => cTurn(phase[i], 10 ** (db / 20)));
}

/** Resonance and Q of a unit with `vol` liters closed behind it, whose air stiffens it; with 0, or too few figures, its own. */
function resonanceIn({ complete, values }, vol) {
	const { fs, qes, qms, vas } = values;
	const rise = vol && complete ? Math.sqrt(1 + vas / vol) : 1;
	return { fs: fs * rise, qes: qes * rise, qms: qms * rise };
}

/** Whether a unit is better known by the level its sheet gives: its area is a guess, or its figures give another level. */
const levelKnownBetter = ({ source, problems }) =>
	source.spl === "entered" && (source.sd === "guessed" || problems.some(({ key }) => key === "spl"));

/**
 * The curves of one way per volt at its terminals. `box` is its cabinet, or null for one that works on its own (`vol` liters
 * closed behind each unit, 0 for a unit that is closed already or stands in a wall).
 */
function wayCurves(way, unit, solved, box, freqs) {
	const inLine = seriesCount(way.count, way.wire);
	const beside = way.count / inLine;
	let motor = null;
	let curves;
	if (solved.complete && (box || !levelKnownBetter(solved))) {
		motor = motorOf(solved.si, way.count, way.wire);
		curves = cabinetCurves(
			motor,
			box ?? (way.vol ? { type: "sealed", vb: way.vol * way.count } : { type: "open" }),
			freqs,
		);
	} else {
		curves = simpleCurves(solved.values, freqs);
		curves.h = curves.h.map(([re, im]) => [re * beside, im * beside]);
		curves.z = curves.z.map(([re, im]) => [(re * inLine) / beside, (im * inLine) / beside]);
	}
	const { fhi } = solved.values;
	if (fhi && !unit.frd) curves.h = curves.h.map((h, i) => cMul(h, filterAt("bw", 2, fhi, false, freqs[i])));
	// A file holds one unit's level for 2.83 V.
	if (unit.frd)
		curves.h = withMeasured(
			freqs,
			curves.h,
			unit.frd,
			(db) => ((10 ** (db / 20) * HEARING_THRESHOLD) / 2.83) * beside,
		);
	if (unit.zma) curves.z = withMeasured(freqs, curves.z, unit.zma, (ohms) => (Math.max(0.1, ohms) * inLine) / beside);
	return { ...curves, motor, resonance: resonanceIn(solved, box ? 0 : way.vol) };
}

/** The parts of one way's passive crossover, amplifier first, with the textbook's or the fitted values, rounded to a series. */
function wayElements(way, filters, curves, solved, design, freqs) {
	const { net } = design;
	const wired = (value) => (value * seriesCount(way.count, way.wire) ** 2) / way.count;
	const re = wired(solved.values.re ?? 0.8 * (solved.values.z ?? 8));
	const le = wired((solved.values.le ?? 0) * 1e-3);
	const across = [];
	if (way.zobel && le > 0) across.push(zobelElement(re, le));
	const { fs, qes, qms } = curves.resonance;
	if (way.peak && fs && qes && qms) across.push(peakElement({ re, fs, qes, qms }));
	const size = curves.z.map(cAbs);
	const angle = anglesOf(curves.z);
	const unitLoad = (f) => cTurn(readCurve(freqs, angle, f), readCurve(freqs, size, f));
	const ohmsAt = (f) => cAbs(solveLadder(across, f, unitLoad(f)).z);
	const middle =
		filters.hp && filters.lp ? Math.sqrt(filters.hp.f * filters.lp.f) : (filters.hp?.f ?? filters.lp?.f ?? 1000);
	const tail = [
		...(way.notch ? [notchElement(way.notch.f, way.notch.db, way.notch.q, ohmsAt(way.notch.f))] : []),
		...(way.pad < 0 ? padElements(way.pad, ohmsAt(middle)) : []),
		...across,
	];
	const load = (f) => solveLadder(tail, f, unitLoad(f)).z;
	const ladder = [
		...(filters.hp
			? filterElements(filters.hp.kind, filters.hp.order, filters.hp.f, true, cAbs(load(filters.hp.f)), "hp")
			: []),
		...(filters.lp
			? filterElements(filters.lp.kind, filters.lp.order, filters.lp.f, false, cAbs(load(filters.lp.f)), "lp")
			: []),
	];
	const { step } = filters;
	const line = [...(step ? [stepElement(step.f, step.db, cAbs(load(step.f)))] : []), ...ladder];
	if (ladder.length && net.values === "fit") fitLadder(line, filters, load);
	const elements = [...line, ...tail];
	for (const element of elements)
		for (const part of element.parts) {
			part.exact = part.v;
			part.v = way.own[`${element.id}.${part.k}`] ?? nearestValue(part.v, net.round);
			if (part.k === "L") part.r = net.dcr * Math.sqrt(part.v * 1000);
		}
	return elements;
}

/**
 * Everything about a design on `freqs`. `null` where there is no unit yet. Levels are for 1 V; `volts` is what the design's
 * watts are on its nominal impedance.
 */
function computeDesign(design, freqs) {
	const units = new Map(design.units.map((unit) => [unit.id, { unit, solved: solveUnit(unit.ts) }]));
	if (!design.ways.length || design.ways.some((way) => !units.has(way.unit))) return null;
	const main = design.ways[0];
	const { solved: mainSolved } = units.get(main.unit);
	const motor = mainSolved.complete ? motorOf(mainSolved.si, main.count, main.wire) : null;
	const cabinet = computeCabinet(design, units);
	const { box, port } = cabinet;
	// The filter before all amplifiers that keeps out what lies below the cabinet's reach.
	const subsonic = freqs.map((f) => (design.net.sub ? filterAt("bw", 4, design.net.sub, true, f) : [1, 0]));
	const width = cabinet.size.outer.w / 1000;
	const freeStanding = design.cab.place === "air";
	const ways = design.ways.map((way, i) => {
		const { unit, solved } = units.get(way.unit);
		const curves = wayCurves(way, unit, solved, i ? null : box, freqs);
		const passive = design.net.kind === "passive";
		const filters = {
			hp: i ? design.cross[i - 1] : null,
			lp: design.cross[i] ?? null,
			step: passive && way.step ? { f: baffleCorner(width), db: BAFFLE_STEP } : null,
		};
		const elements = passive ? wayElements(way, filters, curves, solved, design, freqs) : [];
		const ideal = freqs.map((f) => idealWay({ ...filters, gain: way.pad }, f));
		const solvedAt = passive ? freqs.map((f, k) => solveLadder(elements, f, curves.z[k])) : null;
		const through = (solvedAt ? solvedAt.map((one) => one.through) : ideal).map((one, k) => cMul(one, subsonic[k]));
		const { far } = design.net;
		// How much later its sound arrives than from the front of the cabinet at the height of the ears.
		const late =
			way.back / 1000 / SOUND_SPEED +
			(Math.hypot(far, way.up / 1000) - far) / SOUND_SPEED +
			(passive ? 0 : way.delay / 1000);
		const toEar = freqs.map((f) => {
			const turn = cTurn(-2 * Math.PI * f * late, way.flip ? -1 : 1);
			return freeStanding ? cMul(turn, baffleAt(width, f)) : turn;
		});
		const sound = freqs.map((_, k) => cMul(cMul(curves.h[k], through[k]), toEar[k]));
		return {
			way,
			unit,
			solved,
			filters,
			elements,
			...curves,
			through,
			sound,
			idealSound: freqs.map((_, k) => cMul(cMul(curves.h[k], cMul(ideal[k], subsonic[k])), toEar[k])),
			seen: solvedAt ? solvedAt.map((one) => one.z) : curves.z,
		};
	});
	const added = (key) => freqs.map((_, k) => ways.reduce((sum, way) => cAdd(sum, way[key][k]), [0, 0]));
	const sum = added("sound");
	const z =
		design.net.kind === "passive"
			? freqs.map((_, k) =>
					cDiv(
						[1, 0],
						ways.reduce((flow, way) => cAdd(flow, cDiv([1, 0], way.seen[k])), [0, 0]),
					),
				)
			: null;
	const nominal = motor?.z ?? mainSolved.values.z ?? 8;
	return {
		design,
		freqs,
		ways,
		sum,
		ideal: added("idealSound"),
		z,
		box,
		port,
		cabinet,
		motor,
		nominal,
		volts: Math.sqrt(design.net.watts * nominal),
		subsonic,
		alone: { h: ways[0].h.map((h, k) => cMul(h, subsonic[k])), z: ways[0].z },
	};
}

/**
 * The port of a design and the cabinet around it. Each follows from the other: the port takes room, and the box's measures and
 * the port's place in it say how much air moves along. So it goes round until nothing changes (`settled`).
 */
function fittedPort(design, units, need) {
	const { box, cab } = design;
	const { shape } = box.port;
	const liters = seemingVolume(box.vb, box.fill);
	const front = (cab.t * (cab.front || 1)) / 10;
	const count = shape === "slot" ? 1 : Math.round(box.port.n);
	let wide = shape === "rect" ? box.port.rw : box.port.w || 40;
	/** A slot's width as its boards make it, in mm; 0 for the whole width. */
	let made = box.port.w * 10;
	let more = { spread: 0, wall: 0, narrow: 0 };
	let port = null;
	let size = null;
	for (let round = 0; round < 120; round++) {
		const opening = { ...box.port, n: count, w: wide, h: shape === "rect" ? box.port.rh : box.port.h };
		const length = portLength(opening, liters, box.fb, more.spread + more.wall + more.narrow);
		const before = port;
		const inside = Math.max(0, length - front);
		port = {
			...opening,
			length,
			inside,
			ends: portEnd(opening),
			more,
			liters,
			shortest: shortestPort(shape, cab),
			area: portArea(opening) * opening.n,
			pipe: portPipeTone(opening, Math.max(1, length)),
			slot: shape === "slot" ? { h: opening.h * 10, length: Math.max(10, length * 10), w: made } : null,
		};
		// What lies within the front board takes nothing of the air. A round tube's wall takes a little, a duct's boards more.
		const tube =
			shape === "slot"
				? 0
				: shape === "rect"
					? ((opening.w + cab.t / 5) * (opening.h + cab.t / 5) * count * inside) / 1000
					: port.area * inside * 10 * 1.1;
		size = cabinetSize(need(tube), cab, port.slot);
		if (shape === "slot") {
			const next = slotWidth(box.port.w * 10, size.inner.w, cab.t);
			// Right at the cabinet's width the sides make it wider and need them, and without them it is narrower and needs none.
			made = round > 20 && !(made && next) ? 0 : next;
			wide = (made || size.inner.w) / 10;
		}
		const moved = before ? Math.max(Math.abs(before.length - length), Math.abs(before.w - wide)) : Infinity;
		port.settled = moved < Math.max(0.01, length * 1e-4);
		if (moved < 1e-6) break;
		const places = portPlaces(frontLayout(design, units, size, port), size, port);
		const next = airInBox(opening, { ...size.inner, d: portRoom(size) }, box.vb, places, inside);
		// Half way each time, later less: a longer port comes nearer to the back, which would make the next one shorter again.
		const step = round < 30 ? 0.5 : 0.1;
		more = Object.fromEntries(
			Object.entries(next).map(([key, value]) => [key, more[key] + (value - more[key]) * step]),
		);
	}
	return { port: { ...port, fault: portFault(port, size, front) }, size };
}
/**
 * Why a port can't be cut as it is worked out, or "": its length finds no rest ("unsettled"), it is shorter than the boards it
 * goes through ("short"), or a slot is longer than the box is deep ("long"; a tube can be bent).
 */
function portFault(port, size, front) {
	if (!port.settled) return "unsettled";
	if (port.length < port.shortest) return "short";
	return port.shape === "slot" && (port.length - front) * 10 > portRoom(size) - SLOT_BEHIND ? "long" : "";
}
/** What the box adds to a port cut `length` cm long. */
function airOfCut(result, length) {
	const { design, port, cabinet } = result;
	const { size, layout } = cabinet;
	const inside = Math.max(0, length - (design.cab.t * (design.cab.front || 1)) / 10);
	const room = { ...size.inner, d: portRoom(size) };
	return airInBox(port, room, design.box.vb, portPlaces(layout, size, port), inside);
}
/** Where the ports' middles are, as shares of the inner width from the left and of the height from the bottom. */
function portPlaces({ holes }, { inner }, port) {
	if (port.shape === "slot") return { x: [0.5], y: [Math.min(1, (port.h * 5) / inner.h)] };
	const mine = holes.filter(({ kind }) => kind === "port");
	const share = (value) => clampShare(value + 0.5);
	return { x: mine.map(({ x }) => share(x / inner.w)), y: mine.map(({ y }) => share(y / inner.h)) };
}
const clampShare = (value) => Math.min(1, Math.max(0, value));

/** The cabinet of a design: the model's box, the port's length, measures, boards, their sheets and weight. */
function computeCabinet(design, units) {
	const { box: chosen, cab } = design;
	const main = units.get(design.ways[0].unit).solved;
	const box = { ...chosen };
	/** Liters that lie in the cabinet besides its air: the bass units, and the other ways with their chambers. */
	const bass = unitVolume(main) * design.ways[0].count;
	let chambers = 0;
	let liters = chosen.vb;
	if (chosen.type === "bandpass") liters += chosen.vr;
	if (ROUGH_BOXES.includes(chosen.type))
		liters = lineVolume(chosen.line) + chosen.line.vc + (chosen.type === "horn" ? chosen.vb : 0);
	for (const way of design.ways.slice(1)) {
		const { solved } = units.get(way.unit);
		// Without a chamber a high unit's guess would be wild: it takes only what someone entered.
		chambers += (way.vol ? way.vol + unitVolume(solved) : (solved.values.vd ?? 0)) * way.count;
	}
	if (chosen.type === "passive") {
		const add = Math.max(0, passiveWeight(chosen.pr, seemingVolume(chosen.vb, chosen.fill), chosen.fb));
		box.pr = { ...chosen.pr, add };
		box.fb = passiveTuning(box.pr, seemingVolume(chosen.vb, chosen.fill));
	}
	const taken = bass + chambers;
	if (DUCTED_BOXES.includes(chosen.type)) return ductedCabinet(design, units);
	/** What a cabinet with this much of a port in it must hold. A bandpass has its bass units behind the divider. */
	const need = (tube) => ({
		liters,
		taken: taken + tube,
		front: chosen.type === "bandpass" ? { liters: chosen.vb, taken: chambers + tube } : null,
	});
	let port = null;
	let size = null;
	if (chosen.type === "vented" || chosen.type === "bandpass") ({ port, size } = fittedPort(design, units, need));
	else size = cabinetSize(need(0), cab);
	const boards = cabinetBoards(size, cab, port);
	const wood = boardVolume(boards, cab.t);
	return {
		box,
		port,
		size,
		boards,
		layout: frontLayout(design, units, size, port),
		taken,
		liters,
		wood,
		weight: wood * 1e-3 * BOARD_DENSITY[cab.wood],
		modes: cabinetWaves(size),
	};
}

/** The cabinet of a design whose bass goes through ducts: a back-loaded horn or a pipe. Its air is what its boards leave. */
function ductedCabinet(design, units) {
	const { box, cab, net } = design;
	const [main] = design.ways;
	const { unit, solved } = units.get(main.unit);
	const mounted = mountedUnit(unit, solved, main.count);
	const size = foldedCabinet(box.type, box.duct, cab, mounted, net.far);
	const boards = foldedBoards(size, cab);
	const wood = boardVolume(boards, cab.t);
	const { inner, fold } = size;
	const { side, y, h } = fold.opening;
	const holes = fold.unitAt.map((at) => ({ kind: "unit", way: 0, r: mounted.frame / 2, x: 0, y: inner.h / 2 - at }));
	if (side === "front") holes.push({ kind: "slot", x: 0, y: inner.h / 2 - y - h / 2, w: inner.w, h });
	return {
		box: { ...box, fold },
		port: null,
		size,
		boards,
		layout: { fits: mounted.frame <= inner.w && fold.unitAt[0] >= mounted.frame / 2, holes },
		taken: mounted.taken,
		liters: size.net,
		wood,
		weight: wood * 1e-3 * BOARD_DENSITY[cab.wood],
		modes: [],
	};
}

/** The level the bass is compared with: what the motor gives in the middle, or the middle of the whole loudspeaker. */
function bassReference(result, whole, levels) {
	const { freqs, motor, box, ways, design } = result;
	const between = (low, high) => {
		const some = levels.filter((_, i) => freqs[i] >= low && freqs[i] <= high);
		return some.reduce((sum, value) => sum + value, 0) / Math.max(1, some.length);
	};
	const [first] = ways;
	if (whole && ways.length > 1) {
		const top = first.filters.lp?.f ?? 1500;
		const highest = design.cross.at(-1)?.f ?? 1000;
		return between(Math.min(200, top / 2), Math.max(400, Math.min(8000, highest * 2)));
	}
	// A horn's level goes up and down: its average over the bass counts.
	if (isWaved(box.type)) return motor ? between(motor.fs * 1.2, motor.fs * 6) : between(40, 250);
	if (box.type === "bandpass") return Math.max(...levels);
	if (!motor || first.unit.frd) return between(100, 500);
	return midbandLevel(motor, 1) + (whole ? first.way.pad - (first.filters.step?.db ?? 0) : 0);
}

/** How far each passive radiator moves for 1 V at the bass units, in m (RMS), or null without any: as the air through all does. */
function passiveTravel({ freqs, motor, box, ways }) {
	if (box.type !== "passive" || !motor) return null;
	const { area } = passiveOf(box.pr);
	return ways[0].air.map((air, i) => cAbs(air) / (2 * Math.PI * freqs[i] * area));
}

/** Whether a cabinet's bass goes up and down with the tones of its pipe or horn. */
const isWaved = (type) => ROUGH_BOXES.includes(type) || DUCTED_BOXES.includes(type);

/** The figures a design is judged by. `whole`: with the crossover and all ways; else the lowest unit in its cabinet. */
function designFigures(result, whole) {
	const { freqs, motor, volts } = result;
	const curve = whole ? result.sum : result.alone.h;
	const levels = curve.map((h) => inDecibels(cAbs(h) / HEARING_THRESHOLD));
	const reference = bassReference(result, whole, levels);
	// A horn's bass begins where the curve first reaches the average it goes up and down around.
	const waved = isWaved(result.box.type);
	const first = result.ways[0];
	const edges = Object.fromEntries(
		[3, 6, 10].map((down) => [`f${down}`, edgesAt(freqs, levels, reference, down, waved).low]),
	);
	const at = (list, low, best) => {
		let found = -1;
		for (let i = 0; i < freqs.length; i++)
			if (freqs[i] >= low && freqs[i] <= 20_000 && (found < 0 || best(list[i], list[found]))) found = i;
		return found;
	};
	const sizes = (whole ? result.z : result.alone.z)?.map(cAbs);
	const lowest = sizes ? at(sizes, 20, (a, b) => a < b) : -1;
	const passes = freqs.map((_, i) => cAbs(whole ? first.through[i] : result.subsonic[i]));
	const travel = first.x.map((x, i) => x * Math.SQRT2 * volts * 1000 * passes[i]);
	const unfiltered = travel.map((mm, i) => mm / cAbs(result.subsonic[i]));
	const furthest = at(travel, 20, (a, b) => a > b);
	const speeds = result.port
		? first.air.map((air, i) => (cAbs(air) * Math.SQRT2 * volts * passes[i]) / result.port.area)
		: null;
	const drift = passiveTravel(result)?.map((x, i) => x * Math.SQRT2 * volts * 1000 * passes[i]) ?? null;
	const widest = drift ? at(drift, 20, (a, b) => a > b) : -1;
	const fastest = speeds ? at(speeds, 20, (a, b) => a > b) : -1;
	return {
		levels,
		reference,
		...edges,
		peak: Math.max(...levels) - reference,
		sensitivity: reference + inDecibels(2.83),
		lowest: lowest < 0 ? null : { ohms: sizes[lowest], f: freqs[lowest] },
		travel: motor
			? {
					mm: travel[furthest],
					f: freqs[furthest],
					curve: travel,
					/** The furthest without the filter that keeps out the bottom, in mm. */
					unfiltered: unfiltered[at(unfiltered, 20, (a, b) => a > b)],
				}
			: null,
		passive: drift ? { mm: drift[widest], f: freqs[widest], curve: drift } : null,
		speed: speeds ? { v: speeds[fastest], f: freqs[fastest], curve: speeds } : null,
	};
}

/**
 * The loudest it plays at 1 m, frequency by frequency: until a cone or a passive radiator reaches its Xmax or a coil its
 * watts. {levels, by: "x", "passive" or "heat" at each frequency}.
 */
function loudest(result, whole) {
	const ways = whole ? result.ways : [result.ways[0]];
	const curve = whole ? result.sum : result.alone.h;
	const drift = passiveTravel(result);
	const by = [];
	const levels = result.freqs.map((_, i) => {
		let volts = Infinity;
		by[i] = null;
		for (const [k, { motor, solved, way, x, through }] of ways.entries()) {
			const pass = Math.max(1e-6, cAbs(whole ? through[i] : result.subsonic[i]));
			const inLine = seriesCount(way.count, way.wire);
			const ohms = motor?.z ?? ((solved.values.z ?? 8) * inLine * inLine) / way.count;
			const watts = (solved.values.pe ?? Infinity) * way.count;
			const cold = Math.sqrt(watts * ohms) / pass;
			const still = motor?.xmax && x[i] ? motor.xmax / (Math.SQRT2 * x[i] * pass) : Infinity;
			const held = !k && drift ? (result.box.pr.xmax * 1e-3) / (Math.SQRT2 * drift[i] * pass) : Infinity;
			for (const [name, most] of Object.entries({ heat: cold, x: still, passive: held }))
				if (most < volts) [volts, by[i]] = [most, name];
		}
		return volts === Infinity ? null : inDecibels((cAbs(curve[i]) * volts) / HEARING_THRESHOLD);
	});
	return { levels, by };
}

/** Pink noise with all of the design's watts: how many of them each way's units take, and each resistor of its crossover. */
function powerShares(result) {
	const { freqs, volts } = result;
	const heard = freqs.map((f, i) => [f, i]).filter(([f]) => f >= 20 && f <= 20_000);
	const share = volts ** 2 / heard.length;
	return result.ways.map(({ elements, z, through, solved, way }) => {
		const parts = {};
		let unit = 0;
		for (const [f, i] of heard) {
			const load = z[i];
			// The watts a complex load takes: |V|² Re(1/Z).
			unit += cAbs(through[i]) ** 2 * (load[0] / cAbs(load) ** 2) * share;
			if (!elements.length) continue;
			const { watts } = solveLadder(elements, f, load, true);
			for (const key in watts) parts[key] = (parts[key] ?? 0) + watts[key] * share * cAbs(result.subsonic[i]) ** 2;
		}
		return { unit, parts, most: solved.values.pe ? solved.values.pe * way.count : null };
	});
}

/** Which ways to turn round (+ and - swapped) so that they add up best at every crossover: a list of true and false. */
function bestPolarity(result) {
	const { ways, freqs, design } = result;
	let best = null;
	for (let bits = 0; bits < 2 ** (ways.length - 1); bits++) {
		const flips = ways.map((_, i) => i > 0 && !!(bits & (1 << (i - 1))));
		let worst = 0;
		for (const { f: corner } of design.cross)
			for (let i = 0; i < freqs.length; i++) {
				if (freqs[i] < corner / 1.5 || freqs[i] > corner * 1.5) continue;
				let sum = [0, 0];
				let sizes = 0;
				for (const [k, { sound, way }] of ways.entries()) {
					const turn = way.flip === flips[k] ? 1 : -1;
					sum = cAdd(sum, [sound[i][0] * turn, sound[i][1] * turn]);
					sizes += cAbs(sound[i]) ** 2;
				}
				worst += Math.min(6, inDecibels(cAbs(sum) / Math.sqrt(sizes)));
			}
		if (!best || worst > best.worst + 0.01) best = { flips, worst };
	}
	return best.flips;
}

/** How much to turn each way down (or, with an amplifier each, up) so that all are as loud as the lowest one: dB. */
function levelPads(result) {
	const { ways, freqs, design } = result;
	const loud = ways.map(({ h, filters }) => {
		const low = Math.max(filters.hp ? filters.hp.f * 1.15 : 100, 60);
		const high = Math.min(filters.lp ? filters.lp.f / 1.15 : 16_000, 16_000);
		const some = h
			.filter((_, i) => freqs[i] >= Math.min(low, high) * 0.99 && freqs[i] <= Math.max(low, high) * 1.01)
			.map((value) => inDecibels(cAbs(value)));
		// What the cabinet's step takes away, it takes from this way alone: the others have to follow.
		return some.reduce((sum, value) => sum + value, 0) / Math.max(1, some.length) - (filters.step?.db ?? 0);
	});
	const target = design.net.kind === "passive" ? Math.min(...loud) : loud[0];
	return loud.map((level) => {
		const pad = Math.max(-24, Math.min(design.net.kind === "passive" ? 0 : 24, Math.round((target - level) * 2) / 2));
		return Math.abs(pad) < 0.5 ? 0 : pad;
	});
}
