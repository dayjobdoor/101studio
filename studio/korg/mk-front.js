// The front of the microKORG, as its owner's manual has it: the program dial, the display of three signs, the two dials that
// choose what the five knobs turn, WRITE, and the functions behind SHIFT. Everything answers as the manual says; where it does
// not, a comment tells. Pages are those of the manual, "microKORG Owner's Manual" E2.

const mkFront = {
	/** The program's place in the memory, 0 to 127: A.11 to A.88, then b.11 to b.88. */
	place: 0,
	/** Where the two dials stand, and which of them the knobs follow: 0 none, as "Performance Edit" (p. 9). */
	dials: [0, 0],
	active: 0,
	isShift: false,
	/** The function of SHIFT that is open: {number, choice, place, ready}. */
	shift: null,
	/** The place a program is about to be written to, or "global". */
	write: null,
	/** The step keys UP and DOWN take: {knob, from}. */
	fine: null,
	/** The knob touched last, and until when the display shows its value. */
	knob: null,
	/** What its value was before. */
	before: null,
	shown: null,
	timer: 0,
	/** Both timbres are edited as one (p. 14). */
	isSynced: false,
	/** The program as it is stored, for the lamp ORIGINAL VALUE. */
	original: null,
	demo: null,
	pressed: 0,
};

// MARK: the memory

const mkGlobal = () => ({
	tune: 4400,
	transpose: 0,
	curve: 0,
	// Of the manual's two: MIDI that comes in plays as these keys do, arpeggiator and all.
	position: 1,
	local: 1,
	clock: 2,
	filter: [1, 1, 1, 1],
	protect: 0,
	cc: {},
	...(project.mk?.global || {}),
});
const setMkGlobal = (changes) => {
	const saved = saveMk({ global: { ...mkGlobal(), ...changes } });
	followMkGlobal();
	return saved;
};
/** Brings the sound and the MIDI to the settings of the whole instrument. */
function followMkGlobal() {
	const { tune, transpose, cc } = mkGlobal();
	assignMkControls(cc);
	if (!mk.player) return;
	mk.player.synth.tune = 12 * Math.log2(tune / 4400) + transpose;
	mk.player.thru.gain.value = mkFront.thru ? 1 : 0;
}
/** What stands at a place: of the real one, once its programs were loaded, else of those that come with the studio. */
const mkStored = (place) => {
	const unit = mkUnitPrograms();
	return unit[place]
		? { from: `unit:${place + 1}`, program: cleanMkProgram(unit[place]) }
		: { from: `mk-${mkProgramAt(place) + 1}`, program: cleanMkProgram(MK_PROGRAMS[mkProgramAt(place)]) };
};
/** Where a program of the list stands, or null: one that was kept has no place. */
function mkPlaceOf(from) {
	const [kind, number] = from.split(/[:-]/);
	if (kind === "unit") return Number(number) - 1;
	if (kind !== "mk") return null;
	const place = Array.from({ length: 128 }, (_, i) => i).find((i) => mkProgramAt(i) === Number(number) - 1);
	return place ?? null;
}
/** Writes programs into the memory: {place: program}. The whole of it is kept from then on. */
function storeMk(changes) {
	return saveMk({ unit: mkBankText(mkBankBytes(changes)) });
}
function goToMkPlace(place) {
	mkFront.place = place;
	mkFront.active = 0;
	mkFront.isSynced = false;
	chooseMkProgram(mkStored(place).from);
}

// MARK: what the knobs turn

