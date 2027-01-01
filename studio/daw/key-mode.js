// The keyboard mode: the whole window for playing an instrument with the computer's keys, a MIDI keyboard or a finger. Keys
// play as a piano, as the notes of a scale, or whole chords; held notes can run as an arpeggio; notes can be put into the clip
// one by one. While the song plays, the chosen clip's notes fall onto the keys to play along with.
// `project.keymode` keeps how it was left.

const KEY_MODE_DEFAULTS = { mode: "piano", scale: "minor", way: "up", rate: 1, octaves: 1, len: 2 };
const ARPEGGIO_WAYS = { up: "上へ", down: "下へ", updown: "上下", played: "弾いた順" };
const NOTE_LENGTHS = [
	[16, "全音符"],
	[8, "2分"],
	[6, "付点4分"],
	[4, "4分"],
	[3, "付点8分"],
	[2, "8分"],
	[4 / 3, "8分3連"],
	[1, "16分"],
	[0.5, "32分"],
];
const FALL_BEATS = 4; // How far ahead falling notes are seen.
const HIT_BEATS = 0.18; // A note played along counts this near to its beat.

const keyMode = {
	open: false,
	base: 48,
	arp: false,
	step: false,
	pedal: false,
	pressed: new Map(), // What each key, pad or finger holds: {midis, chord}.
	sounding: new Map(), // How many of them hold a note.
	kept: new Set(), // Notes the pedal holds on.
	order: [], // Notes in the order they were pressed, for the arpeggio.
	runs: [], // Notes of the arpeggio as they light up: {midi, from, to}.
	trail: [], // Notes played, rising from the keys: {midi, from, to, right}.
	next: 0,
	round: 0,
	place: null, // Where the next single note goes, in steps of the clip.
	put: [], // What was put one by one, to take it back.
	chord: null, // The notes pressed together for one step.
	layout: [],
	hits: new Set(),
	missed: 0,
};
const keyModeSettings = () => ({ ...KEY_MODE_DEFAULTS, ...(project.keymode || {}) });
const setKeyMode = (changes) => commit({ keymode: { ...keyModeSettings(), ...changes } }, false).then(renderKeyMode);
/** The key the song is in; a scale of its own is kept for playing. */
const playedPlace = () => ({ key: project.vkey?.key ?? 0, scale: keyModeSettings().scale });

/* ---- sounding ---- */
function startKeyNote(midi, velocity, at) {
	const holders = keyMode.sounding.get(midi) || 0;
	keyMode.sounding.set(midi, holders + 1);
	keyMode.kept.delete(midi);
	pressKey(midi, velocity, at);
	keyMode.trail.push({ midi, from: now(), to: null, right: checkAlong(midi) });
}
function endKeyNote(midi, at) {
	const holders = (keyMode.sounding.get(midi) || 1) - 1;
	if (holders > 0) return keyMode.sounding.set(midi, holders);
	keyMode.sounding.delete(midi);
	if (keyMode.pedal) return keyMode.kept.add(midi);
	releaseKeyNote(midi, at);
}
function releaseKeyNote(midi, at) {
	releaseKey(midi, at);
	for (const note of keyMode.trail) if (note.midi === midi && note.to == null) note.to = now();
}

/** A key, pad, finger or MIDI key goes down; `id` is what comes up again. */
function pressInKeyMode(id, midis, velocity, at, chord = null) {
	if (keyMode.pressed.has(id)) return;
	ensureAudio();
	keyMode.pressed.set(id, { midis, chord });
	keyMode.order.push(...midis);
	if (keyMode.step) (keyMode.chord ??= []).push(...midis.map((midi) => [midi, velocity]));
	if (!keyMode.arp) for (const midi of midis) startKeyNote(midi, velocity, at);
	else if (keyMode.pressed.size === 1) startArpeggio();
	keyMode.velocity = velocity;
	showHeldNotes();
}
function liftInKeyMode(id, at) {
	const held = keyMode.pressed.get(id);
	if (!held) return;
	keyMode.pressed.delete(id);
	for (const midi of held.midis) {
		keyMode.order.splice(keyMode.order.indexOf(midi), 1);
		if (!keyMode.arp) endKeyNote(midi, at);
	}
	// Keys pressed together go in together, once all of them are up.
	if (keyMode.step && !keyMode.pressed.size && keyMode.chord) {
		enterNotes(keyMode.chord);
		keyMode.chord = null;
	}
	showHeldNotes();
}
function liftAllInKeyMode() {
	for (const id of [...keyMode.pressed.keys()]) liftInKeyMode(id, now());
	setPedal(false);
	releaseAllKeys();
	keyMode.sounding.clear();
	keyMode.chord = null;
}
function setPedal(on) {
	keyMode.pedal = on;
	if (!on) for (const midi of [...keyMode.kept]) if (!keyMode.sounding.has(midi)) releaseKeyNote(midi, now());
	if (!on) keyMode.kept.clear();
	setPressed($("kmHold"), on);
}

