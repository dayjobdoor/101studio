// Loudness as broadcasters measure it (ITU-R BS.1770), a true-peak limiter, and the plan for auto mastering.

function biquad(x, b0, b1, b2, a1, a2) {
	const y = new Float32Array(x.length);
	let in1 = 0;
	let in2 = 0;
	let out1 = 0;
	let out2 = 0;
	for (let i = 0; i < x.length; i++) {
		const input = x[i];
		const output = b0 * input + b1 * in1 + b2 * in2 - a1 * out1 - a2 * out2;
		in2 = in1;
		in1 = input;
		out2 = out1;
		out1 = output;
		y[i] = output;
	}
	return y;
}

function kWeighting(x, sampleRate) {
	const K = Math.tan((Math.PI * 1681.974450955533) / sampleRate);
	const Q = 0.7071752369554196;
	const Vh = 10 ** (3.999843853973347 / 20);
	const Vb = Vh ** 0.4996667741545416;
	const a0 = 1 + K / Q + K * K;
	const y = biquad(
		x,
		(Vh + (Vb * K) / Q + K * K) / a0,
		(2 * (K * K - Vh)) / a0,
		(Vh - (Vb * K) / Q + K * K) / a0,
		(2 * (K * K - 1)) / a0,
		(1 - K / Q + K * K) / a0,
	);
	const k = Math.tan((Math.PI * 38.13547087602444) / sampleRate);
	const q = 0.5003270373238773;
	const c0 = 1 + k / q + k * k;
	return biquad(y, 1, -2, 1, (2 * (k * k - 1)) / c0, (1 - k / q + k * k) / c0);
}

function measureLoudness(chs, sampleRate) {
	const weighted = chs.map((samples) => kWeighting(samples, sampleRate));
	const blockSize = Math.round(sampleRate * 0.4);
	const hop = Math.round(sampleRate * 0.1);
	const blockPowers = [];
	for (let a = 0; a + blockSize <= weighted[0].length; a += hop) {
		let sum = 0;
		for (const samples of weighted) {
			let energy = 0;
			for (let i = a; i < a + blockSize; i++) energy += samples[i] * samples[i];
			sum += energy / blockSize;
		}
		blockPowers.push(sum);
	}
	const toLufs = (power) => -0.691 + 10 * Math.log10(power + 1e-12);
	const mean = (values) => values.reduce((x, y) => x + y, 0) / (values.length || 1);
	let on = blockPowers.filter((power) => toLufs(power) > -70);
	if (!on.length) return -70;
	const gate = toLufs(mean(on)) - 10;
	on = on.filter((power) => toLufs(power) > gate);
	return toLufs(mean(on));
}

// The true peak can lie between two samples: as BS.1770 has it, three places between them are worked out from the twelve
// samples around. The place in the middle and those a quarter from each side: their weights, from the outside in.
const [BETWEEN_QUARTER, BETWEEN_MIDDLE] = [0.25, 0.5].map((place) => {
	const weights = Float64Array.from({ length: 12 }, (_, i) => {
		const away = i - 5 - place;
		return (Math.sin(Math.PI * away) / (Math.PI * away)) * (0.5 + 0.5 * Math.cos((Math.PI * away) / 6.5));
	});
	const sum = weights.reduce((a, b) => a + b, 0);
	return weights.map((weight) => weight / sum);
});

/** The highest level from sample `i` to the next. Where no more than `enough` can come of it, the samples alone tell. */
function truePeakAt(samples, i, enough = 0) {
	const here = Math.abs(samples[i] || 0);
	if (2 * Math.max(here, Math.abs(samples[i + 1] || 0)) <= enough) return here;
	const inside = i >= 5 && i + 6 < samples.length;
	const quarter = BETWEEN_QUARTER;
	const middle = BETWEEN_MIDDLE;
	let first = 0;
	let half = 0;
	let last = 0;
	for (let k = 0; k < 12; k++) {
		const sample = inside ? samples[i - 5 + k] : samples[i - 5 + k] || 0;
		first += quarter[k] * sample;
		half += middle[k] * sample;
		last += quarter[11 - k] * sample;
	}
	return Math.max(here, Math.abs(first), Math.abs(half), Math.abs(last));
}

