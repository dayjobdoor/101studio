// An instrument built after the microKORG's structure, as its manual draws it: two timbres of two oscillators, noise, a filter,
// two envelopes, two LFOs and four patches; an eight-band vocoder; modulation effect, delay, equalizer and a step
// arpeggiator; four voices. How a knob's number becomes hertz or seconds is not published: those curves are this studio's, and
// so are the 64 DWGS waves, made to fit their names. It plays programs of a real one, and does not sound exactly like it.

const MK_VOICES = 4;
const MK_CHUNK = 32; // Samples between two looks at envelopes, LFOs and knobs.
const MK_FINE = MK_CHUNK * 2; // Oscillators, distortion and filters run twice as fast, against folded partials.
const MK_OUT = 0.3;

const mkCutoffHz = (value) => 20 * 2 ** ((value / 127) * 10);
const MK_UNITS_PER_OCTAVE = 12.7;
const mkEgSeconds = (value) => (value <= 0 ? 0.001 : 0.001 * 10 ** ((value / 127) * 4));
const mkLfoHz = (value) => 0.03 * 10 ** ((clamp(value, 0, 127) / 127) * 3.4);
const mkGlideSeconds = (value) => (value <= 0 ? 0 : 0.004 * 10 ** ((value / 127) * 2.7));
const mkDelaySeconds = (value) => 0.002 * 10 ** ((value / 127) * 2.78);
/** The second oscillator's fine tune: ±48 is an octave, ±63 two, and near 0 it moves by cents. */
const mkTuneSemis = (value) => {
	const size = Math.abs(value);
	return Math.sign(value) * (size <= 48 ? 12 * (size / 48) ** 2.6 : 12 + 12 * ((size - 48) / 15));
};
/** A patch's intensity on a pitch, in semitones: fine near 0, two octaves at the end. */
const mkPitchSemis = (intensity) => Math.sign(intensity) * 24 * (Math.abs(intensity) / 63) ** 2;

// MARK: digital waves

const MK_DWGS = [
	...Array.from({ length: 7 }, (_, i) => `SynSine${i + 1}`),
	...Array.from({ length: 7 }, (_, i) => `SynBass${i + 1}`),
	...Array.from({ length: 9 }, (_, i) => `SynWave${i + 1}`),
	...["5thWave1", "5thWave2", "5thWave3"],
	...Array.from({ length: 8 }, (_, i) => `Digi${i + 1}`),
	"Endless",
	...Array.from({ length: 4 }, (_, i) => `E.Piano${i + 1}`),
	...Array.from({ length: 7 }, (_, i) => `Organ${i + 1}`),
	...["Clav1", "Clav2", "Guitar1", "Guitar2", "Guitar3"],
	...Array.from({ length: 5 }, (_, i) => `Bass${i + 1}`),
	...Array.from({ length: 4 }, (_, i) => `Bell${i + 1}`),
	...Array.from({ length: 4 }, (_, i) => `Voice${i + 1}`),
];
const MK_ORGANS = ["888000000", "808808008", "888888888", "008080800", "800000568", "008888000", "688600000"];
const MK_VOWELS = [
	[730, 1090, 2440],
	[270, 2290, 3010],
	[300, 870, 2240],
	[570, 840, 2410],
];
/** The strength of partial `n` of a wave. */
function mkPartial(wave, n) {
	const [, family, digit] = /^(.*?)(\d*)$/.exec(MK_DWGS[wave]);
	const i = Number(digit) || 1;
	const near = (centre, width) => Math.exp(-(((n - centre) / width) ** 2));
	if (MK_DWGS[wave].startsWith("5thWave")) {
		// Fundamental and fifth of one key: the second and third partial of the octave below.
		const [two, three] = [n % 2 === 0, n % 3 === 0];
		return ((two ? 1 : 0) + (three ? 0.9 : 0)) / n ** (0.7 + MK_DWGS[wave].slice(7) * 0.25);
	}
	switch (family) {
		case "SynSine":
			return n === 1 ? 1 : n === i + 1 ? 0.55 : n === 2 * i + 1 ? 0.2 : 0;
		case "SynBass":
			return (n % 2 || i % 2 ? 1 : 0.35) / n ** (0.75 + i * 0.09) + (0.4 * near(i + 2, 1.4)) / 2;
		case "SynWave":
			return 1 / n ** (1.25 - i * 0.06) + (0.5 * near(3 + i * 2, 2.2)) / 2;
		case "Digi":
			return (n * (i + 2)) % 11 < 5 ? 0.9 / n ** 0.45 : 0.05 / n;
		case "Endless":
			return Number.isInteger(Math.log2(n)) ? near(8, 9) + 0.15 : 0;
		case "E.Piano":
			return n === 1 ? 1 : [0.45, 0.2, 0.3, 0.12][(n + i) % 4] / n ** 0.9 + (n === 13 + i ? 0.16 : 0);
		case "Organ": {
			// Drawbars 16′, 5⅓′, 8′, 4′, 2⅔′, 2′, 1⅗′, 1⅓′, 1′, as partials of the 16′.
			const bar = [1, 3, 2, 4, 6, 8, 10, 12, 16].indexOf(n);
			return bar < 0 ? 0 : MK_ORGANS[i - 1][bar] / 8;
		}
		case "Clav":
			return Math.abs(Math.sin((Math.PI * n) / (i === 1 ? 8 : 5))) / n ** 0.55;
		case "Guitar":
			return Math.abs(Math.sin((Math.PI * n) / (4 + i))) / n ** 0.95;
		case "Bass":
			return (1 + 0.6 * near(2 + i, 1.2)) / n ** (1.7 - i * 0.12);
		case "Bell":
			return [1, 0, 0, 0.7, 0, 0.5, 0, 0, 0.6, 0, 0, 0, 0.4, 0, 0.3][(n * i - 1) % 15] / n ** 0.25;
		default:
			// A voice of about 130 Hz: its formants as partials.
			return MK_VOWELS[i - 1].reduce((sum, hertz, k) => sum + near(hertz / 130, 1.5) / (k + 1), 0.12 / n);
	}
}
const MK_WAVE_SIZE = 1024;
const mkWaves = new Map();
/** A digital wave with `partials` of them at most, its loudest point at 1. */
function mkWave(wave, partials) {
	const key = wave * 64 + partials;
	let table = mkWaves.get(key);
	if (table) return table;
	table = new Float32Array(MK_WAVE_SIZE + 1);
	for (let n = 1; n <= partials; n++) {
		const size = mkPartial(wave, n);
		if (size < 1e-4) continue;
		// Each partial begins elsewhere, so that they don't all rise at once.
		const phase = n * n * 0.7;
		for (let i = 0; i < MK_WAVE_SIZE; i++) table[i] += size * Math.sin((2 * Math.PI * n * i) / MK_WAVE_SIZE + phase);
	}
	const peak = table.reduce((most, one) => Math.max(most, Math.abs(one)), 1e-6);
	for (let i = 0; i < MK_WAVE_SIZE; i++) table[i] /= peak;
	table[MK_WAVE_SIZE] = table[0];
	mkWaves.set(key, table);
	return table;
}

