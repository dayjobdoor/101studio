// Draws the DJ page's canvases: zoomed waveforms, overviews, platters and meters.

const zoomCanvas = $("waves");
let zoomSeconds = 5;

const zoomWaves = (factor) => {
	zoomSeconds = clamp(zoomSeconds * factor, 1.5, 24);
	needsRedraw = true;
};

$("wIn").onclick = () => zoomWaves(1 / 1.5);
$("wOut").onclick = () => zoomWaves(1.5);

zoomCanvas.addEventListener(
	"wheel",
	(event) => {
		event.preventDefault();
		zoomWaves(Math.exp(clamp(event.deltaY, -60, 60) * 0.006));
	},
	{ passive: false },
);

function fitCanvas(canvas) {
	const pixelRatio = devicePixelRatio || 1;
	const width = Math.round(canvas.clientWidth * pixelRatio);
	const height = Math.round(canvas.clientHeight * pixelRatio);
	if (canvas.width !== width || canvas.height !== height) {
		canvas.width = width;
		canvas.height = height;
	}
	return [canvas.getContext("2d"), width, height, pixelRatio];
}

function waveLevels(wave, from, until) {
	let full = 0;
	let low = 0;
	let mid = 0;
	let high = 0;
	for (let i = Math.max(0, from); i < until && i < wave.full.length; i++) {
		full = Math.max(full, wave.full[i]);
		low = Math.max(low, wave.low[i]);
		mid = Math.max(mid, wave.mid[i]);
		high = Math.max(high, wave.high[i]);
	}
	mid *= 1.5;
	high *= 2.2;
	const x = Math.max(low, mid, high, 0.001);
	const channelOf = (band) => Math.round((50 + (205 * band) / x) / 15) * 15;
	return [full, `rgb(${channelOf(low)},${channelOf(mid)},${channelOf(high)})`];
}

