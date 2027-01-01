// The page of the microKORG, under "gear": the simulator's front (`mk-front.js`), the same with every parameter in sight, and
// the way to a real one, whose
// programs and knobs come in over MIDI and go back the same way.
//
// `project.mk` {now: the program in hand, mine: programs kept here, unit: the 128 of a real one; all as base64 of the
// instrument's own bytes, out: the MIDI output's name, channel: 0-15, live: whether knobs move the real one too, which only a person turns on, global: the settings of the whole instrument (`mk-front.js`)}

const MK_KEYS = [48, 84];
const mk = {
	view: "sim",
	program: cleanMkProgram(MK_PROGRAMS[0]),
	/** Which program it is: "mk-<n>", "unit:<n>", "mine:<n>", or "" once it was changed. */
	from: "mk-1",
	part: "one",
	octave: 0,
	volume: 0.8,
	player: null,
	held: new Map(), // By note: what the hand pressed, so that a shift of the octave leaves nothing hanging.
	typed: new Map(),
	/** Whether this page opened the microphone for the vocoder. */
	mic: false,
	saving: 0,
	followed: null,
	nrpn: [0, 0],
	/** What was asked of the real one: "current" or "all", and until when an answer is awaited. */
	asked: null,
};
const isMkShown = () => currentPage === "gear" && gearView.view === "mk";
const mkSettings = () => ({ now: "", mine: [], unit: "", out: "", channel: 0, live: false, ...(project.mk || {}) });
const saveMk = (changes) => commit({ mk: { ...mkSettings(), ...changes } }, false);

const mkToText = (bytes) => btoa(String.fromCharCode(...bytes));
/** Many programs' bytes as text; in pieces of whole threes, so that no filling stands in between. */
function mkBankText(bytes) {
	let text = "";
	for (let i = 0; i < bytes.length; i += 6096) text += mkToText(bytes.subarray(i, i + 6096));
	return text;
}
const mkFromText = (text) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
/** The programs of a real one: [] until it sent them. */
function mkUnitPrograms() {
	const { unit } = mkSettings();
	if (mkUnitPrograms.text === unit) return mkUnitPrograms.kept;
	let kept = [];
	try {
		const bytes = mkFromText(unit);
		kept = Array.from({ length: Math.floor(bytes.length / MK_PROGRAM_BYTES) }, (_, i) =>
			mkProgramOf(bytes.slice(i * MK_PROGRAM_BYTES, (i + 1) * MK_PROGRAM_BYTES)),
		);
	} catch {
		// Not what this page wrote: as if there were none.
	}
	Object.assign(mkUnitPrograms, { text: unit, kept });
	return kept;
}
const mkMine = () =>
	mkSettings().mine.flatMap((text) => {
		try {
			return [mkProgramOf(mkFromText(text))];
		} catch {
			return [];
		}
	});
/** How the instrument numbers its programs: side, bank and key. */
const mkNumber = (i) => `${i < 64 ? "A" : "b"}${Math.floor((i % 64) / 8) + 1}${(i % 8) + 1}`;

function mkProgramBy(from) {
	const [kind, number] = from.split(/[:-]/);
	const list = kind === "mk" ? MK_PROGRAMS : kind === "unit" ? mkUnitPrograms() : mkMine();
	const found = list[Number(number) - 1];
	return found && cleanMkProgram(found);
}

// MARK: sound

function mkPlayer() {
	ensureAudio();
	if (mk.player?.context !== audioCtx) {
		mk.player?.close();
		const out = newGain(mk.volume);
		out.connect(sourceInput("daw"));
		mk.player = Object.assign(createMkPlayer(audioCtx, out, sourceInput("mic")), { context: audioCtx, out });
		mk.player.synth.setProgram(mk.program);
		mk.player.thru = newGain(0);
		sourceInput("mic").connect(mk.player.thru).connect(out);
		followMkGlobal();
	}
	return mk.player;
}
const mkHearsVoice = ({ mode, one, two } = mk.program) => mode === "vocoder" || one.wave1 === 7 || two?.wave1 === 7;

/** Lets the vocoder hear the microphone. It is not heard itself: its channel stays as it was. */
async function useMkMic(on) {
	if (on === mk.mic) return;
	if (on) {
		mkPlayer();
		const wasOn = !!routing.mic;
		await useMicSource(true);
		mk.mic = !!routing.mic && !wasOn;
	} else {
		mk.mic = false;
		await useMicSource(false);
	}
	renderMk();
}

function pressMk(midi, strength = 1) {
	if (mkFront.demo) return;
	const note = midi + mk.octave * 12;
	const { curve, local } = mkGlobal();
	const velocity = curve || clamp(Math.round(strength * 127), 1, 127);
	mk.held.set(midi, note);
	// With LOCAL off the keys are cut from the sound here and play only what is connected.
	if (local) mkPlayer().synth.noteOn(note, velocity);
	else sendMk([0x90 | mkSettings().channel, note, velocity]);
	lastActiveAt = performance.now();
	paintMkKeys();
}
function releaseMk(midi) {
	const note = mk.held.get(midi);
	mk.held.delete(midi);
	if (note !== undefined) {
		mk.player?.synth.noteOff(note);
		if (!mkGlobal().local) sendMk([0x80 | mkSettings().channel, note, 0]);
	}
	paintMkKeys();
}
function releaseMkKeys() {
	for (const midi of [...mk.held.keys()]) releaseMk(midi);
	mk.typed.clear();
}
/** Shifts the keys by an octave, as far as three; the program remembers it. */
function shiftMkOctave(by) {
	mk.octave = clamp(mk.octave + by, -3, 3);
	const { program } = mk;
	mk.program = { ...program, all: { ...program.all, octave: mk.octave } };
	setMkProgram(mk.program, mk.from, { isDrawn: false, isStored: false });
}
/** Leaves nothing sounding or open behind when the page is left. */
function stopMk() {
	releaseMkKeys();
	if (mkFront.demo) leaveMkFront();
	if (mk.player) mk.player.synth.solo = null;
	mk.player?.synth.allOff();
	if (mk.mic) useMkMic(false);
}
addEventListener("blur", () => {
	if (mk.held.size) releaseMkKeys();
});
setInterval(() => {
	if (audioCtx && isMkShown() && !document.hidden) lastActiveAt = performance.now();
}, 5000);

