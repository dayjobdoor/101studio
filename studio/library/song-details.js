// The song sheet: its tags, picture, stars and plays; looking its tags up in public catalogs; and writing them into its file.
// Opened for one song or for several at once, where only what is changed is applied to all of them.

const SHEET_FIELDS = {
	title: "sgTitle",
	artist: "sgArtist",
	album: "sgAlbum",
	albumArtist: "sgAlbumArtist",
	label: "sgLabel",
	genre: "sgGenre",
	year: "sgYear",
	track: "sgTrack",
	comment: "sgNote",
	lyrics: "sgLyrics",
	key: "sgKey",
};
const SHEET_NAMES = {
	title: "曲名",
	artist: "アーティスト",
	album: "アルバム",
	albumArtist: "アルバムアーティスト",
	label: "レーベル",
	genre: "ジャンル",
	year: "年",
	track: "曲番号",
	lyrics: "歌詞",
	cover: "ジャケット",
};
let sheetSongs = [];
const sheet = { opened: {}, art: null, artChanged: false, hadArt: false, covers: new Map(), job: 0 };
const isSheetFor = (song) => sheetSongs.length === 1 && sheetSongs[0] === song && $("song").open;

/** What is known of a song's tags: what was set here, else what its file said. */
function songTags(song) {
	const tags = song.file ? project["tag:" + fileKey(song)] || {} : {};
	const analysis = song.file ? analysisOf(song) || {} : {};
	const facts = songFacts(song);
	const known = Object.fromEntries(
		["title", "artist", "album", "albumArtist", "label", "genre", "year", "track", "comment", "lyrics"].map(
			(field) => [field, String(tags[field] ?? analysis[field] ?? "")],
		),
	);
	return {
		...known,
		title: known.title || song.name,
		key: song.key || facts.key || "",
		bpm: song.bpm || facts.bpm ? String(+(song.bpm || facts.bpm).toFixed(2)) : "",
	};
}

function showSheetArt(art) {
	URL.revokeObjectURL($("sgArt").src);
	$("sgArt").hidden = !art;
	$("sgNoArt").hidden = !!art;
	$("sgArtX").hidden = !art;
	if (art) $("sgArt").src = URL.createObjectURL(new Blob([art.bytes], { type: art.type }));
	sheet.art = art;
}

function renderSheetStats() {
	const songs = sheetSongs;
	const stats = songs.map(songStats);
	const same = (field) =>
		stats.every((stat) => (stat[field] || 0) === (stats[0][field] || 0)) ? stats[0][field] || 0 : null;
	const name = songs.length === 1 ? songs[0].name : `${songs.length} 曲`;
	$("sgRate").replaceChildren(
		starButtons(same("r"), name, (stars) => rateSong(songs, stars).then(renderSheetStats)),
		heartButton(same("f"), name, () => loveSongs(songs).then(renderSheetStats)),
	);
	const plays = same("n");
	if (document.activeElement !== $("sgPlays")) $("sgPlays").value = plays ?? "";
	$("sgPlays").placeholder = plays == null ? "ばらばら" : "0";
	const last = Math.max(0, ...stats.map((stat) => stat.at || 0));
	$("sgLast").textContent = last ? `最後に流した日: ${daysAgo(last)}` : "まだ流していません";
}
const setPlays = (count) =>
	setSongStats(sheetSongs, { n: clamp(Math.round(count) || 0, 0, 999999) }).then(renderSheetStats);
$("sgPd").onclick = () => setSongStats(sheetSongs, ({ n = 0 }) => ({ n: Math.max(0, n - 1) })).then(renderSheetStats);
$("sgPu").onclick = () => setSongStats(sheetSongs, ({ n = 0 }) => ({ n: n + 1 })).then(renderSheetStats);
$("sgPlays").onchange = () => $("sgPlays").value.trim() !== "" && setPlays(parseInt($("sgPlays").value, 10));

