// The sound of a Casiotone MT-40 (1981), made anew: its 22 tones, its bass, its five drums and its six rhythms.
//
// The rhythms and the drums' and the bass's measures are taken from recordings of a real one (see `mt40-tones.js`), and agree
// with what is written of it: the drums' decay times and the filters' 1.1 and 1.4 kHz with its service manual (as quoted at
// weltenschule.de/TableHooters), the pops rhythm with the tables in Casio's patent US 4561338, but for one stroke more.
// None of those recordings is in here. "Rock" is the pattern Hiroko Okuda wrote.
//
// Not measured, as no recording shows it: how long a tone rings with the sustain switch on, and the vibrato.

const MT40_NAMES = [
	"electric piano",
	"banjo",
	"guitar",
	"harpsichord",
	"xylophone",
	"celesta",
	"glockenspiel",
	"organ",
	"accordion",
	"pipe organ",
	"oriental pipe",
	"brass",
	"cello",
	"synthe fuzz",
	"violin",
	"trumpet",
	"funny fuzz",
	"st. ensemble",
	"clarinet",
	"flute",
	"recorder",
	"folk flute",
];
/** The keys: 37 for the melody, 15 buttons for the bass. */
const MT40_KEYS = [48, 84];
const MT40_BASS_KEYS = [36, 50];
/**
 * How many cents its keys lie from equal temperament, [key, cents], beside its highest G: its two chips divide their clocks
 * by whole numbers. Measured on the keys C and G, and on five of the bass; between them it is drawn straight.
 */
const MT40_CENTS = [
	[36, -6.4],
	[43, -3.9],
	[48, -5.4],
	[55, -2.5],
	[60, -3.5],
	[67, 0],
	[72, -0.4],
	[79, 0],
];
const MT40_BASS_CENTS = [
	[36, -8.8],
	[40, -7.7],
	[43, -4.6],
	[46, -4.6],
	[50, -8.7],
];
function mt40Detune(table, midi) {
	if (midi <= table[0][0]) return table[0][1];
	const next = table.findIndex(([key]) => key >= midi);
	if (next < 0) return table.at(-1)[1];
	const [[from, low], [to, high]] = [table[next - 1], table[next]];
	return low + ((high - low) * (midi - from)) / (to - from);
}
/** The pitch a key sounds at, in the tuning whose A is `hertz` at that key. A tone an octave down is the key's below. */
const mt40Hertz = (tone, midi, hertz) =>
	tone
		? hertz * 2 ** (tone.o + mt40Detune(MT40_CENTS, midi + Math.min(0, tone.o) * 12) / 1200)
		: hertz * 2 ** (mt40Detune(MT40_BASS_CENTS, midi) / 1200);
/** Its loudest tone would fill the range by itself: turned down to lie among the studio's other instruments. */
const MT40_LEVEL = 0.45;
const MT40_RELEASE = 0.03;
const MT40_SUSTAIN = 0.9;
const MT40_VIBRATO = { cents: 14, hertz: 6 };

/** Sounds of melody clips: "mt40-1" to "mt40-22", the bass as a hand plays it and as the rhythms do, the drums by GM notes. */
const isMt40Sound = (sound) => /^mt40-/.test(sound ?? "");
const mt40ToneOf = (sound) => MT40_TONES[Number(sound.slice(5)) - 1] ?? null;
const MT40_DRUM_NOTES = { kick: 36, snare: 38, hat: 42, cymbal: 49, clave: 75 };
const MT40_DRUM_OF = Object.fromEntries(Object.entries(MT40_DRUM_NOTES).map(([kind, note]) => [note, kind]));

// MARK: rhythms

/**
 * Two bars each. `div`: steps to a beat, `beats` to a bar. Drums: a letter for each step. `bass`: [step, semitones above the
 * key]; `short`: its notes die away twice as fast.
 */