/** What rounds off a jump of a wave where it falls between two samples, against its folded partials. */
const mkBlep = (phase, step) => {
	if (phase < step) {
		const x = phase / step;
		return x + x - x * x - 1;
	}
	if (phase > 1 - step) {
		const x = (phase - 1) / step;
		return x * x + x + x + 1;
	}
	return 0;
};
const mkSaw = (phase, step) => 2 * phase - 1 - mkBlep(phase, step);
const mkTriangle = (phase) => 1 - 4 * Math.abs(phase - 0.5);
/** Folds a wave that is driven beyond ±1 back into it: a triangle driven three times is one three times as high. */
const mkFold = (value) => {
	const turned = (((value + 1) / 4) % 1) + 1;
	return 1 - Math.abs((turned % 1) * 4 - 2);
};

/** What is missing beside a jump of `size` that fell `after` (0 to 1) of a sample before this one: [then, now]. */
const mkJump = (size, after) => [(size * after * after) / 2, (-size * (1 - after) * (1 - after)) / 2];

/**
 * The pulse of the vocal cords `t` seconds after it began, as the manual's figure 3-5 draws it: with `shape` at 0 it falls
 * back once, further up it rings, ever higher and shorter. It keeps its length on every key, and so its colour.
 */
const MK_VOX_SECONDS = 0.0032;
function mkVox(t, shape) {
	if (t >= MK_VOX_SECONDS) return 0;
	const fall = 0.5 + 0.5 * Math.cos((Math.PI * t) / MK_VOX_SECONDS);
	return shape ? fall * Math.exp(-t * 900 * shape) * Math.cos(2 * Math.PI * 2200 * shape * t) : fall;
}

/**
 * The all-pass filters that halve a rate: `count` of them in two chains by turns, whose sum is an elliptic low pass at a quarter
 * of the rate. `width` is the share of the rate its edge takes. An elliptic filter's places are ratios of theta functions,
 * whose series in `nome` end after a few terms.
 */
function halvingFilters(count, width) {
	const ratio = Math.tan((Math.PI * (1 - 2 * width)) / 4) ** 2;
	const root = (1 - ratio * ratio) ** 0.25;
	const small = (1 - root) / (1 + root) / 2;
	const nome = small + 2 * small ** 5 + 15 * small ** 9 + 150 * small ** 13;
	const chains = [[], []];
	for (let n = 1; n <= count; n++) {
		const turn = (n * Math.PI) / (2 * count + 1);
		let [above, below] = [0, 0.5];
		for (let i = 0; i < 8; i++) {
			const sign = i % 2 ? -1 : 1;
			above += sign * nome ** (i * (i + 1)) * Math.sin((2 * i + 1) * turn);
			if (i) below += sign * nome ** (i * i) * Math.cos(2 * i * turn);
		}
		const place = (nome ** 0.25 * (above / below)) ** 2;
		const x = Math.sqrt((1 - place * ratio) * (1 - place / ratio)) / (1 + place);
		chains[(n - 1) % 2].push((1 - x) / (1 + x));
	}
	return chains;
}
/** Halves the rate of a voice: from 2 % above the new limit on, what was there comes out 69 dB down or more. */
const MK_HALVES = halvingFilters(8, 0.01);
class MkHalver {
	constructor() {
		this.before = [new Float64Array(5), new Float64Array(5)];
		this.odd = 0;
	}
	run(from, to, count) {
		for (let i = 0; i < count; i++) {
			const one = this.chain(0, from[2 * i]);
			to[i] = (one + this.odd) / 2;
			this.odd = this.chain(1, from[2 * i + 1]);
		}
	}
	chain(side, value) {
		const kept = this.before[side];
		const by = MK_HALVES[side];
		let x = value;
		for (let k = 0; k < 4; k++) {
			const y = by[k] * (x - kept[k + 1]) + kept[k];
			kept[k] = x;
			x = y;
		}
		kept[4] = x;
		return x;
	}
}

// MARK: parts

class MkEnvelope {
	constructor() {
		this.level = 0;
		this.stage = "off";
	}
	start(fromZero) {
		if (fromZero) this.level = 0;
		this.stage = "attack";
	}
	release() {
		if (this.stage !== "off") this.stage = "release";
	}
	step(seconds, attack, decay, sustain, release) {
		if (this.stage === "attack") {
			this.level += seconds / mkEgSeconds(attack);
			if (this.level >= 1) {
				this.level = 1;
				this.stage = "decay";
			}
		} else if (this.stage === "decay") {
			const target = sustain / 127;
			this.level += (target - this.level) * (1 - Math.exp((-4.6 * seconds) / mkEgSeconds(decay)));
		} else if (this.stage === "release") {
			this.level *= Math.exp((-4.6 * seconds) / Math.max(0.004, mkEgSeconds(release)));
			if (this.level < 0.0004) {
				this.level = 0;
				this.stage = "off";
			}
		}
		return this.level;
	}
}

class MkLfo {
	constructor(chance) {
		this.phase = 0;
		this.held = 0;
		this.chance = chance;
	}
	step(seconds, hertz, shape) {
		const before = this.phase;
		this.phase = (this.phase + seconds * hertz) % 1;
		if (this.phase < before) this.held = this.chance() * 2 - 1;
		const { phase } = this;
		if (shape === "Saw") return 1 - 2 * phase;
		if (shape === "Square") return phase < 0.5 ? 1 : -1;
		if (shape === "Square+") return phase < 0.5 ? 1 : 0;
		if (shape === "Triangle") return mkTriangle((phase + 0.25) % 1);
		if (shape === "Sine") return Math.sin(2 * Math.PI * phase);
		return this.held;
	}
}

