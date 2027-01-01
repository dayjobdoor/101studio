// The song in work as a picture on the Home page: its arrangement, where it is played, and a press to play from there. In
// small, its tune or arrangement stands before each song of the list.

/** A canvas pen that counts in CSS pixels: [pen, width, height]; nothing while the canvas is not shown. */
function pictureOf(canvas) {
	const [pen, width, height, ratio] = fitCanvas(canvas);
	if (!width || !height) return null;
	pen.setTransform(ratio, 0, 0, ratio, 0, 0);
	pen.clearRect(0, 0, width / ratio, height / ratio);
	return [pen, width / ratio, height / ratio];
}

const PICTURE_NAMES_HEIGHT = 18;

/** Draws the clips as the DAW lays them out, notes as notes, and the names of the sections below. */
function drawArrangement(canvas) {
	const picture = pictureOf(canvas);
	if (!picture) return;
	const [pen, width, height] = picture;
	const trackList = tracks();
	const marks = markSpans().map(({ mark }) => mark);
	const room = height - (marks.length ? PICTURE_NAMES_HEIGHT : 0);
	const row = Math.min(26, room / Math.max(1, trackList.length));
	const top = (room - row * trackList.length) / 2;
	const perBeat = width / projectLength();
	for (const clip of clips()) {
		const i = trackList.findIndex((track) => track.id === clip.trk);
		if (i < 0) continue;
		const [x, y, long, high] = [clip.at * perBeat, top + i * row + 1, clip.len * perBeat - 1, row - 2];
		const color = trackColor(trackList[i], i);
		pen.globalAlpha = trackGain(trackList[i], trackList) ? 1 : 0.35;
		roundedRect(pen, x, y, Math.max(1, long), high, Math.min(3, long / 2));
		pen.fillStyle = `color-mix(in oklab, ${color} 30%, #101215)`;
		pen.fill();
		pen.fillStyle = color;
		const notes = clip.src.t === "notes" ? clip.src.notes || [] : [];
		if (!notes.length || high < 8) {
			roundedRect(pen, x, y + high / 2 - 1, Math.max(1, long), 2, 1);
			pen.fill();
			continue;
		}
		const pitches = notes.map((note) => note[2]);
		const low = Math.min(...pitches);
		const span = Math.max(7, Math.max(...pitches) - low);
		const round = (clip.src.bars || 1) * 4;
		const off = clip.off || 0;
		for (let k = Math.floor(off / round); k * round < off + clip.len; k++)
			for (const [start, length, midi] of notes) {
				const from = Math.max(0, k * round + start / 4 - off);
				const to = Math.min(clip.len, k * round + (start + length) / 4 - off);
				if (to <= from) continue;
				const up = high - 4 - ((midi - low) / span) * (high - 6);
				pen.fillRect(x + from * perBeat, y + up, Math.max(1, (to - from) * perBeat - 0.5), 2);
			}
	}
	pen.globalAlpha = 1;
	pen.font = '11px -apple-system,"Hiragino Sans",sans-serif';
	pen.fillStyle = "#989faa";
	let free = 0;
	for (const { at, name } of marks) {
		const x = at * perBeat;
		if (x < free) continue;
		pen.fillText(name, x + 1, height - 4);
		free = x + pen.measureText(name).width + 10;
	}
}

/** Draws what the list keeps of a song's arrangement (`songLook`). */
function drawLook(canvas, look) {
	const picture = pictureOf(canvas);
	if (!picture) return;
	const [pen, width, height] = picture;
	const row = Math.min(6, (height - 8) / look.length);
	const top = (height - row * look.length) / 2;
	look.forEach(([color, cells], i) => {
		pen.fillStyle = color;
		const cell = (width - 10) / cells.length;
		for (const run of cells.matchAll(/1+/g))
			pen.fillRect(5 + run.index * cell, top + i * row + 1, run[0].length * cell - 0.8, Math.max(1.5, row - 2));
	});
}

/** The project the picture was drawn of last, and at which width. */
const drawnArrangement = { of: null, width: 0 };

/** Moves the line to where the song is; draws the arrangement anew when it is another. */
function drawHome() {
	const box = $("hArr");
	if (box.hidden) return;
	if (drawnArrangement.of !== project || drawnArrangement.width !== box.clientWidth) {
		Object.assign(drawnArrangement, { of: project, width: box.clientWidth });
		drawArrangement(box.firstElementChild);
	}
	const beat = Math.min(projectLength(), dawPosition(outputLag()));
	box.lastElementChild.style.translate = `${(beat / projectLength()) * box.clientWidth}px`;
	const seconds = Math.round(beat * secondsPerBeat());
	if (box.ariaValueNow === String(seconds)) return;
	box.ariaValueMax = String(Math.round(projectLength() * secondsPerBeat()));
	box.ariaValueNow = String(seconds);
	box.ariaValueText = formatTime(seconds);
}

/** Whether the sounds of the song are being made: then it is not heard yet. */
let isSongComing = false;

/** What is heard of the song in work: its arrangement, or the beat alone while nothing is laid out yet. */
const hasBeat = () => Object.entries(project).some(([key, steps]) => key.startsWith("seq:") && hasSteps(String(steps)));
const isSongHeard = () => daw.playing || (!clips().length && samplerState.playing);
function stopSong() {
	if (daw.playing) stopDaw();
	else stopSequence();
	renderHome();
}

async function hearSong(from) {
	if (!clips().length) {
		playSequence();
		return renderHome();
	}
	isSongComing = true;
	renderHome();
	try {
		await playDaw(from);
	} finally {
		isSongComing = false;
		renderHome();
	}
}

$("hPlay").onclick = () => (isSongHeard() ? stopSong() : hearSong());
$("hArr").onclick = (event) => {
	const { left, width } = $("hArr").getBoundingClientRect();
	const bar = Math.floor(((event.clientX - left) / width) * (projectLength() / 4));
	hearSong(clamp(bar * 4, 0, projectLength() - 4));
};
$("hArr").onkeydown = (event) => {
	const step = { ArrowLeft: -4, ArrowRight: 4, ArrowDown: -4, ArrowUp: 4 }[event.key];
	if (!step) return;
	event.preventDefault();
	const to = clamp((Math.round(dawPosition() / 4) + step / 4) * 4, 0, projectLength() - 4);
	if (daw.playing) return hearSong(to);
	daw.pos = to;
	drawHome();
};
