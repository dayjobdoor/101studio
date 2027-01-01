// The vocal editor's mode for a recording: its notes as blobs that can be moved, bent, cut and joined.

const VOICE_EDGE_MIN = 0.05;

/** A note's edited place in the recording, in seconds. */
const voiceNoteStart = (note) => note.at ?? note.a;
const voiceNoteEnd = (note) => note.to ?? note.b;

// What the clip adds to a note's pitch: its own transposition, and the project's A.
const voiceLift = (clip) => (clip.src.pit || 0) - 12 * Math.log2((project.a4 || 440) / 440);

const withoutDefaults = (note) => {
	const { a, b, m, s, at, to, d, v, g, f } = note;
	const kept = { a, b, m };
	if (s) kept.s = +s.toFixed(3);
	if (at != null && Math.abs(at - a) > 0.0005) kept.at = +at.toFixed(3);
	if (to != null && Math.abs(to - b) > 0.0005) kept.to = +to.toFixed(3);
	if (d != null && d !== 1) kept.d = d;
	if (v != null && v !== 1) kept.v = v;
	if (g) kept.g = g;
	if (f) kept.f = f;
	return kept;
};

// Moves one edge of a note. A note beside it gives way, and one that touches it stays joined.
function moveVoiceEdge(notes, i, edge, time, length) {
	const out = [...notes];
	const note = notes[i];
	const beside = notes[edge === "to" ? i + 1 : i - 1];
	let wanted;
	if (edge === "to") {
		const limit = beside ? voiceNoteEnd(beside) - VOICE_EDGE_MIN : length;
		wanted = clamp(time, voiceNoteStart(note) + VOICE_EDGE_MIN, limit);
		if (beside && (voiceNoteStart(beside) < wanted || voiceNoteStart(beside) - voiceNoteEnd(note) < 0.012))
			out[i + 1] = { ...beside, at: wanted };
	} else {
		const limit = beside ? voiceNoteStart(beside) + VOICE_EDGE_MIN : 0;
		wanted = clamp(time, limit, voiceNoteEnd(note) - VOICE_EDGE_MIN);
		if (beside && (voiceNoteEnd(beside) > wanted || voiceNoteStart(note) - voiceNoteEnd(beside) < 0.012))
			out[i - 1] = { ...beside, to: wanted };
	}
	out[i] = { ...note, [edge]: wanted };
	return out;
}

function moveVoiceNote(notes, i, seconds, length) {
	const note = notes[i];
	const least = notes[i - 1] ? voiceNoteStart(notes[i - 1]) + VOICE_EDGE_MIN : 0;
	const most = notes[i + 1] ? voiceNoteEnd(notes[i + 1]) - VOICE_EDGE_MIN : length;
	const by = clamp(seconds, least - voiceNoteStart(note), most - voiceNoteEnd(note));
	const [at, to] = [voiceNoteStart(note) + by, voiceNoteEnd(note) + by];
	const edges = by < 0 ? ["at", "to"] : ["to", "at"];
	return edges.reduce((moved, edge) => moveVoiceEdge(moved, i, edge, edge === "at" ? at : to, length), notes);
}

function splitVoiceNote(notes, i, time, track, sampleRate) {
	const note = notes[i];
	const [start, end] = [voiceNoteStart(note), voiceNoteEnd(note)];
	if (time - start < VOICE_EDGE_MIN || end - time < VOICE_EDGE_MIN) return notes;
	const cut = +(note.a + ((time - start) / (end - start)) * (note.b - note.a)).toFixed(3);
	const pitchBetween = (from, to) => {
		const pitches = Array.from(
			track.m.slice(Math.round((from * sampleRate) / track.hop), Math.round((to * sampleRate) / track.hop)),
		).filter(Boolean);
		return pitches.length ? +averageOf(pitches).toFixed(3) : note.m;
	};
	return [
		...notes.slice(0, i),
		{ ...note, b: cut, at: start, to: time, m: pitchBetween(note.a, cut) },
		{ ...note, a: cut, at: time, to: end, m: pitchBetween(cut, note.b) },
		...notes.slice(i + 1),
	];
}

