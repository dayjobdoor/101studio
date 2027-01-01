// Finds which beat of four starts the bar, from three signs over the whole song: bass and chords change there, snares
// answer on beats two and four, and the bar as a whole repeats from there. `sure` is the best candidate's lead over the next.

function findBarStart(buffer, beats) {
	const samples = buffer.getChannelData(0);
	const sampleRate = buffer.sampleRate;
	const factor = Math.max(1, Math.round(sampleRate / 11025));
	const x = decimate(samples, factor);
	const lowRate = sampleRate / factor;
	const beatCount = beats.length - 1;
	if (beatCount < 24) return { down: 0, sure: 0 };
	const fftSize = 4096;
	const fft = createFft(fftSize);
	const small = createFft(256);
	const bandSum = (magnitudes, lowHz, highHz) => {
		let sum = 0;
		for (
			let k = Math.max(1, Math.round((lowHz / lowRate) * 256)),
				lastBin = Math.min(127, Math.round((highHz / lowRate) * 256));
			k <= lastBin;
			k++
		)
			sum += magnitudes[k];
		return sum;
	};
	const chromas = [];
	const bass = [];
	const snares = new Float32Array(beatCount);
	const kicks = new Float32Array(beatCount);
	for (let i = 0; i < beatCount; i++) {
		const beatStart = beats[i] * lowRate;
		const len = (beats[i + 1] - beats[i]) * lowRate;
		const magnitudes = fft(x, Math.round(beatStart + len * 0.5 - fftSize / 2));
		const chroma = new Float32Array(12);
		const bassChroma = new Float32Array(12);
		for (let k = Math.round((130 / lowRate) * fftSize); k < Math.round((1500 / lowRate) * fftSize); k++)
			if (magnitudes[k] > magnitudes[k - 1] && magnitudes[k] >= magnitudes[k + 1]) {
				const strength = Math.sqrt(magnitudes[k]);
				chroma[mod(Math.round(69 + 12 * Math.log2((k * lowRate) / fftSize / 440)), 12)] += strength;
			}
		for (let k = Math.round((38 / lowRate) * fftSize); k < Math.round((130 / lowRate) * fftSize); k++)
			if (magnitudes[k] > magnitudes[k - 1] && magnitudes[k] >= magnitudes[k + 1]) {
				const strength = Math.sqrt(magnitudes[k]);
				bassChroma[mod(Math.round(69 + 12 * Math.log2((k * lowRate) / fftSize / 440)), 12)] += strength;
			}
		const unitLength = (values) => {
			let sum = 0;
			for (const value of values) sum += value * value;
			sum = Math.sqrt(sum) || 1;
			return values.map((value) => value / sum);
		};
		chromas.push(unitLength(chroma));
		bass.push(unitLength(bassChroma));
		const spectrumBefore = small(x, Math.round(beatStart - 300));
		const before = [bandSum(spectrumBefore, 40, 150), bandSum(spectrumBefore, 1400, 5000)];
		let kickRise = 0;
		let snareRise = 0;
		for (const delay of [0, 90, 200]) {
			const spectrum = small(x, Math.round(beatStart + delay));
			kickRise = Math.max(kickRise, bandSum(spectrum, 40, 150) - before[0]);
			snareRise = Math.max(snareRise, Math.min(bandSum(spectrum, 1400, 5000) - before[1], 1e9));
		}
		kicks[i] = Math.max(0, kickRise);
		snares[i] = Math.max(0, snareRise);
	}
	const dot = (left, right) => {
		let sum = 0;
		for (let i = 0; i < 12; i++) sum += left[i] * right[i];
		return sum;
	};
	const normalized = (values) => {
		const average = values.reduce((x, y) => x + y, 0) / 4;
		const deviation = Math.sqrt(values.reduce((x, y) => x + (y - average) ** 2, 0) / 4);
		return values.map((x) => (x - average) / (deviation || 1));
	};
	const mean = (valueAt) =>
		[0, 1, 2, 3].map((beatInBar) => {
			let sum = 0;
			let count = 0;
			for (let i = beatInBar + 4; i + 4 < beatCount; i += 4) {
				sum += valueAt(i);
				count++;
			}
			return sum / (count || 1);
		});
	const twoBeats = (list, i) => list[i].map((x, k) => x + list[i + 1][k]);
	const chordChange = mean(
		(i) =>
			1 -
			dot(twoBeats(chromas, i), twoBeats(chromas, i - 2)) /
				Math.sqrt(
					dot(twoBeats(chromas, i), twoBeats(chromas, i)) *
						dot(twoBeats(chromas, i - 2), twoBeats(chromas, i - 2)) || 1,
				),
	);
	const bassChange = mean((i) => 1 - dot(bass[i], bass[i - 1]));
	const snareMean = mean((i) => snares[i]);
	const kickMean = mean((i) => kicks[i]);
	const spread = (values) =>
		(Math.max(...values) - Math.min(...values)) / (values.reduce((x, y) => x + Math.abs(y), 0) / 4 || 1);
	const backbeat = [0, 1, 2, 3].map(
		(p) => snareMean[(p + 1) % 4] + snareMean[(p + 3) % 4] - snareMean[p] - snareMean[(p + 2) % 4],
	);
	const weighted = [
		[normalized(chordChange), 1.1 * Math.min(1, spread(chordChange) / 0.35)],
		[normalized(bassChange), 0.7 * Math.min(1, spread(bassChange) / 0.3)],
		[normalized(backbeat), 1 * Math.min(1, spread(snareMean) / 0.5)],
		[normalized(kickMean), 0.35 * Math.min(1, spread(kickMean) / 0.5)],
	];
	const score = [0, 1, 2, 3].map((p) => weighted.reduce((sum, [a, weight]) => sum + a[p] * weight, 0));
	const order = [0, 1, 2, 3].sort((a, c) => score[c] - score[a]);
	return {
		down: order[0],
		sure: +(score[order[0]] - score[order[1]]).toFixed(2),
	};
}
