// The passive crossover as a circuit diagram: one lane per way, amplifier on the left, unit on the right. Every part is a
// button for its value.

const PART_ROLES = {
	hp: "低い音を止める",
	lp: "高い音を止める",
	pad: "音を下げる",
	zobel: "コイルの影響を消す",
	peak: "共振の山を消す",
	notch: "山をけずる",
	step: "箱の段差を直す",
};
const PART_NAMES = { L: "コイル", C: "コンデンサー", R: "抵抗" };

/** The strokes of a part around (0, 0), lying along x, 40 long. */
const PART_SHAPES = {
	L: "M-20 0H-15A3.75 5.5 0 0 1 -7.5 0A3.75 5.5 0 0 1 0 0A3.75 5.5 0 0 1 7.5 0A3.75 5.5 0 0 1 15 0H20",
	C: "M-20 0H-3M-3 -9V9M3 -9V9M3 0H20",
	R: "M-20 0H-13M-13 -5.5H13V5.5H-13ZM13 0H20",
};

/**
 * The diagram of all ways as SVG text. `paint` {line, ink, mute, colors}: the page's colors or a printer's. Parts carry
 * data-part="<way>:<element>.<L|C|R>".
 */
function crossoverDrawing(result, paint) {
	const lanes = [];
	let top = 0;
	let widest = 0;
	const count = result.ways.length;
	for (const [i, way] of result.ways.entries()) {
		const color = paint.colors[i];
		const stacked = Math.max(1, ...way.elements.filter((one) => one.at === "across").map((one) => one.parts.length));
		const branches = Math.max(
			1,
			...way.elements
				.filter((one) => one.at === "line")
				.map((one) => (one.joined === "beside" ? one.parts.length : 1)),
		);
		const rail = 56 + (branches - 1) * 34;
		const ground = rail + Math.max(74, stacked * 46 + 14);
		const parts = [];
		const wire = (d) => parts.push(`<path d="${d}" fill="none" stroke="${paint.line}" stroke-width="1.6"/>`);
		const part = (element, one, x, y, upright) => {
			const own = way.way.own[`${element.id}.${one.k}`] !== undefined;
			const value = partText(one.k, one.v);
			const label = `${PART_NAMES[one.k]} ${value}、${PART_ROLES[element.role]}`;
			const words = upright
				? `<text x="${x + 13}" y="${y + 4}" text-anchor="start"`
				: `<text x="${x}" y="${y - 13}" text-anchor="middle"`;
			parts.push(
				`<g class="spkpart" data-part="${i}:${element.id}.${one.k}" data-spk="part${i}${element.id}${one.k}" role="button" tabindex="0" aria-label="${svgText(label)}"><title>${svgText(label)}</title>`,
				`<rect x="${upright ? x - 14 : x - 30}" y="${upright ? y - 21 : y - 26}" width="${upright ? 78 : 60}" height="${upright ? 42 : 38}" rx="6" fill="transparent"/>`,
				`<path d="${PART_SHAPES[one.k]}" transform="translate(${x} ${y})${upright ? " rotate(90)" : ""}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>`,
				`${words} fill="${own ? paint.own : paint.ink}" font-size="11.5"${own ? ' font-weight="700"' : ""}>${value}</text></g>`,
			);
		};
		let x = 46;
		wire(`M30 ${rail}H${x}`);
		for (const element of way.elements) {
			if (element.at === "line") {
				const wide = 74;
				const middle = x + wide / 2;
				if (element.joined === "beside") {
					for (const [k, one] of element.parts.entries()) {
						const y = rail - k * 34;
						wire(`M${x + 6} ${y}H${middle - 20}M${middle + 20} ${y}H${x + wide - 6}`);
						part(element, one, middle, y, false);
					}
					wire(
						`M${x} ${rail}H${x + 6}V${rail - (element.parts.length - 1) * 34}M${x + wide} ${rail}H${x + wide - 6}V${rail - (element.parts.length - 1) * 34}`,
					);
				} else {
					wire(`M${x} ${rail}H${middle - 20}M${middle + 20} ${rail}H${x + wide}`);
					part(element, element.parts[0], middle, rail, false);
				}
				x += wide;
			} else {
				const at = x + 16;
				const room = ground - rail;
				const each = room / element.parts.length;
				let from = rail;
				for (const [k, one] of element.parts.entries()) {
					const y = rail + each * (k + 0.5);
					wire(`M${at} ${from}V${y - 20}`);
					from = y + 20;
					part(element, one, at, y, true);
				}
				wire(`M${at} ${from}V${ground}M${x} ${rail}H${x + 84}`);
				parts.push(
					`<circle cx="${at}" cy="${rail}" r="2.6" fill="${paint.line}"/><circle cx="${at}" cy="${ground}" r="2.6" fill="${paint.line}"/>`,
				);
				x += 84;
			}
		}
		const end = x + 26;
		const middle = (rail + ground) / 2;
		wire(`M${x} ${rail}H${end}V${middle - 13}M${end} ${middle + 13}V${ground}H30`);
		parts.push(
			`<path d="M${end - 6} ${middle - 13}H${end + 6}V${middle + 13}H${end - 6}ZM${end + 6} ${middle - 13}L${end + 20} ${middle - 26}V${middle + 26}L${end + 6} ${middle + 13}" fill="${color}30" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>`,
			`<text x="${end - 14}" y="${middle - 16}" font-size="12" font-weight="700" fill="${paint.ink}" text-anchor="middle">${way.way.flip ? "−" : "+"}</text>`,
			`<circle cx="27" cy="${rail}" r="3.5" fill="none" stroke="${paint.line}" stroke-width="1.6"/><circle cx="27" cy="${ground}" r="3.5" fill="none" stroke="${paint.line}" stroke-width="1.6"/>`,
			`<text x="10" y="${rail + 4}" font-size="12" fill="${paint.mute}">+</text><text x="10" y="${ground + 4}" font-size="12" fill="${paint.mute}">−</text>`,
			`<text x="8" y="18" font-size="12.5" font-weight="600" fill="${color}">${svgText(wayName(i, count))}<tspan dx="9" font-size="11.5" font-weight="400" fill="${paint.mute}">${svgText(way.unit.name.slice(0, 28))}</tspan></text>`,
		);
		lanes.push(`<g transform="translate(0 ${top})">${parts.join("")}</g>`);
		top += ground + 20;
		widest = Math.max(widest, end + 30, 320);
	}
	return `<svg xmlns="http://www.w3.org/2000/svg" class="spkdraw" width="${widest}" height="${top}" viewBox="0 0 ${widest} ${top}" font-family="-apple-system,'Hiragino Sans',sans-serif">${paint.paper ? `<rect width="${widest}" height="${top}" fill="#fff"/>` : ""}${lanes.join("")}</svg>`;
}
const SCREEN_PAINT = { line: "#6b737f", ink: "#f1f2f4", mute: "#989faa", own: "#ff9a45", colors: WAY_COLORS };
const PAPER_PAINT = {
	line: "#333",
	ink: "#111",
	mute: "#555",
	own: "#111",
	colors: ["#111", "#111", "#111", "#111"],
	paper: true,
};

/** Lets one press a part of the diagram in `box` and type its value; an empty one goes back to the computed value. */
function bindParts(box) {
	const ask = (part) => {
		const [way, id] = part.dataset.part.split(":");
		const kind = id.at(-1);
		const element = speaker.result.ways[way].elements.find((one) => id.startsWith(`${one.id}.`));
		const now = element.parts.find((one) => one.k === kind);
		const scale = { L: 1e3, C: 1e6, R: 1 }[kind];
		openNumberInput(part, String(+(now.v * scale).toPrecision(4)), (text) => {
			const typed = parseNumber(text);
			setDesign((design) => {
				if (Number.isFinite(typed) && typed > 0) design.ways[way].own[id] = +(typed / scale).toPrecision(6);
				else delete design.ways[way].own[id];
			});
		});
	};
	box.onclick = (event) => {
		const part = event.target.closest("[data-part]");
		if (part) ask(part);
	};
	box.onkeydown = (event) => {
		const part = event.target.closest("[data-part]");
		if (!part || (event.key !== "Enter" && event.key !== " ")) return;
		event.preventDefault();
		ask(part);
	};
}