function drawZoomedWaves() {
	const [pen, width, height, pixelRatio] = fitCanvas(zoomCanvas);
	if (!width || !height) return;
	pen.clearRect(0, 0, width, height);
	const mid = height / 2; // Deck A stands on the center line and deck B hangs from it, so the kicks meet when in time.
	for (const deck of [deckA, deckB]) {
		if (!deck.wave) continue;
		const up = deck === deckA ? -1 : 1;
		const y0 = up < 0 ? 0 : mid;
		const position = deck.heard();
		const per = (zoomSeconds * deck.rate) / width;
		const halfHeight = mid * 0.9;
		const top = deck.wave.top;
		const col = pixelRatio;
		if (deck.loop) {
			pen.fillStyle = DECK_COLORS[deck.id] + "40";
			pen.fillRect(width / 2 + (deck.loop.a - position) / per, y0, (deck.loop.b - deck.loop.a) / per, mid);
		}
		const slotsPerColumn = col * per * PEAKS_PER_SECOND;
		const base = Math.floor(((position - (width / 2) * per) * PEAKS_PER_SECOND) / slotsPerColumn);
		for (let k = base; ; k++) {
			const columnTime = (k * slotsPerColumn) / PEAKS_PER_SECOND;
			const x = width / 2 + (columnTime - position) / per;
			if (x > width) break;
			if (columnTime < 0 || columnTime >= deck.dur) continue;
			const [peak, color] = waveLevels(
				deck.wave,
				(k * slotsPerColumn) | 0,
				Math.max(((k * slotsPerColumn) | 0) + 1, ((k + 1) * slotsPerColumn) | 0),
			);
			const level = Math.min(1, peak / top) ** 0.85;
			pen.fillStyle = color;
			pen.fillRect(x, up < 0 ? mid - level * halfHeight : mid, col + 0.5, level * halfHeight);
		}
		for (let b = Math.ceil(deck.bn(position - (width / 2) * per) - 1e-6); ; b++) {
			const beatTime = deck.bt(b);
			const x = width / 2 + (beatTime - position) / per;
			if (x > width) break;
			if (beatTime < 0 || beatTime > deck.dur) continue;
			const bar = deck.grid === 4 && b % 4 === 0;
			pen.fillStyle = bar ? "#fffc" : "#fff5";
			pen.fillRect(x, y0, pixelRatio, bar ? mid : mid * 0.14);
		}
		deck.hot.forEach((cue, i) => {
			if (cue == null) return;
			const x = width / 2 + (cue - position) / per;
			pen.fillStyle = CUE_COLORS[i];
			pen.fillRect(x, y0, 2 * pixelRatio, mid);
			pen.fillRect(x, up < 0 ? 0 : height - 14 * pixelRatio, 15 * pixelRatio, 14 * pixelRatio);
			pen.fillStyle = "#000";
			pen.font = `600 ${11 * pixelRatio}px sans-serif`;
			pen.fillText(i + 1, x + 4 * pixelRatio, up < 0 ? 11 * pixelRatio : height - 3 * pixelRatio);
		});
		// The deck's label and the beat within the bar.
		const by = up < 0 ? 8 * pixelRatio : height - 8 * pixelRatio - 18 * pixelRatio;
		const nearestBeat = deck.bn(position);
		const beat = mod(Math.floor(nearestBeat + 1e-6), 4);
		const turn = deck.turns.find((x) => x.t > position + 0.05);
		pen.fillStyle = "#0a0b0dcc";
		roundedRect(pen, 8 * pixelRatio, by, 88 * pixelRatio, 18 * pixelRatio, 4 * pixelRatio);
		pen.fill();
		pen.fillStyle = DECK_COLORS[deck.id];
		pen.font = `700 ${11 * pixelRatio}px -apple-system,sans-serif`;
		pen.fillText(deck.id, 14 * pixelRatio, by + 13 * pixelRatio);
		for (let i = 0; i < 4; i++) {
			pen.fillStyle = (deck.playing || deck.scr) && i === beat ? (i ? DECK_COLORS[deck.id] : "#fff") : "#ffffff2e";
			roundedRect(
				pen,
				(29 + i * 16) * pixelRatio,
				by + 6 * pixelRatio,
				12 * pixelRatio,
				6 * pixelRatio,
				2 * pixelRatio,
			);
			pen.fill();
		}
		if (turn) {
			const left = Math.ceil(deck.bn(turn.t) - nearestBeat - 1e-6);
			const x = width / 2 + (turn.t - position) / per;
			const color = turn.up ? "#5fd38a" : "#7db8ff";
			pen.fillStyle = color;
			if (x < width) pen.fillRect(x - pixelRatio, y0, 2 * pixelRatio, mid);
			if (left <= 64 && deck.playing) {
				pen.font = `600 ${11 * pixelRatio}px -apple-system,"Hiragino Sans",sans-serif`;
				const text = `${turn.up ? "盛り上がり" : "落ち着く"} ${left}拍`;
				pen.fillStyle = "#0a0b0dcc";
				roundedRect(
					pen,
					102 * pixelRatio,
					by,
					pen.measureText(text).width + 12 * pixelRatio,
					18 * pixelRatio,
					4 * pixelRatio,
				);
				pen.fill();
				pen.fillStyle = color;
				pen.fillText(text, 108 * pixelRatio, by + 13 * pixelRatio);
			}
		}
	}
	const shade = pen.createLinearGradient(0, 0, width, 0);
	for (const [stop, color] of [
		[0, "#070809d0"],
		[0.09, "#07080900"],
		[0.91, "#07080900"],
		[1, "#070809d0"],
	])
		shade.addColorStop(stop, color);
	pen.fillStyle = shade;
	pen.fillRect(100 * pixelRatio, 0, width, height);
	pen.fillStyle = "#000";
	pen.fillRect(0, mid - pixelRatio, width, 2 * pixelRatio);
	pen.fillStyle = "#ff4133";
	pen.fillRect(width / 2 - pixelRatio, 0, 2 * pixelRatio, height);
	for (const [y, direction] of [
		[0, 1],
		[height, -1],
	]) {
		pen.beginPath();
		pen.moveTo(width / 2 - 6 * pixelRatio, y);
		pen.lineTo(width / 2 + 6 * pixelRatio, y);
		pen.lineTo(width / 2, y + direction * 7 * pixelRatio);
		pen.fill();
	}
}

