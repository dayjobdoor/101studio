// The harmonica's own knowledge, against known answers: its notes, tabs, sheet music in and out, and how playing is judged.
// node --test studio/test/harp.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { deflateRawSync } from "node:zlib";
import { CORE } from "../parts.mjs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const NAMES =
	`HARP_EXERCISES HARP_KEYS HARP_TUNES createHarpWaiter detectHarpPitch drawStaff fingerMelody fitMelody harpNotes harpHoles
	harpPosition heardBreath judgeNotes judgeWaited learnHarpTabs locateHarpNote melodyOf noteOfTab parseAbc parseMusicXml playedBars
	playedScore scoreFromPlayed scoreFromTabs sheetKind splitAbc sumUpRun tabOf tonicName transposeScore unzipMusicXml weakHarpDrill weakHarpTabs withoutBeats
	writeAbc writeMusicXml`.split(/\s+/);
const harp = new Function(`${[...CORE, "harp/tunes.js"].map(read).join("\n")}\nreturn {${NAMES}}`)();
const LETTER = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "G#", "A", "Bb", "B"];
const nameOf = (midi) => LETTER[midi % 12] + (Math.floor(midi / 12) - 1);
const midiOf = (name) => {
	const [, letter, octave] = /^(\D+)(\d)$/.exec(name);
	return LETTER.indexOf(letter) + 12 * (Number(octave) + 1);
};
const midis = (text) => text.split(" ").map(midiOf);
const near = (value, wanted, by) =>
	assert.ok(Math.abs(value - wanted) <= by, `${value} is not within ${by} of ${wanted}`);
const sounds = (abc) => harp.playedScore(harp.parseAbc(abc)).notes;

