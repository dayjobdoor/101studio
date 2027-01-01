// Sings: each spoken syllable is held at its note's pitch.
//
// `parts`: { か: samples }. `events`: [{ m, at, dur, hz }], a mora with its times in seconds. Optional for an event:
// `force` its level (1 = usual), `glide` the seconds it takes from the pitch before, `depth` (cents), `rate` (Hz) and
// `after` (seconds) of its vibrato, `cut` for a syllable stopped short, and `steps`: [{ at, hz, ... }], notes it goes on
// to while the vowel is held, `at` counted from its start.
// `voice`: `breath` 0-1, `body` semitones the character of the voice moves (down: larger).

const SUNG_LEVEL = 0.13;
const SUNG_JOIN_SECONDS = 0.03;
const SUNG_GLIDE_SECONDS = 0.045;

// How far a held note is from its pitch, in semitones, `since` seconds after it starts: the slide in and the vibrato.
function sungBend(note, since, noteLength, cameFrom) {
	const { rate = 5.4, after = 0.18, depth = noteLength > 0.34 ? 28 : 0, glide = SUNG_GLIDE_SECONDS } = note;
	const vibrato = Math.min(1, Math.max(0, (since - after) * 4)) * (depth / 100) * Math.sin(2 * Math.PI * rate * since);
	const left = glide > 0 ? Math.max(0, 1 - since / glide) : 0;
	const slide = cameFrom
		? 12 * Math.log2(cameFrom / note.hz) * left * left * (3 - 2 * left)
		: -0.7 * Math.exp(-since * 38);
	return vibrato + slide;
}

// Finds in a spoken syllable the vowel to hold, and how loud each of its waves is.
function prepareSyllable(x, sampleRate) {
	if (!x || x.length <= sampleRate * 0.05) return null;
	const { m: pitchTrack, hop } = trackVoicePitch(x, sampleRate);
	const marks = pitchMarks(x, sampleRate, pitchTrack, hop);
	const levels = marks.map(([center, period]) => {
		const reach = Math.round(period || sampleRate * 0.005);
		let energy = 0;
		for (let i = Math.max(0, center - reach); i < Math.min(x.length, center + reach); i++) energy += x[i] * x[i];
		return Math.sqrt(energy / (2 * reach)) + 1e-9;
	});
	// A consonant may seem to have a pitch, but the vowel is louder.
	const loudest = Math.max(...levels.filter((_, i) => marks[i][1]), 0);
	const isVowel = (i) => marks[i]?.[1] && levels[i] > loudest * 0.3;
	const firstVoiced = marks.findIndex((_, i) => isVowel(i) && isVowel(i + 1) && isVowel(i + 2));
	let lastVoiced = marks.length - 1;
	while (lastVoiced > firstVoiced && !isVowel(lastVoiced)) lastVoiced--;
	if (firstVoiced < 0 || lastVoiced - firstVoiced <= 5) return null;
	const from = firstVoiced + Math.floor((lastVoiced - firstVoiced) * 0.34);
	const to = firstVoiced + Math.ceil((lastVoiced - firstVoiced) * 0.72);
	let held = 0;
	for (let i = from; i <= to; i++) held += levels[i] / (to - from + 1);
	return { x, marks, levels, firstVoiced, from, to, gain: SUNG_LEVEL / held, held };
}

