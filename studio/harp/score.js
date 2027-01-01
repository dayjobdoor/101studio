// A melody as sheet music: bars of notes and rests, with keys, meters, ties, tuplets and repeats.
//
// Score: `{title, by, fifths, mode, meter: [n, d], bpm, bars}`; `fifths` is the key signature (sharps, or flats below 0),
// `bpm` counts quarter notes. Bar: `{len, notes, open?, close?, ending?, fifths?, meter?, double?}`; `open` starts a repeat,
// `close` ends one after that many times, `ending` lists the rounds a bar is for. Note: `{at, len, midi, step, alter,
// tie?, tup?, tab?, chord?}`; `midi` is null for a rest, `step` counts letters from C, `tie` runs on to the next note, `tup`
// is `[3, 2]` for three in the time of two, `tab` names the hole when it is given and not worked out. Times are in ticks.

const TICKS = 480; // of a quarter note
const LONGEST_NOTE = TICKS * 4 * 64;
/** How many bars of a sheet are kept. The readers go one further, so that it shows when there were more. */
const SHEET_BARS_MAX = 600;
const LETTERS = "CDEFGAB";
const LETTER_PITCH = [0, 2, 4, 5, 7, 9, 11];
/** Letters in the order of fifths, as sharps come into a key. */
const FIFTHS_ORDER = [3, 0, 4, 1, 5, 2, 6];
const MODE_FIFTHS = {
	lydian: 1,
	major: 0,
	mixolydian: -1,
	dorian: -2,
	minor: -3,
	phrygian: -4,
	locrian: -5,
};

/** A note's place in the row of fifths: F -1, C 0, G 1; F# 6, Bb -2. */
const fifthsPlace = (step, alter) => FIFTHS_ORDER.indexOf(step) - 1 + alter * 7;
const fromFifthsPlace = (place) => ({ step: FIFTHS_ORDER[mod(place + 1, 7)], alter: Math.floor((place + 1) / 7) });
/** The octave as it is written: that of the letter, so B# stays below the C it sounds like. */
const writtenOctave = (midi, step, alter) => Math.round((midi - alter - LETTER_PITCH[step]) / 12) - 1;
/** Letters from C0: one for each line and space of a staff. */
const staffStep = (note) => writtenOctave(note.midi, note.step, note.alter) * 7 + note.step;
const keyAlter = (fifths, step) => {
	const place = FIFTHS_ORDER.indexOf(step);
	return fifths > place ? 1 : fifths < 0 && 6 - place < -fifths ? -1 : 0;
};

/** How a pitch is written in a key: as its scale has it, else the usual raised or lowered degree. */
const spellMidi = (midi, fifths) => fromFifthsPlace(mod(midi * 7 - (fifths - 3), 12) + fifths - 3);

const tonicOf = ({ fifths, mode }) => mod((fifths - (MODE_FIFTHS[mode] ?? 0)) * 7, 12);
/** The key's name, as "F# minor" has it: the letter with its sharp or flat. */
function tonicName({ fifths, mode }) {
	const { step, alter } = fromFifthsPlace(fifths - (MODE_FIFTHS[mode] ?? 0));
	return LETTERS[step] + (alter > 0 ? "♯" : alter < 0 ? "♭" : "");
}

const barTicks = ([beats, unit]) => (beats * TICKS * 4) / unit;
/** The ticks of a beat as it is felt: three eighths where the meter counts in threes. */
const beatTicks = ([beats, unit]) => (unit >= 8 && beats % 3 === 0 ? (TICKS * 12) / unit : (TICKS * 4) / unit);

/** Refuses what only a slip of the pen or a broken file asks for: drawn as tied notes, it would never end. */
function checkNoteLength(ticks) {
	if (!(ticks <= LONGEST_NOTE)) throw new Error("長すぎる音符があります");
}

const emptyScore = (more = {}) => ({
	title: "",
	by: "",
	fifths: 0,
	mode: "major",
	meter: [4, 4],
	bpm: 100,
	bars: [],
	...more,
});

/** How often the repeat that closes at bar `i` is played: as its sign says, and until its last ending had its turn. */
function repeatRounds(bars, i) {
	let rounds = bars[i].close;
	if (!bars[i].ending) return rounds;
	for (let k = i; bars[k]?.ending && (k === i || !bars[k].open); k++) rounds = Math.max(rounds, ...bars[k].ending);
	return rounds;
}

/** The order in which the bars are played, repeats and endings followed. */
function playedBars(bars) {
	const order = [];
	let start = 0;
	let round = 1;
	let i = 0;
	while (i < bars.length && order.length < 2000) {
		const bar = bars[i];
		const leaves = i > 0 && bars[i - 1].ending && !bars[i - 1].ending.includes(1) && !bar.ending;
		if (order.length && i > start && ((bar.open && order.at(-1) === i - 1) || leaves)) {
			start = i;
			round = 1;
		}
		if (bar.ending && !bar.ending.includes(round)) {
			i++;
			continue;
		}
		order.push(i);
		if (bar.close && round < repeatRounds(bars, i)) {
			round++;
			i = start;
			continue;
		}
		if (bar.close) {
			start = i + 1;
			round = 1;
		}
		i++;
	}
	return order;
}

