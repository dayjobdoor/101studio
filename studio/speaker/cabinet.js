// The cabinet as boards: inner and outer measures, the volumes that count, standing waves, the list of cuts and how they lie
// on the sheets one buys. Lengths in millimeters, volumes in liters.

/** Width : height : depth. The first two spread the standing waves; the others are what rooms and roads ask for. */
const CABINET_SHAPES = {
	golden: [1, 1.618, 0.618],
	third: [1.26, 1.587, 1],
	tall: [1, 3.4, 1.35],
	cube: [1, 1, 1],
	stack: [1.35, 1, 1.05],
};
/** Common boards: typical densities in kg/m³. */
const BOARD_DENSITY = { birch: 680, mdf: 750, lauan: 550, particle: 680, pine: 500 };
/** Sheets as shops sell them, long side first. */
const SHEET_SIZES = {
	"1820x910": [1820, 910],
	"2430x1210": [2430, 1210],
	"2440x1220": [2440, 1220],
	"1530x1530": [1530, 1530],
	"910x600": [910, 600],
};

/** The share of a brace's window that is left as wood. */
const BRACE_WOOD = 0.45;

/** A slot's board shorter than this, in mm, can't be made. */
const SHORTEST_BOARD = 30;
/** What a slot's board leaves free before the back at least, in mm. */
const SLOT_BEHIND = 40;
/** The shortest port that can be made, in cm: it goes through the front boards, and a slot has a board behind them. */
const shortestPort = (shape, cab) => (cab.t * (cab.front || 1) + (shape === "slot" ? SHORTEST_BOARD : 0)) / 10;

/**
 * A port made of a board within the cabinet, in mm: how far it goes behind the front boards, and how wide it is with its two
 * sides, on which its board lies; a slot over the whole width needs none.
 */
function slotWithin(slot, wide, depth, cab) {
	const sides = slot.w > 0 && slot.w < wide - 1;
	return {
		length: Math.max(SHORTEST_BOARD, Math.min(slot.length - cab.t * (cab.front || 1), depth - SLOT_BEHIND)),
		wide: sides ? Math.min(wide, slot.w + 2 * cab.t) : wide,
		sides,
	};
}

/**
 * How wide a slot can be made in a cabinet `wide` inside, in mm, when `wanted` is asked. 0 is the whole width, which needs no
 * sides of its own; anything less has to leave room for them.
 */
function slotWidth(wanted, wide, thickness) {
	if (!wanted || wanted >= wide - 1) return 0;
	return Math.min(wanted, Math.max(10, wide - 2 * thickness));
}

/**
 * The inner and outer measures for a volume. `need` {liters: what the air inside must be, taken: liters of units and ports,
 * front: the part of both that lies in the front room, {liters, taken}, when a divider makes two of them},
 * `cab` {shape, w, h, d: inner mm for "free" (0: what is left), t, front: how many boards thick, brace}, `slot` {h, length,
 * w: 0 for the whole width} for a port made of a board. Volumes of braces, divider and slot follow from the measures, so it
 * goes round a few times. Answers with `rooms` {front, back: {d in mm, liters of air}}, or null for one room.
 */
function cabinetSize(need, cab, slot = null) {
	let [w, h, d] = [300, 400, 300];
	const divider = need.front ? cab.t : 0;
	/** How deep the room behind the front is. */
	let ahead = 0;
	let extra = 0;
	for (let round = 0; round < 24; round++) {
		const cubic = (need.liters + need.taken + extra) * 1e6;
		if (cab.shape === "free") {
			const given = [cab.w, cab.h, cab.d].map((value) => +value || 0);
			const fixed = given.filter(Boolean).reduce((product, value) => product * value, 1);
			const open = given.filter((value) => !value).length;
			const rest = open ? (cubic / fixed) ** (1 / open) : 0;
			[w, h, d] = given.map((value) => value || rest);
		} else {
			const ratio = CABINET_SHAPES[cab.shape];
			const scale = Math.cbrt(cubic / (ratio[0] * ratio[1] * ratio[2]));
			[w, h, d] = ratio.map((value) => value * scale);
		}
		const braces = (cab.brace || 0) * w * cab.t * BRACE_WOOD;
		if (!round) ahead = need.front ? d / 2 : d;
		const within = slot && slotWithin(slot, w, ahead, cab);
		const port = slot ? within.wide * (slot.h + cab.t) * within.length : 0;
		extra = (braces * (d - divider) + w * h * divider + port) / 1e6;
		if (need.front) {
			// Measures of one's own that miss the volume miss it in both rooms alike.
			const air = Math.max(0, (w * h * d) / 1e6 - need.taken - extra) * (need.front.liters / need.liters);
			const filled = ((air + need.front.taken) * 1e6 + port) / (w * h - braces);
			ahead = Math.max(0, Math.min(d - divider, filled));
		} else ahead = d;
	}
	const front = cab.t * (cab.front || 1);
	const net = (w * h * d) / 1e6 - need.taken - extra;
	const room = (depth, liters) => ({ d: depth, liters: (Math.max(0, net) * liters) / need.liters });
	return {
		inner: { w, h, d },
		outer: { w: w + 2 * cab.t, h: h + 2 * cab.t, d: d + cab.t + front },
		front,
		extra,
		gross: (w * h * d) / 1e6,
		net,
		rooms: need.front
			? {
					front: room(ahead, need.front.liters),
					back: room(d - divider - ahead, need.liters - need.front.liters),
				}
			: null,
	};
}
/** How deep the room is into which a port goes. */
const portRoom = (size) => size.rooms?.front.d ?? size.inner.d;