function openSongDetails(...songs) {
	sheetSongs = songs;
	const [song] = songs;
	const one = songs.length === 1;
	const job = ++sheet.job;
	Object.assign(sheet, { artChanged: false, hadArt: false });
	$("sgT").textContent = one ? song.name : `${songs.length} 曲をまとめて直す`;
	const loud = one && songLoudness(song);
	$("sgI").textContent = one
		? [
				song.file?.name,
				song.file ? (song.file.size / 1048576).toFixed(1) + " MB" : songStatus(song),
				songLength(song) ? formatTime(songLength(song)) : "",
				loud ? formatLufs(loud[0]) : "",
			]
				.filter(Boolean)
				.join(" · ")
		: "書きかえた欄だけが、選んだ曲すべてに入ります。";
	const files = songs.filter((each) => each.file);
	$("sgForm").hidden = !files.length;
	const all = files.map(songTags);
	sheet.opened = {};
	for (const [field, id] of [...Object.entries(SHEET_FIELDS), ["bpm", "sgBpm"]]) {
		const values = new Set(all.map((tags) => tags[field]));
		const input = $(id);
		input.value = sheet.opened[field] = values.size === 1 ? [...values][0] : "";
		input.placeholder = values.size > 1 ? "ばらばら" : { sgKey: "Am", sgTrack: "3/12" }[id] || "";
		// A title, a key, lyrics and a tempo belong to one song.
		input.closest("label").hidden = !one && ["title", "bpm", "key", "track", "lyrics"].includes(field);
	}
	$("sgGenres").replaceChildren(
		...[
			...new Set(
				allSongs()
					.filter((each) => each.file)
					.map((each) => songTags(each).genre)
					.filter(Boolean),
			),
		]
			.sort()
			.map((value) => el("option", { value })),
	);
	showSheetArt(null);
	$("sgArtB").classList.toggle("many", !one);
	renderSheetStats();
	$("sgFindB").hidden = !one || !song.file || !pi.desk;
	$("sgFindLyr").hidden = !one || !pi.desk;
	$("sgDiscogsRow").hidden = true;
	$("sgFound").replaceChildren();
	$("sgFindS").textContent = "";
	$("sgMore").hidden = !one;
	const taggable = files.some(isTaggable);
	$("sgFile").hidden = !files.length || !pi.desk;
	$("sgFile").disabled = !taggable;
	$("sgFile").title = taggable
		? "今の内容を、曲のファイルのタグにも書く。音は変えません"
		: files.some(isReadOnly)
			? "ミュージックの外にあるファイルは変えません。スタジオの中には保存できます"
			: "ファイルに書けるのは、MP3 と FLAC の曲です。スタジオの中には保存できます";
	$("sgBack").hidden = !(one && song.dir && taggable && pi.desk);
	$("sgSave").hidden = !files.length;
	$("sgArtIn").hidden = !taggable;
	if (one) renderSheetLists(song);
	$("sgDub").hidden = !(song.file || song.buffer);
	$("sgDel").hidden = BUILTIN_SONGS.includes(song) || !!song.dir;
	$("sgOut").hidden = !song.file || !pi.save || !/\.(mp3|flac)$/i.test(song.file.name);
	if ($("sgLossless")) $("sgLossless").hidden = !one || !song.file || !pi.desk;
	if ($("sgMp3GainB")) $("sgMp3GainB").hidden = !song.file || !/\.mp3$/i.test(song.file.name);
	if (!$("song").open) showDialog($("song"));
	if (one && song.file) readSheetArt(song, job);
}

async function readSheetArt(song, job) {
	try {
		const { fields } = readSongTags(new Uint8Array(await song.file.arrayBuffer()));
		if (job !== sheet.job || sheet.artChanged) return;
		sheet.hadArt = !!fields.art;
		if (fields.art) showSheetArt({ type: fields.art.type, bytes: fields.art.bytes.slice() });
		const gone = new Set(project["tag:" + fileKey(song)]?.gone || []);
		for (const field of ["track", "albumArtist", "label", "lyrics"]) {
			const input = $(SHEET_FIELDS[field]);
			if (input.value || gone.has(field) || !fields[field]) continue;
			input.value = fields[field];
			// As the field has it, which writes the ends of lines its own way: what nobody touched is no change.
			sheet.opened[field] = input.value.trim();
		}
	} catch {}
}

