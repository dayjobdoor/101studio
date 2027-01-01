// Waveform overview data: the full peak plus low, mid and high levels per slot.

const PEAKS_PER_SECOND = 300;

function computePeaks(buffer) {
	const samples = buffer.getChannelData(0);
	const sampleRate = buffer.sampleRate;
	const slots = Math.max(1, Math.ceil((samples.length / sampleRate) * PEAKS_PER_SECOND));
	const emptySlots = () => new Float32Array(slots);
	const full = emptySlots();
	const low = emptySlots();
	const mid = emptySlots();
	const high = emptySlots();
	const lowFactor = 1 - Math.exp((-2 * Math.PI * 180) / sampleRate);
	const midFactor = 1 - Math.exp((-2 * Math.PI * 2200) / sampleRate);
	let lowPass = 0;
	let midPass = 0;
	for (let i = 0; i < samples.length; i++) {
		const slot = Math.min(slots - 1, ((i / sampleRate) * PEAKS_PER_SECOND) | 0);
		const value = samples[i] + 1e-12;
		lowPass += lowFactor * (value - lowPass);
		midPass += midFactor * (value - midPass);
		const level = Math.abs(value);
		const lowLevel = Math.abs(lowPass);
		const midLevel = Math.abs(midPass - lowPass);
		const highLevel = Math.abs(value - midPass);
		if (level > full[slot]) full[slot] = level;
		if (lowLevel > low[slot]) low[slot] = lowLevel;
		if (midLevel > mid[slot]) mid[slot] = midLevel;
		if (highLevel > high[slot]) high[slot] = highLevel;
	}
	return { full, low, mid, high };
}
