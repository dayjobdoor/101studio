// What a played key means: notes of a scale, chords built on it, the name of what is held, and the order an arpeggio goes
// through it. Pure, for the keyboard mode (`daw/key-mode.js`).

const PLAYED_SCALES = {
	major: ["メジャー", [0, 2, 4, 5, 7, 9, 11]],
	minor: ["マイナー", [0, 2, 3, 5, 7, 8, 10]],
	dorian: ["ドリアン", [0, 2, 3, 5, 7, 9, 10]],
	mixolydian: ["ミクソリディアン", [0, 2, 4, 5, 7, 9, 10]],
	harmonic: ["ハーモニックマイナー", [0, 2, 3, 5, 7, 8, 11]],
	pentaMajor: ["ペンタトニック（明るい）", [0, 2, 4, 7, 9]],
	pentaMinor: ["ペンタトニック（渋い）", [0, 3, 5, 7, 10]],
	blues: ["ブルース", [0, 3, 5, 6, 7, 10]],
};

/** The note `degree` steps up the scale from its root in the octave that starts at `base` (a C). */
function scaleNote(degree, { key, scale }, base) {
	const steps = PLAYED_SCALES[scale][1];
	return base + key + steps[mod(degree, steps.length)] + 12 * Math.floor(degree / steps.length);
}

/** Seven notes to build chords on: a scale of fewer notes borrows the major or minor one it is taken from. */
const chordScale = (scale) =>
	PLAYED_SCALES[scale][1].length === 7 ? scale : scale === "pentaMajor" ? "major" : "minor";

/**
 * The chord on a degree of the scale (0 to 6) with `size` notes in thirds, turned over so that it lies nearest to `middle`:
 * the hand hardly moves from one chord to the next.
 */
function playedChord(degree, { key, scale }, size, middle) {
	const place = { key, scale: chordScale(scale) };
	const notes = Array.from({ length: size }, (_, i) => scaleNote(degree + i * 2, place, 24));
	let best = notes;
	for (let turned = [...notes], i = 0; i < size * 6; i++) {
		const centre = (chord) => Math.abs(chord.reduce((sum, midi) => sum + midi, 0) / size - middle);
		if (centre(turned) < centre(best)) best = turned;
		turned = [...turned.slice(1), turned[0] + 12];
	}
	return best;
}

// Chords by the steps above their root, the commoner ones first.
const CHORD_SHAPES = [
	["", [0, 4, 7]],
	["m", [0, 3, 7]],
	["7", [0, 4, 7, 10]],
	["m7", [0, 3, 7, 10]],
	["M7", [0, 4, 7, 11]],
	["dim", [0, 3, 6]],
	["m7b5", [0, 3, 6, 10]],
	["dim7", [0, 3, 6, 9]],
	["aug", [0, 4, 8]],
	["sus4", [0, 5, 7]],
	["sus2", [0, 2, 7]],
	["6", [0, 4, 7, 9]],
	["m6", [0, 3, 7, 9]],
	["7sus4", [0, 5, 7, 10]],
	["add9", [0, 2, 4, 7]],
	["m(add9)", [0, 2, 3, 7]],
	["9", [0, 2, 4, 7, 10]],
	["m9", [0, 2, 3, 7, 10]],
	["M9", [0, 2, 4, 7, 11]],
	["mM7", [0, 3, 7, 11]],
	["5", [0, 7]],
];
/** The name of the chord these notes make, "" where they make none; another lowest note than the root follows a slash. */
function nameOfChord(midis) {
	const classes = [...new Set(midis.map((midi) => mod(midi, 12)))];
	if (classes.length < 2) return "";
	const bass = mod(Math.min(...midis), 12);
	let best = null;
	for (const root of [bass, ...classes.filter((note) => note !== bass)]) {
		const steps = new Set(classes.map((note) => mod(note - root, 12)));
		const shape = CHORD_SHAPES.findIndex(
			([, wanted]) => wanted.length === steps.size && wanted.every((step) => steps.has(step)),
		);
		// A chord on its own bass is meant before a commoner one turned over.
		const worth = shape < 0 ? Infinity : shape + (root === bass ? 0 : 6);
		if (worth < (best?.worth ?? Infinity)) best = { worth, root, shape };
	}
	if (!best) return "";
	return NOTE_NAMES[best.root] + CHORD_SHAPES[best.shape][0] + (best.root === bass ? "" : "/" + NOTE_NAMES[bass]);
}

