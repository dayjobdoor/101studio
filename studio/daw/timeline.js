// Draws the timeline and the minimap, and handles dragging clips, the playhead and the loop range.

const lanesCanvas = $("lanes");

function drawLanes() {
	const [pen, width, height, pixelRatio] = fitCanvas(lanesCanvas);
	if (!width) return;
	pen.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
	const cssWidth = width / pixelRatio;
	const chh = height / pixelRatio;
	const pixelsPerBeat = daw.zoom;
	const playhead = dawPosition(outputLag());
	const trackList = tracks();
	const x = (beat) => (beat - daw.scroll) * pixelsPerBeat;
	const spb = secondsPerBeat();
	const fontFamily = '-apple-system,"Hiragino Sans",sans-serif';
	daw.vw = cssWidth / pixelsPerBeat;
	if (daw.playing && !daw.d) {
		if (x(playhead) > cssWidth * 0.85 || x(playhead) < 0)
			daw.scroll = Math.max(0, playhead - (cssWidth * 0.1) / pixelsPerBeat);
	}
	pen.fillStyle = "#15181b";
	pen.fillRect(0, 0, cssWidth, chh);
	trackList.forEach((other, i) => {
		pen.fillStyle = daw.trk === other.id ? "#262b31" : "#1b1e22";
		pen.fillRect(0, RULER_HEIGHT + i * trackRowHeight, cssWidth, trackRowHeight - 1);
	});
	{
		const step = pixelsPerBeat >= 60 ? 0.25 : pixelsPerBeat >= 22 ? 1 : pixelsPerBeat >= 7 ? 4 : 16;
		for (let b = Math.floor(daw.scroll / step) * step; x(b) < cssWidth; b += step) {
			pen.fillStyle =
				b % 16 === 0 ? "#ffffff2b" : b % 4 === 0 ? "#ffffff1a" : b % 1 === 0 ? "#ffffff0d" : "#ffffff07";
			pen.fillRect(Math.round(x(b)), RULER_HEIGHT, 1, chh);
		}
	}
	for (const clip of clips()) {
		const eachClip = daw.d?.id === clip.id ? { ...clip, ...daw.d.now } : clip;
		const i = trackList.findIndex((other) => other.id === eachClip.trk);
		if (i < 0) continue;
		const x0 = x(eachClip.at);
		const cwid = eachClip.len * pixelsPerBeat - 1;
		const y = RULER_HEIGHT + i * trackRowHeight + 2;
		const clipHeight = trackRowHeight - 5;
		const sel = daw.sel === clip.id;
		if (x0 > cssWidth || x0 + cwid < 0) continue;
		const col = trackColor(trackList[i], i);
		const built = builtSource(eachClip.src);
		const bad = builtSources.get(sourceKey(eachClip.src))?.err;
		pen.globalAlpha = trackGain(trackList[i], trackList) ? 1 : 0.38;
		pen.save();
		roundedRect(pen, x0, y, cwid, clipHeight, 4);
		pen.clip();
		pen.fillStyle = bad ? "#4a2826" : `color-mix(in oklab, ${col} 42%, #15181b)`;
		pen.fillRect(x0, y, cwid, clipHeight);
		pen.fillStyle = bad ? "#7a3a35" : col;
		pen.fillRect(x0, y, cwid, 15);
		const top = y + 17;
		const noteHeight = (clipHeight - 19) / 2;
		const mid = top + noteHeight;
		if (!bad && eachClip.src.t === "notes") {
			const notes = eachClip.src.notes || [];
			const pitches = notes.map((note) => note[2]);
			const lo = Math.min(...pitches, 60);
			const hi = Math.max(...pitches, lo + 7);
			const per = (eachClip.src.bars || 1) * 4;
			pen.fillStyle = col;
			for (let k = Math.floor((eachClip.off || 0) / per); k * per < (eachClip.off || 0) + eachClip.len; k++)
				for (const [start, length, midi] of notes) {
					roundedRect(
						pen,
						x0 + (k * per + start / 4 - (eachClip.off || 0)) * pixelsPerBeat,
						top + ((hi - midi) / (hi - lo)) * (2 * noteHeight - 4),
						Math.max(2, (length / 4) * pixelsPerBeat - 1),
						3.5,
						1,
					);
					pen.fill();
				}
		} else if (built && !bad) {
			pen.fillStyle = `color-mix(in oklab, ${col} 82%, white)`;
			const wave = built.wave.full;
			for (let q = Math.max(0, x0); q < Math.min(cssWidth, x0 + cwid); q += 1) {
				let seconds = ((eachClip.off || 0) + (q - x0) / pixelsPerBeat) * spb;
				if (built.loop) seconds = mod(seconds, built.loop);
				const start = (seconds * PEAKS_PER_SECOND) | 0;
				const end = Math.max(start + 1, ((seconds + (1 / pixelsPerBeat) * spb) * PEAKS_PER_SECOND) | 0);
				let peak = 0;
				for (let k = start; k < end && k < wave.length; k++) peak = Math.max(peak, wave[k]);
				peak /= built.max;
				peak *= Math.min(1.2, 10 ** ((eachClip.g || 0) / 20));
				pen.fillRect(q, mid - peak * noteHeight, 1, Math.max(0.7, peak * noteHeight * 2));
			}
		}
		if (eachClip.fi || eachClip.fo) {
			pen.strokeStyle = "#ffffffd0";
			pen.lineWidth = 1.2;
			pen.beginPath();
			if (eachClip.fi) {
				pen.moveTo(x0, y + clipHeight);
				pen.lineTo(x0 + eachClip.fi * pixelsPerBeat, y + 16);
			}
			if (eachClip.fo) {
				pen.moveTo(x0 + (eachClip.len - eachClip.fo) * pixelsPerBeat, y + 16);
				pen.lineTo(x0 + eachClip.len * pixelsPerBeat, y + clipHeight);
			}
			pen.stroke();
		}
		if (built?.loop) {
			const per = built.loop / spb;
			pen.fillStyle = "#0007";
			if (per * pixelsPerBeat > 14)
				for (let b = per - mod(eachClip.off || 0, per); b < eachClip.len - 0.01; b += per) {
					pen.fillRect(x0 + b * pixelsPerBeat, y, 1, 15);
					pen.fillRect(x0 + b * pixelsPerBeat - 2, y + 13, 5, 2);
				}
		}
		pen.fillStyle = bad ? "#ffd0ca" : "#101215";
		pen.font = "600 11px " + fontFamily;
		const textX = Math.max(x0, 0) + 6;
		pen.fillText(bad ? eachClip.name + "（音声なし）" : eachClip.name, textX, y + 11.5);
		pen.restore();
		pen.globalAlpha = 1;
		if (sel) {
			pen.strokeStyle = "#fff";
			pen.lineWidth = 1.5;
			roundedRect(pen, x0 + 0.75, y + 0.75, cwid - 1.5, clipHeight - 1.5, 4);
			pen.stroke();
			if (cwid > 24) {
				pen.fillStyle = "#fff";
				for (const column of [x0 + 4, x0 + cwid - 6]) {
					roundedRect(pen, column, mid - 7, 2, 14, 1);
					pen.fill();
				}
			}
		}
	}
	drawNoteTake(pen, x, pixelsPerBeat, trackList);
	drawVoiceTake(pen, x, cssWidth, trackList);
	drawAutomation(pen, cssWidth, x);
	// The ruler, drawn over the scrolled content.
	const barsHeight = arrangementMarks().length ? RULER_HEIGHT - MARKER_HEIGHT : RULER_HEIGHT;
	pen.fillStyle = "#2b3036";
	pen.fillRect(0, 0, cssWidth, barsHeight);
	pen.fillStyle = "#0007";
	pen.fillRect(0, barsHeight - 1, cssWidth, 1);
	if (daw.loop) {
		const [start, end] = playRange();
		pen.fillStyle = "#ffb02e33";
		pen.fillRect(x(start), 0, (end - start) * pixelsPerBeat, barsHeight - 1);
		pen.fillStyle = "#ffb02e";
		pen.fillRect(x(start), barsHeight - 4, (end - start) * pixelsPerBeat, 3);
	}
	pen.font = "500 11px " + fontFamily;
	const labelStep = pixelsPerBeat * 4 >= 36 ? 4 : pixelsPerBeat * 16 >= 36 ? 16 : 64;
	for (let b = Math.floor(daw.scroll / labelStep) * labelStep; x(b) < cssWidth; b += labelStep) {
		pen.fillStyle = "#7d858f";
		pen.fillRect(Math.round(x(b)), barsHeight - 10, 1, 9);
		pen.fillStyle = "#d3d8de";
		pen.fillText(b / 4 + 1, x(b) + 4, 14);
	}
	if (labelStep === 4 && pixelsPerBeat >= 9)
		for (let b = Math.floor(daw.scroll); x(b) < cssWidth; b++)
			if (b % 4) {
				pen.fillStyle = "#5d646d";
				pen.fillRect(Math.round(x(b)), barsHeight - 6, 1, 5);
			}
	drawArrangementMarks(pen, x, cssWidth, barsHeight);
	pen.fillStyle = "#86f0a8";
	pen.fillRect(x(playhead) - 0.5, 0, 1.5, chh);
	pen.beginPath();
	pen.moveTo(x(playhead) - 5.5, 0);
	pen.lineTo(x(playhead) + 6, 0);
	pen.lineTo(x(playhead) + 6, 7);
	pen.lineTo(x(playhead) + 0.25, 13);
	pen.lineTo(x(playhead) - 5.5, 7);
	pen.fill();
	pen.setTransform(1, 0, 0, 1, 0, 0);
	drawMinimap(trackList, playhead);
}