it("has the notes of a C harmonica in Richter tuning", () => {
	const holes = harp.harpHoles("richter", "C");
	assert.equal(holes.map((hole) => nameOf(hole.blow)).join(" "), "C4 E4 G4 C5 E5 G5 C6 E6 G6 C7");
	assert.equal(holes.map((hole) => nameOf(hole.draw)).join(" "), "D4 G4 B4 D5 F5 A5 B5 D6 F6 A6");
});
it("bends each hole as far as its two reeds allow", () => {
	const bent = harp.harpNotes("richter", "C").filter((note) => note.bend);
	assert.equal(
		bent.map((note) => `${harp.tabOf(note)}=${nameOf(note.midi)}`).join(" "),
		"−1'=C#4 −2'=F#4 −2''=F4 −3'=Bb4 −3''=A4 −3'''=G#4 −4'=C#5 −6'=G#5 +8'=Eb6 +9'=F#6 +10'=B6 +10''=Bb6",
	);
});
it("overblows a semitone above the draw note", () => {
	const over = harp.harpNotes("richter", "C").filter((note) => note.over && note.breath === "blow");
	assert.equal(over.map((note) => `${note.hole}=${nameOf(note.midi)}`).join(" "), "1=Eb4 4=Eb5 5=F#5 6=Bb5");
});
it("raises every note of a chromatic harmonica with its slide", () => {
	const holes = harp.harpHoles("chromatic", "C");
	assert.equal(holes.map((hole) => nameOf(hole.blow)).join(" "), "C4 E4 G4 C5 C5 E5 G5 C6 C6 E6 G6 C7");
	assert.equal(holes.map((hole) => nameOf(hole.slideDraw)).join(" "), "Eb4 F#4 Bb4 C5 Eb5 F#5 Bb5 C6 Eb6 F#6 Bb6 D7");
});
it("has one reed to a hole on a tremolo harmonica", () => {
	const holes = harp.harpHoles("tremolo", "C");
	assert.equal(
		holes.map((hole) => (hole.blow == null ? `-${nameOf(hole.draw)}` : `+${nameOf(hole.blow)}`)).join(" "),
		"-D4 +C4 -F4 +E4 -A4 +G4 -B4 +C5 -D5 +E5 -F5 +G5 -A5 +C6 -B5 +E6 -D6 +G6 -F6 +C7 -A6",
	);
});
it("starts the other keys between the G and the F sharp around middle C", () => {
	assert.equal(
		harp.HARP_KEYS.map((key) => nameOf(harp.harpHoles("richter", key)[0].blow)).join(" "),
		"G3 G#3 A3 Bb3 B3 C4 C#4 D4 Eb4 E4 F4 F#4",
	);
});
it("writes a note in four styles", () => {
	const note = harp.noteOfTab(harp.harpNotes("richter", "C"), "-3''");
	assert.deepEqual(
		["sign", "plain", "arrow", "word"].map((style) => harp.tabOf(note, style)),
		["−3''", "−3''", "3↓''", "吸3''"],
	);
});
it("reads a chord of holes", () => {
	const chord = harp.noteOfTab(harp.harpNotes("richter", "C"), "-123");
	assert.deepEqual(
		[chord.holes, chord.chord.map(nameOf)],
		[
			[1, 2, 3],
			["D4", "G4", "B4"],
		],
	);
});
it("finds the way through a melody that keeps the mouth and the breath where they are", () => {
	const notes = harp.harpNotes("richter", "C");
	// G4 is both 2 draw and 3 blow.
	assert.deepEqual(
		harp.fingerMelody(midis("D4 G4 B4"), notes).map((note) => harp.tabOf(note)),
		["−1", "−2", "−3"],
	);
	assert.deepEqual(
		harp.fingerMelody(midis("E4 G4 C5"), notes).map((note) => harp.tabOf(note)),
		["+2", "+3", "+4"],
	);
});
it("leaves out what the harmonica does not have", () => {
	const notes = harp.harpNotes("richter", "C");
	assert.deepEqual(harp.fingerMelody(midis("C4 Eb4 D4"), notes)[1], null);
	assert.equal(harp.tabOf(harp.fingerMelody(midis("C4 Eb4 D4"), notes, true)[1]), "+1o");
});
it("moves a tune to where it needs no bends, also when that is farther from the middle", () => {
	const [best] = harp.fitMelody(midis("B4 A4 B4"), "richter", ["C"], [0, 22]);
	assert.deepEqual([best.shift, best.bends, best.missing], [22, 0, 0]);
});
it("suggests the harmonica in the tune's key when it stays where it is", () => {
	const [best] = harp.fitMelody(midis("D5 E5 F#5 G5 A5 B5 C#6 D6"), "richter", harp.HARP_KEYS, [0]);
	assert.equal(best.key, "D");
});
it("counts positions by fifths", () => {
	assert.deepEqual(
		[0, 7, 2, 9].map((tonic) => harp.harpPosition(tonic, "C")),
		[1, 2, 3, 4],
	);
});
it("follows a bend down its hole, past notes other holes have", () => {
	const holes = harp.harpHoles("richter", "C");
	let place = null;
	const heard = [67, 66.8, 65.9, 65.2].map((midi) => {
		place = harp.locateHarpNote(holes, midi, place, place ? null : { hole: 2, breath: "draw" });
		return `${place.breath} ${place.hole} ${place.down.toFixed(1)}`;
	});
	assert.deepEqual(heard, ["draw 2 0.0", "draw 2 0.2", "draw 2 1.1", "draw 2 1.8"]);
});
it("lights no hole for a pitch far from every reed", () => {
	assert.equal(harp.locateHarpNote(harp.harpHoles("richter", "C"), 50), null);
});