/** The meter each bar is in. */
function barMeters({ meter, bars }) {
	let now = meter;
	return bars.map((bar) => (now = bar.meter ?? now));
}

/**
 * What each bar lacks at its beginning, in ticks: the beats before a pickup, else 0. A short bar is a pickup when the tune
 * begins with it, or when, in any round, it completes the short bar played before it. Other short bars lack their end.
 */
function barLeads(score) {
	const meters = barMeters(score);
	const leads = score.bars.map(() => 0);
	// Tuplets are rounded to whole ticks: a bar may miss its length by a few.
	const isSame = (x, y) => Math.abs(x - y) < WRITTEN_LENGTHS.at(-1);
	let filled = 0;
	for (const i of playedBars(score.bars)) {
		const full = barTicks(meters[i]);
		const { len } = score.bars[i];
		const lacks = len < full && !isSame(len, full);
		if (lacks && (i === 0 || (filled && isSame(filled + len, full)))) leads[i] = full - len;
		const until = leads[i] + len;
		filled = until < full && !isSame(until, full) ? until : 0;
	}
	return leads;
}

/**
 * What is played, in time: `notes` [{at, len, midi, chord, tab, ids, bar}] with tied notes as one, `bars` [{bar, at, len}]
 * and `len`. `ids` names the written notes, "bar:note". `from` and `to` choose written bars, played once and in order.
 */
function playedScore(score, from = null, to = null) {
	const order = from == null ? playedBars(score.bars) : score.bars.map((_, i) => i).slice(from, to + 1);
	const notes = [];
	const bars = [];
	let at = 0;
	let tied = null;
	for (const i of order) {
		const bar = score.bars[i];
		bars.push({ bar: i, at, len: bar.len });
		bar.notes.forEach((note, k) => {
			const id = `${i}:${k}`;
			if (note.midi == null) tied = null;
			else if (tied && tied.midi === note.midi && tied.at + tied.len === at + note.at) {
				tied.len += note.len;
				tied.ids.push(id);
				if (!note.tie) tied = null;
			} else {
				const played = { at: at + note.at, len: note.len, midi: note.midi, ids: [id], bar: i };
				if (note.tab) played.tab = note.tab;
				if (note.chord) played.chord = note.chord;
				notes.push(played);
				tied = note.tie ? played : null;
			}
		});
		at += bar.len;
	}
	return { notes, bars, len: at };
}

const melodyOf = (score) => playedScore(score, 0, score.bars.length - 1).notes.map((note) => note.midi);

/** The score moved by semitones, its key and the names of its notes with it; as it is written when it isn't moved. */
function transposeScore(score, semitones) {
	if (!semitones) return score;
	const moved = (fifths) => {
		const to = mod(fifths + semitones * 7 + 5, 12) - 5;
		return { to, by: to - fifths };
	};
	let { by } = moved(score.fifths);
	const bars = score.bars.map((bar) => {
		const next = { ...bar };
		if (bar.fifths != null) {
			const key = moved(bar.fifths);
			next.fifths = key.to;
			by = key.by;
		}
		next.notes = bar.notes.map((note) => {
			if (note.midi == null) return note;
			const midi = note.midi + semitones;
			let name = fromFifthsPlace(fifthsPlace(note.step, note.alter) + by);
			if (Math.abs(name.alter) > 1) name = spellMidi(midi, next.fifths ?? moved(score.fifths).to);
			const { tab, ...rest } = note;
			return { ...rest, midi, ...name, ...(note.chord ? { chord: note.chord.map((one) => one + semitones) } : {}) };
		});
		return next;
	});
	return { ...score, fifths: moved(score.fifths).to, bars };
}

// How well each note of the scale fits a major and a minor key (Krumhansl and Kessler, 1982).
const KEY_FIT = {
	major: [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88],
	minor: [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17],
};

/** The key a melody is most likely in, from how long it stays on each note: `{fifths, mode}`. */
function likelyKey(notes) {
	const weights = new Array(12).fill(0);
	for (const { midi, len } of notes) weights[mod(midi, 12)] += len;
	// The note a melody ends on is most often its home.
	const last = notes.at(-1);
	if (last) weights[mod(last.midi, 12)] += weights.reduce((sum, one) => sum + one, 0) * 0.08;
	const average = (row) => row.reduce((sum, one) => sum + one, 0) / 12;
	const middle = average(weights);
	let best = { fit: -Infinity, fifths: 0, mode: "major" };
	for (const mode of ["major", "minor"]) {
		const row = KEY_FIT[mode];
		const rowMiddle = average(row);
		for (let tonic = 0; tonic < 12; tonic++) {
			let both = 0;
			let own = 0;
			let theirs = 0;
			for (let i = 0; i < 12; i++) {
				const x = weights[mod(i + tonic, 12)] - middle;
				const y = row[i] - rowMiddle;
				both += x * y;
				own += x * x;
				theirs += y * y;
			}
			const fit = both / Math.sqrt(own * theirs || 1);
			if (fit > best.fit) best = { fit, fifths: mod(tonic * 7 + MODE_FIFTHS[mode] + 5, 12) - 5, mode };
		}
	}
	return { fifths: best.fifths, mode: best.mode };
}