/** The sections in the order of the dials' places, from the lower left on: [name, up to five knobs as [label, parameter]]. */
const MK_LFO_KNOBS = (n) => [
	["WAVE", `lfo${n}wave`],
	["KEY SYNC", `lfo${n}sync`],
	["TEMPO SYNC", `lfo${n}tempo`],
	["FREQUENCY", `lfo${n}freq`],
];
const MK_VOICE_KNOBS = [
	["SYNTH/VOCODER", "mode"],
	["SINGLE/LAYER", "layer"],
	["VOICE ASSIGN", "assign"],
	["TRIGGER MODE", "multi"],
	["UNISON DETUNE", "detune"],
];
const MK_PITCH_KNOBS = [
	["TRANSPOSE", "transpose"],
	["TUNE", "tune"],
	["PORTAMENTO", "porta"],
	["BEND RANGE", "bend"],
	["VIBRATO INT", "vibrato"],
];
const MK_OSC1_KNOBS = [
	["WAVE", "wave1"],
	["CONTROL 1", "ctrl1"],
	["CONTROL 2", "ctrl2"],
];
const MK_SHARED_SECTIONS = [
	[
		"MOD FX",
		[
			["TYPE", "all.modtype"],
			["LFO SPEED", "all.modspeed"],
			["EFFECT DEPTH", "all.moddepth"],
		],
	],
	[
		"DELAY",
		[
			["TYPE", "all.deltype"],
			["TEMPO SYNC", "all.delsync"],
			["DELAY TIME", "all.deltime"],
			["DELAY DEPTH", "all.deldepth"],
		],
	],
	[
		"EQ",
		[
			["LOW EQ FREQ.", "all.lofreq"],
			["LOW EQ GAIN", "all.logain"],
			["HI EQ FREQ.", "all.hifreq"],
			["HI EQ GAIN", "all.higain"],
		],
	],
	[
		"ARPEG. A",
		[
			["TEMPO", "tempo"],
			["RESOLUTION", "all.res"],
			["GATE", "all.gatetime"],
			["TYPE", "all.arptype"],
			["RANGE", "all.range"],
		],
	],
	[
		"ARPEG. B",
		[
			["LATCH", "all.latch"],
			["SWING", "all.swing"],
			["KEY SYNC", "all.arpsync"],
			["LAST STEP", "all.last"],
			["TARGET TIMBRE", "all.target"],
		],
	],
	[
		"GLOBAL",
		[
			["MASTER TUNE", "global.tune"],
			["MASTER TRANSPOSE", "global.transpose"],
			["VELOCITY CURVE", "global.curve"],
			["POSITION", "global.position"],
			["AUDIO IN THRU", "global.thru"],
		],
	],
	[
		"MIDI",
		[
			["MIDI CH", "global.channel"],
			["LOCAL", "global.local"],
			["CLOCK", "global.clock"],
		],
	],
];
const MK_SECTIONS = {
	synth: [
		[
			["VOICE", MK_VOICE_KNOBS],
			["PITCH", MK_PITCH_KNOBS],
			["OSC 1", MK_OSC1_KNOBS],
			[
				"OSC 2",
				[
					["WAVE", "wave2"],
					["OSC MOD", "oscmod"],
					["SEMITONE", "semi2"],
					["TUNE", "tune2"],
				],
			],
			[
				"MIXER",
				[
					["OSC 1 LEVEL", "level1"],
					["OSC 2 LEVEL", "level2"],
					["NOISE LEVEL", "noise"],
				],
			],
			[
				"FILTER",
				[
					["TYPE", "filter"],
					["CUTOFF", "cutoff"],
					["RESONANCE", "reso"],
					["FILTER EG INT", "eg1int"],
					["FILTER KEY TRACK", "track"],
				],
			],
			[
				"FILTER EG",
				[
					["ATTACK", "a1"],
					["DECAY", "d1"],
					["SUSTAIN", "s1"],
					["RELEASE", "r1"],
					["EG RESET", "eg1reset"],
				],
			],
			[
				"AMP",
				[
					["LEVEL", "level"],
					["PANPOT", "pan"],
					["DISTORTION", "dist"],
					["KBD TRACK", "amptrack"],
				],
			],
			[
				"AMP EG",
				[
					["ATTACK", "a2"],
					["DECAY", "d2"],
					["SUSTAIN", "s2"],
					["RELEASE", "r2"],
					["EG RESET", "eg2reset"],
				],
			],
			["LFO 1", MK_LFO_KNOBS(1)],
			["LFO 2", MK_LFO_KNOBS(2)],
		],
		[
			...[1, 2, 3, 4].map((n) => [
				`PATCH ${n}`,
				[
					["SOURCE", `src${n}`],
					["DEST", `dst${n}`],
					["MOD INT", `int${n}`],
				],
			]),
			...MK_SHARED_SECTIONS,
		],
	],
	vocoder: [
		[
			["VOICE", MK_VOICE_KNOBS.map((knob) => (knob[1] === "layer" ? null : knob))],
			["PITCH", MK_PITCH_KNOBS],
			["OSC 1", MK_OSC1_KNOBS],
			[
				"AUDIO IN 1",
				[
					["GATE SENSE", "gate"],
					["THRESHOLD", "threshold"],
					["HPF LEVEL", "hpf"],
					["HPF GATE", "hpfgate"],
				],
			],
			[
				"MIXER",
				[
					["OSC 1 LEVEL", "level1"],
					["INST LEVEL", "inst"],
					["NOISE LEVEL", "noise"],
				],
			],
			[
				"FILTER",
				[
					["FORMANT SHIFT", "shift"],
					["CUTOFF", "fshift"],
					["RESONANCE", "reso"],
					["E.F. SENSE", "sense"],
				],
			],
			[
				"FC MOD",
				[
					["SOURCE", "modsrc"],
					["INTENSITY", "modint"],
				],
			],
			[
				"AMP",
				[
					["LEVEL", "level"],
					["DIRECT LEVEL", "direct"],
					["DISTORTION", "dist"],
					["KBD TRACK", "amptrack"],
				],
			],
			[
				"AMP EG",
				[
					["ATTACK", "a2"],
					["DECAY", "d2"],
					["SUSTAIN", "s2"],
					["RELEASE", "r2"],
					["EG RESET", "eg2reset"],
				],
			],
			["LFO 1", MK_LFO_KNOBS(1)],
			["LFO 2", MK_LFO_KNOBS(2)],
		],
		[
			["CH LV A", [1, 2, 3, 4].map((n) => [`CH ${n} LEVEL`, `band${n}`])],
			["CH LV B", [5, 6, 7, 8].map((n) => [`CH ${n} LEVEL`, `band${n}`])],
			["CH PAN A", [1, 2, 3, 4].map((n) => [`CH ${n} PAN`, `pan${n}`])],
			["CH PAN B", [5, 6, 7, 8].map((n) => [`CH ${n} PAN`, `pan${n}`])],
			...MK_SHARED_SECTIONS,
		],
	],
};
const MK_PERFORMANCE = [
	["CUTOFF", "cutoff"],
	["RESONANCE", "reso"],
	["EG ATTACK", "attack"],
	["EG RELEASE", "release"],
	["TEMPO", "tempo"],
];
const mkKind = () => (mk.program.mode === "vocoder" ? "vocoder" : "synth");
const mkChosenSection = (kind = mkKind()) => MK_SECTIONS[kind][mkFront.active - 1]?.[mkFront.dials[mkFront.active - 1]];
const isMkStepping = () => /^ARPEG/.test(mkChosenSection()?.[0] ?? "") && !mkFront.shift;

