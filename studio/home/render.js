// The Home page: what to do now, all there is to do, the way of the song in work, and the songs.

function songSteps() {
	const clipList = clips();
	const lyric = project["lyric:" + (project.proj?.lyric ?? "")] || null;
	const has = (test) => clipList.some(test);
	const voice = has(
		(clip) =>
			["takes", "sing"].includes(clip.src.t) ||
			(clip.src.t === "file" &&
				(/声|vocal|vo\b/i.test(project["trk:" + clip.trk]?.name || "") ||
					clip.src.tn ||
					/^memo/.test(clip.src.id || ""))),
	);
	return [
		[
			"歌詞",
			!!lyric && timedLines(lyric).length > 1,
			lyric ? `${lyric.title || "無題"} · ${timedLines(lyric).length} 行` : "作詞帳から選ぶか、新しく書く",
			() => {
				if (lyric) currentLyricId = lyric.id ?? project.proj.lyric;
				showPage("voice");
				showVoicePage("lyric");
			},
		],
		[
			"ビート",
			hasBeat() ||
				has(
					(clip) =>
						clip.src.t === "seq" ||
						clip.src.t === "part" ||
						clip.src.stem === "drums" ||
						/ドラム|drum|kick|beat|ビート/i.test(project["trk:" + clip.trk]?.name || ""),
				),
			"サンプラーで組むか、リディムを読み込む",
			() => showPage("pads"),
		],
		[
			"メロディとコード",
			has((clip) => clip.src.t === "notes"),
			"コード進行、ピアノロール、鼻歌から",
			() => {
				daw.view = "edit";
				showPage("daw");
				openChordPanel();
			},
		],
		[
			"歌",
			voice,
			"伴奏を流しながら録り、音程を整える",
			() => {
				daw.view = "edit";
				showPage("daw");
			},
		],
		[
			"ミックス",
			tracks().some(
				(track) => track.c || track.cp || track.lo || track.md || track.hi || track.es || track.rs || track.auto,
			) || !!project.dubrec?.ev?.length,
			"音量と音色を整える。DUB にもできる",
			() => {
				daw.view = "mix";
				showPage("daw");
			},
		],
		[
			"マスタリング",
			!!masterSettings().on,
			masterSettings().lufs != null && masterSettings().on
				? `${masterSettings().lufs.toFixed(1)} LUFS`
				: "「おまかせ」で仕上げる",
			() => {
				daw.view = "mix";
				showPage("daw");
				openMasterSettings();
			},
		],
		[
			"書き出し",
			!!project.proj?.file,
			project.proj?.file || "MP3、FLAC などで保存",
			() => {
				daw.view = "edit";
				showPage("daw");
				openExportPanel();
			},
		],
		[
			"動画",
			!!project.proj?.film,
			project.proj?.film || "映像を付けて、縦でも横でも",
			() => {
				openVisuals();
				openFilmPanel();
			},
		],
	];
}

const openHarmonica = () => {
	showPage("voice");
	showVoicePage("harp");
};
/** [name, words, a page or what opens it, icon] */
const HOME_SHORTCUTS = [
	["DJ をする", "好きな曲をつなぐ。おまかせでも", "dj", "queue"],
	["曲を作る", "コード、メロディ、録音、ミックス", "daw", "wave"],
	["バンドセッション", "数ジャンルの演奏者と生ジャム", openBandSession, "band"],
	["ビートを叩く", "パッドとステップで", "pads", "note"],
	["歌う・書く", "歌詞、録音、滑舌のボイトレ", "voice", "mic"],
	["番組を流す", "MC 付きのラジオ", "air", "phones"],
	["映像を出す", "音に合わせて動く 14 の場面", openVisuals, "film"],
	["スピーカーを作る", "ユニット、箱、ネットワーク", () => openGearPage("speaker"), "speaker"],
	["シンセを弾く", "シンセサイザーと電子キーボード", () => openGearPage("mk"), "keys"],
	["ハーモニカを吹く", "練習、楽譜、タブ譜", openHarmonica, "harp"],
];

