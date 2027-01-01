// The song queue, tonight's play history, and Auto DJ, which picks and mixes the next song.

// Tonight's play history, stored by date.
const tonightKey = () => {
	const date = new Date(Date.now() - 6 * 36e5);
	return `set:${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

const NIGHTS_KEPT = 60;
/** The most characters all nights together may take, a fifth of what a project holds: a show that plays all day fills a night. */
const NIGHTS_CHARS_MAX = 200_000;
function notePlayedSong(song) {
	const key = tonightKey();
	const played = project[key]?.songs || [];
	if (played.at(-1)?.[1] === song.id) return;
	const tonight = { songs: [...played, [Date.now(), song.id, song.name, song.artist || ""]].slice(-400) };
	// Nothing shows the nights long past: the oldest go, by their number and by the room they take.
	const newestFirst = Object.keys(project)
		.filter((name) => name.startsWith("set:") && name !== key)
		.sort()
		.reverse();
	let room = NIGHTS_CHARS_MAX - JSON.stringify(tonight).length;
	const past = {};
	newestFirst.forEach((name, i) => {
		room -= JSON.stringify(project[name]).length;
		if (i >= NIGHTS_KEPT || room < 0) past[name] = null;
	});
	commit({ ...past, [key]: tonight }, false);
}

let songQueue = [];
let autoDjOn = false;
let loadingNext = false;
const autoDjHistory = [];
/**
 * Songs the auto DJ could not load, by id, with the time each may be tried again. A disk or a folder may be away for a
 * moment, so none is given up here: which songs can't be played at all is the library's to say (`dud`). A load that
 * succeeds shows that the songs can be read again, and all are forgotten.
 */
const triedInVain = new Map();
let TRY_LOADING_AGAIN_MS = 20_000;
const mayBeLoaded = (song) => !song.dud && !isAway(song) && !(triedInVain.get(song.id) > performance.now());

// The queue is kept as `queue`, song ids in order, so that a show goes on in its order after the page was opened anew.
// `songQueue` has the songs this browser can play. The others (a file kept in another browser, a folder that could not
// be read) stay in what is kept, each behind the song it followed, and come back once they are found.
let keptQueue = "[]";
let queueAsKept = [];
const isSongHere = (id) => allSongs().some((song) => song.id === id);

function wholeQueue() {
	const hereThen = new Set(JSON.parse(keptQueue));
	const whole = [...songQueue];
	let place = 0;
	for (const id of queueAsKept) {
		if (whole.includes(id)) place = whole.indexOf(id) + 1;
		// Taken out by hand only when it could still be seen: a folder may be away for a moment.
		else if (!hereThen.has(id) || !isSongHere(id)) whole.splice(place++, 0, id);
	}
	return whole;
}
function keepSongQueue() {
	const queue = JSON.stringify(songQueue);
	if (!booted || queue === keptQueue) return;
	queueAsKept = wholeQueue();
	keptQueue = queue;
	commit({ queue: queueAsKept.length ? queueAsKept : null }, false);
	renderShelves();
}
function restoreSongQueue() {
	queueAsKept = Array.isArray(project.queue) ? project.queue.filter(isText) : [];
	songQueue = queueAsKept.filter(isSongHere);
	keptQueue = JSON.stringify(songQueue);
	renderSongList();
}
/** A song that was deleted waits for nothing. */
function forgetQueuedSong(id) {
	songQueue = songQueue.filter((one) => one !== id);
	queueAsKept = queueAsKept.filter((one) => one !== id);
}
/** Songs have come (a folder was read, a file was added): those of the queue among them take their place again. */
function findQueuedSongs() {
	const found = wholeQueue().filter(isSongHere);
	if (found.length === songQueue.length) return;
	songQueue = found;
	renderDj();
}
setInterval(keepSongQueue, 500);

function toggleQueued(song) {
	const i = songQueue.indexOf(song.id);
	if (i < 0) songQueue.push(song.id);
	else songQueue.splice(i, 1);
	queueChanged();
}
function queueChanged() {
	renderShelves();
	renderSongList();
	renderDj();
}
/** Puts songs into the queue, at its end or before the one at `place`; those that are in it already move there. */
function queueSongs(songs, place = songQueue.length) {
	const ids = [...new Set(songs.map((song) => song.id))];
	const before = songQueue.slice(0, place).filter((id) => !ids.includes(id));
	songQueue = [...before, ...ids, ...songQueue.slice(place).filter((id) => !ids.includes(id))];
	queueChanged();
}

/** The song that waits for the deck that is free first, by its id. It stands at the head of the queue meanwhile. */
let songInWaiting = null;
/** A deck that was only stopped for a moment keeps its song. */
const DECK_FREE_AFTER_MS = 1000;
let deckFreeSince = 0;

/** Both decks sound: neither song is cut off, this one goes on the deck that is free first. */
function lineUpSong(song) {
	queueSongs([song], 0);
	songInWaiting = song.id;
	showToast(`2つとも鳴っています。「${song.name}」は先に空いたデッキに入ります。`, false, [
		"やめる",
		() => {
			songQueue = songQueue.filter((id) => id !== song.id);
			queueChanged();
		},
	]);
}
/** Loads the waiting song. With the auto DJ on it is that one's next song anyway, as the first of the queue. */
function loadSongInWaiting() {
	if (!songQueue.includes(songInWaiting)) songInWaiting = null;
	const deck = [deckA, deckB].find((one) => !one.playing && !one.scr && !one.loading);
	if (!songInWaiting || autoDjOn || activeFade || !deck) {
		deckFreeSince = 0;
		return;
	}
	deckFreeSince ||= performance.now();
	if (performance.now() - deckFreeSince < DECK_FREE_AFTER_MS) return;
	const song = allSongs().find((one) => one.id === songInWaiting);
	songInWaiting = null;
	if (song) loadDeck(deck, song);
}

function chooseNextSong() {
	// A queued song keeps its place until it is on a deck: one that can't be read now is passed over, not lost.
	for (const id of songQueue) {
		const queued = allSongs().find((song) => song.id === id);
		if (queued && mayBeLoaded(queued)) return queued;
	}
	if (currentShelf.startsWith("list:")) {
		const ids = (project[currentShelf]?.ids || []).filter((id) => {
			const listed = allSongs().find((song) => song.id === id);
			return listed && mayBeLoaded(listed);
		});
		const i = ids.indexOf(deckOnAir()?.track?.id ?? autoDjHistory.at(-1));
		if (ids.length > 1) return allSongs().find((song) => song.id === ids[(i + 1) % ids.length]);
	} // A playlist plays in its own order.
	// The queue's own shelf is empty when it comes to this: then any song may be next.
	const isAnyShelf = ["all", "next"].includes(currentShelf);
	const here = isAnyShelf ? allSongs() : allSongs().filter(shelfTest());
	const own = (isAnyShelf ? [...localSongs, ...folderSongs] : here).filter((song) => song.file);
	const all = (own.length >= 3 ? own : here).filter(
		(song) => mayBeLoaded(song) && deckA.track?.id !== song.id && deckB.track?.id !== song.id,
	);
	const recent = new Set(autoDjHistory.slice(-Math.max(1, Math.floor(all.length * 0.7))));
	const pool = all.filter((song) => !recent.has(song.id));
	const worth = (song) => {
		const match = matchWithPlaying({
			...song,
			bpm: song.bpm || songFacts(song).bpm,
			key: song.key || songFacts(song).key,
		});
		return (match.bpm ? 3 : 0) + (match.key ? 2 : 0) + Math.random();
	};
	return (pool.length ? pool : all).sort((a, b) => worth(b) - worth(a))[0] ?? null;
}

function setAutoDj(on) {
	autoDjOn = on;
	if (on) {
		ensureAudio();
		deckOnAir()?.setLoop(null);
		showToast("おまかせDJを始めました。曲の終わりが近づくと、次の曲へ自動でつなぎます。");
		tickAutoDj();
	} else showToast("おまかせDJを止めました。");
	renderDj();
}

async function tickAutoDj() {
	if (!autoDjOn || activeFade || loadingNext) return;
	const deck = deckOnAir();
	const fill = async (deck) => {
		const song = chooseNextSong();
		if (!song) {
			// Songs that could not be read are tried again after their pause: until then there is nothing to say.
			if ([...triedInVain.values()].some((again) => again > performance.now())) return false;
			setAutoDj(false);
			showToast("つなげる曲がありません。曲を追加してください。", true);
			return false;
		}
		loadingNext = true;
		try {
			await deck.load(song, () => !isSounding(deck));
			// The person put another song on this deck meanwhile, or started the one that was on it.
			if (deck.track !== song) return false;
			songQueue = songQueue.filter((id) => id !== song.id);
			triedInVain.clear();
			commit({ ["deck:" + deck.id]: song.id }, false);
			return true;
		} catch {
			triedInVain.set(song.id, performance.now() + TRY_LOADING_AGAIN_MS);
			return false;
		} finally {
			loadingNext = false;
			renderSongList();
		}
	};
	if (!deck) {
		const fresh = [deckA, deckB].find((x) => x.fresh && x.buffer) ?? deckA;
		if (!fresh.fresh && !(await fill(fresh))) return;
		if (!autoDjOn || deckOnAir()) return;
		setCrossfade(fresh === deckA ? 0 : 1);
		fresh.play();
		return;
	}
	const other = deck.other;
	if (!other.playing && !other.fresh && !other.loading) {
		await fill(other);
		return;
	}
	if (other.fresh && !other.playing && !other.loading && deck.left < (mixBeats * 60) / deck.pace + 1) startAutoMix();
	// Returns slowly to the song's own tempo, so that a long night does not drift away from it.
	else if (!deck.sync && !other.playing && Math.abs(deck.pct) > 0.01)
		deck.setPct(Math.abs(deck.pct) < 0.06 ? 0 : deck.pct - Math.sign(deck.pct) * 0.05, false);
}

setInterval(() => {
	tickAutoDj();
	loadSongInWaiting();
	const button = $("auto");
	if (!activeFade && button.dataset.t !== autoDjStatus()) renderDj();
}, 250);

const autoDjStatus = () => {
	const deck = deckOnAir();
	if (!deck) return "デッキAから始める";
	const other = deck.other;
	return !autoDjOn
		? `デッキ${other.id}へつなぐ`
		: other.fresh && other.track
			? `今すぐ「${other.track.name}」へ（自動まで ${deck.left === Infinity ? "ループ中" : formatTime(Math.max(0, deck.left - (mixBeats * 60) / deck.pace))}）`
			: "次の曲を準備中";
};
