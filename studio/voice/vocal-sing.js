// The vocal editor's mode for a sung melody: notes on the grid, one syllable each, typed right on them.

const sungNoteAt = (editor, point, margin = 7) => {
	const start = vocalStart();
	// The note drawn last lies on top.
	for (let i = editor.notes.length - 1; i >= 0; i--) {
		const note = editor.notes[i];
		const from = vocalX(start + note.at);
		const to = vocalX(start + note.at + note.len);
		if (Math.abs(point.midi - note.midi) > 0.55 || point.x < from || point.x > to + 2) continue;
		return { i, edge: point.x > to - Math.min(margin, (to - from) / 3) ? "to" : null };
	}
	return null;
};

const SUNG_GRIDS = [
	["0.5", "8分"],
	["0.25", "16分"],
	["0.125", "32分"],
	["0.3333333333333333", "8分3連"],
	["0.16666666666666666", "16分3連"],
	["0.02", "自由"],
];

const snapSung = (beat, floor = false) => {
	const grid = +(vocalEditor.grid ?? 0.25);
	return +((floor ? Math.floor(beat / grid + 1e-6) : Math.round(beat / grid)) * grid).toFixed(4);
};

// Sorts the notes by time and keeps the same ones chosen.
function setSungNotes(editor, notes) {
	const chosenNotes = new Set([...editor.chosen].map((i) => notes[i]));
	editor.notes = notes.toSorted((x, y) => x.at - y.at);
	editor.chosen = new Set([...editor.notes.keys()].filter((i) => chosenNotes.has(editor.notes[i])));
}

/** The chosen notes moved together, as far as all of them can go, so that their melody and rhythm stay. */
function moveSungNotes(notes, chosen, beats, semitones) {
	const moving = [...chosen].map((i) => notes[i]);
	const pitches = moving.map((note) => note.midi);
	const later = Math.max(beats, -Math.min(...moving.map((note) => note.at)));
	const higher = clamp(semitones, Math.min(0, 36 - Math.min(...pitches)), Math.max(0, 96 - Math.max(...pitches)));
	return notes.map((note, i) =>
		chosen.has(i) ? { ...note, at: +(note.at + later).toFixed(4), midi: note.midi + higher } : note,
	);
}

const hearSungPitch = (midi) => {
	if (!daw.playing) previewNote("organ", midi, null);
};

/** An input over a note. Enter or Tab goes on to the note after the last one filled. */
function typeOnSungNote(i) {
	const editor = vocalEditor;
	const note = editor.notes[i];
	if (!note) return;
	closeSungInput();
	editor.chosen = new Set([i]);
	const box = vocalCanvas.getBoundingClientRect();
	let left = vocalX(vocalStart() + note.at);
	if (left < VOCAL_KEYS_WIDTH || left > box.width - 90) {
		editor.scroll = vocalStart() + note.at - 2;
		left = vocalX(vocalStart() + note.at);
	}
	const input = el("input", {
		type: "text",
		className: "vot",
		value: note.word === "ー" ? "" : note.word || "",
		placeholder: "ー",
		ariaLabel: "この音から先の歌詞",
		maxLength: 200,
	});
	Object.assign(input.style, {
		left: clamp(left, 0, box.width - 130) + "px",
		top: clamp(vocalY(note.midi) - 17, VOCAL_RULER_HEIGHT, box.height - 36) + "px",
	});
	let done = false;
	const finish = async (keep, goOn) => {
		if (done) return;
		done = true;
		const text = input.value;
		input.remove();
		let last = i;
		if (keep && text !== (note.word === "ー" ? "" : note.word || ""))
			last = (await setSungWords(editor, i, text)) ?? i;
		if (vocalEditor !== editor) return;
		if (goOn && editor.notes[last + 1]) typeOnSungNote(last + 1);
		else vocalCanvas.focus({ focusVisible: false });
	};
	input.onkeydown = (event) => {
		event.stopPropagation();
		if (isConverting(event)) return;
		if (event.key === "Enter" || event.key === "Tab") {
			event.preventDefault();
			finish(true, true);
		} else if (event.key === "Escape") {
			event.preventDefault();
			finish(false, false);
		}
	};
	input.onblur = () => finish(true, false);
	vocalCanvas.parentElement.append(input);
	input.focus();
	input.select();
	renderVocalEditor();
}

