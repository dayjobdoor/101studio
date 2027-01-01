// Shifts pitch and keeps the length: resample, then stretch back.

const RESAMPLE_REACH = 16; // Samples of the source to each side, at the cutoff.
const RESAMPLE_STEPS = 512;

/** Reads a sound `ratio` times as fast. What would lie above the highest frequency is taken out, not folded back. */
function resampleBy(x, ratio) {
	const cutoff = Math.min(1, 0.97 / ratio);
	const reach = Math.ceil(RESAMPLE_REACH / cutoff);
	// A sinc under a Blackman window, as a table that is read between its points.
	const table = new Float32Array(reach * RESAMPLE_STEPS + 2);
	for (let i = 0; i <= reach * RESAMPLE_STEPS; i++) {
		const away = i / RESAMPLE_STEPS;
		const angle = Math.PI * away * cutoff;
		const turn = (Math.PI * away) / reach;
		table[i] = cutoff * (i ? Math.sin(angle) / angle : 1) * (0.42 + 0.5 * Math.cos(turn) + 0.08 * Math.cos(2 * turn));
	}
	const y = new Float32Array(Math.max(1, Math.round(x.length / ratio)));
	for (let i = 0; i < y.length; i++) {
		const position = i * ratio;
		const from = Math.max(0, Math.ceil(position - reach));
		const until = Math.min(x.length - 1, Math.floor(position + reach));
		let sum = 0;
		for (let j = from; j <= until; j++) {
			const place = Math.abs(position - j) * RESAMPLE_STEPS;
			const k = place | 0;
			sum += x[j] * (table[k] + (table[k + 1] - table[k]) * (place - k));
		}
		y[i] = sum;
	}
	return y;
}

function shiftPitch(chs, sampleRate, semi) {
	const ratio = 2 ** (semi / 12);
	return timeStretch(
		chs.map((x) => resampleBy(x, ratio)),
		sampleRate,
		chs[0].length,
	);
}