// MARK: the display's signs

/** A number as the display has it: at the right, the minus just before it. */
const mkDigits = (value) => String(value).padStart(3);
const MK_SIGNS = {
	mode: ["SYt", "Ucd"],
	layer: ["SGL", "LAY"],
	assign: ["mon", "PLY", "uni"],
	multi: ["SGL", "mLt"],
	wave1: ["SAw", "Squ", "tri", "Sin", "UoX", "dig", "noS", "Aud"],
	wave2: ["SAw", "Squ", "tri"],
	oscmod: ["oFF", "rng", "SYc", "r-S"],
	filter: ["24L", "12L", "bPF", "HPF"],
	lfo1wave: ["SAw", "Sq1", "tri", "S-H"],
	lfo2wave: ["SAw", "Sq2", "Sin", "S-H"],
	keysync: ["oFF", "tim", "Uoc"],
	source: ["FEG", "AEG", "LF1", "LF2", "UEL", "trC", "bnd", "mod"],
	dest: ["Ptc", "2tn", "1Ct", "noS", "Cut", "AmP", "PAn", "LF2"],
	hpfgate: ["diS", "EnA"],
	shift: ["  0", "  1", "  2", " -1", " -2"],
	modtype: ["FLg", "EnS", "PhS"],
	deltype: ["Str", "CrS", "L-r"],
	arptype: ["uP ", "dwn", "At1", "At2", "rdm", "trg"],
	target: ["bth", "t-1", "t-2"],
	position: ["PoS", "PrE"],
	clock: ["int", "EXt", "Aut"],
	onoff: ["oFF", "on "],
	dump: ["1Pg", "Prg", "gLb", "ALL"],
	preload: ["1Pg", "Prg", "gLb"],
	able: ["diS", "EnA"],
};
const mkPanSign = (value) => (value ? `${value < 0 ? "L" : "r"}${String(Math.abs(value)).padStart(2)}` : "Cnt");
const mkNoteSign = (value) => MK_NOTE_NAMES[value].replace("/", ".").replace(/^(\d)\.(\d)$/, "$1. $2");
/** A frequency of the equalizer: 40 to 900, then with a dot for the thousands. */
const mkHertzSign = (hertz) => (hertz < 1000 ? mkDigits(hertz) : (hertz / 1000).toFixed(hertz < 10_000 ? 2 : 1));
/** The number of a place as the display writes it. */
const mkPlaceSign = (place) => `${place < 64 ? "A" : "b"}.${((place % 64) >> 3) + 1}${(place % 8) + 1}`;

/**
 * What one knob turns: {min, max, value, sign(value), put(value), isOriginal}, or null where it does nothing. Knobs that stand
 * for a note length or a DWGS wave while the program wants that do so here too.
 */
