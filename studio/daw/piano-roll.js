// The piano roll. Press an empty cell to add a note and drag to its length; drag a note to move or resize it; a plain click
// removes it.

const rollCanvas = $("roll");
const ROLL_NOTES = 18;
let rollDrag = null;

const selectedNoteClip = () => {
	const clip = project["clip:" + daw.sel];
	return clip?.src?.t === "notes" ? clip : null;
};

const updateNoteClip = (src) =>
	commit({
		["clip:" + daw.sel]: { ...deepCopy(selectedNoteClip()), src: { ...deepCopy(selectedNoteClip().src), ...src } },
	});

const ROLL_BARS = 4;
const rollBarsShown = (clip) => Math.min(clip.src.bars || 1, ROLL_BARS);

/** The steps the roll shows: a long clip is shown four bars at a time. */
function rollWindow(clip) {
	const bars = clip.src.bars || 1;
	daw.rollBar = clamp(daw.rollBar || 0, 0, Math.max(0, bars - ROLL_BARS));
	return { from: daw.rollBar * 16, count: rollBarsShown(clip) * 16 };
}

function turnRoll(bar) {
	daw.rollBar = bar;
	renderDaw();
}

function followInRoll(beat) {
	const bar = Math.floor(beat / 4 / ROLL_BARS) * ROLL_BARS;
	if (rollDrag || bar === daw.rollFollowed) return;
	daw.rollFollowed = bar;
	turnRoll(bar);
}

const ROLL_KEYS_WIDTH = 34;
const ROLL_VELOCITY_HEIGHT = 38;
const PIANO_NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

/** What the other tracks play in the same bars, for hearing with the eyes whether a note goes with them. */
function notesOfOthers(clip, from, count) {
	const start = clip.at - (clip.off || 0) + from / 4;
	return clips()
		.filter((other) => other.id !== daw.sel && other.src?.t === "notes")
		.flatMap((other) => notesInSong(other, start, start + count / 4))
		.map(({ beat, beats, midi }) => [(beat - clip.at + (clip.off || 0)) * 4, beats * 4, midi]);
}

function drawNotesOfOthers(pen, clip, { from, count, stepX, stepWidth, rowHeight, rows }) {
	pen.fillStyle = "#7fb2ff3d";
	for (const [step, length, midi] of notesOfOthers(clip, from, count)) {
		const row = daw.oct + rows - 1 - midi;
		if (row < 0 || row >= rows || step + length <= from) continue;
		const left = Math.max(stepX(from), stepX(step));
		pen.fillRect(left, row * rowHeight + 1, stepX(step) + length * stepWidth - left - 1, rowHeight - 2);
	}
}

