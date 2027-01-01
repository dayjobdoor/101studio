// Linked folders: their songs are read where they are, those further down too.
//
// `dir:<id>` {path, name, ord, deep}: a folder in the Mac's Music, or one a person chose anywhere else on the Mac, whose
// path begins with "/" and an id of the Mac's list (`mac/chosen-folders.ts`). `deep`: with the folders in it.
//
// A drive may be pulled out at any time. The songs known of it stay in the list, marked, and everything kept of them stays;
// they play again once it is back.

let folderSongs = [];
const folderSongById = (id) => folderSongs.find((song) => song.id === id);
const linkedFolders = () => entriesOf("dir:").sort((a, b) => (a.ord || 0) - (b.ord || 0));

const folderReading = {
	/** The songs of each linked folder, by its id. */
	songs: new Map(),
	/** Those being read now: [id, the promise of it]. */
	running: new Map(),
	/** Those that could not be read last time. */
	away: new Set(),
	/** The folders chosen outside Music: [{id, name, path, here}]. */
	given: [],
};
/** The id in the Mac's list of the folder that `path` lies in; nothing for one in Music. */
const givenId = (path) => (path.startsWith("/") ? path.split("/")[1] : "");
const givenFolderAt = (path) => folderReading.given.find((given) => given.id === givenId(path));
/** Whether the song's folder can't be read now, because its drive is out for one. */
const isAway = (song) => !!song.dirs?.length && song.dirs.every((id) => folderReading.away.has(id));

const songInFolder = (path, entry) => {
	const file = {
		name: entry.name,
		size: entry.size,
		type: entry.type || "audio/mpeg",
		arrayBuffer: async () => {
			const blob = await pi.music.read(path).catch((error) => {
				throw unreadSong(error.message);
			});
			return blob.arrayBuffer();
		},
	};
	return withSongName({ id: "m:" + path, name: entry.name.replace(/\.[^.]+$/, ""), file, kept: true });
};

const FOLDERS_AT_ONCE = 4;
/** More than a DJ carries; a whole server linked by mistake ends here. */
const FOLDER_SONGS_MAX = 20_000;

/**
 * The songs of `folder`: [[path, entry]] in the order of their paths. `tell` hears how many there are so far. Fails when the
 * folder can't be read; `lost` are those further down that could not.
 */
async function listFolder({ path: top, deep }, tell = () => {}) {
	const found = [];
	const lost = [];
	let waiting = [top];
	while (waiting.length && found.length < FOLDER_SONGS_MAX) {
		const now = waiting.splice(0, FOLDERS_AT_ONCE);
		const listings = await Promise.all(
			now.map((path) =>
				pi.music.list(path).catch((error) => {
					if (path === top) throw error;
					lost.push(path);
					return { dirs: [], files: [] };
				}),
			),
		);
		const below = [];
		listings.forEach(({ dirs, files }, i) => {
			const place = now[i] ? now[i] + "/" : "";
			for (const entry of files) found.push([place + entry.name, entry]);
			if (deep) below.push(...dirs.map((name) => place + name));
		});
		waiting = [...below, ...waiting];
		tell(found.length);
	}
	// A drive that went while it was read lost some of its folders: then nothing is said of it at all.
	if (lost.length) await pi.music.list(top);
	const { compare } = new Intl.Collator("ja", { numeric: true });
	return { found: found.sort(([a], [b]) => compare(a, b)), lost };
}

const FOLDER_SAID_AFTER_MS = 700;

async function readFolder(folder) {
	const known = new Map((folderReading.songs.get(folder.id) ?? []).map((song) => [song.id, song]));
	const words = (count) => `「${folder.name}」の曲を調べています… ${count.toLocaleString(LOCALE)} 曲`;
	let count = 0;
	// A small folder is read at once: only a long wait says why.
	const later = setTimeout(() => showIncoming("read:" + folder.id, words(count)), FOLDER_SAID_AFTER_MS);
	try {
		const { found, lost } = await listFolder(folder, (soFar) => {
			count = soFar;
			if (incoming.has("read:" + folder.id)) showIncoming("read:" + folder.id, words(count));
		});
		const songs = found.map(([path, entry]) => {
			const had = known.get("m:" + path);
			return had?.file.size === entry.size ? had : songInFolder(path, entry);
		});
		for (const song of known.values()) if (lost.some((path) => song.id.startsWith(`m:${path}/`))) songs.push(song);
		folderReading.songs.set(folder.id, songs);
		folderReading.away.delete(folder.id);
	} catch (error) {
		folderReading.away.add(folder.id);
		throw error;
	} finally {
		clearTimeout(later);
		endIncoming("read:" + folder.id);
	}
}

