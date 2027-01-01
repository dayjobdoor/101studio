// The songs of the library: adding, storing, analysing and loading them, and their facts (BPM, key, length).

const localSongs = [];
const songCache = new Map();
const decodeAudio = async (file) =>
	new OfflineAudioContext(2, 1, SAMPLE_RATE).decodeAudioData(await file.arrayBuffer());
let projectSongs = [];
let songSortKey = null;
let songSortAscending = true;
const allSongs = () => [...projectSongs, ...localSongs, ...folderSongs, ...BUILTIN_SONGS];

const rememberAnalysis = (song, buffer, result) => {
	const analysis = {
		v: ANALYSIS_VERSION,
		bpm: result.tempo.bpm,
		off: +result.tempo.off.toFixed(4),
		sure: result.tempo.sure,
		live: !!result.tempo.beats,
		key: result.key,
		cents: result.cents,
		tight: result.tight,
		dur: Math.round(buffer.duration),
		...(result.hits
			? { en: +clamp((result.hits.length / Math.max(20, buffer.duration) - 1) / 6, 0, 1).toFixed(3) }
			: {}),
		...Object.fromEntries(
			["title", "artist", "album", "albumArtist", "genre", "year", "comment"].flatMap((field) => {
				const value = song.id3?.[field] ?? analysisOf(song)?.[field];
				return value ? [[field, value]] : [];
			}),
		),
	};
	keepAnalysis(fileKey(song), analysis);
	if (song.dir) followChangedFiles([song]).then(renderSongList);
};

// A folder, a disk or the server may be away for a while: a song that can't be read is tried again, later each time. Only
// one that is read and whose sound can't be opened, again and again, is called unplayable.
const SONG_TRIES = 3;
const TRY_AGAIN_MS = 2000;
const READ_AGAIN_MS = 500;
const READ_AGAIN_MAX_MS = 300_000;
const isReadable = (song) => !!song.file && !song.dud && !isAway(song) && !(song.waitsUntil > performance.now());
function tryAgainAfter(song, ms) {
	song.waitsUntil = performance.now() + ms;
	setTimeout(studySongs, ms + 50);
}
function noteFailedReading(song) {
	song.failures = (song.failures ?? 0) + 1;
	song.dud = song.failures >= SONG_TRIES;
	if (!song.dud) tryAgainAfter(song, TRY_AGAIN_MS);
}
/** A song's file could not be read; what is wrong is not its sound. */
const unreadSong = (words) => Object.assign(new Error(words), { isUnread: true });
/** A song's bytes for the work behind the scenes; nothing while they can't be read. */
async function bytesOfSong(song) {
	try {
		const bytes = await song.file.arrayBuffer();
		song.readWait = 0;
		return bytes;
	} catch {
		song.readWait = Math.min(READ_AGAIN_MAX_MS, song.readWait ? song.readWait * 2 : READ_AGAIN_MS);
		tryAgainAfter(song, song.readWait);
		return null;
	}
}
/** Its sound was opened and worked on: what failed before counts no more. */
function noteOpenedSong(song) {
	song.failures = 0;
	song.dud = false;
}

// Analyses every added song in the background, one at a time.
let studying = null;

async function studySongs() {
	if (studying) return;
	try {
		for (;;) {
			const song = [...localSongs, ...folderSongs].find(
				(song) => isReadable(song) && analysisOf(song)?.v !== ANALYSIS_VERSION,
			);
			if (!song) break;
			studying = song;
			renderSongList();
			const bytes = await bytesOfSong(song);
			if (!bytes) continue;
			try {
				const tags = listedTags(new Uint8Array(bytes));
				Object.assign(song, { id3: tags });
				adoptFileStats(song, new Uint8Array(bytes));
				if (pi.files) await keepCover(song, new Uint8Array(bytes)).catch(() => {});
				const buffer = await decodeAudio({ arrayBuffer: () => bytes });
				rememberAnalysis(
					song,
					buffer,
					await runInWorker({ kind: "file", ch: buffer.getChannelData(0).slice(), sr: buffer.sampleRate }),
				);
				await measureSong(song, buffer);
				withSongName(song);
				noteOpenedSong(song);
			} catch {
				noteFailedReading(song);
			}
		}
	} finally {
		studying = null;
		renderSongList();
	}
}