const minimapCanvas = $("mini");

function drawMinimap(trackList, playhead) {
	const [pen, width, height, pixelRatio] = fitCanvas(minimapCanvas);
	if (!width) return;
	pen.clearRect(0, 0, width, height);
	const end = Math.max(projectLength(), daw.scroll + daw.vw);
	const scale = width / end;
	const rows = Math.max(4, trackList.length);
	const rowHeight = (height - 6 * pixelRatio) / rows;
	for (const clip of clips()) {
		const i = trackList.findIndex((track) => track.id === clip.trk);
		if (i < 0) continue;
		pen.fillStyle = trackColor(trackList[i], i);
		pen.fillRect(
			clip.at * scale,
			3 * pixelRatio + i * rowHeight,
			Math.max(pixelRatio, clip.len * scale - pixelRatio * 0.5),
			Math.max(pixelRatio, rowHeight - pixelRatio * 0.6),
		);
	}
	pen.fillStyle = "#ffffff1c";
	pen.strokeStyle = "#ffffff90";
	pen.lineWidth = pixelRatio;
	roundedRect(
		pen,
		daw.scroll * scale + pixelRatio / 2,
		pixelRatio / 2,
		Math.min(width - pixelRatio, daw.vw * scale) - pixelRatio,
		height - pixelRatio,
		3 * pixelRatio,
	);
	pen.fill();
	pen.stroke();
	pen.fillStyle = "#86f0a8";
	pen.fillRect(playhead * scale - pixelRatio / 2, 0, 1.5 * pixelRatio, height);
}

