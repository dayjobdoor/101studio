// The equalizer graph: drag a point for frequency and gain, scroll over it for width. Also the gain reduction bar.

const EQ_MIN_HZ = 20;
const EQ_MAX_HZ = 20000;
const EQ_RANGE_DB = 18;

function createEqGraph({ bands, live, set, an: getAnalyser }) {
	const canvas = el("canvas", {
		className: "eqc",
		ariaLabel: "音色の曲線。点を動かすと高さと強さ、点の上でホイールを回すと幅が変わります",
	});
	const frequencyToX = (frequency, width) =>
		(Math.log(frequency / EQ_MIN_HZ) / Math.log(EQ_MAX_HZ / EQ_MIN_HZ)) * width;
	const xToFrequency = (x, width) => EQ_MIN_HZ * (EQ_MAX_HZ / EQ_MIN_HZ) ** (x / width);
	const gainToY = (gain, height) => height / 2 - ((gain / EQ_RANGE_DB) * height) / 2;
	let drag = null;
	let over = null;
	let wheel = 0;
	let bins = null;
	const currentBands = () => (drag?.p ? bands(drag.p) : bands());
	const near = (event) => {
		const rect = canvas.getBoundingClientRect();
		const x = event.clientX - rect.left;
		const y = event.clientY - rect.top;
		let nearestId = null;
		let smallestDistance = 22;
		for (const band of currentBands()) {
			const distance = Math.hypot(frequencyToX(band.f, rect.width) - x, gainToY(band.g ?? 0, rect.height) - y);
			if (distance < smallestDistance) {
				smallestDistance = distance;
				nearestId = band.id;
			}
		}
		return nearestId;
	};
	canvas.onpointerdown = (event) => {
		const id = near(event);
		if (!id) return;
		event.preventDefault();
		canvas.setPointerCapture(event.pointerId);
		drag = { id, p: null };
	};
	canvas.onpointermove = (event) => {
		if (!drag) {
			over = near(event);
			canvas.style.cursor = over ? "grab" : "default";
			return;
		}
		const rect = canvas.getBoundingClientRect();
		const band = currentBands().find((band) => band.id === drag.id);
		const frequency = clamp(
			xToFrequency(clamp(event.clientX - rect.left, 0, rect.width), rect.width),
			band.lo,
			band.hi,
		);
		const gain = clamp(
			((rect.height / 2 - (event.clientY - rect.top)) / (rect.height / 2)) * EQ_RANGE_DB,
			-15,
			band.top ?? 12,
		);
		drag.p = { ...(drag.p || {}), ...band.move(Math.round(frequency), Math.abs(gain) < 0.35 ? 0 : +gain.toFixed(1)) };
		live(drag.p);
	};
	canvas.onpointerup = () => {
		const changes = drag?.p;
		drag = null;
		if (changes) set(changes);
	};
	canvas.onpointercancel = () => {
		drag = null;
	};
	canvas.ondblclick = (event) => {
		const band = bands().find((band) => band.id === near(event));
		if (band) set(band.zero);
	};
	canvas.addEventListener(
		"wheel",
		(event) => {
			const band = bands().find((band) => band.id === near(event));
			if (!band?.wide) return;
			event.preventDefault();
			wheel += event.deltaY;
			if (Math.abs(wheel) > 12) {
				set(band.wide(+clamp(band.q * (wheel > 0 ? 0.9 : 1.11), 0.2, 10).toFixed(2)));
				wheel = 0;
			}
		},
		{ passive: false },
	);
	const draw = () => {
		const [pen, width, height, pixelRatio] = fitCanvas(canvas);
		if (!width) return;
		pen.clearRect(0, 0, width, height);
		pen.font = `${10 * pixelRatio}px -apple-system,sans-serif`;
		pen.lineWidth = pixelRatio;
		for (const frequency of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) {
			pen.fillStyle = "#ffffff12";
			pen.fillRect(frequencyToX(frequency, width), 0, pixelRatio, height);
			pen.fillStyle = "#848b95";
			pen.fillText(
				frequency >= 1000 ? frequency / 1000 + "k" : frequency,
				frequencyToX(frequency, width) + 3 * pixelRatio,
				height - 4 * pixelRatio,
			);
		}
		for (const gain of [-12, -6, 0, 6, 12]) {
			pen.fillStyle = gain ? "#ffffff0e" : "#ffffff30";
			pen.fillRect(0, gainToY(gain, height), width, pixelRatio);
			if (gain) {
				pen.fillStyle = "#848b95";
				pen.fillText(signed(gain), 3 * pixelRatio, gainToY(gain, height) - 2 * pixelRatio);
			}
		}
		const analyser = getAnalyser?.();
		if (analyser) {
			if (bins?.length !== analyser.frequencyBinCount) bins = new Float32Array(analyser.frequencyBinCount);
			analyser.getFloatFrequencyData(bins);
			pen.fillStyle = "#7fb4ff2b";
			pen.beginPath();
			pen.moveTo(0, height);
			for (let x = 0; x <= width; x += 3 * pixelRatio) {
				const i = (xToFrequency(x, width) / (audioCtx.sampleRate / 2)) * bins.length;
				const j = (xToFrequency(x + 3 * pixelRatio, width) / (audioCtx.sampleRate / 2)) * bins.length;
				let level = -140;
				for (let k = i | 0; k <= j && k < bins.length; k++) level = Math.max(level, bins[k]);
				pen.lineTo(
					x,
					height -
						clamp((level + 3 * Math.log2(Math.max(1, xToFrequency(x, width) / 100)) + 100) / 90, 0, 1) * height,
				);
			}
			pen.lineTo(width, height);
			pen.fill();
		}
		const currentBandList = currentBands();
		pen.beginPath();
		for (let x = 0; x <= width; x += 2 * pixelRatio) {
			const frequency = xToFrequency(x, width);
			let total = 0;
			for (const b of currentBandList)
				if (!b.off) total += filterResponseDb(b.type, b.f, b.q ?? 1, b.g ?? 0, frequency, SAMPLE_RATE);
			const y = clamp(gainToY(total, height), -4 * pixelRatio, height + 4 * pixelRatio);
			x ? pen.lineTo(x, y) : pen.moveTo(x, y);
		}
		pen.strokeStyle = "#ffd27a";
		pen.lineWidth = 2 * pixelRatio;
		pen.stroke();
		for (const b of currentBandList) {
			const x = clamp(frequencyToX(b.f, width), 7 * pixelRatio, width - 7 * pixelRatio);
			const y = clamp(gainToY(b.g ?? 0, height), 8 * pixelRatio, height - 8 * pixelRatio);
			const on = (drag?.id ?? over) === b.id;
			pen.beginPath();
			pen.arc(x, y, (on ? 9 : 7) * pixelRatio, 0, 7);
			pen.fillStyle = b.off ? "#3a4048" : b.col;
			pen.fill();
			pen.strokeStyle = "#0b0d10";
			pen.lineWidth = 1.5 * pixelRatio;
			pen.stroke();
			pen.fillStyle = b.off ? "#c3c9d1" : "#0b0d10";
			pen.font = `700 ${9 * pixelRatio}px -apple-system,sans-serif`;
			pen.textAlign = "center";
			pen.fillText(b.id, x, y + 3.2 * pixelRatio);
			pen.textAlign = "start";
		}
	};
	return { c: canvas, draw };
}

