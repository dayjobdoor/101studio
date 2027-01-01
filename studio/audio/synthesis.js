// Synthesizes drum hits and notes, and renders a pattern song to audio.

function synthDrum(kind) {
	const len =
		({
			kick: 0.34,
			snare: 0.2,
			clap: 0.2,
			hat: 0.05,
			open: 0.22,
			rim: 0.05,
			cow: 0.3,
			tomL: 0.4,
			tomH: 0.3,
			shaker: 0.09,
			horn: 0.9,
			siren: 1.6,
			sub: 0.9,
			laser: 0.55,
			rewind: 0.72,
			riser: 1.4,
			impact: 1.1,
			scratch: 0.36,
			jingle: 1.15,
		}[kind] *
			SAMPLE_RATE) |
		0;
	const samples = new Float32Array(len);
	let phase = 0;
	let last = 0;
	for (let i = 0; i < len; i++) {
		const seconds = i / SAMPLE_RATE;
		const noise = Math.random() * 2 - 1;
		const highPassed = noise - last;
		last = noise;
		if (kind === "kick") {
			phase += (2 * Math.PI * (47 + 130 * Math.exp(-seconds * 38))) / SAMPLE_RATE;
			samples[i] = Math.sin(phase) * Math.exp(-seconds * 9);
		} else if (kind === "snare")
			samples[i] =
				noise * 0.5 * Math.exp(-seconds * 20) +
				Math.sin(2 * Math.PI * 185 * seconds) * 0.6 * Math.exp(-seconds * 26);
		else if (kind === "clap")
			samples[i] =
				highPassed *
				0.4 *
				(seconds < 0.03 ? Math.exp(-mod(seconds, 0.01) * 190) : Math.exp(-(seconds - 0.03) * 24));
		else if (kind === "rim")
			samples[i] =
				(Math.sin(2 * Math.PI * 1700 * seconds) + Math.sin(2 * Math.PI * 480 * seconds)) *
				0.45 *
				Math.exp(-seconds * 110);
		else if (kind === "cow")
			samples[i] =
				(Math.sign(Math.sin(2 * Math.PI * 540 * seconds)) + Math.sign(Math.sin(2 * Math.PI * 800 * seconds))) *
				0.22 *
				Math.exp(-seconds * 13);
		else if (kind === "tomL" || kind === "tomH") {
			phase += (2 * Math.PI * (kind === "tomL" ? 85 : 150) * (1 + 0.6 * Math.exp(-seconds * 22))) / SAMPLE_RATE;
			samples[i] = Math.sin(phase) * 0.8 * Math.exp(-seconds * 9);
		} else if (kind === "shaker") samples[i] = highPassed * 0.3 * Math.sin((Math.PI * i) / len);
		else if (kind === "horn") {
			let value = 0;
			for (const partials of [440, 554, 659, 447])
				value += mod(seconds * partials * (1 - 0.03 * Math.exp(-seconds * 30)), 1) - 0.5;
			samples[i] =
				Math.tanh(value * 1.6) *
				0.55 *
				Math.min(1, seconds * 90) *
				(seconds < 0.75 ? 1 : 1 - (seconds - 0.75) / 0.15);
		} else if (kind === "siren") {
			phase += (2 * Math.PI * (700 + 380 * Math.sin(2 * Math.PI * 2.4 * seconds))) / SAMPLE_RATE;
			samples[i] = (Math.sin(phase) + 0.3 * Math.sin(3 * phase)) * 0.45 * Math.exp(-seconds * 1.2);
		} else if (kind === "sub") {
			phase += (2 * Math.PI * (38 + 60 * Math.exp(-seconds * 7))) / SAMPLE_RATE;
			samples[i] = Math.tanh(Math.sin(phase) * 1.4) * 0.85 * Math.exp(-seconds * 3);
		} else if (kind === "laser") {
			const hz = 2400 * Math.exp(-seconds * 6.8) + 120;
			phase += (2 * Math.PI * hz) / SAMPLE_RATE;
			samples[i] =
				(Math.sin(phase) * 0.7 + (mod(phase / (2 * Math.PI), 1) - 0.5) * 0.5) *
				0.65 *
				Math.min(1, seconds * 120) *
				Math.exp(-seconds * 3.8);
		} else if (kind === "rewind") {
			const progress = seconds / 0.72;
			const hz = 180 + 2600 * progress * progress * (1 + 0.14 * Math.sin(2 * Math.PI * 19 * seconds));
			phase += (2 * Math.PI * hz) / SAMPLE_RATE;
			samples[i] =
				(Math.sin(phase) * 0.45 + Math.sin(2.5 * phase) * 0.25 + highPassed * 0.22) *
				Math.sin(Math.PI * progress) *
				0.72;
		} else if (kind === "riser") {
			const progress = seconds / 1.4;
			const hz = 160 + 1800 * progress * progress;
			phase += (2 * Math.PI * hz) / SAMPLE_RATE;
			samples[i] =
				(Math.sin(phase) * 0.32 + (mod(phase / (2 * Math.PI), 1) - 0.5) * 0.25 + highPassed * 0.38) *
				progress *
				0.65;
		} else if (kind === "impact") {
			phase += (2 * Math.PI * (34 + 90 * Math.exp(-seconds * 12))) / SAMPLE_RATE;
			samples[i] =
				(Math.tanh(Math.sin(phase) * 1.8) * 0.75 * Math.exp(-seconds * 2.8) +
					highPassed * 0.45 * Math.exp(-seconds * 5.2)) *
				0.85;
		} else if (kind === "scratch") {
			const seg = mod(seconds * 11, 1);
			const hz = seg < 0.5 ? 260 + 1100 * seg : 1360 - 1100 * (seg - 0.5);
			phase += (2 * Math.PI * hz) / SAMPLE_RATE;
			samples[i] =
				Math.tanh((mod(phase / (2 * Math.PI), 1) - 0.5) * 3.2) *
				0.55 *
				Math.sin(Math.PI * seg) *
				Math.exp(-seconds * 2.5);
		} else if (kind === "jingle") {
			const notes = [
				[0, 523.25],
				[0.08, 659.25],
				[0.16, 783.99],
				[0.24, 987.77],
				[0.32, 1174.66],
			];
			let sum = 0;
			for (const [at, hz] of notes) {
				if (seconds < at) continue;
				const t = seconds - at;
				sum +=
					(Math.sin(2 * Math.PI * hz * t) * 0.55 + Math.sin(2 * Math.PI * hz * 2 * t) * 0.22) *
					Math.exp(-t * 3.6) *
					Math.min(1, t * 140);
			}
			const subT = seconds;
			sum += Math.sin(2 * Math.PI * 130.81 * subT) * 0.35 * Math.exp(-subT * 2.4);
			samples[i] = Math.tanh(sum * 0.85) * 0.65;
		} else samples[i] = highPassed * 0.35 * Math.exp(-seconds * (kind === "hat" ? 75 : 14));
		samples[i] *= Math.min(1, (len - i) / 200);
	}
	return samples;
}

