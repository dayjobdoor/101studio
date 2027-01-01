// A microKORG's program as this studio keeps it, and as the instrument sends it over MIDI. Every parameter, its range, its
// place in the data and its control change are from KORG's own papers: "microKORG MIDI Implementation" 1.4 and the owner's
// manual. The programs in here are this studio's; none of KORG's is.

const MK_OSC1 = ["Saw", "Square", "Triangle", "Sine", "Vox", "DWGS", "Noise", "Audio In"];
const MK_OSC2 = ["Saw", "Square", "Triangle"];
const MK_OSCMOD = ["Off", "Ring", "Sync", "Ring+Sync"];
const MK_FILTERS = ["LPF 24", "LPF 12", "BPF 12", "HPF 12"];
const MK_ASSIGN = ["Mono", "Poly", "Unison"];
const MK_LFO1 = ["Saw", "Square", "Triangle", "S&H"];
const MK_LFO2 = ["Saw", "Square+", "Sine", "S&H"];
const MK_KEYSYNC = ["Off", "Timbre", "Voice"];
const MK_SOURCES = ["Filter EG", "Amp EG", "LFO 1", "LFO 2", "Velocity", "Kbd track", "Pitch bend", "Mod wheel"];
const MK_DESTS = ["Pitch", "Osc 2 tune", "Osc 1 ctrl 1", "Noise", "Cutoff", "Amp", "Pan", "LFO 2 freq"];
const MK_MODFX = ["Chorus/Flanger", "Ensemble", "Phaser"];
const MK_DELAYS = ["Stereo", "Cross", "L/R"];
const MK_ARPS = ["Up", "Down", "Alt 1", "Alt 2", "Random", "Trigger"];
const MK_STEPS = ["1/24", "1/16", "1/12", "1/8", "1/6", "1/4"];
/** Lengths against the tempo, of the LFOs; the delay has them the other way round. In whole notes. */
const MK_NOTES = [
	1,
	3 / 4,
	2 / 3,
	1 / 2,
	3 / 8,
	1 / 3,
	1 / 4,
	3 / 16,
	1 / 6,
	1 / 8,
	3 / 32,
	1 / 12,
	1 / 16,
	1 / 24,
	1 / 32,
];
const MK_NOTE_NAMES = [
	"1/1",
	"3/4",
	"2/3",
	"1/2",
	"3/8",
	"1/3",
	"1/4",
	"3/16",
	"1/6",
	"1/8",
	"3/32",
	"1/12",
	"1/16",
	"1/24",
	"1/32",
];
const MK_HIGH_EQ = [
	1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3, 3.25, 3.5, 3.75, 4, 4.25, 4.5, 4.75, 5, 5.25, 5.5, 5.75, 6, 7, 8, 9, 10,
	11, 12, 14, 16, 18,
];
const MK_LOW_EQ = [
	40, 50, 60, 80, 100, 120, 140, 160, 180, 200, 220, 240, 260, 280, 300, 320, 340, 360, 380, 400, 420, 440, 460, 480,
	500, 600, 700, 800, 900, 1000,
];

/**
 * A parameter: {def, min, max} what it may be; `at` its byte, `zero` what stands there for 0, `bits` [first, how many] when it
 * shares the byte; `cc` its control change as shipped, `values` the names of a choice.
 */
const mkChoice = (def, values, more = {}) => ({ def, min: 0, max: values.length - 1, values, ...more });
const mkLevel = (def, at, cc) => ({ def, min: 0, max: 127, at, cc });
const mkSigned = (def, at, cc, reach = 63) => ({ def, min: -reach, max: reach, at, zero: 64, cc });