// MARK: programs

function setMkProgram(program, from, { isDrawn = true, isStored = !!from } = {}) {
	mk.program = cleanMkProgram(program);
	if (isStored) {
		mkFront.original = mk.program;
		mkFront.shown = null;
		mk.octave = mk.program.all.octave;
		mkFront.place = mkPlaceOf(from) ?? mkFront.place;
	}
	mk.from = from;
	if (mk.program.mode !== "layer") {
		mk.part = "one";
		mkFront.isSynced = false;
		if (mk.player) mk.player.synth.solo = null;
	}
	mk.player?.synth.setProgram(mkInTempo(mk.program));
	clearTimeout(mk.saving);
	mk.saving = setTimeout(() => {
		const now = mkToText(mkBytesOf(mk.program));
		mk.followed = now;
		saveMk({ now, from: mk.from });
	}, 700);
	if (isDrawn) renderMk();
}
function chooseMkProgram(from) {
	const program = mkProgramBy(from);
	if (!program) return;
	releaseMkKeys();
	if (mkFront.demo) stopMkDemo();
	setMkProgram(program, from);
	if (mkSettings().live && mkOutput()) sendMk(mkDumpOf(mk.program, mkSettings().channel));
}
/** All there are to choose from, in their order: ["mk-1", …]. */
const mkChoices = () => [
	...Array.from({ length: 128 }, (_, place) => `mk-${mkProgramAt(place) + 1}`),
	...mkMine().map((_, i) => `mine:${i + 1}`),
	...mkUnitPrograms().map((_, i) => `unit:${i + 1}`),
];
function stepMkProgram(by) {
	const all = mkChoices();
	chooseMkProgram(all[mod(Math.max(0, all.indexOf(mk.from)) + by, all.length)]);
}

/** Sets one parameter: `part` "one", "two" or "all". `isSent`: whether a real one is to follow. */
function setMkValue(part, key, value, isSent = true) {
	const program = { ...mk.program, [part]: { ...mk.program[part], [key]: value } };
	mk.program = program;
	const wasNamed = mk.from;
	setMkProgram(program, "", { isDrawn: false });
	if (wasNamed) paintMkName();
	paintMkFront();
	if (isSent) sendMkValue(part, key);
}

async function keepMkProgram() {
	const name = $("mkName").value.trim() || mk.program.name;
	mk.program = cleanMkProgram({ ...mk.program, name });
	const mine = [...mkSettings().mine, mkToText(mkBytesOf(mk.program))].slice(-128);
	mk.from = `mine:${mine.length}`;
	await saveMk({ mine, now: mine.at(-1), from: mk.from });
	showToast(`「${mk.program.name}」を残しました。`);
	renderMk();
}
async function dropMkProgram() {
	const at = Number(mk.from.split(":")[1]) - 1;
	const { mine } = mkSettings();
	const gone = mine[at];
	await saveMk({ mine: mine.filter((_, i) => i !== at) });
	mk.from = "";
	renderMk();
	showToast(`「${mk.program.name}」を一覧から外しました。`, false, [
		"戻す",
		() => saveMk({ mine: mkSettings().mine.toSpliced(at, 0, gone) }).then(renderMk),
	]);
}

/** Opens the program that was in hand, once the project is there. */
function followMk() {
	const { now, from = "" } = mkSettings();
	if (!now || now === mk.followed) return;
	mk.followed = now;
	try {
		mk.program = mkProgramOf(mkFromText(now));
		mk.from = from;
		mk.octave = mk.program.all.octave;
		mkFront.place = mkPlaceOf(from) ?? mkFront.place;
		mkFront.original = (from && mkProgramBy(from)) || mk.program;
		mk.player?.synth.setProgram(mk.program);
	} catch {
		// Unreadable: the first program stays.
	}
}

/** Brings the sound into the DAW, as a clip with room to play into. */
function playMkInDaw() {
	if (isMkMute(mk.program)) {
		showToast("声で鳴る音は、DTM ではそのまま鳴りません。話しながら「Formant hold」を押すと、置けます。", true);
		return;
	}
	const isPlain = mk.from.startsWith("mk-");
	addClip(
		{
			t: "notes",
			sound: isPlain ? mk.from : "microkorg",
			...(isPlain ? {} : { p: deepCopy(mk.program) }),
			bars: 4,
			notes: [],
		},
		16,
		mk.program.name,
	);
	daw.view = "edit";
	daw.keys = true;
	showPage("daw");
	showToast("この音のクリップを置きました。鍵盤で弾いて、● で録れます。");
}

// MARK: the real one

