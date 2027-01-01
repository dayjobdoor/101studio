// The song list on the DJ page: filtering, sorting, drawing and selecting.

let selectedSongId = null;
let shownSongs = [];

/** Songs marked together, for doing something to all of them; a plain press marks one. */
const pickedSongs = new Set();
let pickedFrom = null;

const bpmOfSong = (song) => song.bpm || songFacts(song).bpm || 0;
const keyOfSong = (song) => song.key || songFacts(song).key || "";
/** The list's columns: [heading, width, what it is sorted by, whether the largest comes first, title]. */
const SONG_COLUMNS = {
	fav: ["♥", 34, (song) => songStats(song).f || 0, true, "お気に入り"],
	rate: ["評価", 92, (song) => songStats(song).r || 0, true],
	bpm: ["BPM", 52, bpmOfSong, false],
	key: ["キー", 50, (song) => keyOfSong(song) || "~", false],
	len: ["長さ", 54, (song) => songLength(song) || 0, false],
	plays: ["回数", 50, (song) => songStats(song).n || 0, true, "流した回数"],
	last: ["前回", 74, (song) => songStats(song).at || 0, true, "最後に流した日"],
	genre: ["ジャンル", 96, (song) => foldText(songTags(song).genre) || "~", false],
	year: ["年", 48, (song) => songTags(song).year || "~", false],
	loud: ["大きさ", 62, (song) => songLoudness(song)?.[0] ?? -99, true, "音の大きさ（LUFS）"],
};
const COLUMNS_AT_FIRST = ["fav", "rate", "bpm", "key", "len", "plays"];
const shownColumns = () =>
	(isList(project.cols) ? project.cols : COLUMNS_AT_FIRST).filter((column) => SONG_COLUMNS[column]);

/** What a column's cell says of a song; for the heart and the stars, what is lit. */
function cellWords(column, song) {
	const stats = songStats(song);
	if (column === "fav") return stats.f;
	if (column === "rate") return stats.r;
	if (column === "bpm") return bpmOfSong(song) ? Math.round(bpmOfSong(song)) : "—";
	if (column === "key") return keyOfSong(song) || "—";
	if (column === "len") return songLength(song) ? formatTime(songLength(song)) : "—";
	if (column === "plays") return stats.n || "—";
	if (column === "last") return stats.at ? daysAgo(stats.at) : "—";
	if (column === "loud") return songLoudness(song) ? songLoudness(song)[0].toFixed(1).replace("-", "−") : "—";
	return songTags(song)[column] || "—";
}

function columnCell(column, song, fit) {
	const cell = el("td", { className: "c-" + column });
	const words = cellWords(column, song);
	if (column === "fav") cell.append(heartButton(words, song.name, () => loveSongs([listedSong(song)])));
	else if (column === "rate")
		cell.append(starButtons(words, song.name, (stars) => rateSong([listedSong(song)], stars)));
	else cell.textContent = words;
	if (column === "bpm") {
		cell.classList.toggle("good", !!fit.bpm);
		cell.title = fit.bpm ? "流れている曲とシンクできます" : "";
	} else if (column === "key") {
		cell.classList.toggle("good", !!fit.key);
		cell.title = fit.key ? "流れている曲と響きが合います" : "";
	}
	return cell;
}

/** The song as the lists have it now: a row may stay while the project makes its song anew. */
const listedSong = (song) => allSongs().find((one) => one.id === song.id) ?? song;

function pickSong(song, event) {
	if (event.shiftKey && pickedFrom) {
		const [from, to] = [pickedFrom, song.id].map((id) => shownSongs.findIndex((shown) => shown.id === id));
		if (from >= 0)
			for (const shown of shownSongs.slice(Math.min(from, to), Math.max(from, to) + 1)) pickedSongs.add(shown.id);
	} else if (event.metaKey || event.ctrlKey) {
		// The song marked before belongs to the choice that begins here.
		if (!pickedSongs.size && selectedSongId && selectedSongId !== song.id) pickedSongs.add(selectedSongId);
		pickedSongs.has(song.id) ? pickedSongs.delete(song.id) : pickedSongs.add(song.id);
		pickedFrom = song.id;
	} else {
		pickedSongs.clear();
		pickedFrom = song.id;
	}
	selectedSongId = song.id;
	markSelectedSong();
	renderPicked();
}

