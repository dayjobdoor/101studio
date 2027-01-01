// The port's controls: its shape, how wide and how many, the length that follows, and how that was worked out.

const PORT_PICTURES = {
	round: "M4 4h40v28H4zM24 25a7 7 0 1 0 0-14 7 7 0 0 0 0 14",
	rect: "M4 4h40v28H4zM14 12h20v12H14z",
	slot: "M4 4h40v28H4zM4 24h40",
};
const portPicture = (shape) => {
	const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
	const path = document.createElementNS(svg.namespaceURI, "path");
	svg.setAttribute("viewBox", "0 0 48 36");
	svg.setAttribute("class", "s");
	svg.setAttribute("aria-hidden", "true");
	path.setAttribute("d", PORT_PICTURES[shape]);
	svg.append(path);
	return svg;
};
/** The openings' measures in words, for the page and the design sheet. */
const portText = (port) =>
	port.shape === "round"
		? `内径 ${centimeterText(port.d)} の円 × ${port.n} 本`
		: port.shape === "rect"
			? `内寸 ${centimeterText(port.w)} × ${centimeterText(port.h)} の四角 × ${port.n} 本`
			: `スリット ${centimeterText(port.w)} × ${centimeterText(port.h)}`;
/** What is left between the port's inner end and the back of its room, in cm. */
const portGap = ({ port, cabinet }) => portRoom(cabinet.size) / 10 - port.inside;
/** The port should end at least this far before the back, in its own widths. */
const roomBehind = (port) => 2 * Math.sqrt(port.area / port.n / Math.PI) * 100;

const canMakePort = () => speaker.result?.port && !speaker.result.port.fault;

/** Gives all openings together `area` cm², keeping their shape and number. */
function setPortArea(design, area) {
	const { port } = design.box;
	const each = area / (port.shape === "slot" ? 1 : port.n);
	if (port.shape === "round") port.d = +(2 * Math.sqrt(each / Math.PI)).toFixed(1);
	else if (port.shape === "rect") {
		const ratio = port.rw / port.rh;
		port.rh = +Math.sqrt(each / ratio).toFixed(1);
		port.rw = +(each / port.rh).toFixed(1);
	} else {
		const wide = port.w || (speaker.result?.port?.w ?? 40);
		port.h = +(each / wide).toFixed(1);
	}
}
/**
 * The widest port that is needed: as quiet as `PORT_SPEED` at the design's watts, or, when that one would not go into the box
 * straight, the widest that does; when none does, the narrowest. Answers its area in cm² and whether it is quiet and fits.
 */
function quietPort(design) {
	// Only the bass counts: where the air in a port moves.
	const freqs = frequencyGrid(12, 400, 90);
	const tryArea = (area) => {
		const one = deepCopy(design);
		setPortArea(one, area);
		const result = computeDesign(cleanDesign(one), freqs);
		const { v } = designFigures(result, true).speed;
		return {
			area,
			v,
			fits: !result.port.fault && portGap(result) >= roomBehind(result.port),
		};
	};
	const result = computeDesign(design, freqs);
	// Below a tenth of the cone a port hardly helps, whatever the watts.
	const cone = result.motor.sd * 1e4;
	const tried = frequencyGrid(cone * 0.1, cone * 0.7, 20).map(tryArea);
	const quiet = tried.find(({ v, fits }) => v <= PORT_SPEED && fits);
	const best = quiet ?? tried.filter(({ fits }) => fits).at(-1);
	return { area: (best ?? tried[0]).area, quiet: !!quiet, fits: !!best };
}

/**
 * The tuning by the formula one works out by hand (kanon5d.web.fc2.com/audio, lesson 13): areas in cm², lengths in cm, liters,
 * and one and a half radii for both ends.
 */
const simplePortTuning = ({ area, n, length, liters }) =>
	Math.sqrt((30_000 * area * 1e4) / (liters * (length + 1.5 * Math.sqrt((area * 1e4) / n / Math.PI))));

