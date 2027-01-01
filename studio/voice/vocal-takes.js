// Takes: recordings over the same place become one clip, and the best part of each is chosen by swiping over it. The source
// is described in `voice/voice-sources.js`.

const isVoiceRecording = (clip) =>
	clip?.src.t === "takes" ||
	(clip?.src.t === "file" && /^memo/.test(clip.src.id) && !clip.src.warp && !clip.src.beats && !clip.src.stem);

// Gives the stretch `from`-`to` of a comp to `take`.
function chooseTake(parts, length, from, to, take) {
	const takeAt = (time) => parts.findLast(([start]) => start <= time + 1e-6)?.[1] ?? parts[0][1];
	const cuts = [...new Set([0, ...parts.map(([start]) => start), from, to])]
		.filter((time) => time >= 0 && time < length - 1e-3)
		.sort((x, y) => x - y);
	const out = [];
	for (const time of cuts) {
		const order = time >= from - 1e-6 && time < to - 1e-6 ? take : takeAt(time);
		if (out.at(-1)?.[1] !== order) out.push([+time.toFixed(3), order]);
	}
	return out;
}

/**
 * Lays new recordings over a voice clip as takes; the last one is heard where it was sung. `placed`: [{ id, beat, from, to }],
 * the beat where its file starts and the beats it was sung over.
 */
function withTakes(clip, placed, spb = secondsPerBeat()) {
	const { t: _t, id, takes: oldTakes, parts: oldParts, len: oldLength, ve, ...voice } = deepCopy(clip.src);
	const seconds = (beats) => +(beats * spb).toFixed(4);
	// The comp starts where the clip does. A comp keeps what the clip leaves out of it.
	const wasFrom = oldTakes ? clip.at - (clip.off || 0) : clip.at;
	const wasTo = oldTakes ? wasFrom + oldLength / spb : clip.at + clip.len;
	const start = Math.min(wasFrom, ...placed.map((take) => take.from));
	const end = Math.max(wasTo, ...placed.map((take) => take.to));
	const later = seconds(wasFrom - start);
	const takes = oldTakes
		? oldTakes.map((take) => ({ ...take, at: +(take.at - later).toFixed(4), a: take.a + later, b: take.b + later }))
		: [{ id, at: +(seconds(clip.off || 0) - later).toFixed(4), a: later, b: later + seconds(clip.len) }];
	const length = seconds(end - start);
	let parts = oldParts ? oldParts.map(([from, take]) => [from ? from + later : 0, take]) : [[0, 0]];
	const moved = later - (oldTakes ? 0 : seconds(clip.off || 0));
	let notes = ve?.notes.map((note) => {
		const out = { ...note, a: note.a + moved, b: note.b + moved };
		for (const key of ["at", "to"]) if (note[key] != null) out[key] = note[key] + moved;
		return out;
	});
	for (const take of placed) {
		const [from, to] = [seconds(take.from - start), seconds(take.to - start)];
		takes.push({ id: take.id, at: seconds(start - take.beat), a: from, b: to });
		parts = chooseTake(parts, length, from, to, takes.length - 1);
		notes = notes && voiceNotesOutside(notes, from, to);
	}
	const at = Math.min(clip.at, ...placed.map((take) => take.from));
	return {
		...deepCopy(clip),
		at,
		off: at - start,
		len: Math.max(clip.at + clip.len, ...placed.map((take) => take.to)) - at,
		src: { ...voice, t: "takes", takes, parts, len: length, ...(notes ? { ve: { ...ve, notes } } : {}) },
	};
}

// Another take is another performance: the edits of the notes there go. The tune mode finds the new notes.
const voiceNotesOutside = (notes, from, to) => notes.filter((note) => note.b <= from + 0.02 || note.a >= to - 0.02);

// The beats each pass of a looped recording was sung over: `beat` is where the file starts, `from` where the singing may.
function recordedPasses({ beat: fileBeat, from: firstFrom }, beats, loop) {
	const passes = [];
	let from = Math.max(fileBeat, firstFrom);
	let left = fileBeat + beats - from;
	let beat = fileBeat;
	while (left > 0.2) {
		const end = loop ? loop[1] : Infinity;
		const length = Math.min(left, end - from);
		passes.push({ beat, from, to: from + length });
		if (!loop || length <= 0) break;
		left -= length;
		beat -= end - loop[0];
		from = loop[0];
	}
	const longest = Math.max(0, ...passes.map((pass) => pass.to - pass.from));
	return passes.filter((pass) => pass.to - pass.from >= Math.min(1, longest * 0.4));
}