/** The MIDI output it is at: the one chosen, else one that bears its name. Any other may lead to another instrument. */
function mkOutput() {
	const outputs = gearLine.now?.outputs ?? [];
	const { out } = mkSettings();
	if (out) return outputs.find(({ name }) => name === out) ?? null;
	return outputs.find(({ name }) => /micro\s?korg/i.test(name)) ?? null;
}
function sendMk(bytes) {
	if (bytes[0] === 0xf0 && !mkGlobal().filter[3]) return false;
	const output = mkOutput();
	if (output) sendMidi([{ do: "send", id: output.id, bytes }]);
	return !!output;
}
const MK_NRPN = {
	arp: [0, 2, (value) => (value ? 127 : 0)],
	range: [0, 3, (value) => value],
	latch: [0, 4, (value) => (value ? 127 : 0)],
	arptype: [0, 7, (value) => Math.ceil(((value + 0.5) * 128) / 6)],
	gatetime: [0, 10, (value) => Math.round(value * 1.27)],
};
/** Of a timbre or a vocoder: the patches, and the bands' levels and places. */
const MK_OWN_NRPN = {
	...Object.fromEntries(
		[1, 2, 3, 4].flatMap((n) => [
			[`src${n}`, [4, n - 1, (value) => value * 18, (value) => value >> 4]],
			[`dst${n}`, [4, 7 + n, (value) => value * 18, (value) => value >> 4]],
		]),
	),
	modsrc: [4, 0, (value) => value * 18, (value) => Math.max(1, value >> 4)],
	...Object.fromEntries(
		Array.from({ length: 8 }, (_, i) => [
			[`band${i + 1}`, [4, 16 + i * 2, (value) => value, (value) => value]],
			[`pan${i + 1}`, [4, 32 + i * 2, (value) => value + 64, (value) => Math.max(-63, value - 64)]],
		]).flat(),
	),
};
/** Moves the same knob of the real one, when it is to follow and the parameter can be reached one by one. */
function sendMkValue(part, key) {
	const { live, channel } = mkSettings();
	if (!live || part === "two") return;
	if (!mkGlobal().filter[1]) return;
	const control = mkControlOf(mk.program, part, key);
	const own = part === "one" && MK_OWN_NRPN[key];
	const status = 0xb0 | channel;
	if (control) sendMk([status, ...control]);
	else if (own || (part === "all" && MK_NRPN[key])) {
		const [high, low, scale] = own || MK_NRPN[key];
		sendMk([status, 99, high, status, 98, low, status, 6, scale(mk.program[part][key])]);
	}
}
/** Whether the MIDI filter keeps programs from being sent and heard; then it says so. */
function isMkDumpShut() {
	if (mkGlobal().filter[3]) return false;
	showToast(
		"MIDI フィルターの SYSTEM EXCLUSIVE が Disable です。本体の SHIFT → 4 で、つまみ4を EnA にしてください。",
		true,
	);
	return true;
}
function askMk(what) {
	if (isMkDumpShut() || !sendMk(mkAsk(what, mkSettings().channel))) return;
	const asked = { what };
	mk.asked = asked;
	renderMk();
	setTimeout(
		() => {
			if (mk.asked !== asked) return;
			mk.asked = null;
			renderMk();
			showToast(
				"返事がありません。MIDI IN と OUT の両方のケーブル、MIDI チャンネル、microKORG の MIDI フィルター（SysEx を Enable）を確かめてください。",
				true,
			);
		},
		what === "all" ? 30_000 : 4000,
	);
}

/** Programs that came in, from the instrument or a file. */
async function takeMkPrograms(programs, whence) {
	if (!programs.length) return false;
	const { asked } = mk;
	mk.asked = null;
	if (programs.length > 1 && mkGlobal().protect) {
		renderMk();
		showMk("Pct");
		showToast("書き込みが禁止されています。本体の SHIFT → 8 で OFF にしてから、もう一度読み込んでください。", true);
		return true;
	}
	// A bank that stopped on its way does not take the place of a whole one.
	if (whence !== "file" && programs.length < 128 && (programs.length > 1 || asked?.what === "all")) {
		renderMk();
		showToast(`途中で切れました（128個のうち ${programs.length} 個）。もう一度読み込んでください。`, true);
		return true;
	}
	if (programs.length === 1) {
		setMkProgram(programs[0], "");
		showToast(`「${programs[0].name}」を読み込みました。`);
		return true;
	}
	const bytes = new Uint8Array(programs.length * MK_PROGRAM_BYTES);
	for (const [i, program] of programs.entries()) bytes.set(mkBytesOf(program), i * MK_PROGRAM_BYTES);
	const unit = mkBankText(bytes);
	const before = mkSettings().unit;
	await saveMk({ unit });
	setMkProgram(programs[0], "unit:1");
	showToast(
		whence === "file"
			? `${programs.length} 個の音を読み込みました。`
			: `実機の音を ${programs.length} 個、読み込みました。`,
		false,
		before && before !== unit
			? [
					"前の音に戻す",
					async () => {
						await saveMk({ unit: before });
						if (mk.from.startsWith("unit:")) mk.from = "";
						renderMk();
					},
				]
			: undefined,
	);
	return true;
}

