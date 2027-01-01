// Turns a hummed melody into notes: steady stretches of pitch, tuned to each other and quantized to sixteenths.

function hummingToNotes(x, sampleRate, bpm) {
	const windowSize = Math.round(sampleRate * 0.05);
	const hop = Math.round(sampleRate * 0.01);
	const raw = [];
	const levels = [];
	for (let i = 0; i + windowSize < x.length; i += hop) {
		const pitch = detectPitch(x.subarray(i, i + windowSize), sampleRate, 70, 1000);
		levels.push(pitch.level);
		raw.push(pitch.hz && pitch.clear > 0.72 ? 69 + 12 * Math.log2(pitch.hz / 440) : null);
	}
	const med = raw.map((_, i) => {
		const neighbours = raw
			.slice(Math.max(0, i - 2), i + 3)
			.filter((v) => v != null)
			.sort((p, q) => p - q);
		return neighbours.length >= 3 ? neighbours[neighbours.length >> 1] : null;
	});
	let sumX = 0;
	let sumY = 0;
	for (const midi of med)
		if (midi != null) {
			sumX += Math.cos(2 * Math.PI * midi);
			sumY += Math.sin(2 * Math.PI * midi);
		}
	const off = Math.atan2(sumY, sumX) / 2 / Math.PI;
	// The same pitch sung twice: the sound sinks for a moment and comes back.
	const resung = (i) => {
		const around = (from, to) => Math.max(...levels.slice(Math.max(0, i + from), Math.max(0, i + to)), 0);
		return (
			levels[i] <= (levels[i - 1] ?? 0) &&
			levels[i] < (levels[i + 1] ?? 0) &&
			levels[i] < 0.62 * Math.min(around(-9, 0), around(1, 10))
		);
	};
	const seg = [];
	let cur = null;
	let gap = 0;
	let away = 0;
	const end = (i) => {
		if (cur && cur.v.length >= 8) {
			const sorted = cur.v.toSorted((p, q) => p - q);
			seg.push([cur.a * 0.01, i * 0.01, Math.round(sorted[sorted.length >> 1] - off)]);
		}
		cur = null;
		away = 0;
	};
	med.forEach((m, i) => {
		if (m == null) {
			if (cur && ++gap > 5) end(i - gap);
			return;
		}
		gap = 0;
		if (cur && cur.v.length >= 8 && resung(i)) end(i);
		if (!cur) {
			cur = { a: i, v: [m] };
			return;
		}
		const recent = cur.v.slice(-12).reduce((p, q) => p + q, 0) / Math.min(12, cur.v.length);
		if (Math.abs(m - recent) > 0.62) {
			if (++away > 4) {
				const splitAt = i - away + 1;
				end(splitAt);
				cur = { a: splitAt, v: med.slice(splitAt, i + 1).filter((v) => v != null) };
				away = 0;
			}
		} else {
			away = 0;
			cur.v.push(m);
		}
	});
	end(med.length);
	if (!seg.length) return [];
	const stepSeconds = 60 / bpm / 4;
	const startTime = seg[0][0];
	const out = [];
	for (const [a, b, midi] of seg) {
		const step = Math.round((a - startTime) / stepSeconds);
		const length = Math.max(1, Math.round((b - a) / stepSeconds));
		const previous = out.at(-1);
		if (previous && previous[0] === step) {
			if (length > previous[1]) {
				previous[1] = length;
				previous[2] = midi;
			}
			continue;
		}
		if (previous && previous[0] + previous[1] > step) previous[1] = Math.max(1, step - previous[0]);
		out.push([step, length, midi]);
	}
	return out;
}
