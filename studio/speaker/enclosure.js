// A unit in its cabinet, as Small and Thiele describe it: everything small against the wavelength is a mass, a spring or a
// loss. Lines and horns are not small, so they are cut into short pieces of tube. All per volt (RMS) at the terminals.
//
// A cabinet: `type` of BOX_TYPES, or "open" for none; `vb` and `fb` in liters and Hz, for a bandpass of its tuned chamber in
// front, with `vr` the closed one behind; `ql` its leaks, `fill` 0 to 1, `pr` {n, sd, vas, fs, qms, xmax: as units have them,
// add: grams on each}, `line` {len in m, s1, s2 in cm², vc in liters, shape}, `fold` a back-loaded horn's or a pipe's ducts
// (`foldedCabinet`). Of a port only its tuning counts here; its measures (cm) are for `portLength` and the like.

const BOX_TYPES = ["sealed", "vented", "passive", "bandpass", "tl", "scoop", "horn", "backload", "pipe"];
/** Computed along one tube, without its folds: an estimate. */
const ROUGH_BOXES = ["tl", "scoop", "horn"];

const LINE_PIECES = 48;

/** Bessel functions of the first kind by their integral; exact to rounding for the arguments a cabinet's mouth has. */
function besselJ(order, x) {
	const steps = 24 + Math.ceil(Math.abs(x));
	let sum = 0;
	for (let i = 0; i < steps; i++) {
		const at = ((i + 0.5) * Math.PI) / steps;
		sum += Math.cos(order * at - x * Math.sin(at));
	}
	return sum / steps;
}
/** Struve's H1, as Aarts and Janssen approximate it (within 0.005). */
function struveH1(x) {
	if (x < 1e-3) return (2 / (3 * Math.PI)) * x * x;
	return (
		2 / Math.PI -
		besselJ(0, x) +
		((16 / Math.PI - 5) * Math.sin(x)) / x +
		((12 - 36 / Math.PI) * (1 - Math.cos(x))) / (x * x)
	);
}
/** What the air in front of an opening of `area` in a wall does against it: acoustic impedance. */
function mouthImpedance(area, f) {
	const x = (2 * 2 * Math.PI * f * Math.sqrt(area / Math.PI)) / SOUND_SPEED;
	const zc = (AIR_DENSITY * SOUND_SPEED) / area;
	return [zc * (1 - (2 * besselJ(1, x)) / x), (zc * 2 * struveH1(x)) / x];
}

/** The areas along a line or horn, at the middle of each piece. */
function lineAreas(line, pieces = LINE_PIECES) {
	const s1 = line.s1 * 1e-4;
	const s2 = line.s2 * 1e-4;
	return Array.from({ length: pieces }, (_, i) => {
		const at = (i + 0.5) / pieces;
		return line.shape === "exp" ? s1 * (s2 / s1) ** at : s1 + (s2 - s1) * at;
	});
}
/** The air in a line or horn, in liters. */
function lineVolume(line) {
	return lineAreas(line, 200).reduce((sum, area) => sum + area, 0) * (line.len / 200) * 1000;
}

/** Looks into the throat of a line open at its other end: its impedance, and how much of the flow comes out there. */
function lineThroat(line, fill, f) {
	const areas = lineAreas(line);
	const length = line.len / areas.length;
	const w = 2 * Math.PI * f;
	// Losses per meter: a little at bare walls, much in stuffing, more the higher the tone. A rule of thumb, not a measurement.
	const loss = (0.02 + 1.1 * fill) * Math.sqrt(f / 100);
	const k = [w / SOUND_SPEED, -loss];
	const angle = [k[0] * length, k[1] * length];
	// cos and sin of a complex angle.
	const [cosh, sinh] = [Math.cosh(angle[1]), Math.sinh(angle[1])];
	const cos = [Math.cos(angle[0]) * cosh, -Math.sin(angle[0]) * sinh];
	const sin = [Math.sin(angle[0]) * cosh, Math.cos(angle[0]) * sinh];
	let z = mouthImpedance(line.s2 * 1e-4, f);
	let through = [1, 0];
	for (let i = areas.length - 1; i >= 0; i--) {
		const zc = (AIR_DENSITY * SOUND_SPEED) / areas[i];
		// j·sin times the piece's impedance, and divided by it.
		const up = [-sin[1] * zc, sin[0] * zc];
		const down = [-sin[1] / zc, sin[0] / zc];
		const flow = cAdd(cMul(down, z), cos);
		through = cDiv(through, flow);
		z = cDiv(cAdd(cMul(cos, z), up), flow);
	}
	return { z, through };
}