/** A state variable filter of 12 dB; two in a row make the one of 24. */
class MkFilter {
	constructor() {
		this.a = 0;
		this.b = 0;
		this.c = 0;
		this.d = 0;
	}
}

class MkVoice {
	constructor(chance) {
		this.chance = chance;
		this.note = -1;
		this.part = 0;
		this.age = 0;
		this.isHeld = false;
		this.eg1 = new MkEnvelope();
		this.eg2 = new MkEnvelope();
		this.lfo1 = new MkLfo(chance);
		this.lfo2 = new MkLfo(chance);
		this.filter = new MkFilter();
		this.halver = new MkHalver();
		this.phase1 = chance();
		this.phase2 = chance();
		this.pitch = 60;
		this.goal = 60;
		this.velocity = 0;
		this.cents = 0;
		this.gain = 0;
		this.cut = 1000;
		this.colour = 0;
		this.voxTime = 0;
		this.rest = 0;
		this.hold = [0, 0]; // Both oscillators' last samples: a jump rounds off the one before it too.
	}
	get sounds() {
		return this.eg2.stage !== "off";
	}
}

/** The bands of the vocoder: sixteen filters, of which two make a channel, and the four on either side of them they can move to. */
const MK_BANDS = [
	39, 50, 65, 80, 125, 185, 270, 350, 430, 530, 630, 780, 950, 1150, 1380, 1680, 2070, 2780, 3800, 5000, 6400, 8100,
	10510, 12600,
];
const MK_FIRST_BAND = 4;
const mkBandHz = (place) => {
	const at = clamp(place, 0, MK_BANDS.length - 1);
	const i = Math.min(MK_BANDS.length - 2, Math.floor(at));
	return MK_BANDS[i] * (MK_BANDS[i + 1] / MK_BANDS[i]) ** (at - i);
};

class MicroKorg {
	/** `seed`: noise and chance are the same each time, so that a clip renders alike. */
	constructor(rate = SAMPLE_RATE, seed = 1) {
		this.rate = rate;
		let state = seed;
		this.chance = () => (state = (state * 48271) % 2147483647) / 2147483647;
		this.voices = Array.from({ length: MK_VOICES }, () => new MkVoice(this.chance));
		this.age = 0;
		this.bend = 0;
		this.wheel = 0;
		this.keys = []; // Held keys, oldest first: {note, velocity}
		this.latched = [];
		this.direct = new Set(); // Held keys that went past the arpeggiator.
		this.arp = { until: 0, index: 0, step: 0, up: true, sounding: [], count: 0 };
		this.partLfos = [0, 1].map(() => [new MkLfo(this.chance), new MkLfo(this.chance)]);
		this.lastPitch = [null, null];
		this.tune = 0; // The whole instrument's, in semitones.
		this.solo = null; // The one timbre that sounds, or null for all.
		this.lfo2Push = [0, 0]; // By timbre: what a patch adds to the speed of LFO 2.
		this.lfoNow = [0, 0];
		this.delay = { left: new Float32Array(rate * 3), right: new Float32Array(rate * 3), at: 0, seconds: 0.3 };
		this.mod = {
			left: new Float32Array(4096),
			right: new Float32Array(4096),
			at: 0,
			phase: 0,
			stages: new Float32Array(12),
			back: [0, 0],
		};
		this.eq = new Float64Array(8);
		this.analysis = Array.from({ length: 16 }, () => new Float64Array(4));
		this.synthesis = Array.from({ length: 16 }, () => new Float64Array(4));
		this.follow = new Float64Array(16);
		this.gate = 0;
		this.hiss = 0;
		this.scratch = {
			fine: new Float32Array(MK_FINE),
			osc: new Float32Array(MK_CHUNK),
			mono: new Float32Array(MK_CHUNK),
			left: new Float32Array(MK_CHUNK),
			right: new Float32Array(MK_CHUNK),
		};
		this.setProgram(cleanMkProgram({}));
	}

	/** Takes a program as `cleanMkProgram` answers it. What sounds goes on with the new settings. */
	setProgram(program) {
		const isOther =
			this.program && (this.program.mode !== program.mode || !!this.program.all.arp !== !!program.all.arp);
		this.program = program;
		this.parts = program.mode === "layer" ? [program.one, program.two] : [program.one];
		if (isOther) this.allOff();
		if (!program.all.latch) this.latched = [];
	}

	allOff() {
		for (const voice of this.voices) {
			voice.isHeld = false;
			voice.eg1.release();
			voice.eg2.release();
		}
		this.keys = [];
		this.latched = [];
		this.arp.sounding = [];
	}

	// MARK: keys

	/** `isDirect`: past the arpeggiator. */
	noteOn(note, velocity = 100, isDirect = false) {
		const { all } = this.program;
		if (isDirect && all.arp) {
			for (const [i] of this.parts.entries()) this.startNote(i, note, velocity);
			this.direct.add(note);
			return;
		}
		const isFirst = !this.keys.length;
		this.keys = [...this.keys.filter((key) => key.note !== note), { note, velocity }];
		if (isFirst) for (const lfos of this.partLfos) for (const lfo of lfos) lfo.isDue = true;
		if (all.arp) {
			// With latch, keys pressed after all were let go begin a new chord.
			if (all.latch)
				this.latched = isFirst
					? [{ note, velocity }]
					: [...this.latched.filter((key) => key.note !== note), { note, velocity }];
			if (isFirst && (all.arpsync || !this.arp.sounding.length))
				Object.assign(this.arp, { until: 0, index: 0, step: 0, up: true, count: 0 });
			for (const [i] of this.parts.entries()) if (!this.isArpeggiated(i)) this.startNote(i, note, velocity);
			return;
		}
		for (const [i] of this.parts.entries()) this.startNote(i, note, velocity);
	}

