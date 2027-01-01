// Detects the pitch of a single voice in a short stretch of sound (YIN).

function detectPitch(x, sampleRate, lo = 65, hi = 1100) {
	const windowSize = Math.min(x.length >> 1, Math.round(sampleRate * 0.03));
	const minLag = Math.floor(sampleRate / hi);
	const maxLag = Math.min(x.length - windowSize - 1, Math.ceil(sampleRate / lo));
	let energy = 0;
	for (let i = 0; i < x.length; i++) energy += x[i] * x[i];
	const level = Math.sqrt(energy / x.length);
	if (level < 0.006 || maxLag <= minLag) return { hz: 0, level, clear: 0 };
	const difference = new Float32Array(maxLag + 2);
	let run = 0;
	for (let lag = 1; lag <= maxLag + 1; lag++) {
		let sum = 0;
		for (let i = 0; i < windowSize; i += 2) {
			const delta = x[i] - (x[i + lag] || 0);
			sum += delta * delta;
		}
		run += sum;
		difference[lag] = (sum * lag) / (run || 1);
	}
	let bestLag = -1;
	for (let lag = minLag; lag <= maxLag; lag++)
		if (difference[lag] < 0.14) {
			while (lag < maxLag && difference[lag + 1] < difference[lag]) lag++;
			bestLag = lag;
			break;
		}
	if (bestLag < 0) {
		let smallest = 1;
		for (let lag = minLag; lag <= maxLag; lag++)
			if (difference[lag] < smallest) {
				smallest = difference[lag];
				bestLag = lag;
			}
		if (smallest > 0.32) return { hz: 0, level, clear: 1 - smallest };
	}
	const before = difference[bestLag - 1];
	const lowest = difference[bestLag];
	const after = difference[bestLag + 1];
	const offset = clamp((0.5 * (before - after)) / (before - 2 * lowest + after || 1), -1, 1);
	return { hz: sampleRate / (bestLag + offset), level, clear: 1 - lowest };
}
