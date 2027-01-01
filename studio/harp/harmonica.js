// What a harmonica can play: its reeds by hole, the notes each can be bent to, which hole a heard pitch comes from, and the
// easiest way through a melody. Pitches are MIDI numbers, with fractions for cents.

/** The keys from the lowest harmonica (G) to the highest (F#), as sets are sold; the C harmonica starts at middle C. */
const HARP_KEYS = ["G", "Ab", "A", "Bb", "B", "C", "Db", "D", "Eb", "E", "F", "F#"];

/** Blown and drawn notes by hole, in semitones above the key's lowest note; null where a hole has no such reed. */
const HARP_LAYOUTS = {
	// Ten holes, Richter tuning.
	richter: {
		blow: [0, 4, 7, 12, 16, 19, 24, 28, 31, 36],
		draw: [2, 7, 11, 14, 17, 21, 23, 26, 29, 33],
	},
	// Twelve holes, solo tuning. The slide raises every reed by a semitone; the last draw is usually a D with it.
	chromatic: {
		blow: [0, 4, 7, 12, 12, 16, 19, 24, 24, 28, 31, 36],
		draw: [2, 5, 9, 11, 14, 17, 21, 23, 26, 29, 33, 35],
	},
	// Twenty-one holes, the Japanese layout; each hole has one reed only.
	tremolo: {
		blow: [0, 4, 7, 12, 16, 19, 24, 28, 31, 36].flatMap((note) => [null, note]).concat(null),
		draw: [2, 5, 9, 11, 14, 17, 21, 23, 26, 29, 33].flatMap((note) => [note, null]).slice(0, -1),
	},
};

const harpLowest = (key) => 55 + Math.max(0, HARP_KEYS.indexOf(key));

/**
 * The holes of a harmonica: `{hole, blow, draw, blowBend, drawBend, overblow, overdraw, slideBlow, slideDraw}`. A bend is
 * how many semitones the higher reed of a hole comes down: to a semitone above the lower one. Blowing over the same hole
 * then sounds a semitone above its higher reed.
 */
function harpHoles(kind, key) {
	const lowest = harpLowest(key);
	const { blow, draw } = HARP_LAYOUTS[kind];
	return blow.map((blown, i) => {
		const drawn = draw[i];
		const hole = {
			hole: i + 1,
			blow: blown == null ? null : lowest + blown,
			draw: drawn == null ? null : lowest + drawn,
			blowBend: 0,
			drawBend: 0,
			overblow: null,
			overdraw: null,
			slideBlow: null,
			slideDraw: null,
		};
		if (kind === "richter") {
			if (drawn > blown) {
				hole.drawBend = drawn - blown - 1;
				if (i + 1 !== 2 && i + 1 !== 3) hole.overblow = lowest + drawn + 1;
			} else {
				hole.blowBend = blown - drawn - 1;
				if (i + 1 !== 8) hole.overdraw = lowest + blown + 1;
			}
		} else if (kind === "chromatic") {
			hole.slideBlow = hole.blow + 1;
			hole.slideDraw = i === 11 ? lowest + 38 : hole.draw + 1;
		}
		return hole;
	});
}

/** Every note of a harmonica: `{midi, hole, breath: "blow" | "draw", bend: semitones down, over, slide}`. */
function harpNotes(kind, key) {
	const notes = [];
	for (const hole of harpHoles(kind, key))
		for (const breath of ["blow", "draw"]) {
			const plain = { hole: hole.hole, breath, bend: 0, over: false, slide: false };
			if (hole[breath] == null) continue;
			notes.push({ ...plain, midi: hole[breath] });
			for (let bend = 1; bend <= hole[breath + "Bend"]; bend++)
				notes.push({ ...plain, midi: hole[breath] - bend, bend });
			const over = hole["over" + breath];
			if (over != null) notes.push({ ...plain, midi: over, over: true });
			const slid = hole[breath === "blow" ? "slideBlow" : "slideDraw"];
			if (slid != null) notes.push({ ...plain, midi: slid, slide: true });
		}
	return notes;
}

/** The ways to write a note: how blowing and drawing are told apart. */
const TAB_STYLES = {
	sign: { blow: "+", draw: "−" },
	plain: { blow: "", draw: "−" },
	arrow: { blow: "↑", draw: "↓", after: true },
	word: { blow: "吹", draw: "吸" },
};

/** A note as tablature: `+4`, `−4'` bent a semitone (one stroke each), `+4o` blown over, `+4<` with the slide in. */
function tabOf(note, style = "sign") {
	if (!note) return "";
	const marks = TAB_STYLES[style] ?? TAB_STYLES.sign;
	const hole = note.holes ? note.holes.join("") : String(note.hole);
	const breath = marks[note.breath];
	const extra = "'".repeat(note.bend || 0) + (note.over ? "o" : "") + (note.slide ? "<" : "");
	return (marks.after ? hole + breath : breath + hole) + extra;
}