function singSyllables(parts, events, sampleRate, len, { breath = 0, body = 0 } = {}) {
	const out = new Float32Array(Math.ceil(len * sampleRate));
	const made = new Map();
	const ready = (mora) => {
		if (!made.has(mora)) made.set(mora, prepareSyllable(parts[mora], sampleRate));
		return made.get(mora);
	};
	const bodyRatio = 2 ** (body / 12);
	// The same noise every time, so that a render is the same as the one before.
	let seed = 7;
	const noise = () => (seed = (seed * 16807) % 2147483647) / 1073741823.5 - 1;
	let before = null;
	events.forEach((event, order) => {
		const { m: mora, at, cut, force = 1 } = event;
		const syllable = ready(mora);
		if (!syllable) return;
		const dur = event.dur * (cut ? 0.55 : 1);
		const next = events[order + 1];
		const joinedBefore = before && at - before.end < SUNG_JOIN_SECONDS;
		const joinedAfter = next && !cut && next.at - at - event.dur < SUNG_JOIN_SECONDS;
		const { x, marks, levels, firstVoiced, from, to, held } = syllable;
		const level = syllable.gain * force;
		const on = marks[firstVoiced][0];
		const startSample = Math.round(at * sampleRate);
		const heldLength = (Math.max(0.07, dur) + (joinedAfter ? SUNG_JOIN_SECONDS : 0)) * sampleRate;
		const release = joinedAfter
			? SUNG_JOIN_SECONDS * 1.4 * sampleRate
			: Math.min(heldLength * 0.35, sampleRate * (cut ? 0.02 : 0.05));
		const pre = Math.min(on, Math.round(sampleRate * 0.13));
		for (let i = 0; i < pre; i++) {
			const outIndex = startSample - pre + i;
			if (outIndex >= 0 && outIndex < out.length)
				out[outIndex] += x[on - pre + i] * level * Math.min(1, i / 90) * Math.min(1, (pre - i) / 60);
		}
		const steps = [{ ...event, at: 0 }, ...(event.steps || [])];
		let stepIndex = 0;
		const frequencyAt = (seconds) => {
			while (stepIndex + 1 < steps.length && steps[stepIndex + 1].at <= seconds) stepIndex++;
			const step = steps[stepIndex];
			const since = seconds - step.at;
			const stepLength = (steps[stepIndex + 1]?.at ?? dur) - step.at;
			const cameFrom = stepIndex ? steps[stepIndex - 1].hz : joinedBefore ? before.hz : 0;
			return step.hz * 2 ** (sungBend(step, since, stepLength, cameFrom) / 12);
		};
		const buf = new Float32Array(Math.ceil(heldLength) + 800);
		const weights = new Float32Array(buf.length);
		const natural = marks[from][0] - on;
		const addGrain = ([markTime, markPeriod], outCenter, share = 1, evened = 1) => {
			const halfGrain = Math.round(markPeriod || sampleRate / 200);
			for (let k = -halfGrain; k <= halfGrain; k++) {
				const outIndex = outCenter + k;
				const inPosition = markTime + k * bodyRatio;
				const inIndex = Math.floor(inPosition);
				if (outIndex < 0 || outIndex >= buf.length || inIndex < 0 || inIndex + 1 >= x.length) continue;
				const fraction = inPosition - inIndex;
				const weight = 0.5 + 0.5 * Math.cos((Math.PI * k) / halfGrain);
				buf[outIndex] += (x[inIndex] + (x[inIndex + 1] - x[inIndex]) * fraction) * weight * share * evened;
				weights[outIndex] += weight * share;
			}
		};
		// The held vowel wanders slowly through its waves, two of them blended: jumping between waves would growl.
		let j = firstVoiced;
		let wander = from;
		let way = 0.12;
		for (let position = 0; position < heldLength; ) {
			const outCenter = Math.round(position);
			if (position < natural) {
				while (j < from && marks[j + 1][0] - on <= position) j++;
				addGrain(marks[j], outCenter);
			} else {
				const lower = Math.min(to - 1, Math.floor(wander));
				const share = wander - lower;
				const evened = (i) => Math.min(2.5, held / levels[i]);
				addGrain(marks[lower], outCenter, 1 - share, evened(lower));
				addGrain(marks[lower + 1], outCenter, share, evened(lower + 1));
				wander += way;
				if (wander >= to) way = -0.12;
				if (wander <= from) way = 0.12;
				wander = Math.min(to, Math.max(from, wander));
			}
			position += sampleRate / frequencyAt(position / sampleRate);
		}
		const attack = joinedBefore ? sampleRate * SUNG_JOIN_SECONDS : 40;
		let lastNoise = 0;
		for (let i = 0; i < heldLength; i++) {
			const outIndex = startSample + i;
			if (outIndex >= out.length) break;
			const envelope = Math.min(1, (heldLength - i) / release) * Math.min(1, i / attack + 0.3) * level;
			let sample = (buf[i] / Math.max(0.4, weights[i])) * (1 - breath * 0.45);
			if (breath) {
				// Air is the high part of noise.
				const air = noise();
				sample += (air - lastNoise) * breath * held * 0.35;
				lastNoise = air;
			}
			out[outIndex] += sample * envelope;
		}
		before = { end: at + event.dur, hz: steps.at(-1).hz };
	});
	let peak = 0;
	for (const sample of out) peak = Math.max(peak, Math.abs(sample));
	if (peak > 0.9) for (let i = 0; i < out.length; i++) out[i] *= 0.9 / peak;
	return out;
}

// Splits a recording of words separated by silence into single words.
function splitSyllables(x, sampleRate) {
	const hop = Math.round(sampleRate * 0.01);
	const levels = [];
	for (let i = 0; i < x.length; i += hop) {
		let loudest = 0;
		for (let k = i; k < Math.min(x.length, i + hop); k++) loudest = Math.max(loudest, Math.abs(x[k]));
		levels.push(loudest > 0.006);
	}
	const out = [];
	let start = -1;
	let quiet = 0;
	for (let i = 0; i <= levels.length; i++) {
		if (levels[i]) {
			if (start < 0) start = i;
			quiet = 0;
		} else if (start >= 0 && (++quiet > 14 || i === levels.length)) {
			out.push(x.slice(Math.max(0, (start - 1) * hop), Math.min(x.length, (i - quiet + 2) * hop)));
			start = -1;
			quiet = 0;
		}
	}
	return out.filter((y) => y.length > sampleRate * 0.03);
}
