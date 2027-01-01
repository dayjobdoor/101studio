// Sources made of voices: a recording with edited notes (`ve`), a comp of several takes and a sung melody.
//
// - `ve`: {notes, bpm?, off?} on a recorded source; the notes are described in `audio/voice-notes.js`. `bpm` is the tempo
//   they were measured at when the source follows the tempo, `off` plays the recording as it was.
// - {t:"takes", takes:[{id, at, a, b}], parts:[[from, take]], len}: `at` is where the comp starts in the take's file, and
//   `a`-`b` the part of the comp it covers; each part lasts until the next one. All in seconds.
// - {t:"sing", len, notes:[{at, len, midi, word, ...}], breath, body}: positions in beats, one syllable a note.

const voiceFinds = new Map();

/** The notes and pitch of a recorded source, found once. */
function voiceNotesOf(src) {
	const key = sourceKey(src);
	let found = voiceFinds.get(key);
	if (!found) {
		found = ensureSource(src).then(({ buffer }) =>
			runInWorker({ kind: "voice-notes", ch: monoOf(buffer), sr: buffer.sampleRate }),
		);
		found.catch(() => voiceFinds.delete(key));
		voiceFinds.set(key, found);
		if (voiceFinds.size > 12) voiceFinds.delete(voiceFinds.keys().next().value);
	}
	return found;
}

function monoOf(buffer) {
	const mono = buffer.getChannelData(0).slice();
	if (buffer.numberOfChannels > 1) {
		const right = buffer.getChannelData(1);
		for (let i = 0; i < mono.length; i++) mono[i] = (mono[i] + right[i]) / 2;
	}
	return mono;
}

/** The recorded source without what is done to its voice. */
const plainVoiceSource = ({ tn: _tn, cl: _cl, pit: _pit, ve: _ve, ...plain }) => plain;

// The notes in the seconds of the source as it is built now.
const voiceNotesNow = (src) => {
	const scale = src.ve.bpm && dependsOnTuning(src) ? src.ve.bpm / projectBpm() : 1;
	if (scale === 1) return src.ve.notes;
	return src.ve.notes.map((note) => {
		const scaled = { ...note };
		for (const key of ["a", "b", "at", "to"]) if (note[key] != null) scaled[key] = note[key] * scale;
		return scaled;
	});
};

async function buildEditedVoice(src) {
	const plain = plainVoiceSource(src);
	const { buffer, loop } = await ensureSource(plain);
	if (src.ve.off) return { buffer, loop };
	const { m, hop } = await voiceNotesOf(plain);
	const { chs } = await runInWorker({
		kind: "voice-render",
		chs: channelsOf(buffer),
		sr: buffer.sampleRate,
		track: { m, hop },
		notes: voiceNotesNow(src),
	});
	return { buffer: createBuffer(chs), loop };
}

const TAKE_JOIN_SECONDS = 0.012;

async function buildTakes(src) {
	const buffers = [];
	for (const [, order] of src.parts) buffers[order] ??= await audioFileById(src.takes[order].id);
	const channelCount = Math.max(...buffers.filter(Boolean).map((buffer) => buffer.numberOfChannels));
	const length = Math.ceil(src.len * SAMPLE_RATE);
	const chs = Array.from({ length: channelCount }, () => new Float32Array(length));
	const join = TAKE_JOIN_SECONDS * SAMPLE_RATE;
	src.parts.forEach(([from, order], i) => {
		const take = src.takes[order];
		const start = Math.max(from, take.a);
		const end = Math.min(src.parts[i + 1]?.[0] ?? src.len, take.b);
		// Takes cross over around the cut.
		const first = Math.round(start * SAMPLE_RATE - (i ? join / 2 : 0));
		const last = Math.round(end * SAMPLE_RATE + (i + 1 < src.parts.length ? join / 2 : 0));
		const offset = Math.round(take.at * SAMPLE_RATE);
		for (let channel = 0; channel < channelCount; channel++) {
			const samples = buffers[order].getChannelData(Math.min(channel, buffers[order].numberOfChannels - 1));
			for (let k = Math.max(0, first); k < Math.min(length, last); k++) {
				const gain = Math.min(1, i ? (k - first) / join : 1, i + 1 < src.parts.length ? (last - k) / join : 1);
				chs[channel][k] += (samples[k + offset] || 0) * gain;
			}
		}
	});
	return { buffer: createBuffer(chs), loop: 0 };
}