function renderSheetLists(song) {
	$("sgLists").replaceChildren(
		...playlists().map((playlist) => {
			const button = el("button", {
				textContent: playlist.name,
				onclick: async () => {
					const list = deepCopy(project["list:" + playlist.id]);
					const i = list.ids.indexOf(song.id);
					i < 0 ? list.ids.push(song.id) : list.ids.splice(i, 1);
					const words = i < 0 ? `「${list.name}」に入れた` : `「${list.name}」から外した`;
					if (!(await commitDjStep({ ["list:" + playlist.id]: list }, words))) return;
					setPressed(button, i < 0);
				},
			});
			setPressed(button, (playlist.ids || []).includes(song.id));
			button.style.setProperty("--c", "var(--go)");
			return button;
		}),
		...(playlists().length
			? []
			: [el("span", { className: "lb", textContent: "「追加」からプレイリストを作れます" })]),
	);
}

/** The fields that were changed since the sheet was opened. */
function changedSheetFields() {
	const changes = {};
	for (const [field, id] of Object.entries(SHEET_FIELDS)) {
		const value = $(id).value.trim();
		if (value === sheet.opened[field]) continue;
		if (field === "key" && value && !KEY_NAME.test(value)) continue;
		changes[field] = value;
	}
	return changes;
}

/**
 * A song's kept tags with `changes` in them. An empty field alone may be one that was never known: `gone` names those
 * a person emptied, which its file should lose too.
 */
function tagsWith({ gone = [], ...now } = {}, changes) {
	const emptied = new Set([...gone, ...Object.keys(changes)].filter((field) => !(changes[field] ?? "")));
	return { ...now, ...changes, ...(emptied.size ? { gone: [...emptied] } : {}) };
}

/** Answers whether all of it was saved. */
async function saveSongSheet() {
	const changes = changedSheetFields();
	const songs = sheetSongs.filter((song) => song.file);
	const all = {};
	if (Object.keys(changes).length)
		for (const song of songs) all["tag:" + fileKey(song)] = tagsWith(project["tag:" + fileKey(song)], changes);

	if (Object.keys(all).length && !(await commit(all))) return false;
	for (const song of songs) withSongName(song);
	const bpm = parseFloat($("sgBpm").value);
	if (songs.length === 1 && bpm >= 40 && bpm <= 220 && $("sgBpm").value.trim() !== sheet.opened.bpm) {
		const [song] = songs;
		if (!(await commit({ ["fix:" + fileKey(song)]: { hint: bpm, near: null, sure: true } }, false))) return false;
		songCache.delete(song);
		song.bpm = bpm;
	}
	renderSongList();
	renderDj();
	for (const [field, value] of Object.entries(changes)) sheet.opened[field] = value;
	return true;
}

/**
 * What a file's tags should say of a song: what a person set or emptied here. What the studio found out by itself goes only
 * where the file says nothing.
 */
function fileTagsOf(song) {
	const { r, n } = songStats(song);
	const { gone = [], ...set } = project["tag:" + fileKey(song)] || {};
	const { title, key, bpm } = songTags(song);
	const loud = songLoudness(song);
	const missing = {
		title,
		key,
		bpm: +bpm || "",
		...(loud ? { gain: REPLAYGAIN_AT - loud[0], peak: 10 ** (loud[1] / 20) } : {}),
	};
	const isSet = ([field, value]) => value && (SHEET_FIELDS[field] || field === "albumArtist");
	return {
		missing,
		...Object.fromEntries(Object.entries(set).filter(isSet)),
		...Object.fromEntries(gone.map((field) => [field, ""])),
		...(project["fix:" + fileKey(song)]?.hint ? { bpm: +bpm } : {}),
		...(r == null ? {} : { rating: r }),
		...(n == null ? {} : { plays: n }),
		...(sheet.artChanged ? { art: sheet.art } : {}),
	};
}