async function prepareSong(item) {
	const key = item.file || item.buffer ? item : JSON.stringify(item) + tuningKey(false);
	if (songCache.has(key)) {
		const cached = songCache.get(key);
		songCache.delete(key);
		songCache.set(key, cached);
		return cached;
	}
	let got;
	if (item.buffer) {
		const result = await runInWorker({
			kind: "scan",
			ch: item.buffer.getChannelData(0).slice(),
			sr: item.buffer.sampleRate,
		});
		got = { ...result, buffer: item.buffer, bpm: item.bpm, off: 0, grid: 4 };
	} else if (item.file) {
		const buffer = await decodeAudio(item.file);
		const fix = project[fixKey(item)] || {};
		const known = analysisOf(item)?.bpm;
		const fold = !fix.bpm && !fix.hint && known && countedBpm(known) !== known ? countedBpm(known) : undefined;
		const result = await runInWorker({
			kind: "file",
			ch: buffer.getChannelData(0).slice(),
			sr: buffer.sampleRate,
			hint: fix.hint ?? fold,
			near: fix.near,
		});
		noteOpenedSong(item);
		const tempo = {
			...result.tempo,
			grid: 1,
			...(fix.bpm
				? { ...fix, beats: null }
				: fix.hint
					? { sure: true, down: fix.down, grid: fix.down != null ? 4 : 1 }
					: result.bar.sure > 0.8
						? result.tempo.beats
							? { grid: 4, downBeat: result.bar.down }
							: { grid: 4, off: result.tempo.off + (result.bar.down * 60) / result.tempo.bpm }
						: {}),
		};
		if (!fold) rememberAnalysis(item, buffer, result);
		got = {
			...result,
			buffer,
			bpm: tempo.bpm,
			off: tempo.off,
			grid: tempo.grid,
			sure: tempo.sure,
			beats: tempo.beats,
			down: tempo.down,
			downBeat: tempo.downBeat,
		};
		item.bpm = tempo.bpm;
		renderSongList();
	} else {
		const result = await runInWorker({
			kind: "render",
			item: JSON.parse(JSON.stringify(item)),
			tune: { a4: 440, just: project.just ? 1 : 0, root: project.root ?? null },
		});
		got = { ...result, buffer: createBuffer(result.chs), off: 0, grid: 4 };
	}
	songCache.set(key, got);
	while (songCache.size > 3) songCache.delete(songCache.keys().next().value);
	return got;
}

let lastDeck = null;

/** From here on a fader lets a deck through that a room would hear. */
const HEARD_FROM = 0.02;
/** Whether a deck can be heard by the others: it plays, and no fader holds it back. In a blend both decks are. */
function isSounding(deck) {
	if (!deck.playing) return false;
	if (activeFade) return true;
	const reach = deck === deckA ? 1 - crossfade : crossfade;
	return deck.p.vol > HEARD_FROM && reach > HEARD_FROM;
}

/** The deck a song goes to when none was named: one that can't be heard, best one that stands still; none when both sound. */
function pickFreeDeck() {
	const other = lastDeck === deckA ? deckB : deckA;
	const free = [other, other.other].filter((deck) => !isSounding(deck));
	return free.find((deck) => !deck.playing) ?? free[0] ?? null;
}

/** Puts a song on a deck; without a deck (both sound) it waits for the one that is free first. */
async function loadDeck(deck, item) {
	if (!deck) return lineUpSong(item);
	const mayStop = isSounding(deck);
	if (
		mayStop &&
		!(await confirmDialog(
			`デッキ${deck.id}は今鳴っています。「${item.name}」に入れ替えますか？ 音が止まります。`,
			"入れ替える",
		))
	)
		return;
	if (activeFade) {
		// One of the two is cut short: the other has the room at once, not half of it.
		stopAutoMix();
		if (deck.playing) setCrossfade(deck === deckA ? 1 : 0);
	}
	showToast(`「${item.name}」を準備しています…`);
	try {
		// Preparing takes a moment: a deck that was started meanwhile keeps its song.
		if ((await deck.load(item, () => mayStop || !isSounding(deck))) === false) return lineUpSong(item);
		lastDeck = deck;
		commit({ ["deck:" + deck.id]: item.id }, false);
		songQueue = songQueue.filter((x) => x !== item.id);
		showToast(`「${item.name}」をデッキ${deck.id}に入れました。`);
		renderSongList();
	} catch (error) {
		showToast(
			error.isUnread
				? `「${item.name}」を読めませんでした。${error.message}`
				: item.file
					? `「${item.name}」を読み込めませんでした。対応していない形式か、壊れている可能性があります。`
					: `「${item.name}」を作れませんでした: ${error.message}`,
			true,
		);
		if (error.isUnread) lookForDrives();
	}
}

const storedFile = (row) => ({
	name: row.name,
	size: row.size,
	type: row.type,
	arrayBuffer: async () => {
		const blob = await pi.files.get(row.id);
		if (!blob) throw unreadSong("保存した音声が見つかりません。");
		return blob.arrayBuffer();
	},
});

async function restoreStoredSongs() {
	if (!pi.files) return;
	await loadFacts();
	try {
		for (const row of (await pi.files.list()).reverse())
			if (row.use === "library" && !localSongs.some((song) => song.id === row.id))
				localSongs.unshift(withSongName({ id: row.id, name: row.name, file: storedFile(row), kept: true }));
		studySongs();
	} catch {
		showToast("保存した曲を読み出せませんでした。画面を読み込み直してください。", true);
	}
	renderSongList();
	renderSongSelect();
}