it("reads ABC's keys, lengths, accidentals, ties and octaves", () => {
	const notes = sounds("X:1\nM:4/4\nL:1/8\nK:D\nF2 ^G G =c'2 c- | c4 z2 D,2 |]");
	assert.deepEqual(
		notes.map((note) => [nameOf(note.midi), note.at / 480, note.len / 480]),
		[
			["F#4", 0, 1],
			["G#4", 1, 0.5],
			["G#4", 1.5, 0.5],
			["C6", 2, 1],
			["C5", 3, 0.5],
			["C#5", 3.5, 2],
			["D3", 6.5, 1],
		],
	);
});
it("reads triplets and dotted pairs", () => {
	const notes = sounds("K:C\nL:1/8\nM:4/4\n(3CDE F>G A<B c2|");
	assert.deepEqual(
		notes.map((note) => note.len),
		[160, 160, 160, 360, 120, 120, 360, 480],
	);
});
it("plays repeats with a first and a second ending", () => {
	const score = harp.parseAbc("K:C\nM:2/4\nL:1/4\n|:CD|1EF:|2GA|:Bc:|de|]");
	assert.equal(
		harp
			.playedScore(score)
			.notes.map((note) => nameOf(note.midi)[0])
			.join(""),
		"CDEFCDGABCBCDE",
	);
});
it("passes over grace notes, ornaments, chord names and a second voice", () => {
	const notes = sounds('K:C\nL:1/4\nV:1\n"Am"~C {de}D !trill!E [FAc]|\nV:2\nC,C,C,C,|\n');
	assert.deepEqual(
		notes.map((note) => nameOf(note.midi)),
		["C4", "D4", "E4", "C5"],
	);
});
it("reads modes as key signatures", () => {
	assert.deepEqual(
		["Edor", "Gmix", "F#m", "Bb", "Cmin", "A Mixolydian"].map((key) => harp.parseAbc(`K:${key}\nC|`).fifths),
		[2, 0, 3, -2, -3, 2],
	);
});
it("parts a file into its tunes", () => {
	assert.equal(harp.splitAbc("% a book\nX:1\nT:One\nK:C\nCD|\n\nX:2\nT:Two\nK:G\nGA|\n").length, 2);
});
it("refuses a text without notes", () => {
	assert.throws(() => harp.parseAbc("X:1\nT:Empty\nK:C\n"));
});

const EVERYTHING =
	"T:All\nM:4/4\nL:1/8\nK:D\n|:A2|(3ABA FA d>e f<a|^c'4- c'2 =c'z|1 B/A/B/c/ d2 z4:|2 A4 d3/A/ F2|\n[K:Bb]B2 _d2 c3 z/B/|[M:6/8]BcB A2G|z3 F2 z|]";
it("writes ABC that reads back as the same score", () => {
	const score = harp.parseAbc(EVERYTHING);
	assert.deepEqual(harp.parseAbc(harp.writeAbc(score, { "0:0": "+4" })), score);
});
it("writes MusicXML that reads back as the same score", () => {
	const score = harp.parseAbc(EVERYTHING);
	assert.deepEqual(harp.parseMusicXml(harp.writeMusicXml(score, { "0:0": "-3'" })), score);
});

const XML = `<?xml version="1.0"?><!DOCTYPE score-partwise PUBLIC "x" "y"><score-partwise version="3.1"><work><work-title>Dawn &amp; dusk</work-title></work>
<part-list><score-part id="P1"><part-name>Drums</part-name></score-part><score-part id="P2"><part-name>Flute</part-name></score-part></part-list>
<part id="P1"><measure number="1"><note><unpitched/><duration>4</duration></note></measure></part>
<part id="P2"><measure number="1"><attributes><divisions>2</divisions><key><fifths>-1</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time></attributes>
<note><grace/><pitch><step>A</step><octave>5</octave></pitch></note>
<note><pitch><step>B</step><alter>-1</alter><octave>4</octave></pitch><duration>3</duration><voice>1</voice></note>
<note><chord/><pitch><step>D</step><octave>5</octave></pitch><duration>3</duration><voice>1</voice></note>
<note><rest/><duration>1</duration><voice>1</voice></note><note><pitch><step>F</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice></note>
<backup><duration>6</duration></backup><note><pitch><step>C</step><octave>3</octave></pitch><duration>6</duration><voice>2</voice></note></measure></part></score-partwise>`;
it("reads the melody of a MusicXML file: its first voice, the top of its chords, no grace notes", () => {
	const score = harp.parseMusicXml(XML);
	assert.deepEqual([score.title, score.fifths, score.meter], ["Dawn & dusk", -1, [3, 4]]);
	assert.deepEqual(
		score.bars[0].notes.map((note) => [note.midi && nameOf(note.midi), note.len / 480]),
		[
			["D5", 1.5],
			[null, 0.5],
			["F4", 1],
		],
	);
});
/** A zip file with these texts, packed. */
function zip(files) {
	const parts = [];
	const listed = [];
	let at = 0;
	for (const [name, text] of files) {
		const data = deflateRawSync(Buffer.from(text));
		const head = Buffer.alloc(30);
		head.writeUInt32LE(0x04034b50, 0);
		head.writeUInt16LE(8, 8);
		head.writeUInt32LE(data.length, 18);
		head.writeUInt16LE(name.length, 26);
		parts.push(head, Buffer.from(name), data);
		const row = Buffer.alloc(46);
		row.writeUInt32LE(0x02014b50, 0);
		row.writeUInt16LE(8, 10);
		row.writeUInt32LE(data.length, 20);
		row.writeUInt16LE(name.length, 28);
		row.writeUInt32LE(at, 42);
		listed.push(row, Buffer.from(name));
		at += 30 + name.length + data.length;
	}
	const list = Buffer.concat(listed);
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0);
	end.writeUInt16LE(files.length, 10);
	end.writeUInt32LE(list.length, 12);
	end.writeUInt32LE(at, 16);
	return new Uint8Array(Buffer.concat([...parts, list, end]));
}
it("opens a compressed MusicXML at the file its container names", async () => {
	const bytes = zip([
		["META-INF/container.xml", '<container><rootfiles><rootfile full-path="b.xml"/></rootfiles></container>'],
		["a.xml", "<other/>"],
		["b.xml", XML],
	]);
	assert.equal(harp.sheetKind(bytes), "mxl");
	assert.equal(await harp.unzipMusicXml(bytes), XML);
});
it("stops unpacking a file that grows without end", async () => {
	const bytes = zip([["a.xml", "a".repeat(21_000_000)]]);
	await assert.rejects(harp.unzipMusicXml(bytes));
});

