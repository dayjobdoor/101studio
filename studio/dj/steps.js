// Undo on the DJ page: cues, beat grids, playlists and the queue. The project's own undo is for the song in work, and a step
// back there must not follow from a slip here.

/** What was done, the last at the end: {words, undo, redo}; `words` name it for "Took back: …". */
const djSteps = { done: [], undone: [] };
const DJ_STEPS_KEPT = 80;

function noteDjStep(step) {
	djSteps.done.push(step);
	if (djSteps.done.length > DJ_STEPS_KEPT) djSteps.done.shift();
	djSteps.undone.length = 0;
	return step;
}

/** Takes a step back: the last one, or `step` where a message offers just that. */
async function undoDjStep(step = djSteps.done.at(-1)) {
	const at = djSteps.done.indexOf(step);
	if (at < 0) return showToast("これ以上は戻せません。");
	djSteps.done.splice(at, 1);
	if ((await step.undo()) === false) return;
	djSteps.undone.push(step);
	showToast(`元に戻しました: ${step.words}`);
}
async function redoDjStep() {
	const step = djSteps.undone.pop();
	if (!step) return showToast("やり直せる操作はありません。");
	if ((await step.redo()) === false) return;
	djSteps.done.push(step);
	showToast(`やり直しました: ${step.words}`);
}
/** ⌘Z and the finder: what is undone goes by the page. */
const undoHere = () => (currentPage === "dj" ? undoDjStep() : undoChange());
const redoHere = () => (currentPage === "dj" ? redoDjStep() : redoChange());
/** The button for a message about `step`. */
const offerUndo = (step) => ["戻す", () => undoDjStep(step)];

/** A deck shows the cues its song has in the project: it would write its own over them with the next one that is set. */
function takeCuesFromProject(changes) {
	for (const deck of [deckA, deckB]) {
		const key = deck.track && cuesKey(deck.track);
		if (!key || !(key in changes)) continue;
		const { cue = 0, hot = [] } = project[key] ?? {};
		deck.cue = cue;
		deck.hot = deck.hot.map((_, i) => hot[i] ?? null);
	}
	renderDj();
}

/** Changes keys of the project as a step of this page; nothing when it could not be saved. */
async function commitDjStep(changes, words) {
	const before = previousValues(changes);
	if (isSame(before, changes) || !(await commit(changes, false))) return null;
	takeCuesFromProject(changes);
	const put = (from, to) => async () => {
		// Changed again since, here or by an agent: going back would lose that.
		if (!isSame(from, previousValues(from))) {
			showToast("そのあとに変わったので、戻せませんでした。", true);
			return false;
		}
		if (!(await commit(to, false))) return false;
		takeCuesFromProject(to);
		return true;
	};
	return noteDjStep({ words, undo: put(changes, before), redo: put(before, changes) });
}

/* ---- cues ---- */

/** The decks that have this song. */
const decksWith = (song) => [deckA, deckB].filter((deck) => deck.track && songKey(deck.track) === songKey(song));

/** Sets a song's cue: `slot` 0-7 a hot cue, "cue" the cue point; `at` null takes a hot cue out. Also when no deck has it. */
function putCue(song, slot, at) {
	const decks = decksWith(song);
	const kept = project[cuesKey(song)] ?? {};
	const one = decks[0] ?? {
		track: song,
		cue: kept.cue || 0,
		hot: Array.from({ length: 8 }, (_, i) => kept.hot?.[i] ?? null),
	};
	for (const deck of decks.length ? decks : [one])
		if (slot === "cue") deck.cue = at;
		else deck.hot[slot] = at;
	saveCues(one);
	renderDj();
}

function noteCueStep(song, slot, before, after) {
	if (before === after) return null;
	const words =
		slot === "cue"
			? "頭出しの位置"
			: before == null
				? `キュー ${slot + 1} を付けた`
				: after == null
					? `キュー ${slot + 1} を消した`
					: `キュー ${slot + 1} の位置`;
	return noteDjStep({ words, undo: () => putCue(song, slot, before), redo: () => putCue(song, slot, after) });
}

/* ---- the beat grid ---- */

const GRID_OF_DECK = ["bpm", "off", "grid", "beats", "down", "sure"];
const GRID_OF_SONG = ["bpm", "off", "grid", "beats", "down", "downBeat", "sure"];
const pick = (from, fields) => Object.fromEntries(fields.map((field) => [field, from[field]]));

/** A deck's grid as it is, to be put back: on the deck, in the song as it is prepared, and in the project. */
const gridOf = (deck) => {
	const song = deck.track;
	const prepared = songCache.get(song);
	return {
		deck: pick(deck, GRID_OF_DECK),
		prepared: prepared && pick(prepared, GRID_OF_SONG),
		bpm: song.bpm,
		fix: deepCopy(project[fixKey(song)]),
	};
};
async function putGrid(song, grid) {
	const prepared = songCache.get(song);
	// Without what was known of it the song is prepared anew, from what the project says.
	if (prepared && grid.prepared) Object.assign(prepared, grid.prepared);
	else songCache.delete(song);
	song.bpm = grid.bpm;
	for (const deck of decksWith(song)) {
		deck.anchor();
		deck.loop = deck.slip = null;
		if (deck.src?.s) deck.src.s.loop = false;
		Object.assign(deck, grid.deck);
	}
	if (!(await commit({ [fixKey(song)]: grid.fix }, false))) return false;
	for (const deck of decksWith(song)) followGrid(deck);
	return true;
}
/** After a deck's grid changed: what goes by the beat goes by the new one. */
function followGrid(deck) {
	if (deck.sync) deck.setSync(true);
	else if (deck.other.sync) deck.other.setSync(true);
	renderSongList();
	renderDj();
}
