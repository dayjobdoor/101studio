// Restores the decks at startup, and exports and imports the project as a file (without audio files and beat grids).

(async () => {
	await (pi.ready ?? pi.state.get?.().catch(() => {}));
	await restoreStoredSongs();
	if (linkedFolders().length)
		await Promise.race([readLinkedFolders(), new Promise((resolve) => setTimeout(resolve, 6000))]);
	projectLoaded = true;
	const had = [deckA, deckB].map(
		(deck, i) => allSongs().find((song) => song.id === project["deck:" + deck.id]) ?? BUILTIN_SONGS[i],
	);
	for (const [i, deck] of [deckA, deckB].entries())
		if (!deck.track && !deck.loading) await deck.load(had[i]).catch(() => deck.load(BUILTIN_SONGS[i]));
	restoreSongQueue();
	booted = true;
	takeFactsFromProject();
})().catch((error) => showToast("曲を準備できませんでした: " + error.message, true));

// The project as a file, for handing a song on: the song in work, the pattern songs its clips and pads play, and what the
// person made that stands by itself (designs, looks, sheet music). Not this browser's audio, and nothing of what the
// person chose or played (lyrics, the show, stars, settings, playlists): a file changes none of that where it is opened.
const FILE_VERSION = 1;

/** The ids of the songs that the clips and pads in `value` play a part or a slice of. */
function songsPlayedIn(value, found = new Set()) {
	if (isList(value)) for (const one of value) songsPlayedIn(one, found);
	else if (isRecord(value)) {
		if (["part", "slice"].includes(value.t) && isText(value.track)) found.add(value.track);
		for (const one of Object.values(value)) songsPlayedIn(one, found);
	}
	return found;
}

function projectForFile() {
	const held = projectKeysMatching(EXPORTED_KEYS);
	for (const id of songsPlayedIn(Object.values(currentSongKeys())))
		if (project["track:" + id]) held["track:" + id] = project["track:" + id];
	return held;
}

$("bOut").onclick = async () => {
	try {
		await pi.save(
			`${songFileName("101 Studio")}.json`,
			new Blob(
				[JSON.stringify({ format: "hotmilk.dj", version: FILE_VERSION, project: projectForFile() }, null, 1)],
				{
					type: "application/json",
				},
			),
		);
		showToast(
			"今の曲を書き出しました。スピーカーの設計、映像の見た目、楽譜も入っています。音声ファイル、歌詞、番組、星、設定は入っていません。",
		);
	} catch {
		showToast("書き出せませんでした。", true);
	}
};

$("bIn").onclick = () => $("bFile").click();

/** What people wrote and put together. A file holds these up to 0.15 only; it may be the one copy its person has. */
const WRITTEN_KEYS = /^(lyric|idea|list):/;
/** What a file brings besides its song, and how the page names it. */
const BROUGHT_ALONG = {
	"lyric:": (count) => `歌詞 ${count}`,
	"idea:": (count) => `メモ ${count}`,
	"list:": (count) => `プレイリスト ${count}`,
	"spk:": (count) => `スピーカーの設計 ${count}`,
	"vlook:": (count) => `映像の見た目 ${count}`,
	"sheet:": (count) => `楽譜 ${count}`,
	"track:": (count) => `パターンの曲 ${count}`,
};

$("bFile").onchange = async (event) => {
	const file = event.target.files[0];
	event.target.value = "";
	if (!file) return;
	let imported;
	try {
		const written = JSON.parse(await file.text());
		if (written.format !== "hotmilk.dj" || !isRecord(written.project)) throw 0;
		if (!(written.version <= FILE_VERSION)) {
			showToast(`「${file.name}」は、新しい 101 Studio で書き出されています。先に更新してください。`, true);
			return;
		}
		imported = written.project;
	} catch {
		showToast(`「${file.name}」は 101 Studio のプロジェクトではありません。`, true);
		return;
	}
	const countKeys = (key) => Object.keys(imported).filter((name) => name.startsWith(key)).length;
	if (
		!(await confirmDialog(
			`「${file.name}」を読み込みますか？ トラック ${countKeys("trk:")}、クリップ ${countKeys("clip:")}。${pi.files ? "今の曲は保存してから、新しい曲として開きます。" : "今の曲と入れ替わります。「元に戻す」で戻せます。"}今あるものは変わりません。ファイルにある歌詞、メモ、プレイリスト、スピーカーの設計、映像の見た目、楽譜は、ここにないものだけ足します。`,
			"読み込む",
		))
	)
		return;
	// A file of 0.15 or before also holds what its person chose and played (the show, stars, settings): that stays in the file.
	const song = Object.entries(imported).filter(([key]) => SONG_KEYS.test(key));
	const played = songsPlayedIn(song.map(([, value]) => value));
	const isBrought = (key) =>
		MADE_KEYS.test(key) || WRITTEN_KEYS.test(key) || (key.startsWith("track:") && played.has(key.slice(6)));
	const more = Object.entries(imported).filter(([key]) => isBrought(key) && project[key] == null);
	const fit = [...song, ...more].filter(([key, value]) => isFitFor(key, value));
	try {
		await saveBeforeLeaving();
	} catch (error) {
		showToast("読み込みをやめました。今の曲を保存できません。" + error.message, true);
		return;
	}
	const name = file.name.replace(/\.json$/i, "").slice(0, 60);
	try {
		await swapProject({ ...Object.fromEntries(fit), proj: { id: createId(), name } });
	} catch (error) {
		showToast(`「${name}」を読み込めませんでした。` + error.message, true);
		return;
	}
	$("help").close();
	const added = Object.entries(BROUGHT_ALONG)
		.map(([prefix, words]) => [words, fit.filter(([key]) => key.startsWith(prefix)).length])
		.filter(([, count]) => count)
		.map(([words, count]) => words(count));
	const left = song.length + more.length - fit.length;
	const isLeftInFile = Object.keys(imported).some((key) => /^(stat:|mc$|fav$)/.test(key));
	showToast(
		[
			`「${name}」を読み込みました。`,
			added.length ? `${added.join("、")}を足しました。` : "",
			left ? `壊れていた ${left} 件は入れていません。` : "",
			isLeftInFile ? "ファイルの番組、星、設定は入れていません。" : "",
		].join(""),
	);
};
