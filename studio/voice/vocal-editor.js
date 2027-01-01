// The vocal editor: one window over the DAW for a voice clip. Its three modes share the time axis, the transport and the
// piano grid: `vocalModes.tune` (a recording's notes), `vocalModes.sing` (a sung melody) and `vocalModes.takes` (a comp).

const vocalCanvas = $("voC");
const vocalModes = {};
const VOCAL_KEYS_WIDTH = 38;
const VOCAL_RULER_HEIGHT = 24;

// { id, mode, notes, chosen: Set of note indexes, zoom (px per beat), scroll (beat), top (highest pitch shown), drag, ... }
let vocalEditor = null;

const vocalClip = (editor = vocalEditor) => (editor ? project["clip:" + editor.id] : null);
const vocalMode = () => vocalModes[vocalEditor.mode];
const vocalStart = (clip = vocalClip()) => clip.at - (clip.off || 0);
const vocalScale = () => new Set(scalePitches(vocalKey()));

/** Whether the vocal editor can open for a clip, and what its button says. */
function vocalEditorLabel(clip) {
	if (!clip) return "";
	if (clip.src.t === "takes") return "テイクと音程";
	if (clip.src.t === "sing") return "歌を編集";
	if (clip.src.t === "notes") return "歌わせる";
	return clip.src.t === "file" && !clip.src.warp && !clip.src.beats && !clip.src.stem ? "声を編集" : "";
}

/** The words are read before a melody sings, which takes a moment: a second press makes no second voice. */
let sungClipUnderway = false;

async function openVocalEditor(id = daw.sel, mode = null) {
	let clip = project["clip:" + id];
	if (!clip) return;
	if (clip.src.t === "notes") {
		if (sungClipUnderway) return;
		sungClipUnderway = true;
		id = await createSungClip(id).finally(() => (sungClipUnderway = false));
		if (!id) return;
		clip = project["clip:" + id];
	}
	closeFinePanel();
	const before = { loop: daw.loop, lr: daw.lr };
	vocalEditor = {
		id,
		mode: mode ?? (clip.src.t === "sing" ? "sing" : clip.src.t === "takes" ? "takes" : "tune"),
		notes: [],
		chosen: new Set(),
		before,
		waiting: [],
		undoFloor: undoStack.at(-1),
	};
	daw.sel = id;
	daw.trk = clip.trk;
	if (daw.pos < clip.at || daw.pos >= clip.at + clip.len) daw.pos = clip.at;
	if (!$("vocal").open) $("vocal").showModal();
	vocalCanvas.focus({ focusVisible: false });
	await enterVocalMode();
}

async function enterVocalMode() {
	const editor = vocalEditor;
	editor.notes = [];
	editor.drag = null;
	editor.shownSource = "";
	$("vocal").dataset.mode = editor.mode;
	$("voTools").replaceChildren(...vocalMode().tools());
	$("voPanel").replaceChildren(...vocalMode().panel());
	$("voHelp").textContent = vocalMode().help;
	$("voRows").hidden = editor.mode !== "takes";
	fitVocalTime();
	renderVocalEditor();
	requestAnimationFrame(drawVocalEditor);
	await loadVocalNotes();
}

// Reads the clip into the editor, unless what is shown is what is saved (`again`: also then).
async function loadVocalNotes(again = false) {
	const editor = vocalEditor;
	const clip = vocalClip();
	if (!clip) return;
	const text = JSON.stringify([clip.src, clip.off, dependsOnTuning(clip.src) ? projectBpm() : 0]);
	if (editor.shownSource === text && !again) return;
	const first = !editor.shownSource;
	editor.shownSource = text;
	try {
		if (first) showVocalWait(vocalMode().wait);
		await vocalMode().load(editor, clip);
		if (vocalEditor !== editor) return;
		// Fitted when drawn, once the window has its size.
		if (first) editor.top = null;
		$("voWait").hidden = true;
	} catch (error) {
		if (vocalEditor === editor) showVocalWait("開けませんでした。" + error.message);
	}
	renderVocalEditor();
}

