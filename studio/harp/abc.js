// ABC notation: reads the melody of a tune, and writes a score back. A tune's repeats, endings, ties, tuplets, broken
// rhythm and changes of key and meter are kept; grace notes, ornaments and words are left out.

const ABC_MODES = {
	"": "major",
	maj: "major",
	ion: "major",
	m: "minor",
	min: "minor",
	aeo: "minor",
	mix: "mixolydian",
	dor: "dorian",
	phr: "phrygian",
	lyd: "lydian",
	loc: "locrian",
};

function parseAbcKey(text) {
	const words = text.trim();
	if (/^(hp|none)/i.test(words)) return { fifths: /^hp/i.test(words) ? 2 : 0, mode: "major" };
	const [, letter, accidental = "", rest = ""] = /^([A-G])([#b♯♭]?)\s*([a-z]*)/i.exec(words) ?? [];
	if (!letter) return null;
	// "Am" is minor, "AM" and "Amaj" are major: only the first three letters count.
	const name = rest === "M" ? "" : rest.toLowerCase().slice(0, 3);
	const mode = ABC_MODES[name] ?? "major";
	const alter = /[#♯]/.test(accidental) ? 1 : /[b♭]/.test(accidental) ? -1 : 0;
	const fifths = fifthsPlace(LETTERS.indexOf(letter.toUpperCase()), alter) + MODE_FIFTHS[mode];
	return Math.abs(fifths) <= 7 ? { fifths, mode } : null;
}

function parseAbcMeter(text) {
	const words = text.trim();
	if (/^C\|/.test(words)) return [2, 2];
	if (/^C/.test(words)) return [4, 4];
	const [, top, unit] = /^\(?([\d+\s]+)\)?\/(\d+)/.exec(words) ?? [];
	const beats = (top ?? "").split("+").reduce((sum, one) => sum + Number(one), 0);
	return beats > 0 && beats <= 32 && [1, 2, 4, 8, 16].includes(+unit) ? [beats, +unit] : null;
}

/** The tunes of a file, each as its own text. */
function splitAbc(text) {
	const lines = text.replace(/\r\n?/g, "\n").split("\n");
	const tunes = [];
	for (const line of lines) {
		if (/^\s*X:/.test(line) || !tunes.length) tunes.push([]);
		tunes.at(-1).push(line);
	}
	return tunes.map((tune) => tune.join("\n")).filter((tune) => /^\s*K:/m.test(tune));
}

const looksLikeAbc = (text) => /^\s*K:\s*\S/m.test(text) || /^[^<{]*\|[^<{]*[A-Ga-g][^<{]*\|/s.test(text);

/** Reads one tune. A text without a head (only notes) is read in C and 4/4. Throws when there are no notes. */
function parseAbc(source) {
	const score = emptyScore();
	const names = [];
	let unit = null;
	let tempo = null;
	let body = "";
	let inBody = !/^\s*K:/m.test(source);
	let voice = null;
	let heard = null;
	/** The melody is the voice that comes first among the notes. */
	const enter = (named) => {
		voice = named.split(/\s/)[0];
		if (inBody) heard ??= voice;
	};
	const isHeard = () => voice === null || heard === null || voice === heard;
	for (const raw of source.replace(/\r\n?/g, "\n").slice(0, 200_000).split("\n")) {
		if (/^\s*%/.test(raw)) continue;
		const line = raw.replace(/(^|[^\\])%.*$/, "$1").trimEnd();
		const [, field, value = ""] = /^\s*([A-Za-z]):\s*(.*)$/.exec(line) ?? [];
		if (field === "V") {
			enter(value);
			continue;
		}
		if (inBody && field && !isHeard()) continue;
		if (field && field !== "K" && field !== "M" && field !== "L") {
			if (inBody) {
				if (field === "Q") tempo ??= value;
				continue;
			}
			if (field === "T") names.push(value.trim());
			else if (field === "C" || (field === "O" && !score.by)) score.by = value.trim();
			else if (field === "Q") tempo = value;
			continue;
		}
		if (field && !inBody) {
			if (field === "M") score.meter = parseAbcMeter(value) ?? score.meter;
			else if (field === "L") unit = abcFraction(value);
			else {
				Object.assign(score, parseAbcKey(value) ?? {});
				inBody = true;
			}
			continue;
		}
		if (field) body += `[${field}:${value.trim()}]`;
		else if (inBody) {
			// A voice may also begin within a line: "[V:2] CDEF|".
			for (const [i, part] of line
				.replace(/\\$/, "")
				.split(/\[V:([^\]]*)\]/)
				.entries())
				if (i % 2) enter(part.trim());
				else if (isHeard()) body += part;
			body += "\n";
		}
	}
	score.title = (names[0] ?? "").slice(0, 200);
	score.by = score.by.slice(0, 200);
	unit ??= score.meter[0] / score.meter[1] < 0.75 ? 1 / 16 : 1 / 8;
	const [, beatTop, beatUnit, pace] = /(\d+)\/(\d+)\s*=\s*(\d+)/.exec(tempo ?? "") ?? [];
	if (pace) score.bpm = clamp(Math.round((+pace * +beatTop * 4) / +beatUnit), 20, 300);
	else if (/\d/.test(tempo ?? ""))
		score.bpm = clamp(Math.round((+/\d+/.exec(tempo)[0] * beatTicks(score.meter)) / TICKS), 20, 300);
	else if (beatTicks(score.meter) === 720) score.bpm = 135;
	readAbcNotes(body, score, unit);
	if (!score.bars.some((bar) => bar.notes.some((note) => note.midi != null))) throw new Error("音符がありません");
	return score;
}

const abcFraction = (text) => {
	const [, top, unit] = /^(\d+)\/(\d+)/.exec(text.trim()) ?? [];
	return unit ? +top / +unit : null;
};

/** A length after a note: "2", "/", "//", "3/2"; 1 when there is none. */
function abcLength(text) {
	const [, top, slashes, unit] = /^(\d*)(\/*)(\d*)$/.exec(text) ?? [];
	return (top ? +top : 1) / (slashes ? (unit ? +unit : 2 ** slashes.length) : 1);
}

function readAbcNotes(body, score, unitAtStart) {
	const whole = TICKS * 4;
	let unit = unitAtStart;
	let { fifths, meter } = score;
	let bar = { len: 0, notes: [] };
	let ending = null;
	let raised = {};
	let broken = 0;
	let tuplet = null;
	let last = null;
	let overlay = false;
	const finish = () => {
		const empty = !bar.notes.length;
		if (!empty) {
			if (ending) bar.ending = ending;
			score.bars.push(bar);
		}
		const next = { len: 0, notes: [] };
		// A repeat, a key or a meter set in a bar without notes belongs to the next one.
		if (empty) for (const key of ["open", "fifths", "meter"]) if (bar[key] != null) next[key] = bar[key];
		bar = next;
		raised = {};
		overlay = false;
	};
	const add = (pitch, length) => {
		if (overlay || score.bars.length > SHEET_BARS_MAX) return;
		let ticks = length * unit * whole;
		if (broken) {
			ticks *= broken > 0 ? 2 - 0.5 ** broken : 0.5 ** -broken;
			broken = 0;
		}
		const note = { at: bar.len, len: ticks, midi: null };
		if (tuplet) {
			note.len = (ticks * tuplet.into) / tuplet.count;
			note.tup = [tuplet.count, tuplet.into];
			if (!--tuplet.left) tuplet = null;
		}
		note.len = Math.round(note.len);
		checkNoteLength(note.len);
		if (note.len <= 0) return;
		if (pitch) Object.assign(note, pitch);
		bar.notes.push(note);
		bar.len += note.len;
		last = note;
	};
	const readPitch = (accidental, letter, marks) => {
		const step = LETTERS.indexOf(letter.toUpperCase());
		let octave = letter === letter.toLowerCase() ? 5 : 4;
		for (const mark of marks) octave += mark === "'" ? 1 : -1;
		if (accidental) raised[step] = { "^": 1, "^^": 2, _: -1, __: -2, "=": 0 }[accidental] ?? 0;
		const alter = raised[step] ?? keyAlter(fifths, step);
		return { midi: clamp((octave + 1) * 12 + LETTER_PITCH[step] + alter, 0, 127), step, alter };
	};
	const NOTE = /(\^\^|\^|__|_|=)?([A-Ga-g])([,']*)/y;
	const LENGTH = /\d*\/*\d*/y;
	const BARS = /:*\|[|\]:]*(?:\s*\[?(?=\d))?|\[\||::|\[(?=\d)/y;
	const at = (pattern, from) => {
		pattern.lastIndex = from;
		return pattern.exec(body);
	};
	const length = (from) => at(LENGTH, from)?.[0] ?? "";
	let i = 0;
	while (i < body.length) {
		const char = body[i];
		const field =
			/^\[([A-Za-z]):([^\]]*)\]/.exec(body.slice(i, i + 80)) ?? /^(K):([^\s!|]+)!?/.exec(body.slice(i, i + 30));
		if (field) {
			if (field[1] === "K") {
				const key = parseAbcKey(field[2]);
				if (key && key.fifths !== fifths) {
					fifths = key.fifths;
					if (bar.notes.length) finish();
					// Set before the first note, it is the tune's own key.
					if (score.bars.length) bar.fifths = fifths;
					else Object.assign(score, key);
				}
			} else if (field[1] === "M") {
				const next = parseAbcMeter(field[2]);
				if (next && next.join() !== meter.join()) {
					meter = next;
					if (bar.notes.length) finish();
					if (score.bars.length) bar.meter = meter;
					else score.meter = meter;
				}
			} else if (field[1] === "L") unit = abcFraction(field[2]) ?? unit;
			i += field[0].length;
			continue;
		}
		const line = at(BARS, i);
		if (line) {
			const text = line[0];
			const colons =
				text === "::"
					? [2, 2]
					: [/^:*/.exec(text)[0].length, /:*(?=[\s[]*$)/.exec(text.replace(/^:*/, ""))[0].length];
			i += text.length;
			const target = bar.notes.length ? bar : score.bars.at(-1);
			if (colons[0] && target) target.close = colons[0] + 1;
			if (!colons[0] && target && bar.notes.length && /\|[|\]]/.test(text)) target.double = true;
			if (bar.notes.length) finish();
			if (colons[0] || /\|[|\]]/.test(text) || colons[1]) ending = null;
			if (colons[1]) bar.open = true;
			const round = /^\d+(?:[,-]\d+)*/.exec(body.slice(i))?.[0];
			if (round) {
				ending = round.includes("-")
					? Array.from({ length: 9 }, (_, k) => k + 1).filter((k) => k >= +round[0] && k <= +round.at(-1))
					: round.split(",").map(Number);
				i += round.length;
			}
			continue;
		}
		if (char === "[") {
			// Notes struck together: the highest carries the melody.
			const end = body.indexOf("]", i);
			if (end < 0) break;
			const inside = body.slice(i + 1, end);
			i = end + 1;
			let top = null;
			let own = 1;
			for (const found of inside.matchAll(/(\^\^|\^|__|_|=)?([A-Ga-g])([,']*)(\d*\/*\d*)/g)) {
				const pitch = readPitch(found[1], found[2], found[3]);
				if (!top) own = abcLength(found[4]);
				if (!top || pitch.midi > top.midi) top = pitch;
			}
			const outer = length(i);
			i += outer.length;
			if (top) add(top, own * abcLength(outer));
			continue;
		}
		const note = at(NOTE, i);
		if (note) {
			i += note[0].length;
			const text = length(i);
			i += text.length;
			add(readPitch(note[1], note[2], note[3]), abcLength(text));
			continue;
		}
		if (char === "z" || char === "x" || char === "Z") {
			const text = length(i + 1);
			i += 1 + text.length;
			if (char === "Z") {
				for (let k = Math.min(64, Math.max(1, Math.round(abcLength(text)))); k > 0; k--) {
					if (score.bars.length > SHEET_BARS_MAX) break;
					if (bar.notes.length) finish();
					bar.notes.push({ at: 0, len: barTicks(meter), midi: null });
					bar.len = barTicks(meter);
				}
			} else add(null, abcLength(text));
			continue;
		}
		if (char === "(" && /\d/.test(body[i + 1] ?? "")) {
			const [text, count, into, left] = /^\((\d)(?::(\d?)(?::(\d*))?)?/.exec(body.slice(i, i + 9));
			const compound = beatTicks(meter) === 720;
			const usual = { 2: 3, 3: 2, 4: 3, 6: 2, 8: 3 }[count] ?? (compound ? 3 : 2);
			tuplet = +count > 1 ? { count: +count, into: +into || usual, left: +left || +count } : null;
			i += text.length;
			continue;
		}
		if ((char === ">" || char === "<") && last) {
			const run = /^[<>]+/.exec(body.slice(i))[0];
			const longer = 2 - 0.5 ** run.length;
			const by = char === ">" ? longer : 0.5 ** run.length;
			bar.len += Math.round(last.len * by) - last.len;
			last.len = Math.round(last.len * by);
			checkNoteLength(last.len);
			broken = char === ">" ? -run.length : run.length;
			i += run.length;
			continue;
		}
		if (char === "-" && last?.midi != null) last.tie = true;
		else if (char === "&") overlay = true;
		else if (char === '"' || char === "{") {
			const end = body.indexOf(char === '"' ? '"' : "}", i + 1);
			i = end < 0 ? body.length : end + 1;
			continue;
		} else if (char === "!" || char === "+") {
			// An ornament's name between marks; some sites also end their lines with a single "!".
			const name = /^([!+])[\w.<>()^,-]{1,24}\1/.exec(body.slice(i, i + 27))?.[0];
			if (name && /[a-z<>]{2}|[.\d<>]/.test(name)) i += name.length - 1;
		}
		i++;
	}
	if (bar.notes.length) finish();
	// The end of the tune is drawn as one anyway.
	if (score.bars.length) delete score.bars.at(-1).double;
}

/** A tuplet as ABC can say it, which knows figures up to nine: twelve in the time of eight are three in that of two. */
function abcTuplet([count, into]) {
	const by = count > 9 ? greatestDivisor(count, into) : 1;
	return count / by > 9 ? null : [count / by, into / by];
}

/** The score as ABC; `tabs`, a list by note id, writes the holes under the notes as annotations. */
function writeAbc(score, tabs = null) {
	const unit = TICKS / 2;
	const pitch = (note, raised) => {
		const known = raised[note.step] ?? null;
		const sounds = known ?? keyAlter(raised.fifths, note.step);
		let text = "";
		if (sounds !== note.alter) {
			text = { "-2": "__", "-1": "_", 0: "=", 1: "^", 2: "^^" }[note.alter];
			raised[note.step] = note.alter;
		}
		const octave = writtenOctave(note.midi, note.step, note.alter);
		const letter = LETTERS[note.step];
		return (
			text +
			(octave >= 5 ? letter.toLowerCase() + "'".repeat(octave - 5) : letter + ",".repeat(Math.max(0, 4 - octave)))
		);
	};
	const length = (ticks) => {
		const by = greatestDivisor(Math.round(ticks), unit);
		const [top, under] = [Math.round(ticks) / by, unit / by];
		return (top === 1 ? "" : String(top)) + (under === 1 ? "" : `/${under}`);
	};
	const { step, alter } = fromFifthsPlace(score.fifths - (MODE_FIFTHS[score.mode] ?? 0));
	const mode = {
		major: "",
		minor: "m",
		mixolydian: "mix",
		dorian: "dor",
		phrygian: "phr",
		lydian: "lyd",
		locrian: "loc",
	};
	const clean = (text) => text.replace(/[\r\n%]+/g, " ").trim();
	const head = [
		"X:1",
		`T:${clean(score.title)}`,
		...(score.by ? [`C:${clean(score.by)}`] : []),
		`M:${score.meter.join("/")}`,
		"L:1/8",
		`Q:1/4=${Math.round(score.bpm)}`,
		`K:${LETTERS[step]}${alter > 0 ? "#" : alter < 0 ? "b" : ""}${mode[score.mode] ?? ""}`,
	];
	let fifths = score.fifths;
	let ending = "";
	let text = "";
	score.bars.forEach((bar, i) => {
		const before = score.bars[i - 1];
		if (bar.open) text = `${/:\|\s*$/.test(text) ? text : text.replace(/\|(\s*)$/, "$1")}|:`;
		const rounds = bar.ending?.join(",") ?? "";
		if (rounds && (rounds !== ending || before?.close)) text += `[${rounds} `;
		ending = rounds;
		if (bar.fifths != null) {
			fifths = bar.fifths;
			const key = fromFifthsPlace(fifths);
			text += `[K:${LETTERS[key.step]}${key.alter > 0 ? "#" : key.alter < 0 ? "b" : ""}]`;
		}
		if (bar.meter) text += `[M:${bar.meter.join("/")}]`;
		const raised = { fifths };
		let left = 0;
		bar.notes.forEach((note, k) => {
			const tup = note.tup && abcTuplet(note.tup);
			if (tup && !left) {
				let count = 1;
				while (count < 9 && count < tup[0] * 2 && bar.notes[k + count]?.tup?.join() === note.tup.join()) count++;
				left = Math.min(count, 9);
				text += `(${tup[0]}:${tup[1]}:${left}`;
			}
			if (left) left--;
			const written = tup ? (note.len * tup[0]) / tup[1] : note.len;
			const tab = tabs?.[`${i}:${k}`];
			if (tab) text += `"_${tab}"`;
			text += (note.midi == null ? "z" : pitch(note, raised)) + length(written) + (note.tie ? "- " : " ");
		});
		text = text.trimEnd();
		const next = score.bars[i + 1];
		if (bar.close) text += ":".repeat(bar.close - 1) + "|";
		else text += next ? (bar.double ? "||" : "|") : "|]";
		if (i % 4 === 3) text += "\n";
	});
	return `${head.join("\n")}\n${text.trimEnd()}\n`;
}

const greatestDivisor = (x, y) => (y ? greatestDivisor(y, x % y) : x);