/** One timbre of a synth program; `at` counts from the timbre's first byte (38, the second one's 146). */
const MK_TIMBRE = {
	assign: mkChoice(1, MK_ASSIGN, { at: 1, bits: [6, 2] }),
	eg2reset: { def: 1, min: 0, max: 1, at: 1, bits: [5, 1] },
	eg1reset: { def: 1, min: 0, max: 1, at: 1, bits: [4, 1] },
	multi: { def: 1, min: 0, max: 1, at: 1, bits: [3, 1] },
	detune: { def: 10, min: 0, max: 99, at: 2 },
	tune: mkSigned(0, 3, undefined, 50),
	bend: mkSigned(2, 4, undefined, 12),
	transpose: mkSigned(0, 5, undefined, 24),
	vibrato: mkSigned(5, 6),
	wave1: mkChoice(0, MK_OSC1, { at: 7, cc: 77 }),
	ctrl1: mkLevel(0, 8, 14),
	ctrl2: mkLevel(0, 9, 15),
	dwgs: { def: 0, min: 0, max: 63, at: 10 },
	wave2: mkChoice(0, MK_OSC2, { at: 12, bits: [0, 2], cc: 78 }),
	oscmod: mkChoice(0, MK_OSCMOD, { at: 12, bits: [4, 2], cc: 82 }),
	semi2: mkSigned(0, 13, 18, 24),
	tune2: mkSigned(0, 14, 19),
	porta: { def: 0, min: 0, max: 127, at: 15, bits: [0, 7], cc: 5 },
	level1: mkLevel(127, 16, 20),
	level2: mkLevel(0, 17, 21),
	noise: mkLevel(0, 18, 22),
	filter: mkChoice(0, MK_FILTERS, { at: 19, cc: 83 }),
	cutoff: mkLevel(127, 20, 74),
	reso: mkLevel(0, 21, 71),
	eg1int: mkSigned(0, 22, 79),
	track: mkSigned(0, 24, 85),
	level: mkLevel(127, 25, 7),
	pan: { def: 0, min: -64, max: 63, at: 26, zero: 64, cc: 10 },
	dist: { def: 0, min: 0, max: 1, at: 27, bits: [0, 1], cc: 92 },
	amptrack: mkSigned(0, 29),
	a1: mkLevel(0, 30, 23),
	d1: mkLevel(64, 31, 24),
	s1: mkLevel(127, 32, 25),
	r1: mkLevel(0, 33, 26),
	a2: mkLevel(0, 34, 73),
	d2: mkLevel(64, 35, 75),
	s2: mkLevel(127, 36, 70),
	r2: mkLevel(0, 37, 72),
	lfo1sync: mkChoice(0, MK_KEYSYNC, { at: 38, bits: [4, 2] }),
	lfo1wave: mkChoice(2, MK_LFO1, { at: 38, bits: [0, 2], cc: 87 }),
	lfo1freq: mkLevel(10, 39, 27),
	lfo1tempo: { def: 0, min: 0, max: 1, at: 40, bits: [7, 1] },
	lfo1note: { def: 6, min: 0, max: 14, at: 40, bits: [0, 5] },
	lfo2sync: mkChoice(0, MK_KEYSYNC, { at: 41, bits: [4, 2] }),
	lfo2wave: mkChoice(2, MK_LFO2, { at: 41, bits: [0, 2], cc: 88 }),
	lfo2freq: mkLevel(70, 42, 76),
	lfo2tempo: { def: 0, min: 0, max: 1, at: 43, bits: [7, 1] },
	lfo2note: { def: 6, min: 0, max: 14, at: 43, bits: [0, 5] },
	...Object.fromEntries(
		[1, 2, 3, 4].flatMap((n) => [
			[`src${n}`, mkChoice([2, 3, 2, 3][n - 1], MK_SOURCES, { at: 42 + n * 2, bits: [0, 4] })],
			[`dst${n}`, mkChoice([0, 0, 4, 4][n - 1], MK_DESTS, { at: 42 + n * 2, bits: [4, 4] })],
			[`int${n}`, mkSigned(0, 43 + n * 2, 27 + n)],
		]),
	),
};