function mkKnob(key) {
	const { program } = mk;
	const choice = (values, value, put, stored) => ({
		min: 0,
		max: values.length - 1,
		value,
		sign: (at) => values[at],
		put,
		isOriginal: (now) => now === stored,
	});
	const original = mkFront.original ?? program;
	if (key === "mode")
		return choice(
			MK_SIGNS.mode,
			+(program.mode === "vocoder"),
			(on) => changeMkMode(on ? "vocoder" : "single"),
			+(original.mode === "vocoder"),
		);
	if (key === "layer")
		return choice(
			MK_SIGNS.layer,
			+(program.mode === "layer"),
			(on) => changeMkMode(on ? "layer" : "single"),
			+(original.mode === "layer"),
		);
	if (key === "tempo")
		return {
			min: 20,
			max: 300,
			value: program.tempo,
			sign: mkDigits,
			put: (tempo) => setMkProgram({ ...mk.program, tempo }, "", { isDrawn: false }),
			isOriginal: (now) => now === original.tempo,
		};
	if (key.startsWith("global.")) return mkGlobalKnob(key.slice(7));
	const part = key.startsWith("all.") ? "all" : program.mode === "vocoder" ? "one" : mk.part;
	const own = program[part];
	if (key === "attack" || key === "release") {
		const names = (key === "attack" ? ["a1", "a2"] : ["r1", "r2"]).filter((name) => name in own);
		return {
			min: 0,
			max: 127,
			value: own[names.at(-1)],
			sign: mkDigits,
			put: (value) => {
				for (const name of names) putMk(part, name, value);
			},
			isOriginal: (now) => names.every((name) => now === original[part]?.[name]),
		};
	}
	let name = part === "all" ? key.slice(4) : key === "cutoff" && !("cutoff" in own) ? "fshift" : key;
	name = mkOtherKnob(own, program.all, name)?.[0] ?? name;
	if (name === "ctrl1" && own.wave1 === 5) return null;
	const table = part === "all" ? MK_COMMON : program.mode === "vocoder" ? MK_VOCODER : MK_TIMBRE;
	const { min, max } = table[name];
	const signs =
		name === "shift" || name === "hpfgate" || name === "filter" || name === "assign" || name === "multi"
			? MK_SIGNS[name]
			: /^(wave[12]|oscmod|lfo[12]wave|modtype|deltype|arptype|target)$/.test(name)
				? MK_SIGNS[name]
				: /^lfo[12]sync$/.test(name)
					? MK_SIGNS.keysync
					: /^(src\d|modsrc)$/.test(name)
						? MK_SIGNS.source
						: /^dst\d$/.test(name)
							? MK_SIGNS.dest
							: max === 1
								? MK_SIGNS.onoff
								: null;
	const sign = (value) => {
		if (signs) return signs[value];
		if (/^pan/.test(name)) return mkPanSign(value);
		if (/^lfo\dnote$/.test(name)) return mkNoteSign(value);
		if (name === "delnote") return mkNoteSign(14 - value);
		if (name === "res") return MK_STEPS[value].replace("/", ".").replace(/^1\.(\d)$/, "1. $1");
		if (name === "lofreq") return mkHertzSign(MK_LOW_EQ[value]);
		if (name === "hifreq") return mkHertzSign(MK_HIGH_EQ[value] * 1000);
		if (name === "sense" && value > 126) return "HLd";
		if (["dwgs", "range", "last"].includes(name)) return mkDigits(value + 1);
		// The minus shares the first sign with the one.
		return value === -100 ? "~00" : mkDigits(value);
	};
	return {
		min,
		max,
		value: own[name],
		sign,
		put: (value) => putMk(part, name, value),
		isOriginal: (now) => now === original[part]?.[name],
	};
}
/** Sets one parameter, of both timbres while they are edited as one. */
function putMk(part, key, value) {
	setMkValue(part, key, value);
	if (mkFront.isSynced && part !== "all" && mk.program.two) setMkValue(part === "one" ? "two" : "one", key, value);
}
function mkGlobalKnob(name) {
	const settings = mkGlobal();
	const knob = (min, max, value, sign, put) => ({ min, max, value, sign, put, isOriginal: () => true });
	const put = (value) => setMkGlobal({ [name]: value });
	if (name === "tune") return knob(4300, 4500, settings.tune, (value) => ((value - 4000) / 10).toFixed(1), put);
	if (name === "transpose") return knob(-12, 12, settings.transpose, mkDigits, put);
	if (name === "curve") return knob(0, 127, settings.curve, (value) => (value ? mkDigits(value) : "CrU"), put);
	if (name === "channel")
		return knob(
			0,
			15,
			mkSettings().channel,
			(value) => mkDigits(value + 1),
			(channel) => saveMk({ channel }),
		);
	if (name === "thru")
		// Forgotten when the page is, as on the instrument when it is switched off.
		return knob(
			0,
			1,
			mkFront.thru ? 1 : 0,
			(value) => MK_SIGNS.onoff[value],
			(value) => {
				mkFront.thru = !!value;
				followMkGlobal();
			},
		);
	const signs = { position: MK_SIGNS.position, local: MK_SIGNS.onoff, clock: MK_SIGNS.clock }[name];
	return knob(0, signs.length - 1, settings[name], (value) => signs[value], put);
}

function changeMkMode(mode) {
	if (mode === mk.program.mode) return;
	// A second timbre begins as the first one; a vocoder keeps what it has in common.
	setMkProgram({ ...mk.program, mode, two: mode === "layer" ? mk.program.one : null }, "");
}

// MARK: the functions of SHIFT (p. 59 to 63)

/**
 * By the key that opens them. `sign`: what the display says; `knobs`: what the five knobs choose; `isReady`: whether its key
 * blinks and carries it out; `run`.
 */
