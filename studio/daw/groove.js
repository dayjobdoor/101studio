// What makes a composed song sound played: drums that lag and breathe as each style does, chords that move to the nearest
// notes, a bass that walks into the next chord, a tune built of phrases. All of it by the seed, so a song stays the same.

/**
 * How late each pad strikes, in steps (a sixteenth), and how uneven it is: `loose` in time, `soft` in force. In reggae the
 * snare lies behind the beat and the hats play around it; house stays on the grid.
 */
const GROOVES = {
	onedrop: { late: { 5: 0.1, 1: 0.1, 3: 0.05 }, loose: 0.06, soft: 0.2 },
	steppers: { late: { 5: 0.07, 3: 0.04 }, loose: 0.04, soft: 0.15 },
	dancehall: { late: { 1: 0.05, 5: 0.06, 3: 0.03 }, loose: 0.04, soft: 0.16 },
	lovers: { late: { 5: 0.09, 3: 0.05 }, loose: 0.06, soft: 0.22 },
	lofi: { late: { 1: 0.18, 3: 0.08 }, loose: 0.1, soft: 0.3 },
	hiphop: { late: { 1: 0.12, 3: 0.05 }, loose: 0.06, soft: 0.22 },
	house: { late: { 2: 0.02 }, loose: 0.015, soft: 0.1 },
	pop: { late: { 1: 0.03 }, loose: 0.03, soft: 0.14 },
	ambient: { late: {}, loose: 0.12, soft: 0.3 },
	jazz: { late: { 3: 0.14, 1: 0.08 }, loose: 0.08, soft: 0.28 },
	funk: { late: { 1: 0.05, 3: 0.03 }, loose: 0.04, soft: 0.18 },
	rock: { late: { 1: 0.02 }, loose: 0.025, soft: 0.12 },
	bossa: { late: { 5: 0.04, 7: 0.05 }, loose: 0.05, soft: 0.2 },
};

/** A number from 0 to 1 that belongs to its arguments. */
function chanceOf(...numbers) {
	let hash = 2166136261;
	for (const number of numbers) hash = Math.imul(hash ^ (number + 1), 16777619) ^ (hash >>> 13);
	hash = Math.imul(hash ^ (hash >>> 15), 2246822507);
	return ((hash ^ (hash >>> 13)) >>> 0) / 4294967296;
}

/** How a step of a pattern with a `feel` is struck: [steps late, times the force]. The kick on one stays where it is. */
function feltHit(feel, pad, step) {
	if (!feel) return [0, 1];
	const anchored = pad === 0 && step % 16 === 0;
	const late = (feel.late?.[pad] || 0) + (anchored ? 0 : chanceOf(feel.seed, pad, step) * feel.loose);
	// Hats lean on the beat; the rest only varies.
	const lean = pad === 3 && step % 4 ? 1 - feel.soft * 0.8 : 1;
	return [late, lean * (1 + (chanceOf(feel.seed, pad, step, 7) - 0.5) * feel.soft)];
}

/** Two bars of drums as four: the second time round has a quiet extra stroke or two, and an opening hat at its end. */
function fourBarDrums(steps, seed) {
	const long = {};
	for (const [pad, row] of Object.entries(steps)) {
		const again = [...row];
		if (+pad === 1 || +pad === 5)
			for (const step of [7, 9, 15, 23, 25])
				if (again[step] === "." && chanceOf(seed, +pad, step) < 0.3) again[step] = "o";
		if (+pad === 0 && again.includes("x") && again[26] === "." && chanceOf(seed, 26) < 0.5) again[26] = "o";
		if (+pad === 3 && again[30] !== "." && chanceOf(seed, 30) < 0.6) again[30] = "2";
		long[pad] = row + again.join("");
	}
	return long;
}