it("writes played notes on a grid, with small gaps closed and the key found", () => {
	const played = midis("G4 A4 B4 C5 D5 E5 F#5 G5").map((midi, i) => ({
		at: i * 0.5 + 0.02 * (i % 2),
		len: 0.3,
		midi,
	}));
	const score = harp.scoreFromPlayed(played);
	assert.deepEqual([score.fifths, score.mode], [1, "major"]);
	assert.deepEqual(
		score.bars.map((bar) => bar.notes.map((note) => note.len)),
		[[240, 240, 240, 240, 240, 240, 240, 120, 120]],
	);
});
it("takes the highest of notes struck together", () => {
	const score = harp.scoreFromPlayed([
		{ at: 0, len: 4, midi: 48 },
		{ at: 0.03, len: 1, midi: 72 },
		{ at: 1, len: 1, midi: 74 },
	]);
	assert.deepEqual(harp.melodyOf(score), [72, 74]);
});
it("hears triplets where they are played", () => {
	const score = harp.scoreFromPlayed(
		[0, 1 / 3, 2 / 3, 1].map((at, i) => ({ at, len: i === 3 ? 1 : 1 / 3, midi: 60 + i })),
	);
	assert.deepEqual(
		score.bars[0].notes.slice(0, 4).map((note) => [note.len, note.tup?.join(":")]),
		[
			[160, "3:2"],
			[160, "3:2"],
			[160, "3:2"],
			[480, undefined],
		],
	);
});
it("ties a note over the bar line", () => {
	const score = harp.scoreFromPlayed([
		{ at: 0, len: 3, midi: 60 },
		{ at: 3, len: 2, midi: 62 },
	]);
	assert.equal(score.bars[0].notes.at(-1).tie, true);
	assert.equal(harp.playedScore(score).notes[1].len, 960);
});
it("moves a score with its key and the names of its notes", () => {
	const score = harp.transposeScore(harp.parseAbc("K:D\nL:1/4\nDFA^G|"), -2);
	assert.equal(harp.writeAbc(score).split("\n").at(-2), "C2 E2 G2 ^F2|]");
	assert.equal(harp.tonicName(score), "C");
});

