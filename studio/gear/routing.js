// Where every sound goes, as a TotalMix has it: each source has a level of its own into each output. The main output is the
// studio's usual master; the headphones, further pairs of an interface, and what is recorded and streamed can each have
// another mix.
//
// `project.routing` {sends: {"<source>:<output>": [dB, pan]}, mute, solo: {<source>: 1}, outs: {<output>: {level, mute}},
// recSame: whether recordings take the main mix}, `project.routesnaps` {<1-8>: {name, routing}}

const ROUTE_SOURCES = [
	["A", "デッキ A", "#4aaef5"],
	["B", "デッキ B", "#ff9a45"],
	["daw", "DTM", "#7fd6c2"],
	["pads", "サンプラー", "#f0cf4a"],
	["mc", "MC", "#ff7a7a"],
	["mic", "入力", "#c79bff"],
];
const SILENT_DB = -65;
const DIM_DB = -20;
const routing = {
	sources: null,
	outputs: new Map(),
	dim: false,
	mono: false,
	mic: null,
	// Talkback: held, sounding, and how the speakers were before it turned them down.
	wantsTalk: false,
	talking: false,
	talkDimmed: false,
	// What is recorded: the main mix (`recSame`) or its own (`recMix`, turned down under the MC by `recDuck`).
	recOut: null,
	recMix: null,
	recDuck: null,
	recSame: null,
};

const routeSettings = () => ({ sends: {}, mute: {}, solo: {}, outs: {}, recSame: true, ...(project.routing || {}) });

// The travel of a TotalMix fader, by RME's own formula: fine around 0 dB, coarse far below it.
const faderToDb = (position) => {
	const x = position * 1023;
	return x >= 649 ? x * 0.0320855615 - 26.8235294118 : -(x * x) / 11033 + x * 0.1497326203 - 65;
};
const dbToFader = (db) =>
	clamp(
		(db >= -6 ? (db + 26.8235294118) / 0.0320855615 : 826 - Math.sqrt(Math.max(0, -34869 - 11033 * db))) / 1023,
		0,
		1,
	);
const dbToGain = (db) => (db <= SILENT_DB ? 0 : 10 ** (db / 20));
const dbName = (db) => (db <= SILENT_DB ? "−∞" : signed(+db.toFixed(1)).replace("-", "−"));

/** The outputs there are now: the main one, the headphones when in use, the interface's other pairs, the recording. */
function routeOutputsNow() {
	const settings = phonesSettings();
	const mode = phonesMode(settings);
	const channels = outputChannels();
	const pairs = [];
	if (mode !== "split")
		for (let first = 0; first + 1 < channels; first += 2)
			if (first !== settings.main && !(mode === "pair" && first === settings.cue))
				pairs.push([`out${first}`, pairName(first)]);
	return [
		["main", mode === "pair" ? `スピーカー ${pairName(settings.main)}` : "スピーカー"],
		...(mode === "off" ? [] : [["phones", mode === "pair" ? `ヘッドホン ${pairName(settings.cue)}` : "ヘッドホン"]]),
		...pairs,
		["rec", "録音と配信"],
	];
}

/** How loud `source` goes into `output`, and where between left and right. */
const sendOf = (source, output, settings = routeSettings()) =>
	settings.sends[`${source}:${output}`] ?? [output === "main" && source !== "mic" ? 0 : SILENT_DB, 0];

const isSourceHeard = (source, settings) =>
	!settings.mute[source] && (!Object.values(settings.solo).some(Boolean) || !!settings.solo[source]);

const newGain = (value = 1) => {
	const gain = audioCtx.createGain();
	gain.gain.value = value;
	return gain;
};
const newMeter = () => {
	const analyser = audioCtx.createAnalyser();
	analyser.fftSize = 1024;
	return analyser;
};