const closeSungInput = () => document.querySelector("#vocal .vot")?.blur();

// Lays `text` on the notes from `i` on. Answers the last note it reached.
async function setSungWords(editor, i, text) {
	const first = editor.notes[i];
	const morae = text.trim() ? await moraeOfText(text) : ["ー"];
	if (!morae.length) {
		showToast("ひらがなかカタカナで入れてください。", true);
		return null;
	}
	// While the words were read, notes may have been drawn or moved: the first note is looked for again.
	if (editor.notes.includes(first)) i = editor.notes.indexOf(first);
	const laid = layMorae(editor.notes, i, morae);
	editor.notes = laid.notes;
	// A drag that goes on works from the notes as they were when it began: they get the words as well.
	for (const key of ["from", "was"])
		if (editor.drag?.[key]) editor.drag[key] = layMorae(editor.drag[key], i, morae).notes;
	if (laid.left > 0) showToast(`${laid.left} 音が音符に入りきりませんでした。`);
	saveVocalEdit(editor);
	return laid.last;
}

vocalModes.sing = {
	wait: "",
	help: "何もない所を押すと音符ができ、引くと長さが変わります。ダブルクリックか Enter で、音符に歌詞を入れます。続けて打った文字は、次の音符へ1音ずつ入ります。",

	load(editor, clip) {
		editor.notes = clip.src.notes.map((note) => ({ ...note }));
		editor.voice = { breath: clip.src.breath || 0, body: clip.src.body || 0, singer: clip.src.singer || "" };
		renderSingerMenu(this.singerMenu, editor.voice.singer);
		editor.chosen = new Set([...editor.chosen].filter((i) => i < editor.notes.length));
	},

	save(editor, clip) {
		const end = Math.max(0, ...editor.notes.map((note) => note.at + note.len));
		const len = Math.max(clip.src.len, Math.ceil(end - 1e-6));
		const { breath, body, singer } = editor.voice;
		return {
			src: {
				t: "sing",
				len,
				notes: editor.notes.map((note) => ({ ...note })),
				...(breath ? { breath } : {}),
				...(body ? { body } : {}),
				...(singer ? { singer } : {}),
			},
			// A clip that showed all of the melody goes on showing all of it.
			...(clip.len + (clip.off || 0) >= clip.src.len - 1e-6 ? { len: len - (clip.off || 0) } : {}),
		};
	},

	pitchOf: (i) => vocalEditor.notes[i].midi,

	tools() {
		const grid = el(
			"select",
			{ ariaLabel: "音符の細かさ", title: "音符の細かさ", onchange: () => (vocalEditor.grid = +grid.value) },
			...SUNG_GRIDS.map(([value, label]) => el("option", { value, textContent: label })),
		);
		vocalEditor.grid ??= 0.25;
		grid.value = String(vocalEditor.grid);
		const lyricButton = el("button", {
			textContent: "作詞帳から入れる",
			title: "作詞帳の歌詞を、最初の音符から順に入れる",
			onclick: async () => {
				const lyric = lyricToSing();
				if (!lyric?.body?.trim()) {
					showToast("作詞帳に歌詞がありません。", true);
					return;
				}
				await setSungWords(vocalEditor, 0, lyric.body);
			},
		});
		this.typeButton = el("button", {
			className: "on hot",
			textContent: "歌詞を打つ",
			title: "選んだ音符（選んでいなければ最初の音符）から歌詞を打つ (Enter)",
			onclick: () => typeOnSungNote(vocalEditor.chosen.size ? Math.min(...vocalEditor.chosen) : 0),
		});
		this.deleteButton = el(
			"button",
			{
				ariaLabel: "選んだ音符を消す",
				title: "選んだ音符を消す (Delete)",
				onclick: () => deleteSungNotes(vocalEditor),
			},
			createIcon("del"),
		);
		this.singerMenu = singerMenu((singer) => {
			vocalEditor.voice = { ...vocalEditor.voice, singer };
			saveVocalEdit();
			renderVocalEditor();
		});
		return [
			this.typeButton,
			lyricButton,
			this.deleteButton,
			grid,
			this.singerMenu,
			vocalKeyControls(),
			vocalZoomButtons(),
		];
	},

	panel() {
		const first = () => vocalEditor.notes[Math.min(...chosenVoices())];
		const noteKnob = (key, label, spec) =>
			vocalKnob({
				l: label,
				...spec,
				off: () => !first() || (key === "glide" && !!vocalEditor.voice?.singer),
				get: () => first()?.[key] ?? (typeof spec.usual === "function" ? spec.usual(first()) : spec.def),
				set: (value, done) => turnVoiceKnob(done, (note) => ({ ...note, [key]: value })),
			});
		const voiceKnob = (key, label, spec) =>
			vocalKnob({
				l: label,
				...spec,
				off: () => !!vocalEditor.voice?.singer, // The singer's own voice stays as it is.
				get: () => vocalEditor.voice?.[key] ?? 0,
				set: (value, done) => {
					vocalEditor.voice = { ...vocalEditor.voice, [key]: value };
					if (done) saveVocalEdit();
				},
			});
		const percentText = (value) => Math.round(value * 100) + "%";
		this.knobs = [
			noteKnob("force", "強さ", { min: 0, max: 2, st: 0.01, def: 1, mid: 1, f: percentText, raw: false }),
			noteKnob("depth", "ビブラート", {
				min: 0,
				max: 150,
				st: 1,
				def: 0,
				f: (value) => (value ? value + " セント" : "なし"),
				usual: (note) => (note && note.len * secondsPerBeat() > 0.34 ? 28 : 0),
			}),
			noteKnob("rate", "ゆれの速さ", { min: 3, max: 9, st: 0.1, def: 5.4, f: (value) => value + " Hz" }),
			noteKnob("after", "ゆれ始め", { min: 0, max: 1.5, st: 0.01, def: 0.18, f: (value) => value + " 秒後" }),
			noteKnob("glide", "音のつなぎ", {
				min: 0,
				max: 0.4,
				st: 0.005,
				def: 0.045,
				f: (value) => Math.round(value * 1000) + " ms",
			}),
			voiceKnob("breath", "息", { min: 0, max: 1, st: 0.01, def: 0, f: percentText, raw: false }),
			voiceKnob("body", "声の太さ", {
				min: -5,
				max: 5,
				st: 0.1,
				def: 0,
				mid: 0,
				f: (value) => (value ? (value < 0 ? "太く " : "細く ") + Math.abs(value) : "もと"),
			}),
		];
		this.which = el("b");
		this.whichWord = el("span", { className: "lb" });
		const dials = this.knobs.map(({ dial }) => dial);
		dials[5].classList.add("vov");
		return [el("div", { className: "voi" }, el("div", { className: "vow" }, this.which, this.whichWord), ...dials)];
	},

	render(editor) {
		const { notes, chosen } = editor;
		const only = chosen.size === 1 ? notes[Math.min(...chosen)] : null;
		this.which.textContent = only
			? "選んだ音符"
			: chosen.size
				? `${chosen.size} 個の音符`
				: `すべての音符（${notes.length}）`;
		this.whichWord.textContent = only ? `${only.word || "ー"} · ${pitchName(only.midi)}` : "右の2つは声全体";
		this.deleteButton.disabled = !chosen.size;
		this.typeButton.disabled = !notes.length;
		const unsung = notes.length > 0 && notes.every((note) => ["ら", "ー", "", undefined].includes(note.word));
		this.typeButton.classList.toggle("hot", unsung);
		this.typeButton.classList.toggle("on", unsung);
		if (!editor.turned) for (const { refresh } of this.knobs) refresh();
	},

	draw(pen, view, editor) {
		const start = vocalStart(view.clip);
		const spb = secondsPerBeat();
		const notes = editor.notes;
		notes.forEach((note, i) => {
			const from = vocalX(start + note.at);
			const span = note.len * editor.zoom;
			if (from + span < VOCAL_KEYS_WIDTH || from > view.width) return;
			const chosen = editor.chosen.has(i);
			const y = vocalY(note.midi + 0.5);
			const held = !note.word || note.word === "ー";
			const strength = 0.35 + 0.4 * Math.min(1.4, note.force ?? 1);
			pen.fillStyle = `rgb(${held ? "110 190 200" : "134 240 168"} / ${chosen ? Math.min(1, strength + 0.2) : strength})`;
			roundedRect(pen, from + 0.5, y + 1, span - 1.5, editor.rowHeight - 3, 4);
			pen.fill();
			if (chosen) {
				pen.strokeStyle = "#fff";
				pen.lineWidth = 1.5;
				pen.stroke();
			}
		});
		// The pitch it is sung at, with its slides and vibrato.
		pen.strokeStyle = "#ffffffd0";
		pen.lineWidth = 1.5;
		for (const [i, note] of notes.entries()) {
			const before = notes[i - 1];
			const until = Math.min(note.at + note.len, notes[i + 1]?.at ?? Infinity);
			const joined = before && note.at - before.at - before.len < 0.03;
			const shape = { ...note, hz: noteFrequency(note.midi) };
			for (const key of ["glide", "depth", "rate", "after"]) if (shape[key] == null) delete shape[key];
			const length = (until - note.at) * spb;
			const from = vocalX(start + note.at);
			const to = vocalX(start + until);
			if (to < VOCAL_KEYS_WIDTH || from > view.width) continue;
			pen.beginPath();
			for (let x = from; x <= to; x += 2) {
				const since = ((x - from) / editor.zoom) * spb;
				const bend = sungBend(shape, since, length, joined ? noteFrequency(before.midi) : 0);
				pen.lineTo(x, vocalY(note.midi + bend));
			}
			pen.stroke();
		}
		// The words lie over the line, on a rim of the note's color.
		pen.font = `600 ${clamp(editor.rowHeight * 0.62, 11, 15)}px ${VOCAL_FONT}`;
		pen.lineJoin = "round";
		for (const note of notes) {
			const from = vocalX(start + note.at);
			const span = note.len * editor.zoom;
			if (from + span < VOCAL_KEYS_WIDTH || from > view.width) continue;
			const y = vocalY(note.midi + 0.5) + editor.rowHeight * 0.68;
			const word = note.word || "ー";
			pen.save();
			pen.beginPath();
			pen.rect(from, y - editor.rowHeight, span - 2, editor.rowHeight * 1.4);
			pen.clip();
			pen.strokeStyle = word === "ー" ? "#6ebec8" : "#86f0a8";
			pen.lineWidth = 4;
			pen.strokeText(word, from + (span > 34 ? 9 : 4), y);
			pen.fillStyle = "#08140c";
			pen.fillText(word, from + (span > 34 ? 9 : 4), y);
			pen.restore();
		}
	},

	cursor(editor, point) {
		const hit = sungNoteAt(editor, point);
		return !hit ? "crosshair" : hit.edge ? "ew-resize" : "grab";
	},

	down(editor, point, event) {
		closeSungInput();
		const hit = sungNoteAt(editor, point, event.pointerType === "touch" ? 14 : 7);
		const again = performance.now() - (editor.lastTap?.time ?? 0) < 350 && editor.lastTap.i === hit?.i;
		editor.lastTap = { time: performance.now(), i: hit?.i };
		if (hit && again) {
			event.preventDefault();
			setTimeout(() => vocalEditor === editor && typeOnSungNote(hit.i));
			return;
		}
		const was = editor.notes;
		if (!hit) {
			const at = Math.max(0, snapSung(point.beat - vocalStart(), true));
			const midi = clamp(Math.round(point.midi), 36, 96);
			const note = { at, len: +(editor.grid ?? 0.25), midi, word: "ら" };
			editor.notes = [...was, note];
			editor.chosen = new Set([was.length]);
			editor.drag = { kind: "to", i: was.length, x: point.x, y: point.y, was, from: editor.notes, moved: true };
			hearSungPitch(midi);
			return;
		}
		if (event.shiftKey) {
			if (!editor.chosen.delete(hit.i)) editor.chosen.add(hit.i);
		} else if (!editor.chosen.has(hit.i)) editor.chosen = new Set([hit.i]);
		editor.drag = {
			kind: hit.edge || "body",
			i: hit.i,
			x: point.x,
			y: point.y,
			was,
			from: was,
			adds: event.shiftKey,
		};
		if (!hit.edge) hearSungPitch(was[hit.i].midi);
		renderVocalEditor();
	},

	move(editor, point) {
		const { drag } = editor;
		if (!drag.moved && Math.hypot(point.x - drag.x, point.y - drag.y) < 4) return;
		drag.moved = true;
		const note = drag.from[drag.i];
		if (drag.kind === "to") {
			const end = snapSung(point.beat - vocalStart());
			const len = Math.max(+(editor.grid ?? 0.25), end - note.at);
			editor.notes = drag.from.map((one, i) => (i === drag.i ? { ...one, len: +len.toFixed(4) } : one));
			return;
		}
		const byBeat = snapSung(note.at + (point.x - drag.x) / editor.zoom) - note.at;
		const byPitch = Math.round((drag.y - point.y) / editor.rowHeight);
		const before = editor.notes[drag.i].midi;
		editor.notes = moveSungNotes(drag.from, editor.chosen, byBeat, byPitch);
		if (editor.notes[drag.i].midi !== before) hearSungPitch(editor.notes[drag.i].midi);
	},

	up(editor, drag) {
		if (!drag.moved) {
			if (!drag.adds) editor.chosen = new Set([drag.i]);
			renderVocalEditor();
			return;
		}
		setSungNotes(editor, editor.notes);
		saveVocalEdit(editor);
	},

	key(editor, event) {
		if (event.code === "Enter" && event.target.tagName !== "BUTTON") {
			if (editor.notes.length) typeOnSungNote(editor.chosen.size ? Math.min(...editor.chosen) : 0);
			return true;
		}
		if (event.code === "Delete" || event.code === "Backspace") {
			deleteSungNotes(editor);
			return true;
		}
		const up = { ArrowUp: 1, ArrowDown: -1 }[event.code];
		const along = { ArrowRight: 1, ArrowLeft: -1 }[event.code];
		if ((!up && !along) || !editor.chosen.size) return false;
		const beats = (along || 0) * +(editor.grid ?? 0.25);
		const semitones = (up || 0) * (event.shiftKey ? 12 : 1);
		const moved = moveSungNotes(editor.notes, editor.chosen, beats, semitones);
		setSungNotes(editor, moved);
		if (up) hearSungPitch(editor.notes[Math.min(...editor.chosen)].midi);
		saveVocalEdit(editor);
		return true;
	},
};

function deleteSungNotes(editor) {
	if (!editor.chosen.size) return;
	editor.notes = editor.notes.filter((_, i) => !editor.chosen.has(i));
	editor.chosen.clear();
	saveVocalEdit(editor);
}