/** The first track that holds recorded voices only and none between these beats; null when there is no such track. */
const freeVoiceTrack = (from, to) =>
	tracks().find((track) => {
		const held = clips().filter((clip) => clip.trk === track.id);
		return (
			held.length && held.every((clip) => isVoiceRecording(clip) && (clip.at >= to || clip.at + clip.len <= from))
		);
	})?.id ?? null;

/**
 * Puts a new vocal recording into the project: as takes of the chosen voice clip it was sung over, else on a track of voices
 * that is free there, or on a new one.
 */
function placeVocalRecording({ id, passes, over }) {
	const target = over && project["clip:" + over];
	const covered = passes.some(
		(pass) =>
			target &&
			Math.min(pass.to, target.at + target.len) - Math.max(pass.from, target.at) >=
				0.5 * Math.min(pass.to - pass.from, target.len),
	);
	const placed = passes.map((pass) => ({ ...pass, id }));
	if (covered && isVoiceRecording(target)) {
		const clip = withTakes(target, placed);
		daw.sel = over;
		commit({ ["clip:" + over]: clip });
		return over;
	}
	const clipId = createId();
	const [first, ...others] = placed;
	const free = freeVoiceTrack(
		Math.min(...passes.map((pass) => pass.from)),
		Math.max(...passes.map((pass) => pass.to)),
	);
	const [trackId, track] = free ? [free] : createTrack("声");
	const clip = {
		trk: trackId,
		at: +first.from.toFixed(4),
		len: +(first.to - first.from).toFixed(4),
		off: +(first.from - first.beat).toFixed(4),
		name: "声",
		src: { t: "file", id },
		fi: 0.05,
		fo: 0.1,
	};
	daw.sel = clipId;
	commit({
		...(free ? {} : { ["trk:" + trackId]: track }),
		["clip:" + clipId]: others.length ? withTakes(clip, others) : clip,
	});
	return clipId;
}

const TAKE_COLORS = ["#6ea8dc", "#e0a06a", "#88c070", "#b98ad9", "#d4b84e", "#54bdb2", "#dc7a9c", "#98a2b0"];
const takeColor = (order) => TAKE_COLORS[order % TAKE_COLORS.length];
const TAKE_ROW_HEIGHT = 58;
const TAKES_TOP = VOCAL_RULER_HEIGHT + 34;
const takeRowAt = (editor, y) => clamp(Math.floor((y - TAKES_TOP) / TAKE_ROW_HEIGHT), 0, editor.takes.length - 1);

