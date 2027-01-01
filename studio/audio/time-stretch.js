// Changes a sound's length and keeps its pitch: a phase vocoder that leaves the hits alone. Around a hit
// time runs as it did, so that it stays sharp; the difference is made up between hits. Each partial goes on from its own
// phase, with the bins around it turned along (identity phase locking), and both channels turn alike, so the stereo image holds.

// Low notes lie close together and need a long look to be told apart; above them a short one keeps the sound crisp.
const STRETCH_CROSSOVER = [330, 470]; // Hz
const STRETCH_BANDS = [
	{ size: 8192, low: true },
	{ size: 4096, low: false },
];

/** `to`: where a sample of the source goes in the output; asked at the hits, straight between them. */
function timeStretch(chs, sampleRate, len, to = (time) => (time * len) / chs[0].length) {
	const length = chs[0].length;
	const out = chs.map(() => new Float32Array(len));
	const edge = 0.03 * sampleRate;
	// Old stereo records have the drums on one side alone.
	const both = chs.length > 1 ? chs[0].map((sample, i) => (sample + chs[1][i]) / 2) : chs[0];
	const hits = [
		0,
		...Array.from(detectOnsets(asMonoBuffer(both, sampleRate)), (time) => Math.round(time * sampleRate)).filter(
			(time) => time > edge && time < length - edge,
		),
		length,
	];
	const places = hits.map(to);
	for (const band of STRETCH_BANDS) stretchBand(chs, out, stretchMap(hits, places, band.size), band, sampleRate);
	return out;
}