/** How the length follows, step by step, so that one can check it with a pocket calculator: [[what, value, how]]. */
function portSteps({ port, design, cabinet }) {
	const area = port.area * 1e4;
	const effective = ((port.area * SOUND_SPEED ** 2) / ((2 * Math.PI * design.box.fb) ** 2 * port.liters * 1e-3)) * 100;
	const cm = (meters) => `${meters < 0 ? "＋" : "−"} ${(Math.abs(meters) * 100).toFixed(2)} cm`;
	const { more, ends } = port;
	return [
		["口の面積 S（全部）", `${area.toFixed(1)} cm²`, portText(port)],
		[
			"箱の容積 V",
			literText(port.liters),
			design.box.fill
				? `空気 ${literText(design.box.vb)} に、吸音材で広がって見える分を足したもの`
				: "空気だけの容積",
		],
		[
			"必要な有効長",
			`${effective.toFixed(2)} cm`,
			`S × 音速² ÷ ((2π × ${hzText(design.box.fb)})² × V)、音速 ${SOUND_SPEED} m/s`,
		],
		["外側の端の分", cm(ends.outer), "口の前で一緒に動く空気"],
		["内側の端の分", cm(ends.inner + more.narrow), "箱の中の端で一緒に動く空気。まわりの板が近いほど小さい"],
		[
			"箱の形とポートの位置の分",
			cm(more.spread),
			`内側 ${measureText(cabinet.size.inner)}。長い箱、深い箱、隅のポートほど大きい`,
		],
		["裏板が近い分", cm(more.wall), `ポートの奥の端から裏板まで ${centimeterText(portGap({ port, cabinet }))}`],
		[
			"ポートの長さ",
			`${port.length.toFixed(2)} cm`,
			`前板の厚さ ${centimeterText((design.cab.t * design.cab.front) / 10)} を含む`,
		],
	];
}

function portControls() {
	const { shape } = speaker.design.box.port;
	const port = (key, label, min, max, format, hint, none = 0) =>
		spkSlider({
			key: `port-${key}`,
			label,
			hint,
			min,
			max,
			format,
			get: (one) => one.box.port[key],
			// What the label calls none is none, not a hair's breadth.
			put: (one, value) => (one.box.port[key] = value < none ? 0 : value),
		});
	const shapes = el(
		"div",
		{ className: "spkkinds ports", role: "group", ariaLabel: "ポートの形" },
		...PORT_SHAPES.map((one) => {
			const button = el(
				"button",
				{
					title: PORT_WORDS[one][1],
					onclick: () =>
						shape !== one &&
						setDesign((design) => {
							// The other shape begins as large as this one was, so that the box stays as it is.
							const area = (speaker.result?.port?.area ?? 0) * 1e4;
							design.box.port.shape = one;
							if (area) setPortArea(design, area);
						}),
				},
				portPicture(one),
				el("b", { textContent: PORT_WORDS[one][0] }),
			);
			button.dataset.spk = `port:${one}`;
			setPressed(button, shape === one);
			return button;
		}),
	);
	return spkGroup(
		"ポート（バスレフの穴）",
		shapes,
		spkNote(`${PORT_WORDS[shape][1]}。`),
		...(shape === "round"
			? [port("d", "穴の直径（内径）", 2, 40, centimeterText)]
			: shape === "rect"
				? [
						port("rw", "穴の幅（内寸）", 2, 60, centimeterText),
						port("rh", "穴の高さ（内寸）", 1, 40, centimeterText),
					]
				: [
						port("h", "すき間の高さ", 1, 30, centimeterText),
						port(
							"w",
							"幅",
							0,
							120,
							(v) => (v < 1 ? "箱の幅いっぱい" : centimeterText(v)),
							"0 にすると箱の内側の幅になります",
							1,
						),
					]),
		shape === "slot"
			? spkNote(() => (speaker.result ? narrowedText(speaker.result) : ""))
			: spkCount({
					key: "port-n",
					label: "本数",
					min: 1,
					max: 8,
					get: (one) => Math.round(one.box.port.n),
					put: (one, value) => (one.box.port.n = value),
				}),
		el("button", {
			className: "spkwide",
			textContent: "風切り音が出ない太さにする",
			title: "いまの電力で、風速が目安に収まり、箱にまっすぐ入る太さを探します",
			onclick: () => {
				const found = quietPort(speaker.design);
				if (!found.fits) {
					showToast(
						"この容積と共振では、箱に入るポートが見つかりません。共振を下げるか、奥行きを増やしてください。",
						true,
					);
					return;
				}
				setDesign((design) => setPortArea(design, found.area), false);
				showToast(
					found.quiet
						? "風速が目安に収まる太さにしました。"
						: "箱にまっすぐ入る、いちばん太いポートにしました。風速はまだ目安を超えています。",
				);
			},
		}),
		el(
			"p",
			{ className: "spkbig" },
			spkText("b", "", () => (canMakePort() ? centimeterText(speaker.result.port.length) : "作れません")),
			spkText("span", "", () =>
				canMakePort() ? "ポート1本の長さ。前板の厚さも含みます" : "ポートを太くするか、共振を下げてください",
			),
		),
		spkNote(() => {
			const { port: now } = speaker.result ?? {};
			if (!now || !canMakePort()) return "";
			const gap = portGap(speaker.result);
			return gap < 0
				? `箱の奥行きより ${centimeterText(-gap)} 長いので、途中で曲げます。長さは筒の中心線で測ってください。`
				: `奥の端から裏板まで ${centimeterText(gap)}。筒そのものは ${hzText(now.pipe)} で鳴ることがあります。長めに切り、測りながら縮めると確かです。`;
		}),
		portFold(),
	);
}
function portFold() {
	const table = el("table", { className: "spksteps" });
	spkLive(() => {
		if (!speaker.result?.port) return;
		table.replaceChildren(
			...portSteps(speaker.result).map(([what, value, how], i, all) =>
				el(
					"tr",
					{ className: i === all.length - 1 ? "sum" : "" },
					el("th", { scope: "row" }, what, el("small", { textContent: how })),
					el("td", { textContent: value }),
				),
			),
		);
	});
	return spkFold(
		"steps",
		"長さの計算の中身",
		table,
		spkNote(() => {
			const { result } = speaker;
			if (!result?.port || !canMakePort()) return "";
			return `自作でよく使われる略算 √(30000 × S ÷ (V × (長さ + 1.5 × 半径))) では、この長さで ${hzText(simplePortTuning(result.port))} になります。箱の形と、まわりの板の近さは入っていません。`;
		}),
	);
}