function drawOverview(deck) {
	const [pen, width, height, pixelRatio] = fitCanvas(deck.q.over);
	if (!width || !height) return;
	pen.clearRect(0, 0, width, height);
	if (!deck.wave) return;
	const slots = deck.wave.full.length;
	const x0 = (deck.heard() / deck.dur) * width;
	if (deck.ow !== deck.wave || deck.oc?.width !== width) {
		deck.ow = deck.wave;
		deck.oc = el("canvas", { width: width, height: height });
		const pen = deck.oc.getContext("2d");
		for (let x = 0; x < width; x += 2 * pixelRatio) {
			const [peak, color] = waveLevels(
				deck.wave,
				((x / width) * slots) | 0,
				(((x + 2 * pixelRatio) / width) * slots) | 0,
			);
			const level = Math.min(1, peak / deck.wave.top) ** 0.9;
			pen.fillStyle = color;
			pen.fillRect(x, height - level * height * 0.95, 1.6 * pixelRatio, level * height * 0.95);
		}
	}
	pen.drawImage(deck.oc, 0, 0);
	pen.fillStyle = "#070809b0";
	pen.fillRect(0, 0, x0, height);
	{
		let on = !(deck.turns[0]?.up ?? 0);
		let x = 0;
		for (const turn of [...deck.turns, { t: deck.dur }]) {
			const endX = (turn.t / deck.dur) * width;
			pen.fillStyle = on ? DECK_COLORS[deck.id] : "#ffffff38";
			pen.fillRect(x, height - 3 * pixelRatio, Math.max(0, endX - x - pixelRatio), 3 * pixelRatio);
			x = endX;
			on = !!turn.up;
		}
	}
	if (deck.loop) {
		pen.fillStyle = DECK_COLORS[deck.id] + "66";
		pen.fillRect((deck.loop.a / deck.dur) * width, 0, ((deck.loop.b - deck.loop.a) / deck.dur) * width, height);
	}
	deck.hot.forEach((cue, i) => {
		if (cue != null) {
			pen.fillStyle = CUE_COLORS[i];
			pen.fillRect((cue / deck.dur) * width, 0, 2 * pixelRatio, height);
		}
	});
	pen.fillStyle = "#fff";
	pen.fillRect(x0 - pixelRatio, 0, 2 * pixelRatio, height);
}

