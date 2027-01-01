// What the project keeps, key by key: the one table that says what belongs to a song, what goes into a project file and may be
// changed from outside, and what a value has to be. A name that ends in ":" stands for all keys that begin with it.
//
// Belongs to: "song" the song in work, swapped with it: what a project file is for. "made" what a person made that stands
// by itself; a file takes these along, and brings those that are not here yet. "work" what people made, chose or played
// besides: a file leaves it where it is (but for the pattern songs its clips play). "here" this studio's own: its devices,
// histories, what it worked out by itself.

const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const isList = Array.isArray;
const isNumber = Number.isFinite;
const isText = (value) => typeof value === "string";
const isAnything = () => true;
const hasSource = (value) => isRecord(value) && isText(value.src?.t);
const isListOf = (isOne) => (value) => isList(value) && value.every(isOne);
/** A record whose named fields, where it has them, are what the page draws. */
const isRecordWith = (fields) => (value) =>
	isRecord(value) && Object.entries(fields).every(([name, isOne]) => value[name] === undefined || isOne(value[name]));
const isTexts = isListOf(isText);
/** A measured value: a mix without sound has none. */
const isNumberOrNone = (value) => value === null || isNumber(value);

const PROJECT_KEYS = [
	["bpm", "song", isNumber, "the tempo"],
	["trk:", "song", isRecord, "a DAW track {name, ord, vol, pan, mute, solo, color, and its strip and automation}"],
	["clip:", "song", hasSource, "a clip {trk, at, len, off, name, src}; positions and lengths in beats"],
	["pad:", "song", hasSource, "a pad 0-31 {name, src, vol, pitch, start, end, mode, rev, choke}"],
	["seq:", "song", isText, "a pad's steps, 16 a bar; with A-D before the number, in that pattern"],
	["seqlen", "song", isNumber, "how many bars the pattern has"],
	["swing", "song", isNumber, "the pattern's swing, 0-60"],
	["chain", "song", isAnything, "the order the patterns play in"],
	["dub", "song", isRecord, "the dub desk's echo, spring and big knob"],
	["dubrec", "song", isRecord, "recorded dub moves {ev: [[beat, key, value]]}"],
	["mst", "song", isRecordWith({ lufs: isNumberOrNone }), "the master"],
	["sfx", "song", isRecord, "the sampler's effects"],
	["vkey", "song", isRecord, "the song's key {key, mode}"],
	["out", "song", isRecord, "the tags its export gets"],
	["made", "song", isAnything, "the plan a composed song was made from"],
	["marks", "song", isList, "the sections of the arrangement"],
	["track:", "work", isRecord, "a song made of patterns"],
	["lyric:", "work", isRecord, "lyrics {title, body, tm}"],
	[
		"idea:",
		"work",
		(value) => isText(value?.text) && isRecordWith({ tags: isTexts })(value),
		"a written note {text, at, pin, tags}",
	],
	["list:", "work", isRecordWith({ name: isText, ids: isTexts }), "a playlist {name, ids, ord}"],
	["set:", "work", isRecordWith({ songs: isList }), "what was played on a day {songs: [[time, id, name, artist]]}"],
	["tag:", "work", isRecord, "a file's tags as set here; `gone` names the emptied ones"],
	["stat:", "work", isRecord, "a song's stars, heart and plays {r, f, n, at}"],
	["sheet:", "made", isRecord, "the person's sheet music {name, by, from, added, abc, shift}"],
	["spk:", "made", isRecord, "a loudspeaker design (`cleanDesign` in speaker/system.js)"],
	["vlook:", "made", isRecord, "a look of the visuals {name, at, scene, set}"],
	[
		"mc",
		"work",
		isRecordWith({ name: isText, style: isText, lines: isTexts, quick: isTexts, own: isTexts, songs: isRecord }),
		"the radio show: its MC {name, style, talk, voice, ...}, script `lines`, one-touch words `quick`, memos to play `own`, and the words about `songs`",
	],
	[
		"fav",
		"work",
		isListOf((one) => isText(one?.url) && isText(one.name)),
		"favorite stations [{name, url, country, codec, kbps}]",
	],
	["djp", "work", isRecord, "how the decks work"],
	["trp", "work", isRecord, "how voice training works"],
	["vz", "work", isRecord, "how the visuals look and run (`VISUAL_DEFAULTS`)"],
	["harp", "work", isRecord, "the harmonica and how its sheets are written"],
	["keymode", "work", isRecord, "the keyboard mode"],
	["level", "work", isRecord, "even loudness {on, to}"],
	["cols", "work", isList, "the columns of the song list"],
	["a4", "work", isNumber, "the pitch of A, in Hz"],
	["just", "work", isAnything, "just intonation"],
	["root", "work", isAnything, "its root"],
	["fit", "work", isAnything, "whether songs off pitch are brought to it"],
	["proj", "here", isRecord, "the song in work {id, name, lyric; file, film: what was exported of it last}"],
	["proj:", "here", isRecord, "a saved song's entry in the list; its content is a file in the browser"],
	["ver:", "here", isList, "earlier versions of a song in work; their contents are files in the browser"],
	["memo:", "here", isRecord, "a voice memo; its sound is a file in the browser"],
	["dir:", "here", isRecord, "a linked folder {path, name, ord, deep: with the folders in it}"],
	["deck:", "here", isText, "the song on a deck"],
	["queue", "here", isList, "the songs to play next"],
	["cue:", "here", isRecord, "a file's cues"],
	["fix:", "here", isRecord, "a file's beat grid, set by hand"],
	[
		"ana:",
		"here",
		isRecord,
		"what was worked out about a file, in projects from before 0.15 (now `library/song-facts.js`)",
	],
	[
		"loud:",
		"here",
		isList,
		"a song's loudness [LUFS, peak in dB], in projects up to 0.15 (now `library/song-facts.js`)",
	],
	["count", "here", isAnything, 'how tempos are counted: "slow", "fast" or "asis"; by the shelves when left out'],
	["lat", "here", isNumber, "the output's delay in ms, measured or entered"],
	["mic", "here", isAnything, "the microphone in use"],
	["phones", "here", isAnything, "how the headphones are connected"],
	["routing", "here", isRecord, "the routing page's faders"],
	["routesnaps", "here", isRecord, "its snapshots"],
	["rme", "here", isRecord, "the ports of TotalMix FX"],
	["motu", "here", isRecord, "where a MOTU interface is in the network"],
	["records", "here", isRecord, "control records"],
	["gearmap:", "here", isRecord, "what a controller was taught"],
	["gearjog:", "here", isNumber, "steps in one turn of a controller's platter"],
	["voice", "here", isRecord, "the singer's range {lo, hi}"],
	["voicelog", "here", isList, "scores of voice training [[time, drill or say:<line>, score or null, times]]"],
	["mt40", "here", isRecord, "a real MT-40's MIDI {shift: semitones its keys are counted off}"],
	["mk", "work", isRecord, "the synthesizer {now, mine: programs as base64, unit: those of a real one}"],
	["say", "here", isRecord, "the articulation practice {lines, speed, demo, listen, faster}"],
	["voicemap", "here", isRecord, "how far off each note is"],
	["harplog", "here", isList, "scores of the harmonica [[time, piece, mode, score, tempo, kind]]"],
	["harpmap", "here", isRecord, "how well each hole goes {kind: {tab: [points, times]}}"],
];

const keysThat = (belongTo) =>
	new RegExp(
		`^(${PROJECT_KEYS.filter(([, whose]) => belongTo.includes(whose))
			.map(([name]) => (name.endsWith(":") ? name : name + "$"))
			.join("|")})`,
	);
const SONG_KEYS = keysThat(["song"]);
const MADE_KEYS = keysThat(["made"]);
/** What a project file holds, besides the pattern songs its clips play. */
const EXPORTED_KEYS = keysThat(["song", "made"]);
/** What an agent may change. */
const AGENT_KEYS = keysThat(["song", "made", "work"]);

/** Whether a key may hold this value: a wrong one would stop the page wherever it is drawn. */
function isFitFor(key, value) {
	const entry = PROJECT_KEYS.find(([name]) => (name.endsWith(":") ? key.startsWith(name) : key === name));
	return !!entry && entry[2](value);
}