midiListeners.add(({ dump, clock, status, number, value }) => {
	if (clock) {
		if (isMkShown()) hearMkClock(clock);
		return;
	}
	const [hearsPrograms, hearsControls, hearsBend, hearsDumps] = mkGlobal().filter;
	if (dump) {
		if (!hearsDumps && !mk.asked) return;
		const programs = mkProgramsIn(dump);
		// What nobody asked for is taken only where one is looking.
		if (programs.length && (mk.asked || isMkShown())) takeMkPrograms(programs);
		return;
	}
	if (!isMkShown()) return;
	const { synth } = mkPlayer();
	if (status === 0xe0) synth.bend = !hearsBend ? 0 : clamp((number + value * 128 - 8192) / 8191, -1, 1);
	else if (status === 0xc0) {
		if (!hearsPrograms) return;
		const { program, from } = mkStored(number & 127);
		setMkProgram(program, from);
	} else if (!hearsControls) return;
	else if (status === 0xb0 && number === mkOwnCc("timbre")) {
		if (mk.program.mode !== "layer") return;
		mkFront.isSynced = value === 1;
		mk.part = value > 1 ? "two" : "one";
		renderMk();
	} else if (status === 0xb0 && number === mkOwnCc("sync")) {
		// Each note of an arpeggio outside may start the LFOs that follow the timbre.
		if (value > 63) for (const lfos of synth.partLfos) for (const lfo of lfos) lfo.isDue = true;
	} else if (status === 0xb0 && (number === 120 || number === 123)) synth.allOff();
	else if (status === 0xb0 && number === 121) Object.assign(synth, { bend: 0, wheel: 0 });
	else if (status === 0xb0 && number === 1) synth.wheel = value / 127;
	else if (status === 0xb0 && (number === 99 || number === 98)) mk.nrpn[number === 99 ? 0 : 1] = value;
	else if (status === 0xb0 && number === 6) {
		const found = Object.entries(MK_NRPN).find(([, [high, low]]) => high === mk.nrpn[0] && low === mk.nrpn[1]);
		if (!found) {
			const table = mk.program.mode === "vocoder" ? MK_VOCODER : MK_TIMBRE;
			const own = Object.entries(MK_OWN_NRPN).find(
				([key, [high, low]]) => key in table && high === mk.nrpn[0] && low === mk.nrpn[1],
			);
			if (own) followMkKnob(mk.part, own[0], own[1][3](value));
			return;
		}
		const [key] = found;
		const { max } = MK_COMMON[key];
		followMkKnob(
			"all",
			key,
			max === 1
				? +(value > 63)
				: key === "range"
					? Math.min(3, value)
					: key === "gatetime"
						? Math.round(value / 1.27)
						: Math.floor((value * 6) / 128),
		);
	} else if (status === 0xb0) {
		const set = mkControlled(mk.program, number, value, mk.part);
		if (set) followMkKnob(set.part === "one" ? mk.part : set.part, set.key, set.value);
	}
});
/** A knob turned on the real one turns here too. */
function followMkKnob(part, key, value) {
	setMkValue(part, key, value, false);
	if (mk.view === "sim") {
		renderMk();
		return;
	}
	const control = $("gvMk").querySelector(`[data-mkkey="${part}.${key}"]`);
	if (!control) return;
	if (control.tagName === "BUTTON") setPressed(control, !!value);
	else control.value = value;
}

async function openMkFile(file) {
	const programs = mkProgramsIn(Array.from(new Uint8Array(await file.arrayBuffer())));
	if (!(await takeMkPrograms(programs, "file")))
		showToast(
			"このファイルに、読み込める音は見つかりませんでした。KORG microKORG の SysEx（.syx）のファイルを選んでください。",
			true,
		);
}
async function saveMkFile() {
	const bytes = Uint8Array.from(mkDumpOf(mk.program, mkSettings().channel));
	await pi.save(
		`${mk.program.name.replace(/[/\\:]/g, "-")}.syx`,
		new Blob([bytes], { type: "application/octet-stream" }),
	);
}

// MARK: drawing

const mkSign = (value) => (value > 0 ? `+${value}` : String(value));
const mkPan = (value) => (value ? `${value < 0 ? "L" : "R"}${Math.abs(value)}` : "CNT");

/** One parameter's control: a list for a choice, a button for on and off, else a dial. */
function mkControl(part, key, label, format) {
	const table = part === "all" ? MK_COMMON : mk.program.mode === "vocoder" ? MK_VOCODER : MK_TIMBRE;
	const { min, max, def, values, zero } = table[key];
	const value = mk.program[part][key];
	const name = `${part}.${key}`;
	if (values) {
		const select = el(
			"select",
			{
				ariaLabel: label,
				onchange: () => {
					setMkValue(part, key, +select.value);
					if (REDRAWING.has(key)) renderMk();
				},
			},
			...values.map((words, i) => (i < min ? null : el("option", { value: i, textContent: words }))).filter(Boolean),
		);
		select.value = value;
		select.dataset.mkkey = name;
		return el("label", { className: "mkpick" }, el("span", { textContent: label }), select);
	}
	if (max === 1) {
		const button = el("button", {
			textContent: label,
			onclick: () => {
				const next = mk.program[part][key] ? 0 : 1;
				setMkValue(part, key, next);
				setPressed(button, !!next);
				if (REDRAWING.has(key)) renderMk();
			},
		});
		setPressed(button, !!value);
		button.dataset.mkkey = name;
		return button;
	}
	const input = el("input", { type: "range", min, max, step: 1, value, ariaLabel: label });
	input.dataset.mkkey = name;
	input.oninput = () => setMkValue(part, key, +input.value);
	input.ondblclick = () => {
		input.value = def;
		setMkValue(part, key, def);
	};
	return createKnob(input, label, format ?? (zero || min < 0 ? mkSign : String), min < 0 ? 0 : undefined);
}
/** Parameters after which other controls are needed. */
const REDRAWING = new Set(["wave1", "lfo1tempo", "lfo2tempo", "delsync"]);