function showVocalWait(text) {
	$("voWait").hidden = !text;
	$("voWait").textContent = text || "";
}

/** Shows the whole clip, or its first bars when it is long. */
function fitVocalTime() {
	const clip = vocalClip();
	const width = Math.max(200, vocalCanvas.clientWidth - VOCAL_KEYS_WIDTH);
	vocalEditor.zoom = clamp((width - 16) / Math.min(clip.len, 32), 14, 260);
	vocalEditor.scroll = clip.at - 6 / vocalEditor.zoom;
}

function fitVocalPitch() {
	const pitches = vocalEditor.notes.map((_, i) => vocalMode().pitchOf?.(i) ?? 60);
	const highest = pitches.length ? Math.max(...pitches) : 67;
	const lowest = pitches.length ? Math.min(...pitches) : 60;
	const height = Math.max(120, vocalCanvas.clientHeight - VOCAL_RULER_HEIGHT);
	vocalEditor.rowHeight = clamp(height / (highest - lowest + 7), 13, 30);
	vocalEditor.top = (highest + lowest) / 2 + height / vocalEditor.rowHeight / 2;
	vocalEditor.redraw = true;
}

const vocalX = (beat) =>
	VOCAL_KEYS_WIDTH * (vocalEditor.mode !== "takes") + (beat - vocalEditor.scroll) * vocalEditor.zoom;
const vocalBeatAt = (x) =>
	vocalEditor.scroll + (x - VOCAL_KEYS_WIDTH * (vocalEditor.mode !== "takes")) / vocalEditor.zoom;
const vocalY = (midi) => VOCAL_RULER_HEIGHT + (vocalEditor.top - midi) * vocalEditor.rowHeight;
const vocalPitchAt = (y) => vocalEditor.top - (y - VOCAL_RULER_HEIGHT) / vocalEditor.rowHeight;

/** The scale's note nearest to `midi`. */
function snapToScale(midi, scale = vocalScale()) {
	let best = Math.round(midi);
	let smallestGap = Infinity;
	for (let candidate = Math.floor(midi) - 6; candidate <= midi + 7; candidate++)
		if (scale.has(mod(candidate, 12)) && Math.abs(candidate - midi) < smallestGap) {
			smallestGap = Math.abs(candidate - midi);
			best = candidate;
		}
	return best;
}

const pitchName = (midi) => PIANO_NOTE_NAMES[mod(Math.round(midi), 12)] + (Math.floor(Math.round(midi) / 12) - 1);

/** What an edit changes, in any of the modes. An edit replaces these and changes nothing within them. */
const vocalState = ({ notes, voice, takes, parts, edits }) => ({ notes, voice, takes, parts, edits });

// Renders an edit, then saves it: the project plays on until the new sound is ready. `editor.waiting` holds the edits that
// are not saved yet, each as the editor was after it. Only the newest of them is rendered, but each becomes a step to undo;
// until then undo takes the newest away (`dropVocalEdit`).
async function saveVocalEdit(editor = vocalEditor) {
	editor.waiting.push(vocalState(editor));
	editor.redraw = true;
	renderVocalEditor();
	if (editor.saving) return;
	editor.saving = true;
	const changesOf = (state) => vocalModes[editor.mode].save({ ...editor, ...state }, vocalClip(editor));
	while (editor.waiting.length && vocalClip(editor)) {
		const newest = editor.waiting.at(-1);
		let problem = null;
		await ensureSource(changesOf(newest).src).catch((error) => (problem = error));
		if (editor.waiting.at(-1) !== newest) continue;
		if (problem) showToast("音にできませんでした。" + explainMacError(problem.message), true);
		for (let state = null; state !== newest && editor.waiting.length && vocalClip(editor); ) {
			state = editor.waiting.shift();
			await commitVocalEdit(editor, changesOf(state));
		}
	}
	editor.saving = false;
	if (vocalEditor !== editor) return;
	// What was undone while this waited is shown now.
	if (!editor.drag) loadVocalNotes();
	renderVocalEditor();
}

