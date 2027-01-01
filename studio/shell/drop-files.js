// Takes audio files and folders dropped on the window: a page that has a place for a sound puts the first one there, the DJ page
// where it was dropped (`library/drag-songs.js`), every other page adds them to the songs. Anything else that is dragged, such
// as marked text into a field, is the browser's to drop.

const bringsFiles = (event) => [...event.dataTransfer.types].includes("Files");

addEventListener("dragover", (event) => {
	const kind = songDrag.songs.length ? "songs" : bringsFiles(event) ? "files" : null;
	if (!kind) return;
	// A window over the page takes the drop for the list: what lies behind it can't be seen.
	const isOnDecks = currentPage === "dj" && !document.querySelector("dialog[open]");
	if (isOnDecks ? !dragOverDj(event, kind) : kind === "songs") {
		event.dataTransfer.dropEffect = "none";
		return;
	}
	event.preventDefault();
	event.dataTransfer.dropEffect = "copy";
});

addEventListener("drop", (event) => {
	const { songs } = songDrag;
	const place = songDrag.place ?? { library: true };
	endSongDrag();
	if (songs.length) {
		event.preventDefault();
		putSongs(songs, place);
		return;
	}
	if (!bringsFiles(event)) return;
	event.preventDefault();
	const dropped = droppedThings(event.dataTransfer);
	const { files, folders } = dropped;
	if (!files.length && !folders.length) return;
	if (files.length === 1 && /\.xml$/i.test(files[0].name)) return void openRekordboxImport(files[0]);
	if (currentPage === "gear" && gearView.view === "speaker") dropMeasured(files);
	else if (folders.length || !["daw", "pads"].includes(currentPage)) dropOnSongs(dropped, place);
	else if (currentPage === "daw")
		placeFile(files[0], (id, buffer, name) => addClip({ t: "file", id }, buffer.duration / secondsPerBeat(), name));
	else {
		const i = samplerState.sel;
		placeFile(files[0], (id, _buffer, name) =>
			commit({ ["pad:" + i]: { name: name.slice(0, 12), src: { t: "file", id }, vol: 0.8, mode: "one" } }),
		);
	}
});

pi.onOpen?.(async (files) => {
	// The app may have been started by opening them.
	while (!booted) await new Promise((resolve) => setTimeout(resolve, 100));
	showPage("dj");
	await dropOnSongs({ files, folders: [], things: files }, { library: true });
});

/** Adds what was dropped to the songs, and puts it where it was dropped. */
async function dropOnSongs(dropped, place) {
	$("addD").close();
	const got = await songsOfDrop(dropped);
	if (!got) return;
	tellAdded(got);
	if (place.deck || place.shelf) await putSongs(got.songs, place, true);
}