// How many bars and notes each tune has, and the notes it begins and ends with, as in the printed music.
const TUNES = {
	twinkle: [12, 42, "C4 C4 G4 G4", "D4 D4 C4"],
	frere: [8, 32, "F4 G4 A4 F4", "F4 C4 F4"],
	ode: [16, 62, "B4 B4 C5 D5", "A4 G4 G4"],
	saints: [16, 32, "G4 B4 C5 D5", "G4 A4 G4"],
	susanna: [17, 55, "G4 A4 B4 D5", "A4 A4 G4"],
	redriver: [9, 38, "D4 G4 B4 B4", "B4 A4 G4"],
	auld: [17, 56, "C4 F4 F4 F4", "D4 C4 F4"],
	amazing: [15, 35, "D4 G4 B4 G4", "B4 A4 G4"],
	silent: [12, 46, "G4 A4 G4 E4", "F4 D4 C4"],
	home: [25, 70, "C4 E4 F4 F4", "F4 D4 C4"],
	sakura: [14, 50, "A4 A4 B4 A4", "A4 F4 E4"],
	londonderry: [17, 92, "D4 Eb4 F4 G4", "C4 D4 Eb4"],
	dusk: [8, 25, "D5 F5 G5 A5", "D5 C5 D5"],
};
for (const tune of harp.HARP_TUNES)
	it(`has every bar of "${tune.id}" full`, () => {
		const score = harp.parseAbc(tune.abc);
		const notes = harp.playedScore(score).notes.map((note) => nameOf(note.midi));
		const [bars, count, first, last] = TUNES[tune.id];
		assert.deepEqual([score.bars.length, notes.length], [bars, count]);
		assert.deepEqual([notes.slice(0, 4).join(" "), notes.slice(-3).join(" ")], [first, last]);
		const full = (score.meter[0] * 1920) / score.meter[1];
		const lengths = score.bars.map((bar) => bar.len);
		assert.ok(
			lengths.slice(1, -1).every((length) => length === full),
			lengths.join(" "),
		);
		assert.ok(lengths[0] <= full && lengths.at(-1) <= full, lengths.join(" "));
	});
it("has a hole for every note of its exercises, in every key", () => {
	for (const [kind, drills] of Object.entries(harp.HARP_EXERCISES))
		for (const key of harp.HARP_KEYS)
			for (const drill of drills) {
				const words = drill.tabs.split(/[\s|]+/).filter((word) => !word.startsWith("z"));
				const score = harp.scoreFromTabs(drill.tabs, kind, key, drill);
				const played = harp.playedScore(score, 0, score.bars.length - 1).notes;
				assert.equal(played.length, words.length, `${kind} ${key} ${drill.id}`);
			}
});
const scaleOf = (kind, id) => {
	const drill = harp.HARP_EXERCISES[kind].find((one) => one.id === id);
	const score = harp.scoreFromTabs(drill.tabs, kind, "C", drill);
	const up = harp.melodyOf(score);
	return up
		.slice(0, up.indexOf(Math.max(...up)) + 1)
		.map(nameOf)
		.join(" ");
};
it("teaches the scales it names", () => {
	assert.equal(scaleOf("richter", "first"), "C5 D5 E5 F5 G5 A5 B5 C6");
	assert.equal(scaleOf("richter", "second"), "G4 A4 B4 C5 D5 E5 F5 G5");
	assert.equal(scaleOf("richter", "blues"), "G4 Bb4 C5 C#5 D5 F5 G5");
	assert.equal(scaleOf("richter", "third"), "D5 E5 F5 G5 A5 B5 C6 D6");
	assert.equal(scaleOf("chromatic", "dominant"), "G4 A4 B4 C5 D5 E5 F#5 G5");
	assert.equal(scaleOf("chromatic", "semitones"), "C5 C#5 D5 Eb5 E5 F5 F#5 G5 G#5 A5 Bb5 B5 C6");
	assert.equal(scaleOf("tremolo", "low"), "C4 D4 E4 F4 G4 A4 B4 C5");
});

