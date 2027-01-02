// Dragging songs: rows of the list, and files or folders from Finder, onto a deck, the queue, a playlist or a place in one.
// While something is dragged every place that takes it says so. Esc, or letting go elsewhere, changes nothing. By the keyboard
// the same is done with the row's buttons, Enter and the song's sheet.

/** `kind`: "songs" while rows are dragged, "files" while files are; `songs`: the rows' songs; `place`: where they are now. */
const songDrag = { kind: null, songs: [], place: null, timer: 0, onButton: false };

/** Nothing told of the drag for this long: it went out of the window, or ended there. */
const DRAG_LOST_MS = 900;
const DRAG_LEFT_MS = 120;

$("list").addEventListener("pointerdown", (event) => (songDrag.onButton = !!event.target.closest("button")), true);

function startSongDrag(event, song) {
	// A press on a button that slips a little is still that press.
	if (songDrag.onButton) return event.preventDefault();
	const isPicked = pickedSongs.has(song.id);
	const songs = isPicked ? shownSongs.filter(({ id }) => pickedSongs.has(id)) : [song];
	const ghost = el("div", { className: "ghost" }, songs[0].name);
	if (songs.length > 1) ghost.append(el("small", { textContent: `ほか ${songs.length - 1} 曲` }));
	document.body.append(ghost);
	event.dataTransfer.effectAllowed = "copyMove";
	event.dataTransfer.setData("text/plain", songs.map(({ name }) => name).join("\n"));
	event.dataTransfer.setDragImage(ghost, -12, 14);
	// The browser takes its picture first, and a page that changes at once would end the drag.
	setTimeout(() => {
		ghost.remove();
		if (songDrag.songs === songs) showDropPlaces("songs");
	});
	songDrag.songs = songs;
}

function showDropPlaces(kind) {
	if (songDrag.kind === kind) return;
	songDrag.kind = kind;
	document.body.dataset.drag = kind;
	for (const deck of [deckA, deckB]) {
		const [what, more] = deck.q.sign.children;
		what.textContent = `デッキ${deck.id}に入れる`;
		more.textContent = isSounding(deck) ? "鳴っています。入れ替える前に確かめます" : "";
	}
	renderShelves();
}

/** The drag is over, wherever it ended. */
function endSongDrag() {
	clearTimeout(songDrag.timer);
	markDropPlace(null);
	Object.assign(songDrag, { songs: [], place: null });
	if (!songDrag.kind) return;
	songDrag.kind = null;
	delete document.body.dataset.drag;
	renderShelves();
}

/**
 * Where what is dragged would go: {deck}, {shelf}, a {shelf, at} between two of its rows, or {library} for files that only
 * join the list; nothing where it can't be dropped.
 */
function dropPlaceAt(event) {
	const { target } = event;
	const near = target.closest?.(".deck, .stage");
	if (near) {
		const box = near.getBoundingClientRect();
		// Of the waves the upper half is deck A's.
		const isA = near.matches(".stage") ? event.clientY < box.top + box.height / 2 : near.matches(".a");
		return { deck: isA ? deckA : deckB };
	}
	const chip = target.closest?.("[data-put]");
	if (chip) return { shelf: chip.dataset.put, chip };
	const isInList = !!target.closest?.(".libr .scr");
	if (isInList && isShelfMovable) {
		const row = target.closest("#list tr");
		const order = shelfOrder();
		if (!row) return { shelf: currentShelf, at: order.length };
		const { top, height } = row.getBoundingClientRect();
		const isBelow = event.clientY > top + height / 2;
		// The shelf may also hold songs that are not here now, on a drive that was taken out: they have no row.
		const after = shownSongs[shownSongs.findIndex(({ id }) => id === row.dataset.id) + (isBelow ? 1 : 0)];
		const at = after ? order.indexOf(after.id) : order.length;
		return { shelf: currentShelf, at, row, isBelow };
	}
	return songDrag.kind === "files" ? { library: true } : null;
}

const DROP_MARKS = ["dropon", "dropa", "dropb"];
function markDropPlace(place) {
	for (const marked of document.querySelectorAll(".dropon, .dropa, .dropb")) marked.classList.remove(...DROP_MARKS);
	if (!place) return;
	place.deck?.q.sign.classList.add("dropon");
	place.chip?.classList.add("dropon");
	place.row?.classList.add(place.isBelow ? "dropb" : "dropa");
	if (place.library) $("v-dj").querySelector(".libr").classList.add("dropon");
}

const SCROLLS_NEAR = 34;
/** The list follows a drag that is held near its edge. */
function scrollWhileDragging({ clientX, clientY }) {
	const list = songScroller();
	const { left, right, top, bottom } = list.getBoundingClientRect();
	if (clientX < left || clientX > right || clientY < top || clientY > bottom) return;
	if (clientY < top + SCROLLS_NEAR) list.scrollTop -= 12;
	else if (clientY > bottom - SCROLLS_NEAR) list.scrollTop += 12;
}

/** Follows a drag over the DJ page; answers whether it may be dropped here. */
function dragOverDj(event, kind) {
	showDropPlaces(kind);
	clearTimeout(songDrag.timer);
	songDrag.timer = setTimeout(kind === "files" ? endSongDrag : () => markDropPlace(null), DRAG_LOST_MS);
	const place = dropPlaceAt(event);
	songDrag.place = place;
	markDropPlace(place);
	scrollWhileDragging(event);
	return !!place;
}

addEventListener("dragleave", (event) => {
	// Out of the window, as some browsers tell it; one that tells the same between two parts of the page goes on at once.
	if (event.relatedTarget || songDrag.kind !== "files") return;
	clearTimeout(songDrag.timer);
	songDrag.timer = setTimeout(endSongDrag, DRAG_LEFT_MS);
});
addEventListener("dragend", endSongDrag);

/** Puts songs where they were dropped. More than one on a deck: the first plays there, the others come next. */
async function putSongs(songs, { deck, shelf, at }, isFromFiles = false) {
	if (!songs.length) return;
	if (deck) {
		if (songs.length > 1 && !isFromFiles) queueSongs([...songs.slice(1), ...queuedSongs()]);
		await loadDeck(deck, songs[0]);
	} else if (shelf === "next") {
		const isMove = songs.every(({ id }) => songQueue.includes(id));
		queueSongs(songs, at);
		if (!isMove)
			showToast(
				songs.length === 1
					? `「${songs[0].name}」を次に流します。`
					: `${songs.length} 曲を、次に流す曲に入れました。`,
			);
	} else if (shelf === "new") {
		const name = await confirmDialog("プレイリストの名前", "作る", "新しいプレイリスト");
		if (name === false) return;
		const key = await makePlaylist(name.trim() || "新しいプレイリスト", songs);
		if (key) showShelf(key);
	} else if (shelf) await putInPlaylist(shelf, songs, at ?? null);
}
const queuedSongs = () => songQueue.map((id) => allSongs().find((song) => song.id === id)).filter(Boolean);
