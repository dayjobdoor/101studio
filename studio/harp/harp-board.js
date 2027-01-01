// The harmonica on the screen: every hole with what it gives blown, drawn and bent. It lights what is heard, and plays by
// hand: press a hole, pull it up or down to bend, or use the keys 1 to 0 (blow) and Q to P (draw).

/** The hand on the board; `held` are the notes of the keys that are down, the last one pressed last. */
const harpHand = { voice: null, note: null, down: 0, timer: 0, held: new Map() };
/** What sounds or is heard now: `{place, midi}`; `place` as `locateHarpNote` answers. */
const harpLive = { place: null, midi: null, quiet: 0, shown: "" };
const harpBoard = { made: "", holes: [], cells: new Map(), marker: null, shown: "" };

/** The keys' codes by hole, for blowing and for drawing. */
const HARP_BLOW_KEYS = "Digit1 Digit2 Digit3 Digit4 Digit5 Digit6 Digit7 Digit8 Digit9 Digit0 Minus Equal".split(" ");
const HARP_DRAW_KEYS = "KeyQ KeyW KeyE KeyR KeyT KeyY KeyU KeyI KeyO KeyP BracketLeft BracketRight".split(" ");

const harpNoteLabel = (midi) => {
	const { step, alter } = spellMidi(midi, spellingForHarp());
	return LETTERS[step] + (alter > 0 ? "♯" : alter < 0 ? "♭" : "");
};
/** Flats for the harmonicas in flat keys and for the blue notes of the others. */
const spellingForHarp = () => mod((harpLowest(harpSettings().key) - 60) * 7 + 5, 12) - 5;

/** A note of the board in words, for its label: "4番を吸って半音下げる D♭5". */
function harpNoteWords({ hole, breath, bend, over, slide, midi }) {
	const how = over
		? breath === "blow"
			? "吹いてオーバーブロー"
			: "吸ってオーバードロー"
		: (breath === "blow" ? "吹く" : "吸う") +
			(slide ? "（レバーを押す）" : bend ? ["", "（半音下げる）", "（全音下げる）", "（1音半下げる）"][bend] : "");
	return `${hole}番 ${how} ${harpNoteLabel(midi)}${Math.floor(midi / 12) - 1}`;
}

/** The rows from top to bottom, each `[class, how to find its note in a hole]`; `null` is the row of holes. */
function harpRows(kind, over) {
	const at = (breath, bend) => (hole) =>
		hole[breath] != null && bend <= hole[breath + "Bend"] ? { midi: hole[breath] - bend, breath, bend } : null;
	const beyond = (breath) => (hole) =>
		hole["over" + breath] == null ? null : { midi: hole["over" + breath], breath, over: true };
	const slid = (breath, key) => (hole) => ({ midi: hole[key], breath, slide: true });
	if (kind === "chromatic")
		return [slid("blow", "slideBlow"), at("blow", 0), null, at("draw", 0), slid("draw", "slideDraw")];
	if (kind === "tremolo") return [at("blow", 0), null, at("draw", 0)];
	return [
		...(over ? [beyond("draw")] : []),
		at("blow", 2),
		at("blow", 1),
		at("blow", 0),
		null,
		at("draw", 0),
		at("draw", 1),
		at("draw", 2),
		at("draw", 3),
		...(over ? [beyond("blow")] : []),
	];
}

function renderHarpBoard() {
	const { kind, key, over } = harpSettings();
	const signature = [kind, key, over].join();
	if (harpBoard.made === signature) return;
	harpBoard.made = signature;
	// What sounds has its hole on the harmonica before: the new one may have no such hole.
	harpHand.held.clear();
	liftHarpNote();
	Object.assign(harpLive, { place: null, midi: null, holes: null });
	harpBoard.shown = "";
	harpBoard.holes = harpHoles(kind, key);
	harpBoard.cells.clear();
	const rows = harpRows(kind, over);
	const isMain = (row) => {
		const middle = rows.indexOf(null);
		return Math.abs(rows.indexOf(row) - middle) === 1;
	};
	const small = kind === "chromatic" ? "clamp(20px, 3.4vh, 32px)" : "clamp(15px, 2.35vh, 23px)";
	const grid = el("div", { className: "hpb" });
	grid.style.setProperty(
		"--rows",
		rows.map((row) => (!row ? "20px" : isMain(row) ? "clamp(28px, 4.7vh, 44px)" : small)).join(" "),
	);
	for (const hole of harpBoard.holes) {
		const column = el("div", { className: "hpo" });
		for (const row of rows) {
			if (!row) {
				column.append(el("i", { textContent: hole.hole }));
				continue;
			}
			const found = row(hole);
			if (!found) {
				column.append(el("span"));
				continue;
			}
			const note = { hole: hole.hole, bend: 0, over: false, slide: false, ...found };
			const button = el("button", {
				className: `${found.breath === "blow" ? "bl" : "dr"}${isMain(row) ? " main" : ""}`,
				textContent: harpNoteLabel(found.midi),
				ariaLabel: harpNoteWords(note),
				tabIndex: harpBoard.cells.size ? -1 : 0,
			});
			button.harpNote = note;
			harpBoard.cells.set(harpCellKey(note), button);
			column.append(button);
		}
		grid.append(column);
	}
	harpBoard.marker = el("div", { className: "hpm" });
	grid.append(harpBoard.marker);
	$("hpBoard").replaceChildren(grid);
	$("hpQ").classList.toggle("slim", kind !== "richter");
}