function mkShiftFunction({ number, choice, place }) {
	const isVocoder = mk.program.mode === "vocoder";
	const pickPlace = {
		min: 0,
		max: 127,
		value: place ?? mkFront.place,
		sign: mkPlaceSign,
		put: (value) => {
			mkFront.shift.place = value;
		},
	};
	const pick = (signs) => ({
		min: 0,
		max: signs.length - 1,
		value: choice ?? 0,
		sign: (value) => signs[value],
		put: (value) => {
			mkFront.shift.choice = value;
		},
	});
	const settings = mkGlobal();
	const error = () => showMk("Err");
	const refused = () => showMk("Pct");
	const channels = (name, value) =>
		setMkProgram(
			{
				...mk.program,
				one: {
					...mk.program.one,
					...Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`${name}${i + 1}`, value])),
				},
			},
			"",
		);
	switch (number) {
		case 1:
			if (isVocoder) return { sign: "inL", knobs: [], isReady: true, run: () => channels("band", 127) };
			return {
				sign: "CPt",
				knobs: [pickPlace],
				isReady: place !== null,
				run: () => {
					const { program } = mkStored(place);
					if (program.mode === "vocoder") return error();
					setMkProgram({ ...mk.program, [mk.part]: program.one }, "");
				},
			};
		case 2:
			if (isVocoder) return { sign: "inP", knobs: [], isReady: true, run: () => channels("pan", 0) };
			return {
				sign: "SwP",
				knobs: [],
				isReady: true,
				run: () => {
					const { one, two } = mk.program;
					if (!two) return error();
					setMkProgram({ ...mk.program, one: two, two: one }, "");
				},
			};
		case 3:
			return {
				sign: "ini",
				knobs: [],
				isReady: true,
				run: () => setMkProgram({ name: "INIT", mode: isVocoder ? "vocoder" : "single" }, ""),
			};
		case 4:
			return {
				sign: "FLt",
				knobs: [0, 1, 2, 3].map((i) => ({
					min: 0,
					max: 1,
					value: settings.filter[i],
					sign: (value) => MK_SIGNS.able[value],
					put: (value) => setMkGlobal({ filter: mkGlobal().filter.with(i, value) }),
				})),
				run: () => {},
			};
		case 5:
			return {
				sign: "C.Cg",
				knobs: (mkChosenSection()?.[1] ?? []).map((knob) => knob && mkAssignKnob(knob[1])),
				run: () => {},
			};
		case 6:
			return {
				sign: "dmP",
				knobs: [pick(MK_SIGNS.dump)],
				isReady: choice !== null,
				run: () => dumpMk(choice),
			};
		case 7:
			return {
				sign: "PLd",
				knobs: [pick(MK_SIGNS.preload), choice === 0 ? pickPlace : null],
				isReady: choice > 0 || (choice === 0 && place !== null),
				run: () => (settings.protect ? refused() : preloadMk(choice, place)),
			};
		default:
			return {
				sign: "wtP",
				knobs: [
					{
						min: 0,
						max: 1,
						value: settings.protect,
						sign: (value) => MK_SIGNS.onoff[value],
						put: (protect) => setMkGlobal({ protect }),
					},
				],
				run: () => {},
			};
	}
}
/** The control changes for the timbre in hand and for the LFOs' start, which no parameter has: 95 and 90 as shipped. */
const MK_OWN_CC = { timbre: 95, sync: 90 };
function mkOwnCc(name) {
	const number = mkGlobal().cc[`midi.${name}`] ?? MK_OWN_CC[name];
	return number < 0 ? undefined : number;
}
/** The number of the control change that moves a parameter: 0 to 95, or -1 for none. */
function mkAssignKnob(key) {
	const own = { "global.channel": "timbre", "global.local": "sync" }[key];
	if (own)
		return {
			min: -1,
			max: 95,
			value: mkOwnCc(own) ?? -1,
			sign: (value) => (value < 0 ? "oFF" : `C.${String(value).padStart(2, "0")}`),
			put: (value) => setMkGlobal({ cc: { ...mkGlobal().cc, [`midi.${own}`]: value } }),
		};
	const name = key.replace(/^all\./, "");
	const part = key.startsWith("all.") ? "all" : "one";
	const table = part === "all" ? MK_COMMON : mk.program.mode === "vocoder" ? MK_VOCODER : MK_TIMBRE;
	if (table[name]?.cc === undefined) return null;
	return {
		min: -1,
		max: 95,
		value: mkCcOf(part, name, table[name]) ?? -1,
		sign: (value) => (value < 0 ? "oFF" : `C.${String(value).padStart(2, "0")}`),
		put: (value) => setMkGlobal({ cc: { ...mkGlobal().cc, [`${part}.${name}`]: value } }),
	};
}
/**
 * Sends the program in hand to a real one. The other three, all programs, the settings of the whole instrument and both, go
 * into a file instead: the instrument would write them over its own at once, without asking.
 */
