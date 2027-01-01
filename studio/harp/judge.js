// Hears a harmonica and judges what was played: each note by its pitch and its time, a whole run by its notes, and what to
// practise next. Times in seconds, pitches as MIDI numbers with fractions; a frame is `[time, midi or null, level]`.

/**
 * The pitch of a harmonica note: `{hz, level, clear}`. A harmonica reaches three octaves above what `detectPitch` hears
 * for a voice, where a period is only a few samples long: the answer is measured again over many periods.
 */
function detectHarpPitch(samples, rate) {
	const found = detectPitch(samples, rate, 150, 3300);
	if (!found.hz) return found;
	const width = Math.min(samples.length >> 1, Math.round(rate * 0.02));
	const differenceAt = (lag) => {
		let apart = 0;
		let energy = 0;
		for (let i = 0; i < width; i++) {
			const [x, y] = [samples[i], samples[i + lag] || 0];
			apart += (x - y) ** 2;
			energy += x * x + y * y;
		}
		return apart / (energy || 1);
	};
	let period = rate / found.hz;
	// A low reed whose second partial is the loudest looks like the octave above: the true period then fits far better.
	// Of high notes this cannot be asked, as a period of few samples never fits a whole number of them.
	const low = found.hz < 1300 && period * 2 < rate / 150;
	const once = differenceAt(Math.round(period));
	if (low && once > 0.04 && differenceAt(Math.round(period * 2)) < once * 0.35) period *= 2;
	for (let times = 2; times * period < samples.length - width - 2 && times <= 16; times *= 2) {
		const middle = Math.round(times * period);
		let best = middle;
		let lowest = Infinity;
		const reach = Math.max(1, Math.round(period * 0.2));
		for (let lag = middle - reach; lag <= middle + reach; lag++) {
			const apart = differenceAt(lag);
			if (apart < lowest) {
				lowest = apart;
				best = lag;
			}
		}
		const [before, after] = [differenceAt(best - 1), differenceAt(best + 1)];
		const offset = clamp((0.5 * (before - after)) / (before - 2 * lowest + after || 1), -1, 1);
		// Vibrato and a changing note leave no exact repeat: stay with what was measured over fewer periods.
		if (lowest > 0.08) break;
		period = (best + offset) / times;
	}
	return { ...found, hz: rate / period };
}

const BEAT_FRAMES = 7;

/**
 * The two reeds of a tremolo harmonica cancel each other's odd partials once in every beat: for that moment the octave above
 * is heard. Such a moment keeps the note before it. `beats` is `{last, held}`; when the octave stays, it was played: `wrong`
 * then holds the frames that were bridged for nothing.
 */
function withoutBeats(beats, midi) {
	const octave = midi != null && beats.last != null && Math.abs(midi - beats.last - 12) < 0.4;
	if (octave && beats.held.length < BEAT_FRAMES) return { midi: beats.last, bridged: true, wrong: [] };
	const wrong = octave ? beats.held : [];
	beats.held = [];
	beats.last = midi;
	return { midi, bridged: false, wrong };
}

/** How strongly one frequency sounds in the samples. */
function toneStrength(samples, rate, hz) {
	const turn = (2 * Math.PI * hz) / rate;
	let re = 0;
	let im = 0;
	for (let i = 0; i < samples.length; i++) {
		const shaped = samples[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (samples.length - 1)));
		re += shaped * Math.cos(turn * i);
		im += shaped * Math.sin(turn * i);
	}
	return Math.hypot(re, im) / samples.length;
}

/** Whether a chord over `wanted` holes is blown or drawn: "blow", "draw", or null when neither stands out. */
function heardBreath(samples, rate, holes, wanted, a4 = 440) {
	const sum = (breath) =>
		wanted.reduce((total, hole) => {
			const midi = holes[hole - 1]?.[breath];
			return midi == null ? total : total + toneStrength(samples, rate, a4 * 2 ** ((midi - 69) / 12));
		}, 0);
	const [blow, draw] = [sum("blow"), sum("draw")];
	if (Math.max(blow, draw) < 0.002) return null;
	return blow > draw * 1.4 ? "blow" : draw > blow * 1.4 ? "draw" : null;
}