function drawRoll() {
	const clip = selectedNoteClip();
	if (!clip) return;
	const [pen, width, height, pixelRatio] = fitCanvas(rollCanvas);
	if (!width) return;
	const { from, count: stepCount } = rollWindow(clip);
	const keysWidth = ROLL_KEYS_WIDTH * pixelRatio;
	const stepWidth = (width - keysWidth) / stepCount;
	const rowHeight = (height - ROLL_VELOCITY_HEIGHT * pixelRatio) / ROLL_NOTES;
	const blk = (midi) => [1, 3, 6, 8, 10].includes(midi % 12);
	const stepX = (step) => keysWidth + (step - from) * stepWidth;
	for (let i = 0; i < ROLL_NOTES; i++) {
		const midi = daw.oct + ROLL_NOTES - 1 - i;
		pen.fillStyle = daw.scale
			? daw.scale.has(midi % 12)
				? "#243027"
				: "#131517"
			: blk(midi)
				? "#181b1f"
				: "#20242a";
		pen.fillRect(keysWidth, i * rowHeight, width, rowHeight);
		if (midi % 12 === 0 || midi % 12 === 5) {
			pen.fillStyle = "#ffffff1a";
			pen.fillRect(keysWidth, (i + 1) * rowHeight - pixelRatio, width, pixelRatio);
		}
	}
	for (let i = from; i <= from + stepCount; i++) {
		pen.fillStyle = i % 16 === 0 ? "#ffffff55" : i % 4 === 0 ? "#ffffff2b" : "#ffffff0f";
		pen.fillRect(stepX(i), 0, pixelRatio, height);
	}
	const gridStep = daw.rg || 1;
	if (gridStep < 1 || gridStep % 1)
		for (let q = from; q < from + stepCount; q += gridStep) {
			pen.fillStyle = "#ffffff0c";
			pen.fillRect(stepX(q), 0, pixelRatio, height - ROLL_VELOCITY_HEIGHT * pixelRatio);
		}
	pen.fillStyle = "#0e1012";
	pen.fillRect(0, height - ROLL_VELOCITY_HEIGHT * pixelRatio, width, ROLL_VELOCITY_HEIGHT * pixelRatio);
	pen.fillStyle = "#8a919b";
	pen.font = `${9.5 * pixelRatio}px -apple-system,sans-serif`;
	pen.fillText("強さ", 5 * pixelRatio, height - (ROLL_VELOCITY_HEIGHT * pixelRatio) / 2 + 3 * pixelRatio);
	drawNotesOfOthers(pen, clip, { from, count: stepCount, stepX, stepWidth, rowHeight, rows: ROLL_NOTES });
	const all = rollDrag?.vel
		? rollDrag.vel
		: [
				...(clip.src.notes || []).filter((_, noteIndex) => noteIndex !== rollDrag?.i),
				...(rollDrag?.add ? [rollDrag.add] : []),
			];
	pen.save();
	pen.beginPath();
	pen.rect(keysWidth, 0, width - keysWidth, height);
	pen.clip();
	for (const [a, , , velocity = 100] of all) {
		const barHeight = (velocity / 127) * (ROLL_VELOCITY_HEIGHT - 5) * pixelRatio;
		pen.fillStyle = velocity > 112 ? "#ff9f6b" : "#86f0a8";
		pen.fillRect(
			stepX(a) + pixelRatio,
			height - barHeight,
			Math.max(3 * pixelRatio, Math.min(7 * pixelRatio, stepWidth)),
			barHeight,
		);
	}
	for (const [a, length, midi, velocity = 100] of all) {
		const y = (daw.oct + ROLL_NOTES - 1 - midi) * rowHeight;
		if (y < 0 || y >= height - ROLL_VELOCITY_HEIGHT * pixelRatio - 1) continue;
		pen.fillStyle = `rgb(${velocity > 112 ? "255 175 120" : "134 240 168"} / ${(0.35 + (velocity / 127) * 0.65).toFixed(2)})`;
		roundedRect(
			pen,
			stepX(a) + pixelRatio,
			y + pixelRatio,
			Math.max(3 * pixelRatio, length * stepWidth - 2 * pixelRatio),
			rowHeight - 2 * pixelRatio,
			3 * pixelRatio,
		);
		pen.fill();
		if (length * stepWidth > 26 * pixelRatio) {
			pen.fillStyle = "#0d2416";
			pen.font = `600 ${10 * pixelRatio}px -apple-system,sans-serif`;
			pen.fillText(
				PIANO_NOTE_NAMES[midi % 12] + (Math.floor(midi / 12) - 1),
				stepX(a) + 5 * pixelRatio,
				y + rowHeight * 0.72,
			);
		}
	}
	pen.restore();
	pen.fillStyle = "#e9ebee";
	pen.fillRect(0, 0, keysWidth - pixelRatio, height - ROLL_VELOCITY_HEIGHT * pixelRatio);
	for (let i = 0; i < ROLL_NOTES; i++) {
		const midi = daw.oct + ROLL_NOTES - 1 - i;
		const y = i * rowHeight;
		if (blk(midi)) {
			pen.fillStyle = "#17191c";
			roundedRect(pen, 0, y + pixelRatio * 0.5, keysWidth * 0.6, rowHeight - pixelRatio, 2 * pixelRatio);
			pen.fill();
		} else if (midi % 12 === 0 || midi % 12 === 5) {
			pen.fillStyle = "#9aa0a8";
			pen.fillRect(0, y + rowHeight - pixelRatio * 0.5, keysWidth, pixelRatio);
		}
		if (midi % 12 === 0) {
			pen.fillStyle = "#33373d";
			pen.font = `600 ${9.5 * pixelRatio}px -apple-system,sans-serif`;
			pen.textAlign = "right";
			pen.fillText("C" + (midi / 12 - 1), keysWidth - 3 * pixelRatio, y + rowHeight * 0.78);
			pen.textAlign = "start";
		}
		if (rollDrag?.add?.[2] === midi) {
			pen.fillStyle = "#86f0a8aa";
			pen.fillRect(0, y, keysWidth, rowHeight);
		}
	}
	if (daw.playing) {
		const playhead = dawPosition(outputLag());
		const playheadBeat = mod(playhead - clip.at + (clip.off || 0), (clip.src.bars || 1) * 4);
		if (playhead >= clip.at && playhead < clip.at + clip.len) {
			followInRoll(playheadBeat);
			pen.fillStyle = "#fff";
			if (playheadBeat * 4 >= from && playheadBeat * 4 < from + stepCount)
				pen.fillRect(stepX(playheadBeat * 4), 0, 1.5 * pixelRatio, height);
		}
	}
}