async function commitVocalEdit(editor, changes) {
	const clip = vocalClip(editor);
	const old = sourceKey(clip.src);
	const saved = { ...deepCopy(clip), ...changes };
	editor.shownSource = JSON.stringify([saved.src, saved.off, dependsOnTuning(saved.src) ? projectBpm() : 0]);
	await commit({ ["clip:" + editor.id]: saved });
	// A long recording is large: what an edit replaced is not kept.
	if (clip.src.ve && !clips().some((other) => sourceKey(other.src) === old)) builtSources.delete(old);
}

/**
 * Takes back the newest edit that is not saved yet; undo has no step for it. The editor shows the edit before it, or the
 * clip as it is saved.
 */
function dropVocalEdit(editor) {
	editor.waiting.pop();
	editor.turned = null;
	showToast("1つ元に戻しました。");
	const before = editor.waiting.at(-1);
	if (!before) return loadVocalNotes(true);
	Object.assign(editor, before);
	editor.chosen = new Set([...editor.chosen].filter((i) => i < editor.notes.length));
	renderVocalEditor();
}

const canUndoVocal = () =>
	vocalEditor.waiting.length > 0 || (undoStack.length > 0 && undoStack.at(-1) !== vocalEditor.undoFloor);

function renderVocalEditor() {
	const editor = vocalEditor;
	const clip = vocalClip();
	if (!clip || !$("vocal").open) return;
	const track = project["trk:" + clip.trk];
	setButtonIcon($("voPlay"), daw.playing ? "stop" : "play", daw.playing ? "停止" : "再生");
	setPressed($("voPlay"), daw.playing);
	setPressed($("voLoop"), daw.loop);
	setPressed($("voSolo"), track?.solo);
	$("voName").textContent = clip.name;
	$("voAb").hidden = editor.mode !== "tune";
	setPressed($("voAb"), clip.src.ve?.off);
	$("voAb").disabled = !clip.src.ve;
	$("voUndo").disabled = !canUndoVocal();
	$("voRedo").disabled = !redoStack.some(isStepHere);
	$("voModes").hidden = clip.src.t !== "takes";
	for (const button of document.querySelectorAll("[data-vom]")) setPressed(button, button.dataset.vom === editor.mode);
	vocalMode().render?.(editor, clip);
	editor.redraw = true;
}

function toggleVocalPlay() {
	const editor = vocalEditor;
	const clip = vocalClip();
	if (daw.playing) {
		stopDaw();
		// It starts again from the same place, to compare an edit with what it replaced.
		if (editor.playedFrom != null) daw.pos = editor.playedFrom;
		renderVocalEditor();
		return;
	}
	const end = clip.at + clip.len;
	const from = daw.pos >= clip.at - 16 && daw.pos < end ? daw.pos : clip.at;
	editor.playedFrom = from;
	playDaw(from).then(renderVocalEditor);
}

function moveVocalPlayhead(beat) {
	daw.pos = Math.max(0, beat);
	vocalEditor.playedFrom = daw.pos;
	vocalEditor.redraw = true;
	if (daw.playing) playDaw(daw.pos);
}

const VOCAL_FONT = '-apple-system,"Hiragino Sans",sans-serif';

