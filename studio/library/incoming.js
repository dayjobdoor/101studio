// Songs on their way in: files and whole folders that were dropped or chosen, read through, kept in this browser one after
// another, with a line that says how far it is and a way to stop.

/** What is under way: [key, {words, share, stop}]. The line shows the one that began last. */
const incoming = new Map();

function renderIncoming() {
	const last = [...incoming.values()].at(-1);
	$("coming").hidden = !last;
	if (!last) return;
	const { words, share, stop } = last;
	$("comingT").textContent = words;
	$("comingP").hidden = share == null;
	$("comingP").value = share ?? 0;
	$("comingX").hidden = !stop;
	$("comingX").onclick = stop;
}
/** `share`: how much of it is done, 0-1, where that is known. */
function showIncoming(key, words, { share = null, stop = null } = {}) {
	incoming.set(key, { words, share, stop });
	renderIncoming();
}
function endIncoming(key) {
	if (incoming.delete(key)) renderIncoming();
}

/* ---- files and folders that were dropped ---- */

const isSoundFile = (file) =>
	!!file.type?.startsWith("audio/") || /\.(mp3|m4a|aac|wav|flac|ogg|opus|aiff?)$/i.test(file.name);
/** What Finder shows as one thing though it is a folder: an app's own, with sounds in it that are no songs. */
const isPackage = (name) => /\.(app|band|logicx|musiclibrary|photoslibrary|bundle)$/i.test(name);

/** What was dropped: files, and folders as the browser hands them out. Only while the drop is handled can they be asked for. */
function droppedThings(transfer) {
	const things = [...(transfer.items ?? [])]
		.filter((item) => item.kind === "file")
		.map((item) => {
			const entry = item.webkitGetAsEntry?.();
			return entry?.isDirectory ? entry : item.getAsFile();
		})
		.filter(Boolean);
	return { files: [...transfer.files], folders: things.filter((thing) => thing.isDirectory), things };
}

/** Everything right in a dropped folder. The browser hands it out in portions. */
async function entriesIn(folder) {
	const reader = folder.createReader();
	const entries = [];
	for (;;) {
		const some = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
		if (!some.length) break;
		entries.push(...some);
	}
	const { compare } = new Intl.Collator("ja", { numeric: true });
	return entries.sort((a, b) => compare(a.name, b.name));
}

/** The sound files among `things`, those in folders and further down too, in the order Finder shows them. */
async function soundsAmong(things, job) {
	const files = [];
	const waiting = [...things];
	while (waiting.length && !job.stopped) {
		const thing = waiting.shift();
		if (thing.name.startsWith(".") || isPackage(thing.name)) continue;
		if (thing instanceof File) {
			if (isSoundFile(thing)) files.push(thing);
		} else if (thing.isDirectory) {
			const below = await entriesIn(thing).catch(() => null);
			below ? waiting.unshift(...below) : job.unread++;
		} else if (isSoundFile(thing)) {
			const file = await new Promise((resolve, reject) => thing.file(resolve, reject)).catch(() => null);
			file ? files.push(file) : job.unread++;
		}
		showIncoming("drop", `フォルダから曲を探しています… ${files.length.toLocaleString(LOCALE)} 曲`, {
			stop: () => (job.stopped = true),
		});
	}
	return files;
}

/** From here on a copy takes long and fills the disk: it is asked first. */
const COPY_ASKED_FROM = 1e9;
const sizeInWords = (bytes) =>
	bytes >= 1e9 ? (bytes / 1e9).toFixed(1) + " GB" : Math.max(1, Math.round(bytes / 1e6)) + " MB";

/**
 * The songs of what was dropped, added to the list; nothing when the person thinks better of it. Files come as they are;
 * folders are read through first.
 */
async function songsOfDrop({ files, folders, things }) {
	if (!folders.length) return takeFiles(files);
	const job = { stopped: false, unread: 0 };
	let found;
	try {
		found = await soundsAmong(things, job);
	} finally {
		endIncoming("drop");
	}
	if (job.stopped) {
		showToast("やめました。曲は加えていません。");
		return null;
	}
	// Chromium hands folders to a page that is kept apart as this one is, and then won't have them read (WebKit does).
	if (!found.length && job.unread) {
		showToast("このブラウザでは、ドラッグしたフォルダを読めません。フォルダは「追加」から選べます。", true, [
			"追加を開く",
			() => $("addB").click(),
		]);
		return null;
	}
	const bytes = found.reduce((sum, file) => sum + file.size, 0);
	if (
		bytes > COPY_ASKED_FROM &&
		!(await confirmDialog(
			`${found.length.toLocaleString(LOCALE)} 曲（${sizeInWords(bytes)}）を、スタジオの中にコピーしますか？ コピーせずに使うには、「追加」の「フォルダを選ぶ」でつなぎます。`,
			"コピーする",
		))
	)
		return null;
	return takeFiles(found);
}

