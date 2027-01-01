// The designer's graph: curves over a logarithmic scale of frequency (or time), a hair line that reads them all, and lines one
// takes hold of to change a tuning or a crossover.

const SPEAKER_VIEWS = {
	level: "音圧",
	ohms: "インピーダンス",
	travel: "コーンの動き",
	speed: "ポートの風速",
	most: "最大音圧",
	delay: "群遅延",
	phase: "位相",
	step: "ステップ応答",
};
const VIEW_HINTS = {
	level: "選んだ入力での音の大きさ。1 m、床や壁に置いたとき",
	ohms: "アンプから見た抵抗。低いほど電流が流れます",
	travel: "コーンが片側に動く幅。線は Xmax（ひずまずに動ける幅）",
	speed: "ポートの空気の速さ。線は風切り音の目安",
	most: "Xmax と許容入力の範囲で出せる、いちばん大きな音",
	delay: "高さごとの音の遅れ。山が高いほど、低音の響きが残ります",
	phase: "音の波の位置。クロスオーバーで線がそろうと、きれいに足されます",
	step: "音が急に始まったときの動き。早く 0 に戻るほど締まって聞こえます",
};
const SMALL_FONT = '-apple-system,"Hiragino Sans",sans-serif';

/** The lines, scale and handles of a view: {lines: [{name, color, ys, width, dash, fill}], low, high, unit, limits}. */
function graphContents(view, whole) {
	const { result, figures, design } = speaker;
	const { freqs, ways, volts } = result;
	const many = whole && ways.length > 1;
	const lines = [];
	const add = (name, color, ys, more = {}) => lines.push({ name, color, xs: freqs, ys, width: 2.4, ...more });
	const main = whole ? "var(--ink)" : "var(--hot)";
	const levelsOf = (curve) => curve.map((h) => inDecibels((cAbs(h) * volts) / HEARING_THRESHOLD));
	/** The same curve of a compared design. */
	const beside = (pick, more) => {
		for (const other of comparedDesigns()) add(other.name, other.color, pick(other), { width: 1.7, ...more });
	};
	let unit = "dB";
	let limits = [];
	let low = 0;
	let high = 0;
	let digits = 1;
	if (view === "level") {
		beside((other) =>
			(whole ? other.result.sum : other.result.alone.h).map((h) =>
				inDecibels((cAbs(h) * other.result.volts) / HEARING_THRESHOLD),
			),
		);
		if (many)
			for (const [i, way] of ways.entries())
				add(wayName(i, ways.length), WAY_COLORS[i], levelsOf(way.sound), { width: 1.5 });
		if (whole && design.net.kind === "passive" && ways.some((way) => way.elements.length))
			add("理想のフィルター", "#8d95a1", levelsOf(result.ideal), { width: 1.3, dash: [5, 4] });
		if (result.box.fold && !whole) {
			const { front, air } = ways[0];
			add("コーンの前", WAY_COLORS[0], levelsOf(front), { width: 1.4 });
			add(
				result.design.box.type === "pipe" ? "管の口" : "ホーンの口",
				"#ff7ab8",
				levelsOf(air.map((flow, i) => cMul([0, AIR_DENSITY * freqs[i]], flow))),
				{ width: 1.4 },
			);
		}
		add(many ? "合計" : "この設計", main, levelsOf(whole ? result.sum : result.alone.h), { fill: true });
		const top = Math.max(...lines.flatMap((line) => line.ys.filter((_, i) => line.xs[i] > 15)));
		high = Math.ceil((top + 3) / 5) * 5;
		low = high - 50;
	} else if (view === "phase") {
		unit = "°";
		digits = 0;
		const degrees = (curve) => curve.map(([re, im]) => (Math.atan2(im, re) * 180) / Math.PI);
		if (many)
			for (const [i, way] of ways.entries())
				add(wayName(i, ways.length), WAY_COLORS[i], degrees(way.sound), {
					width: 1.6,
					turns: true,
					over: levelsOf(way.sound),
				});
		else add("この設計", main, degrees(whole ? result.sum : result.alone.h), { turns: true });
		if (many) add("合計", main, degrees(result.sum), { turns: true });
		[low, high] = [-180, 180];
	} else if (view === "ohms") {
		unit = "Ω";
		beside((other) => (whole && other.result.z ? other.result.z : other.result.alone.z).map(cAbs));
		if (many || (whole && !result.z))
			for (const [i, way] of ways.entries())
				add(wayName(i, ways.length), WAY_COLORS[i], way.seen.map(cAbs), { width: 1.5 });
		if (!whole || result.z)
			add(many ? "アンプから見た全体" : "この設計", main, (whole ? result.z : result.alone.z).map(cAbs), {
				fill: true,
			});
		limits = [{ at: design.net.amp * 0.8, text: `${design.net.amp} Ω のアンプの下限` }];
		// The coil alone lifts the top of the range: what matters lies below.
		high = Math.max(20, ...lines.at(-1).ys.filter((_, i) => freqs[i] >= 20 && freqs[i] <= 2000)) * 1.15;
		high = Math.min(high, 120);
	} else if (view === "travel") {
		unit = "mm";
		const { travel, passive } = whole ? figures.whole : figures.alone;
		beside((other) => (whole ? other.figures.whole : other.figures.alone).travel?.curve ?? freqs.map(() => null));
		add(ways.length > 1 ? "低音のコーン" : "コーン", main, travel?.curve ?? freqs.map(() => null), { fill: true });
		const most = result.motor?.xmax ? result.motor.xmax * 1000 : 0;
		if (most) limits = [{ at: most, text: `Xmax ${+most.toFixed(1)} mm` }];
		const heard = (curve) => (curve ?? [1]).filter((_, i) => freqs[i] >= 20);
		high = Math.max(most * 1.4, ...heard(travel?.curve), ...heard(passive?.curve)) * 1.05;
		if (passive) {
			add("パッシブラジエーター", "#8fe3ff", passive.curve, { width: 1.7 });
			const its = design.box.pr.xmax;
			high = Math.max(high, its * 1.1);
			// So near the cone's that both names would lie on each other, one line serves for both.
			if (Math.abs(its - most) > high * 0.08)
				limits.push({ at: its, text: `パッシブの Xmax ${+its.toFixed(1)} mm` });
		}
	} else if (view === "speed") {
		unit = "m/s";
		const { speed } = whole ? figures.whole : figures.alone;
		add("ポートの空気", main, speed?.curve ?? freqs.map(() => null), { fill: true });
		if (speed) limits = [{ at: PORT_SPEED, text: `目安 ${PORT_SPEED} m/s` }];
		high = Math.max(PORT_SPEED * 1.4, speed?.v ?? 0) * 1.08;
	} else if (view === "most") {
		beside((other) => loudest(other.result, whole).levels);
		const { levels } = loudest(result, whole);
		add("最大音圧", main, levels, { fill: true });
		high = Math.ceil((Math.max(...levels.filter((level, i) => level !== null && freqs[i] > 15), 60) + 3) / 5) * 5;
		low = high - 50;
	} else if (view === "delay") {
		unit = "ms";
		const pick = (one) => groupDelay(freqs, whole ? one.sum : one.alone.h).map((seconds) => seconds * 1000);
		beside((other) => pick(other.result));
		const delays = pick(result);
		add("群遅延", main, delays, { fill: true });
		high = Math.max(10, ...delays.filter((_, i) => freqs[i] >= 15)) * 1.1;
		high = Math.min(high, 120);
	} else if (view === "step") {
		unit = "";
		digits = 2;
		const span = speaker.low ? 0.1 : 0.012;
		const rate = speaker.low ? 6000 : 48_000;
		const pick = (one) => {
			const steps = stepResponse(freqs, whole ? one.sum : one.alone.h, rate, speaker.low ? 8192 : 16_384);
			const count = Math.ceil(span * rate);
			const top = Math.max(1e-9, ...steps.subarray(0, count).map(Math.abs));
			return Array.from({ length: count }, (_, i) => steps[i] / top);
		};
		const xs = Array.from({ length: Math.ceil(span * rate) }, (_, i) => (i / rate) * 1000);
		beside((other) => pick(other.result), { xs });
		add("ステップ応答", main, pick(result), { xs });
		[low, high] = [-1.15, 1.15];
	}
	return { lines, low, high, unit, limits, digits, time: view === "step" };
}

