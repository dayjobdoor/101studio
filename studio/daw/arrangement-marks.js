// Names of the song's sections on the ruler: `marks` [{at, name, ...}], `at` in beats. A composed song's marks also keep what
// their section was made of (see compose-song.js).

const arrangementMarks = () => (Array.isArray(project.marks) ? project.marks : []);
const MARK_COLORS = { hook: "#e0876a", verse: "#6ea8dc", bridge: "#b98ad9" };

/** Each mark with where it ends: at the next one, or with the song. */
const markSpans = () => {
	const marks = arrangementMarks().toSorted((one, other) => one.at - other.at);
	return marks.map((mark, i) => ({ mark, until: marks[i + 1]?.at ?? Math.max(mark.at + 4, projectLength()) }));
};

function drawArrangementMarks(pen, x, cssWidth, top) {
	const spans = markSpans();
	if (!spans.length) return;
	pen.fillStyle = "#1a1d21";
	pen.fillRect(0, top, cssWidth, MARKER_HEIGHT);
	const heard = dawPosition(outputLag());
	pen.font = '600 10.5px -apple-system,"Hiragino Sans",sans-serif';
	for (const { mark, until } of spans) {
		const left = x(mark.at);
		const width = x(until) - left;
		if (left > cssWidth || left + width < 0) continue;
		const color = MARK_COLORS[mark.kind] ?? "#98a2b0";
		const here = heard >= mark.at && heard < until;
		pen.fillStyle = `color-mix(in oklab, ${color} ${here ? 62 : 34}%, #1a1d21)`;
		pen.fillRect(left, top + 1, Math.max(2, width - 1), MARKER_HEIGHT - 2);
		pen.save();
		pen.beginPath();
		pen.rect(Math.max(0, left), top, width - 3, MARKER_HEIGHT);
		pen.clip();
		pen.fillStyle = here ? "#fff" : "#dfe3e8";
		pen.fillText(mark.name, Math.max(0, left) + 5, top + 13);
		pen.restore();
	}
}

const lastMarkPress = { at: null, time: 0 };

/** A press on the markers' lane: goes there (while looping, loops that section), twice renames. Tells whether it was one. */
function pressArrangementMark(position, event) {
	if (!arrangementMarks().length || position.Y > RULER_HEIGHT || position.Y < RULER_HEIGHT - MARKER_HEIGHT)
		return false;
	const span = markSpans().find(({ mark, until }) => position.b >= mark.at && position.b < until);
	if (!span) return true;
	const again = lastMarkPress.at === span.mark.at && event.timeStamp - lastMarkPress.time < 400;
	Object.assign(lastMarkPress, { at: again ? null : span.mark.at, time: event.timeStamp });
	if (again) {
		renameArrangementMark(span.mark.at);
		return true;
	}
	daw.pos = span.mark.at;
	if (daw.loop) daw.lr = [span.mark.at, span.until];
	if (daw.playing) playDaw(daw.pos);
	renderDaw();
	return true;
}

async function renameArrangementMark(at) {
	const old = arrangementMarks().find((mark) => mark.at === at);
	const typed = await confirmDialog(
		old ? "目印の名前。空にすると消えます" : `${at / 4 + 1}小節目に付ける目印の名前（例: イントロ、Aメロ、サビ）`,
		"決定",
		old?.name ?? "",
	);
	if (typed === false) return;
	const name = typed.trim().slice(0, 24);
	const others = arrangementMarks().filter((mark) => mark.at !== at);
	const marks = name ? [...others, { ...old, at, name }].sort((one, other) => one.at - other.at) : others;
	await commit({ marks: marks.length ? marks : null });
	renderDaw();
}

$("dMark").onclick = () => renameArrangementMark(Math.floor(dawPosition() / 4 + 1e-6) * 4);