vocalModes.takes = {
	wait: "テイクを読み込んでいます…",
	help: "良いところを、テイクの上でなぞってください。なぞった所だけ、そのテイクが鳴ります。押すだけなら、その区切り全体が替わります。",

	async load(editor, clip) {
		editor.takes = clip.src.takes;
		editor.parts = clip.src.parts;
		editor.edits = clip.src.ve;
		editor.waves ??= new Map();
		renderTakeRows(editor);
		for (const { id } of editor.takes)
			if (!editor.waves.has(id)) {
				const buffer = await audioFileById(id).catch(() => null);
				const wave = buffer && computePeaks(buffer).full;
				editor.waves.set(id, wave && { full: wave, max: wave.reduce((x, y) => Math.max(x, y), 0.02) });
			}
	},

	save(editor, clip) {
		const { ve: _, ...src } = deepCopy(clip.src);
		return {
			src: { ...src, takes: editor.takes, parts: editor.parts, ...(editor.edits ? { ve: editor.edits } : {}) },
		};
	},

	tools: () => [vocalZoomButtons()],
	panel: () => [],
	render: (editor) => renderTakeRows(editor),

	draw(pen, view, editor) {
		if (!editor.takes) return;
		const spb = secondsPerBeat();
		const start = vocalStart(view.clip);
		const { parts, takes } = editor;
		const xAt = (seconds) => vocalX(start + seconds / spb);
		const heardAt = (order, seconds) =>
			parts.some(
				([from, take], i) => take === order && seconds >= from && seconds < (parts[i + 1]?.[0] ?? Infinity),
			);
		// The top line shows what is heard.
		parts.forEach(([from, order], i) => {
			const left = xAt(from);
			const right = xAt(parts[i + 1]?.[0] ?? view.clip.src.len);
			pen.fillStyle = takeColor(order);
			roundedRect(pen, left + 0.5, VOCAL_RULER_HEIGHT + 6, right - left - 1, 22, 4);
			pen.fill();
			if (right - left > 24) {
				pen.fillStyle = "#101215";
				pen.font = "600 11px " + VOCAL_FONT;
				pen.fillText(String(order + 1), Math.max(left, 0) + 7, VOCAL_RULER_HEIGHT + 21);
			}
		});
		takes.forEach((take, order) => {
			const top = TAKES_TOP + order * TAKE_ROW_HEIGHT;
			const middle = top + TAKE_ROW_HEIGHT / 2 - 2;
			const wave = editor.waves.get(take.id);
			const left = xAt(take.a);
			const right = xAt(take.b);
			pen.fillStyle = "#23272d";
			roundedRect(pen, left, top, right - left, TAKE_ROW_HEIGHT - 5, 5);
			pen.fill();
			parts.forEach(([from, chosen], i) => {
				if (chosen !== order) return;
				const chosenLeft = xAt(Math.max(from, take.a));
				const chosenRight = xAt(Math.min(parts[i + 1]?.[0] ?? view.clip.src.len, take.b));
				pen.fillStyle = `color-mix(in oklab, ${takeColor(order)} 34%, #181b1f)`;
				roundedRect(pen, chosenLeft, top, chosenRight - chosenLeft, TAKE_ROW_HEIGHT - 5, 5);
				pen.fill();
			});
			if (!wave) return;
			const secondsPerPixel = spb / editor.zoom;
			for (let x = Math.max(0, left); x < Math.min(view.width, right); x++) {
				const seconds = take.a + (x - left) * secondsPerPixel;
				const slot = Math.floor((seconds + take.at) * PEAKS_PER_SECOND);
				let peak = 0;
				for (let k = slot; k <= slot + secondsPerPixel * PEAKS_PER_SECOND; k++)
					peak = Math.max(peak, wave.full[k] || 0);
				const half = Math.max(0.5, (peak / wave.max) * (TAKE_ROW_HEIGHT / 2 - 8));
				pen.fillStyle = heardAt(order, seconds) ? takeColor(order) : "#6b727c";
				pen.fillRect(x, middle - half, 1, half * 2);
			}
		});
		const { drag } = editor;
		if (drag?.kind === "swipe" && drag.moved) {
			const top = TAKES_TOP + drag.take * TAKE_ROW_HEIGHT;
			const [left, right] = [Math.min(drag.x, drag.toX), Math.max(drag.x, drag.toX)];
			pen.strokeStyle = "#fff";
			pen.lineWidth = 1.5;
			pen.fillStyle = "#ffffff26";
			roundedRect(pen, left, top + 1, right - left, TAKE_ROW_HEIGHT - 7, 5);
			pen.fill();
			pen.stroke();
		}
	},

	cursor: (_editor, point) => (point.y > TAKES_TOP ? "text" : "default"),

	down(editor, point) {
		if (!editor.takes || point.y < TAKES_TOP || point.y > TAKES_TOP + editor.takes.length * TAKE_ROW_HEIGHT) {
			startVocalPan(editor, point);
			return;
		}
		editor.drag = { kind: "swipe", take: takeRowAt(editor, point.y), x: point.x, toX: point.x };
	},

	move(editor, point) {
		editor.drag.toX = point.x;
		if (Math.abs(point.x - editor.drag.x) > 4) editor.drag.moved = true;
	},

	up(editor, drag, point) {
		const take = editor.takes[drag.take];
		const length = vocalClip(editor).src.len;
		const secondsAt = (x) => voiceSecondsAt(vocalBeatAt(x));
		let from;
		let to;
		if (drag.moved) [from, to] = [secondsAt(Math.min(drag.x, drag.toX)), secondsAt(Math.max(drag.x, drag.toX))];
		else {
			const here = secondsAt(point.x);
			const i = editor.parts.findLastIndex(([start]) => start <= here);
			[from, to] = [editor.parts[Math.max(0, i)][0], editor.parts[i + 1]?.[0] ?? length];
		}
		[from, to] = [clamp(from, take.a, take.b), clamp(to, take.a, take.b)];
		if (to - from < 0.03) return;
		useTake(editor, from, to, drag.take);
	},
};

