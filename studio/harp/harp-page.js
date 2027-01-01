// The harmonica page: which piece is open, how it is moved to the harmonica, its sheet, and the list of pieces.

const HARP_DEFAULTS = {
	kind: "richter",
	key: "C",
	mode: "listen",
	tempo: 100,
	click: true,
	tab: "sign",
	names: "none",
	size: 1,
	over: false,
};
const HARP_NAMES = { richter: "10穴ハーモニカ", chromatic: "クロマチック", tremolo: "複音ハーモニカ" };

/** The settings as kept, each only if it is one there is. */
const harpSettings = () => {
	const kept = { ...HARP_DEFAULTS, ...(project.harp || {}) };
	return {
		...kept,
		kind: HARP_LAYOUTS[kept.kind] ? kept.kind : "richter",
		key: HARP_KEYS.includes(kept.key) ? kept.key : "C",
		mode: ["listen", "wait", "time"].includes(kept.mode) ? kept.mode : "listen",
		tab: TAB_STYLES[kept.tab] ? kept.tab : "sign",
		tempo: clamp(+kept.tempo || 100, 50, 120),
		size: clamp(+kept.size || 1, 0.7, 1.6),
	};
};
const setHarp = (changes) => commit({ harp: { ...(project.harp || {}), ...changes } }, false);

/**
 * The page's state: `piece` is "tune:<id>", "drill:<id>", "sheet:<id>" or "weak"; `fingers`, `tabs` and `names` are by
 * written note, a tied one by the note it began with, which `firsts` names; `marks` are the judged ones; `from` and `to` the bars of the loop; `cursor` the note pressed last.
 */
const harpView = {
	list: "tune",
	piece: "tune:ode",
	shifts: {},
	score: null,
	fingers: {},
	firsts: {},
	tabs: {},
	names: null,
	marks: {},
	marked: null,
	result: null,
	loop: false,
	from: 0,
	to: 3,
	cursor: null,
	made: "",
	drawn: "",
	layout: null,
	weak: [],
	weakKind: "",
};

/** A piece by its id: `{title, by, why, score(), fixed}`; `fixed` ones are made of holes and never moved. */
function harpPiece(id) {
	const [group, name] = id.split(/:(.*)/s);
	const { kind, key } = harpSettings();
	if (group === "tune") {
		const tune = HARP_TUNES.find((one) => one.id === name);
		return tune && { ...tune, score: () => ({ ...parseAbc(tune.abc), title: tune.title, by: tune.by }) };
	}
	if (group === "drill") {
		const drill = HARP_EXERCISES[kind].find((one) => one.id === name);
		return drill && { ...drill, fixed: true, score: () => scoreFromTabs(drill.tabs, kind, key, drill) };
	}
	if (group === "weak" && harpView.weakKind !== kind) return null;
	if (group === "weak")
		return {
			title: "苦手な穴の練習",
			why: "1つずつ長くのばしてから、となりの楽な音と行き来します。",
			fixed: true,
			score: () => ({ ...weakHarpDrill(harpView.weak, kind, key), title: "苦手な穴の練習" }),
		};
	const sheet = project[id];
	if (typeof sheet?.abc !== "string") return null;
	return {
		title: String(sheet.name || ""),
		by: String(sheet.by || ""),
		from: String(sheet.from || ""),
		shift: sheet.shift,
		score: () => ({ ...parseAbc(sheet.abc), title: String(sheet.name || ""), by: String(sheet.by || "") }),
	};
}

/** How far the piece is moved: "auto" lets the harmonica decide. */
const harpShift = () => harpView.shifts[harpView.piece] ?? harpPiece(harpView.piece)?.shift ?? "auto";

const NEAR_SHIFTS = Array.from({ length: 61 }, (_, i) => i - 30);