/** The passive radiators of a cabinet as one mass, spring and loss (acoustic), with `add` grams on each. */
function passiveOf(pr) {
	const sd = pr.sd * 1e-4;
	const cms = (pr.vas * 1e-3) / (AIR_DENSITY * SOUND_SPEED ** 2 * sd * sd);
	const ws = 2 * Math.PI * pr.fs;
	const bare = 1 / (ws * ws * cms);
	const mms = bare + (pr.add ?? 0) * 1e-3;
	return {
		mass: mms / (sd * sd * pr.n),
		spring: cms * sd * sd * pr.n,
		loss: (ws * bare) / pr.qms / (sd * sd * pr.n),
		area: sd * pr.n,
		bare,
	};
}
/** Where the cabinet and its passive radiators ring. */
function passiveTuning(pr, vb) {
	const { mass, spring } = passiveOf(pr);
	const box = (vb * 1e-3) / (AIR_DENSITY * SOUND_SPEED ** 2);
	return Math.sqrt((1 / box + 1 / spring) / mass) / (2 * Math.PI);
}
/** Grams to put on each passive radiator for that frequency; negative when it is too heavy already. */
function passiveWeight(pr, vb, fb) {
	const { spring, bare } = passiveOf({ ...pr, add: 0 });
	const box = (vb * 1e-3) / (AIR_DENSITY * SOUND_SPEED ** 2);
	const mass = (1 / box + 1 / spring) / (2 * Math.PI * fb) ** 2;
	const sd = pr.sd * 1e-4;
	return (mass * sd * sd * pr.n - bare) * 1000;
}

/**
 * Wadding takes the warmth out of the air as it is pressed together: the box seems larger, in theory up to 1.4 times. Fibers of
 * the usual thickness get about half way there, a fifth, and what lags behind is lost as heat, most just then: with all of
 * the box filled the loss is as large as the gain. `fill` is the share of the box that is filled.
 */
const WADDING_GAIN = 0.2;
const WADDING_LOSS = 0.2;
/** Grams of loose fibers (glass or stone wool, polyester, lamb's wool) for each liter that is filled: about half a pound a cubic foot. */
const WADDING_DENSITY = 8;
function seemingVolume(liters, fill = 0) {
	return liters * (1 + WADDING_GAIN * fill);
}
/** Of what presses the air in the box together, the share that is lost. */
const waddingLoss = (fill = 0) => (WADDING_LOSS * fill) / (1 + WADDING_GAIN * fill);

/**
 * What a motor does in a cabinet at one frequency, for 1 V: `out` the flow of air that makes the sound (m³/s), `z` the
 * impedance, `x` the cone's travel (m, RMS), `air` the flow through all ports or passive radiators.
 */