const MT40_RHYTHMS = {
	waltz: {
		beats: 3,
		div: 2,
		kick: "x.....x.....",
		snare: "..x.x...xxx.",
		cymbal: "....x.....x.",
		bass: [
			[0, 0],
			[4, 7],
			[6, 4],
			[10, 7],
		],
		bpm: 120,
	},
	samba: {
		beats: 4,
		div: 2,
		kick: "x..xx..xx..xx..x",
		snare: "x..xx..x.x.xx..x",
		hat: ".xx..xx.x.x..xx.",
		clave: "x.x.xx.x.x.xxx..",
		bass: [
			[0, 0],
			[3, 4],
			[6, 7],
			[7, 7],
			[8, 0],
			[11, 4],
			[14, 7],
			[15, 7],
		],
		bpm: 110,
	},
	swing: {
		beats: 4,
		div: 3,
		kick: "x.....x.....x.....x.....",
		snare: "...x.....x.....x.....x..",
		hat: "...................xx.xx",
		cymbal: "x..x.xx..x.xx..x.xx.....",
		bass: [
			[0, 0],
			[3, 4],
			[6, 5],
			[9, 4],
			[12, 7],
			[14, 7],
			[15, 5],
			[17, 5],
			[18, 4],
			[20, 4],
			[21, 2],
			[23, 2],
		],
		bpm: 130,
	},
	"slow rock": {
		beats: 4,
		div: 3,
		kick: "x....xx....xx....xx.x.x.",
		snare: "...x.....x.....x.....x..",
		hat: "xxx.xxxxx.xxxxx.xxxxx.xx",
		bass: [
			[0, 0],
			[5, 4],
			[6, 7],
			[9, 3],
			[10, 4],
			[11, 7],
			[12, 0],
			[15, 7],
			[16, 6],
			[17, 5],
			[18, 4],
			[21, -5],
			[22, -3],
			[23, -1],
		],
		short: true,
		bpm: 72,
	},
	pops: {
		beats: 4,
		div: 2,
		kick: "x..xx...xx.xx...",
		snare: "..xx..x...xx..x.",
		hat: "xx.xxx.xxx.xxx.x",
		bass: [
			[0, 0],
			[3, 0],
			[4, 7],
			[7, 7],
			[8, 0],
			[10, -5],
			[12, -3],
			[14, -1],
		],
		bpm: 110,
	},
	rock: {
		beats: 4,
		div: 4,
		kick: "x.....x.x.......x.....x.x.......",
		snare: "....x.......x.......x.......x...",
		hat: "x.x...x.x.x.....x.x...x.x.x.....",
		cymbal: "..............x...............x.",
		bass: [0, 16].flatMap((bar) => [
			...[0, 4, 8].flatMap((at) => [-1, 0, 0, 0].map((semis, i) => [bar + at + i, semis])),
			[bar + 12, 5],
			[bar + 14, 4],
		]),
		short: true,
		bpm: 88,
	},
};
const MT40_DRUMS = Object.keys(MT40_DRUM_NOTES);
const mt40Steps = ({ beats, div }) => beats * div * 2;

/** What sounds at `step` of a rhythm (0 to the end of its two bars): the drums, and the bass's semitones or null. */
function mt40Step(rhythm, step) {
	return {
		drums: MT40_DRUMS.filter((kind) => rhythm[kind]?.[step] === "x"),
		bass: rhythm.bass.find(([at]) => at === step)?.[1] ?? null,
	};
}

/** A rhythm as notes of two melody clips, [start, length, midi, velocity] in sixteenths: its drums, and its bass on `root`. */
function mt40Notes(name, root) {
	const rhythm = MT40_RHYTHMS[name];
	const size = 4 / rhythm.div;
	const drums = [];
	const bass = [];
	for (let step = 0; step < mt40Steps(rhythm); step++) {
		const { drums: struck, bass: semis } = mt40Step(rhythm, step);
		for (const kind of struck) drums.push([step * size, size, MT40_DRUM_NOTES[kind], 100]);
		if (semis !== null) bass.push([step * size, size, root + semis, 100]);
	}
	return { drums, bass, steps: rhythm.beats * 8 };
}

// MARK: waves

