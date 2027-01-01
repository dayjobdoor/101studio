// The cabinet drawn: turned by hand in three dimensions, taken apart, and its boards laid on the sheets they are cut from.

const WOOD_COLORS = {
	birch: [222, 192, 146],
	mdf: [176, 138, 98],
	lauan: [188, 126, 84],
	particle: [200, 168, 120],
	pine: [230, 196, 140],
};
const cabinetView = { yaw: -0.62, pitch: 0.3, apart: 0 };

/** The boards as boxes in mm around the cabinet's middle: {at, half, away: where to when taken apart}. */
function cabinetSolids(cabinet, design) {
	const { inner, outer, front, rooms } = cabinet.size;
	const t = design.cab.t;
	// The inside's middle is a little behind the cabinet's when the front is thicker.
	const inside = (t - front) / 2;
	const solids = [
		{
			name: "back",
			at: [0, 0, inside - inner.d / 2 - t / 2],
			half: [inner.w / 2, inner.h / 2, t / 2],
			away: [0, 0, -1],
		},
		{ name: "side", at: [-(inner.w + t) / 2, 0, 0], half: [t / 2, inner.h / 2, outer.d / 2], away: [-1, 0, 0] },
		{ name: "side", at: [(inner.w + t) / 2, 0, 0], half: [t / 2, inner.h / 2, outer.d / 2], away: [1, 0, 0] },
		{ name: "top", at: [0, -(inner.h + t) / 2, 0], half: [outer.w / 2, t / 2, outer.d / 2], away: [0, -1, 0] },
		{ name: "top", at: [0, (inner.h + t) / 2, 0], half: [outer.w / 2, t / 2, outer.d / 2], away: [0, 1, 0] },
		{
			name: "front",
			at: [0, 0, inside + inner.d / 2 + front / 2],
			half: [inner.w / 2, inner.h / 2, front / 2],
			away: [0, 0, 1],
			face: true,
		},
	];
	const { fold } = cabinet.size;
	if (fold) {
		// Front and back only where they close, and the walls between the ducts.
		for (const solid of solids) {
			const span = fold.cover[solid.name];
			if (!span) continue;
			solid.at[1] = inner.h / 2 - (span[0] + span[1]) / 2;
			solid.half[1] = (span[1] - span[0]) / 2;
		}
		for (const { name, x, y, w, h } of fold.walls)
			solids.push({
				name,
				at: [0, inner.h / 2 - y - h / 2, inside + inner.d / 2 - x - w / 2],
				half: [inner.w / 2, h / 2, w / 2],
				away: [0, 0, 0],
				within: true,
			});
		return solids;
	}
	const slot = cabinet.port?.slot;
	const slotTop = slot ? -inner.h / 2 + slot.h + t : -inner.h / 2;
	const face = inside + inner.d / 2;
	/** Where the rooms lie: [middle, depth]. */
	const depths = rooms
		? [
				[face - rooms.front.d / 2, rooms.front.d],
				[inside - inner.d / 2 + rooms.back.d / 2, rooms.back.d],
			]
		: [[inside, inner.d]];
	for (let i = 0; i < design.cab.brace; i++)
		for (const [middle, depth] of depths)
			solids.push({
				name: "brace",
				at: [0, slotTop + ((inner.h / 2 - slotTop) * (i + 1)) / (design.cab.brace + 1), middle],
				half: [inner.w / 2, t / 2, depth / 2],
				away: [0, 0, 0],
				window: true,
			});
	if (rooms)
		solids.push({
			name: "divider",
			at: [0, 0, face - rooms.front.d - t / 2],
			half: [inner.w / 2, inner.h / 2, t / 2],
			away: [0, 0, 0],
		});
	if (slot) {
		const { length, wide, sides } = slotWithin(slot, inner.w, portRoom(cabinet.size), design.cab);
		const middle = face - length / 2;
		solids.push({
			name: "slot",
			at: [0, -inner.h / 2 + slot.h + t / 2, middle],
			half: [wide / 2, t / 2, length / 2],
			away: [0, 0, 0.45],
		});
		if (sides)
			for (const side of [-1, 1])
				solids.push({
					name: "slotside",
					at: [(side * (wide - t)) / 2, (slot.h - inner.h) / 2, middle],
					half: [t / 2, slot.h / 2, length / 2],
					away: [0, 0, 0.45],
				});
	}
	return solids;
}

