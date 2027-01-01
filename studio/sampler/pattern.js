// Draws the pattern overview: one row per pad that plays.

const patternCanvas = $("patt");

const usedPads = () => {
	const stepCount = patternBars() * 16;
	const used = [];
	for (let i = 0; i < 32; i++)
		if (padAt(i) && (i === samplerState.sel || hasSteps(sequenceOf(i).slice(0, stepCount)))) used.push(i);
	return used;
};

/** The pattern as a source for a clip or a pad: the pads that play in it, as they are now, and their steps. Null when empty. */
function patternSource() {
	const bars = patternBars();
	const pads = {};
	const steps = {};
	for (let i = 0; i < 32; i++) {
		const pad = padAt(i);
		const stepText = sequenceOf(i).slice(0, bars * 16);
		if (!pad || pad.mute || !hasSteps(stepText)) continue;
		pads[i] = deepCopy(pad);
		steps[i] = stepText;
	}
	return Object.keys(steps).length ? { t: "seq", bars, swing: +project.swing || 0, pads, steps } : null;
}

const PATTERN_ROW_HEIGHT = 17;

function drawPattern(cur) {
	const used = usedPads();
	const stepCount = patternBars() * 16;
	const cssHeight = Math.max(1, used.length) * PATTERN_ROW_HEIGHT + 6;
	if (patternCanvas.style.height !== cssHeight + "px") patternCanvas.style.height = cssHeight + "px";
	const [pen, width, height, pixelRatio] = fitCanvas(patternCanvas);
	if (!width) return;
	pen.clearRect(0, 0, width, height);
	const labelsWidth = 86 * pixelRatio;
	const stepWidth = (width - labelsWidth - 5 * pixelRatio) / stepCount;
	const big = stepCount <= 16 ? 2 : 1;
	used.forEach((i, row) => {
		const pad = padAt(i);
		const y = (3 + row * PATTERN_ROW_HEIGHT) * pixelRatio;
		const stepText = sequenceOf(i);
		const sel = i === samplerState.sel;
		if (sel) {
			pen.fillStyle = "#ffffff14";
			pen.fillRect(0, y, width, PATTERN_ROW_HEIGHT * pixelRatio);
		}
		pen.fillStyle = sel ? "#fff" : "#aca69d";
		pen.font = `${sel ? 600 : 400} ${11 * pixelRatio}px -apple-system,"Hiragino Sans",sans-serif`;
		pen.fillText(`${"AB"[i >> 4]}${(i % 16) + 1} ${pad.name}`, 8 * pixelRatio, y + 12 * pixelRatio, 74 * pixelRatio);
		for (let k = 0; k < stepCount; k++) {
			const mark = stepText[k];
			const on = mark !== ".";
			pen.globalAlpha = on && pad.mute ? 0.3 : 1;
			pen.fillStyle = on ? padColor(pad) : k % 8 < 4 ? "#ffffff17" : "#ffffff0b";
			const barHeight = on ? ({ x: 0.72, X: 1, o: 0.42 }[mark] ?? 0.72) : 1;
			roundedRect(
				pen,
				labelsWidth + k * stepWidth + big * pixelRatio * 0.5,
				y + (3 + (PATTERN_ROW_HEIGHT - 6) * (1 - barHeight)) * pixelRatio,
				stepWidth - big * pixelRatio,
				(PATTERN_ROW_HEIGHT - 6) * barHeight * pixelRatio,
				2 * pixelRatio,
			);
			pen.fill();
		}
		pen.globalAlpha = 1;
	});
	if (samplerState.playing && cur >= 0) {
		pen.fillStyle = "#ffffffcc";
		pen.fillRect(labelsWidth + cur * stepWidth, 0, 1.5 * pixelRatio, height);
	}
}

patternCanvas.onclick = (event) => {
	const rect = patternCanvas.getBoundingClientRect();
	const i = usedPads()[Math.floor((event.clientY - rect.top - 3) / PATTERN_ROW_HEIGHT)];
	if (i != null) {
		samplerState.sel = i;
		samplerState.bank = i >> 4;
		renderSampler();
	}
};

$("sCopy").onclick = () => {
	const to = [1, 2, 3, 0]
		.map((further) => (samplerState.slot + further) % 4)
		.find(
			(i) => i !== samplerState.slot && !Array.from({ length: 32 }, (_, pad) => sequenceOf(pad, i)).some(hasSteps),
		);
	if (to == null) {
		showToast("空いているパターンがありません。", true);
		return;
	}
	const changes = {};
	for (let i = 0; i < 32; i++) if (hasSteps(sequenceOf(i))) changes[sequenceKey(i, to)] = sequenceOf(i);
	if (!Object.keys(changes).length) {
		showToast("このパターンは空です。");
		return;
	}
	commit(changes);
	if (samplerState.playing) samplerState.want = to;
	else samplerState.slot = to;
	renderSampler();
	showToast(`パターン ${"ABCD"[to]} に複製しました。`);
};