/** How the tone's fixed filter passes a frequency, as a complex number: 1.4 kHz, or the duller one of 1.1 kHz. */
function mt40Filter(hertz, lo) {
	const pole = ([re, im], corner) => {
		const x = hertz / corner;
		const size = 1 + x * x;
		return [(re + im * x) / size, (im - re * x) / size];
	};
	// What two poles leave over against the recordings: a few tenths of a decibel at the top.
	const rest = (hertz / 2500) ** 2 / (1 + (hertz / 2500) ** 2);
	if (!lo) return pole(pole([1 - 0.07 * rest, 0], 1400), 8000);
	const x = hertz / 1120;
	const re = 1 - x * x;
	const im = x / 0.8;
	const size = re * re + im * im;
	return pole([(re / size) * (1 + 0.05 * rest), (-im / size) * (1 + 0.05 * rest)], 3000);
}

/** The partials of one of a tone's waves at `hertz`, filtered: cosines and sines, from the first on. */
function mt40Partials(tone, layer, hertz, rate = SAMPLE_RATE) {
	const wave = tone.w[layer];
	const half = wave.length / 2;
	const count = Math.min(half, Math.floor((rate * 0.45) / hertz));
	const cosines = new Float32Array(count + 1);
	const sines = new Float32Array(count + 1);
	const size = tone.v[layer] / 2047;
	for (let i = 0; i < count; i++) {
		const [re, im] = mt40Filter(hertz * (i + 1), tone.lo);
		const [a, b] = [wave[i] * size, wave[half + i] * size];
		cosines[i + 1] = a * re - b * im;
		sines[i + 1] = -(a * im + b * re);
	}
	return { cosines, sines };
}

/**
 * What its converter leaves: partials that don't fade with the note, 60 dB below its beginning, and are heard as a grain at
 * its end. By tone, where the note has none of its own there: [partial, level in dB].
 */
const MT40_GRAIN = {
	4: [
		[2, -57],
		[4, -72],
		[6, -70],
		[8, -74],
	],
	5: [
		[2, -62],
		[4, -65],
		[6, -79],
		[8, -76],
	],
	6: [
		[2, -58],
		[4, -74],
		[6, -71],
		[8, -75],
	],
	16: [
		[4, -59],
		[8, -69],
	],
};
function mt40GrainPartials(grain, hertz, rate = SAMPLE_RATE) {
	const sines = new Float32Array(grain.at(-1)[0] + 1);
	for (const [n, db] of grain) if (n * hertz < rate * 0.45) sines[n] = 10 ** (db / 20);
	return { cosines: new Float32Array(sines.length), sines };
}
/** The grain ends with the note: below a tenth of its level it goes too. */
const mt40GrainLevel = (level) => Math.min(1, Math.abs(level) * 10);

/** The bass: a square wave through a filter of 600 Hz. Its program is 31 microseconds late at one of the two edges. */
function mt40BassPartials(hertz) {
	const cosines = new Float32Array(24);
	const sines = new Float32Array(24);
	const width = 0.5 + hertz * 31e-6;
	for (let n = 1; n < 24; n++) {
		const x = (n * hertz) / 600;
		const [re, im] = [1 - x * x, x / 0.75];
		const size = (0.493 / n / (re * re + im * im)) * MT40_LEVEL * 1.6;
		// The partials of a pulse from its middle: the odd ones of a square, and faint even ones.
		const wave = Math.sin(Math.PI * n * width);
		const [toSine, toCosine] = n % 2 ? [Math.abs(wave), 0] : [0, wave];
		sines[n] = (re * toSine + im * toCosine) * size;
		cosines[n] = (re * toCosine - im * toSine) * size;
	}
	return { cosines, sines };
}

