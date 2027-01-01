// Brings playlists, cues, beat grids, stars and plays over from rekordbox (`rekordbox.js`). Nothing in the songs' files is
// touched, and nothing that was set here is written over. It is one step, so ⌘Z takes all of it back.

/** `data`: the collection that was read; `found`: its tracks that are songs here, with those songs. */
const rekordbox = { data: null, found: new Map(), job: 0 };

/** As much of the project as an import may fill; the rest is for what the person makes (`PROJECT_MAX`). */
const IMPORT_ROOM = 700_000;

const homeless = (place) => place.replace(/^\/Users\/[^/]+(?=\/)/, "~");
/** Where a song of a linked folder lies, as the Mac says it. */
function placeOfSong(song) {
	const path = song.id.slice(2);
	const given = givenFolderAt(path);
	const place = given ? given.path + path.slice(given.id.length + 1) : `~/Music/${path}`;
	return homeless(place).normalize("NFC");
}
const nameAndSize = (name, size) => `${name.normalize("NFC")}|${size}`;

/** Which tracks are songs here: by their place, else as the same file in another one, as a USB drive has copies. */
function findTracks(tracks) {
	const byPlace = new Map();
	const byFile = new Map();
	for (const song of [...localSongs, ...folderSongs]) {
		if (!song.file) continue;
		byFile.set(nameAndSize(song.file.name, song.file.size), song);
		if (song.dirs) byPlace.set(placeOfSong(song), song);
	}
	const found = new Map();
	for (const track of tracks.values()) {
		const song = byPlace.get(homeless(track.place)) ?? byFile.get(nameAndSize(track.file, track.size));
		if (song) found.set(track, song);
	}
	return found;
}

const hasCues = (track) => track.cue != null || track.hot.some((at) => at != null);

async function openRekordboxImport(file) {
	const job = ++rekordbox.job;
	Object.assign(rekordbox, { data: null, found: new Map() });
	$("addD").close();
	$("rbC").hidden = $("rbGo").hidden = true;
	$("rbS").textContent = `「${file.name}」を読んでいます…`;
	showDialog($("rbD"));
	try {
		const data = await readRekordbox(await file.text());
		if (job !== rekordbox.job) return;
		rekordbox.data = data;
		renderRekordbox();
	} catch {
		if (job !== rekordbox.job) return;
		$("rbS").textContent =
			"rekordbox のコレクションではないようです。rekordbox の「コレクションをxml形式でエクスポート」で作ったファイルを選んでください。";
	}
}

function renderRekordbox() {
	const { data } = rekordbox;
	if (!data) return;
	const found = (rekordbox.found = findTracks(data.tracks));
	const count = (number) => number.toLocaleString(LOCALE);
	$("rbC").hidden = $("rbGo").hidden = false;
	$("rbS").textContent = `${count(data.tracks.size)} 曲のうち ${count(found.size)} 曲が、スタジオにあります。`;
	const lost = [...data.tracks.values()].filter((track) => !found.has(track));
	$("rbM").hidden = !lost.length || !pi.music?.choose;
	const [place] = lost;
	$("rbMt").textContent = place
		? `見つからない曲は、フォルダをつなぐと取り込めます。例: ${place.place.split("/").slice(0, -1).join("/")}`
		: "";
	const cued = [...found.keys()].filter((track) => hasCues(track) || gridOfTrack(track));
	$("rbQt").textContent = `キューと拍の位置（${count(cued.length)} 曲）`;
	$("rbLh").hidden = !data.lists.length;
	const chosen = new Map([...$("rbL").querySelectorAll("input")].map((box) => [box.value, box.checked]));
	$("rbL").replaceChildren(
		...data.lists.map((list) => {
			const here = list.tracks.filter((track) => found.has(track)).length;
			const box = el("input", { type: "checkbox", value: list.name, disabled: !here });
			box.checked = here > 0 && (chosen.get(list.name) ?? true);
			return el(
				"label",
				{ className: "rbr" },
				box,
				el("span", { textContent: list.name, title: list.name }),
				el("small", { textContent: `${count(here)} / ${count(list.tracks.length)} 曲` }),
			);
		}),
	);
	$("rbGo").disabled = !found.size;
}