/** The standing waves between flat walls up to `top` Hz, lowest first: {f, n: [along w, h, d], axial, near: beside another}. */
function standingWaves({ w, h, d }, top = 1000) {
	const modes = [];
	for (let x = 0; x < 6; x++)
		for (let y = 0; y < 6; y++)
			for (let z = 0; z < 6; z++) {
				if (!(x + y + z)) continue;
				const f = (SOUND_SPEED * 1000 * Math.hypot(x / w, y / h, z / d)) / 2;
				if (f <= top) modes.push({ f, n: [x, y, z], axial: [x, y, z].filter(Boolean).length === 1 });
			}
	modes.sort((a, b) => a.f - b.f);
	const axial = modes.filter((mode) => mode.axial);
	for (const mode of axial) mode.near = axial.some((other) => other !== mode && Math.abs(other.f / mode.f - 1) < 0.04);
	return modes;
}

/** The standing waves of a cabinet. Those along the depth of one of two rooms name it as `room`; the others are in both. */
function cabinetWaves({ inner, rooms }) {
	if (!rooms) return standingWaves(inner);
	const [front, back] = ["front", "back"].map((room) =>
		standingWaves({ ...inner, d: Math.max(1, rooms[room].d) }).map((mode) => (mode.n[2] ? { ...mode, room } : mode)),
	);
	const nearInBack = new Set(back.filter(({ near }) => near).map(({ n }) => n.join()));
	return [
		...front.map((mode) => (mode.room ? mode : { ...mode, near: mode.near || nearInBack.has(mode.n.join()) })),
		...back.filter(({ room }) => room),
	].sort((a, b) => a.f - b.f);
}

/**
 * The boards of one cabinet: {name, a, b in mm, n}. Top and bottom cover the sides, the sides cover front and back, which lie
 * between them.
 */
function cabinetBoards(size, cab, port = null) {
	const slot = port?.fault === "long" ? null : port?.slot;
	const { inner, outer, rooms } = size;
	const boards = [
		{ name: "top", a: outer.w, b: outer.d, n: 2 },
		{ name: "side", a: inner.h, b: outer.d, n: 2 },
		{ name: "front", a: inner.h, b: inner.w, n: cab.front || 1 },
		{ name: "back", a: inner.h, b: inner.w, n: 1 },
	];
	if (cab.brace && rooms)
		boards.push(
			{ name: "bracefront", a: inner.w, b: rooms.front.d, n: cab.brace },
			{ name: "braceback", a: inner.w, b: rooms.back.d, n: cab.brace },
		);
	else if (cab.brace) boards.push({ name: "brace", a: inner.w, b: inner.d, n: cab.brace });
	if (slot) {
		const { length, wide, sides } = slotWithin(slot, inner.w, portRoom(size), cab);
		boards.push({ name: "slot", a: wide, b: length, n: 1 });
		if (sides) boards.push({ name: "slotside", a: length, b: slot.h, n: 2 });
	}
	// Two boards as wide as the duct outside, two as high as it is inside. One no longer than the front is thick needs none.
	if (port?.shape === "rect" && port.inside >= 0.5)
		boards.push(
			{ name: "duct", a: port.w * 10 + 2 * cab.t, b: port.inside * 10, n: 2 * port.n },
			{ name: "ductside", a: port.h * 10, b: port.inside * 10, n: 2 * port.n },
		);
	if (rooms) boards.push({ name: "divider", a: inner.h, b: inner.w, n: 1 });
	return boards.map((board) => ({ ...board, a: Math.round(board.a), b: Math.round(board.b) }));
}

