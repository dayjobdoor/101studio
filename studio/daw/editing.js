// Edit commands for the selected clip: split, copy, paste, duplicate, delete and nudge. Also changes that are undone as
// one.

/**
 * Saves a run of changes so that one undo takes all of them back: the first that changes anything is the step, the rest
 * join it. The first one made can't be it by itself, as a change that changes nothing is no step. A key the run comes to
 * only later goes back to what it was then.
 */
function undoneTogether() {
	let step = null;
	return (changes) => {
		// A step that could not be saved is gone again: the next change is the first one then.
		if (step && undoStack.includes(step)) {
			for (const [key, was] of Object.entries(previousValues(changes))) if (!(key in step)) step[key] = was;
			return commit(changes, false);
		}
		const last = undoStack.at(-1);
		const saved = commit(changes);
		step = undoStack.at(-1) === last ? null : undoStack.at(-1);
		return saved;
	};
}

function editClip(command) {
	const clip = project["clip:" + daw.sel];
	const id = daw.sel;
	const key = "clip:" + id;
	if (command === "undo") return undoChange();
	if (command === "redo") return redoChange();
	if (command === "fit") {
		daw.zoom = clamp((lanesCanvas.clientWidth - 24) / projectLength(), 0.5, 160);
		daw.scroll = 0;
		needsRedraw = true;
		return;
	}
	if (command === "paste") {
		if (!daw.held) {
			showToast("先にクリップをコピーしてください。");
			return;
		}
		const newId = createId();
		const heldClip = daw.held;
		if (!project["trk:" + heldClip.trk]) return showToast("コピー元のトラックがありません。");
		daw.sel = newId;
		commit({ ["clip:" + newId]: { ...heldClip, at: Math.max(0, snapToGrid(dawPosition())) } });
		return;
	}
	if (command === "in" || command === "out") {
		daw.zoom = clamp(daw.zoom * (command === "in" ? 1.5 : 1 / 1.5), 0.5, 160);
		renderDaw();
		return;
	}
	if (!clip) {
		showToast("先にクリップを選んでください。");
		return;
	}
	if (command === "copy") {
		daw.held = deepCopy(clip);
		showToast("クリップをコピーしました。再生位置を動かして貼り付けます。");
	}
	if (command === "del") {
		daw.sel = null;
		commit({ [key]: null });
	}
	if (command === "dup") {
		const newId = createId();
		daw.sel = newId;
		commit({ ["clip:" + newId]: { ...deepCopy(clip), at: clip.at + clip.len } });
	}
	if (command === "split") {
		const playhead = snapToGrid(dawPosition());
		if (playhead <= clip.at || playhead >= clip.at + clip.len) {
			showToast("再生位置を、選んだクリップの途中に置いてください。");
			return;
		}
		const distance = playhead - clip.at;
		// The cut is no beginning and no end: each half keeps the fade of its own side.
		const { fi, ...left } = { ...deepCopy(clip), len: distance };
		const { fo, ...right } = deepCopy(clip);
		delete left.fo;
		delete right.fi;
		commit({
			[key]: { ...left, ...(fi ? { fi: Math.min(fi, distance) } : {}) },
			["clip:" + createId()]: {
				...right,
				...(fo ? { fo: Math.min(fo, clip.len - distance) } : {}),
				at: playhead,
				len: clip.len - distance,
				off: (clip.off || 0) + distance,
			},
		});
	}
	if (command === "left" || command === "right") {
		const gridStep = +$("dGrid").value || 0.05;
		commit({ [key]: { ...deepCopy(clip), at: Math.max(0, clip.at + (command === "left" ? -gridStep : gridStep)) } });
	}
}

document.querySelectorAll("[data-e]").forEach((button) => (button.onclick = () => editClip(button.dataset.e)));