/** Works out the open piece for the harmonica in hand: moved where it is easiest, a hole for every note. */
function arrangeHarpPiece() {
	const { kind, key, over, tab, names } = harpSettings();
	let piece = harpPiece(harpView.piece);
	if (!piece) {
		// Another kind of harmonica has other exercises; a sheet may be deleted elsewhere, or by undo.
		if (harpRun.on) stopHarpRun();
		harpView.piece = /^(drill:|weak$)/.test(harpView.piece) ? "drill:single" : "tune:ode";
		piece = harpPiece(harpView.piece);
	}
	const shift = harpShift();
	const signature = JSON.stringify([
		harpView.piece,
		project[harpView.piece] ?? null,
		harpView.weak,
		kind,
		key,
		over,
		tab,
		names,
		shift,
	]);
	if (signature === harpView.made) return;
	const isNew = harpView.opened !== harpView.piece;
	harpView.made = signature;
	harpView.opened = harpView.piece;
	let score;
	try {
		score = piece.score();
	} catch (error) {
		showToast("楽譜を読めませんでした。" + error.message, true);
		score = emptyScore({ title: piece.title });
	}
	const notes = harpNotes(kind, key);
	harpView.best = null;
	harpView.shift = 0;
	if (!piece.fixed && score.bars.length) {
		harpView.best = fitMelody(melodyOf(score).slice(0, 600), kind, [key], NEAR_SHIFTS, over)[0];
		harpView.shift = shift === "auto" ? harpView.best.shift : clamp(Math.round(+shift) || 0, -36, 36);
		score = transposeScore(score, harpView.shift);
	}
	const written = playedScore(score, 0, score.bars.length - 1).notes;
	const picked = fingerMelody(
		written.map((note) => note.midi),
		notes,
		over,
	);
	Object.assign(harpView, { score, fingers: {}, firsts: {}, tabs: {}, names: names === "none" ? null : {} });
	const letters = "ド レ ミ ファ ソ ラ シ".split(" ");
	written.forEach((note, i) => {
		const found = note.tab ? noteOfTab(notes, note.tab) : null;
		const finger = found
			? { ...found, tab: note.tab }
			: picked[i] && { ...picked[i], tab: tabOf(picked[i]).replace("−", "-") };
		harpView.fingers[note.ids[0]] = finger;
		for (const id of note.ids) harpView.firsts[id] = note.ids[0];
		harpView.tabs[note.ids[0]] = finger ? tabOf(finger, tab) : "×";
		if (!harpView.names) return;
		const { step, alter } = spelledNote(score, note.ids[0]);
		harpView.names[note.ids[0]] =
			(names === "do" ? letters[step] : LETTERS[step]) + (alter > 0 ? "♯" : "♭").repeat(Math.abs(alter));
	});
	harpView.marks = {};
	harpView.result = isNew ? null : harpView.result;
	harpView.drawn = "";
	if (isNew) {
		harpView.cursor = null;
		harpView.marked = null;
		harpView.loop = false;
		harpView.from = 0;
		harpView.to = Math.min(3, score.bars.length - 1);
	}
	chooseHarpBars(harpView.from, harpView.to);
}

const spelledNote = (score, id) => {
	const [bar, note] = id.split(":").map(Number);
	return score.bars[bar].notes[note];
};

function openHarpPiece(id) {
	if (harpRun.on) stopHarpRun();
	harpView.piece = id;
	harpView.result = null;
	$("vs-harp").classList.remove("open");
	renderHarp();
	$("hpSheet").scrollTop = 0;
}

function openHarpDrill(tabs) {
	harpView.weak = tabs;
	harpView.weakKind = harpSettings().kind;
	harpView.list = "drill";
	openHarpPiece("weak");
}

function chooseHarpBars(from, to) {
	const last = Math.max(0, (harpView.score?.bars.length ?? 1) - 1);
	const [x, y] = [clamp(Math.round(from), 0, last), clamp(Math.round(to), 0, last)];
	harpView.from = Math.min(x, y);
	harpView.to = Math.max(x, y);
	needsRedraw = true;
}