function createCabinetView() {
	const canvas = el("canvas", { className: "spk3d", tabIndex: 0 });
	canvas.setAttribute("role", "img");
	let drag = null;
	const draw = () => {
		const [pen, wide, high, ratio] = fitCanvas(canvas);
		if (!wide || !speaker.result) return;
		const { cabinet } = speaker.result;
		const { design } = speaker;
		const { outer } = cabinet.size;
		canvas.ariaLabel = `箱の立体図。幅 ${Math.round(outer.w)}、高さ ${Math.round(outer.h)}、奥行き ${Math.round(outer.d)} mm。矢印キーで回せます`;
		pen.setTransform(ratio, 0, 0, ratio, 0, 0);
		const [width, height] = [wide / ratio, high / ratio];
		pen.clearRect(0, 0, width, height);
		const { yaw, pitch, apart } = cabinetView;
		const [sy, cy, sp, cp] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)];
		const reach = Math.hypot(outer.w, outer.h, outer.d);
		const spread = apart * Math.max(outer.w, outer.h, outer.d) * 0.55;
		// The eye stands some way off, so that far edges are a little shorter.
		const far = reach * 3.4;
		const size = (Math.min(width * 0.86, height * 0.93) / (reach * (1 + apart * 0.95))) * 1.02;
		const turn = ([x, y, z]) => {
			const across = x * cy + z * sy;
			const toward = -x * sy + z * cy;
			return [across, y * cp - toward * sp, y * sp + toward * cp];
		};
		const project = (point) => {
			const [x, y, z] = turn(point);
			const near = far / (far - z);
			return [width / 2 + x * near * size, height / 2 - 6 - y * near * size, z];
		};
		const wood = WOOD_COLORS[design.cab.wood];
		const shade = (light, alpha = 1) =>
			`rgba(${wood.map((value) => Math.round(clamp(value * light, 0, 255))).join(",")},${alpha})`;
		// The shadow on the floor.
		const floor = -outer.h / 2 - spread - 4;
		pen.save();
		for (let ring = 6; ring > 0; ring--) {
			pen.beginPath();
			for (let i = 0; i <= 40; i++) {
				const a = (i / 40) * 2 * Math.PI;
				const [x, y] = project([
					Math.cos(a) * outer.w * (0.5 + ring * 0.045),
					floor,
					Math.sin(a) * outer.d * (0.5 + ring * 0.045),
				]);
				i ? pen.lineTo(x, y) : pen.moveTo(x, y);
			}
			pen.fillStyle = "#00000018";
			pen.fill();
		}
		pen.restore();
		const FACES = [
			[
				[0, 0, 1],
				[
					[-1, -1, 1],
					[1, -1, 1],
					[1, 1, 1],
					[-1, 1, 1],
				],
			],
			[
				[0, 0, -1],
				[
					[-1, -1, -1],
					[1, -1, -1],
					[1, 1, -1],
					[-1, 1, -1],
				],
			],
			[
				[1, 0, 0],
				[
					[1, -1, -1],
					[1, 1, -1],
					[1, 1, 1],
					[1, -1, 1],
				],
			],
			[
				[-1, 0, 0],
				[
					[-1, -1, -1],
					[-1, 1, -1],
					[-1, 1, 1],
					[-1, -1, 1],
				],
			],
			[
				[0, 1, 0],
				[
					[-1, 1, -1],
					[1, 1, -1],
					[1, 1, 1],
					[-1, 1, 1],
				],
			],
			[
				[0, -1, 0],
				[
					[-1, -1, -1],
					[1, -1, -1],
					[1, -1, 1],
					[-1, -1, 1],
				],
			],
		];
		const path = (points) => {
			pen.beginPath();
			for (const [i, point] of points.entries()) {
				const [x, y] = project(point);
				i ? pen.lineTo(x, y) : pen.moveTo(x, y);
			}
			pen.closePath();
		};
		const circle = (center, radius) =>
			Array.from({ length: 48 }, (_, i) => {
				const a = (i / 48) * 2 * Math.PI;
				return [center[0] + Math.cos(a) * radius, center[1] + Math.sin(a) * radius, center[2]];
			});
		const drawHoles = (z) => {
			for (const hole of cabinet.layout.holes) {
				// A horn's mouth is no hole in the front: where the boards are apart, there is nothing.
				if (hole.kind === "slot" && cabinet.size.fold && apart > 0.02) continue;
				if (hole.w) {
					const [x, y] = [hole.x, hole.y];
					path([
						[x - hole.w / 2, y - hole.h / 2, z],
						[x + hole.w / 2, y - hole.h / 2, z],
						[x + hole.w / 2, y + hole.h / 2, z],
						[x - hole.w / 2, y + hole.h / 2, z],
					]);
					pen.fillStyle = "#0a0b0d";
					pen.fill();
					continue;
				}
				const at = [hole.x, hole.y, z];
				const rings =
					hole.kind === "port"
						? [
								[1.12, "#33373f"],
								[1, "#050607"],
							]
						: hole.kind === "passive"
							? [
									[1, "#2a2d34"],
									[0.92, "#15171b"],
									[0.8, "#3a3e47"],
									[0.76, "#30343c"],
								]
							: [
									[1, "#3b3f48"],
									[0.93, "#0c0d10"],
									[0.83, "#2b2e35"],
									[0.68, "#24272d"],
									[0.5, "#1c1f24"],
									[0.3, "#3d424b"],
									[0.27, "#494f5a"],
								];
				for (const [share, color] of rings) {
					path(circle(at, hole.r * share));
					pen.fillStyle = color;
					pen.fill();
				}
				if (hole.kind === "unit") {
					// Light falls on the cone from above.
					const [x, y] = project([at[0], at[1] + hole.r * 0.35, z]);
					const glow = pen.createRadialGradient(x, y, 0, x, y, hole.r * size * 0.9);
					glow.addColorStop(0, "#ffffff20");
					glow.addColorStop(1, "#ffffff00");
					path(circle(at, hole.r * 0.83));
					pen.fillStyle = glow;
					pen.fill();
				}
			}
		};
		// Closed, a cabinet shows nothing of the walls between its ducts.
		const shown = cabinetSolids(cabinet, design).filter(({ within }) => !within || apart > 0.02);
		const solids = shown.map((solid) => {
			const at = solid.at.map((value, i) => value + solid.away[i] * spread);
			return { ...solid, at, depth: turn(at)[2] };
		});
		solids.sort((a, b) => a.depth - b.depth);
		for (const { at, half, face, window: opened } of solids)
			for (const [normal, corners] of FACES) {
				const [nx, ny, nz] = turn(normal);
				const middle = project(at.map((value, i) => value + normal[i] * half[i]));
				// Seen from the eye, not only from the front: near edges show a little of their side.
				const toEye = [-(middle[0] - width / 2) / size, (middle[1] - height / 2) / size, far - middle[2]];
				if (nx * toEye[0] + ny * toEye[1] + nz * toEye[2] <= 0) continue;
				const points = corners.map((corner) => corner.map((value, i) => at[i] + value * half[i]));
				path(points);
				const light = 0.5 + 0.42 * Math.max(0, ny * 0.75 + nz * 0.55 - nx * 0.35) + 0.12 * nz;
				if (opened && normal[1]) {
					// A brace is a frame: its window lets one see through.
					const inside = corners.map((corner) =>
						corner.map((value, i) => at[i] + value * half[i] * (i === 1 ? 1 : 0.72)),
					);
					for (const [i, point] of inside.toReversed().entries()) {
						const [x, y] = project(point);
						i ? pen.lineTo(x, y) : pen.moveTo(x, y);
					}
					pen.closePath();
				}
				pen.fillStyle = shade(light);
				pen.fill("evenodd");
				pen.strokeStyle = shade(light * 0.62, 0.9);
				pen.lineWidth = 0.8;
				pen.stroke();
				if (face && normal[2] === 1) drawHoles(at[2] + half[2] + 0.5);
			}
		if (apart > 0.02) return;
		// The outer measures along three edges.
		const [w, h, d] = [outer.w / 2, outer.h / 2, outer.d / 2];
		const side = sy < 0 ? 1 : -1;
		const measure = (from, to, text, align, dx, dy) => {
			const [a, b] = [project(from), project(to)];
			pen.fillStyle = "#c3c9d1";
			pen.font = `11.5px ${SMALL_FONT}`;
			pen.textAlign = align;
			const wideText = pen.measureText(text).width;
			const x = (a[0] + b[0]) / 2 + dx;
			pen.fillText(
				text,
				align === "left" ? Math.min(x, width - wideText - 4) : clamp(x, wideText / 2 + 4, width - wideText / 2 - 4),
				Math.min(height - 5, (a[1] + b[1]) / 2 + dy),
			);
		};
		const under = pitch >= 0 ? 16 : -8;
		const edgeY = pitch >= 0 ? -h : h;
		measure([-w, edgeY, d], [w, edgeY, d], `${Math.round(outer.w)}`, "center", 0, under);
		measure([side * w, edgeY, d], [side * w, edgeY, -d], `${Math.round(outer.d)}`, "center", side * 14, under - 2);
		measure(
			[-side * w, -h, d],
			[-side * w, h, d],
			`${Math.round(outer.h)}`,
			side > 0 ? "right" : "left",
			side > 0 ? -10 : 10,
			4,
		);
	};
	canvas.onpointerdown = (event) => {
		drag = { x: event.clientX, y: event.clientY };
		canvas.setPointerCapture(event.pointerId);
	};
	canvas.onpointermove = (event) => {
		if (!drag) return;
		cabinetView.yaw += (event.clientX - drag.x) * 0.01;
		cabinetView.pitch = clamp(cabinetView.pitch + (event.clientY - drag.y) * 0.008, -1.2, 1.4);
		drag = { x: event.clientX, y: event.clientY };
		draw();
	};
	canvas.onpointerup = canvas.onpointercancel = () => {
		drag = null;
	};
	canvas.onkeydown = (event) => {
		const move = { ArrowLeft: [-0.12, 0], ArrowRight: [0.12, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1] }[event.key];
		if (!move) return;
		event.preventDefault();
		cabinetView.yaw += move[0];
		cabinetView.pitch = clamp(cabinetView.pitch + move[1], -1.2, 1.4);
		draw();
	};
	return { canvas, draw };
}

