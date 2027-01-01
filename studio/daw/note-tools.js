// Moves notes onto a grid, swings them, and gives them back a little of a hand's unevenness. A note is [start, length, midi,
// velocity], start and length in sixteenths.

const noteFeel = { grid: 1, strength: 100, swing: 0, loose: 0, dynamics: 0 };

/** The grid line nearest to `start`. Every second line comes late by `swing` percent of a cell, as in the sampler's patterns. */
function nearestGridLine(start, grid, swing) {
	const lineAt = (i) => (i + (mod(i, 2) ? swing / 100 : 0)) * grid;
	const around = Math.round(start / grid);
	let nearest = lineAt(around);
	for (const i of [around - 1, around + 1])
		if (Math.abs(lineAt(i) - start) < Math.abs(nearest - start)) nearest = lineAt(i);
	return nearest;
}

function shapeNotes(notes, { grid, strength, swing, loose, dynamics }, stepCount) {
	const random = seededRandom(4711);
	// The notes of a chord move together: their share of chance is drawn once per start.
	const shifts = new Map();
	return notes.map(([start, length, midi, velocity = 100]) => {
		const line = nearestGridLine(start, grid, swing);
		const aimed = start + ((line - start) * strength) / 100;
		const chord = Math.round(line * 1000);
		if (!shifts.has(chord)) shifts.set(chord, random() + random() - 1);
		const late = (shifts.get(chord) * loose) / 100;
		const louder = ((random() + random() - 1) * dynamics) / 100;
		return [
			+mod(aimed + late * 0.45, stepCount).toFixed(4),
			length,
			midi,
			clamp(Math.round(velocity * (1 + louder * 0.45)), 1, 127),
		];
	});
}

function openNoteFeelPanel() {
	const id = daw.sel;
	if (!selectedNoteClip()) return;
	const notesNow = () => project["clip:" + id]?.src.notes || [];
	let base = deepCopy(notesNow());
	// The notes as the panel knew them last, and whether the settings have shaped them since `base`.
	let seen = JSON.stringify(base);
	let shaped = false;
	// One undo takes back all that the settings did to the notes they started from.
	let saveShaped = undoneTogether();
	/** Notes changed by hand, or by undo, since the panel saw them become what the settings start from. */
	const followNotes = () => {
		if (JSON.stringify(notesNow()) === seen) return;
		base = deepCopy(notesNow());
		seen = JSON.stringify(base);
		shaped = false;
		saveShaped = undoneTogether();
	};
	const apply = () => {
		const clip = project["clip:" + id];
		if (!clip) return;
		followNotes();
		const notes = shapeNotes(base, noteFeel, (clip.src.bars || 1) * 16);
		seen = JSON.stringify(notes);
		shaped = true;
		saveShaped({ ["clip:" + id]: { ...deepCopy(clip), src: { ...deepCopy(clip.src), notes } } });
	};
	const feelKnob = (key, label, max, def) =>
		fineKnob({
			l: label,
			min: 0,
			max,
			st: 1,
			def,
			f: (value) => Math.round(value) + "%",
			get: () => noteFeel[key],
			set: (value) => {
				noteFeel[key] = value;
				apply();
			},
		});
	openFinePanel(
		"notes",
		"音符をそろえる",
		() => [
			fineGroup(
				"タイミング",
				fineSelect({
					l: "合わせる細かさ",
					opts: [
						[4, "4分"],
						[2, "8分"],
						[1, "16分"],
						[0.5, "32分"],
						[4 / 3, "8分3連"],
						[2 / 3, "16分3連"],
					],
					get: () => String(noteFeel.grid),
					set: (value) => {
						noteFeel.grid = +value;
						apply();
					},
				}),
				feelKnob("strength", "そろえる強さ", 100, 100),
				feelKnob("swing", "スイング", 60, 0),
				feelKnob("loose", "ゆれ", 100, 0),
				feelKnob("dynamics", "強弱のばらつき", 100, 0),
			),
			el(
				"div",
				{ className: "bar" },
				el("button", { className: "on hot", textContent: "そろえる", onclick: apply }),
				el("button", {
					textContent: "もとの演奏に戻す",
					onclick: () => {
						const clip = project["clip:" + id];
						if (!clip) return;
						followNotes();
						if (!shaped) return;
						seen = JSON.stringify(base);
						shaped = false;
						saveShaped = undoneTogether();
						commit({ ["clip:" + id]: { ...deepCopy(clip), src: { ...deepCopy(clip.src), notes: base } } });
					},
				}),
			),
			el("p", {
				className: "lb",
				style: "white-space:normal;margin:0",
				textContent:
					"つまみを動かすと、いつでも録ったときの演奏から計算し直します。強さを50%にすると、弾いた感じを半分残します。スイングはサンプラーのパターンと同じ決まりで、同じ値にすると跳ね方がそろいます。",
			}),
		],
		{ ok: () => currentPage === "daw" && daw.sel === id && !!selectedNoteClip() },
	);
}

$("rFeel").onclick = () => ($("fine").hidden || finePanel.key !== "notes" ? openNoteFeelPanel() : closeFinePanel());