function createSpeakerGraph() {
	const canvas = el("canvas", { className: "spkcv", tabIndex: 0 });
	canvas.setAttribute("role", "img");
	const read = el("p", { className: "sr", role: "status" });
	const graph = { canvas, read, at: null, held: null, contents: null, scale: null };
	const css = window.getComputedStyle(document.documentElement);
	const colorOf = (color) =>
		color.startsWith("var(") ? css.getPropertyValue(color.slice(4, -1)).trim() || "#f1f2f4" : color;
	const edges = () =>
		graph.contents?.time ? [0, graph.contents.lines[0].xs.at(-1)] : speaker.low ? [10, 500] : [20, 20_000];
	const frame = () => ({ left: 40, right: 12, top: 12, bottom: 22 });
	const place = (width) => {
		const [low, high] = edges();
		const { left, right } = frame();
		const span = width - left - right;
		return graph.contents?.time
			? { toX: (t) => left + (t / high) * span, toValue: (x) => clamp((x - left) / span, 0, 1) * high }
			: {
					toX: (f) => left + (Math.log(f / low) / Math.log(high / low)) * span,
					toValue: (x) => low * (high / low) ** clamp((x - left) / span, 0, 1),
				};
	};
	/** The lines to take hold of: [{f, name, color, put}]. */
	const handles = () => {
		const { design, step } = speaker;
		if (graph.contents?.time) return [];
		if (step === "box" && ["vented", "passive", "bandpass"].includes(design.box.type))
			return [
				{
					f: design.box.fb,
					name: "共振",
					color: "var(--hot)",
					low: 8,
					high: 300,
					put: (next, f) => (next.box.fb = f),
				},
			];
		if (step === "net" && speaker.view !== "step")
			return design.cross.map((cross, i) => ({
				f: cross.f,
				name: "クロス",
				color: WAY_COLORS[i + 1],
				low: 30,
				high: 18_000,
				put: (next, f) => moveCross(next, i, f),
			}));
		return [];
	};
	const nearHandle = (event) => {
		const rect = canvas.getBoundingClientRect();
		const { toX } = place(rect.width);
		const x = event.clientX - rect.left;
		const near = handles()
			.map((handle, i) => ({ i, away: Math.abs(toX(handle.f) - x) }))
			.sort((a, b) => a.away - b.away)[0];
		return near && near.away < (event.pointerType === "touch" ? 24 : 12) ? near.i : null;
	};
	const pointAt = (event) => {
		const rect = canvas.getBoundingClientRect();
		return place(rect.width).toValue(event.clientX - rect.left);
	};
	canvas.onpointerdown = (event) => {
		const handle = nearHandle(event);
		graph.at = pointAt(event);
		if (handle !== null) {
			event.preventDefault();
			graph.held = handle;
			canvas.setPointerCapture(event.pointerId);
		}
		graph.draw();
	};
	canvas.onpointermove = (event) => {
		graph.at = pointAt(event);
		if (graph.held === null) {
			canvas.style.cursor = nearHandle(event) === null ? "crosshair" : "ew-resize";
			graph.draw();
			return;
		}
		const handle = handles()[graph.held];
		speaker.sliding = true;
		tryDesign((design) => handle.put(design, +clamp(graph.at, handle.low, handle.high).toPrecision(3)));
	};
	const letGo = () => {
		if (graph.held === null) return;
		graph.held = null;
		if (speaker.sliding) {
			speaker.sliding = false;
			setDesign(null, false);
		}
		graph.draw();
	};
	canvas.onpointerup = canvas.onpointercancel = letGo;
	canvas.onpointerleave = () => {
		if (graph.held !== null) return;
		graph.at = null;
		graph.draw();
	};
	canvas.onkeydown = (event) => {
		const way = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
		if (!way) return;
		event.preventDefault();
		const [low, high] = edges();
		if (graph.contents.time) graph.at = clamp((graph.at ?? 0) + (way * high) / 60, low, high);
		else graph.at = clamp((graph.at ?? 100) * 2 ** (way / (event.shiftKey ? 24 : 6)), low, high);
		graph.draw();
		read.textContent = [placeText(), ...readings().map(({ name, text }) => `${name} ${text}`)].join("、");
	};
	const placeText = () => (graph.contents.time ? `${graph.at.toFixed(graph.at < 10 ? 2 : 0)} ms` : hzText(graph.at));
	const readings = () =>
		graph.contents.lines.map((line) => {
			let value;
			if (graph.contents.time)
				value =
					line.ys[clamp(Math.round((graph.at / line.xs.at(-1)) * (line.xs.length - 1)), 0, line.xs.length - 1)];
			else if (line.turns)
				value =
					line.ys[
						clamp(
							Math.round(
								(Math.log(graph.at / line.xs[0]) / Math.log(line.xs.at(-1) / line.xs[0])) *
									(line.xs.length - 1),
							),
							0,
							line.xs.length - 1,
						)
					];
			else value = line.ys.some((y) => y === null) ? null : readCurve(line.xs, line.ys, graph.at);
			return {
				name: line.name,
				color: line.color,
				value,
				text:
					value === null
						? "–"
						: `${value.toFixed(graph.contents.digits).replace("-", "−")} ${graph.contents.unit}`,
			};
		});
	graph.draw = () => {
		const [pen, wide, high, ratio] = fitCanvas(canvas);
		if (!wide || !speaker.result || !graph.contents) return;
		const { contents } = graph;
		const width = wide / ratio;
		const height = high / ratio;
		pen.setTransform(ratio, 0, 0, ratio, 0, 0);
		pen.clearRect(0, 0, width, height);
		const { left, right, top, bottom } = frame();
		const { toX } = place(width);
		// The scale stands still while something moves, unless a curve leaves it.
		const scale =
			speaker.sliding && graph.scale?.view === speaker.view
				? { ...graph.scale, high: Math.max(graph.scale.high, contents.high) }
				: { view: speaker.view, low: contents.low, high: contents.high };
		if (scale.high !== graph.scale?.high && contents.unit === "dB") scale.low = scale.high - 50;
		graph.scale = scale;
		const toY = (value) => top + ((scale.high - value) / (scale.high - scale.low)) * (height - top - bottom);
		pen.font = `10.5px ${SMALL_FONT}`;
		pen.lineWidth = 1;
		const ink = "#848b95";
		const [first, last] = edges();
		if (contents.time) {
			const step = last > 50 ? 20 : 2;
			for (let t = 0; t <= last + 0.01; t += step) {
				pen.fillStyle = "#ffffff10";
				pen.fillRect(toX(t), top, 1, height - top - bottom);
				pen.fillStyle = ink;
				pen.textAlign = "center";
				pen.fillText(`${t}`, clamp(toX(t), left, width - 14), height - 7);
			}
			pen.textAlign = "right";
			pen.fillText("ms", width - 2, height - 7);
		} else
			for (let decade = 10; decade <= 10_000; decade *= 10)
				for (let n = 1; n < 10; n++) {
					const f = decade * n;
					if (f < first || f > last) continue;
					const named = n === 1 || n === 2 || n === 5;
					pen.fillStyle = n === 1 ? "#ffffff1f" : named ? "#ffffff12" : "#ffffff08";
					pen.fillRect(Math.round(toX(f)), top, 1, height - top - bottom);
					if (!named || (width < 420 && !speaker.low && n === 5 && decade > 10)) continue;
					pen.fillStyle = ink;
					pen.textAlign = "center";
					pen.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, clamp(toX(f), left + 6, width - 14), height - 7);
				}
		const span = scale.high - scale.low;
		const step =
			contents.unit === "°"
				? 90
				: contents.time
					? 0.5
					: contents.unit === "dB"
						? 10
						: ([1, 2, 5, 10, 20, 50].find((one) => span / one <= 6) ?? 50);
		pen.textAlign = "right";
		for (let value = Math.ceil(scale.low / step) * step; value <= scale.high + 1e-9; value += step) {
			const y = Math.round(toY(value));
			pen.fillStyle = value === 0 && scale.low < 0 ? "#ffffff2c" : "#ffffff12";
			pen.fillRect(left, y, width - left - right, 1);
			pen.fillStyle = ink;
			pen.fillText(String(+value.toFixed(2)).replace("-", "−"), left - 6, y + 3.5);
		}
		pen.save();
		pen.beginPath();
		pen.rect(left, top - 2, width - left - right, height - top - bottom + 4);
		pen.clip();
		for (const limit of contents.limits) {
			const y = toY(limit.at);
			pen.strokeStyle = "#ff5648b0";
			pen.setLineDash([3, 4]);
			pen.beginPath();
			pen.moveTo(left, y);
			pen.lineTo(width - right, y);
			pen.stroke();
			pen.setLineDash([]);
			pen.fillStyle = "#ff8d82";
			pen.textAlign = "right";
			pen.fillText(limit.text, width - right - 6, y > top + 18 ? y - 5 : y + 13);
		}
		for (const line of contents.lines) {
			pen.beginPath();
			let open = false;
			let before = 0;
			for (let i = 0; i < line.xs.length; i++) {
				const value = line.ys[i];
				const hidden =
					value === null || !Number.isFinite(value) || (line.over && line.over[i] < Math.max(...line.over) - 24);
				if (hidden) {
					open = false;
					continue;
				}
				// A phase that passes 180° starts again below.
				if (line.turns && open && Math.abs(value - before) > 180) open = false;
				const [x, y] = [toX(line.xs[i]), clamp(toY(value), -200, height + 200)];
				if (open) pen.lineTo(x, y);
				else pen.moveTo(x, y);
				open = true;
				before = value;
			}
			const color = colorOf(line.color);
			pen.strokeStyle = color;
			pen.lineWidth = line.width;
			pen.lineJoin = "round";
			pen.setLineDash(line.dash ?? []);
			pen.stroke();
			pen.setLineDash([]);
			if (line.fill && line.ys.every((y) => y !== null)) {
				pen.lineTo(toX(line.xs.at(-1)), height);
				pen.lineTo(toX(line.xs[0]), height);
				const shade = pen.createLinearGradient(0, top, 0, height - bottom);
				shade.addColorStop(0, `${color}2b`);
				shade.addColorStop(1, `${color}00`);
				pen.fillStyle = shade;
				pen.fill();
			}
		}
		// Where the bass ends.
		const { f3, reference } = speaker.figures[speakerWhole() ? "whole" : "alone"];
		if (speaker.view === "level" && f3) {
			const [x, y] = [toX(f3), toY(reference - 3 + inDecibels(speaker.result.volts))];
			pen.fillStyle = colorOf("var(--ink)");
			pen.beginPath();
			pen.arc(x, y, 4, 0, 7);
			pen.fill();
			pen.textAlign = "left";
			pen.strokeStyle = "#0a0b0d";
			pen.lineWidth = 3;
			pen.strokeText(`−3 dB ${hzText(f3)}`, x + 9, y + 13);
			pen.fillText(`−3 dB ${hzText(f3)}`, x + 9, y + 13);
		}
		pen.restore();
		for (const [i, handle] of handles().entries()) {
			const x = toX(handle.f);
			if (x < left || x > width - right) continue;
			const color = colorOf(handle.color);
			pen.strokeStyle = `${color}a0`;
			pen.lineWidth = graph.held === i ? 2 : 1.3;
			pen.beginPath();
			pen.moveTo(x, top);
			pen.lineTo(x, height - bottom);
			pen.stroke();
			// Two or more would run into each other with their names.
			const text = handles().length > 1 ? hzText(handle.f) : `${handle.name} ${hzText(handle.f)}`;
			pen.font = `600 11px ${SMALL_FONT}`;
			const wideText = pen.measureText(text).width + 16;
			const from = clamp(x - wideText / 2, left, width - right - wideText);
			pen.fillStyle = color;
			roundedRect(pen, from, height - bottom - 24, wideText, 20, 10);
			pen.fill();
			pen.fillStyle = "#0d0e11";
			pen.textAlign = "left";
			pen.fillText(text, from + 8, height - bottom - 10);
		}
		if (graph.at !== null && graph.held === null) {
			const x = toX(graph.at);
			pen.fillStyle = "#ffffff66";
			pen.fillRect(x, top, 1, height - top - bottom);
			const rows = readings();
			pen.font = `11px ${SMALL_FONT}`;
			const names = Math.max(...rows.map(({ name }) => pen.measureText(name).width));
			const values = Math.max(...rows.map(({ text }) => pen.measureText(text).width));
			const boxWidth = Math.max(names + values + 40, 84);
			const boxHeight = 24 + rows.length * 16;
			const from = x + 14 + boxWidth > width ? x - 14 - boxWidth : x + 14;
			pen.fillStyle = "#1d2025f2";
			roundedRect(pen, Math.max(2, from), top + 4, boxWidth, boxHeight, 8);
			pen.fill();
			pen.strokeStyle = "#ffffff1c";
			pen.lineWidth = 1;
			pen.stroke();
			pen.fillStyle = "#f1f2f4";
			pen.textAlign = "left";
			pen.font = `600 11px ${SMALL_FONT}`;
			pen.fillText(placeText(), Math.max(2, from) + 10, top + 20);
			pen.font = `11px ${SMALL_FONT}`;
			for (const [i, row] of rows.entries()) {
				const y = top + 36 + i * 16;
				pen.fillStyle = colorOf(row.color);
				pen.fillRect(Math.max(2, from) + 10, y - 6, 9, 3);
				pen.fillStyle = "#c3c9d1";
				pen.textAlign = "left";
				pen.fillText(row.name, Math.max(2, from) + 24, y);
				pen.fillStyle = "#f1f2f4";
				pen.textAlign = "right";
				pen.fillText(row.text, Math.max(2, from) + boxWidth - 10, y);
				if (row.value !== null && Number.isFinite(row.value)) {
					pen.fillStyle = colorOf(row.color);
					pen.beginPath();
					pen.arc(x, clamp(toY(row.value), top, height - bottom), 3.5, 0, 7);
					pen.fill();
				}
			}
		}
	};
	/** Works the curves out again and draws them. */
	graph.refresh = () => {
		if (!speaker.result) return;
		graph.contents = graphContents(speaker.view, speakerWhole());
		canvas.ariaLabel = `${SPEAKER_VIEWS[speaker.view]}のグラフ。左右のキーで読む所を動かせます`;
		graph.draw();
	};
	return graph;
}

/** Units and crossover are heard as a whole; the cabinet is judged by its bass unit alone. */
const speakerWhole = () => speaker.step !== "box";

/** The designs drawn beside the one in hand, worked out once until they change. */
const comparedCache = new Map();
function comparedDesigns() {
	const shown = [
		...(speaker.keptDesign ? [{ id: "kept", design: speaker.keptDesign, name: "残した線" }] : []),
		...savedDesigns()
			.filter(({ id }) => id !== speaker.id && speaker.shown.has(id))
			.map(({ id, design }) => ({ id, design, name: plainName(design.name) })),
	];
	return shown.slice(0, COMPARE_COLORS.length).flatMap(({ id, design, name }, i) => {
		const text = JSON.stringify(design);
		let known = comparedCache.get(id);
		if (known?.text !== text) {
			const result = computeDesign(cleanDesign(design), SPEAKER_FREQS);
			known = {
				text,
				result,
				figures: result && { alone: designFigures(result, false), whole: designFigures(result, true) },
			};
			comparedCache.set(id, known);
		}
		return known.result ? [{ ...known, name, color: COMPARE_COLORS[i] }] : [];
	});
}
