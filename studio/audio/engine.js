// The live audio graph: the AudioContext, the master chain, and its clock.

let audioCtx = null;
let masterGain;
let duckGain;
let masterAnalyser;
let masterLimiter;
let masterOut;
let djReverb;
let masterVolume = 0.7;
let crossfade = 0;
let activeFade = null;
let needsRedraw = true;
let currentPage = "dj";

const MIXER_PARAMS = {
	hi: ["HI", -26, 6, 0],
	mid: ["MID", -26, 6, 0],
	low: ["LOW", -26, 6, 0],
	flt: ["FILTER", -1, 1, 0],
	vol: ["VOL", 0, 1, 0.85],
};

const ROLL_BEATS = [1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 2, 4, 8];
const LOOP_BEATS = [1 / 4, 1 / 2, 1, 2, 4, 8, 16, 32];
const CUE_COLORS = ["#ff4d4d", "#ff9b3d", "#4db5ff", "#f2d34b", "#5fd38a", "#d78bff", "#3fe0d0", "#ff7ab8"];
const beatFraction = (beats) => (beats < 1 ? "1/" + 1 / beats : String(beats));
const JUMP_BEATS = [-16, -8, -4, -1, 1, 4, 8, 16];
const KEY_SHIFTS = [-3, -2, -1, 0, 1, 2, 3, null]; // The last pad matches the other deck.
const DECK_EFFECTS = ["ECHO ½", "ECHO ¾", "REVERB", "GATE", "LOW ↘", "HIGH ↗", "BRAKE", "OUT"];
let quantizeOn = true;
let lastFrameAt = 0;

// How much later than the audio clock the sound is heard (often 200 ms over Bluetooth).
const outputLag = () => (project.lat != null ? clamp(+project.lat || 0, 0, 800) / 1000 : audioCtx?.outputLatency || 0);
const now = () => (audioCtx ? audioCtx.currentTime : 0);

/**
 * The Q, in dB, at which a lowpass or a highpass lifts nothing. A filter begins at 1 dB, a lift at its corner: in an echo that
 * is fed back, enough to make it grow there by itself until it drowns the music.
 */
const FLAT_Q = 20 * Math.log10(Math.SQRT1_2);

const LIMITER_RATIO = 20;
/** Where the limiter's dial stands at first, in dB. */
const LIMITER_AT_FIRST = -3;

/** The limiter at the way out of `context`, and the gain behind it that everything hears it through. */
function createLimiter(context) {
	const limiter = context.createDynamicsCompressor();
	limiter.ratio.value = LIMITER_RATIO;
	limiter.attack.value = 0.002;
	limiter.release.value = 0.12;
	limiter.knee.value = 0;
	const nodes = { limiter, out: context.createGain() };
	limiter.connect(nodes.out);
	setLimiter(LIMITER_AT_FIRST, nodes);
	return nodes;
}

/**
 * A compressor makes up for what it holds down with a gain of its own, 0.6 dB for each dB that full level is held down, set
 * by its threshold alone: turned down, the dial made all music louder. The gain behind the limiter takes that back, so
 * that the dial only lowers peaks. It is counted from where the dial stands at first: what was mixed there sounds as it did.
 */
function setLimiter(threshold, { limiter, out } = { limiter: masterLimiter, out: masterOut }) {
	limiter.threshold.value = threshold;
	out.gain.value = 10 ** ((0.6 * (1 - 1 / LIMITER_RATIO) * (threshold - LIMITER_AT_FIRST)) / 20);
}

const glideTo = (param, value) => {
	const time = now();
	param.cancelScheduledValues(time);
	param.setTargetAtTime(value, time, 0.012);
	param.setValueAtTime(value, time + 0.12);
};

function ensureAudio() {
	// While the output device changes, an engine may report no sample rate: ask for one. If setup fails, the next press retries.
	if (!audioCtx)
		try {
			audioCtx = new AudioContext({ latencyHint: "interactive" });
			if (!audioCtx.sampleRate) {
				audioCtx.close?.().catch?.(() => {});
				audioCtx = new AudioContext({ latencyHint: "interactive", sampleRate: SAMPLE_RATE });
			}
			lastAudioTimeAt = performance.now();
			masterGain = audioCtx.createGain();
			masterGain.gain.value = masterVolume;
			({ limiter: masterLimiter, out: masterOut } = createLimiter(audioCtx));
			duckGain = audioCtx.createGain();
			masterGain.connect(duckGain).connect(masterLimiter);
			connectPhones();
			connectRouting();
			masterOut.connect((masterAnalyser = audioCtx.createAnalyser()));
			masterAnalyser.fftSize = 1024;
			djReverb = audioCtx.createConvolver();
			{
				const sampleRate = audioCtx.sampleRate;
				const impulse = audioCtx.createBuffer(2, sampleRate * 2.4, sampleRate);
				for (let k = 0; k < 2; k++) {
					const x = impulse.getChannelData(k);
					for (let i = 0; i < x.length; i++) x[i] = (Math.random() * 2 - 1) * Math.exp((-i / sampleRate) * 2.6);
				}
				djReverb.buffer = impulse;
				djReverb.connect(masterGain);
			}
			for (const deck of [deckA, deckB]) deck.wire();
			applyCrossfade();
			connectSampler();
			updateStrips();
			audioCtx.onstatechange = watchSound;
		} catch (error) {
			const context = audioCtx;
			audioCtx = null;
			liveDesk = null;
			samplerBus = null;
			mcBus = null;
			phonesBus = null;
			routing.sources = null;
			channelStrips.clear();
			for (const deck of [deckA, deckB]) deck.n = null;
			try {
				context?.close().catch(() => {});
			} catch {}
			throw error;
		}
	if (audioCtx.state !== "running") audioCtx.resume();
	lastActiveAt = performance.now();
	return audioCtx;
}
