// Tempo and beat detection. Works for steady songs and for bands whose tempo drifts.

function detectTempo(buffer, hint = 0, near = null) {
	// Log-energy onsets in four bands, a short-window autocorrelation (tolerates drifting tempo), then the beat phase.
	const samples = buffer.getChannelData(0);
	const sampleRate = buffer.sampleRate;
	const hop = 256;
	const fps = sampleRate / hop;
	const frames = (samples.length / hop) | 0;
	if (frames < fps * 8) return { bpm: 120, off: 0, sure: false };
	const [lowFactor, midFactor, highFactor] = [150, 600, 2500].map(
		(cutoff) => 1 - Math.exp((-2 * Math.PI * cutoff) / sampleRate),
	);
	const on = [0, 1, 2, 3].map(() => new Float32Array(frames));
	const previousLogs = new Float64Array(4);
	const bandEnergies = new Float64Array(4);
	let a0 = 0;
	let a1 = 0;
	let a2 = 0;
	let b0 = 0;
	let b1 = 0;
	let b2 = 0;
	for (let frame = 0; frame < frames; frame++) {
		let energy0 = 0;
		let energy1 = 0;
		let energy2 = 0;
		let energy3 = 0;
		for (let i = frame * hop, end = i + hop; i < end; i++) {
			const value = samples[i] + 1e-12;
			a0 += lowFactor * (value - a0);
			b0 += lowFactor * (a0 - b0);
			a1 += midFactor * (value - a1);
			b1 += midFactor * (a1 - b1);
			a2 += highFactor * (value - a2);
			b2 += highFactor * (a2 - b2);
			const mid = b1 - b0;
			const high = b2 - b1;
			const treble = value - b2;
			energy0 += b0 * b0;
			energy1 += mid * mid;
			energy2 += high * high;
			energy3 += treble * treble;
		}
		bandEnergies[0] = energy0;
		bandEnergies[1] = energy1;
		bandEnergies[2] = energy2;
		bandEnergies[3] = energy3;
		for (let band = 0; band < 4; band++) {
			const logLevel = Math.log(1e-4 + Math.sqrt(bandEnergies[band] / hop));
			on[band][frame] = Math.max(0, logLevel - previousLogs[band]);
			previousLogs[band] = logLevel;
		}
	}
	const onset = new Float32Array(frames);
	on.forEach((x) => {
		let mean = 0;
		let sum = 0;
		for (const v of x) mean += v / frames;
		for (const v of x) sum += (v - mean) ** 2 / frames;
		sum = Math.sqrt(sum) || 1;
		for (let frame = 0; frame < frames; frame++) onset[frame] += Math.min(4, (x[frame] - mean) / sum);
	});
	const windowSize = Math.min(frames, Math.round(fps * 12));
	const maxLag = Math.min(windowSize - 2, Math.round(fps * 6));
	const autocorrelation = new Float32Array(maxLag + 2);
	let cnt = 0;
	for (let start = 0; start + windowSize <= frames; start += windowSize >> 1) {
		let mean = 0;
		let variance = 0;
		for (let i = start; i < start + windowSize; i++) mean += onset[i] / windowSize;
		for (let i = start; i < start + windowSize; i++) variance += (onset[i] - mean) ** 2;
		if (variance < 1) continue;
		for (let lag = 1; lag <= maxLag + 1; lag++) {
			let sum = 0;
			for (let i = start + lag; i < start + windowSize; i++) sum += (onset[i] - mean) * (onset[i - lag] - mean);
			autocorrelation[lag] += ((sum / variance) * windowSize) / (windowSize - lag);
		}
		cnt++;
	}
	const strengthAt = (lag) => {
		lag *= fps;
		const i = lag | 0;
		return i >= maxLag
			? 0
			: (autocorrelation[i] + (autocorrelation[i + 1] - autocorrelation[i]) * (lag - i)) / (cnt || 1);
	};
	let top = -1;
	let bpm = hint || 120;
	for (
		let candidateBpm = hint ? hint * 0.95 : 74, highestBpm = hint ? hint * 1.05 : 150;
		candidateBpm <= highestBpm;
		candidateBpm += 0.1
	) {
		let sum = 0;
		let used = 0;
		for (let q = 1; q <= 8 && (60 / candidateBpm) * q < maxLag / fps; q++) {
			sum += strengthAt((60 / candidateBpm) * q);
			used++;
		}
		if (sum / used > top) {
			top = sum / used;
			bpm = candidateBpm;
		}
	}
	{
		const baseBpm = bpm;
		let best = 0;
		for (let candidateBpm = baseBpm - 0.4; candidateBpm <= baseBpm + 0.4; candidateBpm += 0.01) {
			let strength = 0;
			for (const harmonic of [1, 2, 4]) {
				const angleStep = (2 * Math.PI * harmonic * candidateBpm) / 60 / fps;
				const cosStep = Math.cos(angleStep);
				const sinStep = Math.sin(angleStep);
				let x = 1;
				let y = 0;
				let re = 0;
				let im = 0;
				for (let i = 0; i < frames; i++) {
					re += onset[i] * x;
					im += onset[i] * y;
					const nextX = x * cosStep - y * sinStep;
					y = x * sinStep + y * cosStep;
					x = nextX;
				}
				strength += Math.hypot(re, im);
			}
			if (strength > best) {
				best = strength;
				bpm = candidateBpm;
			}
		}
		if (Math.abs(bpm - Math.round(bpm)) < 0.045) bpm = Math.round(bpm);
	}
	const framesPerBeat = (fps * 60) / bpm;
	const bins = new Float32Array(64);
	for (let i = 0; i < frames; i++) bins[(mod(i / framesPerBeat, 1) * 64) | 0] += onset[i] + Math.min(6, on[0][i] * 2);
	let fullestBin = 0;
	for (let i = 0; i < 64; i++) if (bins[i] > bins[fullestBin]) fullestBin = i;
	const off = mod((((fullestBin + 0.5) / 64) * 60) / bpm, 60 / bpm);
	const sure = top > 0.12 || !!hint;
	// Checks whether one steady grid fits the whole song, by following the actual beats (Ellis' dynamic programming).
	let loudness = 0;
	for (const x of onset) loudness += (x * x) / frames;
	loudness = Math.sqrt(loudness) || 1;
	const novelty = new Float32Array(frames);
	for (let i = 2; i < frames - 2; i++)
		novelty[i] =
			(onset[i - 2] * 0.3 + onset[i - 1] * 0.8 + onset[i] + onset[i + 1] * 0.8 + onset[i + 2] * 0.3) /
			loudness /
			3.2;
	const period = framesPerBeat;
	const lo = Math.round(period * 0.55);
	const hi = Math.round(period * 1.8);
	const cost = new Float32Array(hi + 1);
	for (let k = lo; k <= hi; k++) cost[k] = 70 * Math.log(k / period) ** 2;
	const score = new Float32Array(frames);
	const from = new Int32Array(frames).fill(-1);
	for (let i = 0; i < frames; i++) {
		let bestBefore = 0;
		let bestFrom = -1;
		for (let k = lo; k <= hi && k <= i; k++) {
			const candidate = score[i - k] - cost[k];
			if (candidate > bestBefore) {
				bestBefore = candidate;
				bestFrom = i - k;
			}
		}
		score[i] = novelty[i] + bestBefore;
		from[i] = bestFrom;
	}
	let i = frames - 1;
	for (let k = Math.max(0, frames - hi); k < frames; k++) if (score[k] > score[i]) i = k;
	const raw = [];
	while (i >= 0) {
		raw.push(((i + 0.5) * hop) / sampleRate);
		i = from[i];
	}
	raw.reverse();
	// Steady: the pulse keeps its phase from one stretch of the song to the next, however syncopated the pattern is.
	const len = 60 / bpm;
	const sections = Math.max(4, Math.round(frames / fps / 14));
	const coh = [1, 2, 3, 4].map((harmonic) => {
		let sumReal = 0;
		let sumImaginary = 0;
		let all = 0;
		const angleStep = (2 * Math.PI * harmonic) / framesPerBeat;
		for (let section = 0; section < sections; section++) {
			let real = 0;
			let imaginary = 0;
			for (
				let k = Math.floor((section * frames) / sections),
					sectionEnd = Math.floor(((section + 1) * frames) / sections);
				k < sectionEnd;
				k++
			) {
				real += onset[k] * Math.cos(angleStep * k);
				imaginary -= onset[k] * Math.sin(angleStep * k);
			}
			sumReal += real;
			sumImaginary += imaginary;
			all += Math.hypot(real, imaginary);
		}
		return Math.hypot(sumReal, sumImaginary) / (all || 1);
	});
	if (raw.length < 32 || Math.max(coh[0], coh[1], coh[3]) > 0.86) {
		const phase = near == null ? beatPhase(pulseProfile(samples, sampleRate, bpm, off, null)) : { q: 0, sure: 1 };
		return {
			bpm: +bpm.toFixed(2),
			off: phase.sure > 0.5 ? mod(off + (phase.q * 15) / bpm, 60 / bpm) : off,
			sure: sure && phase.sure > 0.6,
			beats: null,
		};
	}
	// Played tempo: smooths the found beats (jitter comes from the detector, drift from the band) and extends them to both ends.
	const halfWindow = 4;
	const smoothed = raw.map((_time, k) => {
		let sumW = 0;
		let sumX = 0;
		let sumY = 0;
		let sxx = 0;
		let sxy = 0;
		for (let j = Math.max(0, k - halfWindow); j <= Math.min(raw.length - 1, k + halfWindow); j++) {
			const weight = 1 - Math.abs(j - k) / (halfWindow + 1);
			const x = j - k;
			sumW += weight;
			sumX += weight * x;
			sumY += weight * raw[j];
			sxx += weight * x * x;
			sxy += weight * x * raw[j];
		}
		return (sumY * sxx - sumX * sxy) / (sumW * sxx - sumX * sumX);
	});
	let beats = smoothed;
	const slopeBetween = (from, until) =>
		clamp((smoothed[until] - smoothed[from]) / (until - from), len * 0.8, len * 1.25);
	const startSlope = slopeBetween(0, 8);
	const endSlope = slopeBetween(smoothed.length - 9, smoothed.length - 1);
	while (beats[0] - startSlope > 0) beats.unshift(beats[0] - startSlope);
	while (beats.at(-1) + endSlope < buffer.length / sampleRate) beats.push(beats.at(-1) + endSlope);
	if (near != null) {
		let k = 1;
		while (k < beats.length - 1 && beats[k] < near) k++;
		const fraction = (near - beats[k - 1]) / (beats[k] - beats[k - 1]);
		if (fraction > 0.25 && fraction < 0.75) beats = beats.slice(1).map((beat, j) => (beat + beats[j]) / 2);
	}
	if (near == null) {
		const { q: quarter, sure: confidence } = beatPhase(
			pulseProfile(samples, sampleRate, (60 * (beats.length - 1)) / (beats.at(-1) - beats[0]), beats[0], beats),
		);
		if (quarter && confidence > 0.5)
			beats = beats.slice(1).map((beat, j) => beats[j] + ((beat - beats[j]) * quarter) / 4);
	}
	const mid = (smoothed.at(-1) - smoothed[0]) / (smoothed.length - 1);
	return { bpm: +(60 / mid).toFixed(2), off: beats[0], sure, beats: Float32Array.from(beats) };
}