/* ---- the arpeggio: steps on the song's grid while it plays, else from the first key ---- */
function startArpeggio() {
	keyMode.round = 0;
	const time = now() + 0.01;
	keyMode.next = time;
	if (!daw.playing) return;
	const { rate } = keyModeSettings();
	const beat = dawPosition();
	const wanted = Math.ceil((beat * 4) / rate - 0.12) * rate;
	keyMode.next = Math.max(time, now() + (wanted / 4 - beat) * secondsPerBeat());
}
function runArpeggio() {
	if (!keyMode.open || !keyMode.arp || !keyMode.pressed.size) return;
	const { way, rate, octaves } = keyModeSettings();
	const seconds = (rate / 4) * secondsPerBeat();
	const notes = arpeggioOf([...new Set(keyMode.order)], way, octaves).filter((midi) => midi <= 108);
	if (keyMode.next < now() - seconds) keyMode.next = now();
	for (; keyMode.next < now() + 0.1; keyMode.next += seconds) {
		const midi = notes[keyMode.round++ % notes.length];
		const clip = selectedNoteClip();
		const [when, length] = [keyMode.next, seconds * 0.82];
		startVoice(audioCtx, instrumentOutput(clip?.trk ?? null), {
			...playedInstrument(),
			midi,
			velocity: keyMode.velocity,
			when,
			seconds: length,
			level: 10 ** ((clip?.g || 0) / 20),
		});
		// Written where it sounds: a take counts what a player hears, which is later.
		if (noteTake.on) {
			takeNoteOn(midi, keyMode.velocity, when + outputLag());
			takeNoteOff(midi, when + length + outputLag());
		}
		keyMode.runs.push({ midi, from: when, to: when + length });
		keyMode.trail.push({ midi, from: when, to: when + length });
	}
}
setInterval(runArpeggio, 25);

/* ---- one note at a time ---- */
/** Puts notes at the place reached and goes on; without notes, a rest. A clip that is full grows by a bar or more. */
async function enterNotes(chord) {
	const { len } = keyModeSettings();
	// Notes that follow fast wait for the same clip.
	if (!selectedNoteClip())
		await (keyMode.making ??= newClipForNotes().finally(() => {
			keyMode.making = null;
		}));
	const clip = selectedNoteClip();
	const at = keyMode.place ?? 0;
	const added = chord.map(([midi, velocity]) => [+at.toFixed(3), +(len * 0.95).toFixed(3), midi, velocity]);
	const bars = Math.max(clip.src.bars || 1, loopableBars((at + len) / 4));
	const grown = {
		...deepCopy(clip),
		src: { ...deepCopy(clip.src), bars, notes: mergedNotes(clip.src.notes || [], added) },
	};
	if (bars > (clip.src.bars || 1)) grown.len = Math.max(clip.len, bars * 4);
	keyMode.place = +(at + len).toFixed(3);
	keyMode.put.push({ at, notes: added });
	if (chord.length || bars > (clip.src.bars || 1)) await commit({ ["clip:" + daw.sel]: grown });
	renderKeyMode();
}
async function newClipForNotes() {
	const { name, ...source } = playedInstrument();
	const at = Math.floor(dawPosition() / 4 + 1e-6) * 4;
	const [trackId, track] = createTrack(name);
	const id = createId();
	const src = { t: "notes", ...source, bars: 4, notes: [] };
	await commit({ ["trk:" + trackId]: track, ["clip:" + id]: { trk: trackId, at, len: 16, off: 0, name, src } });
	Object.assign(daw, { sel: id, trk: trackId });
	keyMode.place = 0;
}
function takeBackNotes() {
	const last = keyMode.put.pop();
	const clip = selectedNoteClip();
	if (!last || !clip) return;
	const gone = new Set(last.notes.map(String));
	keyMode.place = last.at;
	if (last.notes.length)
		updateNoteClip({ notes: clip.src.notes.filter((note) => !gone.has(String(note))) }).then(renderKeyMode);
	else renderKeyMode();
}