/** Liters of wood in these boards. */
function boardVolume(boards, thickness) {
	return (
		boards.reduce((sum, { a, b, n, name }) => sum + a * b * n * (name.startsWith("brace") ? BRACE_WOOD : 1), 0) *
		thickness *
		1e-6
	);
}

/**
 * Lays pieces on sheets with straight cuts from edge to edge, as a saw bench makes them. `kerf` is the width of the blade,
 * `turn` whether pieces may lie across the grain. Answers {sheets: [[{x, y, w, h, name}]], tooBig: [names], used: the share
 * of the wood that becomes a piece}. Tries several orders and keeps the one with the fewest sheets.
 */
function nestBoards(pieces, [sheetW, sheetH], kerf = 3, turn = true) {
	const all = pieces.flatMap(({ name, a, b, n }) =>
		Array.from({ length: n }, () => ({ name, a: Math.max(a, b), b: Math.min(a, b) })),
	);
	const fits = (a, b) => (a <= sheetW && b <= sheetH) || (turn && b <= sheetW && a <= sheetH);
	const tooBig = [...new Set(all.filter(({ a, b }) => !fits(a, b)).map(({ name }) => name))];
	const good = all.filter(({ a, b }) => fits(a, b));
	const orders = [
		(x, y) => y.a * y.b - x.a * x.b,
		(x, y) => y.a - x.a || y.b - x.b,
		(x, y) => y.b - x.b || y.a - x.a,
		(x, y) => y.a + y.b - x.a - x.b,
	];
	let best = null;
	for (const order of orders)
		for (const wide of [true, false]) {
			const sheets = [];
			for (const piece of good.toSorted(order)) {
				let place = null;
				const consider = (sheet, index) => {
					for (const [w, h] of turn
						? [
								[piece.a, piece.b],
								[piece.b, piece.a],
							]
						: [[piece.a, piece.b]]) {
						const free = sheet.free[index];
						if (w > free.w + 0.01 || h > free.h + 0.01) continue;
						const waste = Math.min(free.w - w, free.h - h);
						if (!place || waste < place.waste) place = { sheet, index, w, h, waste };
					}
				};
				for (const sheet of sheets) for (let i = 0; i < sheet.free.length; i++) consider(sheet, i);
				if (!place) {
					sheets.push({ free: [{ x: 0, y: 0, w: sheetW, h: sheetH }], placed: [] });
					consider(sheets.at(-1), 0);
				}
				const { sheet, index, w, h } = place;
				const [free] = sheet.free.splice(index, 1);
				sheet.placed.push({ x: free.x, y: free.y, w, h, name: piece.name });
				const right = free.w - w - kerf;
				const above = free.h - h - kerf;
				// The cut goes all the way along one side: which one decides the shape of what is left.
				const along = wide ? right > above : right <= above;
				if (right > 0) sheet.free.push({ x: free.x + w + kerf, y: free.y, w: right, h: along ? free.h : h });
				if (above > 0) sheet.free.push({ x: free.x, y: free.y + h + kerf, w: along ? w : free.w, h: above });
			}
			// Of layouts with as many sheets the one with the largest piece left over is the most useful.
			const left = Math.max(0, ...sheets.flatMap((sheet) => sheet.free.map((free) => free.w * free.h)));
			if (!best || sheets.length < best.sheets.length || (sheets.length === best.sheets.length && left > best.left))
				best = { sheets, left };
		}
	const area = good.reduce((sum, { a, b }) => sum + a * b, 0);
	return {
		sheets: best.sheets.map((sheet) => sheet.placed),
		tooBig,
		used: best.sheets.length ? area / (best.sheets.length * sheetW * sheetH) : 0,
	};
}

const rowWidth = (row) => row.duct?.w ?? row.radius * 2;
/** How many ways to share the lines of a front board are followed at once. */
const SHARED_WAYS = 24;
/**
 * The rows of a front board, from the top, that go into the height `room`. As long as they don't, rows that fit beside each
 * other share a line: neighbours, or an opening with any other. As few share as need to, and of those the ways that leave most
 * height. That is how a small tweeter comes beside a horn.
 */