function renderHarp() {
	arrangeHarpPiece();
	renderHarpBoard();
	const { kind, key } = harpSettings();
	const { score } = harpView;
	const piece = harpPiece(harpView.piece);
	$("hpTitle").textContent = piece.title;
	$("hpSub").textContent = [
		piece.by,
		score.bars.length ? harpKeyWords(score, key) : "",
		piece.from && piece.from !== "ABC" ? `出典: ${piece.from}` : "",
	]
		.filter(Boolean)
		.join(" · ");
	$("hpKind").value = kind;
	if (!$("hpKey").options.length)
		$("hpKey").append(
			...["C", ...HARP_KEYS.filter((one) => one !== "C")].map((one) =>
				el("option", { value: one, textContent: `${one.replace("b", "♭").replace("#", "♯")} 調` }),
			),
		);
	$("hpKey").value = key;
	renderHarpList();
	renderHarpTransport();
	renderHarpWords();
	needsRedraw = true;
}

const HARP_POSITIONS = ["1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th", "10th", "11th", "12th"];
const harpKeyWords = (score, key) => {
	const mode = { major: "メジャー", minor: "マイナー" }[score.mode] ?? score.mode;
	const position = HARP_POSITIONS[harpPosition(tonicOf(score), key) - 1];
	return `${tonicName(score)} ${mode}${harpSettings().kind === "richter" ? `（${position} ポジション）` : ""}`;
};

function renderHarpList() {
	const { list, piece } = harpView;
	const { kind } = harpSettings();
	document.querySelectorAll("[data-hl]").forEach((button) => setPressed(button, button.dataset.hl === list));
	const best = new Map();
	// Entries from before the kind was kept count for the ten-hole harmonica, the one that is chosen at first.
	for (const [, id, , score, , playedOn = "richter"] of Array.isArray(project.harplog) ? project.harplog : [])
		if (playedOn === kind) best.set(id, Math.max(best.get(id) ?? 0, +score || 0));
	const row = (id, title, small) => {
		const score = best.get(id);
		const button = el(
			"button",
			{ className: small ? "hpr" : "hpr low", onclick: () => openHarpPiece(id) },
			el("b", { textContent: title }),
			...(small ? [el("small", { textContent: small })] : []),
			...(score == null
				? []
				: [el("i", { textContent: `${score}点`, className: score >= 80 ? "top" : "", title: "いちばんよい点" })]),
		);
		setPressed(button, id === piece);
		return button;
	};
	const rows = [];
	if (list === "tune") {
		for (const tune of HARP_TUNES) rows.push(row("tune:" + tune.id, tune.title, tune.by));
	} else if (list === "drill") {
		const weak = weakHarpTabs(project.harpmap?.[kind]);
		if (weak.length) {
			rows.push(el("h4", { textContent: "あなたに" }));
			const button = row("weak", "苦手な穴の練習", weak.map((one) => tabInStyle(one.tab)).join("  "));
			button.onclick = () => openHarpDrill(weak.map((one) => one.tab));
			rows.push(button);
		}
		let group = "";
		for (const drill of HARP_EXERCISES[kind]) {
			if (drill.group !== group) rows.push(el("h4", { textContent: (group = drill.group) }));
			rows.push(row("drill:" + drill.id, drill.title, ""));
		}
	} else {
		for (const sheet of ownSheets())
			rows.push(row("sheet:" + sheet.id, String(sheet.name || ""), String(sheet.by || sheet.from || "")));
		if (!rows.length)
			rows.push(
				el("p", {
					className: "lb",
					textContent:
						"ここには、取り込んだ楽譜が並びます。ABC、MusicXML、MIDI のファイルと、DTM のクリップから取り込め、タブは自動で付きます。",
				}),
			);
	}
	refill($("hpRows"), ...rows);
}