const mkSection = (title, ...parts) =>
	el(
		"section",
		{ className: "mksec" },
		el("h4", { textContent: title }),
		el("div", { className: "mkrow" }, ...parts.filter(Boolean)),
	);

function mkSections() {
	const { program } = mk;
	const { mode, all } = program;
	const isVocoder = mode === "vocoder";
	const part = isVocoder ? "one" : mk.part;
	const own = program[part];
	const timbre = (key, label, format) => mkControl(part, key, label, format);
	const common = (key, label, format) => mkControl("all", key, label, format);
	const note = (value) => MK_NOTE_NAMES[value];
	const lfo = (n) => [
		timbre(`lfo${n}wave`, "Wave"),
		own[`lfo${n}tempo`] ? timbre(`lfo${n}note`, "Note", note) : timbre(`lfo${n}freq`, "Freq"),
		timbre(`lfo${n}sync`, "Key sync"),
		timbre(`lfo${n}tempo`, "Tempo sync"),
	];
	const osc1 = [
		timbre("wave1", "Wave"),
		own.wave1 === 5
			? timbre("dwgs", "DWGS", (value) => `${value + 1} ${MK_DWGS[value]}`)
			: timbre("ctrl1", "Control 1"),
		own.wave1 === 5 ? null : timbre("ctrl2", "Control 2"),
	];
	const voice = [
		timbre("assign", "Assign"),
		timbre("detune", "Unison", (value) => `${value} c`),
		timbre("multi", "Multi trigger"),
		timbre("porta", "Portamento"),
	];
	const pitch = [
		timbre("transpose", "Transpose"),
		timbre("tune", "Tune"),
		timbre("bend", "Bend"),
		timbre("vibrato", "Vibrato"),
	];
	const ampEg = [timbre("a2", "Attack"), timbre("d2", "Decay"), timbre("s2", "Sustain"), timbre("r2", "Release")];
	const sections = isVocoder
		? [
				mkSection("OSC 1", ...osc1),
				mkSection(
					"AUDIO IN 1",
					timbre("threshold", "Threshold"),
					timbre("gate", "Gate sense"),
					timbre("hpf", "HPF level"),
					timbre("hpfgate", "HPF gate"),
				),
				mkSection("MIXER", timbre("level1", "Osc 1"), timbre("noise", "Noise")),
				mkSection(
					"FILTER",
					timbre("shift", "Formant shift"),
					timbre("fshift", "Cutoff"),
					timbre("reso", "Resonance"),
					timbre("sense", "E.F. sense", (value) => (value > 126 ? "Hold" : String(value))),
				),
				mkSection("FC MOD", timbre("modsrc", "Source"), timbre("modint", "Intensity")),
				mkSection(
					"AMP",
					timbre("level", "Level"),
					timbre("direct", "Direct"),
					timbre("amptrack", "Kbd track"),
					timbre("dist", "Distortion"),
				),
				mkSection("AMP EG", ...ampEg),
				mkSection("CH LEVEL", ...Array.from({ length: 8 }, (_, i) => timbre(`band${i + 1}`, String(i + 1)))),
				mkSection("CH PAN", ...Array.from({ length: 8 }, (_, i) => timbre(`pan${i + 1}`, String(i + 1), mkPan))),
			]
		: [
				mkSection("OSC 1", ...osc1),
				mkSection(
					"OSC 2",
					timbre("wave2", "Wave"),
					timbre("oscmod", "Osc mod"),
					timbre("semi2", "Semitone"),
					timbre("tune2", "Tune"),
				),
				mkSection("MIXER", timbre("level1", "Osc 1"), timbre("level2", "Osc 2"), timbre("noise", "Noise")),
				mkSection(
					"FILTER",
					timbre("filter", "Type"),
					timbre("cutoff", "Cutoff"),
					timbre("reso", "Resonance"),
					timbre("eg1int", "EG int"),
					timbre("track", "Kbd track"),
				),
				mkSection(
					"FILTER EG",
					timbre("a1", "Attack"),
					timbre("d1", "Decay"),
					timbre("s1", "Sustain"),
					timbre("r1", "Release"),
				),
				mkSection(
					"AMP",
					timbre("level", "Level"),
					timbre("pan", "Pan", mkPan),
					timbre("amptrack", "Kbd track"),
					timbre("dist", "Distortion"),
				),
				mkSection("AMP EG", ...ampEg),
				...[1, 2, 3, 4].map((n) =>
					mkSection(
						`PATCH ${n}`,
						timbre(`src${n}`, "Source"),
						timbre(`dst${n}`, "Dest"),
						timbre(`int${n}`, "Intensity"),
					),
				),
			];
	const steps = el(
		"div",
		{ className: "mksteps", role: "group", ariaLabel: "ステップ" },
		...Array.from({ length: 8 }, (_, i) => {
			const button = el("button", {
				textContent: String(i + 1),
				disabled: i > all.last,
				onclick: () => {
					const next = mk.program.all.steps ^ (1 << i);
					setMkValue("all", "steps", next);
					setPressed(button, !!((next >> i) & 1));
				},
			});
			setPressed(button, !!((all.steps >> i) & 1));
			return button;
		}),
	);
	const tempo = el("input", { type: "range", min: 20, max: 300, step: 1, value: program.tempo, ariaLabel: "Tempo" });
	tempo.oninput = () => setMkProgram({ ...mk.program, tempo: +tempo.value }, "", { isDrawn: false });
	return [
		...sections,
		mkSection("LFO 1", ...lfo(1)),
		mkSection("LFO 2", ...lfo(2)),
		mkSection("VOICE", ...voice),
		mkSection("PITCH", ...pitch),
		mkSection("MOD FX", common("modtype", "Type"), common("modspeed", "Speed"), common("moddepth", "Depth")),
		mkSection(
			"DELAY",
			common("deltype", "Type"),
			all.delsync ? common("delnote", "Note", (value) => note(14 - value)) : common("deltime", "Time"),
			common("deldepth", "Depth"),
			common("delsync", "Tempo sync"),
		),
		mkSection(
			"EQ",
			common("lofreq", "Low freq", (value) => `${MK_LOW_EQ[value]} Hz`),
			common("logain", "Low", mkSign),
			common("hifreq", "High freq", (value) => `${MK_HIGH_EQ[value]} k`),
			common("higain", "High", mkSign),
		),
		mkSection(
			"ARPEGGIATOR",
			common("arp", "On"),
			common("latch", "Latch"),
			createKnob(tempo, "Tempo", String),
			el("button", {
				textContent: "曲の速さ",
				title: "アルペジオとエコーを、DTM の曲の速さに合わせる",
				onclick: () => setMkProgram({ ...mk.program, tempo: projectBpm() }, ""),
			}),
			common("arptype", "Type"),
			common("range", "Range", (value) => `${value + 1} oct`),
			common("res", "Step"),
			common("gatetime", "Gate", (value) => `${value}%`),
			common("swing", "Swing", (value) => `${mkSign(value)}%`),
			mode === "layer" ? common("target", "Target") : null,
			steps,
		),
	];
}