const middleOf = (values) => values.toSorted((x, y) => x - y)[values.length >> 1];
/** Full marks up to `good`, none from `bad` on. */
const marksFor = (off, good, bad) => clamp((bad - Math.abs(off)) / (bad - good), 0, 1);
const PITCH_GOOD = 20; // Cents; a harmonica's own reeds stray by about that much from equal temperament.
const PITCH_BAD = 60;
const TIME_GOOD = 0.05;
const TIME_BAD = 0.2;

/**
 * Judges notes played in time. `notes`: `{start, end, midi, chord?}`; a chord's frames say 1 for blowing right and 0 for
 * wrong in a fourth place. Each answer: `{verdict, points, cents, late, held, heard}`; the verdict is "good",
 * "flat", "sharp", "early", "late", "short", "other" (another note was played) or "missed".
 */
function judgeNotes(notes, frames) {
	return notes.map((note, i) => {
		const before = notes[i - 1];
		const lead = Math.min(TIME_BAD, before ? Math.max(0.08, (note.start - before.start) * 0.4) : TIME_BAD);
		const near = frames.filter(([time]) => time >= note.start - lead && time < note.end);
		const within = near.filter(([time]) => time >= note.start);
		const isRight = (frame) =>
			note.chord ? frame[3] === 1 : frame[1] != null && Math.abs(frame[1] - note.midi) <= PITCH_BAD / 100;
		const right = within.filter(isRight);
		const held = right.length / Math.max(1, within.length);
		const sounding = within.filter((frame) => frame[1] != null || frame[3] != null);
		if (held < 0.25 || right.length < 2) {
			const others = sounding.filter((frame) => !isRight(frame) && frame[1] != null).map((frame) => frame[1]);
			const heard = others.length > within.length * 0.3 && !note.chord ? Math.round(middleOf(others)) : null;
			const verdict = heard != null || (note.chord && sounding.length > within.length * 0.3) ? "other" : "missed";
			return { verdict, points: 0, cents: null, late: null, held, heard };
		}
		const first = near.findIndex((frame, k) => isRight(frame) && (!near[k + 1] || isRight(near[k + 1])));
		// A note that breaks up may never sound for two frames on end: it began with its first.
		let late = (near[first] ?? right[0])[0] - note.start;
		if (first === 0) {
			// It sounded already: the note before was the same. Only a dip in the sound tells when it was struck again.
			const loud = middleOf(right.map((frame) => frame[2]));
			const dip = near.findLastIndex(
				(frame) => frame[0] < note.start + TIME_BAD && (frame[2] < loud * 0.6 || !isRight(frame)),
			);
			late = dip >= 0 && near[dip + 1] ? near[dip + 1][0] - note.start : null;
		}
		const settled = right.slice(right.length > 5 ? 2 : 0).map((frame) => (frame[1] - note.midi) * 100);
		const cents = note.chord ? null : middleOf(settled);
		const pitch = cents == null ? 1 : marksFor(cents, PITCH_GOOD, PITCH_BAD);
		const time = late == null ? null : marksFor(late, TIME_GOOD, TIME_BAD);
		const full = Math.min(1, held / 0.7);
		const points = full * (time == null ? pitch : (pitch + time) / 2);
		const verdict =
			pitch < 0.6
				? cents < 0
					? "flat"
					: "sharp"
				: time != null && time < 0.6
					? late < 0
						? "early"
						: "late"
					: full < 0.7
						? "short"
						: "good";
		return { verdict, points, cents, late, held, heard: null };
	});
}

/** A run as a whole: `{score, pitch, time, good, count}`, the shares from 0 to 100; notes not played count as nothing. */
function sumUpRun(results) {
	const count = results.length;
	if (!count) return { score: 0, pitch: null, time: null, good: 0, count };
	const mean = (values) =>
		values.length ? Math.round((values.reduce((x, y) => x + y, 0) / values.length) * 100) : null;
	const played = results.filter((one) => one.points > 0 || one.cents != null);
	return {
		score: mean(results.map((one) => one.points)),
		pitch: mean(played.filter((one) => one.cents != null).map((one) => marksFor(one.cents, PITCH_GOOD, PITCH_BAD))),
		time: mean(played.filter((one) => one.late != null).map((one) => marksFor(one.late, TIME_GOOD, TIME_BAD))),
		good: results.filter((one) => one.verdict === "good").length,
		count,
	};
}

/**
 * Waits for each note in turn. `hear(frame)` answers "right" when the note asked for was held long enough and the next one
 * is due, "other" when a different note was held, else null. A note repeated must be struck again.
 */