// The compressor's current gain reduction.
const gainReductionBar = (get) => {
	const i = el("i");
	const label = el("b");
	const box = el(
		"div",
		{ className: "grb" },
		el("span", { className: "lb", textContent: "効き" }),
		el("span", { className: "grt" }, i),
		label,
	);
	let shownReduction = 0;
	return {
		w: box,
		draw: () => {
			const reduction = Math.min(0, get() || 0);
			shownReduction = reduction < shownReduction ? reduction : shownReduction * 0.9;
			i.style.width = clamp(-shownReduction / 24, 0, 1) * 100 + "%";
			label.textContent = shownReduction < -0.05 ? shownReduction.toFixed(1).replace("-", "−") + " dB" : "0 dB";
		},
	};
};

const compressorKnobs = (get, live, set, def) =>
	[
		["th", "しきい値", -60, 0, 0.5, formatDb, false],
		["ra", "比率", 1, 20, 0.1, (value) => value + " : 1", true],
		["at", "アタック", 0.1, 200, 0.1, formatMs, true],
		["re", "リリース", 5, 1000, 1, formatMs, true],
		["kn", "ニー", 0, 40, 1, (value) => value + " dB", false],
		...("mk" in def ? [["mk", "持ち上げ", -12, 24, 0.1, formatDb, false, 0]] : []),
	].map(([key, label, min, max, stepSize, format, log, mid = null]) =>
		fineKnob({
			l: label,
			min,
			max,
			st: stepSize,
			f: format,
			log,
			mid,
			def: def[key],
			get: () => get()[key],
			live: (value) => live({ ...get(), [key]: value }),
			set: (value) => set({ ...get(), [key]: value }),
		}),
	);