/** Makes a one drop and plays it from its chorus, as three songs to choose from. */
const hearNewSong = () => makeTakes({ ...PLAN_DEFAULTS });
const composeInDaw = () => {
	showSongInDaw();
	openComposePanel();
};
const addOwnSongs = () => {
	showPage("dj");
	$("addB").click();
};

/**
 * What leads the page: {title, words, isPictured?, actions: [words, what it does, icon?, title?]}, the first action the main one.
 * Where there is a song, going on with it; before that something to hear.
 */
function homeLead(played) {
	if (!isProjectEmpty() && !tracks().length && hasBeat())
		return {
			title: projectName(),
			words: `${projectBpm()} BPM · いまはビートだけです。`,
			actions: [
				["ビートの続きを作る", () => showPage("pads"), "note"],
				["DTM に並べる", () => $("sDaw").click(), "send", "このビートに、ベースや歌を重ねる"],
			],
		};
	if (!isProjectEmpty()) {
		const song = composedSections().length
			? [["一部を作り直す", composeInDaw, "wand", "コード、ベース、ドラム、メロディのどれかだけを変える"]]
			: [];
		return {
			title: projectName(),
			words: isSongComing
				? "音を準備しています…"
				: [
						`${projectBpm()} BPM`,
						project.vkey ? songKeyName(project.vkey.key, project.vkey.mode) : "",
						tracks().length ? `${tracks().length} トラック` : "",
						clips().length ? formatTime(projectLength() * secondsPerBeat()) : "",
					]
						.filter(Boolean)
						.join(" · "),
			actions: [
				["続きを作る", showSongInDaw, "wave"],
				...song,
				[
					"DUB にする",
					() => {
						daw.view = "dub";
						showPage("daw");
					},
					"loop",
					"エコーやスプリングをかけながら、手で抜き差しする",
				],
				["映像で見る", openVisuals, "film"],
			],
		};
	}
	if (project.proj?.name && savedProjects().length)
		return {
			title: projectName(),
			words: "まだ空です。どこから始めても大丈夫です。",
			actions: [
				["おまかせで作曲する", composeInDaw, "wand"],
				["ビートを叩く", () => showPage("pads"), "note"],
				[
					"コードから作る",
					() => {
						showSongInDaw();
						openChordPanel();
					},
					"chord",
				],
			],
		};
	const firstSong = [
		composeState.busy ? "作っています…" : "1曲作って流す",
		hearNewSong,
		"play",
		"コード、ベース、ドラム、メロディをその場で組み立てます",
	];
	if (played.length)
		return {
			title: "今日は何を流しますか",
			words: "最近流した曲から続けるか、新しい曲を作れます。",
			isPictured: true,
			actions: [["DJ を続ける", () => showPage("dj"), "queue"], firstSong],
		};
	return {
		title: "まず1曲、聴いてみる",
		words: "レゲエの曲を、その場で作って流します。気に入ったら、直したり、歌を録ったり、DUB にしたりできます。",
		isPictured: true,
		actions: [firstSong, ["自分の曲を入れる", addOwnSongs, "folder", "手持ちの音楽ファイルで DJ をする"]],
	};
}

/** The three songs that were made at once, while one of them is the song in work: another is one press away. */
function takeChoice() {
	const { takes, busy } = composeState;
	if (!takes.some(isTakeOpen)) return [];
	const others = el(
		"button",
		{
			title: "同じ注文で、別の3曲を作る",
			disabled: busy,
			onclick: () => makeTakes(),
		},
		busy ? "作っています…" : "別の3曲",
	);
	return [
		el(
			"div",
			{ className: "bar push htakes" },
			el("span", { className: "lb", textContent: "作った3曲" }),
			choiceButtons({
				options: takes.map((_, i) => [i, String(i + 1), `${i + 1}つ目を聴く`]),
				chosen: takes.findIndex(isTakeOpen),
				onPick: (i) => openTake(i).catch((error) => showToast(error.message, true)),
				label: "作った3曲から選ぶ",
				className: "seg",
			}),
			others,
		),
	];
}

