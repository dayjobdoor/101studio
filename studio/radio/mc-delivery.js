// How the MC says it: a text is performed phrase by phrase. Each has its pace, pitch and force, starts on the beat of the
// song under it, and the ones that end a thought are thrown into the echo.

/** By style: the pace, how wide the voice moves, how high it sits, and the beats left after a shout. */
const MC_MANNERS = {
	radio: { pace: 1.08, range: 1.35, lift: 0.6, breath: 0.5 },
	sound: { pace: 1.06, range: 1.6, lift: 0, breath: 1 },
	english: { pace: 1.04, range: 1.3, lift: 0, breath: 0.5 },
};

function phrasesOf(text) {
	const manner = MC_MANNERS[mcSettings().style] ?? MC_MANNERS.radio;
	const parts = text.match(/[^。！？!?]+[。！？!?]*/g)?.map((part) => part.trim()) ?? [];
	const said = parts.filter((part) => /[\p{L}\p{N}]/u.test(part));
	return said.map((words, i) => {
		const shout = /[！!]$/.test(words);
		const short = words.length <= 14;
		const last = i === said.length - 1;
		return {
			words,
			// Short shouts are held a little; what is only told goes by faster.
			pace: manner.pace * (shout && short ? 0.94 : shout ? 1 : 1.05),
			range: 1 + (manner.range - 1) * (shout ? 1.2 : 0.7),
			lift: manner.lift + (shout ? (short ? 1.6 : 0.8) : -0.4),
			force: shout ? 1.15 : 0.92,
			breath: last ? 0 : shout ? manner.breath : 0.25,
			throw: last || (shout && short && manner.breath >= 1),
		};
	});
}

/** The stretches of a performed voice that go into the echo, as [from, until] in seconds. */
const echoThrows = new WeakMap();

// Joins performed phrases into one voice. With a `beat` in seconds, each phrase after the first starts on a half beat.
function joinPhrases(phrases, voices, beat) {
	const sampleRate = voices[0].sampleRate;
	const starts = [];
	let end = 0;
	voices.forEach((voice, i) => {
		const breath = i ? phrases[i - 1].breath : 0;
		const earliest = end + (i ? Math.max(0.09, breath * (beat || 0.5) * 0.5) : 0);
		const start = i && beat ? Math.ceil(earliest / (beat / 2) - 0.12) * (beat / 2) : earliest;
		starts.push(Math.max(end, start));
		end = starts[i] + voice.duration;
	});
	const joined = new AudioBuffer({
		length: Math.ceil(end * sampleRate) + 1,
		numberOfChannels: 1,
		sampleRate,
	});
	voices.forEach((voice, i) => {
		const samples = voice.getChannelData(0).map((value) => Math.tanh(value * phrases[i].force));
		joined.copyToChannel(samples, 0, Math.round(starts[i] * sampleRate));
	});
	echoThrows.set(
		joined,
		phrases.flatMap((phrase, i) => {
			const until = starts[i] + voices[i].duration;
			return phrase.throw ? [[Math.max(starts[i], until - 0.42), until + 0.02]] : [];
		}),
	);
	return joined;
}