// Beat phase. A loud offbeat (reggae's skank, a hi-hat) pulls a detector half a beat aside. So the band onsets and the
// harmony and bass changes are folded onto one beat, and weights learned from 101 songs choose among its four
// quarters. Accuracy on songs left out of the training: 93%, against 81% without the weights.
const PULSE_BINS = 24;
const PULSE_HZ = [90, 220, 900, 3500, 11000];

function pulseProfile(samples, sampleRate, bpm, off, beats) {
	const hop = 256;
	const fps = sampleRate / hop;
	const frames = (samples.length / hop) | 0;
	const factors = PULSE_HZ.map((v) => 1 - Math.exp((-2 * Math.PI * v) / sampleRate));
	const bandCount = PULSE_HZ.length;
	const stage1 = new Float64Array(bandCount);
	const stage2 = new Float64Array(bandCount);
	const previousLogs = new Float64Array(bandCount);
	const energies = new Float64Array(bandCount);
	const emptyTable = (count) => Array.from({ length: count }, () => new Float64Array(4 * PULSE_BINS));
	const prof = emptyTable(bandCount);
	const lev = emptyTable(bandCount);
	const harm = emptyTable(2);
	const cnt = new Float64Array(4 * PULSE_BINS);
	const harmonyCount = new Float64Array(4 * PULSE_BINS);
	const period = 60 / bpm;
	let beatIndex = 0;
	const slot = (time) => {
		let beatPosition;
		if (beats) {
			while (beatIndex + 1 < beats.length && beats[beatIndex + 1] <= time) beatIndex++;
			if (time < beats[0] || beatIndex + 1 >= beats.length) return -1;
			beatPosition = beatIndex + (time - beats[beatIndex]) / (beats[beatIndex + 1] - beats[beatIndex]);
		} else beatPosition = (time - off) / period;
		return ((Math.floor(beatPosition * PULSE_BINS) % (4 * PULSE_BINS)) + 4 * PULSE_BINS) % (4 * PULSE_BINS);
	};
	for (let i = 0; i < frames; i++) {
		energies.fill(0);
		for (let j = i * hop, end = j + hop; j < end; j++) {
			const value = samples[j] + 1e-12;
			let lo = 0;
			for (let q = 0; q < bandCount; q++) {
				stage1[q] += factors[q] * (value - stage1[q]);
				stage2[q] += factors[q] * (stage1[q] - stage2[q]);
				const x = stage2[q] - lo;
				lo = stage2[q];
				energies[q] += x * x;
			}
		}
		const bin = slot((i + 0.5) / fps);
		if (bin >= 0) cnt[bin]++;
		for (let q = 0; q < bandCount; q++) {
			const logLevel = Math.log(1e-4 + Math.sqrt(energies[q] / hop));
			if (bin >= 0) {
				prof[q][bin] += Math.max(0, logLevel - previousLogs[q]);
				lev[q][bin] += logLevel;
			}
			previousLogs[q] = logLevel;
		}
	}
	const factor = 4;
	const lowLength = (samples.length / factor) | 0;
	const y = new Float32Array(lowLength);
	for (let i = 0; i < lowLength; i++)
		y[i] = (samples[i * factor] + samples[i * factor + 1] + samples[i * factor + 2] + samples[i * factor + 3]) / 4;
	const lowRate = sampleRate / factor;
	const fftSize = 1024;
	const fftHop = 320;
	const fft = createFft(fftSize);
	const pitchClassMaps = [
		[110, 1800],
		[38, 230],
	].map(([lo, hi]) =>
		Int8Array.from({ length: fftSize / 2 }, (_, bin) => {
			const hz = (bin * lowRate) / fftSize;
			return bin && hz > lo && hz < hi ? ((Math.round(12 * Math.log2(hz / 440)) % 12) + 12) % 12 : -1;
		}),
	);
	const was = [new Float64Array(12), new Float64Array(12)];
	beatIndex = 0;
	for (let i = 0; i + fftSize <= lowLength; i += fftHop) {
		const magnitudes = fft(y, i);
		const bin = slot((i + fftSize / 2) / lowRate);
		if (bin >= 0) harmonyCount[bin]++;
		for (let q = 0; q < 2; q++) {
			const chromaVector = new Float64Array(12);
			let sum = 1e-9;
			let flux = 0;
			for (let bin = 1; bin < fftSize / 2; bin++)
				if (pitchClassMaps[q][bin] >= 0) {
					chromaVector[pitchClassMaps[q][bin]] += magnitudes[bin];
					sum += magnitudes[bin];
				}
			for (let pitchClass = 0; pitchClass < 12; pitchClass++) {
				chromaVector[pitchClass] /= sum;
				flux += Math.max(0, chromaVector[pitchClass] - was[q][pitchClass]);
			}
			was[q] = chromaVector;
			if (bin >= 0) harm[q][bin] += flux;
		}
	}
	const averaged = (table, counts) => table.map((row) => row.map((value, i) => value / (counts[i] || 1)));
	return { prof: averaged(prof, cnt), lev: averaged(lev, cnt), harm: averaged(harm, harmonyCount) };
}

