// Finds anything in the studio by its name or by everyday words for it: pages, actions, the help, songs, notes. What is not
// found can be asked of Pi. Opened with ⌘K or the magnifier.

const showDawView = (view, action) => () => {
	daw.view = view;
	showPage("daw");
	action?.();
};
const inDaw = (action) => showDawView("edit", action);
const inPage = (page, action) => () => {
	showPage(page);
	action?.();
};
const press = (id) => () => $(id).click();

/** [name, other words it is found by, what opens it, its sign, the page the help knows it as]. */
const FINDER_PAGES = [
	[
		"ホーム",
		"home start はじめる 作った曲 一覧 削除 消す 開く songs list open delete",
		inPage("home"),
		"home",
		"home",
	],
	["DJ", "deck mixer デッキ ミキサー つなぐ 流す play music", inPage("dj"), "queue", "dj"],
	["DTM", "daw timeline arrange edit 編集 トラック へんしゅう 曲作り 並べる クリップ", inPage("daw"), "wave", "daw"],
	["ミックス", "mix fader volume balance 音量 バランス コンプ eq", showDawView("mix"), "sliders"],
	["DUB", "dub echo spring ダブ エコー", showDawView("dub"), "loop"],
	["サンプラー", "sampler pads drums beat パッド ビート ドラム リズム 叩く mpc", inPage("pads"), "note", "pads"],
	["作詞帳", "lyrics write words 歌詞 かし 書く 韻", inPage("voice", () => showVoicePage("lyric")), "pen"],
	["メモ", "notes memo ボイスメモ アイデア 録音", inPage("voice", () => showVoicePage("memo")), "star"],
	["ボイトレ", "training pitch 音程 練習 れんしゅう", inPage("voice", () => showVoicePage("train")), "mic"],
	[
		"ハーモニカ",
		"harmonica blues harp 楽譜 タブ sheet music score",
		inPage("voice", () => showVoicePage("harp")),
		"harp",
	],
	["ラジオ", "radio station show 局 番組 放送", inPage("air"), "phones", "air"],
	["ルーティング", "routing mixer totalmix 出口 出力 でぐち", () => openGearPage("mix"), "sliders"],
	["マトリックス", "matrix routing", () => openGearPage("matrix"), "columns"],
	[
		"機器",
		"devices midi ddj controller interface コントローラー ヘッドホン きき",
		() => openGearPage("devices"),
		"plug",
	],
	[
		"オーディオインターフェース",
		"audio interface rme totalmix fireface babyface focusrite scarlett motu apollo uad console ssl audient evo steinberg presonus gain マイク 端子",
		() => openGearPage("rme"),
		"plug",
	],
	["電子キーボード", "electronic keyboard riddim リディム キーボード 鍵盤 リズム", () => openGearPage("mt40"), "keys"],
	[
		"シンセサイザー",
		"synth synthesizer vocoder シンセ ボコーダー arpeggiator アルペジオ",
		() => openGearPage("mk"),
		"keys",
	],
	["映像", "visual video 3d picture screen えいぞう 画面 スクリーン", openVisuals, "film"],
];
/** [name, other words it is found by, what it does, its keys]. */
const FINDER_ACTIONS = [
	[
		"楽譜を取り込む",
		"import sheet music abc musicxml midi がくふ",
		inPage("voice", () => {
			showVoicePage("harp");
			openSheetDialog();
		}),
	],
	["レコードで操作（DVS）", "vinyl serato sl3 timecode ターンテーブル", () => openGearPage("devices")],
	[
		"スピーカーを設計する",
		"loudspeaker speaker enclosure box crossover subwoofer バスレフ ネットワーク ユニット 箱 せっけい",
		() => openGearPage("speaker"),
	],
	["テンポを変える", "tempo bpm speed 速さ 遅く 速く はやさ", inDaw(() => $("dBpm").focus())],
	["繰り返して流す（ループ）", "loop repeat ループ くりかえす", inDaw(press("dLoop"))],
	["拍を鳴らす（クリック）", "metronome click count メトロノーム カウント", inDaw(press("dMet"))],
	["選んだクリップを消す", "delete remove clip erase 削除 けす", inDaw(() => editClip("del")), "Delete"],
	["使っていない音を消す", "clean up free space 容量 整理 片付ける 録音 削除", press("bTidy")],
	["デッキ A を再生 / 停止", "play deck a さいせい", () => deckA.toggle(), "W"],
	["デッキ B を再生 / 停止", "play deck b さいせい", () => deckB.toggle(), "O"],
	["次の曲へつなぐ", "mix transition blend つなぐ ミックス", () => startAutoMix(), "G"],
	["おまかせDJ", "auto dj オート 自動 流す", () => setAutoDj(!autoDjOn)],
	["自動で選曲する", "plan set playlist せんきょく", inPage("dj", press("pickB"))],
	["音量をそろえる", "loudness replaygain normalize おんりょう", inPage("dj", openLevelPanel)],
	[
		"お気に入りの曲",
		"favorite love おきにいり",
		inPage("dj", () => {
			currentShelf = "loved";
			renderShelves();
			renderSongList();
		}),
	],
	[
		"曲を追加する",
		"add song file import my music フォルダ ファイル 読み込む 入れる 取り込む 自分の曲",
		inPage("dj", press("addB")),
	],
	["いま鳴っている曲を調べる", "shazam recognize きく", inPage("dj", press("ear"))],
	["いまの曲を版として残す", "save keep version 保存 セーブ ほぞん", keepVersionNow, "⌘S"],
	["前の版に戻す", "version history revert restore はん りれき 復元", openVersionPanel],
	["新しい曲を作る", "new song project start しんきょく 始める", inPage("home", press("hNew"))],
	["言葉から作曲する", "compose make song ai suno 作曲 さっきょく おまかせ 自動", inDaw(press("dMake"))],
	["コード進行を作る", "chords progression harmony こーど 伴奏", inDaw(press("dChord"))],
	["鍵盤で弾く", "keyboard keys ピアノ けんばん", inDaw(() => showKeyboard(true))],
	["キーボードモード", "keyboard mode ピアノ 全画面 arpeggio コード スケール", openKeyMode],
	["演奏を録る", "record notes midi えんそう", inDaw(toggleNoteTake), "R"],
	["声を録る", "record my voice vocal sing microphone mic 歌 録音 うた マイク 歌う 録る", inDaw(press("dMic"))],
	[
		"声を編集する",
		"melodyne autotune pitch correct tune 音程 直す 補正 ピッチ voice edit",
		inDaw(() => openVocalEditor()),
	],
	[
		"おまかせで仕上げる",
		"master mastering loud finish マスタリング 音圧 大きく 仕上げ",
		showDawView("mix", openMasterSettings),
	],
	["曲を書き出す", "export save mp3 wav flac file かきだす 保存 ファイル", inDaw(openExportPanel)],
	["動画を作る", "film movie music video youtube ミュージックビデオ どうが", inDaw(openFilmPanel)],
	["MIDI を読み込む", "import midi", inDaw(press("dMidI"))],
	["番組を始める / 終える", "radio show start mc on air 放送 ラジオ", inPage("air", () => setShow(!mcState.on))],
	["番組を配信する", "stream youtube twitch cast はいしん", inPage("air", openCastPanel)],
	["MC の細かい調整", "mc voice 声", inPage("air", openMcSettings)],
	["録音を始める / 止める", "record rec save what plays ろくおん 録る 鳴っている音", press("rec")],
	["元に戻す", "undo もどす", undoHere, "⌘Z"],
	["やり直す", "redo", redoHere, "⌘⇧Z"],
	["いまの画面を細かく調整", "settings fine せってい 設定", openPageSettings],
	["本番前の準備", "prepare latency 遅れ bluetooth じゅんび", press("prepB")],
	["調律", "tuning a4 432 just ちょうりつ", press("tuneB")],
	["使い方", "help manual shortcuts keys ショートカット つかいかた 分からない キー操作", press("helpB")],
	["全部の音を止める", "stop all sound silence panic とめる 消音 静か", stopAllSound],
];