/** A vocoder program's own; `at` counts from byte 38. What it has in common with a timbre goes by the same names. */
const MK_VOCODER = {
	assign: MK_TIMBRE.assign,
	eg2reset: MK_TIMBRE.eg2reset,
	multi: MK_TIMBRE.multi,
	detune: MK_TIMBRE.detune,
	tune: MK_TIMBRE.tune,
	bend: MK_TIMBRE.bend,
	transpose: MK_TIMBRE.transpose,
	vibrato: MK_TIMBRE.vibrato,
	wave1: MK_TIMBRE.wave1,
	ctrl1: MK_TIMBRE.ctrl1,
	ctrl2: MK_TIMBRE.ctrl2,
	dwgs: MK_TIMBRE.dwgs,
	hpfgate: { def: 1, min: 0, max: 1, at: 12, bits: [0, 1] },
	porta: { ...MK_TIMBRE.porta, at: 14 },
	level1: mkLevel(127, 15, 20),
	inst: mkLevel(0, 16, 21),
	noise: mkLevel(10, 17, 22),
	hpf: mkLevel(40, 18, 18),
	gate: mkLevel(30, 19),
	threshold: mkLevel(10, 20, 19),
	shift: { def: 0, min: 0, max: 4, values: ["0", "+1", "+2", "-1", "-2"], at: 21, cc: 83 },
	fshift: mkSigned(0, 22, 74),
	reso: mkLevel(40, 23, 71),
	modsrc: { def: 1, min: 1, max: 7, values: MK_SOURCES, at: 24 },
	modint: mkSigned(0, 25, 79),
	sense: mkLevel(30, 26, 85),
	level: mkLevel(127, 27, 7),
	direct: mkLevel(0, 28, 10),
	dist: { def: 0, min: 0, max: 1, at: 29, bits: [0, 1], cc: 92 },
	amptrack: mkSigned(0, 31),
	a2: mkLevel(0, 36, 73),
	d2: mkLevel(64, 37, 75),
	s2: mkLevel(127, 38, 70),
	r2: mkLevel(8, 39, 72),
	lfo1sync: { ...MK_TIMBRE.lfo1sync, at: 40 },
	lfo1wave: { ...MK_TIMBRE.lfo1wave, at: 40 },
	lfo1freq: mkLevel(10, 41, 27),
	lfo1tempo: { ...MK_TIMBRE.lfo1tempo, at: 42 },
	lfo1note: { ...MK_TIMBRE.lfo1note, at: 42 },
	lfo2sync: { ...MK_TIMBRE.lfo2sync, at: 43 },
	lfo2wave: { ...MK_TIMBRE.lfo2wave, at: 43 },
	lfo2freq: mkLevel(70, 44, 76),
	lfo2tempo: { ...MK_TIMBRE.lfo2tempo, at: 45 },
	lfo2note: { ...MK_TIMBRE.lfo2note, at: 45 },
	// Bands stand in pairs: two bytes that say the same.
	...Object.fromEntries(
		Array.from({ length: 8 }, (_, i) => [
			[`band${i + 1}`, { ...mkLevel(127, 46 + i * 2), twice: true }],
			[`pan${i + 1}`, { def: 0, min: -63, max: 63, at: 62 + i * 2, zero: 64, twice: true }],
		]).flat(),
	),
};