async function removeSong(song) {
	const question = pi.files
		? `「${song.name}」を一覧から削除しますか？ この端末に保存した音声も消えます（元のファイルは残ります）。`
		: `「${song.name}」を一覧から削除しますか？`;
	if (!(await confirmDialog((await warningOfUse(song.id, song.name)) + question, "削除する"))) return;
	localSongs.splice(localSongs.indexOf(song), 1);
	forgetQueuedSong(song.id);
	songCache.delete(song);
	renderSongList();
	renderSongSelect();
	// A mix of this session has no file yet.
	if (song.file) {
		pi.files?.remove("fp:" + fileKey(song)).catch(() => {});
		delete songFactsKept.analyses[fileKey(song)];
		forgetLoudness(fileKey(song));
		forgetCover(fileKey(song));
	}
	if (song.kept) await pi.files.remove(song.id).catch(() => showToast("保存した音声を消せませんでした。", true));
}

/** A key as the list writes it: "Am", "F#", "Bb". */
const KEY_NAME = /^[A-G][#b]?m?$/;

// Harmonic match on the circle of fifths: the same key, its relative, or one step away.
const circleOfFifths = (candidate, shift = 0) => {
	const key = candidate?.key || "";
	if (!KEY_NAME.test(key)) return null;
	const minor = key.endsWith("m");
	const pitchClass = mod(pitchClassOf(key) + (minor ? 3 : 0) + shift, 12);
	return { n: (pitchClass * 7) % 12, minor };
};

// The key `semi` semitones up, written the same way: "Am" and 2 is "Bm".
const shiftedKey = (key, semi) =>
	KEY_NAME.test(key || "") && semi
		? NOTE_NAMES[mod(pitchClassOf(key) + semi, 12)] + (key.endsWith("m") ? "m" : "")
		: key || "";

function matchWithPlaying(song) {
	const deck = deckOnAir();
	if (!deck || deck.track?.id === song.id) return {};
	const playingWheel = circleOfFifths({ key: deck.keyName }, deck.lock ? 0 : Math.round(12 * Math.log2(deck.rate)));
	const candidateKey = circleOfFifths(song);
	const steps = playingWheel && candidateKey ? mod(playingWheel.n - candidateKey.n, 12) : -1;
	return {
		key: steps === 0 || (playingWheel?.minor === candidateKey?.minor && (steps === 1 || steps === 11)),
		bpm: !!song.bpm && [1, 0.5, 2].some((multiple) => Math.abs((deck.pace * multiple) / song.bpm - 1) <= 0.16),
	};
}

// 142 and 71 BPM are both correct counts. A library of reggae and hip hop counts slow, one of house fast. `project.count`
// ("slow", "fast", "asis") overrides the guess.
let slowShelfCache = null;

const countsSlow = () => {
	if (project.count === "slow") return true;
	if (project.count === "fast" || project.count === "asis") return false;
	if (slowShelfCache == null) {
		const known = [...localSongs, ...folderSongs].map((song) => song.file && analysisOf(song)).filter(Boolean);
		slowShelfCache = known.length >= 6 && known.filter((one) => one.bpm < 112).length / known.length > 0.55;
	}
	return slowShelfCache;
};

const countedBpm = (bpm) =>
	!bpm ? bpm : countsSlow() && bpm >= 122 ? bpm / 2 : project.count === "fast" && bpm < 88 ? bpm * 2 : bpm;

const songStatus = (song) =>
	isAway(song)
		? "いまは読めません"
		: song.saving
			? "保存中"
			: song.dud
				? "再生できません"
				: studying === song
					? "解析中"
					: song.buffer || song.file
						? pi.files && !song.kept
							? "未保存"
							: ""
						: projectSongs.includes(song)
							? "Pi 作"
							: "内蔵";

const songFacts = (song) => {
	if (!song.file) return song;
	const tags = project["tag:" + fileKey(song)];
	const fix = project[fixKey(song)] || {};
	const analysis = analysisOf(song) || {};
	return {
		...analysis,
		...(analysis.bpm ? { bpm: +countedBpm(analysis.bpm).toFixed(2) } : {}),
		...fix,
		...(fix.hint ? { bpm: fix.hint } : {}),
		...(tags?.key ? { key: tags.key } : {}),
	};
};

const songLength = (song) =>
	song.file
		? songFacts(song).dur
		: song.buffer
			? song.buffer.duration
			: ((Array.isArray(song.sections) && song.sections.length
					? song.sections.reduce((sum, section) => sum + clamp(section?.bars | 0, 1, 64), 0)
					: 64) *
					240) /
				(song.bpm || 120);
