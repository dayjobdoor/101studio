// Playing the pads by hand: how hard, repeated in time while held, or one sound spread over all sixteen. The pads on the
// screen, the computer's keys and a MIDI controller all come through here.

/** Repeat rates in beats, and their names; T is a triplet. */
const REPEAT_RATES = [
	[0, "切"],
	[1, "1/4"],
	[1 / 2, "1/8"],
	[1 / 3, "1/8T"],
	[1 / 4, "1/16"],
	[1 / 6, "1/16T"],
	[1 / 8, "1/32"],
];
/** What sixteen pads of one sound differ in: each gives a pad's force and what it changes in the sound. */
const LEVEL_KINDS = {
	force: [
		"強さ",
		(slot) => ({ force: 0.1 + (1.3 * (slot + 1)) / 16, name: String(Math.round(((slot + 1) / 16) * 127)) }),
	],
	pitch: ["音程", (slot, pad) => ({ change: { pitch: (pad.pitch || 0) + slot - 4 }, name: signed(slot - 4) })],
	tone: ["音色", (slot) => ({ change: { cut: (slot + 1) / 16 }, name: Math.round(((slot + 1) / 16) * 100) + "%" })],
};
const perform = { rate: 0, levels: null, base: 0, held: new Map() };

const FIRST_PAD_NOTE = 36; // Pad controllers start at this note.

function struckPad(slot, force) {
	const pad = perform.levels ? padAt(perform.base) : null;
	if (!pad) return { i: samplerState.bank * 16 + slot, force };
	const level = LEVEL_KINDS[perform.levels][1](slot, pad);
	return { i: perform.base, force: level.force ?? force, change: level.change };
}

function strikePad(slot, force = 1) {
	const struck = struckPad(slot, force);
	ensureAudio();
	if (perform.rate && padAt(struck.i)) {
		// With the pattern or a deck running, the first hit waits for the beat's grid as the others do.
		const grid = beatGridAt(now());
		const beat = grid ? Math.ceil((grid.beat - 0.03 / grid.spb) / perform.rate) * perform.rate : 0;
		perform.held.set(slot, { ...struck, beat, from: grid ? null : now(), marks: new Map() });
		samplerState.sel = struck.i;
		repeatHeldPads();
		renderSampler();
	} else playPad(struck.i, struck);
	perform.held.set(slot, { ...perform.held.get(slot), i: struck.i });
	padButtons[slot].classList.add("held");
}

function liftPad(slot) {
	const held = perform.held.get(slot);
	if (!held) return;
	perform.held.delete(slot);
	padButtons[slot].classList.remove("held");
	releasePad(held.i);
	// A hit is queued a moment ahead: one that has not sounded yet must not follow the finger.
	if (held.queued > now()) samplerState.v[held.i]?.stop(now());
	if (held.marks?.size) {
		const marks = sequenceOf(held.i).split("");
		for (const [stepIndex, mark] of held.marks) marks[stepIndex] = mark;
		(samplerState.rec ? saveRecorded : commit)({ [sequenceKey(held.i)]: marks.join("") });
	}
}

/** Lets go of every pad: a key's release never arrives once the window or the page is left, and a repeat would go on. */
const liftAllPads = () => {
	for (const slot of [...perform.held.keys()]) liftPad(slot);
};
addEventListener("blur", liftAllPads);

/** Where `time` lies on the running pattern's beats, else on the deck the sampler follows; null when neither runs. */
function beatGridAt(time) {
	const last = samplerState.q.at(-1);
	if (samplerState.playing && last)
		return { beat: last.k / 4 + ((time - last.t) * samplerTempo()) / 60, spb: 60 / samplerTempo() };
	const deck = syncDeck();
	return deck ? { beat: deck.bn(deck.pos(time)), spb: 60 / deck.pace } : null;
}

function repeatHeldPads() {
	if (!perform.rate) return;
	const time = now();
	for (const held of perform.held.values()) {
		if (held.beat == null) continue;
		for (let i = 0; i < 16; i++) {
			const grid =
				held.from == null
					? beatGridAt(time)
					: { beat: ((time - held.from) * samplerTempo()) / 60, spb: 60 / samplerTempo() };
			if (!grid) break;
			// The pattern starts over: the next hit is counted from where it is now.
			if (held.beat - grid.beat > perform.rate + 0.5) held.beat = Math.ceil(grid.beat / perform.rate) * perform.rate;
			const at = time + (held.beat - grid.beat) * grid.spb;
			if (at > time + 0.12) break;
			if (at > time - 0.03) {
				triggerPad(held.i, Math.max(at, time), held.force, held.change);
				held.queued = Math.max(at, time);
				if (samplerState.rec && samplerState.playing) {
					const stepIndex = mod(Math.floor(held.beat * 4 + 1e-6), patternBars() * 16);
					held.marks.set(
						stepIndex,
						perform.rate < 0.2 ? (perform.rate === 1 / 6 ? "x" : "2") : strengthMark(held.force),
					);
				}
			}
			held.beat += perform.rate;
		}
	}
}

setInterval(repeatHeldPads, 20);

onPlayedNote((note) => {
	const slot = note.note - FIRST_PAD_NOTE;
	if (currentPage !== "pads" || slot < 0 || slot > 15) return false;
	if (note.on) strikePad(slot, clamp(0.12 + note.velocity * 1.15, 0.12, 1.25));
	else liftPad(slot);
	return true;
});

const setRepeatRate = (rate) => {
	liftAllPads();
	perform.rate = perform.rate === rate ? 0 : rate;
	renderPerform();
};

function setLevels(kind) {
	perform.base = samplerState.sel;
	if (kind && !padAt(perform.base)) {
		showToast("先に、音の入ったパッドを選んでください。");
		kind = null;
	}
	perform.levels = kind || null;
	renderSampler();
}

const repeatButtons = REPEAT_RATES.map(([rate, name]) => {
	const button = el("button", {
		textContent: name,
		ariaLabel: `リピート ${name}`,
		onclick: () => setRepeatRate(rate),
	});
	$("pRep").append(button);
	return button;
});

const levelsMenu = $("pLev");
levelsMenu.append(
	el("option", { value: "", textContent: "切" }),
	...Object.entries(LEVEL_KINDS).map(([kind, [name]]) => el("option", { value: kind, textContent: name })),
);
levelsMenu.onchange = () => {
	setLevels(levelsMenu.value);
	levelsMenu.blur();
};

function renderPerform() {
	repeatButtons.forEach((button, i) => setPressed(button, REPEAT_RATES[i][0] === perform.rate));
	levelsMenu.value = perform.levels ?? "";
	levelsMenu.classList.toggle("on", !!perform.levels);
	const pad = perform.levels ? padAt(perform.base) : null;
	$("pads").classList.toggle("levels", !!pad);
	if (!pad) return;
	padButtons.forEach((button, slot) => {
		button.lastElementChild.textContent = LEVEL_KINDS[perform.levels][1](slot, pad).name;
		button.style.setProperty("--pc", padColor(pad));
		button.classList.remove("empty", "off", "sel");
	});
}
