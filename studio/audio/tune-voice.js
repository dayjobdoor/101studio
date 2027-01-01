// Pitch correction that keeps the voice's character (PSOLA), and voice cleaning.

function trackVoicePitch(x, sampleRate) {
	const factor = 3;
	const length = Math.floor(x.length / factor);
	const y = new Float32Array(length);
	for (let i = 0; i < length; i++) y[i] = (x[i * factor] + x[i * factor + 1] + x[i * factor + 2]) / 3;
	const lowRate = sampleRate / factor;
	const hop = Math.round(lowRate * 0.008);
	const windowSize = Math.round(lowRate * 0.045);
	const raw = [];
	for (let i = 0; i < length; i += hop) {
		const from = Math.max(0, i - (windowSize >> 1));
		const pitch =
			from + windowSize <= length
				? detectPitch(y.subarray(from, from + windowSize), lowRate, 70, 900)
				: { hz: 0, clear: 0 };
		raw.push(pitch.hz && pitch.clear > 0.68 ? 69 + 12 * Math.log2(pitch.hz / 440) : 0);
	}
	const med = raw.map((_midi, i) => {
		const around = raw
			.slice(Math.max(0, i - 2), i + 3)
			.filter(Boolean)
			.sort((a, b) => a - b);
		return around.length >= 3 ? around[around.length >> 1] : 0;
	});
	for (let i = 1; i < med.length; i++)
		if (!med[i] && med[i - 1]) {
			let j = i;
			while (j < med.length && !med[j]) j++;
			if (j < med.length && j - i <= 5 && Math.abs(med[j] - med[i - 1]) < 2)
				for (let k = i; k < j; k++) med[k] = med[i - 1] + ((med[j] - med[i - 1]) * (k - i + 1)) / (j - i + 1);
			else i = j;
		}
	return { m: med, hop: hop * factor };
}

// Options: `scale` the pitch classes it may sing, `amt` strength 0-1, `ms` time to reach a note, `step` scale degrees up or
// down (a harmony), `oct` octaves, `cents` the tuning of A.
function tuneVoice(chs, sampleRate, options = {}) {
	const { scale = null, amt = 1, ms = 40, step = 0, oct = 0, cents = 0 } = options;
	const length = chs[0].length;
	const mono = chs.length > 1 ? chs[0].map((channel, i) => (channel + chs[1][i]) / 2) : chs[0];
	const { m: midiTrack, hop } = trackVoicePitch(mono, sampleRate);
	const off = cents / 100;
	const allowed =
		Array.isArray(scale) && scale.length
			? [...new Set(scale)].sort((a, b) => a - b)
			: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
	const nearestInScale = (midi) => {
		let nearest = 0;
		let bestDistance = 99;
		for (let k = Math.floor(midi) - 7; k <= midi + 7; k++)
			if (allowed.includes(((k % 12) + 12) % 12) && Math.abs(k - midi) < bestDistance) {
				bestDistance = Math.abs(k - midi);
				nearest = k;
			}
		return nearest;
	};
	const stepUp = (degree) => {
		if (!step) return degree;
		const i = allowed.indexOf(((degree % 12) + 12) % 12);
		const j = i + step;
		const noteCount = allowed.length;
		return degree - allowed[i] + allowed[((j % noteCount) + noteCount) % noteCount] + 12 * Math.floor(j / noteCount);
	};
	// The pitch shift at each moment.
	const shifts = new Float32Array(midiTrack.length);
	let correction = 0;
	let held = null;
	let was = false;
	const approach = 1 - Math.exp(-((hop / sampleRate) * 1000) / Math.max(1, ms));
	for (let i = 0; i < midiTrack.length; i++) {
		if (!midiTrack[i]) {
			was = false;
			shifts[i] = correction;
			continue;
		}
		const midi = midiTrack[i] - off;
		if (!was || held == null || Math.abs(midi - held) > 0.62) held = nearestInScale(midi);
		const want = (held - midi) * amt + (stepUp(held) - held) + oct * 12;
		if (!was && step + oct !== 0) correction = stepUp(held) - held + oct * 12;
		correction += (want - correction) * (ms < 2 ? 1 : approach);
		shifts[i] = correction;
		was = true;
	}
	return shiftVoice(chs, mono, sampleRate, midiTrack, hop, shifts);
}

// The peaks of a voice's waves: [sample, period], a period of 0 every 6 ms where it has no pitch.
function pitchMarks(mono, sampleRate, midiTrack, hop) {
	const length = mono.length;
	const marks = [];
	for (let position = 0; position < length; ) {
		const midi = midiTrack[Math.min(midiTrack.length - 1, Math.max(0, Math.round(position / hop)))];
		if (!midi) {
			marks.push([position, 0]);
			position += Math.round(sampleRate * 0.006);
			continue;
		}
		const period = sampleRate / (440 * 2 ** ((midi - 69) / 12));
		let bestMark = position;
		let best = -9;
		const lo = Math.max(0, Math.round(position - period * 0.22));
		const hi = Math.min(length - 1, Math.round(position + period * 0.22));
		for (let i = lo; i <= hi; i++)
			if (mono[i] > best) {
				best = mono[i];
				bestMark = i;
			}
		if (marks.length && bestMark <= marks.at(-1)[0]) bestMark = marks.at(-1)[0] + Math.round(period * 0.6);
		marks.push([bestMark, period]);
		position = Math.round(bestMark + period);
	}
	return marks;
}