/* ---- playing along ---- */
/** The chosen clip's notes around `beat`, in the song's beats: [{beat, beats, midi, id}]. */
function notesToPlay(beat, ahead) {
	const clip = selectedNoteClip();
	if (!clip) return [];
	return notesInSong(clip, beat - 1, beat + ahead);
}
/** Whether a struck note is one the clip has here; undefined while nothing falls. */
function checkAlong(midi) {
	if (!daw.playing || noteTake.on) return undefined;
	const beat = dawPosition(outputLag());
	const due = notesToPlay(beat, 1).filter((note) => note.midi === midi && !keyMode.hits.has(note.id));
	const hit = due.find((note) => Math.abs(note.beat - beat) < HIT_BEATS);
	if (hit) keyMode.hits.add(hit.id);
	return !!hit;
}

/* ---- on the screen ---- */
const placeOfKey = (midi) => {
	const key = keyMode.layout.find((one) => one.midi === midi);
	return key ? [key.x, key.width] : null;
};
/** White keys as wide as a finger, over as many octaves as fit, the played ones in the middle. */
function layOutModeKeys(width, height) {
	const count = clamp(Math.round(width / 38), 10, 52);
	const whiteWidth = width / count;
	const reach = keyModeSettings().mode === "scale" ? 48 : 29;
	const spare = Math.max(0, Math.round(((count / 7) * 12 - reach) / 24)) * 12;
	const keys = [];
	for (let midi = Math.max(12, keyMode.base - spare), i = 0; i < count && midi <= 108; midi++) {
		const black = isBlackKey(midi);
		keys.push({
			midi,
			black,
			x: black ? i * whiteWidth - whiteWidth * 0.31 : i * whiteWidth,
			width: black ? whiteWidth * 0.62 : whiteWidth,
			height: black ? height * 0.61 : height,
		});
		if (!black) i++;
	}
	return keys;
}

const typedLetter = (code) =>
	({ Comma: ",", Period: ".", Slash: "/", Semicolon: ";" })[code] ?? code.replace(/^(Key|Digit)/, "");