/** Draws the sheet for the room there is, when it or the piece changed. */
function drawHarpSheet() {
	const box = $("hpSheet");
	const room = box.clientWidth - 20;
	if (room <= 40 || !harpView.score) return;
	const size = harpSettings().size * (room < 420 ? 0.82 : 0.95);
	const signature = `${harpView.made}|${room}|${size}`;
	if (signature !== harpView.drawn) {
		harpView.drawn = signature;
		harpView.layout = drawStaff(harpView.score, { width: room / size, tabs: harpView.tabs, names: harpView.names });
		harpView.scale = size;
		box.innerHTML = harpView.layout.svg;
		for (const node of box.querySelectorAll(".hn")) {
			const finger = harpView.fingers[node.dataset.n];
			if (finger !== undefined) node.classList.add(finger ? (finger.breath === "blow" ? "bl" : "dr") : "no");
		}
		harpView.painted = "";
	}
	const painted = JSON.stringify([
		harpView.marks,
		harpView.loop,
		harpView.from,
		harpView.to,
		harpView.cursor,
		harpRun.shown,
	]);
	if (painted === harpView.painted) return;
	harpView.painted = painted;
	for (const node of box.querySelectorAll(".hn")) {
		const id = node.dataset.n;
		for (const mark of ["go1", "am1", "rec1"]) node.classList.toggle(mark, harpView.marks[id] === mark);
		node.classList.toggle("now", !!harpRun.shown?.includes(id));
		node.classList.toggle("at", !harpRun.on && harpView.cursor === id);
	}
	for (const node of box.querySelectorAll(".hb"))
		node.classList.toggle("in", harpView.loop && +node.dataset.b >= harpView.from && +node.dataset.b <= harpView.to);
}

/** Keeps the line that is played in sight, with the next one below it. */
function followHarpSheet(id) {
	const place = harpView.layout?.notes[id];
	if (!place || place.line === harpView.followed) return;
	harpView.followed = place.line;
	const box = $("hpSheet");
	const line = harpView.layout.lines[place.line];
	const [top, bottom] = [line.top * harpView.scale, line.bottom * harpView.scale + 12];
	if (top >= box.scrollTop && bottom <= box.scrollTop + box.clientHeight && place.line === 0) return;
	const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
	box.scrollTo({ top: Math.max(0, top - 4), behavior: calm ? "auto" : "smooth" });
}

function drawHarp() {
	const heard = now() - outputLag();
	let due = harpView.marked;
	if (harpRun.on) {
		needsRedraw = true;
		if (harpRun.mode === "wait") {
			const note = harpRun.notes[harpRun.waiter.at];
			harpRun.shown = note?.ids ?? null;
			due = note?.finger ?? null;
		} else {
			const pass = harpRun.passes.find((one) => heard < one.end) ?? harpRun.passes.at(-1);
			const at = heard - (pass?.start ?? 0);
			const note = pass?.notes.findLast((one) => one.start <= at + 0.02);
			harpRun.shown = note?.ids ?? (pass?.notes[0]?.ids || null);
			due = dueHarpNote(heard);
			if (harpRun.mode === "listen" && !harpHand.voice) {
				const sounds = note && at < note.end - 0.03 ? note.finger : null;
				harpLive.holes = sounds?.holes ?? null;
				harpLive.place = sounds && {
					hole: sounds.hole,
					breath: sounds.breath,
					slide: sounds.slide,
					over: sounds.over,
					natural: sounds.midi + sounds.bend,
					down: sounds.bend,
				};
				harpLive.midi = sounds && !sounds.chord ? sounds.midi : null;
				due = null;
			}
		}
		if (harpRun.shown) followHarpSheet(harpRun.shown[0]);
	} else {
		harpRun.shown = null;
		harpView.followed = null;
		if (harpHand.voice) needsRedraw = true;
		else if (!harpEar.on && harpLive.place) Object.assign(harpLive, { place: null, midi: null, holes: null });
	}
	drawHarpSheet();
	drawHarpBoard(due);
}

