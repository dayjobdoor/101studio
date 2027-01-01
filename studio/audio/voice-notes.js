// Finds the notes in a recorded voice, and renders the recording again with other pitches, times and levels.
//
// A note: `a`-`b` where it sounds in the recording (seconds) and `m` its pitch there (MIDI number). Its edits are optional:
// `s` semitones up, `at`-`to` where it sounds now, `d` and `v` how much of its drift and vibrato stays (1 = as sung),
// `g` dB, `f` semitones the character of the voice moves (its formants).

const VOICE_NOTE_MIN = 0.09;

// Cuts a run of pitches into steady stretches: the cut that leaves the least deviation, each cut costing `CUT_COST`.
// Vibrato stays whole, because half a wave deviates less than a cut costs.
function steadyStretches(pitches, shortest) {
	const CUT_COST = 3.5;
	const count = pitches.length;
	const longest = shortest * 60;
	const sums = new Float64Array(count + 1);
	const squares = new Float64Array(count + 1);
	pitches.forEach((pitch, i) => {
		sums[i + 1] = sums[i] + pitch;
		squares[i + 1] = squares[i] + pitch * pitch;
	});
	const best = new Float64Array(count + 1).fill(Infinity);
	const cameFrom = new Int32Array(count + 1);
	best[0] = 0;
	for (let end = 1; end <= count; end++)
		for (let start = Math.max(0, end - longest); start <= end - Math.min(shortest, count); start++) {
			const sum = sums[end] - sums[start];
			const cost = best[start] + squares[end] - squares[start] - (sum * sum) / (end - start) + CUT_COST;
			if (cost < best[end]) {
				best[end] = cost;
				cameFrom[end] = start;
			}
		}
	const deviation = (start, end) =>
		squares[end] - squares[start] - (sums[end] - sums[start]) ** 2 / Math.max(1, end - start);
	const out = [];
	for (let end = count; end > 0; end = cameFrom[end]) {
		const start = cameFrom[end];
		const after = out[0];
		// A stretch longer than `longest` was cut only because it is: it is whole again where the cut did not pay.
		if (after && deviation(start, after[1]) <= deviation(start, end) + deviation(...after) + CUT_COST)
			after[0] = start;
		else out.unshift([start, end]);
	}
	return out;
}

const averageOf = (values, from = 0, to = values.length) => {
	let sum = 0;
	for (let i = from; i < to; i++) sum += values[i];
	return sum / Math.max(1, to - from);
};

/** The notes of a voice, with the pitch (`m`, 0 where none) and level of each `hop` samples. */
function findVoiceNotes(mono, sampleRate) {
	const { m: pitches, hop } = trackVoicePitch(mono, sampleRate);
	const frameSeconds = hop / sampleRate;
	const levels = new Float32Array(pitches.length);
	for (let i = 0; i < levels.length; i++) {
		let energy = 0;
		const from = Math.max(0, i * hop - hop);
		const to = Math.min(mono.length, i * hop + hop);
		for (let k = from; k < to; k++) energy += mono[k] * mono[k];
		levels[i] = Math.sqrt(energy / Math.max(1, to - from));
	}
	const framesIn = (seconds) => Math.max(1, Math.round(seconds / frameSeconds));
	const shortest = framesIn(VOICE_NOTE_MIN);
	const stretches = [];
	const loudest = (from, to) => {
		let peak = 0;
		for (let i = from; i < to; i++) peak = Math.max(peak, levels[i]);
		return peak;
	};
	// The same pitch sung twice: the level falls between.
	const cutWhereQuiet = (from, to) => {
		let quietest = -1;
		for (let i = from + shortest; i < to - shortest; i++)
			if (
				levels[i] < 0.3 * Math.min(loudest(from, i), loudest(i, to)) &&
				(quietest < 0 || levels[i] < levels[quietest])
			)
				quietest = i;
		if (quietest < 0) {
			stretches.push([from, to]);
			return;
		}
		cutWhereQuiet(from, quietest);
		cutWhereQuiet(quietest, to);
	};
	for (let i = 0; i < pitches.length; i++) {
		if (!pitches[i]) continue;
		let end = i;
		while (end < pitches.length && pitches[end]) end++;
		const run = pitches.slice(i, end);
		const parts = steadyStretches(run, framesIn(0.06));
		// A slide into or out of a note is a part of that note.
		for (let k = 0; k < parts.length && parts.length > 1; k++) {
			const [from, to] = parts[k];
			if (to - from >= shortest) continue;
			const middle = averageOf(run, from, to);
			const distance = (part) => (part ? Math.abs(averageOf(run, ...part) - middle) : Infinity);
			if (distance(parts[k - 1]) < distance(parts[k + 1])) parts[k - 1][1] = to;
			else parts[k + 1][0] = from;
			parts.splice(k--, 1);
		}
		for (const [from, to] of parts) if (to - from >= framesIn(0.05)) cutWhereQuiet(i + from, i + to);
		i = end;
	}
	const notes = stretches.map(([from, to], i) => {
		const margin = Math.floor((to - from) * 0.15);
		const steady = pitches.slice(from + margin, to - margin);
		const middle = steady.toSorted((x, y) => x - y)[steady.length >> 1];
		const near = steady.filter((pitch) => Math.abs(pitch - middle) < 1.5);
		// The consonant before a note and the breath after it belong to the note.
		const peak = loudest(from, to);
		const floor = stretches[i - 1]?.[1] ?? 0;
		const ceiling = stretches[i + 1]?.[0] ?? levels.length;
		let head = from;
		while (head > floor && from - head < framesIn(0.12) && levels[head - 1] > peak * 0.08) head--;
		let tail = to;
		while (tail < ceiling && tail - to < framesIn(0.1) && levels[tail] > peak * 0.08) tail++;
		return { a: head * frameSeconds, b: tail * frameSeconds, m: averageOf(near) };
	});
	for (let i = 1; i < notes.length; i++)
		if (notes[i].a < notes[i - 1].b) notes[i].a = notes[i - 1].b = (notes[i].a + notes[i - 1].b) / 2;
	for (const note of notes) for (const key in note) note[key] = +note[key].toFixed(3);
	return { m: pitches, hop, levels, notes };
}

