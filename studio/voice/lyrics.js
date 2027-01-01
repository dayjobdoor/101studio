// The lyric book: `lyric:<id>` {title, body, at, tm?, tmBy?}. `tm` and `tmBy` are described in `sing-view.js`.

let currentLyricId = null;
let lyricSaveTimer = 0;
let shownLyricId = null;
/** What was typed and is not saved yet, {title, body} by lyric: it stays when the project refuses it. */
const lyricDrafts = new Map();

const lyrics = () => entriesOf("lyric:").sort((a, b) => (b.at || 0) - (a.at || 0));

function renderLyrics() {
	const allLyrics = lyrics();
	if (currentLyricId && !project["lyric:" + currentLyricId]) currentLyricId = null;
	currentLyricId ??= allLyrics[0]?.id ?? null;
	$("lyL").replaceChildren(
		...allLyrics.map((lyric) => {
			const button = el(
				"button",
				{
					className: "li",
					onclick: () => {
						saveLyric();
						currentLyricId = lyric.id;
						renderLyrics();
					},
				},
				el("b", { textContent: lyric.title || "無題" }),
				el("small", { textContent: new Date(lyric.at || 0).toLocaleDateString(LOCALE) }),
			);
			setPressed(button, lyric.id === currentLyricId);
			return button;
		}),
	);
	const lyric = project["lyric:" + currentLyricId];
	$("lyE").hidden = !lyric;
	$("lyN").hidden = !!lyric;
	if (!lyric && !$("lyN").childElementCount)
		$("lyN").replaceChildren(
			blankPage(
				"最初の歌詞を書く",
				"1行ごとに音数を数え、韻を踏んだ行に色が付きます。書いた歌詞は、曲に合わせて光らせたり、歌わせたりできます。",
				[["新しい歌詞", () => $("lyNew").click(), "plus"]],
			),
		);
	if (!lyric) return;
	if (shownLyricId !== currentLyricId) {
		const left = shownLyricId;
		shownLyricId = currentLyricId;
		saveLyric(left);
	}
	const { title, body } = lyricDrafts.get(currentLyricId) ?? lyric;
	for (const [field, text] of [
		[$("lyT"), title || ""],
		[$("lyB"), body || ""],
	])
		if (field.value !== text) putText(field, text);
	renderLyricGutter();
	const mine = memos().filter((memo) => memo.lyric === currentLyricId);
	$("lyM").replaceChildren(
		...mine.map((memo) => {
			const on = memoPlayback?.id === memo.id;
			const button = el(
				"button",
				{ className: "chip", title: memo.name, onclick: () => playMemo(memo.id).then(renderLyrics) },
				createIcon(on ? "stop" : "play"),
				`${new Date(memo.at).getMonth() + 1}/${new Date(memo.at).getDate()} ${formatTime(memo.dur || 0)}`,
			);
			setPressed(button, on);
			return button;
		}),
	);
	setPressed($("lyR"), !!memoRecording);
	$("lyR").lastElementChild.textContent = memoRecording ? "止める" : "録音";
}

