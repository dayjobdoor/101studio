// The notes of a song in one place: voice memos (`memo:`), ideas (`idea:<id>` {text, at, pin?, tags?}) and lyrics. A list with
// search, tags and pins on one side, the open note on the other.

const NOTE_KINDS = { memo: ["録音", "mic"], idea: ["言葉", "pen"], lyric: ["歌詞", "note"] };
ICON_PATHS.pen = "*M4 20l1-4L16 5l3 3L8 19zM14 7l3 3";
const noteView = { kind: "", tag: "", open: null, unfolded: false, shown: null, trim: null, seek: 0 };
/** What was typed into notes and is not saved yet, by their keys: it stays when the project refuses it. */
const noteDrafts = new Map();
// A note without its text is still listed, to be deleted.
const ideas = () =>
	entriesOf("idea:")
		.map((idea) => ({ ...idea, text: isText(idea.text) ? idea.text : "" }))
		.sort((x, y) => (y.at || 0) - (x.at || 0));

const HASHTAG = /[#＃]([^\s#＃、。,.]+)/g;
const tagsOfNote = (note) => [
	...new Set([...(note.tags || []), ...[...(note.text || "").matchAll(HASHTAG)].map((found) => found[1])]),
];

const noteEntry = (kind, item) => ({
	key: `${kind}:${item.id}`,
	kind,
	item,
	title:
		kind === "memo"
			? item.name
			: kind === "lyric"
				? item.title || "無題"
				: item.text.split("\n").find((line) => line.trim()) || "無題",
	text: kind === "lyric" ? item.body || "" : item.text || "",
	tags: tagsOfNote(item),
	pin: !!item.pin,
	at: item.at || 0,
});

const allNotes = () =>
	[
		...memos().map((memo) => noteEntry("memo", memo)),
		...ideas().map((idea) => noteEntry("idea", idea)),
		...lyrics().map((lyric) => noteEntry("lyric", lyric)),
	].sort((x, y) => y.pin - x.pin || y.at - x.at);

function foundNotes(notes = allNotes()) {
	const words = foldText($("idF").value).split(/\s+/).filter(Boolean);
	return notes.filter((note) => {
		if (noteView.kind && note.kind !== noteView.kind) return false;
		if (noteView.tag && !note.tags.includes(noteView.tag)) return false;
		const text = foldText([note.title, note.text, ...note.tags.map((tag) => "#" + tag)].join("\n"));
		return words.every((word) => text.includes(word));
	});
}

const isNotesWide = () => innerWidth >= 760;
const changeNote = (key, changes, keep = false) =>
	project[key] ? commit({ [key]: { ...deepCopy(project[key]), ...changes } }, keep) : Promise.resolve();

const shortDate = (at) =>
	new Date(at).toLocaleString(LOCALE, { month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" });

function renderMemos() {
	if (currentPage !== "voice") return;
	const recording = !!memoRecording;
	$("meR").replaceChildren(createIcon(recording ? "stop" : "rec"), recording ? "止めて保存" : "録音する");
	setPressed($("meR"), recording);
	$("meNow").hidden = !recording;
	const notes = allNotes();
	renderNoteFilters(notes);
	const found = foundNotes(notes);
	// A note that is being written in stays open, also when it no longer fits what is looked for.
	const isWriting = !!document.activeElement?.closest("#noD input, #noD textarea");
	let open =
		(isWriting && notes.find((note) => note.key === noteView.shown)) ||
		found.find((note) => note.key === noteView.open);
	if (!open && isNotesWide()) open = found[0];
	$("idL").replaceChildren(
		...found.slice(0, 300).map((note) => noteRow(note, note.key === open?.key)),
		...(found.length
			? []
			: [
					el("p", {
						className: "lb non",
						textContent: notes.length
							? "見つかりませんでした。"
							: "思いついたメロディや言葉を、すぐに残せます。タグは #サビ のように書くと、あとで集められます。",
					}),
				]),
	);
	renderNoteDetail(open);
	needsRedraw = true;
}

function renderNoteFilters(notes) {
	const count = new Map();
	for (const note of notes) for (const tag of note.tags) count.set(tag, (count.get(tag) || 0) + 1);
	if (noteView.tag && !count.has(noteView.tag)) noteView.tag = "";
	const chip = (label, on, onclick) => {
		const button = el("button", { className: "chip", textContent: label, onclick });
		setPressed(button, on);
		return button;
	};
	const scrolled = $("noF").scrollLeft;
	$("noF").replaceChildren(
		chip("すべて", !noteView.kind && !noteView.tag, () => {
			noteView.kind = noteView.tag = "";
			renderMemos();
		}),
		...Object.entries(NOTE_KINDS).map(([kind, [label]]) =>
			chip(label, noteView.kind === kind, () => {
				noteView.kind = noteView.kind === kind ? "" : kind;
				renderMemos();
			}),
		),
		...[...count]
			.sort((x, y) => y[1] - x[1])
			.slice(0, 20)
			.map(([tag]) =>
				chip("#" + tag, noteView.tag === tag, () => {
					noteView.tag = noteView.tag === tag ? "" : tag;
					renderMemos();
				}),
			),
	);
	$("noF").scrollLeft = scrolled;
}

function noteRow(note, open) {
	const { item, kind, key } = note;
	const lead =
		kind === "memo"
			? el(
					"button",
					{ className: "try", ariaLabel: note.title + " を再生", onclick: () => playMemo(item.id) },
					createIcon(memoPlayback?.id === item.id ? "stop" : "play"),
				)
			: el("span", { className: "noi" }, createIcon(NOTE_KINDS[kind][1]));
	if (kind === "memo") {
		lead.style.setProperty("--c", "var(--go)");
		setPressed(lead, memoPlayback?.id === item.id);
	}
	const facts = [
		shortDate(note.at),
		...(kind === "memo" ? [formatTime(memoRange(item)[1] - memoRange(item)[0])] : []),
		...note.tags.map((tag) => "#" + tag),
	];
	const row = el(
		"div",
		{ className: "ar nor" + (open ? " sel" : "") },
		lead,
		el(
			"button",
			{
				className: "nob",
				ariaCurrent: open ? "true" : null,
				onclick: () => {
					noteView.open = key;
					noteView.unfolded = true;
					renderMemos();
				},
			},
			el("b", { textContent: note.title }),
			el("small", { textContent: facts.join(" · ") }),
		),
		el("button", {
			className: "x nop" + (note.pin ? " on" : ""),
			title: note.pin ? "上に留めるのをやめる" : "上に留める",
			ariaLabel: note.pin ? "上に留めるのをやめる" : "上に留める",
			textContent: note.pin ? "★" : "☆",
			onclick: () => changeNote(key, { pin: !note.pin }),
		}),
	);
	return row;
}

// The open note. It is built when another note opens, and otherwise only brought up to date, so that typing is not disturbed.
function renderNoteDetail(note) {
	$("vs-memo").classList.toggle("open", !!note && noteView.unfolded);
	const key = note?.key ?? "";
	if (noteView.shown !== key) {
		saveNoteText();
		noteView.shown = key;
		noteView.trim = null;
		noteView.seek = note?.kind === "memo" ? memoRange(note.item)[0] : 0;
		$("noD").replaceChildren(
			...(note
				? noteDetail(note)
				: [el("p", { className: "lb none", textContent: "左のメモを選ぶと、ここで聴いたり直したりできます。" })]),
		);
	}
	if (note) updateNoteDetail(note);
}

const noteAction = (label, title, onclick, icon) =>
	el("button", { ariaLabel: label, title, onclick }, ...(icon ? [createIcon(icon)] : []), label);

const openedNote = () => {
	const [kind, id] = noteView.shown.split(":");
	const item = project[noteView.shown];
	return item ? noteEntry(kind, { ...item, id }) : null;
};

function noteDetail({ kind, item, key }) {
	const titled = kind !== "idea";
	const header = el(
		"div",
		{ className: "bar nod1" },
		el(
			"button",
			{
				className: "nox",
				ariaLabel: "一覧へ戻る",
				onclick: () => {
					noteView.unfolded = false;
					renderMemos();
				},
			},
			createIcon("prev"),
		),
		titled
			? el("input", {
					id: "noT",
					type: "text",
					maxLength: 80,
					ariaLabel: "名前",
					onchange: (event) => {
						const name = event.target.value.trim();
						if (name) changeNote(key, kind === "memo" ? { name: name.slice(0, 60) } : { title: name });
					},
				})
			: el("b", { className: "not", textContent: "アイデア" }),
		el(
			"button",
			{ ariaLabel: "このメモを消す", title: "消す", onclick: () => removeNote(openedNote()) },
			createIcon("del"),
		),
	);
	const tags = el("div", { id: "noG", className: "bar" });
	const text = el("textarea", {
		id: "noB",
		maxLength: kind === "lyric" ? 20000 : 4000,
		ariaLabel: kind === "memo" ? "この録音のメモ" : "内容",
		placeholder: kind === "memo" ? "この録音について書いておく（#サビ のように書くとタグになります）" : "",
		readOnly: kind === "lyric",
		spellcheck: false,
		oninput: () => {
			noteDrafts.set(key, text.value);
			clearTimeout(noteView.timer);
			noteView.timer = setTimeout(saveNoteText, 700);
		},
		onblur: () => saveNoteText(),
	});
	if (kind === "memo")
		return [
			header,
			memoPlayer(item),
			tags,
			text,
			el(
				"div",
				{ className: "bar" },
				noteAction("DTMへ", "DTM の再生位置に置く", () => {
					placeMemo(openedNote().item).then((id) => id && showToast("DTM に置きました。"));
				}),
				noteAction("音程を直す", "DTM に置いて、声の音を1つずつ直す画面を開く", () => tuneMemo(openedNote().item)),
				noteAction("MIDIへ", "鼻歌の高さを音符にして、DTM のピアノロールへ", () =>
					hummingToMidi(openedNote().item),
				),
				noteAction("パッドへ", "サンプラーの選んだパッドに入れる", () => memoToPad(openedNote().item)),
			),
		];
	return [
		header,
		tags,
		text,
		el(
			"div",
			{ className: "bar" },
			kind === "idea"
				? noteAction("歌詞にする", "この言葉から歌詞を始める", () => ideaToLyric(openedNote().item))
				: noteAction("作詞帳で開く", "作詞帳で続きを書く", () => {
						currentLyricId = item.id;
						showVoicePage("lyric");
					}),
			noteAction("コピー", "文字をコピーする", async () => {
				try {
					copyText(openedNote().text);
					showToast("コピーしました。");
				} catch {
					showToast("コピーできませんでした。", true);
				}
			}),
		),
	];
}

function updateNoteDetail(note) {
	const { kind, item, key } = note;
	const title = $("noT");
	if (title && document.activeElement !== title) title.value = note.title;
	// The blank end of a text is not saved, but left where it is being written.
	const [field, text] = [$("noB"), noteDrafts.get(key) ?? note.text];
	if (field.value.trimEnd() !== text.trimEnd()) putText(field, text);
	const typing = document.activeElement?.id === "noA";
	if (!typing)
		$("noG").replaceChildren(
			...note.tags.map((tag) => {
				const written = !(item.tags || []).includes(tag);
				return el(
					"button",
					{
						className: "chip",
						title: written ? "本文に書いたタグ" : "このタグを外す",
						ariaLabel: written ? "#" + tag : `#${tag} を外す`,
						onclick: () => {
							if (!written) changeNote(key, { tags: item.tags.filter((one) => one !== tag) });
						},
					},
					"#" + tag,
					...(written ? [] : [createIcon("x")]),
				);
			}),
			el("input", {
				id: "noA",
				type: "text",
				maxLength: 30,
				placeholder: "タグを足す",
				ariaLabel: "タグを足す",
				onkeydown: (event) => {
					if (event.key === "Enter" && !isConverting(event)) event.target.blur();
				},
				onblur: (event) => {
					const tag = event.target.value
						.trim()
						.replace(/^[#＃]/, "")
						.replace(/\s+/g, "");
					event.target.value = "";
					if (tag && !note.tags.includes(tag)) changeNote(key, { tags: [...(item.tags || []), tag] });
				},
			}),
		);
	if (kind === "memo") updateMemoPlayer(item);
}

/** Shows a text that came from elsewhere, the caret where it was. */
function putText(field, text) {
	const { selectionStart, selectionEnd, scrollTop } = field;
	field.value = text;
	if (document.activeElement === field) field.setSelectionRange(selectionStart, selectionEnd);
	field.scrollTop = scrollTop;
}

async function saveNoteText() {
	clearTimeout(noteView.timer);
	const key = noteView.shown;
	const draft = noteDrafts.get(key);
	if (draft == null || !project[key]) return;
	const text = draft.trimEnd();
	// An idea without a word is none: it may be about to be written anew.
	if (!text && key.startsWith("idea:")) {
		if (document.activeElement !== $("noB")) noteDrafts.delete(key);
		return;
	}
	const isKept = text === (project[key].text || "") || (await changeNote(key, { text }));
	if (!isKept) return;
	if (noteDrafts.get(key) === draft) noteDrafts.delete(key);
	showSaveStatus("保存済み");
}

async function removeNote({ kind, item, key, title }) {
	if (kind === "memo") {
		const question = (await warningOfUse(item.id, title)) + `「${title}」を削除しますか？ 録音は元に戻せません。`;
		if (!(await confirmDialog(question, "削除する"))) return;
		if (memoPlayback?.id === item.id) stopMemoPlayback();
		// The sound goes only once the memo has: else it would be listed without one.
		if (!(await commit({ [key]: null }, false))) return;
		pi.files.remove(item.id).catch(() => {});
	} else {
		if (!(await commit({ [key]: null }))) return;
		showToast("消しました。⌘Z で元に戻せます。");
	}
	noteView.unfolded = false;
	renderMemos();
}

function ideaToLyric(idea) {
	const id = createId();
	currentLyricId = id;
	return commit(
		{ ["lyric:" + id]: { title: idea.text.split("\n")[0].slice(0, 30), body: idea.text + "\n", at: Date.now() } },
		false,
	).then(() => showVoicePage("lyric"));
}

async function saveIdea() {
	const text = $("idT").value.trim();
	if (!text) {
		$("idT").focus();
		return;
	}
	const id = createId();
	$("idT").value = "";
	showIdeaReady();
	noteView.open = "idea:" + id;
	noteView.kind = noteView.tag = "";
	if (await commit({ ["idea:" + id]: { text: text.slice(0, 4000), at: Date.now() } }, false)) return;
	$("idT").value = [text, $("idT").value].filter(Boolean).join("\n");
	showIdeaReady();
}

const showIdeaReady = () => {
	const ready = !!$("idT").value.trim();
	$("idK").classList.toggle("on", ready);
	$("idK").classList.toggle("hot", ready);
};

// ---- the player of an open memo

const memoWaves = new Map();

function memoPlayer(memo) {
	if (!memoWaves.has(memo.id)) {
		memoWaves.set(memo.id, null);
		audioFileById(memo.id).then(
			(buffer) => {
				const { full } = computePeaks(buffer);
				memoWaves.set(memo.id, { full, max: full.reduce((x, y) => Math.max(x, y), 0.02) });
				needsRedraw = true;
			},
			() => {
				memoWaves.delete(memo.id);
				if (noteView.shown === "memo:" + memo.id) $("noW").classList.add("lost");
			},
		);
		if (memoWaves.size > 40) memoWaves.delete(memoWaves.keys().next().value);
	}
	const canvas = el("canvas", {
		id: "noW",
		ariaLabel: "録音の波形。押すとそこから再生、両端のつまみで使う範囲を決める",
	});
	bindMemoWave(canvas);
	return el(
		"div",
		{ className: "nov" },
		canvas,
		el(
			"div",
			{ className: "bar" },
			el("button", {
				id: "noP",
				className: "go",
				onclick: () => {
					const { id } = openedNote().item;
					if (memoPlayback?.id === id) {
						noteView.seek = memoPosition();
						stopMemoPlayback();
					} else playMemo(id, noteView.seek);
				},
			}),
			el("span", { id: "noC", className: "num" }),
			el(
				"div",
				{ className: "seg", role: "group", ariaLabel: "再生する速さ" },
				...MEMO_SPEEDS.map((speed) => {
					const button = el("button", {
						textContent: speed + "×",
						title: "高さを変えずに、速さだけ変える",
						onclick: () => {
							const again = memoPlayback?.id === openedNote().item.id ? memoPosition() : null;
							memoSpeed = speed;
							if (again != null) playMemo(openedNote().item.id, again);
							else renderMemos();
						},
					});
					button.dataset.speed = speed;
					return button;
				}),
			),
			el("button", {
				id: "noU",
				textContent: "全体を使う",
				title: "切り詰めた範囲を元に戻す",
				onclick: () => changeNote(noteView.shown, { a: undefined, b: undefined }, true),
			}),
		),
	);
}

function updateMemoPlayer(memo) {
	const playing = memoPlayback?.id === memo.id;
	setButtonIcon($("noP"), playing ? "stop" : "play", playing ? "停止" : "再生");
	setPressed($("noP"), playing);
	for (const button of document.querySelectorAll("[data-speed]"))
		setPressed(button, +button.dataset.speed === memoSpeed);
	$("noU").hidden = memo.a == null && memo.b == null;
}

const MEMO_WAVE_MARGIN = 12;

function bindMemoWave(canvas) {
	const secondsAt = (event, memo) => {
		const rect = canvas.getBoundingClientRect();
		const share = (event.clientX - rect.left - MEMO_WAVE_MARGIN) / (rect.width - 2 * MEMO_WAVE_MARGIN);
		return clamp(share, 0, 1) * (memo.dur || 0);
	};
	const handleNear = (event, memo) => {
		const width = canvas.clientWidth - 2 * MEMO_WAVE_MARGIN;
		const x = event.clientX - canvas.getBoundingClientRect().left - MEMO_WAVE_MARGIN;
		const [from, to] = memoRange(memo).map((seconds) => (seconds / (memo.dur || 1)) * width);
		const reach = event.pointerType === "touch" ? 20 : 11;
		if (Math.abs(x - to) <= reach && Math.abs(x - to) <= Math.abs(x - from)) return "b";
		return Math.abs(x - from) <= reach ? "a" : null;
	};
	const seek = (event, memo) => {
		noteView.seek = secondsAt(event, memo);
		needsRedraw = true;
	};
	let drag = null;
	canvas.onpointerdown = (event) => {
		const memo = openedNote()?.item;
		if (!memo || event.button) return;
		canvas.setPointerCapture(event.pointerId);
		drag = handleNear(event, memo) ?? "seek";
		if (drag === "seek") seek(event, memo);
		else noteView.trim = memoRange(memo);
		needsRedraw = true;
	};
	canvas.onpointermove = (event) => {
		const memo = openedNote()?.item;
		if (!memo) return;
		if (!drag) {
			canvas.style.cursor = handleNear(event, memo) ? "ew-resize" : "pointer";
			return;
		}
		if (drag === "seek") seek(event, memo);
		else {
			const seconds = secondsAt(event, memo);
			if (drag === "a") noteView.trim[0] = Math.min(seconds, noteView.trim[1] - 0.1);
			else noteView.trim[1] = Math.max(seconds, noteView.trim[0] + 0.1);
			needsRedraw = true;
		}
	};
	canvas.onpointerup = (event) => {
		const memo = openedNote()?.item;
		const was = drag;
		drag = null;
		if (!memo || !was) return;
		if (was === "seek") {
			playMemo(memo.id, secondsAt(event, memo));
			return;
		}
		const [from, to] = noteView.trim;
		noteView.trim = null;
		noteView.seek = from;
		changeNote(
			noteView.shown,
			{
				a: from > 0.02 ? +from.toFixed(3) : undefined,
				b: to < memo.dur - 0.02 ? +to.toFixed(3) : undefined,
			},
			true,
		);
	};
	canvas.onpointercancel = () => {
		drag = null;
		noteView.trim = null;
		needsRedraw = true;
	};
}

function drawNotes() {
	if (memoRecording) drawMemoRecording();
	const canvas = $("noW");
	const memo = canvas && openedNote()?.item;
	if (!memo) return;
	const playing = memoPlayback?.id === memo.id;
	const position = playing ? memoPosition() : noteView.seek;
	if (memoPlayback) needsRedraw = true;
	const length = memo.dur || 1;
	const [from, to] = noteView.trim ?? memoRange(memo);
	const exact = (seconds) => `${formatTime(seconds)}.${Math.floor((seconds % 1) * 10)}`;
	$("noC").textContent = noteView.trim
		? `${exact(from)} – ${exact(to)}`
		: `${exact(clamp(position, 0, length))} / ${exact(length)}`;
	const [pen, pixelWidth, pixelHeight, pixelRatio] = fitCanvas(canvas);
	if (!pixelWidth) return;
	pen.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
	const height = pixelHeight / pixelRatio;
	const width = pixelWidth / pixelRatio - 2 * MEMO_WAVE_MARGIN;
	pen.clearRect(0, 0, pixelWidth, pixelHeight);
	const xAt = (seconds) => MEMO_WAVE_MARGIN + (seconds / length) * width;
	pen.fillStyle = "#4fd58a14";
	pen.fillRect(xAt(from), 0, xAt(to) - xAt(from), height);
	const wave = memoWaves.get(memo.id);
	if (wave) {
		const perBar = (length / width) * 3;
		for (let x = 0; x < width; x += 3) {
			const seconds = (x / width) * length;
			let peak = 0;
			for (
				let i = Math.floor(seconds * PEAKS_PER_SECOND);
				i <= (seconds + perBar) * PEAKS_PER_SECOND && i < wave.full.length;
				i++
			)
				peak = Math.max(peak, wave.full[i]);
			const half = Math.max(1, (peak / wave.max) * (height / 2 - 8));
			const kept = seconds >= from && seconds <= to;
			pen.fillStyle = !kept ? "#3f454e" : seconds < position ? "#4fd58a" : "#8b939e";
			roundedRect(pen, MEMO_WAVE_MARGIN + x, height / 2 - half, 2, half * 2, 1);
			pen.fill();
		}
	}
	pen.fillStyle = "#4fd58a";
	for (const [seconds, side] of [
		[from, -1],
		[to, 1],
	]) {
		const x = xAt(seconds);
		pen.fillRect(x - 1, 0, 2, height);
		roundedRect(pen, side < 0 ? x - 9 : x, height / 2 - 14, 9, 28, 3);
		pen.fill();
	}
	if (position > from + 0.02 || playing) {
		pen.fillStyle = "#fff";
		pen.fillRect(xAt(clamp(position, 0, length)) - 0.5, 0, 1.5, height);
	}
	pen.setTransform(1, 0, 0, 1, 0, 0);
}

function drawMemoRecording() {
	const [pen, width, height, pixelRatio] = fitCanvas($("meC"));
	if (!width) return;
	pen.clearRect(0, 0, width, height);
	const peakList = memoRecording.peaks;
	const columns = Math.floor(width / (3 * pixelRatio));
	const first = Math.max(0, peakList.length - columns);
	for (let i = first; i < peakList.length; i++) {
		const barHeight = Math.max(pixelRatio, Math.min(1, peakList[i] * 1.6) * height);
		pen.fillStyle = "#ff5648";
		pen.fillRect((i - first) * 3 * pixelRatio, (height - barHeight) / 2, 2 * pixelRatio, barHeight);
	}
	$("meT").textContent = formatTime(memoRecording.n / memoRecording.rate);
}

$("idK").onclick = saveIdea;
$("idT").oninput = showIdeaReady;
$("idT").onkeydown = (event) => {
	if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
		event.preventDefault();
		saveIdea();
	}
};
$("idF").oninput = renderMemos;