function drawVocalEditor() {
	const editor = vocalEditor;
	if (!editor || !$("vocal").open) return;
	requestAnimationFrame(drawVocalEditor);
	if (editor.playing !== daw.playing) {
		editor.playing = daw.playing;
		renderVocalEditor();
	}
	if (!editor.redraw && !daw.playing) return;
	editor.redraw = false;
	const clip = vocalClip();
	const [pen, width, height, pixelRatio] = fitCanvas(vocalCanvas);
	if (!width || !clip) return;
	pen.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
	const view = { width: width / pixelRatio, height: height / pixelRatio, clip };
	const playhead = dawPosition(outputLag());
	if (daw.playing && !editor.drag && (vocalX(playhead) > view.width * 0.88 || vocalX(playhead) < 0))
		editor.scroll = playhead - 40 / editor.zoom;
	const withKeys = editor.mode !== "takes";
	if (withKeys && editor.top == null && editor.notes.length) fitVocalPitch();
	pen.fillStyle = "#181b1f";
	pen.fillRect(0, 0, view.width, view.height);
	if (withKeys && editor.top != null) drawVocalRows(pen, view);
	const step = editor.zoom >= 90 ? 0.25 : editor.zoom >= 24 ? 1 : 4;
	for (let beat = Math.floor(vocalBeatAt(0) / step) * step; vocalX(beat) < view.width; beat += step) {
		pen.fillStyle = beat % 4 === 0 ? "#ffffff3a" : beat % 1 === 0 ? "#ffffff17" : "#ffffff0a";
		pen.fillRect(Math.round(vocalX(beat)), VOCAL_RULER_HEIGHT, 1, view.height);
	}
	if (editor.top != null || !withKeys) vocalMode().draw(pen, view, editor);
	// What the clip leaves out.
	pen.fillStyle = "#0c0d10a8";
	pen.fillRect(0, VOCAL_RULER_HEIGHT, Math.max(0, vocalX(clip.at)), view.height);
	pen.fillRect(vocalX(clip.at + clip.len), VOCAL_RULER_HEIGHT, view.width, view.height);
	drawVocalRuler(pen, view);
	if (withKeys && editor.top != null) drawVocalKeys(pen, view);
	const playheadX = vocalX(playhead);
	if (playheadX >= (withKeys ? VOCAL_KEYS_WIDTH : 0)) {
		pen.fillStyle = "#fff";
		pen.fillRect(playheadX - 0.5, 0, 1.5, view.height);
		pen.beginPath();
		pen.moveTo(playheadX - 5, 0);
		pen.lineTo(playheadX + 6, 0);
		pen.lineTo(playheadX + 0.5, 8);
		pen.fill();
	}
	pen.setTransform(1, 0, 0, 1, 0, 0);
}

function drawVocalRows(pen, view) {
	const { top, rowHeight } = vocalEditor;
	const scale = vocalScale();
	const tonic = vocalKey().key;
	for (let midi = Math.ceil(top); vocalY(midi - 0.5) > 0 && midi > top - view.height / rowHeight - 2; midi--) {
		const y = vocalY(midi + 0.5);
		pen.fillStyle = !scale.has(mod(midi, 12)) ? "#16181c" : mod(midi, 12) === tonic ? "#2b3038" : "#22262c";
		pen.fillRect(0, y, view.width, rowHeight - 1);
	}
}

function drawVocalRuler(pen, view) {
	pen.fillStyle = "#2b3036";
	pen.fillRect(0, 0, view.width, VOCAL_RULER_HEIGHT);
	if (daw.loop) {
		const [from, to] = playRange();
		pen.fillStyle = "#ffb02e";
		pen.fillRect(vocalX(from), VOCAL_RULER_HEIGHT - 3, (to - from) * vocalEditor.zoom, 3);
	}
	pen.font = "500 11px " + VOCAL_FONT;
	const step = vocalEditor.zoom >= 70 ? 1 : vocalEditor.zoom >= 10 ? 4 : 16;
	for (let beat = Math.max(0, Math.floor(vocalBeatAt(0) / step) * step); vocalX(beat) < view.width; beat += step) {
		pen.fillStyle = "#7d858f";
		pen.fillRect(Math.round(vocalX(beat)), VOCAL_RULER_HEIGHT - 8, 1, 8);
		pen.fillStyle = beat % 4 ? "#8a919b" : "#d3d8de";
		pen.fillText(beat % 4 ? `${Math.floor(beat / 4) + 1}.${mod(beat, 4) + 1}` : beat / 4 + 1, vocalX(beat) + 4, 14);
	}
}