const meanAndDeviation = (x) => {
	let mean = 0;
	let sum = 0;
	for (const v of x) mean += v / x.length;
	for (const v of x) sum += (v - mean) ** 2 / x.length;
	return [mean, Math.sqrt(sum) + 1e-6];
};

const deviationOf = (x) => meanAndDeviation(x)[1] - 1e-6;

function pulseFeatures(profile, phase) {
	const bins = PULSE_BINS;
	const shift = (phase * bins) / 4;
	const features = [];
	const valueAt = (row, i) => row[(i + shift) % (4 * bins)];
	const foldBeats = (row) => {
		const folded = new Float64Array(bins);
		for (let i = 0; i < 4 * bins; i++) folded[i % bins] += valueAt(row, i) / 4;
		const [average, deviation] = meanAndDeviation(folded);
		return folded.map((x) => (x - average) / deviation);
	};
	for (let band = 0; band < 5; band++) {
		const folded = foldBeats(profile.prof[band]);
		const around = (center) =>
			(folded[(center + bins - 1) % bins] +
				folded[center % bins] +
				folded[(center + 1) % bins] +
				folded[(center + 2) % bins]) /
			4;
		features.push(around(0), around(bins / 2), around(bins / 4) + around((3 * bins) / 4));
		const bandLevels = foldBeats(profile.lev[band]);
		let x = 0;
		let y = 0;
		for (let i = 1; i < bins / 4; i++) x += bandLevels[i] / (bins / 4 - 1);
		for (let i = bins / 2 + 1; i < (3 * bins) / 4; i++) y += bandLevels[i] / (bins / 4 - 1);
		features.push(x, y);
		const [average, deviation] = meanAndDeviation(profile.prof[band]);
		const standardized = (i) => (valueAt(profile.prof[band], i) - average) / deviation;
		const accents = [0, 1, 2, 3].map((k) =>
			Math.max(standardized(k * bins), standardized(k * bins + 1), standardized(k * bins + 2)),
		);
		const offAccents = [0, 1, 2, 3].map((k) =>
			Math.max(...[-1, 0, 1, 2].map((j) => standardized(k * bins + bins / 2 + j))),
		);
		features.push(
			deviationOf(accents) - deviationOf(offAccents),
			Math.abs(accents[0] + accents[2] - accents[1] - accents[3]) -
				Math.abs(offAccents[0] + offAccents[2] - offAccents[1] - offAccents[3]),
		);
	}
	for (let layer = 0; layer < 2; layer++) {
		const [average, deviation] = meanAndDeviation(profile.harm[layer]);
		const standardized = (i) => (valueAt(profile.harm[layer], (i + 4 * bins) % (4 * bins)) - average) / deviation;
		const folded = Array.from(
			{ length: bins },
			(_, i) =>
				(standardized(i) + standardized(i + bins) + standardized(i + 2 * bins) + standardized(i + 3 * bins)) / 4,
		);
		const smoothedAt = (center) =>
			[-2, -1, 0, 1, 2].reduce((sum, j) => sum + folded[(center + j + bins) % bins], 0) / 5;
		const chordAccents = [0, 1, 2, 3].map(
			(k) =>
				(standardized(k * bins) +
					standardized(k * bins + 1) +
					standardized(k * bins + 2) +
					standardized(k * bins + 3)) /
				4,
		);
		features.push(
			smoothedAt(0),
			smoothedAt(bins / 2),
			smoothedAt(bins / 4) + smoothedAt((3 * bins) / 4),
			Math.max(...chordAccents),
			deviationOf(chordAccents),
		);
	}
	return features;
}

const PULSE_WEIGHTS = [
	1.157, -0.761, -0.396, 0.904, -0.349, -0.472, 0.094, -0.093, 0.069, 0.024, -0.119, 0.491, -0.107, -0.124, 0.32,
	-0.871, 0.551, -0.482, 0.811, -0.063, 0.078, 0.696, -0.651, -0.045, 0.074, 0.698, 1.254, -0.242, 0.838, 0.076,
	-0.914, 1.515, 0.088, 0.386, 0.49, 0.798, 0.268, -1.066, 0.939, -0.107, 1.185, -0.061, -1.124, 1.209, -0.794,
];

function beatPhase(profile) {
	const scores = [0, 1, 2, 3].map((phase) =>
		pulseFeatures(profile, phase).reduce((total, v, i) => total + v * (PULSE_WEIGHTS[i] || 0), 0),
	);
	const best = Math.max(...scores);
	const weights = scores.map((v) => Math.exp(v - best));
	const total = weights.reduce((sum, weight) => sum + weight, 0);
	const phase = scores.indexOf(best);
	return { q: phase, sure: weights[phase] / total };
}