/** Lengths one note can be written with, the longest first; anything else is tied together from them. */
const WRITTEN_LENGTHS = [1920, 1440, 960, 720, 480, 360, 240, 180, 120, 90, 60, 45, 30];

/**
 * A sheet from played notes (`{at, len, midi}`, times in quarter notes): the highest of notes struck together, on a grid of
 * sixteenths or, in beats where they fit better, eighth triplets.
 */
function scoreFromPlayed(played, { meter = [4, 4], bpm = 100, title = "", key = null } = {}) {
	const sorted = [...played].filter((note) => note.len > 0).sort((x, y) => x.at - y.at || y.midi - x.midi);
	const melody = [];
	for (const note of sorted) {
		const last = melody.at(-1);
		if (last && note.at - last.at < 0.06) {
			// Hands do not strike together to the millisecond.
			if (note.midi > last.midi) Object.assign(last, note, { at: last.at });
			continue;
		}
		// A note struck below one that still sounds is accompaniment.
		if (last && note.at < last.at + last.len - 0.12 && note.midi < last.midi - 4) continue;
		melody.push({ ...note });
	}
	if (!melody.length) return emptyScore({ meter, bpm, title });
	const beats = new Map();
	const offBy = (value, grid) => Math.abs(value - Math.round(value / grid) * grid);
	for (const { at } of melody) {
		const beat = Math.floor(at + 0.04);
		const seen = beats.get(beat) ?? [0, 0];
		seen[0] += offBy(at - beat, 0.25);
		seen[1] += offBy(at - beat, 1 / 3) + 0.02;
		beats.set(beat, seen);
	}
	const compound = beatTicks(meter) === 720;
	const isTriplet = (beat) => {
		const seen = beats.get(beat);
		return !compound && !!seen && seen[1] < seen[0];
	};
	const snap = (at) => {
		const beat = Math.floor(at + 0.04);
		const grid = isTriplet(beat) ? 160 : 120;
		return Math.max(0, beat * TICKS + Math.round(((at - beat) * TICKS) / grid) * grid);
	};
	for (const note of melody) note.from = snap(note.at);
	const spaced = melody.filter((note, i) => i === 0 || note.from > melody[i - 1].from);
	spaced.forEach((note, i) => {
		const next = spaced[i + 1]?.from ?? Infinity;
		let to = Math.min(next, Math.max(note.from + 60, snap(note.at + note.len)));
		// A short gap before the next note is how it was played, not a rest.
		if (next !== Infinity && next - to <= Math.max(120, (next - note.from) * 0.3)) to = next;
		note.to = Math.max(to, note.from + (isTriplet(Math.floor(note.from / TICKS)) ? 160 : 120));
		if (next !== Infinity) note.to = Math.min(note.to, next);
	});
	const sign = key ?? likelyKey(spaced.map((note) => ({ midi: note.midi, len: note.to - note.from })));
	const size = barTicks(meter);
	const count = Math.min(SHEET_BARS_MAX + 1, Math.ceil(Math.max(...spaced.map((note) => note.to)) / size));
	const bars = Array.from({ length: count }, () => ({ len: size, notes: [] }));
	const beatLength = beatTicks(meter);
	const write = (from, to, midi) => {
		let at = from;
		while (at < to && at < count * size) {
			const bar = Math.floor(at / size);
			const inBar = at - bar * size;
			const beat = Math.floor(at / TICKS);
			const threes = isTriplet(beat);
			let until = Math.min(to, (bar + 1) * size);
			if (threes) until = Math.min(until, (beat + 1) * TICKS);
			else {
				// A run into a triplet beat ends where that beat starts.
				for (let one = beat + 1; one * TICKS < until; one++)
					if (isTriplet(one)) {
						until = one * TICKS;
						break;
					}
				const offBeat = mod(inBar, beatLength);
				if (offBeat && until - at > TICKS) until = Math.min(until, at + beatLength - offBeat);
				until = at + (WRITTEN_LENGTHS.find((length) => length <= until - at) ?? until - at);
			}
			const len = until - at;
			const note = { at: inBar, len, midi };
			if (midi != null) Object.assign(note, spellMidi(midi, sign.fifths));
			if (threes && len % TICKS) note.tup = [3, 2];
			if (midi != null && until < to) note.tie = true;
			bars[bar].notes.push(note);
			at = until;
		}
	};
	let at = 0;
	for (const note of spaced) {
		if (note.from > at) write(at, note.from, null);
		write(note.from, note.to, note.midi);
		at = note.to;
	}
	if (at < count * size) write(at, count * size, null);
	return emptyScore({ title, meter, bpm, ...sign, bars });
}