function sharedRows(rows, w, room) {
	const height = (lines) => lines.reduce((sum, line) => sum + line.height + 6, 6);
	const wide = (line) => line.rows.reduce((sum, row) => sum + row.count * (rowWidth(row) + 12), 0);
	const isOpening = (line) => line.rows.every(({ kind }) => kind === "port");
	const joined = (lines, i, j) =>
		lines.flatMap((line, at) => {
			if (at === j) return [];
			if (at !== i) return [line];
			return [{ rows: [...line.rows, ...lines[j].rows], height: Math.max(line.height, lines[j].height) }];
		});
	const keyOf = (lines) => lines.map((line) => line.rows.map((row) => rows.indexOf(row)).join()).join(";");
	let best = rows.map((row) => ({ rows: [row], height: row.height }));
	let ways = [best];
	while (height(best) > room) {
		// The same lines come about in many orders, and of many rows there are too many ways: the lowest few go on.
		const next = new Map();
		for (const lines of ways)
			for (const [i, line] of lines.entries())
				for (const [j, other] of lines.entries()) {
					const isPair = j === i + 1 || (j > i && (isOpening(line) || isOpening(other)));
					if (!isPair || wide(line) + wide(other) + 8 > w) continue;
					const together = joined(lines, i, j);
					next.set(keyOf(together), together);
				}
		if (!next.size) break;
		ways = [...next.values()].sort((one, other) => height(one) - height(other)).slice(0, SHARED_WAYS);
		if (height(ways[0]) < height(best)) best = ways[0];
	}
	return best;
}
/**
 * Where units and openings lie on the front board, in mm from its middle: {fits, holes: [{kind, x, y, r} or, for a slot or a duct, {.., w, h}]}.
 * Highs on top, the port at the bottom.
 */
function frontLayout(design, units, size, port) {
	const { w, h } = size.inner;
	const type = design.box.type;
	const rows = [];
	let fits = true;
	const addRow = (kind, count, radius, way = 0, duct = null) => {
		const wide = duct?.w ?? radius * 2;
		const beside = Math.max(1, Math.min(count, Math.floor((w - 20) / (wide + 12))));
		if (wide + 10 > w) fits = false;
		for (let left = count; left > 0; left -= beside)
			rows.push({ kind, count: Math.min(left, beside), radius, height: duct?.h ?? radius * 2, way, duct });
	};
	for (let i = design.ways.length - 1; i >= 0; i--) {
		if (!i && (type === "bandpass" || type === "horn")) continue;
		const { unit, solved } = units.get(design.ways[i].unit);
		const { size: inches, sd } = solved.values;
		const guess = inches ? inches * 12.7 : sd ? (Math.sqrt(sd / Math.PI) * 10) / 0.85 : 60;
		addRow("unit", design.ways[i].count, unit.fit?.outer ? unit.fit.outer / 2 : guess, i);
	}
	if (type === "passive")
		addRow("passive", Math.round(design.box.pr.n), (Math.sqrt(design.box.pr.sd / Math.PI) * 10) / 0.85);
	if (port?.shape === "round") addRow("port", port.n, port.d * 5);
	if (port?.shape === "rect") addRow("port", port.n, 0, 0, { w: port.w * 10, h: port.h * 10 });
	if (port?.shape === "slot") rows.push({ kind: "slot", height: port.h * 10, w: Math.min(w, port.w * 10) });
	if (ROUGH_BOXES.includes(type)) {
		const tall = (design.box.line.s2 * 100) / w;
		rows.push({ kind: "slot", height: Math.min(tall, h * 0.9), w });
		if (tall > h) fits = false;
	}
	const last = rows.at(-1)?.kind === "slot" ? rows.pop() : null;
	const room = h - (last?.height ?? 0);
	const lines = sharedRows(rows, w, room);
	const free = room - lines.reduce((sum, line) => sum + line.height, 0);
	const gap = free / (lines.length + 1);
	if (gap < 6) fits = false;
	const holes = last ? [{ kind: "slot", x: 0, y: -h / 2 + last.height / 2, w: last.w, h: last.height }] : [];
	let y = h / 2;
	for (const line of lines) {
		y -= gap + line.height / 2;
		const items = line.rows.flatMap((row) => Array.from({ length: row.count }, () => row));
		// Alike ones share the width evenly; of different sizes the free width lies evenly between them.
		const spare = (w - items.reduce((sum, row) => sum + rowWidth(row), 0)) / (items.length + 1);
		let x = -w / 2;
		items.forEach((row, i) => {
			x += spare + rowWidth(row) / 2;
			holes.push({
				kind: row.kind,
				way: row.way,
				...(row.duct ?? { r: row.radius }),
				x: line.rows.length > 1 ? x : (w / items.length) * (i + 0.5) - w / 2,
				y,
			});
			x += rowWidth(row) / 2;
		});
		y -= line.height / 2;
	}
	return { fits, holes };
}