it("draws every note where its line or space is", () => {
	const { svg, notes, lines } = harp.drawStaff(harp.parseAbc("K:C\nL:1/4\nM:4/4\nEGBd|f4|"), {
		tabs: { "0:0": "+2" },
	});
	assert.deepEqual(
		["0:0", "0:1", "0:2", "0:3", "1:0"].map((id) => notes[id].y),
		[40, 30, 20, 10, 0],
	);
	assert.equal(lines.length, 1);
	assert.match(svg, />\+2</);
});
it("breaks the sheet into more lines on a narrow screen, none wider than it", () => {
	const score = harp.parseAbc(harp.HARP_TUNES.find((tune) => tune.id === "home").abc);
	const [wide, narrow] = [900, 340].map((width) => harp.drawStaff(score, { width }));
	assert.ok(narrow.lines.length > wide.lines.length);
	assert.ok(narrow.lines.every((line) => line.right <= 340));
});
it("shows a sharp once in a bar and again in the next", () => {
	const signs = (abc) => harp.drawStaff(harp.parseAbc(abc)).svg.split("<path").length;
	const plain = signs("K:C\nL:1/4\nM:3/4\nFFF|FFF|");
	assert.equal(signs("K:C\nL:1/4\nM:3/4\n^FFF|^FFF|") - plain, 2);
});
it("cannot be made to carry markup by a title", () => {
	const score = { ...harp.parseAbc("K:C\nC|"), title: '<script>alert("x")</script>' };
	assert.ok(!harp.drawStaff(score, { print: true }).svg.includes("<script"));
});

const RATE = 48000;
/** A reed's tone: many partials; `odd` makes its second partial the loudest, as low reeds have it. */
function reed(midi, seconds, { odd = false } = {}) {
	const hz = 440 * 2 ** ((midi - 69) / 12);
	const partials = odd ? [0.2, 1, 0.1, 0.5, 0.05, 0.2] : [1, 0.7, 0.5, 0.3, 0.3, 0.2];
	return Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) =>
		partials.reduce((sum, level, k) => sum + level * 0.1 * Math.sin((2 * Math.PI * hz * (k + 1) * i) / RATE), 0),
	);
}
const heardMidi = (samples) => 69 + 12 * Math.log2(harp.detectHarpPitch(samples, RATE).hz / 440);
it("hears the whole range of the harmonicas to a few cents", () => {
	for (let midi = 55; midi <= 102; midi++) near(heardMidi(reed(midi + 0.13, 0.046)), midi + 0.13, 0.04);
});
it("is not led an octave up by a loud second partial", () => {
	for (const midi of [55, 60, 64, 67]) near(heardMidi(reed(midi, 0.046, { odd: true })), midi, 0.05);
});
/** What `withoutBeats` makes of these pitches, with the frames it took back set right. */
const bridged = (pitches) => {
	const beats = { last: null, held: [] };
	const heard = [];
	for (const midi of pitches) {
		const steady = harp.withoutBeats(beats, midi);
		for (const frame of steady.wrong) frame[0] = midi;
		heard.push([steady.midi]);
		if (steady.bridged) beats.held.push(heard.at(-1));
	}
	return heard.flat();
};
it("does not take the beat of a tremolo harmonica for the octave above", () => {
	assert.deepEqual(bridged([60, 60, 72.1, 72.1, 60, null]), [60, 60, 60, 60, 60, null]);
});
it("hears an octave that is played, from its beginning", () => {
	assert.deepEqual(bridged([60, ...new Array(10).fill(72)]), [60, ...new Array(10).fill(72)]);
});
it("tells a blown chord from a drawn one", () => {
	const holes = harp.harpHoles("richter", "C");
	const chord = (breath) => {
		const tones = [0, 1, 2].map((i) => reed(holes[i][breath], 0.046));
		return tones[0].map((sample, i) => sample + tones[1][i] + tones[2][i]);
	};
	assert.equal(harp.heardBreath(chord("blow"), RATE, holes, [1, 2, 3]), "blow");
	assert.equal(harp.heardBreath(chord("draw"), RATE, holes, [1, 2, 3]), "draw");
	assert.equal(harp.heardBreath(new Float32Array(2208), RATE, holes, [1, 2, 3]), null);
});

/** Frames each 20 ms of `[from, to, midi]`; silence between them. */
const frames = (played, until) =>
	Array.from({ length: Math.round(until / 0.02) }, (_, i) => {
		const time = i * 0.02;
		const note = played.find(([from, to]) => time >= from && time < to);
		return [time, note ? note[2] : null, note ? 0.2 : 0];
	});
