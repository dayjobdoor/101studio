// Sung melodies by a singing app on this Mac (VOICEVOX): `src.singer` names the voice. The song is sung phrase by phrase,
// and each phrase is kept in this browser, so that a changed note has only its own phrase sung again, and the song plays
// without the app afterwards.

const PHRASE_REST = 0.35; // A rest this long, in seconds, parts two phrases.
const PHRASE_LONGEST = 24; // Notes; a phrase without a rest is parted here at the latest.
const sungPhrases = new Map();
const singerList = { rows: null, asked: 0 };

/** The voices there are. Asked anew after a while, as the app may be opened later. */
async function readSingers() {
	if (!pi.desk) return [];
	if (!singerList.rows?.length && performance.now() - singerList.asked > 4000) {
		singerList.asked = performance.now();
		singerList.rows = await callMac("singers").catch(() => []);
	}
	return singerList.rows ?? [];
}

/** A sung source's notes in phrases: [{start: seconds, notes}], times from the phrase's start. A held vowel is a note. */
function sungPhrasesOf(src, spb = secondsPerBeat()) {
	const notes = src.notes.toSorted((x, y) => x.at - y.at);
	const phrases = [];
	let end = -Infinity;
	let vowel = "あ";
	notes.forEach((note, i) => {
		const until = Math.min(note.at + note.len, notes[i + 1]?.at ?? Infinity);
		if (until - note.at < 0.02) return;
		const at = note.at * spb;
		const held = !note.word || note.word === "ー";
		const cut = /っ$/.test(note.word || "");
		const word = held ? vowel : note.word.replace(/っ/g, "") || vowel;
		vowel = vowelOfMora(word);
		const phrase = phrases.at(-1);
		const parts = !phrase || at - end > PHRASE_REST || (phrase.notes.length >= PHRASE_LONGEST && at - end > 0.02);
		const into = parts ? { start: at, notes: [] } : phrase;
		if (parts) phrases.push(into);
		const length = (until - note.at) * spb;
		into.notes.push({
			at: +(at - into.start).toFixed(4),
			dur: +(cut ? length * 0.6 : length).toFixed(4),
			midi: note.midi,
			word: word.slice(0, 2),
			...(note.force != null && note.force !== 1 ? { force: note.force } : {}),
			// The singer has a vibrato of its own; only one that was set is added.
			...(note.depth ? { depth: note.depth, rate: note.rate ?? 5.4, after: note.after ?? 0.18 } : {}),
		});
		end = until * spb;
	});
	return phrases;
}

const phraseKey = (singer, notes) => JSON.stringify([singer, notes]);

/** One phrase's sound: {samples, lead}, from this page, this browser or the app. */
function sungPhrase(singer, notes) {
	const key = phraseKey(singer, notes);
	let sound = sungPhrases.get(key);
	if (!sound) {
		sound = fetchSungPhrase(singer, notes, key);
		sound.catch(() => sungPhrases.delete(key));
		sungPhrases.set(key, sound);
		if (sungPhrases.size > 200) sungPhrases.delete(sungPhrases.keys().next().value);
	}
	return sound;
}

async function fetchSungPhrase(singer, notes, key) {
	const digest = shortDigest(key);
	const kept = await pi.files?.list().then((rows) => rows.find((row) => row.id.startsWith(`sung:${digest}:`)));
	if (kept) {
		const samples = (await decodeAudio(await pi.files.get(kept.id))).getChannelData(0);
		return { samples, lead: +kept.id.split(":")[2] };
	}
	const { base64, lead } = await callMac("singPhrase", { singer, notes });
	const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
	const buffer = await decodeAudio({ arrayBuffer: async () => bytes.buffer });
	pi.files
		?.put({ id: `sung:${digest}:${lead}`, name: "歌.wav", type: "audio/wav", use: "clip" }, encodeWav(buffer))
		.then(forgetOldPhrases)
		.catch(() => {});
	return { samples: buffer.getChannelData(0), lead };
}

const PHRASES_KEPT = 200; // Of those no song uses.
/** With how many phrases it is worth reading all songs for the ones they use. */
let phrasesToLookAt = PHRASES_KEPT;

/** The names of the phrases a song sings, by its keys. */
const phrasesOfSong = (song) =>
	Object.entries(song)
		.filter(([key, clip]) => key.startsWith("clip:") && clip?.src?.t === "sing" && clip.src.singer)
		.flatMap(([, { src }]) =>
			sungPhrasesOf(src, 60 / tempoOf(song)).map(({ notes }) => shortDigest(phraseKey(src.singer, notes))),
		);

/** Every edit leaves a phrase behind: the oldest go, but none that the present song, a saved one or a version sings. */
async function forgetOldPhrases() {
	const files = await pi.files.list();
	const rows = files.filter((row) => row.id.startsWith("sung:"));
	if (rows.length <= phrasesToLookAt) return;
	// A song that can't be read may need any of them: then this fails, and all stay.
	const kept = (await keptSongs(files)).filter(([, text]) => text).map(([, text]) => JSON.parse(text));
	const used = new Set([project, ...kept].flatMap(phrasesOfSong));
	const others = rows.filter((row) => !used.has(row.id.split(":")[1])).sort((x, y) => y.added - x.added);
	const gone = others.slice(PHRASES_KEPT);
	for (const { id } of gone) await pi.files.remove(id);
	phrasesToLookAt = rows.length - gone.length + 20;
}

async function singWithApp(src) {
	const out = new Float32Array(Math.ceil((src.len * secondsPerBeat() + 0.6) * SAMPLE_RATE));
	for (const { start, notes } of sungPhrasesOf(src)) {
		const { samples, lead } = await sungPhrase(src.singer, notes);
		const from = Math.round((start - lead) * SAMPLE_RATE);
		for (let i = Math.max(0, -from); i < samples.length && from + i < out.length; i++) out[from + i] += samples[i];
	}
	return out;
}

function singerMenu(onPick) {
	const menu = el("select", { ariaLabel: "歌う人", title: "歌う人", onchange: () => onPick(menu.value) });
	return menu;
}

async function renderSingerMenu(menu, singer) {
	if (!menu) return;
	const fill = (rows, chosen) => {
		menu.replaceChildren(
			el("option", { value: "", textContent: "Mac の声" }),
			...(rows.length
				? [
						el(
							"optgroup",
							{ label: "VOICEVOX" },
							...rows.map((row) => el("option", { value: row.id, textContent: row.name })),
						),
					]
				: [el("option", { value: "none", disabled: true, textContent: "VOICEVOX を起動すると、歌手を選べます" })]),
			...(chosen && !rows.some((row) => row.id === chosen)
				? [el("option", { value: chosen, textContent: "前に選んだ歌手（VOICEVOX を起動してください）" })]
				: []),
		);
		menu.value = chosen;
	};
	fill(singerList.rows ?? [], singer);
	// Another one may be picked while the list is read.
	fill(await readSingers(), menu.value);
	menu.title = menu.value ? "歌う人。公開するときは「VOICEVOX:名前」の表記が必要です" : "歌う人";
}