const harpCellKey = ({ hole, breath, bend = 0, over = false, slide = false }) =>
	`${hole}${breath}${over ? "o" : slide ? "<" : bend}`;

/** Sounds a note of the board under a hand; it counts as played, as if the microphone had heard it. */
function pressHarpNote(note) {
	ensureAudio();
	liftHarpNote();
	const midis = note.chord ?? [note.midi];
	harpHand.voice = playHarpTone(midis, now(), null, { beating: harpSettings().kind === "tremolo" });
	harpHand.note = note;
	harpHand.down = 0;
	const tell = () => heardByHand(note.midi - harpHand.down);
	tell();
	harpHand.timer = setInterval(tell, 20);
}

const heardByHand = (midi) => takeHarpFrame(now() - outputLag(), midi, 0.3, harpHand.note);

function liftHarpNote() {
	if (!harpHand.voice) return;
	clearInterval(harpHand.timer);
	harpHand.voice.stop();
	harpHand.voice = harpHand.note = null;
	takeHarpFrame(now() - outputLag(), null, 0, null);
}

/** Bends the note under the hand to `down` semitones, as far as its reed goes. */
function bendHarpNote(down) {
	const { note, voice } = harpHand;
	if (!voice || note.over || note.slide) return;
	const hole = harpBoard.holes[note.hole - 1];
	harpHand.down = clamp(down, -note.bend, hole[note.breath + "Bend"] - note.bend);
	voice.bend(harpHand.down);
}

/** Shows what is heard now on the board and beside it. `due` is the note that is asked for. */
function drawHarpBoard(due) {
	const { place, midi } = harpLive;
	const lit = new Set();
	if (place) {
		const chord = harpHand.note?.holes ?? harpLive.holes;
		if (chord) for (const hole of chord) lit.add(harpCellKey({ hole, breath: place.breath }));
		else {
			const down = Math.round(place.down);
			lit.add(harpCellKey({ ...place, bend: place.over || place.slide ? 0 : Math.max(0, down) }));
		}
	}
	const asked = new Set(due ? (due.holes ?? [due.hole]).map((hole) => harpCellKey({ ...due, hole })) : []);
	const signature = [...lit, "|", ...asked].join();
	if (signature !== harpBoard.shown) {
		harpBoard.shown = signature;
		for (const [key, cell] of harpBoard.cells) {
			cell.classList.toggle("lit", lit.has(key));
			cell.classList.toggle("due", asked.has(key));
		}
	}
	const marker = harpBoard.marker;
	const bending =
		!!place &&
		!place.over &&
		!place.slide &&
		place.down > 0.12 &&
		harpBoard.holes[place.hole - 1][place.breath + "Bend"] > 0;
	marker.classList.toggle("live", bending);
	if (bending) {
		const top = harpBoard.cells.get(harpCellKey({ ...place, bend: 0 }));
		const middleOfRow = (bend) => {
			const cell = harpBoard.cells.get(harpCellKey({ ...place, bend }));
			return cell ? cell.offsetTop + cell.offsetHeight / 2 : null;
		};
		const step = Math.floor(place.down);
		const from = middleOfRow(step) ?? middleOfRow(step - 1) ?? 0;
		const to = middleOfRow(step + 1) ?? from;
		marker.style.width = `${top.offsetWidth}px`;
		marker.style.transform = `translate(${top.offsetLeft}px, ${from + (to - from) * (place.down - step)}px)`;
	}
	const gauge = $("hpGauge");
	gauge.classList.toggle("live", midi != null && !!place);
	if (midi == null || !place) {
		if (harpLive.shown !== "") {
			harpLive.shown = "";
			$("hpNow").textContent = "";
			$("hpCents").textContent = "";
		}
		return;
	}
	const asksFor = due && !due.chord && Math.abs(midi - due.midi) < 1.5 ? due.midi : Math.round(midi);
	const cents = Math.round((midi - asksFor) * 100);
	const shown = `${place.hole}${place.breath}${asksFor}${cents}`;
	if (shown === harpLive.shown) return;
	harpLive.shown = shown;
	const note = { ...place, bend: place.over || place.slide ? 0 : Math.max(0, Math.round(place.natural - asksFor)) };
	gauge.style.setProperty("--x", clamp(cents / 60, -1, 1));
	gauge.classList.toggle("true", Math.abs(cents) <= 20);
	$("hpNow").replaceChildren(
		tabOf(note, harpSettings().tab),
		el("span", { textContent: `${harpNoteLabel(asksFor)}${Math.floor(asksFor / 12) - 1}` }),
	);
	$("hpCents").textContent = Math.abs(cents) <= 20 ? "ちょうどよい" : `${signed(cents)} セント`;
}