function drawModeKeys() {
	const canvas = $("kmKeys");
	const [pen, width, height, pixelRatio] = fitCanvas(canvas);
	if (!width) return;
	const [cssWidth, cssHeight] = [width / pixelRatio, height / pixelRatio];
	pen.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
	keyMode.layout = layOutModeKeys(cssWidth, cssHeight);
	const { mode, scale } = keyModeSettings();
	const place = playedPlace();
	const inScale = new Set(PLAYED_SCALES[scale][1].map((step) => mod(step + place.key, 12)));
	const letters = new Map();
	if (mode !== "chord")
		for (const code of TYPED_ROWS.toReversed().flat()) {
			const typed = typedNotes(code, mode, place, keyMode.base);
			if (typed) letters.set(typed.midis[0], typedLetter(code));
		}
	const time = now();
	const running = new Set(keyMode.runs.filter((run) => run.from <= time && time < run.to).map((run) => run.midi));
	keyMode.runs = keyMode.runs.filter((run) => run.to > time);
	const waiting = new Set(
		daw.playing
			? notesToPlay(dawPosition(outputLag()), 0.02)
					.filter((note) => note.beat + note.beats > dawPosition(outputLag()))
					.map((note) => note.midi)
			: [],
	);
	pen.fillStyle = "#0b0c0e";
	pen.fillRect(0, 0, cssWidth, cssHeight);
	pen.textAlign = "center";
	for (const black of [false, true])
		for (const key of keyMode.layout) {
			if (key.black !== black) continue;
			const lit = keyMode.sounding.has(key.midi) || keyMode.kept.has(key.midi) || running.has(key.midi);
			const member = inScale.has(key.midi % 12);
			const dim = mode !== "piano" && !member;
			pen.fillStyle = lit
				? "#86f0a8"
				: waiting.has(key.midi)
					? "#4aaef5"
					: black
						? dim
							? "#131518"
							: "#1f2328"
						: dim
							? "#8a9099"
							: "#eceef1";
			roundedRect(pen, key.x + 0.75, -5, key.width - 1.5, key.height + (black ? 5 : 3), black ? 5 : 6);
			pen.fill();
			if (!lit) {
				// A light edge above, a shade below: the keys stand up.
				pen.fillStyle = black ? "#ffffff17" : "#00000012";
				roundedRect(pen, key.x + 3, black ? -4 : key.height - 12, key.width - 6, black ? key.height - 6 : 9, 3);
				pen.fill();
			}
			const centre = key.x + key.width / 2;
			if (member) {
				pen.fillStyle = key.midi % 12 === place.key ? "#ff7a33" : black ? "#7fd6a0" : "#2f9a5a";
				pen.beginPath();
				pen.arc(centre, key.height - (black ? 34 : 52), key.midi % 12 === place.key ? 4 : 2.8, 0, 7);
				pen.fill();
			}
			const letter = letters.get(key.midi);
			if (letter && key.width > 13) {
				pen.fillStyle = lit ? "#0d2416" : black ? "#dfe3e9" : "#3f4650";
				pen.font = "600 13px ui-monospace,monospace";
				pen.fillText(letter, centre, key.height - (black ? 13 : 30));
			}
			if (!black && key.midi % 12 === 0) {
				pen.fillStyle = lit ? "#0d2416" : "#6b727d";
				pen.font = "500 10.5px -apple-system,sans-serif";
				pen.fillText(octaveName(key.midi), centre, key.height - 11);
			}
		}
	pen.textAlign = "start";
	pen.setTransform(1, 0, 0, 1, 0, 0);
}

/** While the song plays, the clip's notes fall onto the keys; else what was played rises from them and fades. */
function drawFalling() {
	const [pen, width, height, pixelRatio] = fitCanvas($("kmFall"));
	if (!width) return;
	pen.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
	const [cssWidth, cssHeight] = [width / pixelRatio, height / pixelRatio];
	pen.clearRect(0, 0, cssWidth, cssHeight);
	for (const key of keyMode.layout)
		if (!key.black && key.midi % 12 === 0) {
			pen.fillStyle = "#ffffff0d";
			pen.fillRect(key.x, 0, 1, cssHeight);
		}
	const falling = daw.playing && !!selectedNoteClip();
	if (falling) {
		const beat = dawPosition(outputLag());
		const perBeat = cssHeight / FALL_BEATS;
		for (let line = Math.ceil(beat); line < beat + FALL_BEATS; line++) {
			pen.fillStyle = line % 4 ? "#ffffff0a" : "#ffffff1f";
			pen.fillRect(0, cssHeight - (line - beat) * perBeat, cssWidth, 1);
		}
		for (const note of notesToPlay(beat, FALL_BEATS)) {
			const spot = placeOfKey(note.midi);
			if (!spot) continue;
			const bottom = cssHeight - (note.beat - beat) * perBeat;
			const tall = Math.max(6, note.beats * perBeat - 2);
			pen.fillStyle = keyMode.hits.has(note.id) ? "#86f0a8" : isBlackKey(note.midi) ? "#2f7fbd" : "#4aaef5";
			roundedRect(pen, spot[0] + 2, bottom - tall, spot[1] - 4, tall, 5);
			pen.fill();
		}
	}
	const time = now();
	const speed = cssHeight / 3;
	keyMode.trail = keyMode.trail.filter((note) => note.to == null || time - note.to < 3).slice(-400);
	for (const note of keyMode.trail) {
		const spot = placeOfKey(note.midi);
		if (!spot || note.from > time) continue;
		const bottom = cssHeight - (note.to == null ? 0 : Math.max(0, time - note.to) * speed);
		const top = cssHeight - (time - note.from) * speed;
		pen.globalAlpha = (falling ? 0.35 : 0.9) * clamp(bottom / cssHeight, 0, 1);
		pen.fillStyle = note.right === false ? "#ffb02e" : "#86f0a8";
		roundedRect(pen, spot[0] + 3, top, spot[1] - 6, Math.max(3, bottom - top), 5);
		pen.fill();
	}
	pen.globalAlpha = 1;
	pen.setTransform(1, 0, 0, 1, 0, 0);
}