$("sgSave").onclick = async () => {
	if (!(await saveSongSheet())) return;
	$("song").close();
	showToast(
		sheet.artChanged
			? "保存しました。ジャケットはファイルの中に入るものなので、「ファイルにも書く」で保存されます。"
			: "保存しました。曲のファイルは変えていません。",
	);
};
$("sgFile").onclick = async () => {
	if (!(await saveSongSheet())) return;
	const songs = sheetSongs;
	// The picture is taken now: the sheet may show another song by the time a file is written.
	const tags = new Map(songs.filter((song) => song.file).map((song) => [song, fileTagsOf(song)]));
	await writeManyTags(songs, (song) => tags.get(song));
	if (sheetSongs === songs && $("song").open) openSongDetails(...songs);
};
$("sgBack").onclick = async () => {
	const [song] = sheetSongs;
	try {
		await takeBackTags(song);
		showToast("ファイルのタグを、書き込む前に戻しました。");
		if (isSheetFor(song)) openSongDetails(song);
	} catch (error) {
		showToast(
			/no earlier tag/.test(error.message)
				? "この曲には、まだ書き込んでいません。"
				: "戻せませんでした。" + explainMacError(error.message),
			true,
		);
	}
};
$("sgX").onclick = () => $("song").close();
closeOutside($("song"));

/* ---- the picture ---- */
$("sgArtIn").onclick = () => $("sgArtF").click();
$("sgArtF").onchange = async () => {
	const file = $("sgArtF").files[0];
	$("sgArtF").value = "";
	if (!file) return;
	if (file.size > 6e6) return showToast("6 MB までの画像を選んでください。", true);
	sheet.artChanged = true;
	showSheetArt({ type: file.type, bytes: new Uint8Array(await file.arrayBuffer()) });
};
$("sgArtX").onclick = () => {
	sheet.artChanged = true;
	showSheetArt(null);
};

/* ---- looking tags up ---- */
/** A song's name without what uploaders add: "(HOT MILK) RIDDIM INSTRUMENTAL [HD]" is looked up as "HOT MILK RIDDIM". */
function nameToLookUp(title, artist) {
	const words = speakableTitle(title);
	const parts = words.split(/\s+[-–—]\s+/);
	if (!artist && parts.length === 2) return { artist: parts[0], title: parts[1] };
	return { artist, title: words };
}
/** The better answers first: like words, a length near the song's own. */
function rankFound(found, wanted, seconds) {
	const near = (a, b) => {
		const [x, y] = [a, b].map(
			(text) =>
				new Set(
					foldText(text)
						.split(/[^\p{L}\p{N}]+/u)
						.filter(Boolean),
				),
		);
		if (!x.size || !y.size) return 0;
		return [...x].filter((word) => y.has(word)).length / Math.max(x.size, y.size);
	};
	const worth = (row) =>
		2 * near(row.title, wanted.title) +
		(wanted.artist ? 1.5 * near(row.artist, wanted.artist) : 0) +
		(seconds && row.seconds ? Math.max(0, 1 - Math.abs(row.seconds - seconds) / 20) : 0) +
		(row.cover ? 0.1 : 0);
	return found
		.map((row) => [row, worth(row)])
		.sort((x, y) => y[1] - x[1])
		.map(([row]) => row);
}

lookupKeyPanel("discogs", "Discogs", {
	open: "sgDiscogsB",
	row: "sgDiscogsRow",
	input: "sgDiscogsTok",
	save: "sgDiscogsSave",
});

$("sgFind").onclick = async () => {
	const [song] = sheetSongs;
	const { job } = sheet;
	const wanted = nameToLookUp($("sgTitle").value.trim() || song.name, $("sgArtist").value.trim());
	$("sgFind").disabled = true;
	$("sgFindS").textContent = `「${[wanted.artist, wanted.title].filter(Boolean).join(" / ")}」を探しています…`;
	try {
		const [base, discogs] = await Promise.allSettled([
			callMac("songLookup", wanted),
			callMac("discogsLookup", wanted),
		]);
		if (job !== sheet.job) return;
		const rows = [];
		if (discogs.status === "fulfilled") rows.push(...(discogs.value.results || []));
		if (base.status === "fulfilled") rows.push(...base.value);
		if (!rows.length && base.status === "rejected" && discogs.status === "rejected") throw base.reason;
		const found = rankFound(rows, wanted, songLength(song));
		const hint =
			discogs.status === "fulfilled" && discogs.value.needsToken
				? "（Discogs も使うには「Discogs 設定」からトークンを入力）"
				: "";
		$("sgFindS").textContent = found.length
			? `近いものを上にしました。押すと欄に入ります。${hint}`
			: `見つかりませんでした。曲名やアーティストを短くすると、見つかることがあります。${hint}`;
		$("sgFound").replaceChildren(...found.slice(0, 15).map((row) => foundRow(row, song)));
	} catch (error) {
		if (job === sheet.job) $("sgFindS").textContent = "探せませんでした。" + explainMacError(error.message);
	} finally {
		$("sgFind").disabled = false;
	}
};