/** The note a tab written with signs (`+4`, `-3''`, `+123`) stands for on this harmonica; null when it has none. */
function noteOfTab(notes, tab) {
	const [, sign, digits, bends, mark] = /^([+-])(\d+)('*)([o<]?)$/.exec(tab) ?? [];
	if (!sign) return null;
	const breath = sign === "+" ? "blow" : "draw";
	const find = (hole) =>
		notes.find(
			(note) =>
				note.hole === hole &&
				note.breath === breath &&
				note.bend === bends.length &&
				note.over === (mark === "o") &&
				note.slide === (mark === "<"),
		) ?? null;
	const single = find(+digits);
	if (single || digits.length < 2) return single;
	const chord = [...digits].map((digit) => find(+digit));
	if (chord.some((note) => !note)) return null;
	return { ...chord[0], holes: chord.map((note) => note.hole), chord: chord.map((note) => note.midi) };
}

const HARP_EFFORT = { bend: 3, deeper: 1, over: 12, slide: 0.5, move: 0.3, turn: 0.2 };

/**
 * The easiest notes of the harmonica for a melody (MIDI numbers): the fewest bends, then the shortest way of the mouth.
 * `advanced` lets it blow over. What the harmonica does not have is null.
 */
function fingerMelody(midis, notes, advanced = false) {
	const choices = midis.map((midi) =>
		notes
			.filter((note) => note.midi === midi && (advanced || !note.over))
			.map((note) => ({
				note,
				own:
					(note.bend ? HARP_EFFORT.bend + note.bend * HARP_EFFORT.deeper : 0) +
					(note.over ? HARP_EFFORT.over : 0) +
					(note.slide ? HARP_EFFORT.slide : 0),
			})),
	);
	let before = null;
	for (const row of choices) {
		if (!row.length) continue;
		for (const choice of row) {
			choice.total = choice.own;
			choice.from = null;
			if (!before) continue;
			let best = Infinity;
			for (const last of before) {
				const total =
					last.total +
					Math.abs(last.note.hole - choice.note.hole) * HARP_EFFORT.move +
					(last.note.breath === choice.note.breath ? 0 : HARP_EFFORT.turn);
				if (total < best) {
					best = total;
					choice.from = last;
				}
			}
			choice.total += best;
		}
		before = row;
	}
	const picked = choices.map(() => null);
	let at = before?.reduce((best, choice) => (choice.total < best.total ? choice : best)) ?? null;
	for (let i = choices.length - 1; i >= 0; i--) {
		if (!choices[i].length) continue;
		picked[i] = at.note;
		at = at.from;
	}
	return picked;
}

/** In which position a tune with this tonic is played: 1 in the harmonica's own key, then up by fifths. */
const harpPosition = (tonic, key) => mod((tonic - harpLowest(key)) * 7, 12) + 1;

/**
 * How a melody fits harmonicas of `keys`, moved by each of `shifts` semitones; the best first. Each answer:
 * `{key, shift, missing, bends, overs, cost}`, counted over the melody's notes.
 */
function fitMelody(midis, kind, keys, shifts, advanced = false) {
	const fits = [];
	for (const key of keys) {
		const notes = harpNotes(kind, key);
		for (const shift of shifts) {
			const picked = fingerMelody(
				midis.map((midi) => midi + shift),
				notes,
				advanced,
			);
			const missing = picked.filter((note) => !note).length;
			const bends = picked.filter((note) => note?.bend).length;
			const overs = picked.filter((note) => note?.over).length;
			const slides = picked.filter((note) => note?.slide).length;
			const deep = picked.reduce((sum, note) => sum + (note?.bend ?? 0), 0);
			// The middle holes speak easiest.
			const middle = kind === "chromatic" ? 6 : kind === "tremolo" ? 11 : 5.5;
			const reach = picked.reduce((sum, note) => sum + (note ? Math.abs(note.hole - middle) : 0), 0);
			const cost =
				(missing * 100 + overs * 14 + bends * 4 + deep * 2 + slides * 1.5 + reach * 0.12) /
					Math.max(1, midis.length) +
				Math.abs(shift) * 0.004;
			fits.push({ key, shift, missing, bends, overs, cost });
		}
	}
	return fits.sort((x, y) => x.cost - y.cost);
}

/**
 * Where on the harmonica a heard pitch is played: `{hole, breath, slide, over, natural, down}`, `down` being how many
 * semitones it lies below the reed's own note. `last`, the answer before, holds while the note is bent; `wanted`, the note
 * asked for, decides between holes with the same note. Null when no reed comes near.
 */
function locateHarpNote(holes, midi, last = null, wanted = null) {
	let best = null;
	const offer = (hole, breath, natural, score, more = {}) => {
		if (wanted && wanted.hole === hole.hole && wanted.breath === breath) score -= 0.6;
		if (last && last.hole === hole.hole && last.breath === breath && last.slide === !!more.slide) score -= 0.5;
		if (!best || score < best.score)
			best = {
				hole: hole.hole,
				breath,
				slide: !!more.slide,
				over: !!more.over,
				natural,
				down: natural - midi,
				score,
			};
	};
	for (const hole of holes)
		for (const breath of ["blow", "draw"]) {
			const natural = hole[breath];
			if (natural == null) continue;
			const down = natural - midi;
			const bend = hole[breath + "Bend"];
			if (Math.abs(down) <= 0.5) offer(hole, breath, natural, Math.abs(down));
			else if (down > 0 && down <= bend + 0.4) offer(hole, breath, natural, 0.7);
			const slid = hole[breath === "blow" ? "slideBlow" : "slideDraw"];
			if (slid != null && Math.abs(slid - midi) <= 0.5)
				offer(hole, breath, slid, Math.abs(slid - midi) + 0.05, { slide: true });
			const over = hole["over" + breath];
			if (over != null && Math.abs(over - midi) <= 0.4)
				offer(hole, breath, over, 1.5 + Math.abs(over - midi), { over: true });
		}
	return best;
}