function cabinetAt(motor, box, f) {
	const w = 2 * Math.PI * f;
	const stiffness = AIR_DENSITY * SOUND_SPEED ** 2;
	const compliance = (liters) => (seemingVolume(liters, box.fill) * 1e-3) / stiffness;
	/** What the air of a room lets through (flow per pressure): its spring, and beside it what the wadding loses. */
	const give = (liters) => [w * compliance(liters) * waddingLoss(box.fill), w * compliance(liters)];
	const spring = (liters) => cDiv([1, 0], give(liters));
	let load = [0, 0];
	/** Of the cone's flow, the part that goes on: into the port, and in all into the room. */
	let intoPort = [0, 0];
	let intoRoom = [1, 0];
	if (box.type === "sealed") {
		load = spring(box.vb);
	} else if (box.type === "vented" || box.type === "passive" || box.type === "bandpass") {
		const c = compliance(box.vb);
		const wb = 2 * Math.PI * box.fb;
		const leak = [1 / ((box.ql || 1e9) / (wb * c)), 0];
		let way;
		if (box.type === "passive") {
			const { mass, spring: hung, loss } = passiveOf(box.pr);
			way = [loss, w * mass - 1 / (w * hung)];
		} else way = [0, w / (wb * wb * c)];
		const flows = cAdd(cAdd(give(box.vb), leak), cDiv([1, 0], way));
		const chamber = cDiv([1, 0], flows);
		intoPort = cDiv(chamber, way);
		if (box.type === "bandpass") {
			load = cAdd(chamber, spring(box.vr));
			// The leak of the front chamber opens into the room as well.
			intoRoom = cAdd(intoPort, cMul(leak, chamber));
		} else {
			load = chamber;
			// All that leaves the box is what presses its air together: front, port and leaks in one.
			intoRoom = cMul(give(box.vb), chamber);
			// The port moves against the cone's front.
			intoPort = [-intoPort[0], -intoPort[1]];
		}
	} else if (ROUGH_BOXES.includes(box.type)) {
		const throat = lineThroat(box.line, box.type === "tl" ? box.fill : 0, f);
		let into = throat.z;
		let share = [1, 0];
		if (box.line.vc > 0) {
			const chamber = [0, -1 / (w * ((box.line.vc * 1e-3) / stiffness))];
			into = cBeside(throat.z, chamber);
			share = cDiv(into, throat.z);
		}
		intoPort = cMul(share, throat.through);
		if (box.type === "horn") {
			load = cAdd(into, spring(box.vb));
			intoRoom = intoPort;
		} else {
			load = into;
			intoPort = [-intoPort[0], -intoPort[1]];
			intoRoom = cAdd([1, 0], intoPort);
		}
	} else if (box.fold) {
		const back = foldedLoad(box.fold, f);
		load = back.load;
		intoPort = [-back.out[0], -back.out[1]];
		// The mouth lies farther from the ear than the cone.
		intoRoom = cAdd([1, 0], cMul(intoPort, cTurn((-w * box.fold.away) / SOUND_SPEED, box.fold.weaker)));
	}
	const { re, le, bl, sd, mms, cms, rms } = motor;
	const mechanical = cAdd([rms, w * mms - 1 / (w * cms)], [load[0] * sd * sd, load[1] * sd * sd]);
	const coil = [re, w * le];
	const back = cDiv([bl * bl, 0], mechanical);
	const z = cAdd(coil, back);
	const velocity = cDiv([bl, 0], cMul(mechanical, z));
	const flow = [velocity[0] * sd, velocity[1] * sd];
	return { out: cMul(flow, intoRoom), z, x: cAbs(velocity) / w, air: cMul(flow, intoPort), flow };
}

/**
 * The curves of a motor in a cabinet per volt: `h` the pressure (Pa) at 1 m into half a room, `front` the part of it that comes
 * from the cone's front, `z`, `x`, `air`.
 */
function cabinetCurves(motor, box, freqs) {
	const h = [];
	const front = [];
	const z = [];
	const x = [];
	const air = [];
	for (const f of freqs) {
		const at = cabinetAt(motor, box, f);
		// A small source on a wall: p = jωρU / 2πr.
		h.push(cMul([0, AIR_DENSITY * f], at.out));
		front.push(cMul([0, AIR_DENSITY * f], at.flow));
		z.push(at.z);
		x.push(at.x);
		air.push(at.air);
	}
	return { h, front, z, x, air };
}

/**
 * The lowest and highest frequency (or null) at which `levels` pass `below` dB under `reference`: from the loud middle out,
 * or with `waved` from the outside in, over dips on the way.
 */
function edgesAt(freqs, levels, reference, below, waved = false) {
	const line = reference - below;
	let top = 0;
	for (let i = 1; i < levels.length; i++) if (levels[i] > levels[top]) top = i;
	const cross = (i, j) => freqs[i] * (freqs[j] / freqs[i]) ** ((line - levels[i]) / (levels[j] - levels[i]));
	let low = null;
	let high = null;
	for (let i = top; i > 0; i--)
		if (levels[i - 1] < line && levels[i] >= line) {
			low = cross(i - 1, i);
			if (!waved) break;
		}
	for (let i = top; i < levels.length - 1; i++)
		if (levels[i + 1] < line && levels[i] >= line) {
			high = cross(i, i + 1);
			break;
		}
	return { low, high };
}

// MARK: ports

/** How much longer the air at a port's end is than the port, in radii: a bare end, and one flush with a board. */
const FREE_END = 0.613;
const FLANGED_END = 0.85;