function dumpMk(choice) {
	if (choice) {
		const [name, kind, bytes] = [
			null,
			["synth 128", 0x4c, mkBankBytes()],
			["synth global", 0x51, mkGlobalBytes()],
			["synth all", 0x50, Uint8Array.from([...mkBankBytes(), ...mkGlobalBytes()])],
		][choice];
		const message = [0xf0, 0x42, 0x30 | mkSettings().channel, 0x58, kind, ...mkToMidi(bytes), 0xf7];
		pi.save(`${name}.syx`, new Blob([Uint8Array.from(message)], { type: "application/octet-stream" }));
		return;
	}
	if (!isMkDumpShut() && !sendMk(mkDumpOf(mk.program, mkSettings().channel)))
		showToast("実機の microKORG が見つかりません。「実機とつなぐ」で、MIDI の出口を選んでください。", true);
}
function mkBankBytes(changes = {}) {
	const bytes = new Uint8Array(128 * MK_PROGRAM_BYTES);
	for (let place = 0; place < 128; place++)
		bytes.set(mkBytesOf(changes[place] ?? mkStored(place).program), place * MK_PROGRAM_BYTES);
	return bytes;
}
/** The knobs in the order of the instrument's list of their control changes (table T-9 of its MIDI implementation). */
const MK_CC_ORDER = [
	...["porta", "wave1", "ctrl1", "ctrl2", "wave2", "oscmod", "semi2", "tune2", "level1", "level2", "noise", "filter"],
	...[
		"cutoff",
		"reso",
		"eg1int",
		"track",
		"level",
		"pan",
		null,
		"dist",
		"a1",
		"d1",
		"s1",
		"r1",
		"a2",
		"d2",
		"s2",
		"r2",
	],
	...["lfo1wave", "lfo1freq", "lfo2wave", "lfo2freq", "int1", "int2", "int3", "int4", null],
	...["all.modspeed", "all.moddepth", "all.deltime", "all.deldepth", null],
];
/** The settings of the whole instrument as its 200 bytes (table 6). */
function mkGlobalBytes() {
	const { tune, transpose, position, curve, local, protect, clock, filter } = mkGlobal();
	const [programs, controls, bend, dumps] = filter;
	const bytes = new Uint8Array(200);
	bytes[0] = tune - 4400;
	bytes[1] = transpose;
	bytes[2] = position;
	bytes[3] = curve || 127;
	bytes[4] = curve ? 8 : 2;
	bytes[5] = (local << 2) | protect;
	bytes[8] = clock;
	bytes[9] = mkSettings().channel;
	bytes[10] = mkOwnCc("sync") ?? -1;
	bytes[11] = mkOwnCc("timbre") ?? -1;
	bytes[15] = 3;
	bytes[16] = dumps << 7;
	bytes[17] = (bend << 6) | (controls << 2) | programs;
	for (const [i, key] of MK_CC_ORDER.entries()) {
		const part = key?.startsWith("all.") ? "all" : "one";
		const name = key?.replace("all.", "");
		bytes[18 + i] = key ? (mkCcOf(part, name, (part === "all" ? MK_COMMON : MK_TIMBRE)[name]) ?? -1) : -1;
	}
	for (let i = 0; i < 128; i++) bytes[72 + i] = i;
	return bytes;
}
async function preloadMk(choice, place) {
	const { unit = "" } = mkSettings();
	if (choice === 2) await saveMk({ global: undefined });
	else if (choice === 1) await saveMk({ unit: "" });
	else await storeMk({ [place]: cleanMkProgram(MK_PROGRAMS[mkProgramAt(place)]) });
	followMkGlobal();
	if (choice !== 2) {
		goToMkPlace(choice ? mkFront.place : place);
		if (unit)
			showToast("この音を、スタジオに入っている音に戻しました。", false, [
				"元に戻す",
				() => saveMk({ unit }).then(() => goToMkPlace(mkFront.place)),
			]);
	}
}

// MARK: keys