{
	let on = false;
	const move = (event) => {
		const rect = minimapCanvas.getBoundingClientRect();
		const end = Math.max(projectLength(), daw.scroll + daw.vw);
		daw.scroll = clamp(
			((event.clientX - rect.left) / rect.width) * end - daw.vw / 2,
			0,
			Math.max(0, projectLength() - daw.vw * 0.5),
		);
		needsRedraw = true;
	};
	minimapCanvas.onpointerdown = (event) => {
		on = true;
		minimapCanvas.setPointerCapture(event.pointerId);
		move(event);
	};
	minimapCanvas.onpointermove = (event) => on && move(event);
	minimapCanvas.onpointerup = minimapCanvas.onpointercancel = () => (on = false);
}

function drawMeters() {
	const playhead = dawPosition(outputLag());
	const beat = Math.floor(playhead + 1e-6);
	$("dCount").textContent =
		`${String((beat >> 2) + 1).padStart(2)}|${(beat % 4) + 1}|${String(Math.floor((playhead - beat + 1e-6) * 100)).padStart(2, "0")}`;
	$("dTime").textContent = formatTime(playhead * secondsPerBeat());
	for (const meter of document.querySelectorAll(
		daw.view === "dub" ? "#dDub [data-m]" : daw.view === "mix" ? "#dMix [data-m]" : "#dHeads [data-m]",
	)) {
		const channel = channelStrips.get(meter.dataset.m);
		setMeter(meter, channel && daw.playing ? analyserPeak(channel.an) : 0);
	}
	if (daw.view === "mix" && $("mstL")) setMeter($("mstL"), masterAnalyser ? analyserPeak(masterAnalyser) : 0);
}

const laneEventPosition = (event) => {
	const rect = lanesCanvas.getBoundingClientRect();
	const canvasX = event.clientX - rect.left;
	const canvasY = event.clientY - rect.top;
	return {
		X: canvasX,
		b: daw.scroll + canvasX / daw.zoom,
		i: Math.floor((canvasY - RULER_HEIGHT) / trackRowHeight),
		Y: canvasY,
	};
};

function clipAtPosition(position) {
	const trackList = tracks();
	return clips().findLast(
		(clip) => trackList[position.i]?.id === clip.trk && position.b >= clip.at && position.b < clip.at + clip.len,
	);
}

const clipEdgeAt = (clip, position) => {
	const margin = Math.min(9, (clip.len * daw.zoom) / 4);
	return (position.b - clip.at) * daw.zoom < margin
		? "l"
		: (clip.at + clip.len - position.b) * daw.zoom < margin
			? "r"
			: "m";
};