/** Pressing a note sounds it and starts there; drawing over bars chooses them for the loop. */
{
	const sheet = $("hpSheet");
	let from = null;
	const barAt = (event) => {
		const box = sheet.querySelector("svg")?.getBoundingClientRect();
		const { layout, scale } = harpView;
		if (!box || !layout) return null;
		const [x, y] = [(event.clientX - box.left) / scale, (event.clientY - box.top) / scale];
		const line = layout.lines.findLast((one) => y >= one.top - 8) ?? layout.lines[0];
		return line?.bars.findLast((one) => x >= one.x)?.bar ?? line?.bars[0]?.bar ?? null;
	};
	sheet.onpointerdown = (event) => {
		if (event.button) return;
		const id = event.target.closest(".hn")?.dataset.n;
		if (event.pointerType === "mouse") from = { bar: barAt(event), x: event.clientX, y: event.clientY, id };
		if (!id || harpRun.on) return;
		const [bar, note] = id.split(":").map(Number);
		// A tied note belongs to the one it began with.
		const first = playedScore(harpView.score, 0, harpView.score.bars.length - 1).notes.find((one) =>
			one.ids.includes(id),
		);
		const finger = harpView.fingers[first?.ids[0]];
		harpView.cursor = first?.ids[0] ?? id;
		harpView.marked = finger ?? null;
		if (finger) pressHarpNote(finger);
		else {
			ensureAudio();
			playHarpTone([harpView.score.bars[bar].notes[note].midi], now(), 0.5);
		}
		needsRedraw = true;
	};
	sheet.onpointermove = (event) => {
		if (!from || event.buttons !== 1 || harpRun.on) return;
		if (Math.hypot(event.clientX - from.x, event.clientY - from.y) < 14) return;
		const bar = barAt(event);
		if (bar == null || from.bar == null) return;
		harpView.loop = true;
		chooseHarpBars(from.bar, bar);
		renderHarpTransport();
	};
	const end = () => {
		from = null;
		liftHarpNote();
	};
	sheet.onpointerup = sheet.onpointercancel = sheet.onpointerleave = end;
}

document.querySelectorAll("[data-hl]").forEach((button) => {
	button.onclick = () => {
		harpView.list = button.dataset.hl;
		renderHarpList();
		$("hpRows").scrollTop = 0;
	};
});
$("hpPick").onclick = () => $("vs-harp").classList.add("open");
$("hpKind").onchange = (event) => {
	if (harpRun.on) stopHarpRun();
	setHarp({ kind: event.target.value });
};
$("hpKey").onchange = (event) => {
	if (harpRun.on) stopHarpRun();
	setHarp({ key: event.target.value });
};

/** The sheet's settings: where it is moved to, which harmonicas suit it, how it is written, and saving it. */
function openHarpSettings() {
	const choices = (get, set, options) => {
		const group = el("div", { className: "seg" });
		for (const [value, text] of options) {
			const button = el("button", { textContent: text, onclick: () => set(value) });
			group.append(button);
			const show = () => setPressed(button, get() === value);
			show();
			finePanel.knobs.push(show);
		}
		return group;
	};
	const full = (...kids) => el("div", { className: "hpf" }, ...kids);
	const words = (text) => el("p", { className: "lb", textContent: text });
	openFinePanel(
		"harp",
		"楽譜の設定",
		() => {
			const piece = harpPiece(harpView.piece);
			const moveTo = (value) => {
				if (harpRun.on) stopHarpRun();
				harpView.shifts[harpView.piece] = value;
				const sheet = project[harpView.piece];
				if (sheet) commit({ [harpView.piece]: { ...sheet, shift: value } }, false);
				else renderHarp();
			};
			const nudge = (by) => () => moveTo(clamp(harpView.shift + by, -36, 36));
			const suits = el("div", { className: "hpf" });
			let shownSuits = "";
			finePanel.knobs.push(() => {
				if (shownSuits === harpView.made) return;
				shownSuits = harpView.made;
				renderHarpSuits(suits);
			});
			const own = harpView.piece.startsWith("sheet:");
			return [
				...(piece.fixed
					? []
					: [
							fineGroup(
								"移調",
								full(
									choices(() => (harpShift() === "auto" ? "auto" : harpShift() === 0 ? 0 : null), moveTo, [
										["auto", "吹きやすい高さ"],
										[0, "原調"],
									]),
									el("button", { textContent: "半音下げる", onclick: nudge(-1) }),
									el("button", { textContent: "半音上げる", onclick: nudge(1) }),
									el("button", { textContent: "1オクターブ下げる", onclick: nudge(-12) }),
									el("button", { textContent: "1オクターブ上げる", onclick: nudge(12) }),
									suits,
								),
							),
						]),
				fineGroup(
					"タブの書き方",
					full(
						choices(
							() => harpSettings().tab,
							(tab) => setHarp({ tab }),
							[
								["sign", "+4 −4"],
								["plain", "4 −4"],
								["arrow", "4↑ 4↓"],
								["word", "吹4 吸4"],
							],
						),
						words("数字は穴の番号です。' は半音のベンド1つ分、o はオーバーブロー、< はレバーを押す印です。"),
						choices(
							() => harpSettings().names,
							(names) => setHarp({ names }),
							[
								["none", "音名なし"],
								["do", "ドレミ"],
								["cde", "C D E"],
							],
						),
						choices(
							() => harpSettings().size,
							(size) => setHarp({ size }),
							[
								[0.8, "小さく"],
								[1, "ふつう"],
								[1.3, "大きく"],
							],
						),
						...(harpSettings().kind === "richter"
							? [
									choices(
										() => harpSettings().over,
										(over) => setHarp({ over }),
										[
											[false, "オーバーブローなし"],
											[true, "オーバーブローも使う（上級）"],
										],
									),
								]
							: []),
					),
				),
				fineGroup(
					"保存",
					full(
						...[
							["musicxml", "MusicXML"],
							["abc", "ABC"],
							["svg", "SVG"],
							["png", "PNG 画像"],
						].map(([kind, text]) => el("button", { textContent: text, onclick: () => saveSheet(kind) })),
						el("button", { textContent: "DTM に置く", onclick: placeSheetInDaw }),
						words("どれもタブ付きです。DTM には、メロディーだけを置きます。"),
					),
				),
				...(own
					? [
							fineGroup(
								"この楽譜",
								full(
									el("button", { textContent: "名前を変える", onclick: renameSheet }),
									el("button", { textContent: "削除", onclick: deleteSheet }),
								),
							),
						]
					: []),
			];
		},
		{ ok: () => currentPage === "voice" && voicePage === "harp" },
	);
}