	noteOff(note) {
		if (this.direct.delete(note)) for (const [i] of this.parts.entries()) this.stopNote(i, note);
		this.keys = this.keys.filter((key) => key.note !== note);
		for (const [i, part] of this.parts.entries()) {
			if (this.program.all.arp && this.isArpeggiated(i)) continue;
			this.stopNote(i, note);
			// In mono the key held before sounds again.
			const last = this.keys.at(-1);
			if (part.assign !== 1 && last && this.lastNote?.[i] === note)
				this.startNote(i, last.note, last.velocity, true);
		}
	}

	isArpeggiated(part) {
		const { target } = this.program.all;
		return this.parts.length < 2 || target === 0 || target === part + 1;
	}

	/** The voices of a timbre: a layer shares them. */
	voicesOf(part) {
		const share = MK_VOICES / this.parts.length;
		return this.voices.slice(part * share, (part + 1) * share);
	}

	startNote(part, note, velocity, isBack = false) {
		if (this.solo !== null && this.solo !== part) return;
		const settings = this.parts[part];
		const mine = this.voicesOf(part);
		(this.lastNote ??= [])[part] = note;
		const isSingle = settings.assign !== 1;
		const wasHeld = isSingle && mine.some((voice) => voice.isHeld);
		const chosen =
			settings.assign === 2
				? mine
				: settings.assign === 0
					? [mine[0]]
					: [
							mine.find((voice) => voice.note === note && voice.isHeld) ??
								mine.find((voice) => !voice.sounds) ??
								mine.filter((voice) => !voice.isHeld).sort((one, other) => one.age - other.age)[0] ??
								mine.toSorted((one, other) => one.age - other.age)[0],
						];
		for (const [i, voice] of chosen.entries()) {
			const isLegato = wasHeld && (!settings.multi || isBack);
			voice.part = part;
			voice.note = note;
			voice.isHeld = true;
			voice.age = ++this.age;
			voice.velocity = velocity;
			voice.goal = note;
			const glides = settings.porta > 0 && this.lastPitch[part] !== null && (!isSingle || settings.multi || wasHeld);
			if (!glides) voice.pitch = note;
			else if (!voice.sounds || !isSingle) voice.pitch = this.lastPitch[part];
			voice.cents = settings.assign === 2 ? settings.detune * (i / (chosen.length - 1 || 1) - 0.5) : 0;
			voice.share = 1 / Math.sqrt(chosen.length);
			if (!isLegato) {
				if (!voice.sounds) {
					voice.filter = new MkFilter();
					voice.gain = 0;
				}
				voice.eg1.start(settings.eg1reset ?? 1);
				voice.eg2.start(settings.eg2reset);
				if (settings.lfo1sync === 2) voice.lfo1.phase = 0;
				if (settings.lfo2sync === 2) voice.lfo2.phase = 0;
			}
		}
		this.lastPitch[part] = note;
	}

	stopNote(part, note) {
		for (const voice of this.voicesOf(part))
			if (voice.note === note && voice.isHeld) {
				voice.isHeld = false;
				voice.eg1.release();
				voice.eg2.release();
			}
	}

	// MARK: the arpeggiator

	stepArpeggiator(samples) {
		const { all, tempo } = this.program;
		const { arp } = this;
		const keys = all.latch && this.latched.length ? this.latched : this.keys;
		arp.until -= samples;
		for (const one of arp.sounding) one.left -= samples;
		for (const one of arp.sounding.filter(({ left }) => left <= 0)) this.stopArpNote(one);
		arp.sounding = arp.sounding.filter(({ left }) => left > 0);
		if (!keys.length || arp.until > 0) return;
		const length = (([1 / 6, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 1][all.res] * 60) / tempo) * this.rate;
		// Swing moves every second note; the step before it is as much longer as it is shorter.
		const swing = (all.swing / 100) * 0.5 * length * (arp.count % 2 ? -1 : 1);
		const step = arp.step;
		arp.until += Math.max(MK_CHUNK, length + swing);
		arp.step = (arp.step + 1) % (all.last + 1);
		arp.count++;
		const played = this.nextArpNotes(keys);
		if (!((all.steps >> step) & 1)) return;
		for (const { note, velocity } of played) {
			for (const one of arp.sounding.filter((other) => other.note === note)) this.stopArpNote(one);
			for (const [i] of this.parts.entries()) if (this.isArpeggiated(i)) this.startNote(i, note, velocity);
			arp.sounding.push({ note, left: Math.max(64, (length * Math.max(1, all.gatetime)) / 100) });
		}
	}
	stopArpNote({ note }) {
		for (const [i] of this.parts.entries()) if (this.isArpeggiated(i)) this.stopNote(i, note);
	}
	nextArpNotes(keys) {
		const { all } = this.program;
		const { arp } = this;
		const sorted = keys.toSorted((one, other) => one.note - other.note);
		const type = MK_ARPS[all.arptype];
		if (type === "Trigger") return sorted.slice(0, MK_VOICES);
		const line = Array.from({ length: all.range + 1 }, (_, octave) =>
			sorted.map(({ note, velocity }) => ({ note: note + octave * 12, velocity })),
		).flat();
		if (type === "Random") return [line[Math.floor(this.chance() * line.length)]];
		const down = line.toReversed();
		const order =
			type === "Up"
				? line
				: type === "Down"
					? down
					: type === "Alt 1"
						? [...line, ...down.slice(1, -1)]
						: [...line, ...down];
		arp.index %= order.length;
		return [order[arp.index++]];
	}

	// MARK: sound

	/** Writes `left` and `right`, whose lengths are multiples of 32. `input`: what the microphone hears, or null. */
	process(left, right, input = null) {
		for (let from = 0; from < left.length; from += MK_CHUNK) this.chunk(left, right, input, from);
	}