function renderLead(played) {
	const { title, words, isPictured = false, actions } = homeLead(played);
	const hasSong = !isProjectEmpty();
	$("hHero").classList.toggle("song", hasSong);
	$("hName").textContent = title;
	$("hInfo").textContent = words;
	$("hHero").classList.toggle("pictured", isPictured);
	$("hPic").hidden = !isPictured;
	if (isPictured && !$("hPic").src) $("hPic").src = LEAD_PICTURE;
	$("hRen").hidden = title !== projectName();
	$("hVer").hidden = !hasSong && !songVersions().length;
	$("hArr").hidden = !clips().length;
	$("hPlay").hidden = !clips().length && !hasBeat();
	const isPlaying = isSongHeard();
	setButtonIcon($("hPlay"), isPlaying ? "stop" : "play", isPlaying ? "止める" : "この曲を流す");
	$("hPlay").title = `${isPlaying ? "止める" : "この曲を流す"} (Space)`;
	setPressed($("hPlay"), isPlaying);
	refill(
		$("hActs"),
		...actions.map(([name, run, icon, title = ""], i) =>
			el(
				"button",
				{ className: i ? "" : "on hot", title, disabled: composeState.busy, onclick: run },
				...(icon ? [createIcon(icon)] : []),
				name,
			),
		),
		...takeChoice(),
	);
}

const RECENT_SONGS = 5;
const recentlyPlayed = () =>
	allSongs()
		.filter((song) => songStats(song).at && !song.dud)
		.sort((x, y) => songStats(y).at - songStats(x).at)
		.slice(0, RECENT_SONGS);
const recentSongRow = (song) =>
	el(
		"div",
		{ className: "ar" },
		el(
			"button",
			{
				className: "arn",
				title: "空いているデッキに入れて、DJ の画面を開く",
				onclick: () => {
					showPage("dj");
					loadDeck(pickFreeDeck(), song);
				},
			},
			el("span", { textContent: song.name }),
			el("small", {
				textContent: [song.artist, daysAgo(songStats(song).at)].filter(Boolean).join(" · "),
			}),
		),
	);

const SONGS_AT_FIRST = 8;
let areAllSongsShown = false;

/** The songs, the one in work first: it is there from its first clip on, also before it was kept. */
function songsOfList() {
	const id = songInWorkId();
	const others = savedProjects().filter((saved) => saved.id !== id);
	return isProjectEmpty() ? others : [{ ...songEntry(), id }, ...others];
}

function keptSongRow(saved) {
	const isOpen = !isProjectEmpty() && saved.id === songInWorkId();
	const isPlaying = isOpen && isSongHeard();
	const play = el(
		"button",
		{
			className: "x go",
			ariaLabel: isPlaying ? `${saved.name} を止める` : `${saved.name} を流す`,
			title: isPlaying ? "止める" : "この曲を流す",
			onclick: () => (isPlaying ? stopSong() : isOpen ? hearSong() : openProject(saved, { listen: true })),
		},
		createIcon(isPlaying ? "stop" : "play"),
	);
	setPressed(play, isPlaying);
	const look = el("canvas", { className: "look" });
	const hasLook = isList(saved.look) && saved.look.every((line) => isList(line) && line.every(isText));
	if (hasLook) requestAnimationFrame(() => drawLook(look, saved.look));
	const facts = [
		`${Math.round(saved.bpm || 0)} BPM`,
		saved.len ? formatTime(saved.len) : "",
		isOpen ? "開いています" : daysAgo(saved.at || 0),
	];
	return el(
		"div",
		{ className: "ar song" + (isOpen ? " on2" : "") },
		play,
		el(
			"button",
			{ className: "arn", title: "DTM で開く", onclick: () => (isOpen ? showSongInDaw() : openProject(saved)) },
			look,
			el("span", { textContent: saved.name }),
			el("small", { textContent: facts.filter(Boolean).join(" · ") }),
		),
		el(
			"button",
			{
				className: "x",
				ariaLabel: `${saved.name} を削除`,
				title: "削除",
				onclick: () => deleteProject(saved),
			},
			createIcon("del"),
		),
	);
}