const MT40_TABLE = 2048;
function mt40Table({ cosines, sines }) {
	const table = new Float32Array(MT40_TABLE + 1);
	for (let n = 1; n < cosines.length; n++) {
		if (!cosines[n] && !sines[n]) continue;
		// Turned step by step: a sine and a cosine for every sample would take far longer.
		const [turnRe, turnIm] = [Math.cos((2 * Math.PI * n) / MT40_TABLE), Math.sin((2 * Math.PI * n) / MT40_TABLE)];
		let [re, im] = [1, 0];
		for (let i = 0; i < MT40_TABLE; i++) {
			table[i] += cosines[n] * re + sines[n] * im;
			[re, im] = [re * turnRe - im * turnIm, re * turnIm + im * turnRe];
		}
	}
	table[MT40_TABLE] = table[0];
	return table;
}

/** A level at `seconds` between the measured ones. */
function mt40LevelAt({ t, e }, layer, seconds) {
	const ms = seconds * 1000;
	const levels = e[layer];
	if (ms >= t.at(-1)) return levels.at(-1) / 1000;
	let i = 1;
	while (t[i] < ms) i++;
	return (levels[i - 1] + ((levels[i] - levels[i - 1]) * (ms - t[i - 1])) / (t[i] - t[i - 1])) / 1000;
}

/** How the bass dies away: a capacitor's discharge that ends where a diode shuts. 1 at the start, 0 at the end. */
const MT40_BASS_FLOOR = 0.093;
const mt40BassFade = (seconds, short) =>
	Math.max(0, Math.exp(-seconds / (short ? 0.125 : 0.25)) - MT40_BASS_FLOOR) / (1 - MT40_BASS_FLOOR);
const mt40BassLength = (short) => -Math.log(MT40_BASS_FLOOR) * (short ? 0.125 : 0.25);
/** A rhythm's bass is weaker from the start than a held one. */
const MT40_BASS_STRUCK = 0.61;

// MARK: drums

const MT40_DRUM_SECONDS = { kick: 0.13, snare: 0.24, hat: 0.075, cymbal: 0.42, clave: 0.05 };
/** The noise of the hats and the snare: its level in dB by ms. */
const MT40_NOISES = {
	hat: [
		[0, -34],
		[12, -36],
		[20, -38],
		[40, -49],
		[56, -66],
		[70, -80],
	],
	cymbal: [
		[0, -33],
		[12, -34],
		[28, -39],
		[60, -49],
		[120, -53],
		[170, -58],
		[240, -63],
		[400, -80],
	],
	// The clave lets some of the hats' noise through.
	clave: [
		[0, -57],
		[12, -61],
		[24, -65],
		[48, -78],
	],
	snare: [
		[0, -34],
		[32, -39],
		[80, -48],
		[120, -56],
		[170, -69],
		[220, -80],
	],
};

/** One stroke. The same each time, as it is made from a fixed noise. */
function mt40Drum(kind) {
	const length = Math.round(MT40_DRUM_SECONDS[kind] * SAMPLE_RATE);
	const samples = new Float32Array(length);
	/** A tuned circuit struck at `from`: rings at `hertz` and fades by `fade` seconds. */
	const ring = (from, hertz, fade, sine, cosine, soft = 0.0004) => {
		for (let i = Math.ceil(from * SAMPLE_RATE); i < length; i++) {
			const t = i / SAMPLE_RATE - from;
			const turn = 2 * Math.PI * hertz * t;
			// Nothing in the instrument jumps: without the soft start there would be a click.
			const start = Math.sin((Math.PI / 2) * Math.min(1, t / soft)) ** 2;
			samples[i] += start * Math.exp(-t / fade) * (sine * Math.sin(turn) + cosine * Math.cos(turn));
		}
	};
	if (kind === "kick") ring(0, 99, 0.0175, 0.127, -0.663, 0.001);
	else if (kind === "clave") ring(0, 1610, 0.0044, -0.645, -0.199, 0.0002);
	else if (kind === "snare") {
		// The pulse that strikes it has two edges, 9.5 ms apart, and each is heard.
		ring(0, 248, 0.00325, 0.611, -0.352);
		ring(0, 305, 0.00546, -0.229, -0.224);
		ring(0.00947, 248, 0.00325, 0.225, -0.356);
		ring(0.00947, 305, 0.00546, 0.61, 0.728);
	}
	const levels = MT40_NOISES[kind];
	if (levels) {
		// A fixed noise, brighter than 3 kHz for the snare and 6 kHz for the hats.
		const corner = Math.exp((-2 * Math.PI * (kind === "snare" ? 1800 : 7500)) / SAMPLE_RATE);
		const gain = kind === "snare" ? 2.6 : 10;
		let seed = 22_222;
		let [last, high, lastHigh, higher] = [0, 0, 0, 0];
		let next = 1;
		for (let i = 0; i < length; i++) {
			seed = (Math.imul(seed, 196_314_165) + 907_633_515) | 0;
			const noise = seed / 2 ** 31;
			high = corner * (high + noise - last);
			last = noise;
			higher = corner * (higher + high - lastHigh);
			lastHigh = high;
			const ms = (i / SAMPLE_RATE) * 1000;
			while (next < levels.length - 1 && levels[next][0] < ms) next++;
			const [[t0, db0], [t1, db1]] = [levels[next - 1], levels[next]];
			const db = db0 + (db1 - db0) * Math.min(1, (ms - t0) / (t1 - t0));
			samples[i] += higher * gain * 10 ** (db / 20);
		}
	}
	for (let i = 0; i < length; i++) samples[i] *= MT40_LEVEL * 1.6 * Math.min(1, (length - i) / 100);
	return samples;
}