/** Joins the chosen notes, or the one chosen note with the next. */
function joinVoiceNotes(notes, chosen) {
	const order = [...chosen].sort((x, y) => x - y);
	const first = order[0];
	const last = order.length > 1 ? order.at(-1) : first + 1;
	if (first == null || !notes[last]) return notes;
	const joined = notes.slice(first, last + 1);
	const seconds = joined.map((note) => note.b - note.a);
	const middle = joined.reduce((sum, note, i) => sum + note.m * seconds[i], 0) / seconds.reduce((x, y) => x + y, 0);
	const whole = {
		...notes[first],
		b: notes[last].b,
		m: +middle.toFixed(3),
		at: voiceNoteStart(notes[first]),
		to: voiceNoteEnd(notes[last]),
	};
	return [...notes.slice(0, first), whole, ...notes.slice(last + 1)];
}

// Turns the clip's pitch correction or harmony into edits of its notes, so that the editor shows what is heard.
function notesWithTuning(notes, tuning, lift) {
	if (!tuning) return notes;
	const { scale, amt = 1, ms = 40, step = 0, oct = 0 } = tuning;
	const allowed = new Set(scale?.length ? scale : SCALES.chrom[1]);
	const degrees = [...allowed].sort((x, y) => x - y);
	return notes.map((note) => {
		const sung = note.m + (note.s || 0) + lift;
		const held = snapToScale(sung, allowed);
		const degree = degrees.indexOf(mod(held, 12)) + step;
		const stepped =
			held - mod(held, 12) + degrees[mod(degree, degrees.length)] + 12 * Math.floor(degree / degrees.length);
		return {
			...note,
			s: (note.s || 0) + (held - sung) * amt + stepped - held + oct * 12,
			d: +((note.d ?? 1) * (1 - amt * clamp(1 - ms / 400, 0, 1))).toFixed(2),
			v: +((note.v ?? 1) * (1 - amt * clamp(1 - ms / 60, 0, 0.9))).toFixed(2),
		};
	});
}

const voiceCurves = new WeakMap();

function curveOfVoiceNote(editor, note) {
	let curve = voiceCurves.get(note);
	if (!curve) {
		curve = voiceNoteCurve(editor.found, editor.sampleRate, note);
		voiceCurves.set(note, curve);
	}
	return curve;
}

// Sounds the start of one note as it is edited now.
function hearVoiceNote(editor, note) {
	if (daw.playing || !editor.buffer) return;
	ensureAudio();
	const { sampleRate, found, buffer } = editor;
	const first = Math.max(0, Math.round((note.a * sampleRate) / found.hop));
	const seconds = Math.min(note.b - note.a, 0.45);
	const frames = Math.ceil((seconds * sampleRate) / found.hop);
	const samples = buffer.getChannelData(0).slice(first * found.hop, (first + frames) * found.hop);
	const [sound] = renderVoiceNotes(
		[samples],
		sampleRate,
		{ m: found.m.slice(first, first + frames), hop: found.hop },
		[{ ...note, a: 0, b: seconds, at: undefined, to: undefined, g: 0 }],
	);
	const fade = Math.min(sound.length, Math.round(sampleRate * 0.03));
	for (let i = 0; i < fade; i++) sound[sound.length - 1 - i] *= i / fade;
	try {
		editor.sounding?.stop();
	} catch {}
	const source = (editor.sounding = audioCtx.createBufferSource());
	source.buffer = createBuffer([sound]);
	source.connect(masterGain);
	source.start();
}