	chunk(left, right, input, from) {
		const { program, rate, scratch } = this;
		const seconds = MK_CHUNK / rate;
		if (program.all.arp) this.stepArpeggiator(MK_CHUNK);
		scratch.left.fill(0);
		scratch.right.fill(0);
		const isVocoder = program.mode === "vocoder";
		for (const [i, part] of this.parts.entries()) {
			const [one, two] = this.partLfos[i];
			if (one.isDue) {
				one.isDue = two.isDue = false;
				if (part.lfo1sync === 1) one.phase = 0;
				if (part.lfo2sync === 1) two.phase = 0;
			}
			const hertz1 = part.lfo1tempo ? program.tempo / 240 / MK_NOTES[part.lfo1note] : mkLfoHz(part.lfo1freq);
			const hertz2 = part.lfo2tempo ? program.tempo / 240 / MK_NOTES[part.lfo2note] : mkLfoHz(part.lfo2freq);
			const shared = [
				one.step(seconds, hertz1, MK_LFO1[part.lfo1wave]),
				two.step(seconds, hertz2 * 10 ** ((this.lfo2Push[i] / 127) * 3.4), MK_LFO2[part.lfo2wave]),
			];
			if (!i) this.lfoNow = shared;
			scratch.mono.fill(0);
			for (const voice of this.voicesOf(i)) {
				if (!voice.sounds) continue;
				this.voice(voice, part, shared, [hertz1, hertz2], seconds, isVocoder, input, from);
			}
		}
		if (isVocoder) this.vocode(input, from);
		this.effects(left, right, from);
	}

	voice(voice, part, shared, hertz, seconds, isVocoder, input, from) {
		const { rate, scratch } = this;
		const lfo1 = part.lfo1sync === 2 ? voice.lfo1.step(seconds, hertz[0], MK_LFO1[part.lfo1wave]) : shared[0];
		const eg1 = isVocoder ? 1 : voice.eg1.step(seconds, part.a1, part.d1, part.s1, part.r1);
		const eg2 = voice.eg2.step(seconds, part.a2, part.d2, part.s2, part.r2);
		const track = (voice.goal - 60 + this.bend * part.bend + part.transpose) / 60;
		const moved = [0, 0, 0, 0, 0, 1, 0, 0]; // By destination, in the order of `MK_DESTS`.
		let lfo2 = shared[1];
		if (!isVocoder) {
			const sources = [eg1, eg2, lfo1, lfo2, voice.velocity / 127, track, this.bend, this.wheel];
			for (let n = 1; n <= 4; n++) {
				const intensity = part[`int${n}`];
				if (!intensity) continue;
				const source = sources[part[`src${n}`]];
				const place = part[`dst${n}`];
				if (place < 2) moved[place] += source * mkPitchSemis(intensity);
				else if (place === 5)
					moved[5] *= Math.max(
						0,
						1 + (source - (intensity > 0 && part[`src${n}`] === 4 ? 1 : 0)) * (intensity / 63),
					);
				else moved[place] += (source * intensity * 127) / 63;
			}
			this.lfo2Push[voice.part] = moved[7];
			if (part.lfo2sync === 2)
				lfo2 = voice.lfo2.step(seconds, hertz[1] * 10 ** ((moved[7] / 127) * 3.4), MK_LFO2[part.lfo2wave]);
		}
		// Glide by the same time for every distance.
		const glide = mkGlideSeconds(part.porta);
		voice.pitch = glide ? voice.goal + (voice.pitch - voice.goal) * Math.exp((-3 * seconds) / glide) : voice.goal;
		const vibrato = lfo2 * this.wheel * mkPitchSemis(part.vibrato) * 0.5;
		const pitch =
			voice.pitch +
			part.transpose +
			(part.tune + voice.cents) / 100 +
			this.bend * part.bend +
			moved[0] +
			vibrato +
			this.tune;
		const step1 = Math.min(0.45, (noteFrequency(69) * 2 ** ((pitch - 69) / 12)) / (2 * rate));
		const step2 = Math.min(0.45, step1 * 2 ** (((part.semi2 ?? 0) + mkTuneSemis(part.tune2 ?? 0) + moved[1]) / 12));
		const colour = clamp(part.ctrl1 + moved[2], 0, 127) / 127;
		const colourLfo = (part.ctrl2 / 127) * lfo1;
		const noise = clamp(part.noise + moved[3], 0, 127) / 127;
		const amount =
			eg2 * (part.level / 127) ** 1.5 * moved[5] * Math.max(0, 1 + (track * part.amptrack) / 63) * voice.share;
		const { level1 } = part;
		const { fine, osc: mixed } = scratch;
		this.oscillate(voice, part, fine, { step1, step2, colour, colourLfo, noise, level1: level1 / 127, input, from });

		// The filter's own settings glide over the chunk, so that knobs and envelopes don't step.
		let cutTo = 0;
		if (!isVocoder)
			cutTo = clamp(
				part.cutoff +
					(part.eg1int / 63) * eg1 * 127 +
					moved[4] +
					(part.track / 48) * track * 60 * (MK_UNITS_PER_OCTAVE / 12),
				0,
				134,
			);
		const gainFrom = voice.gain;
		voice.gain = amount;
		if (part.dist) for (let i = 0; i < MK_FINE; i++) fine[i] = Math.tanh(fine[i] * 5) * 0.9;
		if (isVocoder) {
			voice.halver.run(fine, mixed, MK_CHUNK);
			for (let i = 0; i < MK_CHUNK; i++)
				scratch.mono[i] += mixed[i] * (gainFrom + ((amount - gainFrom) * i) / MK_CHUNK);
			return;
		}
		const cutFrom = voice.cut < 0 || gainFrom === 0 ? cutTo : voice.cut;
		voice.cut = cutTo;
		this.filterVoice(voice.filter, part, fine, cutFrom, cutTo);
		voice.halver.run(fine, mixed, MK_CHUNK);
		const pan = clamp((part.pan + (moved[6] * 63) / 127) / 63, -1, 1);
		const [toLeft, toRight] = [
			Math.cos(((pan + 1) * Math.PI) / 4) * Math.SQRT2,
			Math.sin(((pan + 1) * Math.PI) / 4) * Math.SQRT2,
		];
		for (let i = 0; i < MK_CHUNK; i++) {
			const value = mixed[i] * (gainFrom + ((amount - gainFrom) * i) / MK_CHUNK);
			scratch.left[i] += value * toLeft;
			scratch.right[i] += value * toRight;
		}
	}