// Tuning of notes: the reference A, and just intonation, whose intervals are whole-number ratios above the tonic.
let TUNING = { a4: 440, just: 0, root: null };
const JUST_RATIOS = [1, 16 / 15, 9 / 8, 6 / 5, 5 / 4, 4 / 3, 45 / 32, 3 / 2, 8 / 5, 5 / 3, 9 / 5, 15 / 8];

const pitchClassOf = (key) => {
	const match = /^([A-G])([#b]?)/.exec(key || "");
	return match
		? mod(
				{ C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[match[1]] +
					(match[2] === "#" ? 1 : match[2] === "b" ? -1 : 0),
				12,
			)
		: 0;
};

const justFrequency = (tonicHz, semis) => tonicHz * 2 ** Math.floor(semis / 12) * JUST_RATIOS[mod(semis, 12)];

const noteFrequency = (note, root = 0) => {
	const reference = TUNING.a4 || 440;
	const equalTempered = (midi) => reference * 2 ** ((midi - 69) / 12);
	if (!TUNING.just) return equalTempered(note);
	const interval = mod(note - (TUNING.root ?? root), 12);
	return justFrequency(equalTempered(note - interval), interval);
};

function synthNote(note, dur, type, cut, det = 0, frequency = noteFrequency(note)) {
	const length = (dur * SAMPLE_RATE) | 0;
	const samples = new Float32Array(length);
	const phaseStep = (frequency * 2 ** ((TUNING.just ? 0 : det) / 1200)) / SAMPLE_RATE;
	let phase = 0;
	let y1 = 0;
	let smoothed = 0;
	let cutoffFactor = 0;
	for (let i = 0; i < length; i++) {
		const progress = i / length;
		if (i % 32 === 0) cutoffFactor = 1 - Math.exp((-2 * Math.PI * cut * 0.35 ** progress) / SAMPLE_RATE);
		phase += phaseStep;
		if (phase >= 1) phase -= 1;
		let value;
		if (type === "saw") {
			value = 2 * phase - 1;
			if (phase < phaseStep) {
				const x = phase / phaseStep;
				value -= x + x - x * x - 1;
			} else if (phase > 1 - phaseStep) {
				const x = (phase - 1) / phaseStep;
				value -= x * x + x + x + 1;
			}
		} else value = type === "sine" ? Math.sin(2 * Math.PI * phase) : 4 * Math.abs(phase - 0.5) - 1;
		y1 += cutoffFactor * (value - y1);
		smoothed += cutoffFactor * (y1 - smoothed);
		samples[i] = smoothed * Math.min(1, i / 300, (1 - progress) / 0.3);
	}
	return samples;
}

async function renderSong(song, options = {}) {
	await new Promise((resolve) => setTimeout(resolve)); // Lets the "preparing" message paint first.
	const bpm = clamp(Number(options.bpm ?? song.bpm) || 120, 60, 200);
	const step = 60 / bpm / 4;
	let form = (Array.isArray(song.sections) ? song.sections : []).map((section) => [
		clamp(section?.bars | 0, 1, 64),
		Array.isArray(section?.parts) ? section.parts : SONG_PARTS,
	]);
	if (!form.length) form = DEFAULT_ARRANGEMENT;
	if (options.form) form = options.form;
	const bars = Math.min(
		128,
		form.reduce((sum, [barCount]) => sum + barCount, 0),
	);
	const len = Math.ceil(bars * 16 * step * SAMPLE_RATE);
	// Each distinct sound is synthesized once, then mixed by addition: dry drums, ducked music, and the lead's echo send.
	const drum = new Float32Array(len);
	const left = new Float32Array(len);
	const right = new Float32Array(len);
	const send = new Float32Array(len);
	const duck = new Float32Array(len).fill(1);
	const memo = new Map();
	const once = (key, make) => {
		if (!memo.has(key)) memo.set(key, make());
		return memo.get(key);
	};
	const mix = (to, from, at, vol) => {
		const count = Math.min(from.length, len - at);
		for (let i = 0; i < count; i++) to[at + i] += from[i] * vol;
	};
	const tone = (...at) => once(at.join(), () => synthNote(...at));
	const level = { kick: 0.95, snare: 0.55, clap: 0.6, hat: 0.45, open: 0.4 };
	const drums = Object.keys(level);
	const ok = (name) => typeof name === "number" && name >= 12 && name <= 108;
	let bar = 0;
	for (const [barCount, parts] of form)
		for (let k = 0; k < barCount && bar < bars; k++, bar++) {
			const has = (part) => parts.includes(part);
			const key = pitchClassOf(song.key);
			for (let stepInBar = 0; stepInBar < 16; stepInBar++) {
				const i = bar * 16 + stepInBar;
				const at = Math.round(i * step * SAMPLE_RATE);
				for (const partName of drums) {
					const line = song[partName];
					if (!has(partName) || typeof line !== "string" || !line) continue;
					const mark = line[i % line.length];
					if (!"xXo".includes(mark)) continue;
					if (!options.only || options.only === partName)
						mix(
							drum,
							once(partName, () => synthDrum(partName)),
							at,
							level[partName] * (mark === "X" ? 1 : mark === "x" ? 0.85 : 0.4),
						);
					if (partName === "kick") {
						const mixLength = (step * 2.6 * SAMPLE_RATE) | 0;
						for (let j = 0; j < mixLength && at + j < len; j++) duck[at + j] = 0.3 + (0.7 * j) / mixLength;
					}
				}
				for (const partName of ["bass", "lead"]) {
					const line = song[partName];
					if (
						!has(partName) ||
						(options.only && options.only !== partName) ||
						!Array.isArray(line) ||
						!line.length
					)
						continue;
					const note = line[i % line.length];
					if (!ok(note)) continue;
					if (partName === "bass")
						for (const channel of [left, right]) {
							mix(channel, tone(note, step * 1.6, "saw", 900, 0, noteFrequency(note, key)), at, 0.34);
							mix(channel, tone(note, step * 1.6, "sine", 2000, 0, noteFrequency(note, key)), at, 0.3);
						}
					else {
						const voiceSamples = tone(note, step * 1.4, "tri", 4200, 0, noteFrequency(note, key));
						mix(left, voiceSamples, at, 0.16);
						mix(right, voiceSamples, at, 0.16);
						mix(send, voiceSamples, at, 0.09);
					}
				}
			}
			const chord = Array.isArray(song.chords) && song.chords.length ? song.chords[bar % song.chords.length] : null;
			const at = Math.round(bar * 16 * step * SAMPLE_RATE);
			if (has("chords") && (!options.only || options.only === "chords") && Array.isArray(chord))
				for (const note of chord.filter(ok).slice(0, 6)) {
					const frequency = TUNING.just
						? justFrequency(noteFrequency(chord[0], key), note - chord[0])
						: noteFrequency(note);
					mix(left, tone(note, 16 * step, "saw", 1700, -8, frequency), at, 0.09);
					mix(right, tone(note, 16 * step, "saw", 1700, 8, frequency), at, 0.09);
				}
		}
	const lag = Math.round(step * 3 * SAMPLE_RATE);
	for (let i = lag; i < len; i++) send[i] += send[i - lag] * 0.38; // The send now also holds the dry hit, so it is read one delay later.
	let peak = 1e-9;
	for (let i = 0; i < len; i++) {
		const echo = i >= lag ? send[i - lag] : 0;
		left[i] = drum[i] + (left[i] + echo) * duck[i];
		right[i] = drum[i] + (right[i] + echo) * duck[i];
		peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
	}
	const buffer = new AudioBuffer({ length: len, numberOfChannels: 2, sampleRate: SAMPLE_RATE });
	for (const [i, side] of [left, right].entries()) {
		for (let j = 0; j < len; j++) side[j] *= options.gain ?? 0.85 / peak;
		buffer.copyToChannel(side, i);
	}
	return { buffer, bpm, off: 0, grid: 4 };
}