/** A note's pitch, frame by frame from `from`: as sung (`raw`) and with its edits (`now`). */
function voiceNoteCurve(track, sampleRate, note) {
	const from = Math.max(0, Math.round((note.a * sampleRate) / track.hop));
	const to = Math.min(track.m.length, Math.max(from + 1, Math.round((note.b * sampleRate) / track.hop)));
	const raw = new Float32Array(to - from);
	// Where one note meets the next, a pitch far from both is a misreading.
	const voiced = [];
	for (let i = from; i < to; i++) if (track.m[i] && Math.abs(track.m[i] - note.m) < 3.5) voiced.push(i);
	let next = 0;
	for (let i = from; i < to; i++) {
		while (next < voiced.length && voiced[next] < i) next++;
		const after = voiced[next];
		const before = voiced[next - 1];
		raw[i - from] =
			after === i
				? track.m[i]
				: after == null
					? before == null
						? note.m
						: track.m[before]
					: before == null
						? track.m[after]
						: track.m[before] + ((track.m[after] - track.m[before]) * (i - before)) / (after - before);
	}
	// Vibrato is what moves faster than one of its waves; drift is what remains.
	const wave = Math.round((0.1 * sampleRate) / track.hop);
	const now = raw.map((pitch, i) => {
		const reach = Math.min(wave, i, raw.length - 1 - i);
		const slow = averageOf(raw, i - reach, i + reach + 1);
		return note.m + (note.s || 0) + (slow - note.m) * (note.d ?? 1) + (pitch - slow) * (note.v ?? 1);
	});
	return { from, raw, now };
}

const isVoiceNoteEdited = (note) =>
	!!note.s ||
	!!note.g ||
	!!note.f ||
	(note.d ?? 1) !== 1 ||
	(note.v ?? 1) !== 1 ||
	(note.at ?? note.a) !== note.a ||
	(note.to ?? note.b) !== note.b;

