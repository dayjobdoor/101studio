// Draws and edits automation lines on a track: click adds a point, drag moves it, double-click removes it.

const automationToY = (key, value) => {
	const target = AUTOMATION_TARGETS[key];
	const share = target.log
		? Math.log(value / target.min) / Math.log(target.max / target.min)
		: (value - target.min) / (target.max - target.min);
	return RULER_HEIGHT + trackRowHeight - 5 - clamp(share, 0, 1) * (trackRowHeight - 10);
};

const yToAutomation = (key, y) => {
	const target = AUTOMATION_TARGETS[key];
	const share = clamp((trackRowHeight - 5 - y) / (trackRowHeight - 10), 0, 1);
	return +(
		target.log ? target.min * (target.max / target.min) ** share : target.min + share * (target.max - target.min)
	).toFixed(4);
};

let automationDrag = null;

function drawAutomation(pen, cssWidth, x) {
	const key = daw.auto;
	if (!key) return;
	tracks().forEach((track, i) => {
		const y0 = i * trackRowHeight;
		const pts = automationDrag?.id === track.id ? automationDrag.pts : track.auto?.[key] || [];
		const valueToY = (value) => y0 + automationToY(key, value);
		pen.fillStyle = "#0009";
		pen.fillRect(0, RULER_HEIGHT + y0, cssWidth, trackRowHeight - 1);
		pen.strokeStyle = pts.length ? "#ffd27a" : "#ffd27a55";
		pen.lineWidth = 1.6;
		pen.beginPath();
		if (!pts.length) {
			pen.moveTo(0, valueToY(AUTOMATION_TARGETS[key].def));
			pen.lineTo(cssWidth, valueToY(AUTOMATION_TARGETS[key].def));
		} else {
			pen.moveTo(0, valueToY(pts[0][1]));
			for (const [beat, value] of pts) pen.lineTo(x(beat), valueToY(value));
			pen.lineTo(cssWidth, valueToY(pts.at(-1)[1]));
		}
		pen.stroke();
		for (const [j, [beat, value]] of pts.entries()) {
			pen.beginPath();
			pen.arc(x(beat), valueToY(value), automationDrag?.id === track.id && automationDrag.j === j ? 6 : 4, 0, 7);
			pen.fillStyle = "#ffd27a";
			pen.fill();
		}
		if (automationDrag?.id === track.id && automationDrag.j != null) {
			const [beat, value] = pts[automationDrag.j];
			pen.fillStyle = "#fff";
			pen.font = "600 11px -apple-system,sans-serif";
			pen.fillText(
				AUTOMATION_TARGETS[key].f(value),
				clamp(x(beat) + 8, 4, cssWidth - 60),
				Math.max(RULER_HEIGHT + y0 + 12, valueToY(value) - 7),
			);
		}
	});
}

function startAutomationDrag(position, event) {
	const track = tracks()[position.i];
	const key = daw.auto;
	if (!track) return false;
	const pts = (track.auto?.[key] || []).map((point) => [...point]);
	const y = position.Y - RULER_HEIGHT - position.i * trackRowHeight;
	let j = pts.findIndex(
		([beat, value]) =>
			Math.hypot((beat - daw.scroll) * daw.zoom - position.X, automationToY(key, value) - RULER_HEIGHT - y) < 11,
	);
	const old = j >= 0;
	if (j < 0) {
		const beat = Math.max(0, snapToGrid(position.b));
		pts.push([beat, yToAutomation(key, y)]);
		pts.sort((a, b) => a[0] - b[0]);
		j = pts.findIndex((point) => point[0] === beat);
	}
	automationDrag = { id: track.id, k: key, pts, j, old, i: position.i };
	if (event.detail === 2 && old) {
		pts.splice(j, 1);
		saveAutomationDrag();
	}
	needsRedraw = true;
	return true;
}

function moveAutomationPoint(position) {
	if (!automationDrag) return;
	const { pts, j, k: key, i } = automationDrag;
	const lo = pts[j - 1]?.[0] ?? 0;
	const hi = pts[j + 1]?.[0] ?? 1e6;
	pts[j] = [
		+clamp(Math.max(0, snapToGrid(position.b)), lo, hi).toFixed(4),
		yToAutomation(key, position.Y - RULER_HEIGHT - i * trackRowHeight),
	];
	needsRedraw = true;
}

function saveAutomationDrag() {
	const drag = automationDrag;
	automationDrag = null;
	if (!drag) return;
	const track = project["trk:" + drag.id];
	if (!track) return;
	const auto = { ...(track.auto || {}), [drag.k]: drag.pts };
	if (!drag.pts.length) delete auto[drag.k];
	updateTrack({ id: drag.id }, { auto: Object.keys(auto).length ? auto : undefined }).then(() => {
		if (daw.playing) playDaw(dawPosition());
		else resetAutomation();
	});
}

{
	const [previousDown, previousMove, up, previousCancel] = [
		lanesCanvas.onpointerdown,
		lanesCanvas.onpointermove,
		lanesCanvas.onpointerup,
		lanesCanvas.onpointercancel,
	];
	lanesCanvas.onpointerdown = (event) => {
		if (daw.auto && !event.button) {
			const position = laneEventPosition(event);
			if (position.Y > RULER_HEIGHT && position.i < tracks().length) {
				lanesCanvas.setPointerCapture(event.pointerId);
				startAutomationDrag(position, event);
				return;
			}
		}
		previousDown(event);
	};
	lanesCanvas.onpointermove = (event) => {
		if (automationDrag) {
			moveAutomationPoint(laneEventPosition(event));
			return;
		}
		if (daw.auto && laneEventPosition(event).Y > RULER_HEIGHT) {
			lanesCanvas.style.cursor = "crosshair";
			return;
		}
		previousMove(event);
	};
	lanesCanvas.onpointerup = (event) => {
		if (automationDrag) {
			saveAutomationDrag();
			return;
		}
		up(event);
	};
	lanesCanvas.onpointercancel = (event) => {
		automationDrag = null;
		previousCancel(event);
	};
}