	oscillate(voice, part, out, { step1, step2, colour, colourLfo, noise, level1, input, from }) {
		const rate = this.rate * 2;
		const wave = MK_OSC1[part.wave1];
		const isSynced = part.oscmod === 2 || part.oscmod === 3;
		const isRing = part.oscmod === 1 || part.oscmod === 3;
		const level2 = (part.level2 ?? 0) / 127;
		const shape = clamp(colour + colourLfo * 0.5, 0, 1);
		// The wave's own low pass and what a vocal wave rings at.
		const noiseCut = clamp(1 - Math.exp((-2 * Math.PI * mkCutoffHz(shape * 127)) / rate), 0.001, 0.99);
		const dwgs =
			wave === "DWGS"
				? mkWave(part.dwgs, [32, 16, 8, 4, 2, 1][clamp(Math.ceil(Math.log2(step1 * 64 + 1e-9)), 0, 5)])
				: null;
		const naive2 = (phase) =>
			part.wave2 === 0 ? 2 * phase - 1 : part.wave2 === 1 ? (phase < 0.5 ? 1 : -1) : mkTriangle(phase);
		const hiss = noise * 0.7 * Math.SQRT2; // Half of it lies above what is kept.
		let [hold1, hold2] = voice.hold;
		for (let i = 0; i < MK_FINE; i++) {
			voice.phase1 += step1;
			let hasWrapped = false;
			if (voice.phase1 >= 1) {
				voice.phase1 -= 1;
				hasWrapped = true;
			}
			voice.phase2 += step2;
			if (voice.phase2 >= 1) voice.phase2 -= 1;
			const after = hasWrapped ? voice.phase1 / step1 : 0;
			let jump2 = null;
			if (isSynced && hasWrapped) {
				const before = naive2((voice.phase2 + 1 - after * step2) % 1);
				voice.phase2 = after * step2;
				jump2 = mkJump(naive2(voice.phase2) - before, after);
			}
			let second = 0;
			if (level2 > 0 || (wave === "Sine" && shape > 0)) {
				const { phase2 } = voice;
				second = jump2
					? naive2(phase2) + jump2[1]
					: part.wave2 === 0
						? mkSaw(phase2, step2)
						: part.wave2 === 1
							? (phase2 < 0.5 ? 1 : -1) + mkBlep(phase2, step2) - mkBlep((phase2 + 0.5) % 1, step2)
							: mkTriangle(phase2);
				if (jump2) hold2 += jump2[0];
			}
			const { phase1 } = voice;
			let first = 0;
			// A second drop in the middle, as deep as the first at the end of the dial: an octave higher and half as tall.
			if (wave === "Saw")
				first = (mkSaw(phase1, step1) + (shape > 0 ? shape * mkSaw((phase1 + 0.5) % 1, step1) : 0)) / (1 + shape);
			else if (wave === "Square") {
				const width = 0.5 * (1 - shape);
				first = width < 0.002 ? 0 : mkSaw((phase1 + 1 - width) % 1, step1) - mkSaw(phase1, step1) + 1 - 2 * width;
				first = -first;
			} else if (wave === "Triangle")
				first = shape > 0 ? mkFold(mkTriangle(phase1) * (1 + 2 * shape)) : mkTriangle(phase1);
			else if (wave === "Sine") first = Math.sin(2 * Math.PI * (phase1 + shape * shape * 1.5 * second));
			else if (wave === "Vox") {
				if (hasWrapped) {
					const [then, now] = mkJump(1 - mkVox(voice.voxTime, shape), after);
					voice.voxTime = after / rate;
					first = mkVox(voice.voxTime, shape) + now;
					hold1 += then * 1.6;
				} else {
					voice.voxTime += 1 / rate;
					first = mkVox(voice.voxTime, shape);
				}
				// The pulses all point one way: what stands still in them is taken off.
				voice.rest += (first - voice.rest) * 0.0004;
				first = (first - voice.rest) * 1.6;
			} else if (wave === "DWGS") {
				const at = phase1 * MK_WAVE_SIZE;
				const k = at | 0;
				first = dwgs[k] + (dwgs[k + 1] - dwgs[k]) * (at - k);
			} else if (wave === "Noise") {
				voice.colour += noiseCut * (this.chance() * 2 - 1 - voice.colour);
				first = voice.colour * Math.min(5.6, Math.SQRT2 / Math.sqrt(noiseCut));
			} else first = input ? input[from + (i >> 1)] * 2 : 0;
			const heard = isRing ? hold1 * hold2 : hold2;
			out[i] = hold1 * level1 + heard * level2 + (noise > 0 ? (this.chance() * 2 - 1) * hiss : 0);
			hold1 = first;
			hold2 = second;
		}
		voice.hold[0] = hold1;
		voice.hold[1] = hold2;
	}

	filterVoice(state, part, samples, cutFrom, cutTo) {
		const rate = this.rate * 2;
		const type = part.filter;
		// Resonance up to its own oscillation.
		const damping = 2 - 1.985 * (part.reso / 127) ** 0.75;
		const gOf = (cut) => Math.tan((Math.PI * Math.min(rate * 0.4, mkCutoffHz(cut))) / rate);
		const [g0, g1] = [gOf(cutFrom), gOf(cutTo)];
		// The louder the peak, the less of the rest: as on the instrument the level stays about the same.
		const level = 1 / (1 + (part.reso / 127) * 0.9);
		let { a, b, c, d } = state;
		for (let i = 0; i < MK_FINE; i++) {
			const g = g0 + ((g1 - g0) * i) / MK_FINE;
			const h = 1 / (1 + g * (g + damping));
			const x = samples[i];
			const high = (x - (g + damping) * a - b) * h;
			const band = g * high + a;
			const low = g * band + b;
			// A soft limit within keeps the oscillation from running away.
			a = 2 * band - a;
			a = a > 2 || a < -2 ? 2 * Math.tanh(a / 2) : a;
			b = 2 * low - b;
			let y = type === 2 ? band * Math.min(1, damping) : type === 3 ? high : low;
			if (type === 0) {
				const h2 = 1 / (1 + g * (g + 1.41));
				const high2 = (y - (g + 1.41) * c - d) * h2;
				const band2 = g * high2 + c;
				const low2 = g * band2 + d;
				c = 2 * band2 - c;
				d = 2 * low2 - d;
				y = low2;
			}
			samples[i] = y * level;
		}
		if (!Number.isFinite(a + b + c + d)) a = b = c = d = 0;
		Object.assign(state, { a, b, c, d });
	}

	// MARK: the vocoder