function drawVocalKeys(pen, view) {
	const { top, rowHeight } = vocalEditor;
	pen.save();
	pen.beginPath();
	pen.rect(0, VOCAL_RULER_HEIGHT, VOCAL_KEYS_WIDTH, view.height);
	pen.clip();
	pen.fillStyle = "#e4e6e9";
	pen.fillRect(0, VOCAL_RULER_HEIGHT, VOCAL_KEYS_WIDTH - 1, view.height);
	pen.font = "600 10px " + VOCAL_FONT;
	pen.textAlign = "right";
	for (let midi = Math.ceil(top) + 1; midi > top - view.height / rowHeight - 2; midi--) {
		const y = vocalY(midi + 0.5);
		if ([1, 3, 6, 8, 10].includes(mod(midi, 12))) {
			pen.fillStyle = "#17191c";
			roundedRect(pen, -3, y + 0.5, VOCAL_KEYS_WIDTH * 0.55, rowHeight - 1, 2);
			pen.fill();
			continue;
		}
		pen.fillStyle = "#a5abb3";
		if ([0, 5].includes(mod(midi, 12))) pen.fillRect(0, y + rowHeight - 0.5, VOCAL_KEYS_WIDTH, 1);
		if (rowHeight < 15 && mod(midi, 12)) continue;
		pen.fillStyle = mod(midi, 12) ? "#7b828b" : "#17191c";
		pen.fillText(pitchName(midi), VOCAL_KEYS_WIDTH - 4, y + rowHeight / 2 + 3.5);
	}
	pen.restore();
}

const vocalPoint = (event) => {
	const rect = vocalCanvas.getBoundingClientRect();
	const x = event.clientX - rect.left;
	const y = event.clientY - rect.top;
	return { x, y, beat: vocalBeatAt(x), midi: vocalPitchAt(y) };
};

vocalCanvas.onpointerdown = (event) => {
	if (event.button || !vocalEditor) return;
	vocalCanvas.setPointerCapture(event.pointerId);
	const point = vocalPoint(event);
	if (point.y < VOCAL_RULER_HEIGHT) {
		vocalEditor.drag = { kind: "playhead" };
		moveVocalPlayhead(point.beat);
		return;
	}
	const onKeys = vocalEditor.mode !== "takes" && point.x < VOCAL_KEYS_WIDTH;
	if (onKeys) previewNote("organ", Math.round(point.midi), null);
	else vocalMode().down(vocalEditor, point, event);
	vocalEditor.redraw = true;
};

vocalCanvas.onpointermove = (event) => {
	if (!vocalEditor) return;
	const point = vocalPoint(event);
	const { drag } = vocalEditor;
	if (!drag) {
		vocalCanvas.style.cursor =
			point.y < VOCAL_RULER_HEIGHT ? "pointer" : (vocalMode().cursor?.(vocalEditor, point) ?? "default");
		return;
	}
	if (drag.kind === "playhead") {
		if (!daw.playing) moveVocalPlayhead(point.beat);
	} else if (drag.kind === "pan") {
		vocalEditor.scroll = drag.scroll - (point.x - drag.x) / vocalEditor.zoom;
		if (vocalEditor.mode !== "takes") vocalEditor.top = drag.top + (point.y - drag.y) / vocalEditor.rowHeight;
		if (Math.hypot(point.x - drag.x, point.y - drag.y) > 4) drag.moved = true;
	} else vocalMode().move(vocalEditor, point, event);
	vocalEditor.redraw = true;
};

vocalCanvas.onpointerup = (event) => {
	const drag = vocalEditor?.drag;
	if (!drag) return;
	vocalEditor.drag = null;
	if (drag.kind === "pan" && !drag.moved) {
		vocalEditor.chosen.clear();
		moveVocalPlayhead(vocalPoint(event).beat);
		renderVocalEditor();
	} else if (drag.kind !== "pan" && drag.kind !== "playhead") vocalMode().up(vocalEditor, drag, vocalPoint(event));
	vocalEditor.redraw = true;
};