/** Puts the songs of all linked folders together. One that lies in two of them is one song. */
async function gatherFolderSongs() {
	const linked = linkedFolders();
	const ids = new Set(linked.map(({ id }) => id));
	for (const id of folderReading.songs.keys()) if (!ids.has(id)) folderReading.songs.delete(id);
	for (const id of folderReading.away) if (!ids.has(id)) folderReading.away.delete(id);
	const songs = new Map();
	for (const { id } of linked)
		for (const song of folderReading.songs.get(id) ?? []) {
			const known = songs.get(song.id);
			if (known) known.dirs.push(id);
			else songs.set(song.id, Object.assign(song, { dir: id, dirs: [id] }));
		}
	folderSongs = [...songs.values()];
	slowShelfCache = null;
	await followChangedFiles(folderSongs);
	findQueuedSongs();
	renderShelves();
	renderSongList();
	renderSongSelect();
	studySongs();
}

const refreshGivenFolders = async () => {
	folderReading.given = (await pi.music?.given?.()) ?? [];
};

/** Reads linked folders anew: all of them, or `which`. */
async function readLinkedFolders(quiet = true, which = linkedFolders()) {
	if (!pi.music) return;
	await refreshGivenFolders().catch(() => {});
	await Promise.all(
		which.map(async (folder) => {
			// The project tells of a new folder as well: it is read once.
			const reading = folderReading.running.get(folder.id) ?? readFolder(folder);
			folderReading.running.set(folder.id, reading);
			try {
				await reading;
			} catch (error) {
				if (!quiet) showToast(`フォルダ「${folder.name}」を読めませんでした。${error.message}`, true);
			} finally {
				folderReading.running.delete(folder.id);
			}
		}),
	);
	await gatherFolderSongs();
}

/** The project links other folders than before: the new ones are read. */
const followLinkedFolders = () =>
	readLinkedFolders(
		true,
		linkedFolders().filter(({ id }) => !folderReading.songs.has(id)),
	);

const LOOK_FOR_DRIVES_MS = 5000;
/** Whether a drive came or went, looked at while the song list is seen. */
async function lookForDrives() {
	if (!folderReading.given.length || currentPage !== "dj" || document.hidden) return;
	const before = new Map(folderReading.given.map(({ id, here }) => [id, here]));
	await refreshGivenFolders().catch(() => {});
	const changed = folderReading.given.filter(({ id, here }) => before.get(id) !== here);
	const folders = linkedFolders().filter(({ path }) => changed.some(({ id }) => id === givenId(path)));
	if (folders.length) await readLinkedFolders(true, folders);
}
setInterval(lookForDrives, LOOK_FOR_DRIVES_MS);

/* ---- linking and letting go ---- */

/** Links a folder and shows it; one that is linked already is only shown. */
async function linkFolder(path, name) {
	let folder = linkedFolders().find((one) => one.path === path && (one.deep || !path.startsWith("/")));
	const isNew = !folder;
	if (!folder) {
		const id = createId();
		folder = { id, path, name: name || "ミュージック", ord: Date.now(), deep: 1 };
		const { id: _, ...kept } = folder;
		if (!(await commit({ ["dir:" + id]: kept }, false))) return;
	}
	$("addD").close();
	currentShelf = "dir:" + folder.id;
	songSortKey = null;
	await readLinkedFolders(false, [folder]);
	if (folderReading.away.has(folder.id)) return;
	const count = folderReading.songs.get(folder.id)?.length ?? 0;
	if (count)
		showToast(
			isNew
				? `「${folder.name}」の ${count.toLocaleString(LOCALE)} 曲が使えるようになりました。`
				: `「${folder.name}」はもうつないであります。`,
		);
	else {
		await letFolderGo(folder);
		showToast(`「${folder.name}」に、使える曲が見つかりませんでした。`, true);
	}
}

/** Takes a folder out of the list. One outside Music can't be read any more either, until it is chosen again. */
async function letFolderGo(folder) {
	const id = givenId(folder.path);
	const gone = id ? linkedFolders().filter(({ path }) => givenId(path) === id) : [folder];
	if (id) folderReading.given = await pi.music.takeBack(id);
	if (gone.some((one) => currentShelf === "dir:" + one.id)) currentShelf = "all";
	await commit(Object.fromEntries(gone.map((one) => ["dir:" + one.id, null])), false);
	await gatherFolderSongs();
}