const rollEventPosition = (event) => {
	const rect = rollCanvas.getBoundingClientRect();
	const { from, count } = rollWindow(selectedNoteClip());
	const step = from + ((event.clientX - rect.left - ROLL_KEYS_WIDTH) / (rect.width - ROLL_KEYS_WIDTH)) * count;
	const gridStep = daw.rg || 1;
	const y = event.clientY - rect.top;
	const rowsHeight = rect.height - ROLL_VELOCITY_HEIGHT;
	return {
		f: step,
		G: gridStep,
		lane: y > rowsHeight,
		vel: clamp(Math.round(((rect.height - y) / (ROLL_VELOCITY_HEIGHT - 5)) * 127), 1, 127),
		key: event.clientX - rect.left < ROLL_KEYS_WIDTH,
		s: +clamp(Math.floor(step / gridStep + 1e-6) * gridStep, from, from + count - gridStep).toFixed(4),
		m: daw.oct + ROLL_NOTES - 1 - clamp(Math.floor((y / rowsHeight) * ROLL_NOTES), 0, ROLL_NOTES - 1),
	};
};

function previewNote(sound, midi, shape = selectedNoteClip()?.src.p) {
	ensureAudio();
	const source = audioCtx.createBufferSource();
	source.buffer = createBuffer([synthSound(sound, midi, 0.25, 0, shape)]);
	source.connect(masterGain);
	source.start();
}

// A note without a length, as takes under the pedal wrote them until 0.15, is still seen and can be pressed to remove it.
const ROLL_SHORTEST_STEPS = 0.25;
const noteIndexAt = (notes, position) =>
	notes.findIndex(
		([start, length, midi]) =>
			midi === position.m && position.f >= start && position.f < start + Math.max(length, ROLL_SHORTEST_STEPS),
	);

const paintVelocity = (position) => {
	let nearest = -1;
	let smallestGap = 1.2;
	rollDrag.vel.forEach(([start], i) => {
		const gap = Math.abs(start + 0.25 - position.f);
		if (gap < smallestGap) {
			smallestGap = gap;
			nearest = i;
		}
	});
	if (nearest >= 0) {
		// The notes of a chord start together and take the force together.
		const startStep = rollDrag.vel[nearest][0];
		rollDrag.vel = rollDrag.vel.map((x) => (x[0] === startStep ? [x[0], x[1], x[2], position.vel] : x));
		daw.vel = position.vel;
	}
};

rollCanvas.onpointerdown = (event) => {
	const clip = selectedNoteClip();
	if (!clip) return;
	const position = rollEventPosition(event);
	const notes = clip.src.notes || [];
	if (position.lane) {
		rollCanvas.setPointerCapture(event.pointerId);
		rollDrag = { vel: notes.map((x) => [...x]) };
		paintVelocity(position);
		needsRedraw = true;
		return;
	}
	if (position.key) {
		previewNote(clip.src.sound, position.m);
		return;
	}
	const i = noteIndexAt(notes, position);
	rollCanvas.setPointerCapture(event.pointerId);
	if (i >= 0) {
		const [start, length] = notes[i];
		rollDrag = {
			i,
			was: notes[i],
			add: [...notes[i]],
			q: position,
			end: position.f > start + length - Math.min(0.45, length * 0.3),
		};
		needsRedraw = true;
		return;
	}
	rollDrag = { add: [position.s, position.G, position.m, daw.vel || 100] };
	previewNote(clip.src.sound, position.m);
	needsRedraw = true;
};