const TWO = [
	{ start: 1, end: 1.5, midi: 72 },
	{ start: 1.5, end: 2, midi: 74 },
];
const judged = (played, notes = TWO) => harp.judgeNotes(notes, frames(played, 3));
it("gives full marks for the right notes in time", () => {
	const results = judged([
		[1, 1.5, 72],
		[1.5, 2, 74],
	]);
	assert.deepEqual(harp.sumUpRun(results), { score: 100, pitch: 100, time: 100, good: 2, count: 2 });
});
it("calls a note late", () => {
	const [, second] = judged([
		[1, 1.5, 72],
		[1.66, 2, 74],
	]);
	assert.equal(second.verdict, "late");
	near(second.late, 0.16, 0.021);
});
it("calls a note early", () => {
	const [first] = judged([[0.84, 1.5, 72]]);
	assert.equal(first.verdict, "early");
});
it("calls a bend that stays too high sharp, by its cents", () => {
	const [first] = judged([[1, 1.5, 72.45]]);
	assert.equal(first.verdict, "sharp");
	near(first.cents, 45, 1);
});
it("names the note that was played for another one", () => {
	const [first] = judged([[1, 1.5, 76]]);
	assert.deepEqual([first.verdict, first.heard, first.points], ["other", 76, 0]);
});
it("counts a note that was not played as nothing", () => {
	const results = judged([[1, 1.5, 72]]);
	assert.equal(results[1].verdict, "missed");
	assert.equal(harp.sumUpRun(results).score, 50);
});
it("judges a note that breaks up all the time", () => {
	const broken = [
		[1, 60, 0.3],
		[1.023, null, 0.05],
		[1.046, 60, 0.3],
		[1.07, 62, 0.3],
		[1.093, 62, 0.3],
	];
	const [{ late, held }] = harp.judgeNotes([{ start: 1, end: 1.11, midi: 60 }], broken);
	assert.deepEqual([late, held], [0, 0.4]);
});
it("does not judge the time of a repeated note that was not struck again", () => {
	const [, second] = judged([[1, 2, 72]], [TWO[0], { ...TWO[1], midi: 72 }]);
	assert.deepEqual([second.verdict, second.late], ["good", null]);
});