function connectRouting() {
	routing.outputs.clear();
	routing.recOut = newGain();
	routing.recMix = newGain();
	routing.recDuck = newGain();
	routing.recSame = newGain();
	routing.recMix.connect(routing.recDuck).connect(routing.recOut);
	masterOut.connect(routing.recSame).connect(routing.recOut);
	routing.sources = Object.fromEntries(
		ROUTE_SOURCES.map(([id]) => {
			const source = { in: newGain(), heard: newGain(), meter: newMeter(), sends: new Map() };
			// A mono sound is made two sides first: a panner would turn it down by 3 dB in the middle.
			source.in.channelCount = 2;
			source.in.channelCountMode = "explicit";
			source.in.connect(source.meter);
			source.in.connect(source.heard);
			return [id, source];
		}),
	);
	applyRouting();
}

/** Where a part of the studio sends its sound. */
const sourceInput = (id) => routing.sources[id].in;
/** The gains that the MC turns down: of the music in the main path, and in a recording with its own mix. */
const duckedGains = () => [duckGain.gain, ...(routing.sources ? [routing.recDuck.gain] : [])];
/** What a recording or a stream takes. */
const recordOutput = () => routing.recOut;

// The MC and the microphone are not turned down under the MC, so they skip the ducked part of the main path.
const isAboveMusic = (source) => source === "mc" || source === "mic";
const outputInput = (output, source) =>
	output === "main"
		? isAboveMusic(source)
			? masterLimiter
			: masterGain
		: output === "phones"
			? phonesBus.mix
			: output === "rec"
				? isAboveMusic(source)
					? routing.recOut
					: routing.recMix
				: routing.outputs.get(output)?.in;

function applyRouting(settings = routeSettings()) {
	if (!routing.sources) return;
	const outputs = routeOutputsNow().map(([id]) => id);
	for (const id of outputs)
		if (id.startsWith("out") && !routing.outputs.has(id)) {
			const input = newGain();
			const level = newGain();
			input.connect(level);
			routing.outputs.set(id, { in: input, level, meter: newMeter(), first: +id.slice(3) });
		}
	for (const [id] of ROUTE_SOURCES) {
		const source = routing.sources[id];
		glideTo(source.heard.gain, isSourceHeard(id, settings) ? 1 : 0);
		for (const output of outputs) {
			const [db, pan] = sendOf(id, output, settings);
			const canTalk = id === "mic" && output !== "main" && output !== "rec";
			const talks = canTalk && routing.talking;
			const gain = talks || (output === "rec" && settings.recSame) ? 0 : dbToGain(db);
			let send = source.sends.get(output);
			if (!send) {
				if (!gain && !talks) continue;
				const input = outputInput(output, id);
				if (!input) continue;
				send = { gain: newGain(0), pan: audioCtx.createStereoPanner(), talk: canTalk ? newGain(0) : null };
				source.heard.connect(send.gain).connect(send.pan).connect(input);
				// Talkback goes out even while the source is muted: by a way of its own, around the mute and the send's level.
				if (send.talk) source.in.connect(send.talk).connect(send.pan);
				source.sends.set(output, send);
			}
			glideTo(send.gain.gain, gain);
			if (send.talk) glideTo(send.talk.gain, talks ? 1 : 0);
			glideTo(send.pan.pan, pan);
		}
	}
	glideTo(routing.recSame.gain, settings.recSame ? 1 : 0);
	const outGain = (id) => (settings.outs[id]?.mute ? 0 : 1);
	for (const [id, output] of routing.outputs)
		glideTo(output.level.gain, outGain(id) * dbToGain(settings.outs[id]?.level ?? 0));
	glideTo(phonesBus.speaker.gain, outGain("main") * (routing.dim ? dbToGain(DIM_DB) : 1));
	phonesBus.speaker.channelCount = routing.mono ? 1 : 2;
	phonesBus.speaker.channelCountMode = routing.mono ? "explicit" : "max";
	glideTo(phonesBus.heard.gain, outGain("phones"));
	applyPhones();
}