function stopAllSound() {
	if (autoDjOn) setAutoDj(false);
	for (const deck of [deckA, deckB]) if (deck.playing) deck.pause();
	if (daw.playing) stopDaw();
	stopSequence();
	releaseAllKeys();
	silenceMc();
	stopMemoPlayback();
	stopHarpRun();
}

const finder = { rows: [], at: 0, recent: [] };

/** How well one word is found in a name and its other words: 0 is not at all. */
function wordScore(word, name, others) {
	if (name.startsWith(word)) return 6;
	if (new RegExp(`[\\s\\p{P}]${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "u").test(name)) return 4;
	if (name.includes(word)) return 3;
	if (others.split(/\s+/).some((other) => other.startsWith(word))) return 2;
	return others.includes(word) ? 1 : 0;
}

/** Words of a request that name nothing. */
const FILLERS = new Set("a an the my i to of in on for and it is how do can want with me this".split(" "));
/**
 * What a request in a sentence speaks of: its words without fillers, and of Japanese, which has no spaces, the runs of
 * kanji and katakana ("声を録りたい" is 声 and 録).
 */
const spokenOf = (query) =>
	(query.normalize("NFKC").match(/[ァ-ヶー]+|[\u3400-\u9fff々]+|[\p{Script=Latin}\d]+/gu) ?? [])
		.map(foldText)
		.filter((word) => !FILLERS.has(word) && !/^[a-z]$/.test(word));

/** The rows in which all words are found; if there are none, those with the most of what a sentence speaks of. */
function foundRows(rows, query) {
	const scored = (words, least) =>
		rows
			.map((row) => {
				const [name, others] = [foldText(row.name), foldText(row.others)];
				const scores = words.map((word) => wordScore(word, name, others)).filter(Boolean);
				// Of two alike the shorter name is meant, and an action sooner than a song that only has the word in it.
				const score = scores.reduce((sum, one) => sum + one, 0) + 1 / (4 + name.length) + (isAction(row) ? 1 : 0);
				return { ...row, score, count: scores.length };
			})
			.filter((row) => row.count >= least)
			.sort((x, y) => y.count - x.count || y.score - x.score);
	const words = foldText(query).split(/\s+/).filter(Boolean);
	const all = scored(words, words.length);
	if (all.length) return all.slice(0, 30);
	const some = scored([...new Set(spokenOf(query))], 1);
	return some.filter((row) => row.count === some[0].count).slice(0, 12);
}

/** The headings of the help, each found by the text below it too. */
const helpRows = () =>
	[...document.querySelectorAll("#helpC h3")].map((heading) => {
		let others = "";
		for (let next = heading.nextElementSibling; next && next.tagName !== "H3"; next = next.nextElementSibling)
			others += " " + next.textContent;
		// "Keys" is a heading of several pages.
		const page = heading.closest("[data-help]")?.dataset.help;
		const note = page && FINDER_PAGES.find(([, , , , of]) => of === page)?.[0];
		return { name: heading.textContent, others, note, run: () => openHelp(heading), kind: "使い方", icon: "help" };
	});

const REGGAE = new Set(["onedrop", "steppers", "dancehall", "lovers"]);
/** A song or a beat of each music. */
const musicRows = () => [
	...Object.entries(SONG_GENRES).map(([genre, [name]]) => ({
		name: `${name}の曲を作る`,
		others: `${genre} compose make song ${REGGAE.has(genre) ? "reggae レゲエ" : ""}`,
		run: () => {
			composeState.plan.genre = genre;
			makeTakes({ ...PLAN_DEFAULTS, genre });
		},
		kind: "操作",
		icon: "wand",
	})),
	...Object.entries(BEAT_PRESETS).map(([name, { genre, isReggae }]) => ({
		name: `ビート「${name}」を鳴らす`,
		others: `beat drums ドラム リズム ${isReggae || genre ? "reggae レゲエ" : ""}`,
		run: inPage("pads", () => chooseBeat(name)),
		kind: "操作",
		icon: "note",
	})),
];

const isAction = (row) => ["画面", "操作"].includes(row.kind);
function finderRows(query) {
	const pages = FINDER_PAGES.map(([name, others, run, icon]) => ({ name, others, run, icon, kind: "画面" }));
	const deeds = FINDER_ACTIONS.map(([name, others, run, keys]) => ({
		name,
		others,
		run,
		keys,
		kind: "操作",
		icon: "next",
	}));
	const actions = [...pages, ...deeds];
	if (!query.trim()) {
		const recent = finder.recent.flatMap((name) => actions.filter((action) => action.name === name));
		return [...recent, ...actions.filter((action) => !finder.recent.includes(action.name))].slice(0, 9);
	}
	const songs = allSongs().map((song) => ({
		name: song.name,
		others: `${song.artist || ""} ${songTags(song).genre}`,
		note: [song.artist, Math.round(song.bpm || songFacts(song).bpm || 0) || ""].filter(Boolean).join(" · "),
		run: inPage("dj", () => loadDeck(pickFreeDeck(), song)),
		kind: "曲",
		icon: "wave",
	}));
	const notes = allNotes().map((note) => ({
		name: note.title,
		others: `${note.text} ${note.tags.join(" ")}`,
		run: inPage("voice", () => {
			showVoicePage("memo");
			noteView.open = note.key;
			noteView.unfolded = true;
			renderMemos();
		}),
		kind: NOTE_KINDS[note.kind][0],
		icon: NOTE_KINDS[note.kind][1],
	}));
	const projects = savedProjects().map((saved) => ({
		name: saved.name,
		others: "",
		run: () => openProject(saved),
		kind: "作った曲",
		icon: "folder",
	}));
	const found = foundRows([...actions, ...musicRows(), ...songs, ...projects, ...notes, ...helpRows()], query);
	return [
		...found,
		{
			name: `Pi に頼む: 「${query.trim()}」`,
			run: () => {
				openRequestDialog();
				$("want").value = query.trim();
			},
			kind: "",
			icon: "wand",
		},
	];
}

function renderFinder() {
	finder.rows = finderRows($("finQ").value);
	finder.at = clamp(finder.at, 0, finder.rows.length - 1);
	$("finL").replaceChildren(
		...finder.rows.map((row, i) => {
			const option = el(
				"button",
				{ id: "fin" + i, role: "option", tabIndex: -1, className: "finr", onclick: () => runFinderRow(i) },
				createIcon(row.icon),
				el("span", { textContent: row.name }),
				el("small", { textContent: [row.note, row.kind].filter(Boolean).join("  ") }),
				...(row.keys ? [el("kbd", { textContent: row.keys })] : []),
			);
			option.onpointermove = () => markFinderRow(i);
			return option;
		}),
	);
	markFinderRow(finder.at);
}

function markFinderRow(at) {
	finder.at = at;
	[...$("finL").children].forEach((option, i) => {
		option.ariaSelected = String(i === at);
		option.classList.toggle("on", i === at);
	});
	$("finQ").setAttribute("aria-activedescendant", "fin" + at);
	$("finL").children[at]?.scrollIntoView({ block: "nearest" });
}

function runFinderRow(i) {
	const row = finder.rows[i];
	$("finder").close();
	if (!row) return;
	if (isAction(row)) finder.recent = [row.name, ...finder.recent.filter((name) => name !== row.name)].slice(0, 4);
	try {
		row.run();
	} catch (error) {
		showToast("実行できませんでした。" + error.message, true);
	}
}

function openFinder() {
	if ($("finder").open) return;
	for (const dialog of document.querySelectorAll("dialog[open]")) if (dialog.id !== "vocal") return;
	finder.at = 0;
	$("finQ").value = "";
	$("finder").showModal();
	renderFinder();
	$("finQ").focus();
}

$("finB").onclick = openFinder;
$("finQ").oninput = () => {
	finder.at = 0;
	renderFinder();
};
$("finQ").onkeydown = (event) => {
	if (isConverting(event)) return;
	const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
	if (step) {
		event.preventDefault();
		markFinderRow(mod(finder.at + step, finder.rows.length));
	} else if (event.key === "Enter") {
		event.preventDefault();
		runFinderRow(finder.at);
	}
};
closeOutside($("finder"));

addEventListener(
	"keydown",
	(event) => {
		if (!(event.metaKey || event.ctrlKey) || event.code !== "KeyK" || event.shiftKey || event.altKey) return;
		event.preventDefault();
		event.stopPropagation();
		$("finder").open ? $("finder").close() : openFinder();
	},
	true,
);