/** The bar for what is done to several songs at once. */
function renderPicked() {
	const songs = allSongs().filter((song) => pickedSongs.has(song.id));
	$("picked").hidden = songs.length < 2;
	if (songs.length < 2) return;
	const name = `${songs.length} 曲`;
	const lists = el(
		"select",
		{
			ariaLabel: "プレイリストに入れる",
			onchange: () => {
				putInPlaylist(lists.value, songs);
				lists.value = "";
			},
		},
		el("option", { value: "", textContent: "プレイリストへ…" }),
		...playlists().map((list) => el("option", { value: "list:" + list.id, textContent: list.name })),
	);
	lists.hidden = !playlists().length;
	const stats = songs.map(songStats);
	const stars = stats.every((stat) => stat.r === stats[0].r) ? stats[0].r : 0;
	$("picked").replaceChildren(
		el("b", { textContent: `${name}を選択中` }),
		starButtons(stars, name, (count) => rateSong(songs, count).then(renderPicked)),
		heartButton(
			stats.every((stat) => stat.f),
			name,
			() => loveSongs(songs).then(renderPicked),
		),
		el("button", { textContent: "タグをまとめて直す", onclick: () => openSongDetails(...songs) }),
		el("button", {
			textContent: "次にかける",
			onclick: () => {
				queueSongs(songs.filter((song) => !songQueue.includes(song.id)));
				showToast(`${name}を、次にかける曲に入れました。`);
			},
		}),
		lists,
		el("button", {
			className: "push",
			textContent: "選択をやめる",
			onclick: () => {
				pickedSongs.clear();
				markSelectedSong();
				renderPicked();
			},
		}),
	);
}

function openColumnPanel() {
	const set = (columns) => commit({ cols: columns }, false).then(renderSongList);
	openFinePanel(
		"cols",
		"一覧に出す列",
		() => [
			fineGroup(
				"押して出し入れします",
				el(
					"div",
					{ className: "bar wide" },
					...Object.entries(SONG_COLUMNS).map(([column, [heading, , , , title = heading]]) => {
						const button = el("button", {
							textContent: title,
							onclick: () => {
								const now = new Set(shownColumns());
								now.has(column) ? now.delete(column) : now.add(column);
								set(Object.keys(SONG_COLUMNS).filter((known) => now.has(known))).then(() =>
									setPressed(button, now.has(column)),
								);
							},
						});
						setPressed(button, shownColumns().includes(column));
						return button;
					}),
				),
				el("p", {
					className: "lb lvs",
					textContent: "画面の幅が足りないときは、大事な列だけが残ります。見出しを押すと並べ替えます。",
				}),
			),
		],
		{
			reset: () => set(null).then(openColumnPanel),
		},
	);
}

/** What the list showed when it was drawn last, and what each of its rows did. */
let drawnSongList = "";
const drawnRows = new Map();
/** The columns it has, and whether its rows can be moved: what every row goes by. */
let shownColumnsNow = [];
let isShelfMovable = false;

/** A list longer than this has only the rows that can be seen, and some around them: a drive may bring ten thousand songs. */
const ROWS_ALL_DRAWN = 200;
const ROWS_AROUND = 30;
let rowHeight = 42;

/**
 * Draws the list where it can be seen, and only the rows that show something else than before: the project changes with
 * every knob of every page, and a shelf may hold thousands of songs. The DJ page draws it when it is shown.
 */
function renderSongList() {
	if (currentPage !== "dj") return;
	const columns = shownColumns();
	const words = foldText($("find").value).split(/\s+/).filter(Boolean);
	const order = shelfOrder();
	const isThere = shelfTest();
	shownSongs = allSongs().filter((song) => {
		if (!isThere(song)) return false;
		if (!words.length) return true;
		const { album, genre, comment } = songTags(song);
		const text = foldText([song.name, song.artist, album, genre, comment].filter(Boolean).join(" "));
		return words.every((word) => text.includes(word));
	});
	const sortBy = (worthOf, isAscending) => {
		const worth = new Map(shownSongs.map((song) => [song, worthOf(song)]));
		shownSongs.sort((a, b) => {
			const [x, y] = [worth.get(a), worth.get(b)];
			return (x < y ? -1 : x > y ? 1 : 0) * (isAscending ? 1 : -1);
		});
	};
	if (songSortKey)
		sortBy(
			songSortKey === "name" ? (song) => song.name.toLowerCase() : SONG_COLUMNS[songSortKey][2],
			songSortAscending,
		);
	else if (order) {
		const places = new Map(order.map((id, i) => [id, i]));
		sortBy((song) => places.get(song.id), true);
	} else if (currentShelf === "often") sortBy((song) => songStats(song).n || 0, false);
	shownColumnsNow = columns;
	isShelfMovable = isOrdered() && !songSortKey && !words.length;
	const heads = JSON.stringify([columns, songSortKey, songSortAscending]);
	if (heads !== drawnSongList) {
		drawnSongList = heads;
		drawSongHeads(columns);
	}
	drawSongRows();
	const missing = currentShelf.startsWith("list:") ? new Set(order).size - shownSongs.length : 0;
	$("none").hidden = shownSongs.length > 0 && !(missing > 0 && !words.length);
	$("none").textContent = words.length
		? `「${$("find").value.trim()}」に合う曲はありません。`
		: missing > 0
			? `いま見つからない曲が ${missing} 曲あります。入っているドライブやフォルダをつなぐと、ここに戻ります。`
			: {
					next: "次に流す曲を、ここに並べます。曲をドラッグするか、曲の右の印を押してください。",
					loved: "♥ を押した曲が、ここに並びます。",
					often: "流した曲が、回数の多い順に並びます。",
					fresh: "まだ流していない曲はありません。",
				}[currentShelf] ||
				(isOrdered() ? "まだ曲がありません。曲をこの名前へドラッグするか、曲の「⋯」から入れられます。" : "");
	renderPicked();
}

