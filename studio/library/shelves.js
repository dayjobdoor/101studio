// Shelves: what the song list shows. All songs, those that fit or fill a shelf by themselves, the queue, linked folders
// (`linked-folders.js`) and playlists.
//
// - `list:<id>` {name, ids, ord} a playlist, in order
// - `tag:<name|size>` edits that override a file's own tags

let currentShelf = "all";
const playlists = () => entriesOf("list:").sort((a, b) => (a.ord || 0) - (b.ord || 0));

function withSongName(song) {
	if (!song.file) return song;
	const analysis = analysisOf(song) || {};
	const tags = project["tag:" + fileKey(song)] || {};
	song.base ??= song.file.name.replace(/\.[^.]+$/, "");
	song.name = tags.title || analysis.title || song.base;
	song.artist = tags.artist ?? analysis.artist;
	song.key = tags.key || undefined;
	return song;
}

// The shelf "fit" has what goes with the song on air: a tempo within reach and a related key.
const fitsPlaying = (song) => {
	if (!deckOnAir()) return true;
	const facts = songFacts(song);
	const match = matchWithPlaying({ bpm: song.bpm || facts.bpm, key: song.key || facts.key, id: song.id });
	return !!(match.bpm && match.key);
};

/** Shelves that fill themselves: [name, icon, whether a song is there]. */
const SMART_SHELVES = {
	loved: ["お気に入り", "heart", (song) => !!songStats(song).f],
	often: ["よく流す曲", "loop", (song) => (songStats(song).n || 0) > 1],
	fresh: ["まだ流していない曲", "flag", (song) => !!song.file && !songStats(song).n],
};

/** Whether a song is on the shelf that is shown, as a question for many songs one after another. */
function shelfTest(shelf = currentShelf) {
	if (shelf === "all") return () => true;
	if (shelf === "fit") return fitsPlaying;
	if (SMART_SHELVES[shelf]) return SMART_SHELVES[shelf][2];
	if (shelf.startsWith("dir:")) {
		const id = shelf.slice(4);
		return (song) => !!(song.dirs ?? [song.dir]).includes(id);
	}
	const ids = new Set(shelfOrder(shelf));
	return (song) => ids.has(song.id);
}

/** The ids of a shelf that has an order of its own; nothing for the others. */
const shelfOrder = (shelf = currentShelf) =>
	shelf === "next"
		? songQueue
		: shelf.startsWith("list:")
			? project[shelf]?.ids || []
			: shelf.startsWith("set:")
				? (project[shelf]?.songs || []).map((played) => played[1])
				: null;
/** Shelves whose order is a person's to change. */
const isOrdered = (shelf = currentShelf) => shelf === "next" || shelf.startsWith("list:");

function showShelf(key) {
	currentShelf = key;
	selectedSongId = null;
	songSortKey = null;
	renderShelves();
	renderSongList();
}

function renderShelves() {
	if (!["all", "fit", "next"].includes(currentShelf) && !SMART_SHELVES[currentShelf] && !project[currentShelf])
		currentShelf = "all";
	const isDragging = !!songDrag.kind;
	const chip = (key, name, iconName, count) => {
		const button = el(
			"button",
			{
				className: "chip",
				onclick: () => showShelf(key),
			},
			...(iconName ? [createIcon(iconName)] : []),
			name,
			...(count != null ? [el("small", { textContent: count })] : []),
		);
		setPressed(button, currentShelf === key);
		if (isOrdered(key)) button.dataset.put = key;
		button.oncontextmenu = (event) => {
			event.preventDefault();
			if (/^(dir|list):/.test(key)) editShelf(key);
		};
		return button;
	};
	const newList = el("button", { className: "chip", textContent: "＋ 新しいプレイリスト" });
	newList.dataset.put = "new";
	refill(
		$("shelf"),
		chip("all", "すべて"),
		// While songs are dragged every place they can go to is there.
		...(songQueue.length || currentShelf === "next" || isDragging
			? [chip("next", "次に流す", "queue", songQueue.length)]
			: []),
		...playlists().map((playlist) => chip("list:" + playlist.id, playlist.name, "note", (playlist.ids || []).length)),
		...(isDragging ? [newList] : []),
		...linkedFolders().map((folder) =>
			chip("dir:" + folder.id, folder.name, "folder", folderReading.songs.get(folder.id)?.length ?? 0),
		),
		chip("fit", "合う曲", "link"),
		...Object.entries(SMART_SHELVES).map(([key, [name, icon]]) => chip(key, name, icon)),
		...(project[tonightKey()]?.songs?.length
			? [chip(tonightKey(), "かけた曲", "check", project[tonightKey()].songs.length)]
			: []),
		...(currentShelf.startsWith("set:")
			? [
					el("button", {
						className: "chip",
						textContent: "曲目をコピー",
						onclick: async () => {
							const lines = (project[currentShelf]?.songs || [])
								.map(
									([at, , name, artist], i) =>
										`${i + 1}. ${new Date(at).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" })}  ${artist ? artist + " - " : ""}${name}`,
								)
								.join("\n");
							try {
								copyText(lines);
								showToast("曲目をコピーしました。");
							} catch {
								showToast("コピーできませんでした。", true);
							}
						},
					}),
				]
			: []),
		...(/^(dir|list):/.test(currentShelf)
			? [
					el(
						"button",
						{
							className: "chip",
							title: "名前の変更や削除",
							ariaLabel: "この棚を編集",
							onclick: () => editShelf(currentShelf),
						},
						"編集",
					),
				]
			: []),
	);
}

