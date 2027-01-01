// Hearing a design: a deck's, the DAW's or a noise's sound goes through the response worked out for it. A simulation on the
// studio's own output; the loudspeaker or headphones one listens on are heard as well.

const audition = { on: false, source: "noise", nodes: null, dry: false };
const AUDITION_SIZE = 16_384;

/** The design's response as an impulse at the context's rate, its loudest tone at 0 dB, so that nothing gets louder. */
function auditionBuffer(result) {
	const { freqs, sum } = result;
	const loud = Math.max(...sum.filter((_, i) => freqs[i] >= 20 && freqs[i] <= 20_000).map(cAbs));
	const response = impulseResponse(
		freqs,
		sum.map(([re, im]) => [re / loud, im / loud]),
		audioCtx.sampleRate,
		AUDITION_SIZE,
	);
	// What the limited range of tones puts before the start lies at the end: it is moved to the front, 3 ms.
	const early = 128;
	const samples = new Float32Array(AUDITION_SIZE);
	for (let i = 0; i < AUDITION_SIZE; i++)
		samples[i] = response[(i - early + AUDITION_SIZE) % AUDITION_SIZE] * Math.min(1, (AUDITION_SIZE - i) / 512);
	const buffer = audioCtx.createBuffer(1, AUDITION_SIZE, audioCtx.sampleRate);
	buffer.copyToChannel(samples, 0);
	return buffer;
}
const auditionConvolver = () => {
	const convolver = audioCtx.createConvolver();
	convolver.normalize = false;
	convolver.buffer = auditionBuffer(speaker.result);
	return convolver;
};

function startAudition() {
	ensureAudio();
	stopAudition(false);
	const wet = newGain(audition.dry ? 0 : 1);
	const dry = newGain(audition.dry ? 1 : 0);
	const input = newGain();
	const convolver = auditionConvolver();
	const fade = newGain(0);
	input.connect(convolver);
	convolver.connect(wet);
	input.connect(dry);
	wet.connect(fade);
	dry.connect(fade);
	const nodes = { input, wet, dry, convolver, fade, context: audioCtx, source: audition.source };
	if (audition.source === "noise") {
		const length = audioCtx.sampleRate * 8;
		const buffer = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
		const samples = buffer.getChannelData(0);
		// Pink noise by Paul Kellet's filters: as much sound in every octave.
		const b = [0, 0, 0, 0, 0, 0, 0];
		for (let i = 0; i < length; i++) {
			const white = Math.random() * 2 - 1;
			b[0] = 0.99886 * b[0] + white * 0.0555179;
			b[1] = 0.99332 * b[1] + white * 0.0750759;
			b[2] = 0.969 * b[2] + white * 0.153852;
			b[3] = 0.8665 * b[3] + white * 0.3104856;
			b[4] = 0.55 * b[4] + white * 0.5329522;
			b[5] = -0.7616 * b[5] - white * 0.016898;
			samples[i] = (b[0] + b[1] + b[2] + b[3] + b[4] + b[5] + b[6] + white * 0.5362) * 0.06;
			b[6] = white * 0.115926;
		}
		nodes.noise = audioCtx.createBufferSource();
		nodes.noise.buffer = buffer;
		nodes.noise.loop = true;
		nodes.noise.connect(input);
		nodes.noise.start();
		fade.connect(outputInput("main", "pads"));
	} else {
		// Between a source's own mix and its way to the outputs, so that every output hears the design.
		const source = routing.sources[audition.source];
		source.in.disconnect(source.heard);
		source.in.connect(input);
		fade.connect(source.heard);
	}
	glideTo(fade.gain, 1);
	audition.nodes = nodes;
	audition.on = true;
	renderAudition();
}

function stopAudition(show = true) {
	const { nodes } = audition;
	audition.on = false;
	audition.nodes = null;
	if (nodes && nodes.context === audioCtx) {
		if (nodes.noise) {
			glideTo(nodes.fade.gain, 0);
			nodes.noise.stop(now() + 0.15);
		} else {
			const source = routing.sources[nodes.source];
			source.in.disconnect(nodes.input);
			nodes.fade.disconnect();
			source.in.connect(source.heard);
		}
	}
	if (show) renderAudition();
}

/** A changed design is heard at once: the new response fades in over the old one. */
let auditionTimer = 0;
function followAudition() {
	clearTimeout(auditionTimer);
	if (!audition.on) return;
	auditionTimer = setTimeout(() => {
		const { nodes } = audition;
		if (!nodes || nodes.context !== audioCtx) return;
		const [before, beforeWet] = [nodes.convolver, nodes.wet];
		nodes.convolver = auditionConvolver();
		nodes.wet = newGain(0);
		nodes.input.connect(nodes.convolver).connect(nodes.wet).connect(nodes.fade);
		glideTo(nodes.wet.gain, audition.dry ? 0 : 1);
		glideTo(beforeWet.gain, 0);
		setTimeout(() => {
			nodes.input.disconnect(before);
			before.disconnect();
			beforeWet.disconnect();
		}, 300);
	}, 120);
}

const AUDITION_SOURCES = [
	["noise", "ピンクノイズ"],
	["A", "デッキ A"],
	["B", "デッキ B"],
	["daw", "DTM"],
	["pads", "サンプラー"],
];
function auditionPanel() {
	const source = el(
		"select",
		{ ariaLabel: "何を通して聴くか" },
		...AUDITION_SOURCES.map(([value, name]) => el("option", { value, textContent: name })),
	);
	source.value = audition.source;
	source.onchange = () => {
		audition.source = source.value;
		if (audition.on) startAudition();
	};
	const play = el("button", {
		id: "spkHear",
		className: "go",
		onclick: () => (audition.on ? stopAudition() : startAudition()),
	});
	const through = [true, false].map((wet) => {
		const button = el("button", {
			textContent: wet ? "設計を通す" : "元の音",
			onclick: () => {
				audition.dry = !wet;
				if (audition.nodes) {
					glideTo(audition.nodes.wet.gain, wet ? 1 : 0);
					glideTo(audition.nodes.dry.gain, wet ? 0 : 1);
				}
				renderAudition();
			},
		});
		button.dataset.wet = wet;
		return button;
	});
	const panel = spkGroup(
		"聴いてみる",
		el(
			"div",
			{ className: "bar spkhear" },
			play,
			source,
			el("div", { className: "seg", id: "spkThrough", role: "group", ariaLabel: "くらべる" }, ...through),
		),
		spkNote(
			"計算した周波数特性を音にかけた、シミュレーションです。いま聴いているスピーカーやヘッドホンの癖も、そのまま加わります。ひずみや部屋の響きは入っていません。小さな音量から始めてください。",
		),
	);
	queueMicrotask(renderAudition);
	return panel;
}
function renderAudition() {
	const play = $("spkHear");
	if (!play) return;
	setPressed(play, audition.on);
	play.textContent = audition.on ? "止める" : "鳴らして聴く";
	for (const button of $("spkThrough").children) setPressed(button, (button.dataset.wet === "true") !== audition.dry);
}