	vocode(input, from) {
		const { program, scratch, rate } = this;
		const part = program.one;
		const isHeld = part.sense >= 127;
		const carrier = scratch.mono;
		const last = this.keys.at(-1)?.note ?? this.lastNote?.[0] ?? 60;
		const sources = [
			0,
			this.voices.reduce((most, { eg2 }) => Math.max(most, eg2.level), 0),
			...this.lfoNow,
			Math.max(0, ...this.voices.filter(({ sounds }) => sounds).map(({ velocity }) => velocity / 127)),
			(last - 60) / 60,
			this.bend,
			this.wheel,
		];
		const shift =
			[0, 1, 2, -1, -2][part.shift] + (clamp(part.fshift + sources[part.modsrc] * part.modint, -63, 63) / 63) * 2;
		// The gate: below its threshold the voice is let go of, slower the higher its sense.
		let loudest = 0;
		if (input) for (let i = 0; i < MK_CHUNK; i++) loudest = Math.max(loudest, Math.abs(input[from + i]));
		const threshold = (part.threshold / 127) ** 2 * 0.25;
		const opens = loudest > threshold;
		this.gate +=
			((opens ? 1 : 0) - this.gate) *
			(1 - Math.exp(-MK_CHUNK / rate / (opens ? 0.002 : 0.01 + (part.gate / 127) * 0.4)));
		const attack = 1 - Math.exp(-1 / (rate * (0.0008 + (part.sense / 127) * 0.02)));
		const release = 1 - Math.exp(-1 / (rate * (0.012 + (part.sense / 127) ** 2 * 0.8)));
		const level = 1.5;
		const sharp = 0.16 - 0.1 * (part.reso / 127);
		for (let band = 0; band < 16; band++) {
			const channel = (band >> 1) + 1;
			const gain = (part[`band${channel}`] / 127) ** 1.5 * level;
			const pan = part[`pan${channel}`] / 63;
			const [toLeft, toRight] = [Math.min(1, 1 - pan), Math.min(1, 1 + pan)];
			const listens = this.analysis[band];
			const speaks = this.synthesis[band];
			const gIn = Math.tan((Math.PI * MK_BANDS[MK_FIRST_BAND + band]) / rate);
			const gOut = Math.tan((Math.PI * Math.min(rate * 0.45, mkBandHz(MK_FIRST_BAND + band + shift))) / rate);
			const hIn = 1 / (1 + gIn * (gIn + 0.26));
			const hOut = 1 / (1 + gOut * (gOut + sharp * 1.6));
			let follow = isHeld && program.held ? program.held[band] : this.follow[band];
			for (let i = 0; i < MK_CHUNK; i++) {
				if (input && !isHeld) {
					const x = input[from + i] * this.gate;
					const high = (x - (gIn + 0.26) * listens[0] - listens[1]) * hIn;
					const middle = gIn * high + listens[0];
					const low = gIn * middle + listens[1];
					listens[0] = 2 * middle - listens[0];
					listens[1] = 2 * low - listens[1];
					const size = Math.abs(middle) * 0.26;
					follow += (size > follow ? attack : release) * (size - follow);
				} else if (!isHeld) follow -= release * follow;
				const x = carrier[i];
				const high = (x - (gOut + sharp * 1.6) * speaks[0] - speaks[1]) * hOut;
				const middle = gOut * high + speaks[0];
				const low = gOut * middle + speaks[1];
				speaks[0] = 2 * middle - speaks[0];
				speaks[1] = 2 * low - speaks[1];
				const value = middle * sharp * 1.6 * follow * gain * 6;
				scratch.left[i] += value * toLeft;
				scratch.right[i] += value * toRight;
			}
			this.follow[band] = follow;
		}
		if (!input) return;
		// The hiss of the consonants goes past the bands; so does the voice itself, as far as it is let.
		const isPlayed = !part.hpfgate || this.voices.some(({ sounds }) => sounds);
		const hiss = isPlayed ? (part.hpf / 127) * 1.2 : 0;
		const direct = part.direct / 127;
		for (let i = 0; i < MK_CHUNK; i++) {
			const x = input[from + i] * this.gate;
			this.hiss += 0.45 * (x - this.hiss);
			const value = (x - this.hiss) * hiss + input[from + i] * direct;
			scratch.left[i] += value;
			scratch.right[i] += value;
		}
	}

	// MARK: effects

	effects(outLeft, outRight, from) {
		const { left, right } = this.scratch;
		const { all, tempo } = this.program;
		if (all.moddepth > 0)
			this.modulate(left, right, MK_MODFX[all.modtype], mkLfoHz(all.modspeed * 0.85), all.moddepth / 127);
		if (all.deldepth > 0) {
			const wanted = all.delsync ? (MK_NOTES[14 - all.delnote] * 240) / tempo : mkDelaySeconds(all.deltime);
			this.echo(left, right, MK_DELAYS[all.deltype], Math.min(1.4, wanted), all.deldepth / 127);
		}
		if (all.higain || all.logain) this.equalize(left, right, all);
		for (let i = 0; i < MK_CHUNK; i++) {
			const [l, r] = [left[i] * MK_OUT, right[i] * MK_OUT];
			outLeft[from + i] = Math.abs(l) > 0.7 ? Math.tanh(l) * 1.158 : l;
			outRight[from + i] = Math.abs(r) > 0.7 ? Math.tanh(r) * 1.158 : r;
		}
	}