/** Adds one band of the stretched sound to `out`. */
function stretchBand(chs, out, { sourceAt, starts }, { size, low }, sampleRate) {
	const left = chs[0];
	const right = chs[1] ?? chs[0];
	const length = left.length;
	const len = out[0].length;
	const hop = size / 4;
	const [from, until] = STRETCH_CROSSOVER.map((hz) => (hz / sampleRate) * size);
	const share = Float64Array.from({ length: size / 2 + 1 }, (_, k) => {
		const above = clamp((k - from) / (until - from), 0, 1);
		return low ? 1 - above : above;
	});
	// The bins that are heard, with a few more for the partials at the edge.
	const lowest = low ? 0 : Math.max(0, Math.floor(from) - 8);
	const highest = low ? Math.ceil(until) + 8 : size / 2;
	const half = size / 2;
	const transform = fourierOf(size);
	const window = Float64Array.from({ length: size }, (_, i) =>
		Math.sqrt(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size)),
	);
	const complex = () => [new Float64Array(size), new Float64Array(size)];
	/** The spectrum around a sample, left in the real part and right in the imaginary one. */
	const spectrum = (center, [re, im]) => {
		const from = Math.round(center) - half;
		for (let i = 0; i < size; i++) {
			const at = from + i;
			const inside = at >= 0 && at < length;
			re[i] = inside ? left[at] * window[i] : 0;
			im[i] = inside ? right[at] * window[i] : 0;
		}
		transform(re, im, 1);
	};
	const power = ([re, im], into) => {
		for (let k = Math.max(0, lowest - 2); k <= Math.min(half, highest + 2); k++) {
			const j = (size - k) % size;
			into[k] = re[k] * re[k] + im[k] * im[k] + re[j] * re[j] + im[j] * im[j];
		}
		return into;
	};

	const now = complex();
	const before = complex();
	const struck = complex();
	const last = complex(); // What was written a hop ago.
	const sound = complex();
	const loud = new Float64Array(half + 1);
	const hitLoud = new Float64Array(half + 1);
	const peaks = new Int32Array(half + 1);
	let nextHit = 0;
	let first = true;
	for (let center = -half + hop; center < len + half; center += hop) {
		const source = sourceAt(center);
		spectrum(source, now);
		power(now, loud);
		let hit = null;
		while (nextHit < starts.length && starts[nextHit][0] <= center) hit = starts[nextHit++][1];
		if (hit != null) {
			spectrum(hit + size / 8, struck);
			power(struck, hitLoud);
		}
		if (!first) spectrum(source - hop, before);

		let peakCount = 0;
		for (let k = lowest; k <= highest; k++) {
			const here = loud[k];
			if (
				here > 1e-12 &&
				here >= (loud[k - 1] ?? 0) &&
				here >= (loud[k - 2] ?? 0) &&
				here > (loud[k + 1] ?? 0) &&
				here > (loud[k + 2] ?? 0)
			)
				peaks[peakCount++] = k;
		}
		let begin = lowest;
		for (let p = 0; p < peakCount; p++) {
			const peak = peaks[p];
			// A partial's bins reach to the quietest one before the next partial.
			let end = highest;
			if (p + 1 < peakCount) {
				end = peak;
				for (let k = peak + 1; k < peaks[p + 1]; k++) if (loud[k] < loud[end]) end = k;
			}
			let turnRe = 1;
			let turnIm = 0;
			// What a hit makes louder starts anew with it; the rest sounds on.
			if (!first && !(hit != null && hitLoud[peak] > 4 * loud[peak])) {
				const j = (size - peak) % size;
				const [lastRe, lastIm] = last;
				const [oldRe, oldIm] = before;
				turnRe =
					lastRe[peak] * oldRe[peak] + lastIm[peak] * oldIm[peak] + lastRe[j] * oldRe[j] + lastIm[j] * oldIm[j];
				turnIm =
					lastIm[peak] * oldRe[peak] - lastRe[peak] * oldIm[peak] - lastIm[j] * oldRe[j] + lastRe[j] * oldIm[j];
				const amount = Math.hypot(turnRe, turnIm);
				if (amount > 1e-18) {
					turnRe /= amount;
					turnIm /= amount;
				} else [turnRe, turnIm] = [1, 0];
			}
			// The first and the last bin have no mirror image: turned, they would mix the channels.
			for (let k = Math.max(1, begin); k <= Math.min(half - 1, end); k++) {
				turnBin(now, k, turnRe, turnIm);
				turnBin(now, size - k, turnRe, -turnIm);
			}
			begin = end + 1;
		}
		first = false;

		for (const part of [0, 1]) {
			last[part].set(now[part]);
			for (let k = 0; k <= half; k++) {
				sound[part][k] = now[part][k] * share[k];
				if (k > 0 && k < half) sound[part][size - k] = now[part][size - k] * share[k];
			}
		}
		transform(sound[0], sound[1], -1);
		const start = center - half;
		for (let i = Math.max(0, -start); i < size && start + i < len; i++) {
			const weight = window[i] / size / 2; // Four windows lie over each sample and add up to 2.
			out[0][start + i] += sound[0][i] * weight;
			if (out[1]) out[1][start + i] += sound[1][i] * weight;
		}
	}
}

function turnBin([re, im], k, turnRe, turnIm) {
	const real = re[k];
	re[k] = real * turnRe - im[k] * turnIm;
	im[k] = real * turnIm + im[k] * turnRe;
}

/**
 * The way back from output to source: at each hit time runs at its own speed for as long as a frame hears it, or for a third
 * of the way to its neighbours. `starts`: [output sample where that begins, the hit in the source].
 */
function stretchMap(hits, places, size) {
	const reach = size / 2;
	const knots = [];
	const starts = [];
	hits.forEach((hit, i) => {
		const room = (other) =>
			other in hits
				? Math.max(
						0,
						Math.min(reach, 0.35 * Math.abs(hits[other] - hit), 0.35 * Math.abs(places[other] - places[i])),
					)
				: size;
		const [early, late] = [room(i - 1), room(i + 1)];
		knots.push([places[i] - early, hit - early], [places[i] + late, hit + late]);
		if (i < hits.length - 1) starts.push([places[i] - early, hit]);
	});
	let at = 0;
	const sourceAt = (place) => {
		while (at < knots.length - 2 && knots[at + 1][0] < place) at++;
		const [[fromPlace, fromSource], [toPlace, toSource]] = [knots[at], knots[at + 1]];
		return fromSource + ((place - fromPlace) * (toSource - fromSource)) / Math.max(1e-9, toPlace - fromPlace);
	};
	return { sourceAt, starts };
}