async function editShelf(key) {
	const shelf = project[key];
	if (!shelf) return;
	const isFolder = key.startsWith("dir:");
	const name = await confirmDialog(
		isFolder
			? "フォルダの表示名（空にして決定すると、つながりを外します。中の曲は消えません）"
			: "プレイリストの名前（空にして決定すると削除します。曲は消えません）",
		"決定",
		shelf.name,
	);
	if (name === false) return;
	if (name.trim()) {
		const renamed = { ...deepCopy(shelf), name: name.trim().slice(0, 40) };
		await commitDjStep({ [key]: renamed }, `「${shelf.name}」の名前`);
	} else if (isFolder) await askToLetGo({ ...shelf, id: key.slice(4) });
	else {
		currentShelf = "all";
		const step = await commitDjStep({ [key]: null }, `「${shelf.name}」を削除した`);
		if (step) showToast(`プレイリスト「${shelf.name}」を削除しました。曲は残っています。`, false, offerUndo(step));
	}
}

/** Makes a playlist of `songs` and answers its key. */
async function makePlaylist(name, songs = []) {
	const key = "list:" + createId();
	const list = { name: name.slice(0, 40), ids: [...new Set(songs.map((song) => song.id))], ord: Date.now() };
	return (await commitDjStep({ [key]: list }, `プレイリスト「${list.name}」を作った`)) && key;
}

/** Puts songs into a playlist, at its end or before the one at `place`; those that are in it already move there. */
async function putInPlaylist(key, songs, place = null) {
	const list = deepCopy(project[key]);
	if (!list) return;
	const now = list.ids || [];
	const ids = songs.map((song) => song.id);
	if (place == null) list.ids = [...new Set([...now, ...ids])];
	else {
		const before = now.slice(0, place).filter((id) => !ids.includes(id));
		list.ids = [...before, ...ids, ...now.slice(place).filter((id) => !ids.includes(id))];
	}
	const added = list.ids.length - now.length;
	const step = await commitDjStep({ [key]: list }, added ? `「${list.name}」に入れた` : `「${list.name}」の順番`);
	if (place != null && !added) return;
	showToast(
		added ? `「${list.name}」に ${added} 曲を入れました。` : `もう「${list.name}」に入っています。`,
		false,
		step && offerUndo(step),
	);
}

// A wheel that only turns up and down goes along the shelves too.
$("shelf").addEventListener(
	"wheel",
	(event) => {
		if (!event.deltaX && $("shelf").scrollWidth > $("shelf").clientWidth) {
			event.preventDefault();
			$("shelf").scrollLeft += event.deltaY;
		}
	},
	{ passive: false },
);

$("newL").onclick = async () => {
	const newName = $("newN").value.trim();
	if (!newName) {
		$("newN").focus();
		return;
	}
	const key = await makePlaylist(newName);
	if (!key) return;
	$("newN").value = "";
	$("addD").close();
	showShelf(key);
	showToast(`「${newName}」を作りました。曲をここへドラッグするか、曲の「⋯」から入れられます。`);
};
$("newN").onkeydown = (event) => {
	if (event.key === "Enter" && !isConverting(event)) {
		event.preventDefault();
		$("newL").click();
	}
};

$("addX").onclick = () => $("addD").close();
closeOutside($("addD"));

$("addB").onclick = () => {
	$("addC").hidden = !pi.music;
	$("addF").hidden = !pi.music?.choose;
	$("addM").open = false;
	renderLinkedFolders();
	showDialog($("addD"));
};

/** Moves a song within the shelf that is shown, past the next one that is here: up with -1, down with 1. */
function moveOnShelf(id, by) {
	const ids = [...shelfOrder()];
	const here = new Set(allSongs().map((song) => song.id));
	const from = ids.indexOf(id);
	let to = from + by;
	while (to in ids && !here.has(ids[to])) to += by;
	if (from < 0 || !(to in ids)) return;
	ids.splice(to, 0, ...ids.splice(from, 1));
	if (currentShelf === "next") {
		songQueue = ids;
		queueChanged();
		return;
	}
	const list = deepCopy(project[currentShelf]);
	return commitDjStep({ [currentShelf]: { ...list, ids } }, `「${list.name}」の順番`);
}