function showHeldNotes() {
	const midis = [...new Set([...keyMode.pressed.values()].flatMap(({ midis }) => midis))].sort((a, b) => a - b);
	const chord = nameOfChord(midis);
	$("kmName").textContent = chord || (midis.length === 1 ? NOTE_NAMES[midis[0] % 12] : "");
	$("kmNotes").textContent = midis.map(noteName).join("  ");
	const held = new Set([...keyMode.pressed.values()].map((one) => one.chord));
	for (const [i, pad] of [...$("kmChords").children].entries()) pad.classList.toggle("held", held.has(i));
}

function renderKeyMode() {
	if (!keyMode.open) return;
	const settings = keyModeSettings();
	const place = playedPlace();
	document.querySelectorAll("[data-km]").forEach((button) => setPressed(button, button.dataset.km === settings.mode));
	$("kmKey").value = String(place.key);
	$("kmScale").value = settings.scale;
	$("kmArpWay").value = settings.way;
	$("kmArpRate").value = String(settings.rate);
	$("kmArpOct").value = String(settings.octaves);
	$("kmLen").value = String(settings.len);
	$("kmSound").value = selectedNoteClip() ? instrumentOf(selectedNoteClip().src) : keyState.sound;
	setPressed($("kmArp"), keyMode.arp);
	setPressed($("kmStep"), keyMode.step);
	document.querySelector(".kmarp").classList.toggle("on", keyMode.arp);
	document.querySelector(".kmstep").classList.toggle("on", keyMode.step);
	$("kmOct").textContent = octaveName(keyMode.base);
	$("kmBpm").textContent = `${Math.round(projectBpm())} BPM`;
	$("kmBack").disabled = !keyMode.put.length;
	const chords =
		settings.mode === "chord"
			? Array.from({ length: 7 }, (_, degree) => {
					const midis = playedChord(degree, place, 3, keyMode.base + 14);
					const letter = typedLetter(TYPED_ROWS[1][degree]);
					const pad = el(
						"button",
						{ type: "button" },
						el("b", { textContent: nameOfChord(midis).replace(/\/.*/, "") }),
						el("small", { textContent: letter }),
					);
					pad.onpointerdown = (event) => {
						event.preventDefault();
						pad.setPointerCapture?.(event.pointerId);
						pressInKeyMode("pad" + event.pointerId, midis, keyState.velocity, eventTime(event), degree);
					};
					pad.onpointerup = pad.onpointercancel = (event) =>
						liftInKeyMode("pad" + event.pointerId, eventTime(event));
					return pad;
				})
			: [];
	$("kmChords").replaceChildren(...chords);
	const clip = selectedNoteClip();
	$("kmSay").textContent = keyMode.step
		? clip
			? `「${clip.name}」の ${Math.floor((keyMode.place ?? 0) / 16) + 1} 小節目 ${+(((keyMode.place ?? 0) % 16) / 4 + 1).toFixed(2)} 拍目に置きます。`
			: "弾くと、新しいクリップができて、最初の音が入ります。"
		: {
				piano: "下の段は Z から、上の段は Q から。黒鍵はその1つ上の列です。",
				scale: "選んだキーの音だけが並びます。列が1つ上がると、1オクターブ上がります。",
				chord: "A から J で3つの音、Q から U で4つの音、Z から M でベースが鳴ります。",
			}[settings.mode];
	showHeldNotes();
}

