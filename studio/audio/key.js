// Onsets, leading silence, and key detection (a small FFT, the song's own tuning, then the key).

function detectOnsets(buffer) {
	const samples = buffer.getChannelData(0);
	const hop = 128;
	const frames = (samples.length / hop) | 0;
	const energies = new Float32Array(frames);
	const sampleRate = buffer.sampleRate;
	const out = [];
	let top = 0;
	for (let i = 0; i < frames; i++) {
		let sum = 0;
		for (let k = i * hop || 1; k < (i + 1) * hop; k++)
			sum += Math.abs(samples[k]) * 0.4 + Math.abs(samples[k] - samples[k - 1]) * 2;
		energies[i] = sum / hop;
		if (energies[i] > top) top = energies[i];
	}
	let base = 0;
	let last = -1;
	for (let i = 1; i < frames; i++) {
		base = 0;
		for (let k = Math.max(0, i - 10); k < i - 1; k++) base += energies[k];
		base /= Math.max(1, Math.min(i - 1, 9));
		if (energies[i] > base * 1.9 + top * 0.05 && (i * hop) / sampleRate - last > 0.085) {
			last = (i * hop) / sampleRate;
			out.push(Math.max(0, last - 0.002));
		}
	}
	return Float32Array.from(out);
}

const asMonoBuffer = (samples, sampleRate) => ({
	length: samples.length,
	sampleRate: sampleRate,
	getChannelData: () => samples,
});

function scanSilence(buffer) {
	const samples = buffer.getChannelData(0);
	const count = samples.length >> 3;
	const dec = new Float32Array(count);
	for (let i = 0; i < count; i++) {
		let sum = 0;
		for (let k = 0; k < 8; k++) sum += samples[i * 8 + k];
		dec[i] = sum / 8;
	}
	const wave = computePeaks(buffer);
	const some = Array.from(wave.full)
		.filter((_, i) => i % 7 === 0)
		.sort((x, y) => x - y);
	wave.top = Math.max(0.05, some[(some.length * 0.985) | 0] || 0); // Scaled to the loud parts, not to a single stray peak.
	const blockSize = Math.round(buffer.sampleRate * 0.4);
	const ms = [];
	for (let i = 0; i + blockSize <= samples.length; i += blockSize) {
		let sum = 0;
		for (let k = i; k < i + blockSize; k += 3) sum += samples[k] * samples[k];
		ms.push((sum * 3) / blockSize);
	}
	const peak = Math.sqrt(Math.max(1e-9, ...ms));
	const loudest = ms.filter((x) => x > peak * peak * 0.1);
	const rms = Math.sqrt(loudest.reduce((x, y) => x + y, 0) / (loudest.length || 1));
	const lev = ms.map(Math.sqrt);
	const lim = rms * 0.12;
	let firstLoud = 0;
	let lastLoud = lev.length - 1;
	while (firstLoud < lastLoud && lev[firstLoud] < lim) firstLoud++;
	while (lastLoud > firstLoud && lev[lastLoud] < lim) lastLoud--;
	const hits = detectOnsets(buffer);
	const head = hits.find((time) => time >= firstLoud * 0.4 - 0.4) ?? 0; // The first hit after the leading silence.
	const smoothing = 20;
	const low = [];
	for (let i = 0; i < lev.length; i++) {
		let sum = 0;
		let count = 0;
		for (
			let k = Math.floor(i * 0.4 * PEAKS_PER_SECOND), e = Math.floor((i + 1) * 0.4 * PEAKS_PER_SECOND);
			k < e && k < wave.low.length;
			k++
		) {
			sum += wave.low[k];
			count++;
		}
		low.push(sum / (count || 1) + lev[i] * 0.5);
	}
	const marks = [];
	const sum = [0];
	for (const x of low) sum.push(sum.at(-1) + x);
	const averageBetween = (first, last) =>
		(sum[Math.min(last, low.length)] - sum[Math.max(0, first)]) /
		Math.max(1, Math.min(last, low.length) - Math.max(0, first));
	const all = averageBetween(0, low.length) || 1;
	const nov = low.map((_, i) =>
		i < smoothing / 2 || i > low.length - smoothing / 2
			? 0
			: (averageBetween(i, i + smoothing) - averageBetween(i - smoothing, i)) / all,
	);
	for (let i = 1; i < nov.length - 1; i++) {
		const change = Math.abs(nov[i]);
		if (change < 0.28) continue;
		let top = true;
		for (let k = Math.max(0, i - smoothing); k <= Math.min(nov.length - 1, i + smoothing); k++)
			if (Math.abs(nov[k]) > change || (Math.abs(nov[k]) === change && k < i)) top = false;
		if (top) marks.push([i * 0.4, nov[i] > 0 ? 1 : 0]);
	}
	return {
		wave,
		dec,
		hits,
		head: Math.max(0, head),
		tail: Math.min(samples.length / buffer.sampleRate, (lastLoud + 1) * 0.4 + 0.4),
		marks,
		gain: clamp(0.2 / Math.max(rms, 1e-4), 0.35, 2.8),
	};
} // The gain that brings every song to the same loudness.