function useTake(editor, from, to, take) {
	if (editor.edits) editor.edits = { ...editor.edits, notes: voiceNotesOutside(editor.edits.notes, from, to) };
	editor.parts = chooseTake(editor.parts, vocalClip(editor).src.len, from, to, take);
	saveVocalEdit(editor);
}

// The names of the takes beside their waves, each with what can be done with all of it.
function renderTakeRows(editor) {
	const takes = editor.takes || [];
	$("voRows").replaceChildren(
		el("div", { className: "vor vor0" }, el("span", { className: "lb", textContent: "鳴る声" })),
		...takes.map((take, order) => {
			const all = el("button", {
				className: "vort",
				title: "このテイクを全部使う",
				textContent: `テイク${order + 1}`,
				onclick: () => useTake(editor, take.a, take.b, order),
			});
			all.style.setProperty("--c", takeColor(order));
			setPressed(all, editor.parts.length === 1 && editor.parts[0][1] === order);
			return el(
				"div",
				{ className: "vor" },
				all,
				el(
					"button",
					{
						className: "x",
						title: "このテイクだけを、別のトラックに置く",
						ariaLabel: `テイク${order + 1} を別のトラックへ`,
						onclick: () => copyTakeToTrack(editor, order),
					},
					createIcon("dup"),
				),
				el(
					"button",
					{
						className: "x",
						title: "このテイクを外す（録音はメモに残ります）",
						ariaLabel: `テイク${order + 1} を外す`,
						disabled: takes.length < 2,
						onclick: () => removeTake(editor, order),
					},
					createIcon("x"),
				),
			);
		}),
	);
}

/** The parts of a comp once a take is out of it: where it was heard, the newest of the others that was sung there is. */
function partsWithoutTake({ takes, parts, len }, removed) {
	const inTurn = (order) => (order > removed ? order - 1 : order);
	let out = parts;
	parts.forEach(([from, take], i) => {
		if (take !== removed) return;
		const to = parts[i + 1]?.[0] ?? len;
		// Takes that begin or end within this part divide it.
		const edges = takes
			.flatMap(({ a, b }) => [+a.toFixed(2), +b.toFixed(2)])
			.filter((time) => time > from + 0.02 && time < to - 0.02)
			.sort((x, y) => x - y);
		const cuts = [...new Set([from, ...edges, to])];
		cuts.slice(0, -1).forEach((start, k) => {
			const end = cuts[k + 1];
			const other = takes.findLastIndex(
				({ a, b }, order) => order !== removed && a <= start + 0.02 && b >= end - 0.02,
			);
			// Where nobody else sang, any other take is as silent as the next.
			out = chooseTake(out, len, start, end, other >= 0 ? other : removed ? 0 : 1);
		});
	});
	return out.map(([from, take]) => [from, inTurn(take)]);
}

function removeTake(editor, removed) {
	const { len } = vocalClip(editor).src;
	editor.parts.forEach(([from, take], i) => {
		if (take !== removed || !editor.edits) return;
		const to = editor.parts[i + 1]?.[0] ?? len;
		editor.edits = { ...editor.edits, notes: voiceNotesOutside(editor.edits.notes, from, to) };
	});
	editor.parts = partsWithoutTake({ takes: editor.takes, parts: editor.parts, len }, removed);
	editor.takes = editor.takes.filter((_, i) => i !== removed);
	saveVocalEdit(editor);
}

function copyTakeToTrack(editor, order) {
	const clip = vocalClip(editor);
	const take = editor.takes[order];
	const track = project["trk:" + clip.trk];
	const spb = secondsPerBeat();
	const trackId = createId();
	commit({
		["trk:" + trackId]: {
			...deepCopy(track),
			name: `${track.name} ${order + 1}`.slice(0, 40),
			ord: (track.ord ?? 0) + 0.01,
		},
		["clip:" + createId()]: {
			trk: trackId,
			at: +(vocalStart(clip) + take.a / spb).toFixed(4),
			len: +((take.b - take.a) / spb).toFixed(4),
			off: +((take.a + take.at) / spb).toFixed(4),
			name: `${clip.name} ${order + 1}`,
			src: { t: "file", id: take.id },
			fi: 0.05,
			fo: 0.1,
		},
	});
	showToast(`テイク${order + 1} を別のトラックに置きました。`);
}