vocalCanvas.onpointercancel = () => {
	if (!vocalEditor?.drag) return;
	if (vocalEditor.drag.was) vocalEditor.notes = vocalEditor.drag.was;
	vocalEditor.drag = null;
	vocalEditor.redraw = true;
};

const startVocalPan = (editor, point) => {
	editor.drag = { kind: "pan", x: point.x, y: point.y, scroll: editor.scroll, top: editor.top };
};

function zoomVocal(factor, x = vocalCanvas.clientWidth / 2) {
	const beat = vocalBeatAt(x);
	vocalEditor.zoom = clamp(vocalEditor.zoom * factor, 6, 600);
	vocalEditor.scroll += beat - vocalBeatAt(x);
	vocalEditor.redraw = true;
}

vocalCanvas.addEventListener(
	"wheel",
	(event) => {
		event.preventDefault();
		if (event.ctrlKey || event.metaKey) {
			zoomVocal(Math.exp(-event.deltaY * 0.01), vocalPoint(event).x);
			return;
		}
		vocalEditor.scroll += (event.shiftKey ? event.deltaY : event.deltaX) / vocalEditor.zoom;
		if (!event.shiftKey && vocalEditor.mode !== "takes") vocalEditor.top -= event.deltaY / vocalEditor.rowHeight;
		vocalEditor.redraw = true;
	},
	{ passive: false },
);

const vocalZoomButtons = () =>
	el(
		"div",
		{ className: "seg push" },
		el(
			"button",
			{ ariaLabel: "縮小", title: "縮小（⌘ホイールでも）", onclick: () => zoomVocal(1 / 1.5) },
			createIcon("minus"),
		),
		el(
			"button",
			{ ariaLabel: "拡大", title: "拡大（⌘ホイールでも）", onclick: () => zoomVocal(1.5) },
			createIcon("plus"),
		),
		el(
			"button",
			{
				ariaLabel: "全体を表示",
				title: "全体を表示",
				onclick: () => {
					fitVocalTime();
					fitVocalPitch();
				},
			},
			createIcon("fit"),
		),
	);

/** The key and scale that notes snap to: the same as the pitch correction of the clip settings. */
function vocalKeyControls() {
	const change = (changes) =>
		commit({ vkey: { ...vocalKey(), ...changes } }, false).then(() => vocalEditor && renderVocalEditor());
	const keySelect = el(
		"select",
		{ ariaLabel: "キー", title: "合わせるキー", onchange: () => change({ key: +keySelect.value }) },
		...NOTE_NAMES.map((name, i) => el("option", { value: i, textContent: name })),
	);
	const scaleSelect = el(
		"select",
		{ ariaLabel: "音階", title: "合わせる音階", onchange: () => change({ mode: scaleSelect.value }) },
		...Object.entries(SCALES).map(([key, [name]]) => el("option", { value: key, textContent: name })),
	);
	keySelect.value = vocalKey().key;
	scaleSelect.value = vocalKey().mode;
	return el("div", { className: "bar vok" }, keySelect, scaleSelect);
}

// A knob of the editor's panel: `get` answers its value, `set` takes it while turning (`done` false) and at the end.
function vocalKnob(spec) {
	const dial = fineKnob({ ...spec, live: (value) => spec.set(value, false), set: (value) => spec.set(value, true) });
	const input = dial.querySelector("input");
	return {
		dial,
		refresh: () => {
			input.disabled = !!spec.off?.();
			const value = spec.get();
			if (Math.abs(+input.value - value) > (spec.st ?? 0.01) * 0.51) input.value = value;
		},
	};
}

const typesInVocal = (event) => isConverting(event) || event.target.matches("input:not([type=range]),select,textarea");