$("sgFindLyr").onclick = async () => {
	const [song] = sheetSongs;
	const { job } = sheet;
	const wanted = nameToLookUp($("sgTitle").value.trim() || song.name, $("sgArtist").value.trim());
	const album = $("sgAlbum").value.trim();
	$("sgFindLyr").disabled = true;
	$("sgFindS").textContent = `「${[wanted.artist, wanted.title].filter(Boolean).join(" / ")}」の歌詞を探しています…`;
	try {
		const found = await callMac("lyricsLookup", { ...wanted, ...(album ? { album } : {}) });
		if (job !== sheet.job) return;
		$("sgFindS").textContent = found.length
			? "歌詞が見つかりました。押すと下の歌詞欄に入ります。"
			: "歌詞は見つかりませんでした。曲名やアーティストを整えて再検索してみてください。";
		$("sgFound").replaceChildren(...found.slice(0, 8).map((row) => foundLyricsRow(row, song)));
	} catch (error) {
		if (job === sheet.job) $("sgFindS").textContent = "歌詞を探せませんでした。" + explainMacError(error.message);
	} finally {
		$("sgFindLyr").disabled = false;
	}
};

$("sgToVoice").onclick = async () => {
	const text = $("sgLyrics").value.trim();
	if (!text) return showToast("先に歌詞を入力するか、ネットで探してください。");
	const title = $("sgTitle").value.trim() || sheetSongs[0]?.name || "無題";
	const id = createId();
	if (!(await commit({ ["lyric:" + id]: { title, body: text, at: Date.now() } }))) return;
	currentLyricId = id;
	$("song").close();
	showPage("voice");
	showVoicePage("lyric");
	showToast(`「${title}」の歌詞を作詞帳へ送りました。`);
};

function foundLyricsRow(row, song) {
	const apart = songLength(song) && row.seconds ? row.seconds - songLength(song) : 0;
	const preview = (row.plain || "").split("\n").slice(0, 2).join(" / ").slice(0, 80);
	return el(
		"button",
		{
			type: "button",
			className: "sgo sgol",
			onclick: () => {
				const input = $("sgLyrics");
				input.value = row.plain;
				input.classList.remove("fresh");
				requestAnimationFrame(() => input.classList.add("fresh"));
				$("sgFindS").textContent = "歌詞を入れました。「ファイルにも書く」で ID3 / FLAC タグに埋め込めます。";
			},
		},
		el("span", { className: "sgc" }, createIcon("note")),
		el(
			"span",
			{},
			el("b", { textContent: `${row.title}${row.artist ? " — " + row.artist : ""}` }),
			el("small", { textContent: preview }),
		),
		el("small", {
			className: Math.abs(apart) > 12 ? "warn" : "",
			textContent: row.seconds ? formatTime(row.seconds) : "",
		}),
		el("small", {
			className: "sgsrc",
			textContent: row.synced ? "LRCLIB · 同期" : row.from === "lrclib" ? "LRCLIB" : "lyrics.ovh",
		}),
	);
}