function mkMenu() {
	const group = (label, prefix, list, nameOf) =>
		list.length
			? [
					el(
						"optgroup",
						{ label },
						...list.map((program, i) =>
							el("option", { value: `${prefix}${i + 1}`, textContent: nameOf(program, i) }),
						),
					),
				]
			: [];
	const select = el(
		"select",
		{ id: "mkProgram", ariaLabel: "音", onchange: () => chooseMkProgram(select.value) },
		el("option", { value: "", textContent: "変更中の音", hidden: true }),
		...MK_BANKS.map((bank, k) =>
			el(
				"optgroup",
				{ label: bank },
				...Array.from({ length: 16 }, (_, i) => (i < 8 ? 0 : 56) + k * 8 + i).map((place) =>
					el("option", {
						value: `mk-${mkProgramAt(place) + 1}`,
						textContent: `${mkPlaceSign(place)} ${MK_PROGRAMS[mkProgramAt(place)].name}`,
					}),
				),
			),
		),
		...group("残した音", "mine:", mkMine(), ({ name }) => name),
		...group("読み込んだ音、WRITE した音", "unit:", mkUnitPrograms(), ({ name }, i) => `${mkNumber(i)} ${name}`),
	);
	select.value = mk.from;
	return select;
}

/** Back, the list, on, and the name to change. */
function mkChooser() {
	const { program } = mk;
	const name = el("input", {
		id: "mkName",
		value: program.name,
		maxLength: 12,
		spellcheck: false,
		ariaLabel: "音の名前（英数字で12文字まで）",
		onchange: () => {
			mk.program = cleanMkProgram({ ...mk.program, name: name.value });
			name.value = mk.program.name;
		},
	});
	return [
		el("button", { textContent: "◀", ariaLabel: "前の音", onclick: () => stepMkProgram(-1) }),
		mkMenu(),
		el("button", { textContent: "▶", ariaLabel: "次の音", onclick: () => stepMkProgram(1) }),
		name,
	];
}
function mkTop() {
	const { program } = mk;
	const volume = el("input", { type: "range", min: 0, max: 1, step: 0.01, value: mk.volume, ariaLabel: "音量" });
	volume.oninput = () => {
		mk.volume = +volume.value;
		if (mk.player) glideTo(mk.player.out.gain, mk.volume);
	};
	const side = (part, words) => {
		const button = el("button", {
			textContent: words,
			onclick: () => {
				mk.part = part;
				renderMk();
			},
		});
		setPressed(button, mk.part === part);
		return button;
	};
	return el(
		"div",
		{ className: "mktop" },
		createKnob(volume, "Volume", percent),
		el("div", { className: "mkdisplay" }, ...mkChooser()),
		choiceButtons({
			className: "seg",
			options: [
				["single", "Single"],
				["layer", "Layer"],
				["vocoder", "Vocoder"],
			],
			chosen: program.mode,
			onPick: changeMkMode,
		}),
		program.mode === "layer" ? el("div", { className: "seg" }, side("one", "Timbre 1"), side("two", "Timbre 2")) : "",
		el("span", { className: "push" }),
		el("i", { className: "mklamp", title: "音が出ているとき光る" }),
	);
}