vocalModes.tune = {
	wait: "声の音を調べています…",
	help: "音を上下に引くと高さが、左右や端を引くと時間が変わります。Shift で音階から外せます。何もない所を押すと、そこから再生します。",

	async load(editor, clip) {
		const plain = plainVoiceSource(clip.src);
		const { buffer } = await ensureSource(plain);
		const found = await voiceNotesOf(plain);
		editor.buffer = buffer;
		editor.sampleRate = buffer.sampleRate;
		editor.found = found;
		editor.loudest = Math.max(1e-4, ...found.notes.map((note) => levelAt(editor, (note.a + note.b) / 2)));
		let notes = clip.src.ve ? voiceNotesNow(clip.src) : found.notes;
		// Where another take was chosen since, its notes join in.
		const isNew = (note) => !notes.some((kept) => kept.a < note.b - 0.02 && kept.b > note.a + 0.02);
		if (clip.src.ve && clip.src.t === "takes")
			notes = [...notes, ...found.notes.filter(isNew)].sort((x, y) => x.a - y.a);
		editor.notes = notesWithTuning(notes, clip.src.tn, voiceLift(clip));
		editor.chosen = new Set([...editor.chosen].filter((i) => i < editor.notes.length));
		if (!project.vkey) await commit({ vkey: guessKey() || keyOfVoice(found.notes) }, false);
		if (!editor.notes.length) throw new Error("声の高さが見つかりません。伴奏のない声の録音で使ってください。");
	},

	save(editor, clip) {
		const { tn: _, ve: __, ...src } = deepCopy(clip.src);
		const notes = editor.notes.map(withoutDefaults);
		if (JSON.stringify(notes) !== JSON.stringify(editor.found.notes.map(withoutDefaults)))
			src.ve = { notes, ...(dependsOnTuning(src) ? { bpm: projectBpm() } : {}) };
		return { src };
	},

	pitchOf: (i) => shownPitch(vocalEditor.notes[i]),

	tools() {
		const toolButton = (tool, label, title) =>
			el("button", {
				textContent: label,
				title,
				onclick: () => {
					vocalEditor.tool = tool;
					renderVocalEditor();
				},
			});
		this.moveTool = toolButton("", "動かす", "音を選んで動かす");
		this.cutTool = toolButton("cut", "分ける", "押した所で音を2つに分ける。ダブルクリックでも分けられます");
		this.joinButton = el("button", {
			textContent: "つなぐ",
			title: "選んだ音を1つにする。1つだけ選んだときは、次の音とつなぐ",
			onclick: () => {
				const { notes, chosen } = vocalEditor;
				const first = Math.min(...chosen);
				vocalEditor.notes = joinVoiceNotes(notes, chosen);
				vocalEditor.chosen = new Set([first]);
				saveVocalEdit();
			},
		});
		this.tuneButton = el("button", {
			className: "on hot",
			textContent: "音程をそろえる",
			title: "選んだ音（選んでいなければ全部）を、いちばん近い音階の音へ",
			onclick: () => {
				editChosenVoices((note) => ({ ...note, s: snapToScale(shownPitch(note)) - note.m - editorLift() }));
				showToast("音程を音階にそろえました。");
			},
		});
		return [
			this.tuneButton,
			vocalKeyControls(),
			el("div", { className: "seg" }, this.moveTool, this.cutTool),
			this.joinButton,
			vocalZoomButtons(),
		];
	},

	panel() {
		const first = () => vocalEditor.notes[Math.min(...chosenVoices())];
		const share = (value) => Math.round(value * 100) + "%";
		const knob = (key, label, spec) =>
			vocalKnob({
				l: label,
				...spec,
				off: () => !first(),
				get: () => first()?.[key] ?? spec.def,
				set: (value, done) => turnVoiceKnob(done, (note) => ({ ...note, [key]: value })),
			});
		this.knobs = [
			vocalKnob({
				l: "高さ",
				min: -12,
				max: 12,
				st: 0.01,
				def: 0,
				mid: 0,
				f: (value) => signed(+value.toFixed(2)) + " 半音",
				off: () => !first(),
				get: () => clamp(first()?.s ?? 0, -12, 12),
				set: (value, done) => {
					const before = vocalEditor.turned?.[Math.min(...chosenVoices())] ?? first();
					const by = value - (before.s || 0);
					turnVoiceKnob(done, (note) => ({ ...note, s: (note.s || 0) + by }));
				},
			}),
			knob("d", "ゆらぎ", { min: 0, max: 2, st: 0.01, def: 1, mid: 1, f: share, raw: false }),
			knob("v", "ビブラート", { min: 0, max: 3, st: 0.01, def: 1, mid: 1, f: share, raw: false }),
			knob("g", "音量", { min: -40, max: 12, st: 0.1, def: 0, mid: 0, f: formatDb }),
			knob("f", "声の太さ", {
				min: -5,
				max: 5,
				st: 0.1,
				def: 0,
				mid: 0,
				f: (value) => (value ? (value < 0 ? "太く " : "細く ") + Math.abs(value) : "もと"),
			}),
		];
		this.which = el("b");
		this.whichPitch = el("span", { className: "lb" });
		this.resetButton = el("button", {
			textContent: "もとに戻す",
			title: "選んだ音（選んでいなければ全部）の編集を消す",
			onclick: () => {
				if (chosenVoices().length === vocalEditor.notes.length) {
					vocalEditor.notes = vocalEditor.found.notes;
					vocalEditor.chosen.clear();
					saveVocalEdit();
				} else editChosenVoices(({ a, b, m }) => ({ a, b, m }));
			},
		});
		return [
			el(
				"div",
				{ className: "voi" },
				el("div", { className: "vow" }, this.which, this.whichPitch, this.resetButton),
				...this.knobs.map(({ dial }) => dial),
			),
		];
	},

	render(editor, clip) {
		setPressed(this.moveTool, !editor.tool);
		setPressed(this.cutTool, editor.tool === "cut");
		const { notes, chosen } = editor;
		this.joinButton.disabled = !chosen.size || (chosen.size === 1 && !notes[Math.min(...chosen) + 1]);
		const scale = vocalScale();
		const away = notes.filter((note) => {
			const pitch = shownPitch(note, clip);
			return Math.abs(pitch - snapToScale(pitch, scale)) > 0.1;
		}).length;
		this.tuneButton.disabled = !notes.length;
		this.tuneButton.classList.toggle("hot", away > 0);
		this.tuneButton.classList.toggle("on", away > 0);
		const only = chosen.size === 1 ? notes[Math.min(...chosen)] : null;
		this.which.textContent = only
			? "選んだ音"
			: chosen.size
				? `${chosen.size} 個の音`
				: `すべての音（${notes.length}）`;
		this.whichPitch.textContent = only
			? `${pitchName(shownPitch(only, clip))} ${signed(Math.round((shownPitch(only, clip) - Math.round(shownPitch(only, clip))) * 100))} セント`
			: notes.length
				? `音階から外れた音: ${away}`
				: "";
		this.resetButton.disabled = !notes.some(isVoiceNoteEdited) && !clip.src.ve;
		if (!editor.turned) for (const { refresh } of this.knobs) refresh();
	},

	draw(pen, view, editor) {
		const spb = secondsPerBeat();
		const start = vocalStart(view.clip);
		const lift = voiceLift(view.clip);
		const scale = vocalScale();
		const xAt = (seconds) => vocalX(start + seconds / spb);
		editor.notes.forEach((note, i) => {
			const [from, to] = [xAt(voiceNoteStart(note)), xAt(voiceNoteEnd(note))];
			if (to < VOCAL_KEYS_WIDTH || from > view.width) return;
			const chosen = editor.chosen.has(i);
			const pitch = shownPitch(note, view.clip);
			const away = Math.abs(pitch - snapToScale(pitch, scale));
			const color = away < 0.12 ? "134 240 168" : away < 0.3 ? "232 210 110" : "255 150 110";
			const middle = vocalY(pitch);
			const span = to - from;
			const thickness = (x) => {
				const level = levelAt(editor, note.a + (x / span) * (note.b - note.a)) / editor.loudest;
				return editor.rowHeight * (0.14 + 0.5 * Math.min(1, level) ** 0.7) * 10 ** ((note.g || 0) / 40);
			};
			const pixel = Math.max(1, span / 400);
			pen.beginPath();
			for (let x = 0; x <= span; x += pixel) pen.lineTo(from + x, middle - thickness(x));
			for (let x = span; x >= 0; x -= pixel) pen.lineTo(from + x, middle + thickness(x));
			pen.closePath();
			pen.fillStyle = `rgb(${color} / ${chosen ? 0.75 : 0.42})`;
			pen.fill();
			pen.strokeStyle = chosen ? "#fff" : `rgb(${color} / .9)`;
			pen.lineWidth = chosen ? 1.5 : 1;
			pen.stroke();
			if (isVoiceNoteEdited(note)) {
				// Where it was sung.
				pen.fillStyle = "#ffffff30";
				pen.fillRect(xAt(note.a), vocalY(note.m + lift) - 0.5, (note.b - note.a) * (editor.zoom / spb), 1);
			}
			const { raw, now } = curveOfVoiceNote(editor, note);
			const line = (curve, style, lineWidth) => {
				pen.strokeStyle = style;
				pen.lineWidth = lineWidth;
				pen.beginPath();
				const skip = Math.max(1, Math.floor(curve.length / span / 1.5));
				for (let k = 0; k < curve.length; k += skip)
					pen.lineTo(from + (k / Math.max(1, curve.length - 1)) * span, vocalY(curve[k] + lift));
				pen.stroke();
			};
			if (chosen && isVoiceNoteEdited(note)) line(raw, "#ffffff40", 1);
			line(now, chosen ? "#fff" : "#f4f6f8c0", 1.5);
			if (span > 34 && editor.rowHeight >= 15) {
				pen.fillStyle = "#cfd5dc";
				pen.font = "600 10px " + VOCAL_FONT;
				pen.fillText(pitchName(pitch), from + 1, middle - editor.rowHeight * 0.75);
			}
		});
		const { drag } = editor;
		if (drag?.kind === "box") {
			pen.fillStyle = "#ffffff14";
			pen.strokeStyle = "#ffffff80";
			pen.lineWidth = 1;
			pen.fillRect(drag.x, drag.y, drag.toX - drag.x, drag.toY - drag.y);
			pen.strokeRect(drag.x, drag.y, drag.toX - drag.x, drag.toY - drag.y);
		}
	},

	cursor(editor, point) {
		const hit = voiceNoteAt(editor, point);
		if (!hit) return "default";
		return editor.tool === "cut" ? "col-resize" : hit.edge ? "ew-resize" : "grab";
	},

	down(editor, point, event) {
		const hit = voiceNoteAt(editor, point, event.pointerType === "touch" ? 12 : 7);
		if (!hit) {
			// A finger moves the view, a mouse draws a frame around notes.
			if (event.pointerType === "touch") startVocalPan(editor, point);
			else
				editor.drag = {
					kind: "box",
					x: point.x,
					y: point.y,
					toX: point.x,
					toY: point.y,
					kept: event.shiftKey ? [...editor.chosen] : [],
				};
			return;
		}
		const again = performance.now() - (editor.lastTap?.time ?? 0) < 350 && editor.lastTap.i === hit.i;
		editor.lastTap = { time: performance.now(), i: hit.i };
		if (editor.tool === "cut" || again) {
			const cut = splitVoiceNote(editor.notes, hit.i, voiceSecondsAt(point.beat), editor.found, editor.sampleRate);
			editor.lastTap = null;
			if (cut !== editor.notes) {
				editor.notes = cut;
				editor.chosen = new Set([hit.i + 1]);
				saveVocalEdit();
			}
			return;
		}
		if (event.shiftKey && !hit.edge) {
			if (!editor.chosen.delete(hit.i)) editor.chosen.add(hit.i);
		} else if (!editor.chosen.has(hit.i)) editor.chosen = new Set([hit.i]);
		editor.drag = {
			kind: hit.edge || "undecided",
			i: hit.i,
			x: point.x,
			y: point.y,
			was: editor.notes,
			adds: event.shiftKey,
		};
		renderVocalEditor();
	},

	move(editor, point, event) {
		const { drag } = editor;
		if (drag.kind === "box") {
			[drag.toX, drag.toY] = [point.x, point.y];
			const [left, right] = [Math.min(drag.x, point.x), Math.max(drag.x, point.x)];
			const [top, bottom] = [Math.min(drag.y, point.y), Math.max(drag.y, point.y)];
			editor.chosen = new Set(drag.kept);
			editor.notes.forEach((note, i) => {
				const y = vocalY(shownPitch(note));
				if (vocalX(voiceBeatOf(voiceNoteEnd(note))) > left && vocalX(voiceBeatOf(voiceNoteStart(note))) < right)
					if (y > top - editor.rowHeight / 2 && y < bottom + editor.rowHeight / 2) editor.chosen.add(i);
			});
			return;
		}
		const [dx, dy] = [point.x - drag.x, point.y - drag.y];
		if (drag.kind === "undecided") {
			if (Math.hypot(dx, dy) < 4) return;
			drag.kind = Math.abs(dy) >= Math.abs(dx) ? "pitch" : "time";
		}
		const length = editor.buffer.duration;
		const seconds = (dx / editor.zoom) * secondsPerBeat();
		if (drag.kind === "pitch") {
			const by = -dy / editor.rowHeight;
			const before = editor.notes[drag.i];
			editor.notes = drag.was.map((note, i) => {
				if (!editor.chosen.has(i)) return note;
				const pitch = shownPitch(note) + by;
				return { ...note, s: (event.shiftKey ? pitch : snapToScale(pitch)) - note.m - editorLift() };
			});
			const after = editor.notes[drag.i];
			if (Math.abs((after.s || 0) - (before.s || 0)) > 0.4) hearVoiceNote(editor, after);
		} else if (drag.kind === "time") editor.notes = moveVoiceNote(drag.was, drag.i, seconds, length);
		else {
			const note = drag.was[drag.i];
			const time = (drag.kind === "to" ? voiceNoteEnd(note) : voiceNoteStart(note)) + seconds;
			editor.notes = moveVoiceEdge(drag.was, drag.i, drag.kind, time, length);
		}
		drag.moved = true;
	},

	up(editor, drag, point) {
		if (drag.kind === "box") {
			if (Math.hypot(drag.toX - drag.x, drag.toY - drag.y) < 4) {
				editor.chosen.clear();
				moveVocalPlayhead(point.beat);
			}
			renderVocalEditor();
			return;
		}
		if (drag.moved) saveVocalEdit(editor);
		else {
			if (!drag.adds) editor.chosen = new Set([drag.i]);
			hearVoiceNote(editor, editor.notes[drag.i]);
			renderVocalEditor();
		}
	},

	key(editor, event) {
		const up = { ArrowUp: 1, ArrowDown: -1 }[event.code];
		if (!up || !editor.chosen.size) return false;
		const scale = vocalScale();
		editChosenVoices((note) => {
			if (event.shiftKey) return { ...note, s: (note.s || 0) + up * 0.1 };
			let next = Math.round(shownPitch(note)) + up;
			while (!scale.has(mod(next, 12))) next += up;
			return { ...note, s: next - note.m - editorLift() };
		});
		hearVoiceNote(editor, editor.notes[Math.min(...editor.chosen)]);
		return true;
	},
};

