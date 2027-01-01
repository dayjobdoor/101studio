// Starts the page once the project has loaded, and re-renders when the project changes.

let projectLoaded = false;
let booted = false;
let lastLinkedFolders = "";

pi.state.watch((saved) => {
	project = saved || {};
	applyTuning();
	const before = new Set(projectSongs.map((song) => song.id));
	projectSongs = entriesOf("track:")
		.map((song) => ({ ...song, name: String(song.name || song.id).slice(0, 80) }))
		.reverse();
	const fresh = projectSongs.find((song) => !before.has(song.id));
	if (fresh && projectLoaded) {
		selectedSongId = fresh.id;
		showToast(`「${fresh.name}」が一覧に届きました。`);
	}
	for (let i = 0; i < 32; i++) {
		const pad = padAt(i);
		if (pad)
			Promise.resolve(pad.src)
				.then(ensureSource)
				.catch(() => {});
	}
	slowShelfCache = null;
	for (const song of [...localSongs, ...folderSongs]) withSongName(song);
	const folderSignature = JSON.stringify(linkedFolders().map((folder) => folder.path));
	if (folderSignature !== lastLinkedFolders) {
		lastLinkedFolders = folderSignature;
		if (booted) followLinkedFolders();
	}
	// Each on its own: a value one of them can't draw must not keep the others from following.
	for (const follow of [
		renderShelves,
		renderSongList,
		renderSongSelect,
		applySamplerFx,
		followDaw,
		renderSampler,
		renderDj,
		renderVoice,
		followRouting,
	])
		try {
			follow();
		} catch (error) {
			console.error(error);
		}
});

$("sSwing").oninput = (event) => ($("sSw").textContent = event.target.value + "%");
document.querySelectorAll("[data-only]").forEach((x) => (x.hidden = (x.dataset.only === "kept") !== !!pi.files));

if (pi.handOver) {
	$("ask").textContent = "Pi に渡す";
	$("ask").title = "Pi の入力欄に入れます。送る前に直せます";
}

if (!pi.files || !window.MediaRecorder) $("rec").hidden = true;
showPage("home");
requestAnimationFrame(renderFrame);
runHubLoop();
runGearLine();