// MARK: the sheets

const BOARD_COLORS = {
	top: "#4aaef5",
	side: "#5fd38a",
	front: "#ff9a45",
	back: "#d78bff",
	brace: "#f0cf4a",
	bracefront: "#f0cf4a",
	braceback: "#f0cf4a",
	slot: "#ff7ab8",
	slotside: "#ff7ab8",
	duct: "#ff7ab8",
	ductside: "#ff7ab8",
	divider: "#3fe0d0",
	shelf: "#3fe0d0",
	lining: "#a9b4c4",
	floor: "#ff7ab8",
};
const boardColor = (name) => BOARD_COLORS[name] ?? "#f0cf4a";

/** What the design's cabinets are cut from: {pieces with a letter each, layout}. */
function cuttingPlan() {
	const { cabinet } = speaker.result;
	const { cab } = speaker.design;
	const pieces = cabinet.boards.map((board, i) => ({
		...board,
		letter: "ABCDEFGHIJKLMNOPQRST"[i],
		n: board.n * cab.made,
	}));
	return { pieces, ...nestBoards(pieces, SHEET_SIZES[cab.sheet], cab.kerf, cab.turn) };
}
const svgText = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

/** One sheet with its pieces as SVG in mm. With `paper` black on white, for printing. */
function sheetDrawing(placed, plan, [w, h], paper = false) {
	const letters = new Map(plan.pieces.map((piece) => [piece.name, piece.letter]));
	const ink = paper ? "#111" : "#f1f2f4";
	return [
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 ${w + 8} ${h + 8}"${paper ? ` width="${w / 5}mm" height="${h / 5}mm"` : ""} font-family="-apple-system,sans-serif">`,
		`<rect width="${w}" height="${h}" fill="${paper ? "#fff" : "#ffffff0a"}" stroke="${paper ? "#111" : "#ffffff40"}" stroke-width="4"/>`,
		...placed.map((piece) => {
			const small = Math.min(piece.w, piece.h);
			const letter = Math.min(110, small * 0.5);
			const fits = small > 180 && piece.w > 330;
			return [
				`<rect x="${piece.x}" y="${piece.y}" width="${piece.w}" height="${piece.h}" fill="${boardColor(piece.name)}${paper ? "22" : "38"}" stroke="${paper ? "#111" : boardColor(piece.name)}" stroke-width="3"/>`,
				`<text x="${piece.x + piece.w / 2}" y="${piece.y + piece.h / 2 + letter * (fits ? 0.12 : 0.36)}" font-size="${letter}" font-weight="600" text-anchor="middle" fill="${ink}">${letters.get(piece.name)}</text>`,
				fits
					? `<text x="${piece.x + piece.w / 2}" y="${piece.y + piece.h / 2 + letter * 0.75}" font-size="${Math.min(52, small * 0.2)}" text-anchor="middle" fill="${ink}" opacity=".8">${piece.w} × ${piece.h}</text>`
					: "",
			].join("");
		}),
		"</svg>",
	].join("");
}
