// The keyboard on the screen, and the computer's keys as one. Notes from either, or from a MIDI keyboard, play the chosen
// melody clip's instrument and are recorded while a take runs.

const keysCanvas = $("keys");
const keyState = {
	base: 60, // The note of the key A.
	velocity: 100,
	typing: true,
	sound: "bubble",
	voices: new Map(),
	pointers: new Map(),
	typed: new Map(),
	clip: null,
	layout: null,
};

const TYPED_NOTES = {
	KeyA: 0,
	KeyW: 1,
	KeyS: 2,
	KeyE: 3,
	KeyD: 4,
	KeyF: 5,
	KeyT: 6,
	KeyG: 7,
	KeyY: 8,
	KeyH: 9,
	KeyU: 10,
	KeyJ: 11,
	KeyK: 12,
	KeyO: 13,
	KeyL: 14,
	KeyP: 15,
	Semicolon: 16,
};
const TYPED_LETTERS = Object.fromEntries(
	Object.entries(TYPED_NOTES).map(([code, step]) => [step, code === "Semicolon" ? ";" : code.slice(3)]),
);
const isBlackKey = (midi) => [1, 3, 6, 8, 10].includes(mod(midi, 12));
const octaveName = (midi) => "C" + (Math.floor(midi / 12) - 1);
const isKeyboardShown = () => currentPage === "daw" && (daw.view || "edit") === "edit" && !!daw.keys;

/** What a played note sounds like: the chosen melody clip's instrument, or the one chosen for the keyboard. */
function playedInstrument() {
	const clip = selectedNoteClip();
	const { sound, p: shape } = clip ? clip.src : instrumentSource(keyState.sound);
	const choice = instrumentOf({ sound, p: shape });
	return {
		sound: sound || "lead",
		...(shape ? { p: deepCopy(shape) } : {}),
		name:
			INSTRUMENT_PRESETS[choice]?.[0] ?? $("rSound").querySelector(`[value="${choice}"]`)?.textContent ?? "メロディ",
	};
}

const instrumentOutput = (trackId) => (trackId && channelStrips.get(trackId)?.in) || sourceInput("daw");

function pressKey(midi, velocity = keyState.velocity, at = now()) {
	if (midi < 12 || midi > 108) return;
	ensureAudio();
	const clip = selectedNoteClip();
	keyState.voices.get(midi)?.stop(now());
	keyState.voices.set(
		midi,
		startVoice(audioCtx, instrumentOutput(clip?.trk ?? null), {
			...playedInstrument(),
			midi,
			velocity,
			when: now(),
			level: 10 ** ((clip?.g || 0) / 20),
		}),
	);
	if (noteTake.on) takeNoteOn(midi, velocity, at);
	needsRedraw = true;
}

function releaseKey(midi, at = now()) {
	keyState.voices.get(midi)?.stop(now());
	keyState.voices.delete(midi);
	if (noteTake.on) takeNoteOff(midi, at);
	needsRedraw = true;
}

function releaseAllKeys() {
	for (const midi of [...keyState.voices.keys()]) releaseKey(midi);
	keyState.pointers.clear();
	keyState.typed.clear();
}

addEventListener("blur", releaseAllKeys);

// The sound engine sleeps after a silence; a keyboard in view keeps it awake, so that the first note is not late.
setInterval(() => {
	if (audioCtx && isKeyboardShown() && !document.hidden) lastActiveAt = performance.now();
}, 5000);

onPlayedNote((note) => {
	if (currentPage !== "daw") return false;
	if (note.on) pressKey(note.note, clamp(Math.round(note.velocity * 127), 1, 127), note.at);
	else releaseKey(note.note, note.at);
	return true;
});

/** When an event happened in audio time: a busy page hands events over late. */
const eventTime = (event) => now() - clamp(performance.now() - event.timeStamp, 0, 150) / 1000;

const shiftKeyboard = (octaves) => {
	releaseAllKeys();
	keyState.base = clamp(keyState.base + octaves * 12, 24, 84);
	renderKeyboard();
};

addEventListener(
	"keydown",
	(event) => {
		if (currentPage !== "daw" || isTyping(event) || event.metaKey || event.ctrlKey || event.altKey) return;
		if (event.target.tagName === "TEXTAREA") return;
		if (event.code === "KeyR" && !event.shiftKey && (daw.view || "edit") === "edit") {
			event.preventDefault();
			if (!event.repeat) toggleNoteTake();
			return;
		}
		if (!isKeyboardShown() || !keyState.typing) return;
		const step = TYPED_NOTES[event.code];
		if (step == null && !/^Key[ZXCV]$/.test(event.code)) return;
		event.preventDefault();
		if (event.code === "KeyZ" || event.code === "KeyX") shiftKeyboard(event.code === "KeyZ" ? -1 : 1);
		else if (event.code === "KeyC" || event.code === "KeyV")
			setKeyVelocity(keyState.velocity + (event.code === "KeyC" ? -10 : 10));
		else if (!event.repeat) {
			keyState.typed.set(event.code, keyState.base + step);
			pressKey(keyState.base + step, keyState.velocity, eventTime(event));
		}
	},
	true,
);