/**
 * The cabinet cut from front to back, and its front, to scale: where the units and the port end and what is left behind them.
 * An SVG's text.
 */
function sectionDrawing({ cabinet, port, design, ways }) {
	const { inner, outer, front, rooms } = cabinet.size;
	const { t } = design.cab;
	const ink = "var(--ink)";
	const dim = "var(--mute)";
	const pad = 26;
	// So far apart that the words under a tall and narrow cabinet don't run into each other.
	const gap = Math.max(60, outer.h * 0.12, (95 * outer.h) / 300 - (outer.w + outer.d) / 2);
	const wide = outer.w + gap + outer.d;
	const unit = Math.max(wide / 560, outer.h / 300);
	const text = (x, y, words, more = "") =>
		`<text x="${x}" y="${y}" font-size="${11.5 * unit}" fill="${ink}" text-anchor="middle" ${more}>${svgText(words)}</text>`;
	const line = `stroke="${dim}" stroke-width="${1.2 * unit}"`;
	const wood = `fill="#c79a5b" fill-opacity=".34" stroke="#c79a5b" stroke-width="${1.1 * unit}"`;
	const parts = [];
	// The front, as one sees it.
	parts.push(`<rect x="0" y="0" width="${outer.w}" height="${outer.h}" ${wood}/>`);
	const place = (x, y) => [outer.w / 2 + x, outer.h / 2 - y];
	for (const hole of cabinet.layout.holes) {
		const [x, y] = place(hole.x, hole.y);
		if (hole.w)
			parts.push(
				`<rect x="${x - hole.w / 2}" y="${y - hole.h / 2}" width="${hole.w}" height="${hole.h}" fill="#0a0b0d" stroke="#ff7ab8" stroke-width="${1.6 * unit}"/>`,
			);
		else
			parts.push(
				`<circle cx="${x}" cy="${y}" r="${hole.r}" fill="${hole.kind === "port" ? "#0a0b0d" : "#2b2e35"}" stroke="${hole.kind === "port" ? "#ff7ab8" : (WAY_COLORS[hole.way] ?? dim)}" stroke-width="${1.6 * unit}"/>`,
			);
	}
	// The cut: the front on the left.
	const left = outer.w + gap;
	const x0 = left + front;
	parts.push(
		`<path d="M${left} 0h${outer.d}v${outer.h}h${-outer.d}zM${x0} ${t}v${inner.h}h${inner.d}v${-inner.h}z" fill-rule="evenodd" ${wood}/>`,
	);
	if (rooms) parts.push(`<rect x="${x0 + rooms.front.d}" y="${t}" width="${t}" height="${inner.h}" ${wood}/>`);
	const { fold } = cabinet.size;
	if (fold) {
		// Where front and back leave an opening, and the walls between the ducts.
		const { side, y, h } = fold.opening;
		parts.push(
			`<rect x="${side === "front" ? left - unit : x0 + inner.d - unit}" y="${t + y}" width="${(side === "front" ? front : t) + 2 * unit}" height="${h}" fill="var(--panel)"/>`,
			...fold.walls.map(
				(wall) => `<rect x="${x0 + wall.x}" y="${t + wall.y}" width="${wall.w}" height="${wall.h}" ${wood}/>`,
			),
			`<path d="M${fold.path.map(([x, down]) => `${x0 + x} ${t + down}`).join("L")}" fill="none" stroke="#ff7ab8" stroke-width="${1.8 * unit}" stroke-dasharray="${6 * unit} ${4 * unit}" stroke-linejoin="round"/>`,
			...ductRows({ box: { fold }, cabinet }).map(([name, long], i, all) => {
				const open = side === "front" && i === all.length - 1;
				const [x, down] = open
					? [x0 + inner.d / 2, t + fold.opening.y + h / 2]
					: [x0 + fold.path[i * 2][0], t + (fold.path[i * 2][1] + fold.path[i * 2 + 1][1]) / 2];
				return `<circle cx="${x}" cy="${down}" r="${8 * unit}" fill="var(--panel)" stroke="#ff7ab8" stroke-width="${unit}"/>${text(x, down + 4 * unit, name, long ? "" : 'opacity=".5"')}`;
			}),
		);
	}
	const seen = new Set();
	for (const hole of cabinet.layout.holes.filter(({ kind }) => kind === "unit")) {
		const y = outer.h / 2 - hole.y;
		if (seen.has(Math.round(y))) continue;
		seen.add(Math.round(y));
		const deep = ways[hole.way].unit.fit.deep || hole.r * 0.75;
		const known = ways[hole.way].unit.fit.deep > 0;
		const magnet = hole.r * 0.55;
		parts.push(
			`<path d="M${left} ${y - hole.r}L${left + deep * 0.55} ${y - magnet * 0.7}V${y - magnet}H${left + deep}V${y + magnet}H${left + deep * 0.55}V${y + magnet * 0.7}L${left} ${y + hole.r}z" fill="#3b3f48" stroke="${WAY_COLORS[hole.way]}" stroke-width="${1.4 * unit}" ${known ? "" : `stroke-dasharray="${4 * unit}"`}/>`,
		);
	}
	if (port) {
		const hole = cabinet.layout.holes.find(({ kind }) => kind === "port" || kind === "slot");
		const high = (port.shape === "round" ? port.d : port.h) * 10;
		const y = hole ? outer.h / 2 - hole.y : outer.h - t - high / 2;
		const long = Math.max(front, port.length * 10);
		const straight = Math.min(long, front + portRoom(cabinet.size) - 4);
		parts.push(
			`<rect x="${left}" y="${y - high / 2}" width="${straight}" height="${high}" fill="#ff7ab8" fill-opacity=".22" stroke="#ff7ab8" stroke-width="${1.6 * unit}"/>`,
			`<path d="M${left} ${y}H${left + straight}" ${line} stroke-dasharray="${5 * unit}"/>`,
			text(left + Math.max(straight / 2, 34 * unit), y - high / 2 - 5 * unit, centimeterText(port.length)),
		);
		const free = front + portRoom(cabinet.size) - straight;
		if (free > 40 * unit)
			parts.push(text(left + straight + free / 2, y + 4 * unit, centimeterText(free / 10), `opacity=".7"`));
	}
	const below = outer.h + 16 * unit;
	parts.push(
		text(outer.w / 2, below, `幅 ${Math.round(outer.w)}`),
		text(left + outer.d / 2, below, `奥行き ${Math.round(outer.d)}（内側 ${Math.round(inner.d)}）`),
		text(
			-12 * unit,
			outer.h / 2,
			`高さ ${Math.round(outer.h)}`,
			`transform="rotate(-90 ${-12 * unit} ${outer.h / 2})"`,
		),
	);
	const m = pad * unit;
	return `<svg xmlns="http://www.w3.org/2000/svg" class="spksection" viewBox="${-m} ${-10 * unit} ${wide + m + 10 * unit} ${outer.h + m + 10 * unit}" role="img" aria-label="${svgText(sectionText({ cabinet, port }))}">${parts.join("")}</svg>`;
}
/** The drawing in words. */
const sectionText = ({ cabinet, port }) =>
	`正面と断面の図。外側 ${measureText(cabinet.size.outer)}${port ? `、ポートの長さ ${centimeterText(port.length)}` : ""}`;

function sectionPanel() {
	const box = el("div", { className: "spkcutaway" });
	spkLive(() => {
		if (speaker.result) box.innerHTML = sectionDrawing(speaker.result);
	});
	return el(
		"div",
		{ className: "panel" },
		el("h3", { textContent: "正面と断面（同じ縮尺、mm）" }),
		box,
		spkText("p", "spknote", () => {
			const { ways } = speaker.result;
			return ways.every(({ unit }) => unit.fit.deep)
				? "ユニットの奥行きは、選んだ製品の値です。"
				: "点線のユニットは奥行きが分からないので、形だけの目安です。「ユニット」で奥行きを入れると正確になります。";
		}),
	);
}