function tickKeyMode() {
	if (!keyMode.open) return;
	drawModeKeys();
	drawFalling();
	setPressed($("kmRec"), noteTake.on);
	setButtonIcon($("kmPlay"), daw.playing ? "stop" : "play", daw.playing ? "止める" : "再生");
	const count = countInBeats();
	const said = noteTake.on ? (count ? String(count) : `${noteTake.notes.length} 音`) : "録音";
	if ($("kmRec").lastChild.textContent !== said) $("kmRec").lastChild.textContent = said;
	if (audioCtx) lastActiveAt = performance.now(); // The first note must not wait for the sound engine to wake.
	requestAnimationFrame(tickKeyMode);
}

function openKeyMode() {
	if (keyMode.open) return;
	releaseAllKeys();
	showPage("daw");
	daw.view = "edit";
	Object.assign(keyMode, { open: true, place: null, put: [], trail: [], runs: [] });
	if (!$("kmSound").options.length)
		$("kmSound").append(...[...$("rSound").children].map((part) => part.cloneNode(true)));
	followChosenClip();
	keyMode.base = clamp(keyState.base - 12, 24, 72);
	$("keymode").showModal();
	$("keymode").focus();
	ensureAudio();
	renderKeyMode();
	tickKeyMode();
}
function closeKeyMode() {
	if (!keyMode.open) return;
	liftAllInKeyMode();
	keyMode.open = false;
	if ($("keymode").open) $("keymode").close();
	renderDaw();
}

const shiftKeyMode = (octaves) => {
	liftAllInKeyMode();
	keyMode.base = clamp(keyMode.base + octaves * 12, 12, 84);
	renderKeyMode();
};
function chooseStepMode(on) {
	keyMode.step = on;
	keyMode.arp = on ? false : keyMode.arp;
	keyMode.place ??= 0;
	liftAllInKeyMode();
	renderKeyMode();
}

/* ---- hands ---- */
// On the window: some browsers take the focus out of the dialog when a button in it is pressed.
const isForKeyMode = (event) =>
	keyMode.open && [null, $("keymode")].includes(event.target.closest?.("dialog[open]") ?? null);
addEventListener("keydown", (event) => {
	if (!isForKeyMode(event)) return;
	if (event.metaKey || event.ctrlKey || event.altKey || event.target.tagName === "SELECT") return;
	const act = {
		Space: () => setPedal(true),
		Enter: () => $(event.shiftKey ? "kmRec" : "kmPlay").click(),
		Backspace: () => keyMode.step && takeBackNotes(),
		ArrowLeft: () => shiftKeyMode(-1),
		ArrowRight: () => (keyMode.step && !event.shiftKey ? enterNotes([]) : shiftKeyMode(1)),
		ArrowUp: () => shiftKeyMode(1),
		ArrowDown: () => shiftKeyMode(-1),
	}[event.code];
	if (act) {
		event.preventDefault();
		if (!event.repeat) act();
		return;
	}
	const typed = typedNotes(event.code, keyModeSettings().mode, playedPlace(), keyMode.base);
	if (!typed) return;
	event.preventDefault();
	if (!event.repeat) pressInKeyMode(event.code, typed.midis, keyState.velocity, eventTime(event), typed.chord ?? null);
});
addEventListener("keyup", (event) => {
	if (!keyMode.open) return;
	if (event.code === "Space") setPedal(false);
	liftInKeyMode(event.code, eventTime(event));
});
addEventListener("blur", () => keyMode.open && liftAllInKeyMode());
onPlayedNote((note) => {
	if (!keyMode.open) return false;
	if (note.on)
		pressInKeyMode("midi" + note.note, [note.note], clamp(Math.round(note.velocity * 127), 1, 127), note.at);
	else liftInKeyMode("midi" + note.note, note.at);
	return true;
});