addEventListener("keyup", (event) => {
	const midi = keyState.typed.get(event.code);
	if (midi == null) return;
	keyState.typed.delete(event.code);
	releaseKey(midi, eventTime(event));
});

const strengthInput = el("input", { type: "range", min: 1, max: 127, step: 1, value: 100, ariaLabel: "弾く強さ" });
strengthInput.oninput = () => {
	keyState.velocity = +strengthInput.value;
};
strengthInput.ondblclick = () => setKeyVelocity(100);
{
	const dial = createKnob(strengthInput, "強さ", (value) => String(Math.round(value)));
	dial.classList.add("row1");
	$("kVel").append(dial);
}

function setKeyVelocity(value) {
	keyState.velocity = clamp(value, 1, 127);
	strengthInput.value = keyState.velocity;
}

/** Places the keys: at least one octave above the key A, and lower ones where there is room. */
function layOutKeys(width, height) {
	const count = clamp(Math.round(width / 40), 9, 36);
	const whiteWidth = width / count;
	const octavesBelow = count >= 22 ? 1 : 0;
	const keys = [];
	let midi = Math.max(12, keyState.base - octavesBelow * 12);
	for (let i = 0; i < count && midi <= 108; midi++) {
		if (isBlackKey(midi))
			keys.push({
				midi,
				black: true,
				x: i * whiteWidth - whiteWidth * 0.31,
				width: whiteWidth * 0.62,
				height: height * 0.6,
			});
		else keys.push({ midi, black: false, x: i++ * whiteWidth, width: whiteWidth, height });
	}
	return keys;
}

function drawKeyboard() {
	const [pen, width, height, pixelRatio] = fitCanvas(keysCanvas);
	if (!width) return;
	pen.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
	const cssWidth = width / pixelRatio;
	const cssHeight = height / pixelRatio;
	keyState.layout = layOutKeys(cssWidth, cssHeight);
	pen.fillStyle = "#0b0c0e";
	pen.fillRect(0, 0, cssWidth, cssHeight);
	pen.textAlign = "center";
	for (const black of [false, true])
		for (const key of keyState.layout) {
			if (key.black !== black) continue;
			const lit = keyState.voices.has(key.midi);
			const inScale = daw.scale?.has(key.midi % 12);
			pen.fillStyle = lit ? "#86f0a8" : black ? "#1b1e22" : "#e4e6ea";
			roundedRect(pen, key.x + 0.75, -4, key.width - 1.5, key.height + (black ? 4 : 3), black ? 4 : 5);
			pen.fill();
			if (black && !lit) {
				pen.fillStyle = "#ffffff14";
				roundedRect(pen, key.x + 3.5, -4, key.width - 7, key.height - 4, 3);
				pen.fill();
			}
			const centre = key.x + key.width / 2;
			if (inScale) {
				pen.fillStyle = black ? "#7fd6a0" : "#2f9a5a";
				pen.beginPath();
				pen.arc(centre, key.height - (black ? 28 : 46), 2.6, 0, 7);
				pen.fill();
			}
			const letter = keyState.typing ? TYPED_LETTERS[key.midi - keyState.base] : null;
			if (letter) {
				pen.fillStyle = lit ? "#0d2416" : black ? "#cfd4db" : "#4b525c";
				pen.font = "600 12px ui-monospace,monospace";
				pen.fillText(letter, centre, key.height - (black ? 11 : 26));
			}
			if (!black && key.midi % 12 === 0) {
				pen.fillStyle = lit ? "#0d2416" : "#7a818c";
				pen.font = "500 10.5px -apple-system,sans-serif";
				pen.fillText(octaveName(key.midi), centre, key.height - 10);
			}
		}
	pen.textAlign = "start";
	pen.setTransform(1, 0, 0, 1, 0, 0);
	const count = countInBeats();
	const label = noteTake.on ? (count ? String(count) : `${noteTake.notes.length} 音`) : "";
	if ($("kCount").textContent !== label) $("kCount").textContent = label;
	$("kCount").classList.toggle("wait", !!count);
}

const keyAtEvent = (event) => {
	const rect = keysCanvas.getBoundingClientRect();
	const x = event.clientX - rect.left;
	const y = clamp(event.clientY - rect.top, 0, rect.height - 1);
	const under = (key) => x >= key.x && x < key.x + key.width && y < key.height;
	const layout = keyState.layout || [];
	const key = layout.find((one) => one.black && under(one)) ?? layout.find((one) => !one.black && under(one));
	// Struck near its front edge a key is loudest, as on a touch instrument.
	return key
		? { midi: key.midi, velocity: Math.round(keyState.velocity * (0.5 + 0.5 * Math.min(1, y / key.height / 0.7))) }
		: null;
};

keysCanvas.onpointerdown = (event) => {
	if (event.button) return;
	event.preventDefault();
	try {
		keysCanvas.setPointerCapture(event.pointerId);
	} catch {}
	const key = keyAtEvent(event);
	keyState.pointers.set(event.pointerId, key?.midi ?? null);
	if (key) pressKey(key.midi, Math.max(1, key.velocity), eventTime(event));
};