/** Shapes of a port: a round tube, a duct of boards with four sides, a slot between a board and the cabinet's bottom. */
const PORT_SHAPES = ["round", "rect", "slot"];
/** One opening's area in m² (cm in). */
function portArea(port) {
	return port.shape === "round" ? (Math.PI / 4) * port.d ** 2 * 1e-4 : port.w * port.h * 1e-4;
}
/**
 * How far the air before an opening of `a` by `b` in a wall moves along with it: Rayleigh's integral of 1/r over the opening,
 * by its area. A square gets 0.473 of its side, 0.99 of what a circle of its area gets; a narrow slit much less.
 */
function rectangleEnd(a, b) {
	const corner = Math.hypot(a, b);
	const whole =
		2 * (a * a * b * Math.asinh(b / a) + a * b * b * Math.asinh(a / b) + (a ** 3 + b ** 3 - corner ** 3) / 3);
	return whole / (2 * Math.PI * a * b);
}
/** The same for a round piston, in radii: 8/3π. It scales the rectangle's to the ends that were measured for tubes. */
const PISTON_END = 8 / (3 * Math.PI);
/** The air that moves along at a port's two ends, as lengths in m. A slot's inner end lies on a board: with its mirror image it is twice as high. */
function portEnd(port) {
	if (port.shape === "round") return { outer: (port.d / 200) * FLANGED_END, inner: (port.d / 200) * FREE_END };
	const [w, h] = [port.w / 100, port.h / 100];
	return {
		outer: (rectangleEnd(w, h) * FLANGED_END) / PISTON_END,
		inner: (rectangleEnd(w, port.shape === "slot" ? 2 * h : h) * FREE_END) / PISTON_END,
	};
}
const portEnds = (port) => portEnd(port).outer + portEnd(port).inner;
/**
 * The length in cm that each of `port.n` alike openings needs to tune `liters` to `fb`. `more` is what else moves along in the
 * box, in m (`airInBox`). Negative: the opening is too small.
 */
function portLength(port, liters, fb, more = 0) {
	const area = portArea(port) * port.n;
	const effective = (area * SOUND_SPEED ** 2) / ((2 * Math.PI * fb) ** 2 * liters * 1e-3);
	return (effective - portEnds(port) - more) * 100;
}
/** What `n` ports of this length (cm) tune `liters` to: the other way round. */
function portTuning(port, liters, length, more = 0) {
	const effective = length / 100 + portEnds(port) + more;
	return (SOUND_SPEED / (2 * Math.PI)) * Math.sqrt((portArea(port) * port.n) / (effective * liters * 1e-3));
}

/**
 * How much air along one side of the box moves along, in m², as a mass beside the box's spring: the side's own standing waves
 * far below their tones, 2ψ²/(nπ)² of the side squared for each. `at` are the ports' middles along that side and `wide` how
 * much of it each takes, both as shares.
 */
function airAlong(side, at, wide = 0) {
	let sum = 0;
	for (let n = 1; n <= 200; n++) {
		const half = (n * Math.PI * wide) / 2;
		const spread = half ? Math.sin(half) / half : 1;
		const mean = at.reduce((all, share) => all + Math.cos(n * Math.PI * share), 0) / at.length;
		sum += (2 * (mean * spread) ** 2) / (n * Math.PI) ** 2;
	}
	return side * side * sum;
}
/**
 * What moves along at the inner end of a slot as wide as the box, in the slot's heights: fitted to 126 flows solved in two
 * dimensions (slot 4 to 12 cm, box 36 to 90 cm high and 24 to 64 deep), 5 mm off on average. `high` is the slot's share of
 * the box's height, `deep` its height by the box's depth, `near` its height by the way left to the back.
 */
const slotEnd = (high, deep, near) => {
	// Nearer than a third of its height to the back was not solved, nor can one build it well.
	const close = Math.min(3, near);
	return {
		end: Math.max(0.1, 1 - 1.435 * high - 1.889 * deep),
		wall: close * (0.722 - 0.07 * close - 0.136 * high),
	};
};
/** How much of a free end's air is left where walls stand around it: Fok's function, by the root of opening over cross-section. */
const endWithin = (share) =>
	Math.max(0.2, 1 - 1.4092 * share + 0.33818 * share ** 3 + 0.06793 * share ** 5 - 0.02287 * share ** 6);