function drawSongHeads(columns) {
	const heading = (key, label, title) => {
		const header = el(
			"th",
			{ className: "c-" + key },
			el("button", {
				textContent: label + (songSortKey === key ? (songSortAscending ? " ↑" : " ↓") : ""),
				title: title || "",
				ariaLabel: title || label,
				onclick: () => {
					songSortAscending = songSortKey === key ? !songSortAscending : !SONG_COLUMNS[key]?.[3];
					songSortKey = key;
					renderSongList();
				},
			}),
		);
		if (songSortKey === key) header.ariaSort = songSortAscending ? "ascending" : "descending";
		return header;
	};
	$("cols").replaceChildren(
		el("col", { className: "n" }),
		...columns.map((column) => {
			const col = el("col", { className: "c-" + column });
			col.style.width = SONG_COLUMNS[column][1] + "px";
			return col;
		}),
		el("col", { className: "x" }),
	);
	$("heads").replaceChildren(
		heading("name", "曲名"),
		...columns.map((column) => heading(column, SONG_COLUMNS[column][0], SONG_COLUMNS[column][4])),
		el("th"),
	);
}

const songScroller = () => $("list").closest(".scr");

/** The places of the first song that is drawn and of the one behind the last. */
function rowsInView() {
	const count = shownSongs.length;
	if (count <= ROWS_ALL_DRAWN) return [0, count];
	const { scrollTop, clientHeight } = songScroller();
	const first = clamp(Math.floor(scrollTop / rowHeight) - ROWS_AROUND, 0, Math.max(0, count - 1));
	return [first, Math.min(count, first + Math.ceil(clientHeight / rowHeight) + 2 * ROWS_AROUND)];
}

/** Draws the rows that are in view. A row that would show the same as before stays, with what has the keyboard in it. */
function drawSongRows() {
	const [from, to] = rowsInView();
	const done = new Set((project[tonightKey()]?.songs || []).map((played) => played[1]));
	const rows = shownSongs.slice(from, to).map((song) => {
		const fit = matchWithPlaying({ ...song, bpm: bpmOfSong(song), key: keyOfSong(song) });
		const shown = JSON.stringify([
			song.name,
			song.artist,
			songStatus(song),
			songQueue.indexOf(song.id),
			deckA.track?.id === song.id,
			deckB.track?.id === song.id,
			done.has(song.id),
			hasCover(song),
			fit.bpm,
			fit.key,
			isShelfMovable && currentShelf === "next" ? 2 : +isShelfMovable,
			...shownColumnsNow,
			...shownColumnsNow.map((column) => cellWords(column, song)),
		]);
		const drawn = drawnRows.get(song.id);
		if (drawn?.shown === shown) return [song.id, drawn];
		return [song.id, { shown, row: songRow(song, fit, done.has(song.id)) }];
	});
	drawnRows.clear();
	for (const [id, drawn] of rows) drawnRows.set(id, drawn);
	const list = $("list");
	const wanted = rows.map(([, { row }]) => row);
	// Only what is not in its place is put there: a row that is moved loses the keyboard and a drag that began on it.
	const stays = new Set(wanted);
	for (const row of [...list.children]) if (!stays.has(row)) row.remove();
	wanted.forEach((row, i) => {
		if (list.children[i] !== row) list.insertBefore(row, list.children[i] ?? null);
		row.classList.toggle("sel", row.dataset.id === selectedSongId);
		row.classList.toggle("pick", pickedSongs.has(row.dataset.id));
	});
	if (wanted[0]?.offsetHeight) rowHeight = wanted[0].offsetHeight;
	$("listTop").firstElementChild.style.height = from * rowHeight + "px";
	$("listEnd").firstElementChild.style.height = (shownSongs.length - to) * rowHeight + "px";
	$("listTop").hidden = !from;
	$("listEnd").hidden = to >= shownSongs.length;
	list.closest("table").classList.toggle("covered", shownSongs.some(hasCover));
}