/** What the whole program has; `at` counts from its first byte. */
const MK_COMMON = {
	modtype: mkChoice(0, MK_MODFX, { at: 25 }),
	modspeed: mkLevel(20, 23, 12),
	moddepth: mkLevel(0, 24, 93),
	deltype: mkChoice(0, MK_DELAYS, { at: 22 }),
	delsync: { def: 0, min: 0, max: 1, at: 19, bits: [7, 1] },
	delnote: { def: 5, min: 0, max: 14, at: 19, bits: [0, 4] },
	deltime: mkLevel(40, 20, 13),
	deldepth: mkLevel(0, 21, 94),
	hifreq: { def: 20, min: 0, max: 29, at: 26 },
	higain: mkSigned(0, 27, undefined, 12),
	lofreq: { def: 15, min: 0, max: 29, at: 28 },
	logain: mkSigned(0, 29, undefined, 12),
	arp: { def: 0, min: 0, max: 1, at: 32, bits: [7, 1] },
	latch: { def: 0, min: 0, max: 1, at: 32, bits: [6, 1] },
	target: { def: 0, min: 0, max: 2, values: ["Both", "Timbre 1", "Timbre 2"], at: 32, bits: [4, 2] },
	arpsync: { def: 0, min: 0, max: 1, at: 32, bits: [0, 1] },
	arptype: mkChoice(0, MK_ARPS, { at: 33, bits: [0, 4] }),
	range: { def: 0, min: 0, max: 3, at: 33, bits: [4, 4] },
	gatetime: { def: 80, min: 0, max: 100, at: 34 },
	res: mkChoice(1, MK_STEPS, { at: 35 }),
	swing: { def: 0, min: -100, max: 100, at: 36, signed: true },
	last: { def: 7, min: 0, max: 7, at: 14, bits: [0, 3] },
	steps: { def: 255, min: 0, max: 255, at: 15 },
	octave: { def: 0, min: -3, max: 3, at: 37, signed: true },
};
const MK_MODES = ["single", "layer", "vocoder"];
const MK_PROGRAM_BYTES = 254;

const mkDefaults = (table) => Object.fromEntries(Object.entries(table).map(([key, { def }]) => [key, def]));
const mkWithin = (table, given) =>
	Object.fromEntries(
		Object.entries(table).map(([key, { def, min, max }]) => {
			const value = given?.[key];
			return [key, Number.isFinite(value) ? clamp(Math.round(value), min, max) : def];
		}),
	);

/** A whole program from whatever is given: what is missing or beyond its range is put right. */
function cleanMkProgram(raw) {
	const mode = MK_MODES.includes(raw?.mode) ? raw.mode : "single";
	return {
		name:
			String(raw?.name ?? "")
				.replace(/[^\x20-\x7e]/g, "")
				.slice(0, 12)
				.trim() || "INIT",
		mode,
		tempo: Number.isFinite(raw?.tempo) ? clamp(Math.round(raw.tempo), 20, 300) : 120,
		all: mkWithin(MK_COMMON, raw?.all),
		one: mkWithin(mode === "vocoder" ? MK_VOCODER : MK_TIMBRE, raw?.one),
		two: mode === "layer" ? mkWithin(MK_TIMBRE, raw?.two) : null,
		// The sixteen levels of a voice that is held, 0 to 1.
		held:
			mode === "vocoder" && raw?.held?.some?.((level) => level > 0)
				? // As finely as the instrument's three bytes have it.
					Array.from({ length: 16 }, (_, i) => Math.round(clamp(+raw.held[i] || 0, 0, 1) * 0x7fffff) / 0x7fffff)
				: null,
	};
}

// MARK: the instrument's own bytes

function mkRead(table, bytes, base) {
	return Object.fromEntries(
		Object.entries(table).map(([key, { at, bits, zero = 0, signed }]) => {
			const byte = bytes[base + at] ?? 0;
			if (bits) return [key, (byte >> bits[0]) & ((1 << bits[1]) - 1)];
			return [key, signed && byte > 127 ? byte - 256 : byte - zero];
		}),
	);
}
function mkWrite(table, values, bytes, base) {
	for (const [key, { at, bits, zero = 0, twice }] of Object.entries(table)) {
		const place = base + at;
		if (bits) {
			const mask = ((1 << bits[1]) - 1) << bits[0];
			bytes[place] = (bytes[place] & ~mask) | ((values[key] << bits[0]) & mask);
		} else {
			bytes[place] = (values[key] + zero) & 255;
			if (twice) bytes[place + 1] = bytes[place];
		}
	}
}