function limitPeaks(chs, sampleRate, gain = 1, ceil = 0.891) {
	const length = chs[0].length;
	const lookahead = Math.max(8, Math.round(sampleRate * 0.004));
	const need = new Float32Array(length);
	for (let i = 0; i < length; i++) {
		let peak = 0;
		for (const samples of chs) peak = Math.max(peak, truePeakAt(samples, i, ceil / gain));
		peak *= gain;
		need[i] = peak > ceil ? ceil / peak : 1;
	}
	const low = new Float32Array(length);
	const queue = new Int32Array(length + 1);
	let head = 0;
	let tail = 0;
	for (let i = 0; i < length + lookahead; i++) {
		if (i < length) {
			while (tail > head && need[queue[tail - 1]] >= need[i]) tail--;
			queue[tail++] = i;
		}
		// What `low` holds is the least within `lookahead` samples on either side.
		const center = i - lookahead;
		while (tail > head && queue[head] < center - lookahead) head++;
		if (center >= 0 && center < length) low[center] = need[queue[head]];
	}
	const rel = 1 - Math.exp(-1 / (sampleRate * 0.09));
	let gainNow = 1;
	for (let i = 0; i < length; i++) {
		gainNow = low[i] < gainNow ? low[i] : Math.min(low[i], gainNow + (1 - gainNow) * rel);
		low[i] = gainNow;
	}
	const out = chs.map(() => new Float32Array(length));
	let sum = 0;
	const span = lookahead;
	for (let i = -span; i < length; i++) {
		const ahead = i + span;
		const last = i - 1;
		sum += low[Math.min(ahead, length - 1)]; // Held to the last sample: a song may end loud.
		if (i > 0) sum -= low[last];
		if (i >= 0) {
			const smoothedGain = sum / (span + 1);
			for (let channel = 0; channel < chs.length; channel++)
				out[channel][i] = clamp(chs[channel][i] * gain * Math.min(smoothedGain, 1), -ceil, ceil);
		}
	}
	return out;
}

// Energy per band relative to the mids. TONE_TARGET is the median of the owner's riddims.
const TONE_BANDS = [
	[30, 120],
	[120, 300],
	[300, 2000],
	[2000, 6000],
	[6000, 10800],
];

const TONE_TARGET = [10, 4.5, 0, -3.2, -10.5];

function measureToneBalance(chs, sampleRate) {
	const fftSize = 4096;
	const fft = createFft(fftSize);
	const bandEnergies = new Float64Array(5);
	const length = chs[0].length;
	const mid = new Float32Array(length);
	for (let i = 0; i < length; i++) mid[i] = (chs[0][i] + chs[chs.length - 1][i]) / 2;
	for (let offset = 0; offset + fftSize < length; offset += fftSize * 3) {
		const spectrum = fft(mid, offset);
		TONE_BANDS.forEach(([lo, hi], band) => {
			for (let k = Math.max(1, Math.round((lo / sampleRate) * fftSize)); k < (hi / sampleRate) * fftSize; k++)
				bandEnergies[band] += spectrum[k] * spectrum[k];
		});
	}
	const decibels = Array.from(bandEnergies, (value) => 10 * Math.log10(value + 1e-9));
	return decibels.map((value) => +(value - decibels[2]).toFixed(1));
}

const truePeak = (chs) => {
	let peak = 0;
	for (const channel of chs)
		for (let i = 0; i < channel.length; i++) peak = Math.max(peak, truePeakAt(channel, i, peak));
	return peak;
};

function masterPlan(chs, sampleRate, target) {
	const lufs = measureLoudness(chs, sampleRate);
	const balance = measureToneBalance(chs, sampleRate);
	const fix = (band, limit) => clamp((TONE_TARGET[band] - balance[band]) * 0.5, -limit, limit);
	return {
		lufs: +lufs.toFixed(1),
		tone: balance,
		low: +fix(0, 4).toFixed(1),
		mid: +fix(1, 2.5).toFixed(1),
		high: +((fix(3, 3.5) + fix(4, 3.5)) / 2).toFixed(1),
		peak: +(20 * Math.log10(Math.max(1e-6, truePeak(chs)))).toFixed(2),
		gain: +clamp(target - lufs, -12, 18).toFixed(1),
	};
}