$("vocal").addEventListener("keydown", (event) => {
	if (!vocalEditor || typesInVocal(event)) return;
	if ((event.metaKey || event.ctrlKey) && event.code === "KeyZ") {
		event.preventDefault();
		if (event.shiftKey) redoVocal();
		else undoVocal();
		return;
	}
	if ((event.metaKey || event.ctrlKey) && event.code === "KeyA") {
		event.preventDefault();
		vocalEditor.chosen = new Set(vocalEditor.notes.keys());
		renderVocalEditor();
		return;
	}
	if (event.metaKey || event.ctrlKey || event.altKey) return;
	if (event.code === "Space" && event.target.tagName !== "BUTTON") {
		event.preventDefault();
		if (!event.repeat) toggleVocalPlay();
		return;
	}
	if (event.target.type === "range" && event.code.startsWith("Arrow")) return;
	if (vocalMode().key?.(vocalEditor, event)) event.preventDefault();
});

const undoVocal = () => {
	if (vocalEditor.waiting.length) dropVocalEdit(vocalEditor);
	else if (canUndoVocal()) undoChange();
};
const redoVocal = () => {
	if (redoStack.some(isStepHere)) redoChange();
};

$("voPlay").onclick = toggleVocalPlay;
$("voUndo").onclick = undoVocal;
$("voRedo").onclick = redoVocal;
$("voX").onclick = () => $("vocal").close();

$("voLoop").onclick = () => {
	const clip = vocalClip();
	daw.loop = !daw.loop;
	if (daw.loop) daw.lr = [clip.at, clip.at + clip.len];
	if (daw.playing) playDaw(dawPosition());
	renderVocalEditor();
};

$("voSolo").onclick = () => {
	const id = vocalClip().trk;
	commit({ ["trk:" + id]: { ...deepCopy(project["trk:" + id]), solo: !project["trk:" + id].solo } }, false);
};

function hearOriginalVoice(on, editor = vocalEditor) {
	const clip = vocalClip(editor);
	if (!clip?.src.ve || !!clip.src.ve.off === on) return;
	const { off: _, ...edits } = clip.src.ve;
	return commit(
		{ ["clip:" + editor.id]: { ...deepCopy(clip), src: { ...clip.src, ve: on ? { ...edits, off: 1 } : edits } } },
		false,
	);
}

$("voAb").onclick = () => hearOriginalVoice(!vocalClip().src.ve?.off);

document.querySelectorAll("[data-vom]").forEach(
	(button) =>
		(button.onclick = () => {
			// The editor that is left may still be saving its notes.
			vocalEditor = {
				...vocalEditor,
				mode: button.dataset.vom,
				chosen: new Set(),
				saving: false,
				waiting: [],
				top: null,
			};
			enterVocalMode();
		}),
);

$("vocal").addEventListener("close", () => {
	const editor = vocalEditor;
	vocalEditor = null;
	if (!editor) return;
	if (daw.playing) stopDaw();
	Object.assign(daw, editor.before);
	hearOriginalVoice(false, editor);
	renderDaw();
});

// The project changed: an undo, another edit, or an agent.
pi.state.watch(() =>
	queueMicrotask(() => {
		if (!vocalEditor) return;
		if (!vocalClip()) {
			$("vocal").close();
			return;
		}
		if (!vocalEditor.saving && !vocalEditor.drag) loadVocalNotes();
		renderVocalEditor();
	}),
);

new ResizeObserver(() => {
	if (vocalEditor) vocalEditor.redraw = true;
}).observe(vocalCanvas);

const clipVoiceButton = el("button", { id: "cVoice", onclick: () => openVocalEditor() });
$("cMore").before(clipVoiceButton);

/** The clip bar's button that opens the editor. */
function renderVoiceButton(clip) {
	clipVoiceButton.textContent = vocalEditorLabel(clip);
	clipVoiceButton.hidden = !clipVoiceButton.textContent;
}