/** A program from its 254 bytes. */
function mkProgramOf(bytes) {
	const mode = { 0: "single", 2: "layer", 3: "vocoder" }[(bytes[16] >> 4) & 3] ?? "single";
	const isVocoder = mode === "vocoder";
	const held = Array.from({ length: 16 }, (_, i) => {
		const at = 38 + 78 + i * 4;
		return (((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8)) >>> 0) / 0x7fffff00;
	});
	return cleanMkProgram({
		name: String.fromCharCode(...bytes.slice(0, 12)),
		mode,
		tempo: bytes[30] * 256 + bytes[31],
		all: mkRead(MK_COMMON, bytes, 0),
		one: mkRead(isVocoder ? MK_VOCODER : MK_TIMBRE, bytes, 38),
		two: mode === "layer" ? mkRead(MK_TIMBRE, bytes, 146) : null,
		held: isVocoder ? held : null,
	});
}

/** The 254 bytes of a program. */
function mkBytesOf(program) {
	const { name, mode, tempo, all, one, two, held } = cleanMkProgram(program);
	const bytes = new Uint8Array(MK_PROGRAM_BYTES);
	for (let i = 0; i < 12; i++) bytes[i] = name.charCodeAt(i) || 32;
	bytes[16] = { single: 0, layer: 2, vocoder: 3 }[mode] << 4;
	bytes[30] = tempo >> 8;
	bytes[31] = tempo & 255;
	mkWrite(MK_COMMON, all, bytes, 0);
	for (const base of [38, 146]) {
		bytes[base] = 255; // The channel of the whole instrument.
		if (mode === "vocoder") continue;
		bytes[base + 23] = 64;
		bytes[base + 28] = 64;
	}
	if (mode === "vocoder") {
		mkWrite(MK_VOCODER, one, bytes, 38);
		bytes[38 + 30] = 64;
		bytes[38 + 34] = 127;
		for (const [i, level] of (held ?? new Array(16).fill(0)).entries()) {
			const value = Math.round(level * 0x7fffff) * 256;
			const at = 38 + 78 + i * 4;
			bytes[at] = Math.floor(value / 2 ** 24);
			bytes[at + 1] = (value / 65536) & 255;
			bytes[at + 2] = (value / 256) & 255;
		}
	} else {
		mkWrite(MK_TIMBRE, one, bytes, 38);
		mkWrite(MK_TIMBRE, two ?? mkDefaults(MK_TIMBRE), bytes, 146);
	}
	return bytes;
}

/** Seven bytes of eight bits travel as eight of seven: the first holds the others' highest bits. */
function mkToMidi(bytes) {
	const out = [];
	for (let i = 0; i < bytes.length; i += 7) {
		const part = bytes.slice(i, i + 7);
		let high = 0;
		for (let k = 0; k < part.length; k++) high |= (part[k] >> 7) << k;
		out.push(high, ...Array.from(part, (byte) => byte & 127));
	}
	return out;
}
function mkFromMidi(data) {
	const out = [];
	for (let i = 0; i < data.length; i += 8)
		for (let k = 1; k < 8 && i + k < data.length; k++) out.push(data[i + k] | (((data[i] >> (k - 1)) & 1) << 7));
	return Uint8Array.from(out);
}

const MK_DUMPS = { 64: "current", 76: "programs", 80: "all" };
/** The programs in a system exclusive message, or in a file of them: [] when it holds none of a microKORG or MS2000. */
function mkProgramsIn(message) {
	const out = [];
	for (let start = message.indexOf(0xf0); start >= 0; start = message.indexOf(0xf0, start + 1)) {
		const end = message.indexOf(0xf7, start);
		if (end < 0) break;
		const [, maker, channel, model, kind] = message.slice(start, start + 5);
		if (maker !== 0x42 || channel >> 4 !== 3 || model !== 0x58 || !MK_DUMPS[kind]) continue;
		const bytes = mkFromMidi(Array.from(message.slice(start + 5, end)));
		const count = kind === 0x40 ? 1 : 128;
		for (let i = 0; i < count && (i + 1) * MK_PROGRAM_BYTES <= bytes.length; i++)
			out.push(mkProgramOf(bytes.slice(i * MK_PROGRAM_BYTES, (i + 1) * MK_PROGRAM_BYTES)));
	}
	return out;
}
/** The message that puts a program into the instrument's edit buffer: heard at once, kept only when WRITE is pressed there. */
const mkDumpOf = (program, channel = 0) => [
	0xf0,
	0x42,
	0x30 | channel,
	0x58,
	0x40,
	...mkToMidi(mkBytesOf(program)),
	0xf7,
];
/** Asks the instrument for the program in its edit buffer, or for all of them. */
const mkAsk = (what, channel = 0) => [0xf0, 0x42, 0x30 | channel, 0x58, what === "all" ? 0x1c : 0x10, 0xf7];