const editorLift = () => voiceLift(vocalClip());
const shownPitch = (note, clip = vocalClip()) => note.m + (note.s || 0) + voiceLift(clip);
const voiceBeatOf = (seconds) => vocalStart() + seconds / secondsPerBeat();
const voiceSecondsAt = (beat) => (beat - vocalStart()) * secondsPerBeat();
const levelAt = (editor, seconds) =>
	editor.found.levels[
		clamp(Math.round((seconds * editor.sampleRate) / editor.found.hop), 0, editor.found.levels.length - 1)
	] || 0;

function voiceNoteAt(editor, point, margin = 7) {
	for (const [i, note] of editor.notes.entries()) {
		const from = vocalX(voiceBeatOf(voiceNoteStart(note)));
		const to = vocalX(voiceBeatOf(voiceNoteEnd(note)));
		if (Math.abs(point.y - vocalY(shownPitch(note))) > Math.max(11, editor.rowHeight * 0.75)) continue;
		if (point.x < from - 3 || point.x > to + 3) continue;
		const reach = Math.min(margin, (to - from) / 4);
		return { i, edge: point.x < from + reach ? "at" : point.x > to - reach ? "to" : null };
	}
	return null;
}

/** The notes a button or knob changes: the chosen ones, or all. */
const chosenVoices = () => (vocalEditor.chosen.size ? [...vocalEditor.chosen] : [...vocalEditor.notes.keys()]);