function mkBottom(isFront = false) {
	const wheel = (label, min, put, isSprung) => {
		const input = el("input", { type: "range", min, max: 1, step: 0.01, value: 0, ariaLabel: label });
		input.oninput = () => put(+input.value);
		const back = () => {
			if (!isSprung) return;
			input.value = 0;
			put(0);
		};
		input.onchange = input.onpointerup = input.onblur = back;
		return el("label", { className: "mkwheel" }, input, el("span", { textContent: label }));
	};
	const shift = (by, label) =>
		el("button", {
			textContent: by < 0 ? "◀" : "▶",
			ariaLabel: label,
			title: label,
			onclick: () => {
				releaseMkKeys();
				shiftMkOctave(by);
				renderMk();
			},
		});
	return el(
		"div",
		{ className: "mkbottom" },
		el(
			"div",
			{ className: "mkleft" },
			isFront
				? ""
				: el(
						"div",
						{ className: "mkoct" },
						shift(-1, "1オクターブ下げる（Z）"),
						el("b", { textContent: `Oct ${mkSign(mk.octave)}` }),
						shift(1, "1オクターブ上げる（X）"),
					),
			el(
				"div",
				{ className: "mkwheels" },
				wheel("Pitch", -1, (value) => (mkPlayer().synth.bend = value), true),
				wheel("Mod", 0, (value) => (mkPlayer().synth.wheel = value), false),
			),
		),
		keyRow({ className: "mkkeys", range: MK_KEYS, press: pressMk, release: releaseMk, label: "鍵盤" }),
	);
}

function mkVoiceBar() {
	const isHeld = mk.program.mode === "vocoder" && mk.program.one.sense >= 127;
	const isOpen = !!routing.mic;
	return el(
		"div",
		{ className: "bar mkvoice" },
		setPressedButton(
			el("button", {
				textContent: isOpen ? "マイクを閉じる" : "マイクを使う",
				className: "hot",
				onclick: () =>
					isOpen && !mk.mic ? showToast("マイクは、ミキサーの「入力」で使われています。") : useMkMic(!isOpen),
			}),
			isOpen,
		),
		mk.program.mode === "vocoder"
			? setPressedButton(
					el("button", {
						textContent: "Formant hold",
						title: "いまの声の響きを固めて、話さなくても鳴らせるようにする",
						onclick: () => holdMkVoice(!isHeld),
					}),
					isHeld,
				)
			: "",
		el("span", {
			className: "gnote",
			textContent: "話しながら鍵盤を弾くと、声で鳴ります。ハウリングを避けるため、ヘッドホンで。",
		}),
	);
}
function holdMkVoice(on) {
	const follow = mk.player?.synth.follow;
	const held = on && follow ? Array.from(follow, (level) => clamp(level, 0, 1)) : null;
	setMkProgram({ ...mk.program, one: { ...mk.program.one, sense: on ? 127 : MK_VOCODER.sense.def }, held }, "");
}

/** The names of the sounds and what is done with them: on the instrument there are only numbers. */
const mkNameBar = () =>
	el(
		"div",
		{ className: "bar" },
		el("div", { className: "mkdisplay" }, ...mkChooser()),
		el("i", { className: "mklamp", title: "音が出ているとき光る" }),
	);
const mkSimulator = (isFront) => [
	isFront
		? mkFrontPanel()
		: el("div", { className: "mkcase" }, mkTop(), el("div", { className: "mkgrid" }, ...mkSections()), mkBottom()),
	el(
		"div",
		{ className: "panel mktools" },
		...(isFront ? [mkNameBar()] : []),
		...(mkHearsVoice() ? [mkVoiceBar()] : []),
		el(
			"div",
			{ className: "bar" },
			el("button", { textContent: "この音を残す", onclick: keepMkProgram }),
			...(mk.from.startsWith("mine:")
				? [el("button", { textContent: "一覧から外す", onclick: dropMkProgram })]
				: []),
			el("button", {
				textContent: "はじめから作る",
				onclick: () => setMkProgram({ name: "INIT", mode: mk.program.mode }, ""),
			}),
			el("span", { className: "push" }),
			el("button", {
				textContent: "この音を DTM で弾く",
				onclick: playMkInDaw,
				title: "この音のクリップを置いて、鍵盤を開く",
			}),
		),
		gearNote(
			"パソコンの鍵盤でも弾けます。A〜; が鍵盤、Z と X がオクターブです。つまみは、ダブルクリックで元の値に戻ります。",
		),
		gearNote(
			"音の作り方、波形、128個の音は、このスタジオのものです。つまみの範囲と MIDI は KORG microKORG の公開資料に合わせてあり、実機と音のデータをやりとりできます。同じ音にはなりません。KORG とは関係がなく、承認も受けていません。",
		),
	),
];