async function askToLetGo(folder) {
	const isChosen = !!givenId(folder.path);
	const sure = await confirmDialog(
		isChosen
			? `「${folder.name}」を外しますか？ 曲が一覧から消え、スタジオはこのフォルダを読めなくなります。ファイル、評価、キューは残るので、もう一度選べば元に戻ります。`
			: `「${folder.name}」を外しますか？ 曲が一覧から消えます。ファイル、評価、キューは残るので、もう一度つなげば元に戻ります。`,
		"外す",
	);
	if (!sure) return false;
	try {
		await letFolderGo(folder);
		showToast(`「${folder.name}」を外しました。`);
		return true;
	} catch (error) {
		showToast("外せませんでした。" + error.message, true);
		return false;
	}
}

let choosingFolder = false;
/** Has the person choose a folder in the Mac's own window. */
async function chooseFolderOnMac() {
	if (choosingFolder) {
		await pi.music.choose("stop").catch(() => {});
		return;
	}
	const show = (on) => {
		choosingFolder = on;
		$("addFt").textContent = on ? "選ぶのをやめる" : "フォルダを選ぶ…";
		$("addFw").hidden = !on;
		$("addF").classList.toggle("hot", !on);
		$("addF").classList.toggle("on", !on);
	};
	show(true);
	try {
		let choice = await pi.music.choose("open");
		while (choice.state === "open") choice = await pi.music.choose("wait");
		show(false);
		if (choice.state === "done") await linkFolder(choice.folder.at, choice.folder.name);
	} catch (error) {
		show(false);
		showToast(error.message, true);
	}
	renderLinkedFolders();
}

/** The linked folders in the window for adding: where each is, how many songs it has, and a way to take it out. */
function renderLinkedFolders() {
	const folders = linkedFolders();
	$("addL").hidden = !folders.length;
	refill(
		$("addL"),
		...folders.map((folder) => {
			const given = givenFolderAt(folder.path);
			const below = folder.path.split("/").slice(2).join("/");
			const place = givenId(folder.path)
				? given && given.path + (below ? "/" + below : "")
				: ["ミュージック", folder.path].filter(Boolean).join("/");
			const isOut = folderReading.away.has(folder.id);
			const count = folderReading.songs.get(folder.id)?.length;
			return el(
				"div",
				{ className: "fldr" + (isOut ? " out" : "") },
				createIcon("folder"),
				el(
					"span",
					{},
					el("b", { textContent: folder.name }),
					el("small", { textContent: place || "もう一度選ぶと、また読めます", title: place || "" }),
				),
				el("small", {
					className: isOut ? "warn" : "",
					textContent: isOut ? "いまは読めません" : count == null ? "" : `${count.toLocaleString(LOCALE)} 曲`,
				}),
				el("button", {
					textContent: "外す",
					ariaLabel: `「${folder.name}」を外す`,
					onclick: () => askToLetGo(folder).then(renderLinkedFolders),
				}),
			);
		}),
	);
}

/** Folders of Music, to choose one within the page: from another device the Mac's own window can't be seen. */
async function browseMusicFolder(path) {
	const box = $("dirs");
	box.replaceChildren(el("p", { className: "lb", textContent: "読み込んでいます…" }));
	try {
		const listing = await pi.music.list(path);
		const used = linkedFolders().some((folder) => folder.path === path);
		box.replaceChildren(
			el(
				"div",
				{ className: "bar" },
				...(path
					? [
							el("button", {
								textContent: "上へ",
								onclick: () => browseMusicFolder(path.split("/").slice(0, -1).join("/")),
							}),
						]
					: []),
				el("b", { textContent: path.split("/").at(-1) || "ミュージック" }),
				el("span", { className: "lb", textContent: `${listing.files.length} 曲` }),
				el("button", {
					className: "push",
					textContent: used ? "つながっています" : "このフォルダをつなぐ",
					disabled: used || !(listing.files.length || listing.dirs.length),
					onclick: () => linkFolder(path, path.split("/").at(-1)),
				}),
			),
			...listing.dirs.map((dirName) =>
				el(
					"button",
					{ className: "dirb", onclick: () => browseMusicFolder(path ? path + "/" + dirName : dirName) },
					createIcon("folder"),
					dirName,
				),
			),
		);
	} catch (error) {
		box.replaceChildren(el("p", { className: "lb", textContent: "読めませんでした。" + error.message }));
	}
}

$("addF").onclick = chooseFolderOnMac;
$("addM").ontoggle = () => $("addM").open && browseMusicFolder("");