/** Routes as the project says. Not while a fader or dial is held: its level is only tried out, and the kept one would come back. */
function applyKeptRouting() {
	if (!gearView.sliding) applyRouting();
}

const updateRouting = (changes, keep = true) =>
	commit({ routing: { ...routeSettings(), ...changes } }, keep).then(() => applyRouting());

function setSend(source, output, db, pan = sendOf(source, output)[1]) {
	const settings = routeSettings();
	const at = db <= SILENT_DB ? SILENT_DB : +db.toFixed(2);
	return updateRouting({
		sends: { ...settings.sends, [`${source}:${output}`]: [at, +pan.toFixed(2)] },
		// A level set for the recording is meant to be heard there.
		...(output === "rec" && settings.recSame ? recordingLikeMain(settings, source, at, pan) : {}),
	});
}

/** The recording's own mix, starting from the main one, with one send changed. */
const recordingLikeMain = (settings, source, db, pan) => ({
	recSame: false,
	sends: {
		...settings.sends,
		...Object.fromEntries(ROUTE_SOURCES.map(([id]) => [`${id}:rec`, sendOf(id, "main", settings)])),
		[`${source}:rec`]: [db, pan],
	},
});

const toggleSource = (kind, source) => {
	const settings = routeSettings();
	return updateRouting({ [kind]: { ...settings[kind], [source]: settings[kind][source] ? 0 : 1 } });
};
const setOutput = (output, changes) => {
	const settings = routeSettings();
	return updateRouting({ outs: { ...settings.outs, [output]: { ...settings.outs[output], ...changes } } });
};

// MARK: the microphone as a source

const MIC_LEAD = 0.05; // How far ahead of the clock its pieces are queued, against gaps.

function hearMicPiece(samples, rate) {
	const input = routing.sources && sourceInput("mic");
	if (!input || !routing.mic) return;
	const buffer = audioCtx.createBuffer(1, samples.length, rate);
	buffer.copyToChannel(samples, 0);
	const time = now();
	let at = routing.mic.next;
	if (at < time + 0.005 || at > time + 0.4) at = time + MIC_LEAD;
	const source = audioCtx.createBufferSource();
	source.buffer = buffer;
	source.connect(input);
	source.start(at);
	routing.mic.next = at + buffer.duration;
}

async function useMicSource(on) {
	if (on === !!routing.mic) return;
	if (!on) {
		routing.mic = null;
		closeMic(hearMicPiece);
	} else {
		ensureAudio();
		routing.mic = { next: 0 };
		try {
			await openMic(hearMicPiece);
		} catch (error) {
			routing.mic = null;
			showToast(error.message, true);
		}
	}
	renderRouting();
}

/** Talkback: while held, the microphone is heard on the headphones and the further outputs, and the speakers are turned down. */
async function talk(on) {
	routing.wantsTalk = on;
	if (on && !routing.mic) await useMicSource(true);
	// Let go before the microphone was open: nothing is to be heard.
	if (on && (!routing.mic || !routing.wantsTalk)) return;
	// Never begun, or begun already by a second press while the first one waited: one press turns the speakers down once.
	if (on === routing.talking) return;
	const dimmed = routing.talkDimmed;
	routing.talking = on;
	if (on) {
		routing.talkDimmed = routing.dim;
		routing.dim = true;
	} else routing.dim = !!dimmed;
	applyRouting();
	renderRouting();
}

// MARK: snapshots

const saveRouteSnapshot = (number, name) =>
	commit({
		routesnaps: {
			...(project.routesnaps || {}),
			[number]: { name, routing: deepCopy(routeSettings()) },
		},
	});

async function recallRouteSnapshot(number) {
	const snapshot = project.routesnaps?.[number];
	if (!snapshot) return false;
	await commit({ routing: deepCopy(snapshot.routing) });
	applyRouting();
	renderRouting();
	return true;
}
