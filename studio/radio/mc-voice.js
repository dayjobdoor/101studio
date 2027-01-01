// Synthesizes, levels and plays the MC's voice.

const voiceCache = new Map();

async function synthesizePhrase(phrase) {
	const settings = mcSettings();
	const inEnglish = settings.style === "english";
	const voice = settings.voice || (settings.style === "sound" ? "low" : "");
	const rate = Math.round(clamp(settings.rate * phrase.pace, 90, 360));
	const key = JSON.stringify([phrase, voice, rate, settings.mood, inEnglish]);
	const kept = voiceCache.get(key);
	if (kept) return kept;
	const lang = inEnglish && !/[\u3040-\u30ff\u4e00-\u9fff]/.test(phrase.words) ? "en" : "ja";
	const base64 = await callMac("airSay", { text: phrase.words, voice, rate, lang });
	const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
	const read = levelVoice(await decodeAudio({ arrayBuffer: async () => bytes.buffer }));
	const { chs } = await runInWorker({
		kind: "enliven",
		ch: read.getChannelData(0),
		sr: read.sampleRate,
		range: 1 + (phrase.range - 1) * settings.mood,
		lift: phrase.lift * settings.mood,
	});
	const voiceBuffer = new AudioBuffer({ length: chs[0].length, numberOfChannels: 1, sampleRate: read.sampleRate });
	voiceBuffer.copyToChannel(chs[0], 0);
	voiceCache.set(key, voiceBuffer);
	while (voiceCache.size > 60) voiceCache.delete(voiceCache.keys().next().value);
	return voiceBuffer;
}

// The MC's performance of `text`, in time with `tempo`, that of the song on air unless given.
async function synthesizeMc(text, tempo = deckOnAir()?.pace) {
	if (!pi.desk) throw new Error("MC の声は、Pi のプラグイン版だけで使えます");
	const phrases = phrasesOf(text.slice(0, 600));
	if (!phrases.length) throw new Error("話す言葉がありません");
	const voices = await Promise.all(phrases.map(synthesizePhrase));
	return joinPhrases(phrases, voices, tempo ? 60 / tempo : 0);
}

// Trims silence at both ends and evens out the level.
function levelVoice(buffer) {
	const x = buffer.getChannelData(0);
	const length = x.length;
	let start = 0;
	let end = length - 1;
	while (start < length && Math.abs(x[start]) < 0.004) start++;
	while (end > start && Math.abs(x[end]) < 0.004) end--;
	start = Math.max(0, start - 400);
	end = Math.min(length, end + 1200);
	let energy = 0;
	let count = 0;
	for (let i = start; i < end; i++)
		if (Math.abs(x[i]) > 0.01) {
			energy += x[i] * x[i];
			count++;
		}
	const gain = count ? Math.min(6, 0.16 / Math.sqrt(energy / count)) : 1;
	const leveled = new AudioBuffer({
		length: Math.max(1, end - start),
		numberOfChannels: 1,
		sampleRate: buffer.sampleRate,
	});
	leveled.copyToChannel(
		x.slice(start, end).map((value) => Math.tanh(value * gain)),
		0,
	);
	return leveled;
}

// When to start `len` seconds of talk: so that it ends as the song lifts, else at the next bar.
function talkStartTime(deck, len, soon = 0.25) {
	if (!deck?.playing || deck.loop) return now() + soon;
	const earliest = now() + soon;
	const position = deck.pos(earliest);
	const rate = deck.rate;
	const unit = deck.grid === 4 ? 4 : 1;
	for (const { t: turnTime, up } of deck.turns || []) {
		const startPosition = turnTime - (len + 0.3) * rate;
		if (up && startPosition >= position && startPosition - position < 18 * rate)
			return earliest + (startPosition - position) / rate;
	}
	const nextBar = Math.ceil(deck.bn(position) / unit - 1e-6) * unit;
	return earliest + Math.min(4, Math.max(0, (deck.bt(nextBar) - position) / rate));
}

async function playMcVoice(buffer, text, { when, soon, mark = true } = {}) {
	ensureAudio();
	const bus = connectMc();
	const deck = deckOnAir();
	const len = buffer.duration;
	const time = Math.max(now() + 0.05, when ?? mcState.till + 0.2, when == null ? talkStartTime(deck, len, soon) : 0);
	const source = audioCtx.createBufferSource();
	const echo = mcSettings().echo;
	const beat = 60 / (deck?.pace || projectBpm());
	source.buffer = buffer;
	source.connect(bus.in);
	bus.d.delayTime.setTargetAtTime(clamp(beat * 0.75, 0.12, 1.9), time, 0.02);
	const echoSend = bus.es.gain;
	echoSend.cancelScheduledValues(now());
	echoSend.setValueAtTime(0, now());
	for (const [from, until] of echoThrows.get(buffer) ?? [[Math.max(0, len - 0.42), len + 0.02]]) {
		echoSend.setValueAtTime(echo, Math.max(now(), time + from));
		echoSend.setValueAtTime(0, time + until);
	}
	source.start(time);
	duckMusic(time, time + len);
	mcState.till = time + len;
	mcState.voices.add(source);
	source.onended = () => mcState.voices.delete(source);
	if (mark) {
		// When its words begin, the words, and when they end.
		const begins = Date.now() + Math.max(0, time - now()) * 1000;
		mcState.said.unshift([begins, text, begins + len * 1000]);
		mcState.said.length = Math.min(40, mcState.said.length);
	}
	renderRadio();
	return time;
}

async function speakMc(text, options = {}) {
	const words = fillPhrase(String(text).trim(), { song: deckOnAir()?.track, next: deckOnAir()?.other.track });
	if (!words) return;
	return playMcVoice(await synthesizeMc(words), words, options);
}

function silenceMc() {
	// One voice may wait behind another: all of them, not only the one asked for last.
	for (const voice of mcState.voices)
		try {
			voice.stop();
		} catch {}
	mcState.voices.clear();
	mcState.till = 0;
	if (audioCtx) endDucking(0.08);
}

async function playMcHorn() {
	const pad = { src: { t: "hit", k: mcSettings().style === "sound" ? "horn" : "siren" }, vol: 0.5 };
	const built = await ensureSource(pad.src);
	const time = now() + 0.08;
	connectMc();
	for (const [i, at] of (mcSettings().style === "sound" ? [0, 0.16, 0.32] : [0]).entries())
		playBuffer(
			audioCtx,
			{ ...pad, ...(i < 2 && mcSettings().style === "sound" ? { end: 0.35 } : {}) },
			built,
			time + at,
			mcBus.in,
			0.8,
		);
	mcState.till = Math.max(mcState.till, time + (mcSettings().style === "sound" ? 0.9 : 0.7));
}