function editChosenVoices(change) {
	const which = new Set(chosenVoices());
	vocalEditor.notes = vocalEditor.notes.map((note, i) => (which.has(i) ? change(note) : note));
	saveVocalEdit();
}

// While a knob turns, its change is counted from the notes as they were.
function turnVoiceKnob(done, change) {
	const which = new Set(chosenVoices());
	vocalEditor.turned ??= vocalEditor.notes;
	vocalEditor.notes = vocalEditor.turned.map((note, i) => (which.has(i) ? change(note) : note));
	vocalEditor.redraw = true;
	if (!done) return;
	vocalEditor.turned = null;
	saveVocalEdit();
}

// The key whose scale the sung notes fit best.
function keyOfVoice(notes) {
	let best = { key: 0, mode: "major" };
	let bestScore = -1;
	for (let key = 0; key < 12; key++)
		for (const mode of ["major", "minor"]) {
			const pitches = scalePitches({ key, mode });
			let score = 0;
			for (const note of notes) {
				const place = pitches.indexOf(mod(Math.round(note.m), 12));
				if (place >= 0) score += (note.b - note.a) * (place === 0 ? 1.5 : place === 4 ? 1.15 : 1);
			}
			if (score > bestScore) {
				bestScore = score;
				best = { key, mode };
			}
		}
	return best;
}