const waiting = (notes, played, until) => {
	const waiter = harp.createHarpWaiter(notes);
	for (const frame of frames(played, until)) waiter.hear(frame);
	return waiter;
};
it("waits until the right note is held", () => {
	assert.equal(waiting(TWO, [[0, 0.06, 72]], 1).at, 0);
	assert.equal(waiting(TWO, [[0, 0.3, 72]], 1).at, 1);
});
it("does not take one long breath for two equal notes", () => {
	const same = [TWO[0], { ...TWO[1], midi: 72 }];
	assert.equal(waiting(same, [[0, 1, 72]], 1).at, 1);
	const struckTwice = [
		[0, 0.4, 72],
		[0.5, 0.9, 72],
	];
	assert.equal(waiting(same, struckTwice, 1).at, 2);
});
it("counts a wrong note once, however long it is held", () => {
	const waiter = waiting(
		TWO,
		[
			[0, 0.8, 79],
			[0.8, 1.2, 72],
			[1.2, 1.6, 74],
		],
		2,
	);
	assert.deepEqual(waiter.wrong, [1, 0]);
	assert.deepEqual(
		harp.judgeWaited(waiter).map((one) => one.points),
		[0.5, 1],
	);
});
it("learns which holes are weak, and forgives them after better runs", () => {
	const run = (known, points) =>
		harp.learnHarpTabs(
			known,
			["-3''", "-3''", "+4", "+4"],
			[points, points, 1, 1].map((one) => ({ points: one })),
		);
	let known = run({}, 0.2);
	assert.deepEqual(
		harp.weakHarpTabs(known).map((one) => one.tab),
		["-3''"],
	);
	for (let i = 0; i < 4; i++) known = run(known, 1);
	assert.deepEqual(harp.weakHarpTabs(known), []);
});
it("makes an exercise of a weak bend and the note it comes from", () => {
	const score = harp.weakHarpDrill(["-3''"], "richter", "C");
	assert.deepEqual([...new Set(harp.melodyOf(score))].map(nameOf), ["A4", "B4"]);
});
it("plays every ending of a repeat, also the third and later ones", () => {
	const played = (abc) =>
		harp
			.playedScore(harp.parseAbc(`K:C\nM:4/4\nL:1\n${abc}`))
			.notes.map((note) => nameOf(note.midi)[0])
			.join("");
	assert.equal(played("|:C|1 D:|2 E:|3 F|G|]"), "CDCECFG");
	assert.equal(played("|:C|1,2 D:|3 F|]"), "CDCDCF");
	assert.equal(played("|:C|1,3 D:|2 E:|4 F|]"), "CDCECDCF");
});
it("beams the notes of a short bar before a repeat by its own beats", () => {
	const flags = (abc) =>
		harp.drawStaff(harp.parseAbc(`M:6/8\nL:1/8\nK:D\n${abc}`)).svg.split("M0,0C.9,6.2").length - 1;
	assert.equal(flags("d3 d3|AGFD2:|"), 0);
	assert.equal(flags("A|d3 d3|AGFD2:|"), 1, "only the pickup stands alone");
});
it("draws double sharps and flats as such", () => {
	const drawn = (abc) => {
		const { svg } = harp.drawStaff(harp.parseAbc(`K:C\nL:1/4\n${abc}|`));
		return svg.slice(svg.indexOf('data-n="0:0"'));
	};
	assert.notEqual(drawn("^^F"), drawn("^F"));
	assert.notEqual(drawn("__B"), drawn("_B"));
});
it("leaves a score that is not moved as it is written", () => {
	const score = harp.parseAbc("K:C\nL:1/4\n^^F __B|");
	assert.deepEqual(harp.transposeScore(score, 0), score);
});
it("passes over a second voice that is named within the lines", () => {
	const notes = sounds(
		"X:1\nL:1/4\nM:4/4\nV:1\nV:2\nK:C\n[V:1] CDEF|\n[V:2 clef=bass] G,G,G,G,|\n[V:1] GABc|[V:2] C,4|\n",
	);
	assert.equal(notes.map((note) => nameOf(note.midi)).join(" "), "C4 D4 E4 F4 G4 A4 B4 C5");
});
it("refuses a note longer than any music has", () => {
	for (const length of ["9999999", "1/0", "0/0"])
		assert.throws(() => harp.parseAbc(`K:C\nL:1/4\nC${length} D|`), /長すぎる音符/, length);
	assert.throws(() => harp.parseMusicXml(XML.replace("<duration>3<", "<duration>1e12<")), /長すぎる音符/);
	assert.equal(harp.parseAbc("K:C\nL:1/1\nC64|").bars[0].len, 64 * 1920);
});
it("reads a septuplet without rests between its notes", () => {
	const note = (step, duration) =>
		`<note><pitch><step>${step}</step><octave>5</octave></pitch><duration>${duration}</duration><time-modification><actual-notes>7</actual-notes><normal-notes>4</normal-notes></time-modification></note>`;
	const score = harp.parseMusicXml(
		`<score-partwise><part id="P1"><measure number="1"><attributes><divisions>7</divisions><time><beats>2</beats><beat-type>4</beat-type></time></attributes>${[..."CDEFGAB"].map((step) => note(step, 2)).join("")}</measure></part></score-partwise>`,
	);
	const { notes } = score.bars[0];
	assert.equal(notes.length, 7);
	assert.ok(notes.every((one, i) => !i || one.at === notes[i - 1].at + notes[i - 1].len));
});
it("keeps the lengths of tuplets of more than nine notes in ABC", () => {
	for (const [count, into] of [
		[12, 8],
		[11, 8],
	]) {
		const score = harp.parseAbc(`M:2/4\nL:1/16\nK:C\n${"c".repeat(count)}|`);
		const len = Math.round((120 * into) / count);
		score.bars[0].notes.forEach((note, i) => Object.assign(note, { at: i * len, len, tup: [count, into] }));
		const back = harp.parseAbc(harp.writeAbc(score));
		assert.deepEqual(
			back.bars[0].notes.map((note) => note.len),
			new Array(count).fill(len),
		);
	}
});
it("draws a tie into a rest on the next line without a broken path", () => {
	const score = harp.parseAbc(`L:1/4\nM:4/4\nK:C\n${"CDEF|".repeat(11)}CDEF-|zCDE|`);
	for (let width = 200; width < 700; width += 50) assert.doesNotMatch(harp.drawStaff(score, { width }).svg, /NaN/);
});