const NOTE_NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];

/** Answers the magnitudes of the spectrum of `size` samples from `at` on; the same array each time. */
function createFft(size) {
	const transform = fourierOf(size);
	const window = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
	const re = new Float64Array(size);
	const im = new Float64Array(size);
	const magnitudes = new Float64Array(size / 2);
	return (samples, at) => {
		for (let i = 0; i < size; i++) re[i] = (samples[at + i] || 0) * window[i];
		im.fill(0);
		transform(re, im, 1);
		for (let i = 0; i < size / 2; i++) magnitudes[i] = Math.sqrt(re[i] * re[i] + im[i] * im[i]);
		return magnitudes;
	};
}

function decimate(samples, factor) {
	const length = Math.floor(samples.length / factor);
	const x = new Float32Array(length);
	for (let i = 0; i < length; i++) {
		let sum = 0;
		for (let k = 0; k < factor; k++) sum += samples[i * factor + k];
		x[i] = sum / factor;
	}
	return x;
}

function keyOfChroma(chroma) {
	const majorProfile = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
	const minorProfile = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
	const fit = (profile, rotation) => {
		let sum = 0;
		let x = 0;
		let y = 0;
		let profileMean = 0;
		let chromaMean = 0;
		for (let i = 0; i < 12; i++) {
			profileMean += profile[i] / 12;
			chromaMean += chroma[i] / 12;
		}
		for (let i = 0; i < 12; i++) {
			const profileDelta = profile[i] - profileMean;
			const chromaDelta = chroma[(i + rotation) % 12] - chromaMean;
			sum += profileDelta * chromaDelta;
			x += profileDelta * profileDelta;
			y += chromaDelta * chromaDelta;
		}
		return sum / Math.sqrt(x * y || 1);
	};
	let best = -2;
	let name = null;
	for (let rotation = 0; rotation < 12; rotation++)
		for (const [profile, suffix] of [
			[majorProfile, ""],
			[minorProfile, "m"],
		]) {
			const score = fit(profile, rotation);
			if (score > best) {
				best = score;
				name = NOTE_NAMES[rotation] + suffix;
			}
		}
	return best > 0.45 ? name : null;
}

function detectKey(buffer) {
	const fftSize = 8192;
	const factor = 4;
	const sampleRate = buffer.sampleRate / factor;
	const samples = decimate(buffer.getChannelData(0), factor);
	const windows = Math.floor(samples.length / fftSize);
	if (windows < 4) return { key: null, cents: 0, tight: 0 };
	const fft = createFft(fftSize);
	const peaks = [];
	for (let q = 0, stride = Math.max(1, windows / 160); q < windows; q += stride) {
		const magnitudes = fft(samples, Math.floor(q) * fftSize);
		let sum = 1e-9;
		const one = [];
		for (let k = 12; k < fftSize / 2 - 1; k++) {
			const frequency = (k * sampleRate) / fftSize;
			if (frequency < 70) continue;
			if (frequency > 1900) break;
			const left = magnitudes[k - 1];
			const x = magnitudes[k];
			const right = magnitudes[k + 1];
			if (x > left && x >= right && x > magnitudes[k - 3] + magnitudes[k + 3]) {
				const peakOffset = (0.5 * (left - right)) / (left - 2 * x + right || 1);
				const strength = Math.sqrt(x);
				one.push([12 * Math.log2(((k + peakOffset) * sampleRate) / fftSize / 440) + 69, strength, frequency]);
				sum += strength;
			}
		}
		for (const peak of one) peaks.push([peak[0], peak[1] / sum, peak[2]]);
	}
	let x = 0;
	let y = 0;
	let energy = 0;
	for (const [peak, strength, frequency] of peaks)
		if (frequency > 180) {
			x += strength * Math.cos(2 * Math.PI * peak);
			y += strength * Math.sin(2 * Math.PI * peak);
			energy += strength;
		}
	const off = Math.atan2(y, x) / 2 / Math.PI;
	const tight = Math.hypot(x, y) / (energy || 1);
	const chroma = new Float64Array(12);
	for (const [peak, strength] of peaks) chroma[mod(Math.round(peak - off), 12)] += strength;
	return { key: keyOfChroma(chroma), cents: Math.round(off * 1000) / 10, tight: +tight.toFixed(2) };
}