/** What the import changes in the project, for the chosen parts; cues only of `cued` where they would not all fit. */
function rekordboxChanges(lists, { withCues, withStats, cued = null }) {
	const { found } = rekordbox;
	const changes = {};
	const counts = { lists: 0, cues: 0 };
	for (const list of lists) {
		// The same list again gets the songs it lacks; its order and what else is in it stay.
		const key = "list:rb" + shortDigest(list.name);
		const had = project[key];
		const ids = [...new Set([...(had?.ids ?? []), ...list.tracks.flatMap((track) => found.get(track)?.id ?? [])])];
		changes[key] = { name: had?.name ?? list.name.slice(0, 40), ids, ord: had?.ord ?? Date.now() + counts.lists };
		counts.lists++;
	}
	for (const [track, song] of found) {
		if (withCues && (!cued || cued.has(track))) {
			const [cues, fix, grid] = [cuesKey(song), fixKey(song), gridOfTrack(track)];
			const round = (at) => (at == null ? null : +at.toFixed(3));
			if (hasCues(track) && !project[cues])
				changes[cues] = { cue: round(track.cue) ?? 0, hot: track.hot.map(round) };
			if (grid && !project[fix]) changes[fix] = grid;
			if (changes[cues] || changes[fix]) counts.cues++;
		}
		if (withStats && (track.stars || track.plays)) {
			const now = songStats(song);
			const next = { ...now, r: now.r ?? track.stars, n: now.n || track.plays };
			for (const field of ["r", "n"]) if (!next[field]) delete next[field];
			if (JSON.stringify(next) !== JSON.stringify(now)) changes[statKey(song)] = next;
		}
	}
	return { changes, counts };
}
const isRoomFor = (changes) => JSON.stringify(project).length + JSON.stringify(changes).length < IMPORT_ROOM;

$("rbGo").onclick = async () => {
	const names = new Set([...$("rbL").querySelectorAll("input:checked")].map((box) => box.value));
	const lists = rekordbox.data.lists.filter(({ name }) => names.has(name));
	const parts = { withCues: $("rbQ").checked, withStats: $("rbR").checked };
	let made = rekordboxChanges(lists, parts);
	let isPart = false;
	if (!isRoomFor(made.changes)) {
		isPart = true;
		const cued = new Set(lists.flatMap((list) => list.tracks));
		made = rekordboxChanges(lists, { ...parts, withStats: false, cued });
	}
	const { changes, counts } = made;
	if (!isRoomFor(changes)) {
		$("rbS").textContent = "多すぎて、プロジェクトに入りきりません。プレイリストを減らしてください。";
		return;
	}
	if (!Object.keys(changes).length) {
		$("rbS").textContent = "新しく取り込むものはありません。";
		return;
	}
	const songs = [...rekordbox.found.values()];
	const step = await commitDjStep(changes, "rekordbox からの取り込み");
	if (!step) return;
	// What was prepared goes by the old grids. A deck keeps what it has until the song is put on it again.
	for (const song of songs) songCache.delete(song);
	$("rbD").close();
	renderShelves();
	renderSongList();
	const got = [
		counts.lists && `プレイリスト ${counts.lists} 個`,
		counts.cues && `${counts.cues.toLocaleString(LOCALE)} 曲のキューと拍`,
		!counts.lists && !counts.cues && "星と再生回数",
	].filter(Boolean);
	showToast(
		`取り込みました: ${got.join("、")}。${isPart ? "多いので、キューはこのプレイリストの曲だけです。" : ""}`,
		false,
		offerUndo(step),
	);
};
$("rbX").onclick = () => $("rbD").close();
$("rbD").addEventListener("close", () => {
	rekordbox.job++;
	rekordbox.data = null;
});
$("rbF").onclick = async () => {
	const { data } = rekordbox;
	const button = $("rbF");
	button.disabled = true;
	$("rbMt").textContent = "Mac の画面で、曲の入ったフォルダを選んでください。";
	await chooseFolderOnMac();
	button.disabled = false;
	if (data && rekordbox.data === data) renderRekordbox();
};
$("addR").onclick = () => $("rbFile").click();
$("rbFile").onchange = (event) => {
	const [file] = event.target.files;
	event.target.value = "";
	if (file) openRekordboxImport(file);
};