{
	const canvas = $("kmKeys");
	const keyUnder = (event) => {
		const rect = canvas.getBoundingClientRect();
		const [x, y] = [event.clientX - rect.left, clamp(event.clientY - rect.top, 0, rect.height - 1)];
		const under = (key) => x >= key.x && x < key.x + key.width && y < key.height;
		const key =
			keyMode.layout.find((one) => one.black && under(one)) ??
			keyMode.layout.find((one) => !one.black && under(one));
		return (
			key && {
				midi: key.midi,
				velocity: Math.max(1, Math.round(keyState.velocity * (0.5 + 0.5 * Math.min(1, y / key.height / 0.7)))),
			}
		);
	};
	const fingers = new Map();
	const play = (event) => {
		const key = keyUnder(event);
		if ((key?.midi ?? null) === fingers.get(event.pointerId)) return;
		liftInKeyMode("finger" + event.pointerId, eventTime(event));
		fingers.set(event.pointerId, key?.midi ?? null);
		if (key) pressInKeyMode("finger" + event.pointerId, [key.midi], key.velocity, eventTime(event));
	};
	canvas.onpointerdown = (event) => {
		if (event.button) return;
		event.preventDefault();
		canvas.setPointerCapture?.(event.pointerId);
		play(event);
	};
	canvas.onpointermove = (event) => fingers.has(event.pointerId) && play(event);
	canvas.onpointerup = canvas.onpointercancel = (event) => {
		fingers.delete(event.pointerId);
		liftInKeyMode("finger" + event.pointerId, eventTime(event));
	};
}

$("kmKey").append(...NOTE_NAMES.map((name, i) => el("option", { value: i, textContent: name })));
$("kmScale").append(
	...Object.entries(PLAYED_SCALES).map(([value, [name]]) => el("option", { value, textContent: name })),
);
$("kmArpWay").append(
	...Object.entries(ARPEGGIO_WAYS).map(([value, name]) => el("option", { value, textContent: name })),
);
$("kmArpRate").append(
	...NOTE_LENGTHS.filter(([steps]) => steps <= 4).map(([value, name]) => el("option", { value, textContent: name })),
);
$("kmArpOct").append(...[1, 2, 3].map((value) => el("option", { value, textContent: `${value} オクターブ` })));
$("kmLen").append(...NOTE_LENGTHS.map(([value, name]) => el("option", { value, textContent: name })));
document.querySelectorAll("[data-km]").forEach(
	(button) =>
		(button.onclick = () => {
			liftAllInKeyMode();
			setKeyMode({ mode: button.dataset.km });
		}),
);
$("kmKey").onchange = () =>
	commit({ vkey: { mode: "major", ...(project.vkey || {}), key: +$("kmKey").value } }, false).then(renderKeyMode);
$("kmScale").onchange = () => setKeyMode({ scale: $("kmScale").value });
$("kmArpWay").onchange = () => setKeyMode({ way: $("kmArpWay").value });
$("kmArpRate").onchange = () => setKeyMode({ rate: +$("kmArpRate").value });
$("kmArpOct").onchange = () => setKeyMode({ octaves: +$("kmArpOct").value });
$("kmLen").onchange = () => setKeyMode({ len: +$("kmLen").value });
$("kmSound").onchange = () => {
	const choice = $("kmSound").value;
	if (selectedNoteClip()) updateNoteClip(instrumentSource(choice)).then(renderKeyMode);
	else keyState.sound = choice;
};
$("kmArp").onclick = () => {
	liftAllInKeyMode();
	keyMode.arp = !keyMode.arp;
	keyMode.step = false;
	renderKeyMode();
};
$("kmStep").onclick = () => chooseStepMode(!keyMode.step);
$("kmHold").onclick = () => setPedal(!keyMode.pedal);
$("kmBack").onclick = takeBackNotes;
$("kmRest").onclick = () => enterNotes([]);
$("kmDown").onclick = () => shiftKeyMode(-1);
$("kmUp").onclick = () => shiftKeyMode(1);
$("kmPlay").onclick = () => {
	keyMode.hits.clear();
	if (daw.playing) stopDaw();
	else playDaw();
};
$("kmRec").onclick = toggleNoteTake;
$("kmHelpB").onclick = () =>
	showToast(
		"Space でのばす、Enter で伴奏、Shift + Enter で録音、矢印でオクターブ。1音ずつ入力では、→ が休符、Backspace で1つ戻ります。",
	);
$("kmX").onclick = closeKeyMode;
$("keymode").onclose = closeKeyMode;
for (const id of ["dKeyMode", "rKeyMode"]) $(id).onclick = openKeyMode;