/** Leaves every state that waits for something, as the lit SHIFT key does. */
function leaveMkFront() {
	Object.assign(mkFront, { isShift: false, shift: null, write: null, fine: null });
	stopMkDemo();
}
function pressMkShift() {
	const waits = mkFront.isShift || mkFront.shift || mkFront.write !== null || mkFront.fine || mkFront.demo;
	leaveMkFront();
	mkFront.isShift = !waits;
	renderMk();
}
function pressMkNumber(i) {
	if (mkFront.demo) startMkDemo(i % MK_DEMOS.length);
	else if (mkFront.shift) {
		const { run, isReady } = mkShiftFunction(mkFront.shift);
		if (mkFront.shift.number !== i + 1) return;
		const isSetting = [4, 5, 8].includes(i + 1);
		if (!isSetting && !isReady) {
			showMk("---");
			return;
		}
		mkFront.shift = null;
		run();
	} else if (mkFront.isShift) {
		mkFront.isShift = false;
		mkFront.shift = { number: i + 1, choice: null, place: null };
		mkFront.shown = null;
	} else if (mkFront.write !== null) {
		if (mkFront.write !== "global") mkFront.write = (mkFront.write & ~7) | i;
	} else if (isMkStepping()) {
		if (i <= mk.program.all.last) setMkValue("all", "steps", mk.program.all.steps ^ (1 << i));
	} else {
		goToMkPlace((mkFront.place & ~7) | i);
		return;
	}
	renderMk();
}
function pressMkSide() {
	if (mkFront.isShift) {
		// Chooses between the two dials; out of "Performance Edit" too.
		mkFront.isShift = false;
		mkFront.active = mkFront.active === 1 ? 2 : 1;
		renderMk();
	} else if (typeof mkFront.write === "number") {
		mkFront.write ^= 64;
		renderMk();
	} else if (mkFront.write === null && !mkFront.shift) goToMkPlace(mkFront.place ^ 64);
}
function turnMkBank(bank) {
	const set = (place) => (place & ~56) | (bank << 3);
	if (typeof mkFront.write === "number") {
		mkFront.write = set(mkFront.write);
		renderMk();
	} else if (mkFront.write === null && !mkFront.shift) goToMkPlace(set(mkFront.place));
}
function turnMkDial(dial, place) {
	mkFront.dials[dial] = place;
	mkFront.active = dial + 1;
	mkFront.shown = null;
	mkFront.knob = null;
	if (mkFront.shift?.number !== 5) mkFront.shift = null;
	mkFront.fine = null;
	renderMk();
}
async function pressMkWrite() {
	if (mkFront.shift || mkFront.demo) return;
	if (mkGlobal().protect) {
		showMk("Pct");
		return;
	}
	const isGlobal = /^(GLOBAL|MIDI)$/.test(mkChosenSection()?.[0] ?? "");
	if (mkFront.write === null) mkFront.write = isGlobal ? "global" : mkFront.place;
	else {
		const place = mkFront.write;
		leaveMkFront();
		// The settings of the whole instrument are kept as they are turned; only the programs wait for this.
		if (place !== "global") {
			const program = cleanMkProgram(mk.program);
			await storeMk({ [place]: program });
			mkFront.place = place;
			setMkProgram(program, `unit:${place + 1}`, { isDrawn: false });
		}
		showMk("wrt");
	}
	renderMk();
}
function pressMkOctave(by) {
	const { fine } = mkFront;
	if (mkFront.demo) startMkDemo(mod(mkFront.demo.index + by, MK_DEMOS.length));
	else if (mkFront.isShift) {
		mkFront.isShift = false;
		const knob = mkFront.knob !== null && mkKnobs()[mkFront.knob];
		if (knob) mkFront.fine = { knob: mkFront.knob, from: mkFront.before ?? knob.value, by: 0, at: 0 };
		else showMk("---");
	} else if (fine) {
		const knob = mkKnobs()[fine.knob];
		const time = performance.now();
		// Both keys at once bring back what the value was when its knob was first turned; a mouse presses them in turn.
		const isBoth = fine.by === -by && time - fine.at < 250;
		Object.assign(fine, { by: isBoth ? 0 : by, at: time });
		if (knob) turnMkKnob(fine.knob, isBoth ? fine.from : clamp(knob.value + by, knob.min, knob.max));
	} else {
		releaseMkKeys();
		shiftMkOctave(by);
	}
	renderMk();
}
/** Chooses the timbre in hand, or lets go of what binds both; for a vocoder it holds the voice as it is. */
function pressMkTimbre() {
	const { program } = mk;
	if (program.mode === "vocoder") {
		holdMkVoice(program.one.sense < 127);
		return;
	}
	const synth = mkPlayer().synth;
	const other = mk.part === "one" ? "two" : "one";
	if (mkFront.isShift && program.mode === "layer") {
		// The first press leaves only this timbre, each further one only the other.
		if (synth.solo !== null) mk.part = other;
		synth.allOff();
		synth.solo = mk.part === "one" ? 0 : 1;
	} else if (synth.solo !== null) synth.solo = null;
	else if (mkFront.isSynced) {
		mkFront.isSynced = false;
		mk.part = "one";
	} else if (program.mode === "layer") mk.part = other;
	const number = mkOwnCc("timbre");
	if (mkSettings().live && mkGlobal().filter[1] && number !== undefined && program.mode === "layer")
		sendMk([0xb0 | mkSettings().channel, number, mk.part === "one" ? 0 : 127]);
	mkFront.isShift = false;
	renderMk();
}
function pressMkArp() {
	if (mkFront.isShift) {
		mkFront.isShift = false;
		startMkDemo(0);
	} else setMkValue("all", "arp", mk.program.all.arp ? 0 : 1);
	renderMk();
}

// MARK: knobs

/** What the five knobs turn now. */
function mkKnobs() {
	if (mkFront.shift) {
		const { knobs } = mkShiftFunction(mkFront.shift);
		return Array.from({ length: 5 }, (_, i) => knobs[i] ?? null);
	}
	const list = mkFront.active ? mkChosenSection()[1] : MK_PERFORMANCE;
	return Array.from({ length: 5 }, (_, i) => (list[i] ? mkKnob(list[i][1]) : null));
}
function turnMkKnob(i, value) {
	const { mode } = mk.program;
	const wave = mk.program[mk.part]?.wave1;
	const knob = mkKnobs()[i];
	if (!knob) {
		showMk("---");
		return;
	}
	if (mkFront.knob !== i) mkFront.before = knob.value;
	knob.put(value);
	mkFront.knob = i;
	showMk(knob.sign(value), knob.isOriginal?.(value) ?? false);
	// Another set of knobs, or another wave, wants the panel anew; else only its lamps change.
	const isOther = mode !== mk.program.mode || wave !== mk.program[mk.part]?.wave1;
	if (isOther || mkFront.shift || mkFront.active === 2) renderMk();
}
/** Shows three signs for a while; then the program's number comes back. */
function showMk(sign, isOriginal = false) {
	mkFront.shown = { sign, isOriginal };
	clearTimeout(mkFront.timer);
	mkFront.timer = setTimeout(() => {
		mkFront.shown = null;
		paintMkFront();
	}, 2500);
	paintMkFront();
}
/** {sign, blinks}: what the display says. */
function mkDisplay() {
	const { shown, write, shift, demo } = mkFront;
	if (shown) return { sign: shown.sign };
	if (demo) return { sign: `d. ${demo.index + 1}` };
	if (write !== null) return { sign: write === "global" ? "gLb" : mkPlaceSign(write), blinks: true };
	if (shift) return { sign: mkShiftFunction(shift).sign };
	return { sign: mkPlaceSign(mkFront.place) };
}

