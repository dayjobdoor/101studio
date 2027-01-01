// Complex numbers as [real, imaginary], and the curves of a loudspeaker over frequency: grids, interpolation, minimum phase
// and the step response. SI units throughout, except where a name says otherwise.

/** Dry air at 20 °C: density in kg/m³ and the speed of sound in m/s. */
const AIR_DENSITY = 1.204;
const SOUND_SPEED = 343.2;
/** What 0 dB SPL is, in pascals. */
const HEARING_THRESHOLD = 2e-5;

function cAdd(a, b) {
	return [a[0] + b[0], a[1] + b[1]];
}
function cMul(a, b) {
	return [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
}
function cDiv(a, b) {
	const d = b[0] * b[0] + b[1] * b[1] || 1e-300;
	return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d];
}
function cAbs(a) {
	return Math.hypot(a[0], a[1]);
}
/** Two impedances side by side. */
function cBeside(a, b) {
	return cDiv(cMul(a, b), cAdd(a, b));
}
function cTurn(angle, size = 1) {
	return [size * Math.cos(angle), size * Math.sin(angle)];
}
/** `x` in dB, never minus infinity. */
function inDecibels(x) {
	return 20 * Math.log10(Math.max(1e-12, x));
}

/** `count` frequencies from `low` to `high`, evenly spaced to the ear. */
function frequencyGrid(low, high, count) {
	return Array.from({ length: count }, (_, i) => low * (high / low) ** (i / (count - 1)));
}

/** Angles in radians without the jumps of a full turn between neighbors. */
function unwrapped(angles) {
	const out = [];
	let turns = 0;
	for (let i = 0; i < angles.length; i++) {
		if (i) turns -= Math.round((angles[i] - angles[i - 1]) / (2 * Math.PI));
		out.push(angles[i] + turns * 2 * Math.PI);
	}
	return out;
}
function anglesOf(curve) {
	return unwrapped(curve.map(([re, im]) => Math.atan2(im, re)));
}

/** The value of a curve at `x`, straight between its points over the logarithm of `xs`; the end values beyond them. */
function readCurve(xs, ys, x) {
	const last = xs.length - 1;
	if (x <= xs[0]) return ys[0];
	if (x >= xs[last]) return ys[last];
	let low = 0;
	let high = last;
	while (high - low > 1) {
		const middle = (low + high) >> 1;
		if (xs[middle] <= x) low = middle;
		else high = middle;
	}
	return ys[low] + ((ys[high] - ys[low]) * Math.log(x / xs[low])) / Math.log(xs[high] / xs[low]);
}

/** The group delay in seconds of a complex curve: how fast its phase falls. */
function groupDelay(freqs, curve) {
	const angles = anglesOf(curve);
	return freqs.map((_, i) => {
		const a = Math.max(0, i - 1);
		const b = Math.min(freqs.length - 1, i + 1);
		return -(angles[b] - angles[a]) / (2 * Math.PI * (freqs[b] - freqs[a]));
	});
}

/**
 * The phase in radians that a minimum-phase system has with these levels, by Bode's relation: the slope of the level, weighted
 * by nearness. Beyond both ends the level is taken to go on with the slope it ends with. `freqs` must be evenly spaced in log.
 */
function minimumPhase(freqs, decibels) {
	const step = Math.log(freqs[1] / freqs[0]);
	const levels = decibels.map((db) => (db * Math.LN10) / 20);
	const more = Math.ceil(5 / step);
	const count = levels.length;
	const slope = (i) =>
		(i < 0
			? levels[1] - levels[0]
			: i > count - 2
				? levels[count - 1] - levels[count - 2]
				: levels[i + 1] - levels[i]) / step;
	// The integral of ln coth|u/2| over one step, whose middle is `away` steps off; near zero, where it is steep, by the mean of 40 points.
	const weight = (away) => {
		const at = Math.abs(away) * step;
		if (at < 2 * step) {
			let sum = 0;
			for (let k = 0; k < 40; k++)
				sum += Math.log(1 / Math.tanh(Math.abs(away * step + ((k + 0.5) / 40 - 0.5) * step) / 2 + 1e-12));
			return (sum / 40) * step;
		}
		return Math.log(1 / Math.tanh(at / 2)) * step;
	};
	const weights = Array.from({ length: count + more + 1 }, (_, i) => weight(i + 0.5));
	return levels.map((_, i) => {
		let sum = 0;
		for (let j = -more; j < count + more; j++) {
			const away = j - i;
			sum += slope(j) * (weights[away >= 0 ? away : -away - 1] ?? 0);
		}
		return sum / Math.PI;
	});
}

/** The impulse response of a curve known on `freqs`, as `size` samples at `rate`. Silent above `freqs`' end. */
function impulseResponse(freqs, curve, rate, size) {
	const levels = curve.map((value) => inDecibels(cAbs(value)));
	const angles = anglesOf(curve);
	const re = new Float64Array(size);
	const im = new Float64Array(size);
	const lowSlope = (levels[1] - levels[0]) / Math.log(freqs[1] / freqs[0]);
	const top = freqs.at(-1);
	for (let k = 1; k < size / 2; k++) {
		const f = (k * rate) / size;
		if (f > top) break;
		const below = f < freqs[0];
		const db = below ? levels[0] + lowSlope * Math.log(f / freqs[0]) : readCurve(freqs, levels, f);
		const value = cTurn(readCurve(freqs, angles, f), 10 ** (db / 20));
		re[k] = re[size - k] = value[0];
		im[k] = value[1];
		im[size - k] = -value[1];
	}
	fourierOf(size)(re, im, -1);
	return Float32Array.from(re, (v) => v / size);
}

/** What comes out when the input jumps from 0 to 1: the running sum of the impulse response. */
function stepResponse(freqs, curve, rate, size) {
	let sum = 0;
	return impulseResponse(freqs, curve, rate, size).map((v) => (sum += v));
}