// Moves the pitch of `chs` by `shifts` semitones, one for each `hop` of samples, and keeps the voice's character and length.
function shiftVoice(chs, mono, sampleRate, midiTrack, hop, shifts) {
	const length = mono.length;
	const frameAt = (sample) => Math.min(midiTrack.length - 1, Math.max(0, Math.round(sample / hop)));
	const marks = pitchMarks(mono, sampleRate, midiTrack, hop);
	const out = chs.map(() => new Float32Array(length));
	const sum = new Float32Array(length);
	let j = 0;
	for (let position = 0; position < length && marks.length; ) {
		while (j + 1 < marks.length && Math.abs(marks[j + 1][0] - position) <= Math.abs(marks[j][0] - position)) j++;
		const [markTime, markPeriod] = marks[j];
		const period = markPeriod || sampleRate * 0.006;
		const halfGrain = Math.round(period);
		const ratio = markPeriod ? 2 ** (shifts[frameAt(position)] / 12) : 1;
		const outCenter = Math.round(position);
		for (let k = -halfGrain; k <= halfGrain; k++) {
			const outIndex = outCenter + k;
			const inIndex = markTime + k;
			if (outIndex < 0 || outIndex >= length || inIndex < 0 || inIndex >= length) continue;
			const weight = 0.5 + 0.5 * Math.cos((Math.PI * k) / halfGrain);
			sum[outIndex] += weight;
			for (let h = 0; h < chs.length; h++) out[h][outIndex] += chs[h][inIndex] * weight;
		}
		position += Math.max(8, period / ratio);
	}
	for (const y of out) for (let i = 0; i < length; i++) y[i] /= Math.max(0.35, sum[i]);
	return out;
}

// Makes read-out speech livelier: its rises and falls become `range` times as wide, and all of it `lift` semitones higher.
function enlivenVoice(samples, sampleRate, range = 1, lift = 0) {
	const { m: midiTrack, hop } = trackVoicePitch(samples, sampleRate);
	const voiced = midiTrack.filter(Boolean).sort((a, b) => a - b);
	if (voiced.length < 8) return samples;
	const middle = voiced[voiced.length >> 1];
	const shifts = new Float32Array(midiTrack.length);
	let shift = lift;
	for (let i = 0; i < midiTrack.length; i++) {
		if (midiTrack[i]) shift += (clamp((midiTrack[i] - middle) * (range - 1), -5, 5) + lift - shift) * 0.5;
		shifts[i] = shift;
	}
	return shiftVoice([samples], samples, sampleRate, midiTrack, hop, shifts)[0];
}

// Cleans a voice: removes rumble, breath and room noise between words, and evens out the level.
function cleanVoice(chs, sampleRate) {
	const length = chs[0].length;
	const hop = Math.round(sampleRate * 0.01);
	const levels = [];
	for (let i = 0; i < length; i += hop) {
		let energy = 0;
		for (let k = i; k < Math.min(length, i + hop); k++) energy += chs[0][k] * chs[0][k];
		levels.push(Math.sqrt(energy / hop));
	}
	const sorted = levels.toSorted((a, b) => a - b);
	const floor = sorted[Math.floor(sorted.length * 0.12)] || 0;
	const loud = sorted[Math.floor(sorted.length * 0.92)] || 1e-4;
	const threshold = Math.min(loud * 0.16, Math.max(floor * 2.4, loud * 0.03));
	let gateGain = 0;
	let averageLevel = loud;
	const gains = levels.map((v, i) => {
		const recentPeak = Math.max(v, levels[i + 3] || 0, levels[i - 6] || 0, levels[i - 12] || 0);
		const open = recentPeak > threshold ? 1 : 0.09;
		gateGain += (open - gateGain) * (open > gateGain ? 0.55 : 0.1);
		if (v > threshold) averageLevel += (v - averageLevel) * 0.02;
		return gateGain * Math.min(3.2, Math.max(0.5, (loud * 0.62) / Math.max(averageLevel * 0.72, 1e-5)));
	});
	const highPassFactor = Math.exp((-2 * Math.PI * 85) / sampleRate);
	let peak = 0;
	const out = chs.map((x) => {
		const y = new Float32Array(length);
		let previousOut = 0;
		let previousIn = 0;
		for (let i = 0; i < length; i++) {
			const filtered = highPassFactor * (previousOut + x[i] - previousIn);
			previousOut = filtered;
			previousIn = x[i];
			const position = i / hop;
			const frame = position | 0;
			const fraction = position - frame;
			y[i] = filtered * (gains[frame] * (1 - fraction) + (gains[frame + 1] ?? gains[frame]) * fraction);
			peak = Math.max(peak, Math.abs(y[i]));
		}
		return y;
	});
	const makeUp = peak ? 0.82 / peak : 1;
	for (const y of out) for (let i = 0; i < length; i++) y[i] *= makeUp;
	return out;
}
