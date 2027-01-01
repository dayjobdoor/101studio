// The sing-along view. `lyric.tm` holds the DAW beat at which each sung line starts, line by line: null for a line that
// has no time (one written after the others were timed), and nothing for lines after the last timed one. `lyric.tmBy` is
// "compose" as long as the times are those a composed tune gave them, which the next such tune may set anew.

const timedLines = (lyric) => (lyric?.body || "").split("\n").map(stripMarks).filter(Boolean);

/** The last of the lines whose time has come at `beat`, -1 before the first. */
function timedLineAt(times, beat) {
	let reached = -1;
	for (const [i, time] of times.entries()) {
		if (time == null) continue;
		if (time > beat + 0.02) break;
		reached = i;
	}
	return reached;
}

/** The lines `before` and `after` have in common, in their order: [[place before, place after]]. */
function sameLines(before, after) {
	let head = 0;
	while (head < before.length && head < after.length && before[head] === after[head]) head++;
	let tail = 0;
	while (
		tail < before.length - head &&
		tail < after.length - head &&
		before[before.length - 1 - tail] === after[after.length - 1 - tail]
	)
		tail++;
	// What lies between the same beginning and the same end is short: the longest run of lines both have, by a table.
	const [rows, columns] = [before.length - head - tail, after.length - head - tail];
	const longest = Array.from({ length: rows + 1 }, () => new Uint16Array(columns + 1));
	for (let i = rows - 1; i >= 0; i--)
		for (let j = columns - 1; j >= 0; j--)
			longest[i][j] =
				before[head + i] === after[head + j]
					? longest[i + 1][j + 1] + 1
					: Math.max(longest[i + 1][j], longest[i][j + 1]);
	const same = Array.from({ length: head }, (_, i) => [i, i]);
	for (let i = 0, j = 0; i < rows && j < columns; ) {
		if (before[head + i] === after[head + j]) same.push([head + i++, head + j++]);
		else if (longest[i + 1][j] >= longest[i][j + 1]) i++;
		else j++;
	}
	for (let k = tail; k > 0; k--) same.push([before.length - k, after.length - k]);
	return same;
}

/**
 * The times of a lyric's lines after its text changed. A line that is still there keeps its time wherever it lies now, and
 * so does one that was reworded in its place; a line that was added has none.
 */
function carriedLineTimes(times, before, after) {
	const carried = new Array(after.length).fill(null);
	let [i, j] = [0, 0];
	// Between two lines that stayed, the lines of before and after pair off one by one.
	const pairUpTo = (untilBefore, untilAfter) => {
		for (; i < untilBefore && j < untilAfter; i++, j++) carried[j] = times[i] ?? null;
		[i, j] = [untilBefore, untilAfter];
	};
	for (const [placeBefore, placeAfter] of [...sameLines(before, after), [before.length, after.length]])
		pairUpTo(placeBefore, placeAfter);
	while (carried.length && carried.at(-1) == null) carried.pop();
	return carried;
}

const playingLyric = () =>
	project["lyric:" + (project.proj?.lyric ?? "")] ||
	project["lyric:" + currentLyricId] ||
	lyrics().find((lyric) => lyric.tm?.length);

/** The line sung at this beat, "" between lines and null without timed lyrics. */
const lyricLineAt = (beat) => {
	const lyric = playingLyric();
	if (!lyric?.tm?.length) return null;
	const i = timedLineAt(lyric.tm, beat);
	if (i < 0) return "";
	return beat - lyric.tm[i] > 24 ? "" : timedLines(lyric)[i] || "";
};

const currentLine = () => (daw.playing ? lyricLineAt(dawPosition(outputLag())) : null);
const lyricSync = { on: false, tm: [], i: 0 };

function openSingView() {
	const lyric = project["lyric:" + currentLyricId];
	if (!lyric) return;
	saveLyric();
	lyricSync.on = false;
	if (!$("sing").open) {
		$("sing").showModal();
		// None of its buttons is marked: nothing was chosen yet.
		$("sing").focus({ preventScroll: true });
	}
	renderSingView(true);
}

/** What the singing view's buttons do now: they change with the playing, the recording and the marking of lines. */
function renderSingControls() {
	if (!$("sing").open) return;
	const lyric = project["lyric:" + currentLyricId];
	const lines = timedLines(lyric);
	// As long as there is a take, its strip has all there is to press.
	$("singC").hidden = $("singN").hidden = !!voiceTake;
	setPressed($("singS"), lyricSync.on);
	$("singS").textContent = lyricSync.on
		? `次の行で押す（${lyricSync.tm.length}/${lines.length}）`
		: lyric?.tm?.length
			? "合わせ直す"
			: "曲に合わせる";
	$("singS").disabled = !lines.length;
	setButtonFace($("singP"), daw.playing ? "stop" : "play", daw.playing ? "止める" : "曲を流す");
	$("singP").disabled = !clips().length;
	$("singR").disabled = lyricSync.on;
	$("singA").disabled = lyricSync.on;
	$("singL").disabled = !lyric?.tm?.length || lyricSync.on;
}

