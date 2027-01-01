// Stems on a deck: drums, bass and music, each muted or played while the song runs. The deck's buffer carries five channels:
// the whole song in stereo, its drums in stereo and its bass; the music is what is left.

const STEM_LABELS = ["ドラム", "ベース", "上もの", "分ける", "ドラだけ", "ベスだけ", "上だけ", "全部"];

const isStemLit = (deck, i) =>
	deck.stems === true &&
	(i < 3
		? deck.sg[i] > 0
		: i > 3 && i < 7
			? deck.sg.every((level, index) => level === (index === i - 4 ? 1 : 0))
			: i === 7 && deck.sg.every((level) => level === 1));

Deck.prototype.stemIn = function () {
	const nodes = this.n;
	if (nodes.stem) return nodes.stem;
	const splitter = (nodes.stem = audioCtx.createChannelSplitter(5));
	const createStereoGain = () => {
		const gain = audioCtx.createGain();
		const merger = audioCtx.createChannelMerger(2);
		merger.connect(gain).connect(nodes.trim);
		return { g: gain, m: merger };
	};
	const [all, drumGains, bassGains] = [createStereoGain(), createStereoGain(), createStereoGain()];
	splitter.connect(all.m, 0, 0);
	splitter.connect(all.m, 1, 1);
	splitter.connect(drumGains.m, 2, 0);
	splitter.connect(drumGains.m, 3, 1);
	splitter.connect(bassGains.m, 4, 0);
	splitter.connect(bassGains.m, 4, 1);
	nodes.sm = [all.g, drumGains.g, bassGains.g];
	applyStemGains(this, true);
	return splitter;
};

function applyStemGains(deck, at) {
	const stemNodes = deck.n?.sm;
	if (!stemNodes) return;
	const [drums, bass, music] = deck.sg;
	const levels = [music, drums - music, bass - music];
	const time = now();
	stemNodes.forEach((gain, i) => {
		gain.gain.cancelScheduledValues(time);
		if (at) gain.gain.value = levels[i];
		else gain.gain.setTargetAtTime(levels[i], time, 0.008);
	});
}

const stemCache = new Map();

async function splitDeckStems(deck) {
	if (!deck.buffer || deck.stems) return;
	const song = deck.track;
	const buffer = deck.buffer;
	if (buffer.numberOfChannels > 2) return;
	deck.stems = "busy";
	renderDj();
	showToast(`「${song.name}」をドラム、ベース、上ものに分けています。1分ほどかかります。曲はそのまま流せます。`);
	try {
		let five = stemCache.get(song.id);
		if (!five) {
			const samples = buffer.getChannelData(0);
			const right = buffer.getChannelData(Math.min(1, buffer.numberOfChannels - 1));
			const stems = (
				await runInWorker({ kind: "split", chs: [samples.slice(), right.slice()], sr: buffer.sampleRate })
			).parts;
			const length = buffer.length;
			const toLength = (x) => (x.length === length ? x : Float32Array.from({ length: length }, (_, i) => x[i] || 0));
			five = new AudioBuffer({ length: length, numberOfChannels: 5, sampleRate: buffer.sampleRate });
			five.copyToChannel(samples, 0);
			five.copyToChannel(right, 1);
			five.copyToChannel(toLength(stems.drums[0]), 2);
			five.copyToChannel(toLength(stems.drums[1] ?? stems.drums[0]), 3);
			const bassLeft = stems.bass[0];
			const bassRight = stems.bass[1] ?? bassLeft;
			five.copyToChannel(
				Float32Array.from({ length: length }, (_, i) => ((bassLeft[i] || 0) + (bassRight[i] || 0)) / 2),
				4,
			);
			stemCache.clear();
			stemCache.set(song.id, five);
		}
		if (deck.track !== song) {
			return;
		}
		deck.sg = [1, 1, 1];
		if (deck.n) {
			deck.stemIn();
			applyStemGains(deck, true);
		}
		deck.anchor();
		deck.buffer = five;
		if (deck.playing && !deck.scr) {
			const time = now() + 0.02;
			deck.start(deck.pos(time), time);
		}
		deck.stems = true;
		showToast(`「${song.name}」を分けました。パッドで抜き差しできます。`);
	} catch (error) {
		if (deck.track === song) deck.stems = false;
		showToast("分けられませんでした。" + error.message, true);
	}
	renderDj();
}

function toggleStem(deck, i) {
	if (deck.stems !== true) {
		if (deck.stems === "busy") showToast("分けている途中です。");
		else splitDeckStems(deck);
		return;
	}
	if (i < 3) deck.sg[i] = deck.sg[i] > 0 ? 0 : 1;
	else if (i > 3 && i < 7) deck.sg = [0, 1, 2].map((index) => (index === i - 4 ? 1 : 0));
	else deck.sg = [1, 1, 1];
	applyStemGains(deck);
	renderDj();
}