lanesCanvas.onpointerdown = (event) => {
	if (event.button) return;
	lanesCanvas.setPointerCapture(event.pointerId);
	const position = laneEventPosition(event);
	if (pressArrangementMark(position, event)) return;
	const clip = position.Y > RULER_HEIGHT ? clipAtPosition(position) : null;
	if (clip) {
		daw.sel = clip.id;
		daw.trk = clip.trk;
		daw.d = { id: clip.id, c: clip, q: position, k: clipEdgeAt(clip, position), now: {} };
	} else if (position.Y <= RULER_HEIGHT) {
		daw.d = { rul: position.b, q: position };
	} else {
		daw.d = { pan: position.X, s: daw.scroll, q: position };
		if (position.Y > RULER_HEIGHT) daw.trk = tracks()[position.i]?.id ?? daw.trk;
	}
	renderDaw();
};

lanesCanvas.onpointermove = (event) => {
	const position = laneEventPosition(event);
	const drag = daw.d;
	if (!drag) {
		const clip = position.Y > RULER_HEIGHT && clipAtPosition(position);
		lanesCanvas.style.cursor = clip ? (clipEdgeAt(clip, position) === "m" ? "grab" : "ew-resize") : "default";
		return;
	}
	if (Math.abs(position.X - drag.q.X) > 3 || Math.abs(position.Y - drag.q.Y) > 8) drag.moved = true;
	if (!drag.moved) return;
	if (drag.rul != null) {
		const start = snapToGrid(Math.max(0, Math.min(drag.rul, position.b)), 1);
		const end = snapToGrid(Math.max(drag.rul, position.b), 1);
		daw.lr = [start, Math.max(start + 1, end)];
		daw.loop = true;
		needsRedraw = true;
		return;
	}
	if (!drag.id) {
		daw.scroll = Math.max(0, drag.s - (position.X - drag.pan) / daw.zoom);
		needsRedraw = true;
		return;
	}
	const clip = drag.c;
	const dx = position.b - drag.q.b;
	const built = builtSources.get(sourceKey(clip.src))?.r;
	const min = Math.max(0.0625, +$("dGrid").value || 0);
	if (drag.k === "m")
		drag.now = {
			at: Math.max(0, snapToGrid(clip.at + dx)),
			trk: tracks()[clamp(position.i, 0, tracks().length - 1)]?.id ?? clip.trk,
		};
	else if (drag.k === "r") {
		let length = Math.max(Math.min(min, clip.len), snapToGrid(clip.at + clip.len + dx) - clip.at);
		if (built && !built.loop) length = Math.min(length, built.buffer.duration / secondsPerBeat() - (clip.off || 0));
		drag.now = { len: length };
	} else {
		let start = clamp(snapToGrid(clip.at + dx), 0, clip.at + clip.len - Math.min(min, clip.len));
		if (built && !built.loop) start = Math.max(start, clip.at - (clip.off || 0));
		let off = (clip.off || 0) + start - clip.at;
		if (built?.loop) off = mod(off, built.loop / secondsPerBeat());
		drag.now = { at: start, len: clip.at + clip.len - start, off };
	}
	needsRedraw = true;
};

lanesCanvas.onpointerup = () => {
	const drag = daw.d;
	daw.d = null;
	if (!drag) return;
	if (drag.rul != null && drag.moved) {
		if (daw.playing) playDaw(dawPosition());
		renderDaw();
		return;
	}
	if (drag.id && drag.moved) {
		// The clip as it is now: it may have been changed, or taken away, while it was dragged.
		const clip = project["clip:" + drag.id];
		if (clip) commit({ ["clip:" + drag.id]: { ...deepCopy(clip), ...drag.now } });
	} else if (!drag.moved) {
		daw.pos = Math.max(0, snapToGrid(drag.q.b));
		if (!drag.id) daw.sel = null;
		if (daw.playing) playDaw(daw.pos);
	}
	renderDaw();
};

lanesCanvas.onpointercancel = () => {
	daw.d = null;
	needsRedraw = true;
};

lanesCanvas.addEventListener(
	"wheel",
	(event) => {
		const dx = event.shiftKey ? event.deltaY : event.deltaX;
		if (event.ctrlKey || event.metaKey) {
			event.preventDefault();
			const position = laneEventPosition(event);
			daw.zoom = clamp(daw.zoom * Math.exp(-event.deltaY * 0.01), 2, 160);
			daw.scroll = Math.max(0, position.b - position.X / daw.zoom);
		} else if (Math.abs(dx) > Math.abs(event.shiftKey ? 0 : event.deltaY)) {
			event.preventDefault();
			daw.scroll = Math.max(0, daw.scroll + dx / daw.zoom);
		}
		needsRedraw = true;
	},
	{ passive: false },
);