/** Chords as the hand moves least from one to the next: the inversion nearest to the last, around the middle of the keys. */
function leadVoices(voicings, middle = 64) {
	let last = null;
	return voicings.map((voicing) => {
		const classes = voicing.map((midi) => midi % 12);
		let best = voicing;
		let least = Infinity;
		for (let lowest = middle - 13; lowest <= middle; lowest++) {
			if (!classes.includes(lowest % 12)) continue;
			const chord = classes.map((note) => lowest + mod(note - lowest, 12)).sort((a, b) => a - b);
			const centre = chord.reduce((sum, midi) => sum + midi, 0) / chord.length;
			const moved = last ? chord.reduce((sum, midi, i) => sum + Math.abs(midi - (last[i] ?? midi)), 0) : 0;
			const cost = moved + Math.abs(centre - middle) * (last ? 0.35 : 1);
			if (cost < least) [least, best] = [cost, chord];
		}
		last = best;
		return best;
	});
}

/** Bass notes with the last of every second bar a scale step from the root the next bar starts on. */
function walkBass(lows, { key, mode, degrees }) {
	const scale = SCALE_DEGREES[mode].map((step) => mod(step + key, 12));
	const lastOf = new Map();
	for (const note of lows) lastOf.set(Math.floor(note[0] / 16), note);
	const firstOf = new Map();
	for (const note of lows) if (!firstOf.has(Math.floor(note[0] / 16))) firstOf.set(Math.floor(note[0] / 16), note);
	return lows.map((note) => {
		const bar = Math.floor(note[0] / 16);
		const next = mod(bar + 1, degrees.length);
		if (bar % 2 === 0 || note !== lastOf.get(bar) || note === firstOf.get(bar) || degrees[bar] === degrees[next])
			return note;
		const root = firstOf.get(next)?.[2];
		if (root == null) return note;
		const side = Math.sign(firstOf.get(bar)[2] - root) || -1;
		const step = [1, 2].find((gap) => scale.includes(mod(root + side * gap, 12)));
		return step ? [note[0], note[1], root + side * step, note[3]] : note;
	});
}

/** Notes as a hand plays them: a chord's strings one after another (`strum`, in steps), and no two alike in force. */
function playedByHand(notes, { seed, strum = 0, loose = 0, soft = 0.12 }) {
	const order = new Map();
	return notes.map(([start, length, midi, velocity = 100]) => {
		const string = order.get(start) ?? 0;
		order.set(start, string + 1);
		const late = string * strum + chanceOf(seed, Math.round(start * 4)) * loose;
		const force = 1 + (chanceOf(seed, Math.round(start * 4), midi) - 0.5) * soft * 2;
		return [+(start + late).toFixed(3), length, midi, clamp(Math.round(velocity * force), 1, 127)];
	});
}

// Rhythms a tune's bar can have, in steps.
const TUNE_RHYTHMS = [
	[0, 3, 6, 8, 11, 14],
	[0, 2, 4, 8, 10, 12],
	[0, 4, 6, 8, 12],
	[2, 4, 6, 10, 12, 14],
	[0, 3, 8, 11],
	[0, 6, 8, 14],
	[4, 6, 8, 11, 12],
];
const TUNE_ENDINGS = [
	[0, 3, 6, 8],
	[0, 4, 8],
	[2, 4, 6, 8],
];

/** A bar's idea: its rhythm, and how far each note lies from the first. A leap is answered by a step back. */
function tuneMotif(rnd, busy, rhythms) {
	const pick = (choices) => choices[Math.floor(rnd() * choices.length)];
	const all = pick(rhythms);
	let rhythm = all.filter((step, i) => i === 0 || step % 8 === 0 || rnd() < 0.55 + busy * 0.45);
	if (rhythm.length < 3) rhythm = all.slice(0, 3);
	const contour = [0];
	let leapt = 0;
	for (let i = 1; i < rhythm.length; i++) {
		const leap = !leapt && rnd() < 0.3;
		const move = leapt ? -Math.sign(leapt) : leap ? pick([-3, 2, 3, 4]) : pick([-1, -1, 0, 1, 1]);
		leapt = leap ? move : 0;
		contour.push(contour[i - 1] + move);
	}
	return { rhythm, contour };
}