/** The harmonicas that play the piece in its own key with the fewest bends, to choose from. */
function renderHarpSuits(box) {
	const { kind, over } = harpSettings();
	const score = harpPiece(harpView.piece)?.score();
	if (!score?.bars.length) return;
	const fits = [];
	for (const fit of fitMelody(melodyOf(score).slice(0, 600), kind, HARP_KEYS, [-24, -12, 0, 12, 24], over))
		if (!fits.some((one) => one.key === fit.key)) fits.push(fit);
	const wordsFor = ({ missing, bends, overs }) =>
		missing ? `${missing}音がない` : overs ? `オーバーブロー ${overs}音` : bends ? `ベンド ${bends}音` : "ベンドなし";
	box.replaceChildren(
		el("p", { className: "lb", textContent: `原調（${tonicName(score)}）で吹くなら、合うハーモニカは:` }),
		...fits.slice(0, 3).map((fit) =>
			el("button", {
				textContent: `${fit.key.replace("b", "♭").replace("#", "♯")} 調 · ${wordsFor(fit)}`,
				onclick: async () => {
					if (harpRun.on) stopHarpRun();
					harpView.shifts[harpView.piece] = fit.shift;
					const sheet = project[harpView.piece];
					await commit(
						{
							harp: { ...(project.harp || {}), key: fit.key },
							...(sheet ? { [harpView.piece]: { ...sheet, shift: fit.shift } } : {}),
						},
						false,
					);
				},
			}),
		),
	);
}

async function renameSheet() {
	const key = harpView.piece;
	const name = await confirmDialog("楽譜の名前", "変える", String(project[key]?.name || ""));
	if (name && project[key])
		commit({ [key]: { ...project[key], name: String(name).trim().slice(0, 120) || project[key].name } });
}

async function deleteSheet() {
	const key = harpView.piece;
	if (!(await confirmDialog(`「${project[key]?.name}」を削除しますか？ ⌘Z で戻せます。`, "削除する"))) return;
	stopHarpRun();
	closeFinePanel();
	harpView.piece = "tune:ode";
	harpView.made = "";
	commit({ [key]: null });
}

$("hpSet").onclick = () => (!$("fine").hidden && finePanel.key === "harp" ? closeFinePanel() : openHarpSettings());

/** Another page is shown: nothing sounds or listens here any more. */
function leaveHarp() {
	stopHarpRun();
	liftHarpNote();
	harpEar.wanted = false;
	closeHarpEar();
}