function createHarpWaiter(notes, hold = 0.1) {
	let since = null;
	let otherSince = null;
	let otherNote = null;
	let fresh = true;
	let loudest = 0;
	const waiter = {
		at: 0,
		wrong: notes.map(() => 0),
		cents: notes.map(() => null),
		hear([time, midi, level, breath]) {
			const note = notes[waiter.at];
			if (!note) return null;
			const right = note.chord ? breath === 1 : midi != null && Math.abs(midi - note.midi) <= 0.5;
			if (!fresh) {
				loudest = Math.max(loudest * 0.995, level);
				if (!right || level < loudest * 0.55) fresh = true;
				if (right && !fresh) return null;
			}
			if (right) {
				otherSince = null;
				since ??= { time, cents: [] };
				if (midi != null) since.cents.push((midi - note.midi) * 100);
				if (time - since.time < hold) return null;
				waiter.cents[waiter.at] = note.chord ? null : middleOf(since.cents);
				waiter.at++;
				since = null;
				loudest = level;
				const next = notes[waiter.at];
				fresh = !next || (next.chord ? next.tab !== note.tab : next.midi !== note.midi);
				return "right";
			}
			since = null;
			const before = notes[waiter.at - 1];
			const heard = note.chord ? (breath === 0 ? -1 : null) : midi == null ? null : Math.round(midi);
			// The end of the note before is no mistake.
			if (heard == null || heard === before?.midi || (note.chord && before?.chord)) {
				otherSince = null;
				return null;
			}
			if (otherNote !== heard || otherSince == null) {
				otherNote = heard;
				otherSince = time;
			} else if (time - otherSince >= 0.15) {
				otherSince = Infinity;
				waiter.wrong[waiter.at]++;
				return "other";
			}
			return null;
		},
	};
	return waiter;
}

/** Notes waited for, as `judgeNotes` answers them: found at once, or only after another one. */
const judgeWaited = (waiter) =>
	waiter.wrong.slice(0, waiter.at).map((wrong, i) => {
		const cents = waiter.cents[i];
		const pitch = cents == null ? 1 : marksFor(cents, PITCH_GOOD, PITCH_BAD);
		return {
			verdict: wrong ? "other" : pitch < 0.6 ? (cents < 0 ? "flat" : "sharp") : "good",
			points: pitch * (wrong ? 0.5 : 1),
			cents,
			late: null,
			held: 1,
			heard: null,
		};
	});

/** How well each hole went so far, newer runs counting more: `{tab: [points, times]}`. */
function learnHarpTabs(known, tabs, results) {
	const next = { ...known };
	const seen = new Map();
	tabs.forEach((tab, i) => {
		if (!tab) return;
		const row = seen.get(tab) ?? [0, 0];
		row[0] += results[i].points;
		row[1]++;
		seen.set(tab, row);
	});
	for (const [tab, [points, times]] of seen) {
		const [oldPoints, oldTimes] = next[tab] ?? [0, 0];
		next[tab] = [+(oldPoints * 0.6 + points).toFixed(2), +(oldTimes * 0.6 + times).toFixed(2)];
	}
	return next;
}

/** The holes that need practice most, the weakest first, once they were tried a few times. */
const weakHarpTabs = (known) =>
	Object.entries(known ?? {})
		.map(([tab, [points, times]]) => ({ tab, share: points / (times || 1), times }))
		.filter(({ share, times }) => times >= 1.5 && share < 0.75)
		.sort((x, y) => x.share - y.share)
		.slice(0, 4);

/** An exercise around weak holes: each held long, then in turn with the easy note beside it. */
function weakHarpDrill(tabs, kind, key) {
	const plain = (tab) => tab.replace(/['o<]+$/, "");
	const other = (tab) => {
		const hole = Number(plain(tab).slice(1));
		if (plain(tab) !== tab) return plain(tab);
		if (kind === "tremolo") return (tab[0] === "+" ? "-" : "+") + (hole > 1 ? hole - 1 : hole + 1);
		return (tab[0] === "+" ? "-" : "+") + hole;
	};
	const words = tabs.flatMap((tab) => [`${tab}:3 z`, `${other(tab)} ${tab} ${other(tab)} ${tab}`, `${tab}:3 z`]);
	return scoreFromTabs(words.join(" | "), kind, key, { bpm: 66 });
}