// MARK: demo songs

/**
 * This studio's own, for the demo of SHIFT and the arpeggiator's key: {tempo, beats, program, notes: [beat, beats, midi,
 * strength]}.
 */
const MK_DEMOS = [
	{
		tempo: 76,
		beats: 16,
		program: 14, // An off-beat organ over its own bass notes.
		notes: [0, 4, 8, 12].flatMap((bar, i) => {
			const [root, chord] = [
				[45, [57, 60, 64]],
				[45, [57, 60, 64]],
				[41, [57, 60, 65]],
				[43, [55, 59, 62]],
			][i];
			return [
				[bar, 0.6, root, 110],
				[bar + 2.5, 0.4, root, 100],
				...[1, 3].flatMap((beat) => chord.map((note) => [bar + beat - 0.5, 0.2, note, 88])),
			];
		}),
	},
	{
		tempo: 92,
		beats: 16,
		program: 17,
		notes: [
			[0, 7.5, 57, 90],
			[0, 7.5, 64, 80],
			[0, 7.5, 72, 80],
			[8, 3.6, 53, 90],
			[8, 3.6, 65, 80],
			[8, 3.6, 69, 80],
			[12, 3.8, 55, 90],
			[12, 3.8, 62, 80],
			[12, 3.8, 71, 80],
		],
	},
	{
		tempo: 138,
		beats: 16,
		program: 3,
		notes: [
			[0, 7.8, 45, 100],
			[8, 3.8, 41, 100],
			[12, 3.8, 43, 100],
		],
	},
	{
		tempo: 84,
		beats: 16,
		program: 9,
		notes: [
			[0, 1.4, 38, 110],
			[1.5, 0.4, 38, 90],
			[2.5, 0.4, 41, 96],
			[3, 0.9, 43, 100],
			[4, 1.4, 38, 110],
			[6.5, 0.4, 45, 96],
			[7, 0.9, 43, 100],
			[8, 1.4, 34, 110],
			[9.5, 0.4, 34, 90],
			[10.5, 0.4, 41, 96],
			[11, 0.9, 38, 100],
			[12, 1.4, 36, 110],
			[14, 0.4, 36, 96],
			[15, 0.8, 37, 100],
		],
	},
];
function startMkDemo(index) {
	const player = mkPlayer();
	mkFront.demo ??= { program: mk.program, from: mk.from };
	const demo = MK_DEMOS[index];
	Object.assign(mkFront.demo, { index, beat: 0, at: now() + 0.08 });
	player.synth.allOff();
	player.synth.solo = null;
	player.synth.setProgram(cleanMkProgram({ ...MK_PROGRAMS[demo.program], tempo: demo.tempo }));
	clearInterval(mkFront.demo.timer);
	mkFront.demo.timer = setInterval(() => {
		const { at, beat } = mkFront.demo;
		const until = ((now() - at) * demo.tempo) / 60;
		if (until <= beat) return;
		// A loop: what falls between the last look and this one.
		const passes = (time) => Math.floor((until - time) / demo.beats) > Math.floor((beat - time) / demo.beats);
		for (const [start, beats, note] of demo.notes)
			if (passes((start + beats) % demo.beats) && until > beats) player.synth.noteOff(note);
		for (const [start, , note, strength] of demo.notes) if (passes(start)) player.synth.noteOn(note, strength);
		mkFront.demo.beat = until;
		lastActiveAt = performance.now();
	}, 15);
}
function stopMkDemo() {
	const { demo } = mkFront;
	if (!demo) return;
	clearInterval(demo.timer);
	mkFront.demo = null;
	mk.player?.synth.allOff();
	mk.player?.synth.setProgram(mk.program);
}

// MARK: MIDI clock

const mkClock = { ticks: [], tempo: 0, heard: 0 };
/** A program at the tempo of the clock that comes in, while one does. */
const mkInTempo = (program) =>
	mkGlobal().clock && Date.now() - mkClock.heard < 700 ? { ...program, tempo: mkClock.tempo } : program;
/** Follows a clock that comes in, 24 ticks to a beat, where the instrument is told to: "external", or "auto" while one runs. */
function hearMkClock(at) {
	const { ticks } = mkClock;
	if (ticks.length && at - ticks.at(-1) > 500) ticks.length = 0;
	ticks.push(at);
	if (ticks.length > 49) ticks.shift();
	if (ticks.length < 13 || !mkGlobal().clock || !mk.player) return;
	const tempo = clamp((60_000 * (ticks.length - 1)) / (24 * (ticks.at(-1) - ticks[0])), 20, 300);
	mkClock.heard = Date.now();
	if (Math.abs(tempo - mkClock.tempo) < 0.3) return;
	mkClock.tempo = tempo;
	const { synth } = mk.player;
	synth.setProgram({ ...synth.program, tempo });
}
