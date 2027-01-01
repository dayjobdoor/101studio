// The headphones: decks marked with the headphone button are heard there before the fader, mixed with the master as set.
// They go out through a second pair of outputs of an audio interface or controller, or through a splitter cable: the
// master on the left, the headphones on the right.
//
// `project.phones` {mode: "off"|"split"|"pair", mix: 0 cue - 1 master, level, main, cue: the first channel of each pair}

const PHONES_DEFAULTS = { mode: "off", mix: 0, level: 0.8, main: 0 };
// Until a pair is chosen, the headphones are where the interface has its socket for them.
const phonesSettings = () => ({
	...PHONES_DEFAULTS,
	...(project.phones || {}),
	cue: project.phones?.cue ?? playingSockets().phones ?? 2,
});
let phonesBus = null;

function outputChannels() {
	return audioCtx?.destination.maxChannelCount || 2;
}

// Which of the modes can sound now: the pair needs four outputs, without them the sound stays on the usual two.
function phonesMode(settings = phonesSettings(), channels = outputChannels()) {
	return settings.mode === "pair" && channels < 4 ? "off" : settings.mode;
}

// Joins the master, the headphones and an interface's further pairs (`extras`: [node, first channel]) to the outputs of
// `context`, `channels` of them. Answers the nodes, to take apart.
function routeOutputs(context, master, phones, settings, channels, extras = []) {
	const mode = phonesMode(settings, channels);
	const out = context.destination;
	const wide = mode === "pair" || extras.length > 0;
	const count = wide ? channels : 2;
	if (out.channelCount !== count && out.maxChannelCount >= count) out.channelCount = count;
	if (mode === "off" && !wide) {
		out.channelInterpretation = "speakers";
		master.connect(out);
		return [];
	}
	out.channelInterpretation = "discrete";
	const merger = context.createChannelMerger(count);
	const nodes = [merger];
	if (mode === "split")
		[master, phones].forEach((source, side) => {
			const mono = context.createGain();
			mono.channelCount = 1;
			mono.channelCountMode = "explicit";
			source.connect(mono).connect(merger, 0, side);
			nodes.push(mono);
		});
	else
		for (const [source, first] of [
			[master, settings.main],
			...(mode === "pair" ? [[phones, settings.cue]] : []),
			...extras,
		]) {
			// A mono song has one channel: made two here, so that both sides get it.
			const stereo = context.createGain();
			stereo.channelCount = 2;
			stereo.channelCountMode = "explicit";
			const sides = context.createChannelSplitter(2);
			source.connect(stereo).connect(sides);
			for (const side of [0, 1]) sides.connect(merger, side, clamp(first + side, 0, count - 1));
			nodes.push(stereo, sides);
		}
	merger.connect(out);
	return nodes;
}

// The master as it is recorded (`main`), as the speakers get it (`speaker`: dimmed, mono), and the headphones: the decks
// listened to and the master by the cue mix, and what the routing sends there (`mix`).
function connectPhones() {
	const gainOf = (value) => {
		const gain = audioCtx.createGain();
		gain.gain.value = value;
		return gain;
	};
	phonesBus = {
		main: gainOf(1),
		speaker: gainOf(1),
		decks: gainOf(1),
		cue: gainOf(1),
		master: gainOf(0),
		mix: gainOf(1),
		out: gainOf(1),
		heard: gainOf(1),
		meter: audioCtx.createAnalyser(),
		nodes: [],
	};
	phonesBus.meter.fftSize = 1024;
	masterOut.connect(phonesBus.main);
	phonesBus.main.connect(phonesBus.speaker);
	phonesBus.decks.connect(phonesBus.cue).connect(phonesBus.out);
	phonesBus.main.connect(phonesBus.master).connect(phonesBus.out);
	phonesBus.mix.connect(phonesBus.out).connect(phonesBus.heard);
	phonesBus.heard.connect(phonesBus.meter);
	applyPhones();
}

let routedAs = "";

function applyPhones(settings = phonesSettings()) {
	if (!phonesBus) return;
	glideTo(phonesBus.cue.gain, Math.cos((settings.mix * Math.PI) / 2));
	glideTo(phonesBus.master.gain, Math.sin((settings.mix * Math.PI) / 2));
	glideTo(phonesBus.out.gain, settings.level ** 2 * 1.5);
	for (const deck of [deckA, deckB]) if (deck.n) glideTo(deck.n.ear.gain, deck.ear ? 1 : 0);
	const channels = outputChannels();
	const there = new Set(routeOutputsNow().map(([id]) => id));
	const extras = [...routing.outputs].flatMap(([id, output]) => (there.has(id) ? [[output.level, output.first]] : []));
	const route = [
		phonesMode(settings, channels),
		settings.main,
		settings.cue,
		channels,
		...extras.map(([, first]) => first),
	];
	if (route.join() === routedAs && phonesBus.routed) return;
	routedAs = route.join();
	phonesBus.routed = true;
	phonesBus.speaker.disconnect();
	phonesBus.heard.disconnect();
	phonesBus.heard.connect(phonesBus.meter);
	for (const node of phonesBus.nodes) node.disconnect();
	for (const [level] of extras) level.disconnect();
	for (const output of routing.outputs.values()) output.level.connect(output.meter);
	phonesBus.nodes = routeOutputs(audioCtx, phonesBus.speaker, phonesBus.heard, settings, channels, extras);
}

const updatePhones = (changes) =>
	commit({ phones: { ...(project.phones || {}), ...changes } }, false).then(() => applyRouting());

function toggleEar(deck) {
	// Also when the interface with the second pair is out: the button would light and nothing be heard.
	if (phonesMode() === "off" && !deck.ear) return openPhonesChoice(deck);
	ensureAudio();
	deck.ear = !deck.ear;
	applyPhones();
	renderDj();
}

setInterval(applyKeptRouting, 2000); // An interface may come and go.