function drawPlatter(deck) {
	const [pen, width, height, pixelRatio] = fitCanvas(deck.q.plat);
	if (!width) return;
	pen.clearRect(0, 0, width, height);
	const radius = width / 2;
	const color = DECK_COLORS[deck.id];
	const position = deck.heard();
	const needle = (position / 1.8) * 2 * Math.PI - Math.PI / 2;
	const ring = (rad, lineWidth, start, end, col) => {
		pen.strokeStyle = col;
		pen.lineWidth = lineWidth;
		pen.beginPath();
		pen.arc(radius, radius, rad, start, end);
		pen.stroke();
	};
	pen.fillStyle = "#050607";
	pen.beginPath();
	pen.arc(radius, radius, radius - pixelRatio, 0, 7);
	pen.fill();
	const sheen = pen.createConicGradient(needle, radius, radius);
	for (let i = 0; i <= 8; i++) sheen.addColorStop(i / 8, i % 4 === 1 ? "#2f343b" : "#15171a");
	pen.fillStyle = sheen;
	pen.beginPath();
	pen.arc(radius, radius, radius * 0.87, 0, 7);
	pen.fill();
	for (let q = 0.6; q < 0.86; q += 0.035) ring(radius * q, pixelRatio * 0.6, 0, 7, "#0006");
	const top = -Math.PI / 2;
	const rim = radius * 0.93;
	const lineWidth = radius * 0.055;
	ring(rim, lineWidth, 0, 7, "#23272c");
	if (deck.dur) {
		ring(rim, lineWidth, top, top + (2 * Math.PI * position) / deck.dur, color);
		deck.hot.forEach((cue, i) => {
			if (cue != null) {
				const x = top + (2 * Math.PI * cue) / deck.dur;
				ring(rim, lineWidth * 1.5, x - 0.025, x + 0.025, CUE_COLORS[i]);
			}
		});
	}
	pen.lineCap = "round";
	pen.strokeStyle = "#fff";
	pen.lineWidth = radius * 0.045;
	pen.beginPath();
	pen.moveTo(radius + Math.cos(needle) * radius * 0.64, radius + Math.sin(needle) * radius * 0.64);
	pen.lineTo(radius + Math.cos(needle) * radius * 0.83, radius + Math.sin(needle) * radius * 0.83);
	pen.stroke();
	pen.lineCap = "butt";
	const shade = pen.createLinearGradient(0, radius * 0.45, 0, radius * 1.55);
	shade.addColorStop(0, "#1f2328");
	shade.addColorStop(1, "#121417");
	pen.fillStyle = shade;
	pen.beginPath();
	pen.arc(radius, radius, radius * 0.56, 0, 7);
	pen.fill();
	ring(radius * 0.56, pixelRatio, 0, 7, deck.playing ? color : "#3a4048");
	pen.textAlign = "center";
	pen.fillStyle = deck.pct ? color : "#eef0f2";
	pen.font = `600 ${radius * 0.32}px -apple-system,"SF Pro Display",sans-serif`;
	pen.fillText(Math.round(deck.tempoAt(position) * deck.rate), radius, radius * 1.02);
	pen.fillStyle = "#9ba1aa";
	pen.font = `500 ${radius * 0.13}px -apple-system,sans-serif`;
	pen.fillText("BPM", radius, radius * 0.7);
	pen.fillStyle = "#eef0f2";
	pen.font = `500 ${radius * 0.17}px -apple-system,sans-serif`;
	pen.fillText(formatTime(position), radius, radius * 1.27);
	const rem = Math.max(0, deck.dur - position);
	deck.q.rem.textContent = deck.dur ? "−" + formatTime(rem) : "";
	deck.q.rem.classList.toggle("end", deck.playing && rem < 20);
}

const meterSamples = new Float32Array(1024);

const analyserPeak = (analyser) => {
	analyser.getFloatTimeDomainData(meterSamples);
	let peak = 0;
	for (let i = 0; i < analyser.fftSize; i++) peak = Math.max(peak, Math.abs(meterSamples[i]));
	return Math.min(1, peak);
};

function drawDj() {
	drawZoomedWaves();
	for (const deck of [deckA, deckB]) {
		drawOverview(deck);
		drawPlatter(deck);
		setMeter($("m" + deck.id), audioCtx && (deck.playing || deck.scr) ? analyserPeak(deck.n.an) : 0);
	}
}

{
	let grabbed = null;
	zoomCanvas.onpointerdown = (event) => {
		const rect = zoomCanvas.getBoundingClientRect();
		const deck = event.clientY - rect.top < rect.height / 2 ? deckA : deckB;
		if (!deck.buffer) return;
		grabbed = { d: deck, x: event.clientX, k: (zoomSeconds * deck.rate) / rect.width };
		zoomCanvas.setPointerCapture(event.pointerId);
		deck.grab();
	};
	zoomCanvas.onpointermove = (event) => {
		if (grabbed) {
			grabbed.d.drag((grabbed.x - event.clientX) * grabbed.k);
			grabbed.x = event.clientX;
		}
	};
	zoomCanvas.onpointerup = zoomCanvas.onpointercancel = () => {
		if (grabbed) {
			grabbed.d.drop();
			grabbed = null;
		}
	};
}