function renderSingView(all) {
	const lyric = project["lyric:" + currentLyricId];
	if (!lyric || !$("sing").open) return;
	const lines = timedLines(lyric);
	const cur = lyricSync.on
		? lyricSync.tm.length - 1
		: daw.playing
			? timedLineAt(lyric.tm || [], dawPosition(outputLag()))
			: -1;
	if (all || $("singT").children.length !== lines.length)
		$("singT").replaceChildren(
			...lines.map((x, i) =>
				el("p", {
					textContent: x,
					onclick: () => {
						// The times as they are now: they may have been set since the lines were drawn.
						const time = project["lyric:" + currentLyricId]?.tm?.[i];
						if (lyricSync.on || time == null) return;
						daw.pos = time;
						if (daw.playing) playDaw(time);
					},
				}),
			),
		);
	if (lyricSync.cur !== cur || all) {
		lyricSync.cur = cur;
		[...$("singT").children].forEach((lineElement, i) => {
			lineElement.classList.toggle("now", i === cur);
			lineElement.classList.toggle("past", i < cur);
		});
		$("singT").children[Math.max(0, cur)]?.scrollIntoView({
			block: "center",
			behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth",
		});
	}
	$("singH").textContent = lyric.title || "無題";
	$("sing").classList.toggle("timed", !!lyric.tm?.length || lyricSync.on);
	renderSingControls();
	const untimed = lines.length - (lyric.tm || []).filter((time) => time != null).length;
	$("singN").textContent = lyricSync.on
		? "歌い出しに合わせて、Space か「次の行で押す」を押してください。"
		: !lines.length
			? "歌詞がまだありません。作詞帳で書くと、ここに大きく出ます。"
			: lyric.tm?.length
				? untimed > 0
					? `タイミングのない行が ${untimed} 行あります。「合わせ直す」で付けられます。`
					: "曲に合わせて光ります。行を押すと、そこから流したり録ったりできます。"
				: "「曲に合わせる」で、行ごとの歌い出しを覚えさせると、歌うときに光り、映像と LRC にも使えます。";
}

setInterval(() => {
	if ($("sing").open) renderSingView();
}, 60);

async function markLineStart() {
	const lyric = project["lyric:" + currentLyricId];
	const lines = timedLines(lyric);
	if (!lyricSync.on) {
		if (!clips().length) {
			showToast("先に、DTM に伴奏を置いてください。", true);
			return;
		}
		Object.assign(lyricSync, { on: true, tm: [], cur: -2 });
		daw.loop = false;
		daw.pos = 0;
		await playDaw(0);
		renderSingView(true);
		return;
	}
	// A press after the song has ended starts no line: the lines pressed so far are kept, and the rest have no time.
	const over = !daw.playing;
	if (!over) lyricSync.tm.push(+Math.max(0, dawPosition(outputLag())).toFixed(3));
	if (over || lyricSync.tm.length >= lines.length) {
		lyricSync.on = false;
		if (lyricSync.tm.length) {
			// They are the person's own from now on: no composed tune sets them again.
			const { tmBy: _, ...lyricNow } = deepCopy(project["lyric:" + currentLyricId]);
			if (await commit({ ["lyric:" + currentLyricId]: { ...lyricNow, tm: lyricSync.tm } }))
				showToast("歌詞のタイミングを覚えました。");
		}
	}
	renderSingView();
}

$("singS").onclick = markLineStart;

$("singP").onclick = () => {
	if (daw.playing) stopDaw();
	else playDaw();
	if (lyricSync.on) lyricSync.on = false;
	setTimeout(renderSingView, 80);
};
$("singA").onclick = () => {
	daw.pos = 0;
	if (daw.playing) playDaw(0);
	renderSingView(true);
};
$("singR").onclick = () => startVoiceTake();

// Heard by the window: after a press with the mouse no part of the dialog has the focus.
addEventListener("keydown", (event) => {
	if (event.code !== "Space" || !$("sing").open || event.metaKey || event.ctrlKey || event.altKey) return;
	const isOnButton = event.target.tagName === "BUTTON" && event.target !== $("singS");
	if (isOnButton && !lyricSync.on) return;
	event.preventDefault();
	if (event.repeat) return;
	if (lyricSync.on) markLineStart();
	else if (isTakeRunning()) stopVoiceTake();
	else if (!$("singP").disabled) $("singP").click();
});

$("sing").addEventListener("close", () => {
	if (lyricSync.on) {
		lyricSync.on = false;
		stopDaw();
		daw.pos = 0;
	}
	// Without the DAW behind the view nothing would show that the recording goes on.
	if (isTakeRunning() && currentPage !== "daw") stopVoiceTake();
});

const encodeLrc = (lyric) => {
	const lines = timedLines(lyric);
	const lrcTime = (beat) => {
		const hundredths = Math.round(beat * secondsPerBeat() * 100);
		const seconds = (hundredths % 6000) / 100;
		return `[${String(Math.floor(hundredths / 6000)).padStart(2, "0")}:${seconds.toFixed(2).padStart(5, "0")}]`;
	};
	return (
		[
			`[ti:${lyric.title || ""}]`,
			...(lyric.tm || []).flatMap((beat, i) => (beat == null ? [] : [lrcTime(beat) + (lines[i] || "")])),
		].join("\n") + "\n"
	);
};

$("singL").onclick = async () => {
	const lyric = project["lyric:" + currentLyricId];
	try {
		await pi.save(
			`${(lyric.title || "歌詞").replace(/[/\\:]/g, "-")}.lrc`,
			new Blob([encodeLrc(lyric)], { type: "text/plain" }),
		);
		showToast("LRC（時刻付きの歌詞）を保存しました。");
	} catch {
		showToast("保存できませんでした。", true);
	}
};

$("lySing").onclick = openSingView;
$("singX").onclick = () => $("sing").close();