function renderSongs() {
	const list = songsOfList();
	const shown = areAllSongsShown ? list : list.slice(0, SONGS_AT_FIRST);
	const more = el("button", {
		className: "wide",
		textContent: `ほかの ${list.length - shown.length} 曲も見る`,
		onclick: () => {
			areAllSongsShown = true;
			lastHomeSignature = "";
			renderHome();
		},
	});
	refill($("hList"), ...shown.map(keptSongRow), ...(shown.length < list.length ? [more] : []));
}

let lastHomeSignature = "";

function renderHome() {
	if (currentPage !== "home") return;
	const allLyrics = lyrics();
	const steps = songSteps();
	const played = recentlyPlayed();
	const next = steps.findIndex((step) => !step[1]);
	const songs = songsOfList();
	const sig = JSON.stringify([
		played.map((song) => [song.id, song.name, songStats(song).at]),
		project.proj,
		songs.map(({ at, ...song }) => song),
		steps.map((step) => [step[1], step[2]]),
		allLyrics.map((x) => [x.id, x.title]),
		project.vkey,
		tracks().length,
		songVersions().length,
		isSongHeard(),
		isSongComing,
		composeState.busy,
		composeState.takes.map((take) => take.id),
	]);
	if (sig === lastHomeSignature) return;
	lastHomeSignature = sig;
	renderLead(played);
	if (!$("hDoors").childElementCount)
		$("hDoors").replaceChildren(
			...HOME_SHORTCUTS.map(([name, words, to, iconName]) =>
				el(
					"button",
					{ className: "door", onclick: () => (typeof to === "string" ? showPage(to) : to()) },
					createIcon(iconName),
					el("b", { textContent: name }),
					el("small", { textContent: words }),
				),
			),
		);
	// Before the first song there is no way to follow and nothing to list.
	const isBegun = !isProjectEmpty() || songs.length > 0;
	$("v-home").classList.toggle("begun", isBegun);
	$("hWay").hidden = $("hSongs").hidden = !isBegun;
	$("hSong").hidden = !isBegun && !played.length;
	$("hDone").textContent = `${steps.filter((step) => step[1]).length} / ${steps.length}`;
	refill(
		$("hSteps"),
		...steps.map(([name, ok, words, target], i) =>
			el(
				"button",
				{ className: "step" + (ok ? " ok" : i === next ? " next" : ""), onclick: target },
				el("i", {}, ok ? createIcon("check") : String(i + 1)),
				el("span", {}, el("b", { textContent: name }), el("small", { textContent: words })),
			),
		),
	);
	$("hLyr").replaceChildren(
		el("option", { value: "", textContent: "歌詞を結び付ける" }),
		...allLyrics.map((x) => el("option", { value: x.id, textContent: x.title || "無題" })),
	);
	$("hLyr").value = project.proj?.lyric ?? "";
	$("hLyr").hidden = !allLyrics.length;
	$("hPlayed").hidden = !played.length;
	refill($("hPlayedL"), ...played.map(recentSongRow));
	renderSongs();
	drawHome();
}

$("hNew").onclick = startNewProject;

$("hRen").onclick = async () => {
	const newName = await confirmDialog("曲の名前", "決定", projectName());
	if (newName === false) return;
	await renameSong(newName);
	renderHome();
};

$("hLyr").onchange = (event) =>
	commit({ proj: { ...songInWork(), lyric: event.target.value || null } }, false).then(renderHome);

/** The Mac's job that writes the song in work as a file or a film, and which song that was when the work began. */
let songExport = { job: 0, song: "" };
const noteSongExport = (job, song) => {
	songExport = { job, song };
};
/**
 * Notes with the song in work what was exported of it last. A mix of the decks or a film of another song is no file of
 * this song, nor is one that is done after another song was opened.
 */
const noteExportedFile = (kind, job) => {
	if (job.id !== songExport.job || songExport.song !== songInWorkId()) return;
	commit({ proj: { ...songInWork(), [kind]: job.file } }, false);
};