/** Control changes that a person gave other numbers: by "one.<key>" or "all.<key>", -1 for none. Who had the number loses it. */
const mkAssigned = {};
function assignMkControls(numbers) {
	for (const key of Object.keys(mkAssigned)) delete mkAssigned[key];
	Object.assign(mkAssigned, numbers);
}
function mkCcOf(part, key, { cc }) {
	const own = mkAssigned[`${part === "all" ? "all" : "one"}.${key}`];
	if (own !== undefined) return own < 0 ? undefined : own;
	return Object.values(mkAssigned).includes(cc) ? undefined : cc;
}

/** Knobs that choose something else while a program follows the tempo or plays a DWGS wave: [what, of how many]. */
function mkOtherKnob(own, all, key) {
	if (key === "ctrl2" && own.wave1 === 5) return ["dwgs", 64];
	if (key === "lfo1freq" && own.lfo1tempo) return ["lfo1note", 15];
	if (key === "lfo2freq" && own.lfo2tempo) return ["lfo2note", 15];
	if (key === "deltime" && all.delsync) return ["delnote", 15];
	return null;
}
const MK_KNOB_OF = { dwgs: "ctrl2", lfo1note: "lfo1freq", lfo2note: "lfo2freq", delnote: "deltime" };

/** What a control change sets, as {part: "one" | "all", key, value}, or null. `heard`: the timbre in hand. */
function mkControlled(program, controller, value, heard = "one") {
	const own = program[heard] ?? program.one;
	for (const [part, table] of [
		["one", program.mode === "vocoder" ? MK_VOCODER : MK_TIMBRE],
		["all", MK_COMMON],
	])
		for (const [key, entry] of Object.entries(table)) {
			if (mkCcOf(part, key, entry) !== controller) continue;
			const { values, zero, min, max } = entry;
			const other = mkOtherKnob(own, program.all, key);
			if (other) return { part, key: other[0], value: Math.floor((value * other[1]) / 128) };
			if (values) return { part, key, value: Math.min(max, Math.floor((value * values.length) / 128)) };
			if (max === 1) return { part, key, value: value > 63 ? 1 : 0 };
			if (zero && max === 24) return { part, key, value: clamp(Math.round(((value - 64) * 24) / 63), min, max) };
			return { part, key, value: clamp(zero ? value - zero : value, min, max) };
		}
	return null;
}
/** The control change that says a parameter's value: [controller, value], or null when it has none. */
function mkControlOf(program, part, key) {
	const table = part === "all" ? MK_COMMON : program.mode === "vocoder" ? MK_VOCODER : MK_TIMBRE;
	const value = program[part][key];
	const knob = MK_KNOB_OF[key];
	const other = knob && mkOtherKnob(program[part], program.all, knob);
	if (other?.[0] === key) {
		const number = mkCcOf(part, knob, table[knob]);
		return number === undefined ? null : [number, Math.ceil((value * 128) / other[1])];
	}
	if (!table[key]) return null;
	const { values, zero, max } = table[key];
	const cc = mkCcOf(part, key, table[key]);
	if (cc === undefined) return null;
	if (values) return [cc, Math.min(127, Math.ceil(((value + 0.5) * 128) / values.length))];
	if (max === 1) return [cc, value ? 127 : 0];
	if (zero && max === 24) return [cc, clamp(Math.round((value * 63) / 24) + 64, 0, 127)];
	return [cc, clamp(zero ? value + zero : value, 0, 127)];
}
