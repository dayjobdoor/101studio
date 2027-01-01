// Splits a song into drums, bass and the rest. In a spectrogram, percussive sounds are vertical and held ones horizontal.

function splitStems(chs, sampleRate) {
	const fftSize = 4096;
	const hop = 1024;
	const length = chs[0].length;
	const left = chs[0];
	const right = chs[chs.length - 1];
	const bins = fftSize / 2 + 1;
	const timeSpan = 6;
	const freqSpan = 8;
	const win = new Float64Array(fftSize);
	for (let i = 0; i < fftSize; i++) win[i] = Math.sqrt(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / fftSize));
	const fft = fourierOf(fftSize);
	const out = [0, 1, 2].map(() => [new Float32Array(length), new Float32Array(length)]);
	const ring = [];
	const ringSize = 2 * timeSpan + 1;
	const frames = Math.ceil((length + fftSize) / hop);
	const med = new Float32Array(ringSize);
	const split1 = Math.round((170 / sampleRate) * fftSize);
	const soft = Math.round((60 / sampleRate) * fftSize);
	const frame = (frameIndex) => {
		const re = new Float64Array(fftSize);
		const im = new Float64Array(fftSize);
		const start = frameIndex * hop - fftSize + hop;
		for (let i = 0; i < fftSize; i++) {
			const index = start + i;
			if (index >= 0 && index < length) {
				re[i] = left[index] * win[i];
				im[i] = right[index] * win[i];
			}
		}
		fft(re, im, 1);
		const magnitude = new Float32Array(bins);
		for (let k = 0; k < bins; k++) {
			const j = (fftSize - k) % fftSize;
			magnitude[k] = Math.sqrt((re[k] * re[k] + im[k] * im[k] + re[j] * re[j] + im[j] * im[j]) / 2);
		}
		return { re, im, m: magnitude, a: start };
	};
	const medianOf = (values, count) => {
		for (let i = 1; i < count; i++) {
			const value = values[i];
			let j = i - 1;
			while (j >= 0 && values[j] > value) {
				values[j + 1] = values[j];
				j--;
			}
			values[j + 1] = value;
		}
		return values[count >> 1];
	};
	const wide = new Float32Array(2 * freqSpan + 1);
	for (let f = 0; f < frames + timeSpan; f++) {
		ring.push(f < frames ? frame(f) : null);
		if (ring.length > ringSize) ring.shift();
		const middle = ring[ring.length - 1 - timeSpan];
		if (f < timeSpan || !middle) continue;
		const mask = new Float32Array(bins);
		for (let k = 0; k < bins; k++) {
			let count = 0;
			for (const spectrum of ring) if (spectrum) med[count++] = spectrum.m[k];
			const held = medianOf(med, count);
			count = 0;
			for (let j = Math.max(0, k - freqSpan); j <= Math.min(bins - 1, k + freqSpan); j++)
				wide[count++] = middle.m[j];
			const hit = medianOf(wide, count);
			const hitPower = hit * hit;
			const heldPower = held * held * (k < split1 * 1.6 ? 1 : 0.8);
			mask[k] = hitPower / (hitPower + heldPower + 1e-12);
		}
		for (let s = 0; s < 3; s++) {
			const re = new Float64Array(fftSize);
			const im = new Float64Array(fftSize);
			for (let k = 0; k < fftSize; k++) {
				const j = k < bins ? k : fftSize - k;
				const lo = clamp((split1 + soft - j) / (2 * soft), 0, 1);
				const share = s === 0 ? mask[j] : (1 - mask[j]) * (s === 1 ? lo : 1 - lo);
				re[k] = middle.re[k] * share;
				im[k] = middle.im[k] * share;
			}
			fft(re, im, -1);
			for (let i = 0; i < fftSize; i++) {
				const index = middle.a + i;
				if (index >= 0 && index < length) {
					const weight = (win[i] / fftSize) * ((2 * hop) / fftSize);
					out[s][0][index] += re[i] * weight;
					out[s][1][index] += im[i] * weight;
				}
			}
		}
	}
	return { drums: out[0], bass: out[1], music: out[2] };
}
