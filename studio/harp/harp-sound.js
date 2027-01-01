// The harmonica's tone: a bright reed with many partials, a little breath, and a hand's slow tremolo once it is held.

const HARP_PARTIALS = [0, 1, 0.72, 0.56, 0.34, 0.3, 0.17, 0.14, 0.1, 0.07, 0.06, 0.04, 0.03, 0.02];
let harpWave = null;
let harpBreath = null;

/** Starts a harmonica note, or several at once; `seconds` null holds it. Answers `{bend(semitones), stop()}`. */
function playHarpTone(midis, at = now(), seconds = null, { beating = false, volume = 1 } = {}) {
	if (harpWave?.context !== audioCtx) {
		harpWave = {
			context: audioCtx,
			wave: audioCtx.createPeriodicWave(new Float32Array(HARP_PARTIALS.length), Float32Array.from(HARP_PARTIALS)),
		};
		harpBreath = audioCtx.createBuffer(1, audioCtx.sampleRate, audioCtx.sampleRate);
		const noise = harpBreath.getChannelData(0);
		for (let i = 0; i < noise.length; i++) noise[i] = Math.random() * 2 - 1;
	}
	const out = audioCtx.createGain();
	const tone = audioCtx.createBiquadFilter();
	const sources = [];
	const reeds = [];
	const loud = (0.17 * volume) / Math.sqrt(midis.length);
	tone.type = "lowpass";
	tone.Q.value = 0.6;
	out.gain.setValueAtTime(0, at);
	out.gain.linearRampToValueAtTime(loud, at + 0.03);
	out.gain.setTargetAtTime(loud * 0.82, at + 0.05, 0.12);
	tone.connect(out).connect(masterGain);
	for (const midi of midis) {
		const frequency = noteFrequency(midi);
		// A tremolo harmonica sounds two reeds a few cents apart.
		for (const cents of beating ? [0, 9] : [0]) {
			const reed = audioCtx.createOscillator();
			reed.setPeriodicWave(harpWave.wave);
			reed.frequency.value = frequency;
			reed.detune.setValueAtTime(cents - 18, at);
			reed.detune.linearRampToValueAtTime(cents, at + 0.045);
			reed.connect(tone);
			reeds.push([reed, cents]);
			sources.push(reed);
		}
	}
	tone.frequency.value = Math.min(9000, noteFrequency(Math.max(...midis)) * 5 + 900);
	const breath = audioCtx.createBufferSource();
	const air = audioCtx.createBiquadFilter();
	const airGain = audioCtx.createGain();
	breath.buffer = harpBreath;
	breath.loop = true;
	air.type = "bandpass";
	air.frequency.value = 2600;
	air.Q.value = 0.7;
	airGain.gain.value = 0.03;
	breath.connect(air).connect(airGain).connect(out);
	const hand = audioCtx.createOscillator();
	const handGain = audioCtx.createGain();
	hand.frequency.value = 5.1;
	handGain.gain.setValueAtTime(0, at);
	handGain.gain.setValueAtTime(0, at + 0.45);
	handGain.gain.linearRampToValueAtTime(loud * 0.13, at + 1);
	hand.connect(handGain).connect(out.gain);
	sources.push(breath, hand);
	for (const source of sources) source.start(at);
	const end = (time) => {
		out.gain.setTargetAtTime(0, time, 0.018);
		for (const source of sources) source.stop(time + 0.16);
	};
	if (seconds != null) end(Math.max(at + 0.05, at + seconds - 0.03));
	sources[0].onended = () => out.disconnect();
	return {
		bend: (semitones) => {
			for (const [reed, cents] of reeds) reed.detune.setTargetAtTime(cents - semitones * 100, now(), 0.025);
		},
		stop: () => {
			out.gain.cancelScheduledValues(now());
			out.gain.setTargetAtTime(0, now(), 0.02);
			for (const source of sources)
				try {
					source.stop(now() + 0.14);
				} catch {}
		},
	};
}
