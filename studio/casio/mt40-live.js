// Plays the MT-40's sounds at once, for as long as a key is held: the same waves and levels as `mt40.js` writes, from
// oscillators. Anything that plays a melody clip's instrument plays them through `startVoice`.

const mt40Kept = new WeakMap(); // By audio context: its waves and its drums, made once.
const mt40KeptIn = (context) => {
	if (!mt40Kept.has(context)) mt40Kept.set(context, { waves: new Map(), drums: new Map() });
	return mt40Kept.get(context);
};

function mt40Wave(context, name, make) {
	const { waves } = mt40KeptIn(context);
	if (!waves.has(name)) {
		// Notes in a tuning of their own are waves of their own: the oldest go.
		if (waves.size > 400) waves.delete(waves.keys().next().value);
		const { cosines, sines } = make();
		waves.set(name, context.createPeriodicWave(cosines, sines, { disableNormalization: true }));
	}
	return waves.get(name);
}

function strikeMt40Drum(context, destination, kind, when, level = 1) {
	const { drums } = mt40KeptIn(context);
	if (!drums.has(kind)) {
		const samples = mt40Drum(kind);
		const buffer = context.createBuffer(1, samples.length, SAMPLE_RATE);
		buffer.copyToChannel(samples, 0);
		drums.set(kind, buffer);
	}
	const source = context.createBufferSource();
	const gain = context.createGain();
	source.buffer = drums.get(kind);
	gain.gain.value = level;
	source.connect(gain).connect(destination);
	source.start(when);
	return { stop: () => {} };
}

/** Lets a level follow the bass's fall from `from`, starting at `when`. */
function fadeMt40Bass(level, when, from, short) {
	const length = mt40BassLength(short);
	level.setValueAtTime(from, when);
	for (let i = 1; i <= 12; i++)
		level.linearRampToValueAtTime(from * mt40BassFade((length * i) / 12, short), when + (length * i) / 12);
	return length;
}

/**
 * Starts a note. `seconds` ends it by itself; without it, call `stop`. `sustain`, `vibrato`: the instrument's
 * switches; of the vibrato also {deep, fast}, times the usual.
 */
function startMt40Voice(
	context,
	destination,
	{ sound, midi, when, seconds = null, level = 1, sustain = false, vibrato = false, cents = 0 },
) {
	if (sound === "mt40-drums")
		return MT40_DRUM_OF[midi]
			? strikeMt40Drum(context, destination, MT40_DRUM_OF[midi], when, level)
			: { stop: () => {}, tune: () => {} };
	const isBass = sound.startsWith("mt40-bass");
	const short = sound === "mt40-bass-short";
	const struck = isBass && sound !== "mt40-bass";
	const tone = isBass ? null : (mt40ToneOf(sound) ?? MT40_TONES[0]);
	const hertz = mt40Hertz(tone, midi, noteFrequency(midi)) * (cents ? 2 ** (cents / 1200) : 1);
	const out = context.createGain();
	out.connect(destination);
	const oscillators = [];
	const add = (wave, target) => {
		const oscillator = context.createOscillator();
		oscillator.setPeriodicWave(wave);
		oscillator.frequency.value = hertz;
		oscillator.connect(target);
		oscillator.start(when);
		oscillators.push(oscillator);
	};
	const name = `${sound}:${hertz.toFixed(2)}`;
	const grain = tone && MT40_GRAIN[MT40_TONES.indexOf(tone)];
	if (grain) {
		const gain = context.createGain();
		const at = (i) => mt40GrainLevel(Math.max(...tone.e.map((levels) => levels[i])) / 1000) * MT40_LEVEL;
		gain.gain.setValueAtTime(at(0), when);
		for (let i = 1; i < tone.t.length; i++) gain.gain.linearRampToValueAtTime(at(i), when + tone.t[i] / 1000);
		gain.connect(out);
		add(
			mt40Wave(context, `${name}:grain`, () => mt40GrainPartials(grain, hertz, context.sampleRate)),
			gain,
		);
	}
	if (tone)
		for (const [layer, levels] of tone.e.entries()) {
			const gain = context.createGain();
			gain.gain.setValueAtTime((levels[0] / 1000) * MT40_LEVEL, when);
			for (let i = 1; i < levels.length; i++)
				gain.gain.linearRampToValueAtTime((levels[i] / 1000) * MT40_LEVEL, when + tone.t[i] / 1000);
			gain.connect(out);
			add(
				mt40Wave(context, `${name}:${layer}`, () => mt40Partials(tone, layer, hertz, context.sampleRate)),
				gain,
			);
		}
	else
		add(
			mt40Wave(context, `bass:${hertz.toFixed(2)}`, () => mt40BassPartials(hertz)),
			out,
		);
	const tones = [...oscillators];
	if (vibrato && tone) {
		const wobble = context.createOscillator();
		const depth = context.createGain();
		wobble.frequency.value = MT40_VIBRATO.hertz * (vibrato.fast ?? 1);
		depth.gain.value = MT40_VIBRATO.cents * (vibrato.deep ?? 1);
		wobble.connect(depth);
		for (const oscillator of oscillators) depth.connect(oscillator.detune);
		wobble.start(when);
		oscillators.push(wobble);
	}
	const endAt = (at) => {
		for (const oscillator of oscillators) oscillator.stop(at + 0.02);
	};
	if (struck) {
		endAt(when + fadeMt40Bass(out.gain, when, level * MT40_BASS_STRUCK, short));
		return { stop: () => {}, tune: () => {} };
	}
	out.gain.setValueAtTime(0, when);
	out.gain.linearRampToValueAtTime(level, when + 0.001);
	const voice = {
		/** Moves what sounds to another tuning, in cents. */
		tune: (to) => {
			for (const oscillator of tones) oscillator.detune.setTargetAtTime(to - cents, context.currentTime, 0.01);
		},
		stop: (at) => {
			if (voice.ended) return;
			voice.ended = true;
			const from = Math.max(at, when + 0.002);
			out.gain.cancelScheduledValues(from);
			if (isBass) {
				endAt(from + fadeMt40Bass(out.gain, from, level, false));
				return;
			}
			const rings = sustain ? MT40_SUSTAIN : MT40_RELEASE;
			out.gain.setValueAtTime(level, from);
			if (sustain)
				for (let i = 1; i <= 6; i++)
					out.gain.linearRampToValueAtTime(level * (1 - i / 6) ** 2, from + (rings * i) / 6);
			else out.gain.linearRampToValueAtTime(0, from + rings);
			endAt(from + rings);
		},
	};
	if (seconds != null) voice.stop(when + seconds);
	return voice;
}