rollCanvas.onpointermove = (event) => {
	const position = rollEventPosition(event);
	if (!rollDrag) {
		const clip = selectedNoteClip();
		const notes = clip?.src.notes || [];
		const note = notes[noteIndexAt(notes, position)];
		rollCanvas.style.cursor = position.lane
			? "ns-resize"
			: position.key
				? "pointer"
				: note
					? position.f > note[0] + note[1] - Math.min(0.45, note[1] * 0.3)
						? "ew-resize"
						: "grab"
					: "crosshair";
		return;
	}
	if (rollDrag.vel) {
		paintVelocity(position);
		needsRedraw = true;
		return;
	}
	const stepCount = (selectedNoteClip().src.bars || 1) * 16;
	const gridStep = position.G;
	const upto = (value) =>
		+clamp(position.s + gridStep - value, Math.min(gridStep, 0.25), stepCount - value).toFixed(4);
	if (rollDrag.i == null) rollDrag.add[1] = upto(rollDrag.add[0]);
	else if (rollDrag.end) rollDrag.add[1] = upto(rollDrag.was[0]);
	else {
		const midi = clamp(rollDrag.was[2] + position.m - rollDrag.q.m, 12, 108);
		if (midi !== rollDrag.add[2]) previewNote(selectedNoteClip().src.sound, midi);
		rollDrag.add = [
			+clamp(rollDrag.was[0] + position.s - rollDrag.q.s, 0, stepCount - rollDrag.was[1]).toFixed(4),
			rollDrag.was[1],
			midi,
			...rollDrag.was.slice(3),
		];
	}
	if (rollDrag.i != null && String(rollDrag.add) !== String(rollDrag.was)) rollDrag.moved = true;
	needsRedraw = true;
};

rollCanvas.onpointerup = () => {
	if (!rollDrag) return;
	const { i, add, moved, vel } = rollDrag;
	const notes = selectedNoteClip().src.notes || [];
	rollDrag = null;
	updateNoteClip({
		notes:
			vel ??
			(i == null
				? [...notes, add]
				: moved
					? notes.map((x, index) => (index === i ? add : x))
					: notes.filter((_, index) => index !== i)),
	});
};

rollCanvas.onpointercancel = () => {
	rollDrag = null;
	needsRedraw = true;
};

$("rGrid").onchange = (event) => {
	daw.rg = +event.target.value;
	needsRedraw = true;
};

$("rKey").append(
	el("option", { value: "", textContent: "スケール" }),
	...NOTE_NAMES.flatMap((name, i) =>
		[
			["", [0, 2, 4, 5, 7, 9, 11]],
			["m", [0, 2, 3, 5, 7, 8, 10]],
		].map(([scale, intervals]) => el("option", { value: i + "|" + intervals, textContent: name + scale })),
	),
);

$("rKey").onchange = (event) => {
	const [tonic, intervals] = event.target.value.split("|");
	daw.scale = intervals ? new Set(intervals.split(",").map((x) => (+x + +tonic) % 12)) : null;
	needsRedraw = true;
};

$("rBars").onchange = (event) => {
	const bars = +event.target.value;
	updateNoteClip({ bars: bars, notes: (selectedNoteClip().src.notes || []).filter((note) => note[0] < bars * 16) });
};

function renderRollControls(clip) {
	const bars = clip.src.bars || 1;
	const lengths = [...new Set([1, 2, 4, 8, 16, bars])].sort((one, other) => one - other);
	$("rBars").replaceChildren(...lengths.map((count) => el("option", { value: count, textContent: `${count}小節` })));
	$("rBars").value = bars;
	$("rOct").textContent = `C${daw.oct / 12 - 1} – F${daw.oct / 12}`;
	const { from } = rollWindow(clip);
	$("rPart").classList.toggle("whole", bars <= ROLL_BARS);
	$("rWhere").textContent = `${from / 16 + 1}–${from / 16 + rollBarsShown(clip)}`;
	$("rPrev").disabled = from === 0;
	$("rNext").disabled = from / 16 + ROLL_BARS >= bars;
}

$("rPrev").onclick = () => turnRoll(daw.rollBar - ROLL_BARS);
$("rNext").onclick = () => turnRoll(daw.rollBar + ROLL_BARS);

$("rDn").onclick = () => {
	daw.oct = Math.max(24, daw.oct - 12);
	renderDaw();
};

$("rUp").onclick = () => {
	daw.oct = Math.min(84, daw.oct + 12);
	renderDaw();
};