// The Mac's spoken syllables, kept in this browser so that a song sings again without the Mac.
const syllableSounds = new Map();
const syllableFileId = (mora) => "mora:" + mora;

async function askForSyllables(morae) {
	const base64 = await callMac("moraeSay", { morae });
	const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
	const buffer = await decodeAudio({ arrayBuffer: async () => bytes.buffer });
	return splitSyllables(buffer.getChannelData(0), buffer.sampleRate);
}

async function loadSyllables(morae) {
	const missing = [];
	for (const mora of new Set(morae)) {
		if (syllableSounds.has(mora)) continue;
		const blob = await pi.files?.get(syllableFileId(mora)).catch(() => null);
		if (blob) syllableSounds.set(mora, (await decodeAudio(blob)).getChannelData(0));
		else missing.push(mora);
	}
	for (let i = 0; i < missing.length; i += 100) {
		const asked = missing.slice(i, i + 100);
		let sounds = await askForSyllables(asked);
		if (sounds.length !== asked.length) {
			// A syllable was heard as two or none: one at a time leaves no doubt which is which.
			sounds = [];
			for (const mora of asked)
				sounds.push((await askForSyllables([mora])).sort((x, y) => y.length - x.length)[0] ?? new Float32Array(1));
		}
		asked.forEach((mora, k) => {
			syllableSounds.set(mora, sounds[k]);
			pi.files
				?.put(
					{ id: syllableFileId(mora), name: mora + ".wav", type: "audio/wav", use: "clip" },
					encodeWav(createBuffer([sounds[k]])),
				)
				.catch(() => {});
		});
	}
	return Object.fromEntries(morae.map((mora) => [mora, syllableSounds.get(mora)]));
}

const VOWEL_KANA = "あいうえお";
const vowelOfMora = (mora) =>
	VOWEL_KANA["aiueo".indexOf(vowelEnding(toKatakana(mora).at(-1), 1))] || (mora === "ん" ? "ん" : "あ");

/** A sung source's notes as `singSyllables` takes them, times in seconds. */
function sungEvents(src) {
	const spb = secondsPerBeat();
	const notes = src.notes.toSorted((x, y) => x.at - y.at);
	const events = [];
	notes.forEach((note, i) => {
		const until = Math.min(note.at + note.len, notes[i + 1]?.at ?? Infinity);
		if (until - note.at < 0.02) return;
		const at = note.at * spb;
		const dur = (until - note.at) * spb;
		const shape = { hz: noteFrequency(note.midi) };
		for (const key of ["glide", "depth", "rate", "after"]) if (note[key] != null) shape[key] = note[key];
		const last = events.at(-1);
		const held = !note.word || note.word === "ー";
		if (held && last && !last.cut && at - last.at - last.dur < 0.03) {
			last.steps ??= [];
			last.steps.push({ ...shape, at: at - last.at });
			last.dur = at + dur - last.at;
			return;
		}
		events.push({
			...shape,
			m: held ? (last ? vowelOfMora(last.m) : "あ") : note.word.replace(/っ/g, "") || "あ",
			at,
			dur,
			force: note.force ?? 1,
			...(/っ/.test(note.word || "") ? { cut: true } : {}),
		});
	});
	return events;
}

async function buildSungMelody(src) {
	if (src.singer) return { buffer: createBuffer([await singWithApp(src)]), loop: 0 };
	const events = sungEvents(src);
	const parts = await loadSyllables(events.map((event) => event.m));
	const { out } = await runInWorker({
		kind: "sing",
		parts,
		events,
		sr: SAMPLE_RATE,
		len: src.len * secondsPerBeat() + 0.3,
		voice: { breath: src.breath || 0, body: src.body || 0 },
	});
	return { buffer: createBuffer([out]), loop: 0 };
}