/** One round of an arpeggio over held notes, `octaves` high: "up", "down", "updown" or "played" (as they were pressed). */
function arpeggioOf(midis, way, octaves) {
	const notes = way === "played" ? [...midis] : midis.toSorted((a, b) => a - b);
	const round = Array.from({ length: octaves }, (_, octave) => notes.map((midi) => midi + 12 * octave)).flat();
	if (way === "down") return round.reverse();
	// The turning points sound once.
	return way === "updown" && round.length > 2 ? [...round, ...round.slice(1, -1).reverse()] : round;
}

/* ---- the computer's keys, by where they lie ---- */
const TYPED_ROWS = [
	["KeyZ", "KeyX", "KeyC", "KeyV", "KeyB", "KeyN", "KeyM", "Comma", "Period", "Slash"],
	["KeyA", "KeyS", "KeyD", "KeyF", "KeyG", "KeyH", "KeyJ", "KeyK", "KeyL", "Semicolon"],
	["KeyQ", "KeyW", "KeyE", "KeyR", "KeyT", "KeyY", "KeyU", "KeyI", "KeyO", "KeyP"],
	["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9", "Digit0"],
];
// Two manuals of a piano, an octave apart: the white keys on the Z and Q rows, the black ones between them above.
const TYPED_PIANO = {
	KeyZ: 0, KeyS: 1, KeyX: 2, KeyD: 3, KeyC: 4, KeyV: 5, KeyG: 6, KeyB: 7, KeyH: 8, KeyN: 9, KeyJ: 10, KeyM: 11,
	Comma: 12, KeyL: 13, Period: 14, Semicolon: 15, Slash: 16,
	KeyQ: 12, Digit2: 13, KeyW: 14, Digit3: 15, KeyE: 16, KeyR: 17, Digit5: 18, KeyT: 19, Digit6: 20, KeyY: 21, Digit7: 22,
	KeyU: 23, KeyI: 24, Digit9: 25, KeyO: 26, Digit0: 27, KeyP: 28,
}; // biome-ignore format: as the keys lie

/**
 * What a key of the computer plays: {midis, chord?: its degree}, or null. In "scale" each row climbs the scale an octave above
 * the one below; in "chord" the middle row plays triads, the row above sevenths, the row below their bass notes.
 */
function typedNotes(code, mode, place, base) {
	if (mode === "piano") return code in TYPED_PIANO ? { midis: [base + TYPED_PIANO[code]] } : null;
	const row = TYPED_ROWS.findIndex((codes) => codes.includes(code));
	if (row < 0) return null;
	const at = TYPED_ROWS[row].indexOf(code);
	if (mode === "scale") return { midis: [scaleNote(at, place, base + row * 12)] };
	if (at > 6 || row > 2) return null;
	if (row === 0) return { midis: [scaleNote(at, { ...place, scale: chordScale(place.scale) }, base - 12)], chord: at };
	return { midis: playedChord(at, place, row === 1 ? 3 : 4, base + 14), chord: at };
}

/** A clip's notes that sound between two beats of the song, its loop unrolled: [{beat, beats, midi, id}]. */
function notesInSong(clip, from, to) {
	const loop = (clip.src.bars || 1) * 4;
	const begin = clip.at - (clip.off || 0);
	const out = [];
	for (let round = Math.max(0, Math.floor((from - begin) / loop) - 1); begin + round * loop < to; round++)
		for (const [start, length, midi] of clip.src.notes || []) {
			const beat = begin + round * loop + start / 4;
			if (beat < clip.at - 1e-6 || beat >= clip.at + clip.len || beat >= to || beat + length / 4 <= from) continue;
			out.push({ beat, beats: length / 4, midi, id: `${round}:${start}:${midi}` });
		}
	return out;
}