function mkReal() {
	const settings = mkSettings();
	const outputs = gearLine.now?.outputs ?? [];
	const output = mkOutput();
	const order = (words, act, isBusy) =>
		el("button", {
			textContent: words,
			disabled: !output || !!mk.asked,
			onclick: act,
			...(isBusy ? { ariaBusy: "true" } : {}),
		});
	const file = el("input", {
		type: "file",
		accept: ".syx,application/octet-stream",
		hidden: true,
		onchange: () => file.files[0] && openMkFile(file.files[0]),
	});
	return [
		el(
			"div",
			{ className: "panel mkreal" },
			connectStep(
				"1",
				"MIDI でつなぐ",
				gearNote(
					"つなげる実機は KORG microKORG です。その MIDI OUT と MIDI IN を、MIDI インターフェースの IN と OUT へ、2本のケーブルでつなぎます。",
				),
				outputs.length
					? gearSelect(
							"MIDI の出口",
							[["", "自動で探す"], ...outputs.map(({ name }) => [name, name])],
							outputs.some(({ name }) => name === settings.out) ? settings.out : "",
							(out) => saveMk({ out }).then(renderMk),
						)
					: gearNote("MIDI の機器は、まだ見つかっていません。"),
				outputs.length && !output
					? gearNote("microKORG という名前の出口がありません。microKORG をつないだ出口を選んでください。")
					: "",
				gearSelect(
					"MIDI チャンネル",
					Array.from({ length: 16 }, (_, i) => [String(i), String(i + 1)]),
					String(settings.channel),
					(channel) => saveMk({ channel: +channel }).then(renderMk),
				),
				gearNote("つなぐと、実機の鍵盤、ホイール、つまみで、シミュレーターが動きます。"),
			),
			connectStep(
				"2",
				"音をやりとりする",
				el(
					"div",
					{ className: "bar" },
					order(mk.asked?.what === "current" ? "待っています…" : "実機の今の音を読み込む", () => askMk("current")),
					order(mk.asked?.what === "all" ? "待っています…（15秒ほど）" : "実機の128個を全部読み込む", () =>
						askMk("all"),
					),
					order("この音を実機に送る", () => {
						if (isMkDumpShut()) return;
						sendMk(mkDumpOf(mk.program, settings.channel));
						showToast(`「${mk.program.name}」を送りました。実機に残すときは、WRITE を2回押してください。`);
					}),
				),
				el(
					"div",
					{ className: "bar" },
					setPressedButton(
						el("button", {
							textContent: "つまみを実機にも伝える",
							title: "オンの間は、ここで音を選ぶと実機の音も変わります。実機で保存していない変更は消えます。",
							onclick: () => saveMk({ live: !settings.live }).then(renderMk),
						}),
						settings.live,
					),
					el("button", { textContent: "ファイルから読み込む（.syx）", onclick: () => file.click() }),
					el("button", { textContent: "この音をファイルに（.syx）", onclick: saveMkFile }),
					file,
				),
				gearNote(
					"読み込めないときは、microKORG で SHIFT と 4 を押し、SYSTEM EXCLUSIVE を Enable にします。読み込みで実機の音が変わることはありません。送った音は、WRITE を押すまで実機には残りません。",
				),
				gearNote("この画面のやりとりは KORG の MIDI の仕様書どおりに作りました。実機ではまだ確かめていません。"),
			),
			...lineInSteps("microKORG", 3, renderMk),
		),
	];
}

function renderMk() {
	if (!isMkShown()) return;
	followMk();
	releaseMkKeys();
	const page = $("gvMk");
	const { scrollTop } = page;
	redrawKeepingFocus(page, () =>
		page.replaceChildren(
			choiceButtons({
				className: "seg",
				options: [
					["sim", "本体"],
					["all", "全部のつまみ"],
					["real", "実機とつなぐ"],
				],
				chosen: mk.view,
				onPick: (view) => {
					if (view !== mk.view) {
						if (view === "real" || mk.view === "real") stopMk();
						leaveMkFront();
						leaveLineIn();
					}
					mk.view = view;
					renderMk();
				},
			}),
			...(mk.view === "real" ? mkReal() : mkSimulator(mk.view === "sim")),
		),
	);
	page.scrollTop = scrollTop;
	paintMkKeys();
	paintMkFront();
}
function paintMkKeys() {
	if (!isMkShown() || mk.view === "real") return;
	for (const key of $("gvMk").querySelectorAll(".mkkeys [data-midi]"))
		key.classList.toggle("on", mk.held.has(+key.dataset.midi));
}
/** Once a knob was moved the program is none of the list any more. */
function paintMkName() {
	if ($("mkProgram")) $("mkProgram").value = mk.from;
}

/** With every picture: the lamp that says it sounds, and what the real one's input hears. */
function tickMk() {
	if (mk.view === "real") tickLineIn($("gvMk"));
	const lamp = $("gvMk").querySelector(".mklamp");
	if (lamp) lamp.style.setProperty("--lit", clamp((mk.player?.level ?? 0) * 3, 0, 1).toFixed(2));
	const input = $("gvMk").querySelector('[data-mkled="in1"]');
	if (!input) return;
	const heard = routing.mic ? (mk.player?.heard ?? 0) : 0;
	input.classList.toggle("lit", heard > 0.02);
	input.classList.toggle("over", heard > 0.98);
}

onPlayedNote(({ on, note, velocity }) => {
	if (!isMkShown()) return false;
	// From MIDI the keys already say which note they are: the octave set here is for the keys drawn here.
	const { synth } = mkPlayer();
	if (on) synth.noteOn(note, clamp(Math.round(velocity * 127), 1, 127), !mkGlobal().position);
	else synth.noteOff(note);
	return true;
});

addEventListener(
	"keydown",
	(event) => {
		if (!isMkShown() || mk.view === "real" || isTyping(event)) return;
		if (event.metaKey || event.ctrlKey || event.altKey) return;
		if (event.code === "KeyZ" || event.code === "KeyX") {
			event.preventDefault();
			releaseMkKeys();
			shiftMkOctave(event.code === "KeyZ" ? -1 : 1);
			renderMk();
			return;
		}
		const step = TYPED_NOTES[event.code];
		if (step == null) return;
		event.preventDefault();
		if (event.repeat || mk.typed.has(event.code)) return;
		mk.typed.set(event.code, 60 + step);
		pressMk(60 + step, 0.8);
	},
	true,
);
addEventListener("keyup", (event) => {
	const midi = mk.typed.get(event.code);
	if (midi === undefined) return;
	mk.typed.delete(event.code);
	releaseMk(midi);
});