keysCanvas.onpointermove = (event) => {
	if (!keyState.pointers.has(event.pointerId)) return;
	const was = keyState.pointers.get(event.pointerId);
	const key = keyAtEvent(event);
	if ((key?.midi ?? null) === was) return;
	if (was != null) releaseKey(was, eventTime(event));
	keyState.pointers.set(event.pointerId, key?.midi ?? null);
	if (key) pressKey(key.midi, Math.max(1, key.velocity), eventTime(event));
};

keysCanvas.onpointerup = keysCanvas.onpointercancel = (event) => {
	const midi = keyState.pointers.get(event.pointerId);
	keyState.pointers.delete(event.pointerId);
	if (midi != null) releaseKey(midi, eventTime(event));
};

/** Moves the keyboard to where a newly chosen clip's notes lie. */
function followChosenClip() {
	if (keyState.clip === daw.sel) return;
	keyState.clip = daw.sel;
	const clip = selectedNoteClip();
	if (!clip) return;
	const pitches = (clip.src.notes || []).map((note) => note[2]).sort((one, other) => one - other);
	const middle = pitches.length ? pitches[pitches.length >> 1] : ["bass", "sub"].includes(clip.src.sound) ? 36 : 60;
	keyState.base = clamp(Math.floor(middle / 12) * 12, 24, 84);
}

/** The pane below the timeline shows either the keyboard or the piano roll. */
function renderKeyboard() {
	const clip = selectedNoteClip();
	const shown = isKeyboardShown();
	if (!shown && keyState.voices.size) releaseAllKeys();
	if (shown) followChosenClip();
	$("rollBox").hidden = (daw.view || "edit") !== "edit" || (!daw.keys && !clip);
	$("v-daw").classList.toggle("playing-keys", shown);
	for (const part of document.querySelectorAll("#rollBox [data-face]"))
		part.hidden = (part.dataset.face === "keys") !== shown;
	setPressed($("rKeys"), shown);
	setPressed($("rRoll"), !shown);
	$("rRoll").disabled = !clip;
	setPressed($("dKeys"), shown);
	setPressed($("kType"), keyState.typing);
	setPressed($("dRec"), noteTake.on);
	setPressed($("kClick"), takeSettings.click);
	// The MT-40's sounds are what they are, and the microKORG's are set on its own page.
	$("rTone").disabled = !clip || isMt40Sound(clip.src.sound) || isMkSound(clip.src.sound);
	$("rSound").value = clip ? instrumentOf(clip.src) : keyState.sound;
	$("kOct").textContent = octaveName(keyState.base);
	needsRedraw = true;
}

const showKeyboard = (on) => {
	daw.keys = on;
	renderDaw();
};
$("dKeys").onclick = () => {
	daw.view = "edit";
	showKeyboard(!isKeyboardShown());
};
$("rKeys").onclick = () => showKeyboard(true);
$("rRoll").onclick = () => showKeyboard(false);
$("kDown").onclick = () => shiftKeyboard(-1);
$("kUp").onclick = () => shiftKeyboard(1);
$("kType").onclick = () => {
	keyState.typing = !keyState.typing;
	renderKeyboard();
};
$("kClick").onclick = () => {
	takeSettings.click = !takeSettings.click;
	renderKeyboard();
};
$("kBars").onchange = (event) => {
	takeSettings.countIn = +event.target.value;
};
$("kGrid").onchange = (event) => {
	takeSettings.grid = +event.target.value;
};

$("rSound")
	.querySelector("[data-more]")
	.append(
		...Object.entries(INSTRUMENT_PRESETS).map(([key, [name]]) => el("option", { value: key, textContent: name })),
	);
$("rSound")
	.querySelector("[data-mt40]")
	.append(
		...MT40_NAMES.map((name, i) => el("option", { value: `mt40-${i + 1}`, textContent: name })),
		...[
			["mt40-bass", "キーボード ベース"],
			["mt40-bass-long", "キーボード 伴奏のベース"],
			["mt40-bass-short", "キーボード 伴奏のベース（短い）"],
			["mt40-drums", "キーボード ドラム"],
		].map(([value, textContent]) => el("option", { value, textContent })),
	);
$("rSound")
	.querySelector("[data-mk]")
	.append(
		// Those that only sound while somebody speaks are left out.
		...MK_PROGRAMS.flatMap((program, i) =>
			isMkMute(cleanMkProgram(program)) ? [] : [el("option", { value: `mk-${i + 1}`, textContent: program.name })],
		),
		el("option", { value: "microkorg", textContent: "シンセサイザー: 自分の音", hidden: true }),
	);
$("rSound").onchange = (event) => {
	const choice = event.target.value;
	event.target.blur(); // Otherwise the next letters played would search the menu.
	const source = instrumentSource(choice);
	if (selectedNoteClip()) updateNoteClip(source);
	else keyState.sound = choice;
	previewNote(source.sound, keyState.base, source.p ?? null);
	renderKeyboard();
};