function renderLyricGutter() {
	const lines = $("lyB").value.split("\n");
	const ends = lines.map((line) => vowelEnding(readingOf(stripMarks(line))));
	const count = new Map();
	for (const ending of ends) if (ending) count.set(ending, (count.get(ending) || 0) + 1);
	const hue = new Map();
	let hueIndex = 0;
	for (const [ending, total] of count) if (total > 1) hue.set(ending, TRACK_COLORS[hueIndex++ % 8]);
	let total = 0;
	$("lyG").replaceChildren(
		...lines.map((line, i) => {
			const morae = countMorae(readingOf(stripMarks(line)));
			total += morae.n;
			const box = el(
				"div",
				{},
				el("span", { textContent: line.trim() && !/^\[/.test(line) ? (morae.guess ? "約" : "") + morae.n : "" }),
			);
			const color = hue.get(ends[i]);
			if (color) {
				const bar = el("i", { textContent: ends[i], title: "同じ母音で終わる行" });
				bar.style.background = color;
				box.append(bar);
			}
			return box;
		}),
	);
	$("lyG").scrollTop = $("lyB").scrollTop;
	readLyricsSoon();
	$("lyI").textContent =
		`${lines.filter((line) => line.trim() && !/^\[/.test(line)).length} 行 · ${lines.some((line) => needsReading(line) && !readingCache.has(stripMarks(line))) ? "約 " : ""}${total} 音`;
}

async function saveLyric(id = shownLyricId) {
	clearTimeout(lyricSaveTimer);
	const lyric = project["lyric:" + id];
	const draft = lyricDrafts.get(id);
	if (!lyric || !draft) return;
	const edited = { ...deepCopy(lyric), title: draft.title.slice(0, 80), body: draft.body.slice(0, 20000) };
	// The times follow their lines: a line written above the others must not take the first one's time.
	if (lyric.tm?.length && edited.body !== (lyric.body || "")) {
		edited.tm = carriedLineTimes(lyric.tm, timedLines(lyric), timedLines(edited));
		if (!edited.tm.length) for (const key of ["tm", "tmBy"]) delete edited[key];
	}
	const isKept =
		(edited.title === (lyric.title || "") && edited.body === (lyric.body || "")) ||
		(await commit({ ["lyric:" + id]: { ...edited, at: Date.now() } }, false));
	if (!isKept) return;
	if (lyricDrafts.get(id) === draft) lyricDrafts.delete(id);
	showSaveStatus("保存済み");
}

const saveLyricSoon = () => {
	lyricDrafts.set(shownLyricId, { title: $("lyT").value, body: $("lyB").value });
	renderLyricGutter();
	clearTimeout(lyricSaveTimer);
	lyricSaveTimer = setTimeout(saveLyric, 700);
};

$("lyT").oninput = saveLyricSoon;
$("lyB").oninput = saveLyricSoon;

$("lyB").onscroll = () => {
	$("lyG").scrollTop = $("lyB").scrollTop;
};

$("lyB").onblur = () => saveLyric();

$("lyNew").onclick = () => {
	saveLyric();
	const id = createId();
	currentLyricId = id;
	commit({ ["lyric:" + id]: { title: "", body: "[Verse 1]\n\n\n[Chorus]\n", at: Date.now() } }, false).then(() => {
		renderLyrics();
		$("lyT").focus();
	});
};

$("lyDel").onclick = async () => {
	const lyric = project["lyric:" + currentLyricId];
	if (lyric && (await confirmDialog(`「${lyric.title || "無題"}」を削除しますか？`, "削除する"))) {
		const id = currentLyricId;
		currentLyricId = null;
		commit({ ["lyric:" + id]: null }).then(renderLyrics);
	}
};

$("lyR").onclick = () => {
	if (memoRecording) {
		stopMemo().then(renderLyrics);
		return;
	}
	const id = currentLyricId;
	startMemo()
		.then(() => {
			memoRecording.lyric = id;
			memoRecording.name = ($("lyT").value || "無題").slice(0, 40);
			renderLyrics();
		})
		.catch(() => {});
};

$("lyC").onclick = async () => {
	try {
		copyText([$("lyT").value, $("lyB").value].filter(Boolean).join("\n\n"));
		showToast("歌詞をコピーしました。");
	} catch {
		showToast("コピーできませんでした。", true);
	}
};

document.querySelectorAll("[data-tag]").forEach(
	(button) =>
		(button.onclick = () => {
			const area = $("lyB");
			const caret = area.selectionStart;
			const insertion = `${caret && area.value[caret - 1] !== "\n" ? "\n" : ""}[${button.dataset.tag}]\n`;
			area.setRangeText(insertion, caret, area.selectionEnd, "end");
			area.focus();
			saveLyricSoon();
		}),
);