/**
 * A tune in phrases of four bars: an idea, an answer, the idea again over its own chord, and an ending that rests. The last
 * phrase comes home to the key; one before it stays open.
 */
function composeMelody(harmony, rnd, { busy = 0.5, up = 0, range = null, bars = 0 } = {}) {
	const cycle = harmony.chords[1];
	const degrees = Array.from({ length: Math.max(bars, cycle.length) }, (_, bar) => cycle[bar % cycle.length]);
	const space = tuneSpace(harmony, { up, range });
	const floor = Math.max(space.lowest, range ? space.lowest : up - 2);
	const ceiling = Math.min(space.highest, range ? space.highest : up + 9);
	const within = (step) => {
		while (step > ceiling) step -= 2;
		while (step < floor) step += 2;
		return clamp(step, floor, ceiling);
	};
	const idea = tuneMotif(rnd, busy, TUNE_RHYTHMS);
	const answer = tuneMotif(rnd, busy, TUNE_RHYTHMS);
	const ending = tuneMotif(rnd, busy * 0.6, TUNE_ENDINGS);
	const middle = range ? Math.round((floor + ceiling) / 2) : 3 + up;
	const home = within(middle + Math.floor(rnd() * 3) - 1);
	const answerHome = within(home + [-2, 1, 2][Math.floor(rnd() * 3)]);
	const notes = [];
	const sung = [];
	degrees.forEach((degree, bar) => {
		const place = bar === degrees.length - 1 ? 3 : bar % 4;
		const motif = place === 3 ? ending : place === 1 ? answer : idea;
		const start = nearestChordStep(degree, place === 1 ? answerHome : home, space);
		const last = motif.rhythm.length - 1;
		motif.rhythm.forEach((step, i) => {
			let position = within(start + motif.contour[i]);
			if (step % 8 === 0 || i === last)
				position = nearestChordStep(degree, position, { lowest: floor, highest: ceiling });
			// After a leap a tune turns back, wherever its strong beats were drawn to.
			const leap = sung.length > 1 ? sung.at(-1) - sung.at(-2) : 0;
			if (Math.abs(leap) >= 3 && (position - sung.at(-1)) * leap > 0) {
				const back = sung.at(-1) - Math.sign(leap);
				const limits =
					leap > 0 ? { lowest: floor, highest: sung.at(-1) } : { lowest: sung.at(-1), highest: ceiling };
				position = step % 8 === 0 || i === last ? nearestChordStep(degree, back, limits) : back;
			}
			const closing = place === 3 && i === last;
			// Degree 1 is step 0: the tune ends at home if the chord has that note, and else on the chord's own.
			if (closing && bar === degrees.length - 1 && [1, 4, 6].includes(degree))
				position = nearestTonic(position, floor, ceiling);
			// An octave is as far as a voice leaps.
			while (sung.length && position - sung.at(-1) > 7) position -= 7;
			while (sung.length && sung.at(-1) - position > 7) position += 7;
			sung.push(position);
			const next = motif.rhythm[i + 1] ?? 16;
			notes.push([
				bar * 16 + step,
				closing ? 6 : Math.max(1, Math.min(6, next - step - (place === 1 ? 1 : 0))),
				space.at(position),
				(step % 8 === 0 ? 106 : step % 4 === 0 ? 98 : 86) + (place === 2 ? 4 : 0),
			]);
		});
	});
	return notes;
}

function nearestTonic(position, floor, ceiling) {
	const home = [-14, -7, 0, 7, 14].filter((step) => step >= floor && step <= ceiling);
	return home.length ? home.reduce((a, b) => (Math.abs(b - position) < Math.abs(a - position) ? b : a)) : position;
}