	modulate(left, right, type, hertz, depth) {
		const { mod, rate } = this;
		const mask = mod.left.length - 1;
		for (let i = 0; i < MK_CHUNK; i++) {
			mod.phase = (mod.phase + hertz / rate) % 1;
			const turn = 2 * Math.PI * mod.phase;
			if (type === "Phaser") {
				for (const [side, line] of [left, right].entries()) {
					const sweep = 0.5 + 0.5 * Math.sin(turn + side * 0.9);
					const centre = 300 * 12 ** (sweep * depth + (1 - depth) * 0.4);
					const k = Math.tan((Math.PI * Math.min(centre, rate * 0.4)) / rate);
					const a = (k - 1) / (k + 1);
					let value = line[i] + mod.back[side] * depth * 0.6;
					for (let stage = 0; stage < 6; stage++) {
						const at = side * 6 + stage;
						const y = a * value + mod.stages[at];
						mod.stages[at] = value - a * y;
						value = y;
					}
					mod.back[side] = value;
					line[i] = line[i] * (1 - depth * 0.35) + value * depth * 0.65;
				}
				continue;
			}
			mod.at = (mod.at + 1) & mask;
			const feedback = type === "Ensemble" ? 0 : Math.max(0, depth - 0.45) * 1.35;
			const read = (line, seconds) => {
				const back = seconds * rate;
				const whole = back | 0;
				const one = line[(mod.at - whole) & mask];
				return one + (line[(mod.at - whole - 1) & mask] - one) * (back - whole);
			};
			let [wetLeft, wetRight] = [0, 0];
			mod.left[mod.at] = left[i] + mod.back[0] * feedback;
			mod.right[mod.at] = right[i] + mod.back[1] * feedback;
			if (type === "Ensemble") {
				for (let voice = 0; voice < 3; voice++) {
					const shift = Math.sin(turn + (voice * 2 * Math.PI) / 3) + 0.25 * Math.sin(turn * 6.1 + voice * 2);
					const seconds = 0.009 + 0.0026 * depth * shift;
					wetLeft += read(mod.left, seconds) * [1, 0.6, 0.2][voice] * 0.6;
					wetRight += read(mod.right, seconds) * [0.2, 0.6, 1][voice] * 0.6;
				}
			} else {
				const base = 0.0015 + 0.006 * (1 - Math.max(0, depth - 0.45) * 1.4);
				wetLeft = read(mod.left, base + base * 0.75 * Math.sin(turn));
				wetRight = read(mod.right, base + base * 0.75 * Math.sin(turn + Math.PI / 2));
			}
			mod.back = [wetLeft, wetRight];
			const wet = Math.min(0.5, depth * 0.8);
			left[i] = left[i] * (1 - wet * 0.4) + wetLeft * wet;
			right[i] = right[i] * (1 - wet * 0.4) + wetRight * wet;
		}
	}

	echo(left, right, type, seconds, depth) {
		const { delay, rate } = this;
		const size = delay.left.length;
		const feedback = depth * 0.82;
		const wet = depth * 0.75;
		for (let i = 0; i < MK_CHUNK; i++) {
			// A changed time glides, as a tape would.
			delay.seconds += (seconds - delay.seconds) * 0.0004;
			const back = Math.max(1, delay.seconds * rate);
			const whole = back | 0;
			const read = (line) => {
				const one = line[(delay.at - whole + size) % size];
				return one + (line[(delay.at - whole - 1 + size) % size] - one) * (back - whole);
			};
			const [l, r] = [read(delay.left), read(delay.right)];
			if (type === "Stereo") {
				delay.left[delay.at] = left[i] + l * feedback;
				delay.right[delay.at] = right[i] + r * feedback;
			} else if (type === "Cross") {
				delay.left[delay.at] = left[i] + r * feedback;
				delay.right[delay.at] = right[i] + l * feedback;
			} else {
				// Left, then right, then left again.
				delay.left[delay.at] = (left[i] + right[i]) * 0.5 + r * feedback;
				delay.right[delay.at] = l;
			}
			delay.at = (delay.at + 1) % size;
			left[i] += l * wet;
			right[i] += r * wet;
		}
	}

	equalize(left, right, { hifreq, higain, lofreq, logain }) {
		const { eq, rate } = this;
		const low = 1 - Math.exp((-2 * Math.PI * MK_LOW_EQ[lofreq]) / rate);
		const high = 1 - Math.exp((-2 * Math.PI * Math.min(rate * 0.45, MK_HIGH_EQ[hifreq] * 1000)) / rate);
		const [lowGain, highGain] = [10 ** (logain / 20) - 1, 10 ** (higain / 20) - 1];
		for (const [side, line] of [left, right].entries())
			for (let i = 0; i < MK_CHUNK; i++) {
				const x = line[i];
				eq[side] += low * (x - eq[side]);
				eq[side + 2] += high * (x - eq[side + 2]);
				line[i] = x + eq[side] * lowGain + (x - eq[side + 2]) * highGain;
			}
	}

	/** Whether anything sounds or is about to. */
	get isSilent() {
		return (
			!this.voices.some(({ sounds }) => sounds) &&
			!(this.program.all.arp && (this.keys.length || this.latched.length))
		);
	}
}

// MARK: into clips

/** Clips' sounds: "mk-<n>", one of the programs here, or "microkorg" with a program of its own in `p`. */
const isMkSound = (sound) => /^(mk-|microkorg$)/.test(sound ?? "");
/** A clip's program. Its notes say how long the arpeggio runs: with latch nothing would end it. */
function mkProgramFor(sound, own) {
	const program = cleanMkProgram(
		sound === "microkorg" ? own : (MK_PROGRAMS[Number(sound.slice(3)) - 1] ?? MK_PROGRAMS[0]),
	);
	return { ...program, all: { ...program.all, latch: 0 } };
}
/** Whether a program is silent without a voice that speaks into it: a vocoder that holds none. */
const isMkMute = ({ mode, one, held }) => mode === "vocoder" && !(one.sense >= 127 && held);

/**
 * Notes played on the instrument as samples of its two sides: `notes` [{at, seconds, midi, velocity}] in seconds. Goes on
 * `tail` seconds after `length`.
 */
function playMkNotes(program, notes, length, tail = 0) {
	const synth = new MicroKorg(SAMPLE_RATE);
	synth.setProgram(program);
	const events = notes
		.flatMap(({ at, seconds, midi, velocity }) => [
			{ at, midi, velocity },
			{ at: at + seconds, midi, velocity: 0 },
		])
		// What ends is let go before the next begins, so that four voices are enough for chords.
		.sort((one, other) => one.at - other.at || one.velocity - other.velocity);
	const count = Math.ceil(((length + tail) * SAMPLE_RATE) / MK_CHUNK) * MK_CHUNK;
	const left = new Float32Array(count);
	const right = new Float32Array(count);
	let next = 0;
	for (let from = 0; from < count; from += MK_CHUNK) {
		while (next < events.length && events[next].at * SAMPLE_RATE < from + MK_CHUNK) {
			const { midi, velocity } = events[next++];
			if (velocity) synth.noteOn(midi, velocity);
			else synth.noteOff(midi);
		}
		synth.process(left.subarray(from, from + MK_CHUNK), right.subarray(from, from + MK_CHUNK));
	}
	return [left, right];
}