/**
 * What the box's own measures add to a port's length, in m: `spread`, the air that has to gather from the whole box, more in a
 * long or a deep one and with the port in a corner; `wall`, the way round between the port's inner end and the back; and
 * `narrow`, mostly negative, what the box's walls take from the port's inner end, less where that lies flush in the front. The usual formula takes the box for so small and
 * the port for so far from everything that none counts, and tunes a tall box too low. Against the flow solved in three
 * dimensions a duct within the box is right within 5 mm (the tests hold some of those).
 * `room` {w, h, d} in mm, `liters` its air, `x` and `y` the ports' middles as shares of width and height, `length` in cm how
 * far the port goes in.
 */
function airInBox(port, { w, h, d }, liters, { x, y }, length) {
	const inside = Math.min(length * 10, d - 20);
	const across = port.shape === "round" ? port.d * 10 : port.w * 10;
	const high = port.shape === "round" ? port.d * 10 : port.h * 10;
	const reach =
		airAlong(w / 1000, x, Math.min(1, across / w)) +
		airAlong(h / 1000, y, Math.min(1, high / h)) +
		airAlong(d / 1000, [Math.max(0, inside) / d]);
	const area = portArea(port);
	const gap = Math.max(20, d - Math.max(0, inside)) / 1000;
	const { inner, outer } = portEnd(port);
	const slotted = port.shape === "slot";
	// A port that hardly leaves the front board ends flush with it, as at its outer end.
	const radius = Math.sqrt(area / Math.PI) * 1000;
	const free = inner + (slotted ? 0 : (outer - inner) * Math.max(0, 1 - Math.max(0, inside) / radius));
	// Between the opening and a wall at `gap` the air turns outward: from a disc to all sides, from a slit to two at most. A slot
	// turns with its image.
	const slit = (Math.min(across, high * (slotted ? 2 : 1)) / 1000) ** 2 / 12;
	const spread = (area * port.n * reach) / (liters * 1e-3);
	if (slotted && across > w - 1) {
		// Between the box's own sides a slot's air can only rise.
		const tall = high / 1000;
		const { end, wall } = slotEnd(high / h, high / d, tall / gap);
		return { spread, wall: wall * tall, narrow: end * tall - inner };
	}
	return {
		spread,
		wall: Math.min((area * (slotted ? 2 : 1)) / (8 * Math.PI), port.shape === "round" ? Infinity : slit) / gap,
		narrow: free * endWithin(Math.sqrt((area * port.n) / (w * h * 1e-6))) - inner,
	};
}
/** The lowest tone of the port as an organ pipe, open at both ends. */
function portPipeTone(port, length) {
	return SOUND_SPEED / (2 * (length / 100 + portEnds(port)));
}
/** Above this peak speed of the air a port tends to be heard: about 5 % of the speed of sound, a common rule. */
const PORT_SPEED = 17;

// MARK: alignments

/** Small's sealed box: the volume (L) for a total Q, or null when the unit alone is above it already. */
function sealedVolume(unit, qtc, fill = 0) {
	const ratio = (qtc / unit.qts) ** 2 - 1;
	if (ratio <= 0.02) return null;
	const bare = (unit.vas * 1000) / ratio;
	if (!fill) return bare;
	// Wadding both widens and damps: the volume that is left to find lies below the bare one.
	let [low, high] = [bare / 1000, bare];
	for (let i = 0; i < 50; i++) {
		const middle = Math.sqrt(low * high);
		if (sealedFigures(unit, middle, fill).qtc > qtc) low = middle;
		else high = middle;
	}
	return high;
}
/** The sealed box's own resonance and Q, with what its wadding loses. */
function sealedFigures(unit, liters, fill = 0) {
	const ratio = (unit.vas * 1000) / seemingVolume(liters, fill);
	const rise = Math.sqrt(1 + ratio);
	return { fc: unit.fs * rise, qtc: 1 / (1 / (unit.qts * rise) + (waddingLoss(fill) * ratio) / (1 + ratio)) };
}