$("hpBoard").onpointerdown = (event) => {
	const cell = event.target.closest("button");
	if (!cell || event.button) return;
	event.preventDefault();
	cell.focus({ focusVisible: false });
	const { harpNote } = cell;
	pressHarpNote(harpNote);
	cell.setPointerCapture(event.pointerId);
	const from = event.clientY;
	const row = Math.max(17, cell.parentElement.querySelector("button:not(.main)")?.offsetHeight ?? 20) + 2;
	cell.onpointermove = (move) => {
		const pulled = (move.clientY - from) * (harpNote.breath === "blow" ? -1 : 1);
		bendHarpNote(Math.abs(pulled) < 5 ? 0 : pulled / row);
	};
	cell.onpointerup = cell.onpointercancel = () => {
		cell.onpointermove = cell.onpointerup = cell.onpointercancel = null;
		liftHarpNote();
	};
};

// One stop for the Tab key; the arrows go from hole to hole, Space and Enter sound a note while they are held.
$("hpBoard").onkeydown = (event) => {
	const cell = event.target.closest("button");
	if (!cell) return;
	if (event.key === " " || event.key === "Enter") {
		event.preventDefault();
		event.stopPropagation();
		if (!event.repeat) pressHarpNote(cell.harpNote);
		return;
	}
	const columns = [...cell.parentElement.parentElement.children].filter((one) => one.className === "hpo");
	const row = [...cell.parentElement.children].indexOf(cell);
	const column = columns.indexOf(cell.parentElement);
	const [across, down] =
		{ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key] ?? [];
	if (across == null) return;
	event.preventDefault();
	event.stopPropagation();
	for (let i = 1; i < 24; i++) {
		const next = columns[column + across * i]?.children[row + down * i];
		if (next?.tagName !== "BUTTON") continue;
		cell.tabIndex = -1;
		next.tabIndex = 0;
		next.focus();
		return;
	}
};
$("hpBoard").onkeyup = (event) => {
	if (event.key === " " || event.key === "Enter") liftHarpNote();
};

addEventListener("keydown", (event) => {
	if (currentPage !== "voice" || voicePage !== "harp" || isTyping(event) || event.defaultPrevented) return;
	if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
	if (event.code === "Space" && event.target.tagName !== "BUTTON") {
		event.preventDefault();
		toggleHarpRun();
		return;
	}
	const blown = HARP_BLOW_KEYS.indexOf(event.code);
	const hole = (blown >= 0 ? blown : HARP_DRAW_KEYS.indexOf(event.code)) + 1;
	if (!hole) return;
	const breath = blown >= 0 ? "blow" : "draw";
	const extra = harpSettings().kind === "chromatic" ? { slide: event.shiftKey } : { bend: event.shiftKey ? 1 : 0 };
	const cell =
		harpBoard.cells.get(harpCellKey({ hole, breath, ...extra })) ??
		harpBoard.cells.get(harpCellKey({ hole, breath }));
	if (!cell) return;
	event.preventDefault();
	harpHand.held.delete(event.code);
	harpHand.held.set(event.code, cell.harpNote);
	pressHarpNote(cell.harpNote);
});
addEventListener("keyup", (event) => {
	if (!harpHand.held.delete(event.code)) return;
	// The breath goes back to the key that is still down.
	const note = [...harpHand.held.values()].at(-1);
	if (!note) liftHarpNote();
	else if (note !== harpHand.note) pressHarpNote(note);
});
addEventListener("blur", () => {
	harpHand.held.clear();
	liftHarpNote();
});