function foundRow(row, song) {
	const picture = el("span", { className: "sgc" }, createIcon("wave"));
	loadCover(row.cover).then((art) => {
		if (!art) return;
		const image = el("img", { alt: "", src: URL.createObjectURL(new Blob([art.bytes], { type: art.type })) });
		image.onload = image.onerror = () => URL.revokeObjectURL(image.src);
		picture.replaceChildren(image);
	});
	const apart = songLength(song) && row.seconds ? row.seconds - songLength(song) : 0;
	const sourceLabel = row.from === "discogs" ? "Discogs" : row.from === "itunes" ? "iTunes" : "MusicBrainz";
	return el(
		"button",
		{ type: "button", className: "sgo", onclick: () => takeFound(row) },
		picture,
		el(
			"span",
			{},
			el("b", { textContent: row.title }),
			el("small", {
				textContent: [row.artist, row.album, row.label, row.year].filter(Boolean).join(" · "),
			}),
		),
		el("small", {
			className: Math.abs(apart) > 12 ? "warn" : "",
			title: Math.abs(apart) > 12 ? "長さが違うので、別の録音かもしれません" : "",
			textContent: row.seconds ? formatTime(row.seconds) : row.catno || "",
		}),
		el("small", { className: "sgsrc " + row.from, textContent: sourceLabel }),
	);
}

function loadCover(cover) {
	if (!cover) return Promise.resolve(null);
	if (!sheet.covers.has(cover))
		sheet.covers.set(
			cover,
			callMac("songCover", { cover })
				.then(({ type, base64 }) =>
					type ? { type, bytes: Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)) } : null,
				)
				.catch(() => null),
		);
	if (sheet.covers.size > 60) sheet.covers.delete(sheet.covers.keys().next().value);
	return sheet.covers.get(cover);
}

/** Puts a found song's tags into the fields, marking the changed ones. */
async function takeFound(row) {
	const { job } = sheet;
	const changed = [];
	for (const field of ["title", "artist", "album", "albumArtist", "label", "genre", "year", "track"]) {
		const input = $(SHEET_FIELDS[field]);
		if (!input || !row[field] || input.value === row[field]) continue;
		input.value = row[field];
		changed.push(SHEET_NAMES[field]);
		input.classList.remove("fresh");
		requestAnimationFrame(() => input.classList.add("fresh"));
	}
	const art = $("sgArtIn").hidden ? null : await loadCover(row.cover);
	if (job !== sheet.job) return;
	if (art) {
		sheet.artChanged = true;
		showSheetArt(art);
		changed.push(SHEET_NAMES.cover);
	}
	$("sgFindS").textContent = changed.length
		? `入れました: ${changed.join("、")}。よければ保存してください。`
		: "同じ内容でした。";
}

/* ---- from this song ---- */
$("sgMine").onclick = () => {
	$("song").close();
	openSampleFinder(sheetSongs[0]);
};
if ($("sgConvB"))
	$("sgConvB").onclick = () => {
		const [song] = sheetSongs;
		if (song) convertSongLossless(song, $("sgConvFmt").value);
	};
if ($("sgMp3GainB"))
	$("sgMp3GainB").onclick = () => {
		const [song] = sheetSongs;
		if (song) makeLosslessMp3GainCopy(song);
	};
$("sgDub").onclick = () => {
	const [song] = sheetSongs;
	$("song").close();
	placeSong(song, true).then((ok) => {
		if (ok) {
			daw.view = "dub";
			showPage("daw");
		}
	});
};
$("sgDel").onclick = () => {
	const [song] = sheetSongs;
	$("song").close();
	if (song.file || song.buffer) removeSong(song);
	else {
		const question = `「${song.name}」を削除しますか？`;
		warningOfUse(song.id, song.name)
			.then((warning) => confirmDialog(warning + question, "削除する"))
			.then((yes) => yes && commit({ ["track:" + song.id]: null }));
	}
};
$("sgOut").onclick = async () => {
	const [song] = sheetSongs;
	try {
		if (!(await saveSongSheet())) return;
		const bytes = new Uint8Array(await song.file.arrayBuffer());
		const { head } = changedSongHead(bytes, fileTagsOf(song));
		await pi.save(
			song.file.name,
			new Blob([head, bytes.subarray(readSongTags(bytes).length)], { type: song.file.type }),
		);
		showToast("タグを書き込んだコピーを保存しました。音は元のままです。");
	} catch (error) {
		showToast("書き出せませんでした。" + error.message, true);
	}
};