/** The coefficients [s³, s², s] of a fourth-order high pass s⁴+a1s³+a2s²+a3s+1 by its shape: `k` below 1 Chebyshev, 1 B4, above QB3. */
function fourthOrderShape(k) {
	const b4 = Math.sqrt(4 + 2 * Math.SQRT2);
	if (k >= 1) {
		const a1 = b4 * k;
		const a2 = (a1 * a1) / 2;
		return [a1, a2, (a2 * a2 + 2) / (2 * a1)];
	}
	// Chebyshev's low pass turned over: its first coefficient becomes the last.
	const d = (k ** 4 + 6 * k * k + 1) / 8;
	const a3 = (k * b4) / d ** 0.25;
	const a2 = (1 + k * k * (1 + Math.SQRT2)) / Math.sqrt(d);
	return [(a3 / Math.sqrt(d)) * (1 - (1 - k * k) / (2 * Math.SQRT2)), a2, a3];
}
/**
 * The vented box that is flat for this Q: {vb in L, fb, name, f3 comes from the curve}. Small's fourth-order equations with
 * leaks `ql`. QB3 for a small Q, B4 at one Q between, C4 (a little ripple) above it.
 */
function ventedAlignment(unit, ql = 7) {
	const qt = unit.qts;
	const fit = (k) => {
		const [a1, a2, a3] = fourthOrderShape(k);
		const root = a1 * a1 - 4 / (qt * ql);
		if (root < 0) return null;
		const rootH = (ql / 2) * (a1 - Math.sqrt(root));
		const h = rootH * rootH;
		return { h, alpha: h * (a2 - 1 / (ql * qt)) - 1 - h * h, off: a3 * rootH - h / qt - 1 / ql };
	};
	// `off` changes its sign once; the search starts between the two shapes around it.
	let [low, high] = [0, 0];
	for (let k = 0.1; k < 4 && !high; k *= 1.05) {
		const [here, next] = [fit(k), fit(k * 1.05)];
		if (here && next && here.off > 0 !== next.off > 0) [low, high] = [k, k * 1.05];
	}
	if (!high) return null;
	const above = fit(high).off > 0;
	for (let i = 0; i < 40; i++) {
		const middle = (low + high) / 2;
		if (fit(middle).off > 0 === above) high = middle;
		else low = middle;
	}
	const { h, alpha } = fit(high);
	if (!(alpha > 0.02)) return null;
	return {
		vb: (unit.vas * 1000) / alpha,
		fb: h * unit.fs,
		name: Math.abs(high - 1) < 0.02 ? "B4" : high > 1 ? "QB3" : "C4",
		shape: high,
	};
}
/**
 * A fourth-order bandpass by Fincham's equations: `s` its smoothness (0.7 flat, less is wider with ripple), `gain` in dB over
 * the unit's own level.
 */
function bandpassAlignment(unit, s, gain) {
	const qbp = 10 ** (gain / 40) / (2 * s);
	const ratio = (qbp / unit.qts) ** 2 - 1;
	if (ratio <= 0.05) return null;
	return {
		vb: (2 * s * unit.qts) ** 2 * unit.vas * 1000,
		vr: (unit.vas * 1000) / ratio,
		fb: (qbp * unit.fs) / unit.qts,
	};
}

/** The lowest tuning of this volume that stays within `ripple` dB over the unit's own level. */
function deepestTuning(motor, box, ripple = 0.5) {
	const freqs = frequencyGrid(10, 400, 90);
	const still = { ...motor, le: 0 };
	const reference = midbandLevel(motor, 1);
	let best = null;
	for (const fb of frequencyGrid(motor.fs * 0.35, motor.fs * 2.2, 44)) {
		const pr =
			box.type === "passive"
				? { ...box.pr, add: passiveWeight(box.pr, seemingVolume(box.vb, box.fill), fb) }
				: box.pr;
		if (box.type === "passive" && pr.add < 0) continue;
		const levels = cabinetCurves(still, { ...box, fb, pr }, freqs).h.map((h) =>
			inDecibels(cAbs(h) / HEARING_THRESHOLD),
		);
		const peak = Math.max(...levels) - reference;
		const { low } = edgesAt(freqs, levels, reference, 3);
		if (!low) continue;
		const cost = low * (1 + Math.max(0, peak - ripple) * 0.6);
		if (!best || cost < best.cost) best = { fb, cost };
	}
	return best?.fb ?? null;
}
