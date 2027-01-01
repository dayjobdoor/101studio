// Fits a tune to a lyric: the song's sections follow the lyric's own, and each line gets as many notes as it has syllables,
// so that the guide vocal and a singer find a note for every one.

const LYRIC_HOOK = /chorus|hook|サビ|コーラス|フック/i;
const LINES_PER_SECTION = 8;

/** The notes a line needs, as the guide vocal sings it: a "っ" joins the next syllable, a "ー" lengthens the one before. */
function lineSyllables(line) {
	const reading = readingOf(line);
	const syllables = [];
	for (const token of reading.match(/[a-z']+|[^a-z']+/gi) || []) {
		if (/[a-z]/i.test(token)) {
			for (let i = countMorae(token).n; i > 0; i--) syllables.push({ long: false });
			continue;
		}
		// A character whose reading is not known counts as the lyric book counts it.
		const kana = token.replace(/[一-龯々]/g, "ああ").replace(/\d/g, "あ");
		let joined = false;
		for (const mora of toMorae(kana)) {
			if (mora === "っ" && !joined) {
				joined = true;
				continue;
			}
			if (mora === "ー" && syllables.length && !joined) syllables.at(-1).long = true;
			else syllables.push({ long: false });
			joined = false;
		}
	}
	return syllables;
}

/** The lyric in blocks, one for each of its tags or paragraphs: [{hook, lines: [{i, text, n, long}]}], `i` as in `lyric.tm`. */
async function lyricBlocks(lyric) {
	await readLyricLines(timedLines(lyric)).catch(() => {}); // Without the Mac's readings, a kanji counts as two.
	const blocks = [];
	let block = null;
	let i = 0;
	for (const line of (lyric?.body || "").split("\n")) {
		const text = stripMarks(line);
		if (!text) {
			const tag = /\[(.+?)\]/.exec(line)?.[1];
			if (tag) block = { hook: LYRIC_HOOK.test(tag), lines: [] };
			else if (block?.lines.length) block = { hook: false, lines: [] };
			if (block && !blocks.includes(block)) blocks.push(block);
			continue;
		}
		if (!block) blocks.push((block = { hook: false, lines: [] }));
		if (block.lines.length === LINES_PER_SECTION) blocks.push((block = { hook: block.hook, lines: [] }));
		const syllables = lineSyllables(text);
		block.lines.push({
			i: i++,
			text,
			n: syllables.length,
			long: syllables.flatMap((syllable, k) => (syllable.long ? [k] : [])),
		});
	}
	return blocks.filter((one) => one.lines.some((line) => line.n > 0));
}

/** One bar for a short line, two for most, four for a very long one; a section's lines are all alike. */
const barsPerLine = (lines) => {
	const longest = Math.max(...lines.map((line) => line.n + line.long.length));
	return longest <= 6 ? 1 : longest <= 24 ? 2 : Math.ceil(longest / 52) * 4;
};

function lyricLayout(blocks, form) {
	const layout = [{ kind: "intro", bars: 4 }];
	for (const { hook, lines } of blocks) {
		const bars = Math.max(4, Math.ceil((lines.length * barsPerLine(lines)) / 4) * 4);
		layout.push({ kind: hook ? "hook" : "verse", bars, lines });
	}
	const hooks = layout.filter((section) => section.kind === "hook");
	if (form === "full" && hooks.length === 1) layout.push({ kind: "bridge", bars: 8 }, { ...hooks[0], again: true });
	layout.push({ kind: "end", bars: 4 });
	return layout;
}

/** Where a line's syllables fall within `steps` sixteenths: [start, length] each, an eighth apart where they fit. */
function syllableRhythm({ n, long }, steps, rnd) {
	const breath = steps >= 32 ? 4 : 2;
	const unit = n * 2 <= steps - breath ? 2 : 1;
	const cells = Math.floor((steps - breath) / unit);
	// A lengthened syllable needs half a beat, so that the guide vocal holds it instead of singing its "ー" apart.
	const lengths = Array.from({ length: n }, (_, i) => (unit === 1 && long.includes(i) ? 2 : 1));
	const used = () => lengths.reduce((sum, length) => sum + length, 0);
	let pickup = 0;
	if (used() + 2 <= cells && rnd() < 0.5) pickup = 1 + Math.floor(rnd() * 2);
	let spare = cells - used() - pickup;
	const last = Math.min(spare, unit === 2 ? 2 : 4);
	lengths[n - 1] += last;
	spare -= last;
	for (let tries = 0; spare > 0 && tries < 200; tries++) {
		const i = Math.floor(rnd() * n);
		if (lengths[i] > 2 && rnd() < 0.85) continue;
		if (rnd() < 0.25 && tries > n) break; // The rest stays silent, for a breath.
		lengths[i]++;
		spare--;
	}
	let at = pickup;
	return lengths.map((length) => {
		const place = [at * unit, length * unit];
		at += length;
		return place;
	});
}

function composeSungTune(harmony, section, rnd, { range }) {
	const degs = harmony.chords[1];
	const space = tuneSpace(harmony, { range });
	const middle = Math.round((space.lowest + space.highest) / 2) + (section.kind === "hook" ? 2 : 0);
	const stepsPerLine = barsPerLine(section.lines) * 16;
	const notes = [];
	let motif = [];
	section.lines.forEach((line, row) => {
		if (!line.n) return;
		// Lines answer each other in pairs: the second repeats the first one's movement from another place.
		if (row % 2 === 0 || !motif.length)
			motif = Array.from({ length: 12 }, () => [-2, -1, -1, 0, 0, 1, 1, 2][Math.floor(rnd() * 8)]);
		let position = clamp(middle + Math.floor(rnd() * 3) - 1, space.lowest, space.highest);
		const places = syllableRhythm(line, stepsPerLine, rnd);
		places.forEach(([start, length], i) => {
			const at = row * stepsPerLine + start;
			const degree = degs[Math.floor(at / 16) % degs.length];
			// Leans back to the middle, so that a long line does not run out of the voice's range.
			const pull = position > middle + 3 ? -1 : position < middle - 3 ? 1 : 0;
			position = clamp(position + motif[i % motif.length] + pull, space.lowest, space.highest);
			if (start % 8 === 0 || i === places.length - 1) position = nearestChordStep(degree, position, space);
			notes.push([at, length, space.at(position), start % 8 === 0 ? 106 : start % 4 === 0 ? 98 : 88]);
		});
	});
	return { tune: notes, tuneBars: section.bars };
}

/** The beat at which each line of the lyric is first sung, in the lyric's order. */
function sungLineBeats(sections) {
	const beats = [];
	for (const section of sections) {
		const lineBeats = section.lines ? barsPerLine(section.lines) * 4 : 0;
		section.lines?.forEach((line, row) => (beats[line.i] ??= section.at + row * lineBeats));
	}
	// A line without a syllable to sing lights up with the next.
	for (let i = beats.length - 1; i >= 0; i--) beats[i] ??= beats[i + 1] ?? 0;
	return beats;
}