/** Puts sound files into the list and keeps them in this browser. Answers their songs in order, and how many are new. */
function takeFiles(files) {
	const songs = [];
	let added = 0;
	for (const file of files) {
		if (!isSoundFile(file)) continue;
		// The same file gets the same id again: playlists and clips find it after it was taken out, or in another browser.
		// Its tags may have been written here since: it is longer now, but the same song.
		const id = songFileId(file.name, file.size);
		const known = localSongs.find(
			(song) => song.id === id || (song.file?.name === file.name && song.file.size === file.size),
		);
		if (!known) {
			const song = { id, name: file.name.replace(/\.[^.]+$/, ""), file };
			localSongs.unshift(song);
			keepSong(song);
			added++;
		}
		songs.push(known ?? localSongs[0]);
	}
	findQueuedSongs();
	renderSongList();
	renderSongSelect();
	return { songs, added };
}

function tellAdded({ songs, added }) {
	const isElsewhere = currentPage !== "dj";
	if (added)
		showToast(
			isElsewhere ? `DJ の曲一覧に ${added} 曲を追加しました。` : `${added} 曲を追加しました。`,
			false,
			isElsewhere ? ["見る", () => showPage("dj")] : null,
		);
	else if (songs.length) {
		if (!isElsewhere) {
			selectedSongId = songs[0].id;
			markSelectedSong();
		}
		showToast(songs.length === 1 ? "その曲はもう一覧にあります。" : "どの曲も、もう一覧にあります。");
	} else showToast("音声ファイルが見つかりませんでした。", true);
}

const addFiles = async (files) => tellAdded(takeFiles(files));

/* ---- keeping them ---- */

const keepingSongs = { waiting: [], running: false, done: 0, total: 0 };
/** From here on keeping takes long enough to say how far it is. */
const KEEPING_SAID_FROM = 5;

/** In the plugin, songs are stored in this browser, one after another; elsewhere they live as long as the page. */
function keepSong(song) {
	if (!pi.files) {
		studySongs();
		return;
	}
	song.saving = true;
	keepingSongs.waiting.push(song);
	keepingSongs.total++;
	if (!keepingSongs.running) keepWaitingSongs();
}

async function keepWaitingSongs() {
	keepingSongs.running = true;
	// All that came together are waiting before the first is kept.
	await Promise.resolve();
	for (let song = keepingSongs.waiting.shift(); song; song = keepingSongs.waiting.shift()) {
		if (keepingSongs.total >= KEEPING_SAID_FROM)
			showIncoming(
				"keep",
				`曲をスタジオの中に保存しています… ${(keepingSongs.done + 1).toLocaleString(LOCALE)} / ${keepingSongs.total.toLocaleString(LOCALE)}`,
				{ share: keepingSongs.done / keepingSongs.total, stop: stopKeeping },
			);
		const isKept = !localSongs.includes(song) || (await storeFile(song));
		// Taken out of the list meanwhile: it does not stay behind.
		if (song.kept && !localSongs.includes(song)) await pi.files.remove(song.id).catch(() => {});
		keepingSongs.done++;
		if (!isKept && keepingSongs.waiting.length) giveUpKeeping();
		studySongs();
	}
	endIncoming("keep");
	Object.assign(keepingSongs, { running: false, done: 0, total: 0 });
}

/** The songs that wait go out again; those that were kept stay. */
function stopKeeping() {
	const out = new Set(keepingSongs.waiting.splice(0));
	const kept = keepingSongs.total - out.size;
	for (let i = localSongs.length - 1; i >= 0; i--) if (out.has(localSongs[i])) localSongs.splice(i, 1);
	for (const { id } of out) forgetQueuedSong(id);
	renderSongList();
	renderSongSelect();
	showToast(`止めました。${kept} 曲は一覧に入っています。`);
}

/** The disk is full: what still waits would fail too. It can be played until the page closes. */
function giveUpKeeping() {
	const left = keepingSongs.waiting.splice(0);
	for (const song of left) song.saving = false;
	showToast(
		`空きが足りず、${left.length + 1} 曲を保存できませんでした。今は再生できますが、画面を閉じると消えます。フォルダをつなぐと、コピーせずに使えます。`,
		true,
	);
}

/** Keeps a song's file in this browser; answers whether it could. */
async function storeFile(song) {
	const { file } = song;
	const row = { id: song.id, name: file.name, type: file.type || "", size: file.size };
	song.saving = true;
	try {
		await pi.files.put({ id: row.id, name: row.name, type: row.type, use: "library" }, file);
		song.kept = true;
		// From now on the copy is read: the file it came from may go, with its drive for one.
		if (song.file === file) song.file = storedFile(row);
	} catch {
		showToast(
			`「${song.name}」をこの端末に保存できませんでした。空き容量を確認してください。今は再生できますが、画面を閉じると消えます。`,
			true,
		);
	}
	song.saving = false;
	renderSongList();
	return !!song.kept;
}