/** Renders `chs` with the edits of `notes`. What is not edited keeps its samples as they were recorded. */
function renderVoiceNotes(chs, sampleRate, track, notes) {
	if (!notes.some(isVoiceNoteEdited)) return chs.map((channel) => channel.slice());
	const length = chs[0].length;
	const seconds = length / sampleRate;
	const edited = notes.filter(isVoiceNoteEdited);
	// Only this part is rendered. Its first and last 50 ms are untouched and join what is copied.
	const partFrom = Math.max(0, Math.min(...edited.map((note) => Math.min(note.a, note.at ?? note.a))) - 0.2);
	const partTo = Math.min(seconds, Math.max(...edited.map((note) => Math.max(note.b, note.to ?? note.b))) + 0.2);
	const mono = chs.length > 1 ? chs[0].map((sample, i) => (sample + chs[1][i]) / 2) : chs[0];
	const shifts = new Float32Array(track.m.length);
	const bodies = new Float32Array(track.m.length);
	const owner = new Int32Array(track.m.length).fill(-1);
	notes.forEach((note, order) => {
		const { from, raw, now } = voiceNoteCurve(track, sampleRate, note);
		for (let i = 0; i < raw.length; i++) {
			shifts[from + i] = now[i] - raw[i];
			bodies[from + i] = note.f || 0;
			owner[from + i] = order;
		}
	});
	// Short voiced pieces beside a note go with it.
	const beside = Math.round((0.12 * sampleRate) / track.hop);
	for (const order of notes.keys()) {
		const first = owner.indexOf(order);
		const last = owner.lastIndexOf(order);
		if (first < 0) continue;
		for (let i = 1; i <= beside && last + i < owner.length && owner[last + i] < 0; i++)
			shifts[last + i] = notes[order].s || 0;
		for (let i = 1; i <= beside && first - i >= 0 && owner[first - i] < 0 && !shifts[first - i]; i++)
			shifts[first - i] = notes[order].s || 0;
	}
	// One note glides into the next within 40 ms.
	const reach = Math.max(1, Math.round((0.02 * sampleRate) / track.hop));
	for (let i = 1; i < owner.length; i++)
		if (owner[i] !== owner[i - 1] && Math.abs(shifts[i] - shifts[i - 1]) > 0.05) {
			const from = Math.max(0, i - reach);
			const to = Math.min(shifts.length - 1, i + reach - 1);
			const [start, end] = [shifts[from], shifts[to]];
			for (let k = from; k <= to; k++) shifts[k] = start + ((end - start) * (k - from)) / Math.max(1, to - from);
			i = to;
		}
	// Where each moment comes from: [now, in the recording]. A note keeps its first 50 ms, so that consonants stay crisp.
	const knots = [[0, 0]];
	for (const note of notes) {
		const at = note.at ?? note.a;
		const to = note.to ?? note.b;
		const head = Math.min(0.05, (to - at) * 0.4, (note.b - note.a) * 0.4);
		knots.push([at, note.a], [at + head, note.a + head], [to, note.b]);
	}
	knots.push([seconds, seconds]);
	let knot = 0;
	const sourceAt = (position) => {
		const time = position / sampleRate;
		while (knot < knots.length - 2 && knots[knot + 1][0] <= time) knot++;
		const [from, sourceFrom] = knots[knot];
		const [to, sourceTo] = knots[knot + 1];
		return (to > from ? sourceFrom + ((time - from) / (to - from)) * (sourceTo - sourceFrom) : sourceTo) * sampleRate;
	};
	const marks = pitchMarks(mono, sampleRate, track.m, track.hop);
	const out = chs.map((channel) => channel.slice());
	const partStart = Math.floor(partFrom * sampleRate);
	const partEnd = Math.ceil(partTo * sampleRate);
	for (const y of out) y.fill(0, partStart, partEnd);
	const weights = new Float32Array(length);
	const frameAt = (sample) => clamp(Math.round(sample / track.hop), 0, shifts.length - 1);
	let j = 0;
	for (let position = partStart; position < partEnd && marks.length; ) {
		const wanted = sourceAt(position);
		while (j + 1 < marks.length && Math.abs(marks[j + 1][0] - wanted) <= Math.abs(marks[j][0] - wanted)) j++;
		const [markTime, markPeriod] = marks[j];
		const shift = shifts[frameAt(wanted)];
		const body = 2 ** (bodies[frameAt(wanted)] / 12);
		const untouched = Math.abs(wanted - position) < 1 && Math.abs(shift) < 0.004 && body === 1;
		const period = markPeriod || sampleRate * 0.006;
		const halfGrain = Math.round(period);
		// Grains laid where they were recorded add up to the recording itself.
		const center = untouched ? markTime : Math.round(position);
		const middle = untouched || markPeriod ? markTime : wanted;
		for (let k = -halfGrain; k <= halfGrain; k++) {
			const outIndex = center + k;
			const inPosition = middle + k * body;
			const inIndex = Math.floor(inPosition);
			if (outIndex < partStart || outIndex >= partEnd || inIndex < 0 || inIndex + 1 >= length) continue;
			const fraction = inPosition - inIndex;
			const weight = 0.5 + 0.5 * Math.cos((Math.PI * k) / halfGrain) + 1e-6;
			weights[outIndex] += weight;
			for (let channel = 0; channel < chs.length; channel++) {
				const x = chs[channel];
				out[channel][outIndex] +=
					(fraction ? x[inIndex] + (x[inIndex + 1] - x[inIndex]) * fraction : x[inIndex]) * weight;
			}
		}
		position = untouched
			? Math.max(position + 1, marks[j + 1]?.[0] ?? length)
			: position + Math.max(8, period / (markPeriod ? 2 ** (shift / 12) : 1));
	}
	const gains = new Float32Array(length).fill(1);
	if (notes.some((note) => note.g)) {
		const ramp = Math.round(sampleRate * 0.008);
		for (const note of notes) {
			if (!note.g) continue;
			const gain = 10 ** (note.g / 20);
			const from = Math.round((note.at ?? note.a) * sampleRate);
			const to = Math.min(length, Math.round((note.to ?? note.b) * sampleRate));
			for (let i = from; i < to; i++) gains[i] = 1 + (gain - 1) * Math.min(1, (i - from) / ramp, (to - i) / ramp);
		}
	}
	const joinIn = partStart ? partStart + sampleRate * 0.05 : 0;
	const joinOut = partEnd < length ? partEnd - sampleRate * 0.05 : length;
	out.forEach((y, channel) => {
		for (let i = partStart; i < partEnd; i++)
			y[i] = i < joinIn || i >= joinOut ? chs[channel][i] : (y[i] * gains[i]) / Math.max(weights[i], 0.35);
	});
	return out;
}