/** A row of the list. */
function songRow(song, fit, isDone) {
	const btn = (deck) => {
		const load = el("button", {
			textContent: deck.id,
			title: `デッキ${deck.id}に読み込む`,
			ariaLabel: `${song.name} をデッキ${deck.id}に読み込む`,
			onclick: () => loadDeck(deck, listedSong(song)),
		});
		load.style.color = DECK_COLORS[deck.id];
		return load;
	};
	const line = songQueue.indexOf(song.id);
	const cell = el("td", { className: "t1", title: song.name }, coverBox(listedSong(song)));
	for (const deck of [deckA, deckB])
		if (deck.track?.id === song.id) {
			const label = el("span", { className: "in", textContent: deck.id });
			label.style.background = DECK_COLORS[deck.id];
			cell.append(label);
		}
	cell.append(song.name);
	if (song.artist) cell.append(el("span", { className: "by", textContent: song.artist }));
	if (isDone && deckA.track?.id !== song.id && deckB.track?.id !== song.id) {
		cell.append(el("span", { className: "tag", textContent: "済" }));
		cell.classList.add("done");
	}
	if (songStatus(song)) cell.append(el("span", { className: "tag", textContent: songStatus(song) }));
	const queueButton = () => {
		const button = el(
			"button",
			{
				className: "q",
				title: line < 0 ? "次に流す曲に入れる" : "次に流す曲から外す",
				ariaLabel: line < 0 ? `${song.name} を次に流す` : `${song.name} を次に流す曲から外す`,
				onclick: () => toggleQueued(listedSong(song)),
			},
			line < 0 ? createIcon("queue") : String(line + 1),
		);
		setPressed(button, line >= 0);
		return button;
	};
	const details = () =>
		el(
			"button",
			{
				className: "x",
				title: "タグ、評価、プレイリスト、ネタ探し",
				ariaLabel: `${song.name} の詳細`,
				onclick: () => openSongDetails(listedSong(song)),
			},
			"⋯",
		);
	const unqueue = () =>
		el(
			"button",
			{
				className: "x",
				title: "次に流す曲から外す",
				ariaLabel: `${song.name} を次に流す曲から外す`,
				onclick: () => toggleQueued(listedSong(song)),
			},
			createIcon("x"),
		);
	const mover = (sign, title, words, by) =>
		el("button", { className: "x", title, ariaLabel: words, onclick: () => moveOnShelf(song.id, by) }, sign);
	const acts = isShelfMovable
		? [
				currentShelf === "next" ? unqueue() : details(),
				mover("↑", "上へ", `${song.name} を上へ`, -1),
				mover("↓", "下へ", `${song.name} を下へ`, 1),
			]
		: [details(), queueButton()];
	const row = el(
		"tr",
		{
			draggable: true,
			onclick: (event) => {
				if (!event.target.closest("button")) pickSong(listedSong(song), event);
			},
			ondblclick: (event) => {
				if (!event.target.closest("button")) loadDeck(pickFreeDeck(), listedSong(song));
			},
			ondragstart: (event) => startSongDrag(event, listedSong(song)),
		},
		cell,
		...shownColumnsNow.map((column) => columnCell(column, song, fit)),
		el("td", { className: "acts" }, ...acts, btn(deckA), btn(deckB)),
	);
	row.dataset.id = song.id;
	row.classList.toggle("away", isAway(song));
	return row;
}

/** Brings a song's row into view, also one that is not drawn yet. */
function revealSong(id) {
	const at = shownSongs.findIndex((song) => song.id === id);
	if (at < 0) return;
	if (!drawnRows.has(id)) {
		songScroller().scrollTop = (at + 0.5) * rowHeight - songScroller().clientHeight / 2;
		drawSongRows();
	}
	drawnRows.get(id)?.row.scrollIntoView({ block: "nearest" });
}

const markSelectedSong = () => {
	if (selectedSongId) revealSong(selectedSongId);
	for (const row of $("list").children) {
		row.classList.toggle("sel", row.dataset.id === selectedSongId);
		row.classList.toggle("pick", pickedSongs.has(row.dataset.id));
	}
};

function moveSongSelection(step) {
	const i = shownSongs.findIndex((song) => song.id === selectedSongId);
	selectedSongId = shownSongs[clamp(i < 0 ? 0 : i + step, 0, shownSongs.length - 1)]?.id ?? null;
	markSelectedSong();
}

const loadSelectedSong = () => {
	const song = shownSongs.find((song) => song.id === selectedSongId);
	if (song) loadDeck(pickFreeDeck(), song);
	else showToast("↑↓ で曲を選んでください。");
};

songScroller().addEventListener("scroll", () => shownSongs.length > ROWS_ALL_DRAWN && drawSongRows(), {
	passive: true,
});
new ResizeObserver(() => shownSongs.length > ROWS_ALL_DRAWN && currentPage === "dj" && drawSongRows()).observe(
	songScroller(),
);