// MARK: notes

/** A note of any of its sounds as samples: `seconds` held, and what rings on after it. */
function mt40Sound(sound, midi, seconds, hertz = noteFrequency(midi)) {
	if (sound === "mt40-drums") return MT40_DRUM_OF[midi] ? mt40Drum(MT40_DRUM_OF[midi]) : new Float32Array(1);
	const isBass = sound.startsWith("mt40-bass");
	const short = sound === "mt40-bass-short";
	const tone = isBass ? null : (mt40ToneOf(sound) ?? MT40_TONES[0]);
	const pitch = mt40Hertz(tone, midi, hertz);
	const grain = MT40_GRAIN[MT40_TONES.indexOf(tone)];
	const rings = isBass ? mt40BassLength(short) : MT40_RELEASE;
	const struck = isBass && sound !== "mt40-bass";
	const samples = new Float32Array(Math.ceil((struck ? rings : seconds + rings) * SAMPLE_RATE));
	const layers = tone
		? tone.w.map((_, layer) => mt40Table(mt40Partials(tone, layer, pitch)))
		: [mt40Table(mt40BassPartials(pitch))];
	if (grain) layers.push(mt40Table(mt40GrainPartials(grain, pitch)));
	const stepOfTable = (pitch / SAMPLE_RATE) * MT40_TABLE;
	const levelAt = (t, layer) => {
		if (struck) return MT40_BASS_STRUCK * mt40BassFade(t, short);
		if (isBass) return t < seconds ? 1 : mt40BassFade(t - seconds, false);
		const at = Math.min(t, seconds);
		const level =
			(layer < tone.e.length
				? mt40LevelAt(tone, layer, at)
				: mt40GrainLevel(Math.max(...tone.e.map((_, i) => mt40LevelAt(tone, i, at))))) * MT40_LEVEL;
		return t < seconds ? level : level * (1 - (t - seconds) / rings);
	};
	const block = 32;
	for (const [layer, table] of layers.entries()) {
		let level = levelAt(0, layer);
		for (let from = 0; from < samples.length; from += block) {
			const to = levelAt((from + block) / SAMPLE_RATE, layer);
			for (let k = 0; k < block && from + k < samples.length; k++) {
				const at = ((from + k) * stepOfTable) % MT40_TABLE;
				const i = at | 0;
				samples[from + k] +=
					(table[i] + (table[i + 1] - table[i]) * (at - i)) * (level + ((to - level) * k) / block);
			}
			level = to;
		}
	}
	for (let i = 0; i < Math.min(44, samples.length); i++) samples[i] *= i / 44;
	return samples;
}
