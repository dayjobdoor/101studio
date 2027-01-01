// Draws the front of the microKORG: a black panel with cream bars between wooden sides, everything where photographs of the
// instrument and its manual (p. 2 and 3) have it. The five knobs' names stand in the two tables, and are pressed there too.

/** The seven bars of a sign: top, right above, right below, bottom, left below, left above, middle. */
const MK_BARS = {
	...{
		0: "abcdef",
		1: "bc",
		2: "abdeg",
		3: "abcdg",
		4: "bcfg",
		5: "acdfg",
		6: "acdefg",
		7: "abc",
		8: "abcdefg",
		9: "abcdfg",
	},
	...{
		A: "abcefg",
		b: "cdefg",
		C: "adef",
		c: "deg",
		d: "bcdeg",
		E: "adefg",
		F: "aefg",
		G: "acdef",
		g: "abcdfg",
		H: "bcefg",
		i: "c",
	},
	...{ L: "def", m: "aceg", n: "ceg", o: "cdeg", P: "abefg", q: "abcfg", r: "eg", S: "acdfg", t: "defg", U: "bcdef" },
	...{ u: "cde", w: "acde", X: "adg", Y: "bcdfg", h: "cefg", "-": "g", "~": "bcg" },
};
const MK_BAR_PATHS = {
	a: "M4 2H16L14 5H6Z",
	b: "M17 3V15L15.5 16 14 14V6Z",
	c: "M17 31V19L15.5 18 14 20V28Z",
	d: "M4 32H16L14 29H6Z",
	e: "M3 31V19L4.5 18 6 20V28Z",
	f: "M3 3V15L4.5 16 6 14V6Z",
	g: "M5 17L6.5 15.5H13.5L15 17 13.5 18.5H6.5Z",
};
const mkSvg = (name, attributes, ...parts) => {
	const node = document.createElementNS("http://www.w3.org/2000/svg", name);
	for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
	node.append(...parts);
	return node;
};
/** Three signs of seven bars, each with its dot, drawn for `words` such as "A.11" or " -1". */
function mkSevenBars(words) {
	const signs = [];
	for (const char of words)
		if (char === "." && signs.length) signs.at(-1).dot = true;
		else signs.push({ char, dot: false });
	while (signs.length < 3) signs.push({ char: " ", dot: false });
	return mkSvg(
		"svg",
		{ viewBox: "0 0 72 34", "aria-hidden": "true" },
		...signs
			.slice(0, 3)
			.map(({ char, dot }, i) =>
				mkSvg(
					"g",
					{ transform: `translate(${i * 24 + 1} 0) skewX(-5)` },
					...Object.entries(MK_BAR_PATHS).map(([bar, d]) =>
						mkSvg("path", { d, class: (MK_BARS[char] ?? "").includes(bar) ? "lit" : "" }),
					),
					mkSvg("circle", { cx: 20.5, cy: 31, r: 1.7, class: dot ? "lit" : "" }),
				),
			),
	);
}

const mkTitle = (words) => el("h4", { textContent: words });
/** A lit key of clear plastic. `state`: "on", "blinks" or "". */
function mkKey(name, label, press, extra = {}) {
	const button = el("button", { className: "mkkey", ariaLabel: label, title: label, onclick: press, ...extra });
	button.dataset.mkf = name;
	return button;
}
const mkLed = (name, className = "") => {
	const led = el("i", { className: `mkled ${className}` });
	led.dataset.mkled = name;
	return led;
};

/** A dial with names around it: `places` from the lower left on, clockwise. Pressing a name turns it there. */
function mkDial({ label, places, value, turn, className = "" }) {
	const input = el("input", { type: "range", min: 0, max: places.length - 1, step: 1, value, ariaLabel: label });
	input.setAttribute("aria-valuetext", places[value]?.words ?? "");
	input.onchange = () => +input.value !== value && turn(+input.value);
	const knob = createKnob(input, label, (at) => places[at].words);
	knob.classList.add("mkround");
	return el(
		"div",
		{ className: `mkdial ${className}` },
		knob,
		...places.map(({ words, other, className: kind = "" }, i) =>
			setPressedButton(
				el(
					"button",
					{ className: `mkplace at${i} ${kind}`, ariaLabel: words, onclick: () => turn(i) },
					...(other ? [el("small", { textContent: other })] : []),
					// A long name may go on below after its stroke.
					el("span", { textContent: words.replace("/", "/\u200b") }),
				),
				i === value,
			),
		),
	);
}

const MK_KNOB_NAMES = ["CUTOFF", "RESONANCE", "EG ATTACK", "EG RELEASE", "TEMPO"];
function mkFrontKnobs() {
	return mkKnobs().map((knob, i) => {
		const { min, max, value } = knob ?? { min: 0, max: 1, value: 0 };
		const label = `${i + 1} / ${MK_KNOB_NAMES[i]}`;
		const input = el("input", { type: "range", min, max, step: 1, value, ariaLabel: label, disabled: !knob });
		input.dataset.mkknob = i;
		input.oninput = () => turnMkKnob(i, +input.value);
		return el("div", { className: "mkedit" }, createKnob(input, label, knob ? knob.sign : () => "---"));
	});
}

/**
 * One of the two tables under the knobs: a row for each place of the dial, a column for each knob. What a synth and a vocoder
 * have by the same name stands once, not twice as on the instrument, to be read at this size.
 */
function mkTable(dial) {
	const kinds = ["synth", "vocoder"];
	const isOn = mkFront.active === dial + 1;
	return el(
		"div",
		{ className: "mktable", role: "group", ariaLabel: `EDIT SELECT ${dial + 1}` },
		...MK_SECTIONS.synth[dial].map((synth, i) => {
			const rows = [synth, MK_SECTIONS.vocoder[dial][i]];
			const isShared = /^(GLOBAL|MIDI)$/.test(synth[0]);
			const pair = (words) =>
				isShared
					? [el("span", { textContent: words[0] ?? "" })]
					: words[0] === words[1]
						? [el("span", { textContent: words[0] ?? "" })]
						: words.map((one, k) => el("span", { className: kinds[k], textContent: one ?? "" }));
			return setPressedButton(
				el(
					"button",
					{
						className: `mkline${isShared ? " shared" : ""}`,
						ariaLabel: rows[mkKind() === "vocoder" ? 1 : 0][0],
						onclick: () => turnMkDial(dial, i),
					},
					el("b", {}, ...pair(rows.map(([name]) => name))),
					...Array.from({ length: 5 }, (_, k) => el("i", {}, ...pair(rows.map(([, knobs]) => knobs[k]?.[0])))),
				),
				isOn && mkFront.dials[dial] === i,
			);
		}),
	);
}

function mkFrontPanel() {
	const kind = mkKind();
	const volume = el("input", { type: "range", min: 0, max: 1, step: 0.01, value: mk.volume, ariaLabel: "音量" });
	volume.oninput = () => {
		mk.volume = +volume.value;
		if (mk.player) glideTo(mk.player.out.gain, mk.volume);
	};
	const names = (dial) =>
		MK_SECTIONS[kind][dial].map(([words], i) => {
			const other = MK_SECTIONS[kind === "synth" ? "vocoder" : "synth"][dial][i][0];
			return {
				words,
				other: other === words ? "" : other,
				className: /^(GLOBAL|MIDI)$/.test(words) ? "boxed" : kind,
			};
		});
	const timbre = mkKey("timbre", kind === "vocoder" ? "FORMANT HOLD" : "TIMBRE SELECT", () => {
		if (performance.now() - mkFront.pressed < 1900 || !mkFront.pressed) pressMkTimbre();
		mkFront.pressed = 0;
	});
	timbre.title =
		kind === "vocoder"
			? "いまの声の響きを固めて、話さなくても鳴らせるようにする"
			: "直す音色を選ぶ（Layer のとき）。2秒押し続けると、2つを同時に直せる";
	timbre.onpointerdown = () => {
		mkFront.pressed = performance.now();
		clearTimeout(mkFront.holding);
		mkFront.holding = setTimeout(() => {
			if (mk.program.mode !== "layer" || !mkFront.pressed) return;
			mkFront.isSynced = true;
			mk.part = "one";
			renderMk();
			mkFront.pressed = 1;
		}, 2000);
	};
	timbre.onpointerup = timbre.onpointerleave = () => clearTimeout(mkFront.holding);
	return el(
		"div",
		{ className: "mkcase front" },
		el(
			"div",
			{ className: "mkbrow", ariaHidden: "true" },
			el("b", { textContent: "101" }),
			el("span", {}, "SYNTHESIZER", el("small", { textContent: "VOCODER / ARPEGGIATOR" })),
		),
		el(
			"div",
			{ className: `mkface ${kind}` },
			el(
				"section",
				{ className: "mkleftside" },
				mkTitle("VOLUME"),
				createKnob(volume, "VOLUME", percent),
				mkTitle("ARPEGGIATOR"),
				el(
					"div",
					{ className: "mkpair" },
					el("label", {}, el("span", { textContent: "TEMPO" }), mkLed("tempo", "beat")),
					el("label", {}, el("span", { textContent: "ON/OFF" }), mkKey("arp", "ARPEGGIATOR ON/OFF", pressMkArp)),
				),
				mkTitle("OCTAVE SHIFT"),
				el(
					"div",
					{ className: "mkpair" },
					el(
						"label",
						{},
						el("span", { textContent: "DOWN" }),
						mkKey("down", "1オクターブ下げる（Z）", () => pressMkOctave(-1)),
					),
					el(
						"label",
						{},
						el("span", { textContent: "UP" }),
						mkKey("up", "1オクターブ上げる（X）", () => pressMkOctave(1)),
					),
				),
			),
			el(
				"section",
				{ className: "mkprograms" },
				mkTitle("PROGRAM SELECT"),
				el(
					"div",
					{ className: "mkselect" },
					mkDial({
						label: "PROGRAM SELECT",
						className: "bank",
						places: MK_BANKS.map((words, i) => ({ words, className: i === 7 ? "vocoder" : "" })),
						value: ((typeof mkFront.write === "number" ? mkFront.write : mkFront.place) % 64) >> 3,
						turn: turnMkBank,
					}),
					el(
						"div",
						{ className: "mkaudio" },
						el("b", { textContent: "AUDIO IN" }),
						el("span", {}, "1", mkLed("in1")),
						el("span", {}, "2", mkLed("in2")),
					),
					el(
						"label",
						{ className: "mkside" },
						el("span", { textContent: "○A SIDE B✳" }),
						mkKey("side", "BANK SIDE", pressMkSide),
					),
					el("div", { className: "mkscreen", role: "status", ariaLabel: "表示" }),
					el(
						"div",
						{ className: "mkwrite" },
						el("label", {}, el("span", { textContent: "WRITE" }), mkKey("write", "WRITE", pressMkWrite)),
						el("label", {}, el("span", { textContent: "SHIFT" }), mkKey("shift", "SHIFT", pressMkShift)),
					),
				),
				mkTitle("PROGRAM NUMBER"),
				el(
					"div",
					{ className: "mknumbers" },
					...Array.from({ length: 8 }, (_, i) =>
						el(
							"label",
							{},
							el("span", { textContent: String(i + 1) }),
							mkKey(`n${i}`, `PROGRAM NUMBER ${i + 1}`, () => pressMkNumber(i)),
						),
					),
				),
			),
			el(
				"section",
				{ className: "mkselects" },
				mkTitle("EDIT SELECT"),
				el(
					"div",
					{ className: "mktimbre" },
					timbre,
					el(
						"span",
						{},
						el("small", { className: "vocoder", textContent: "FORMANT HOLD" }),
						el("small", { textContent: "TIMBRE SELECT" }),
						el("span", {}, "1", mkLed("timbre1"), "2", mkLed("timbre2")),
					),
				),
				...[0, 1].map((dial) =>
					mkDial({
						label: `EDIT SELECT ${dial + 1}`,
						className: "select",
						places: names(dial),
						value: mkFront.dials[dial],
						turn: (place) => turnMkDial(dial, place),
					}),
				),
			),
			el(
				"section",
				{ className: "mkedits" },
				el(
					"div",
					{ className: "mkknobs" },
					el("div", { className: "mkoriginal" }, el("span", { textContent: "ORIGINAL VALUE" }), mkLed("original")),
					...mkFrontKnobs(),
				),
				...[0, 1].flatMap((dial) => [
					el(
						"h4",
						{ className: "mkbar" },
						el("b", { textContent: String(dial + 1) }),
						mkLed(`synth${dial + 1}`),
						"SYNTH",
						mkLed(`vocoder${dial + 1}`, "green"),
						"VOCODER",
					),
					mkTable(dial),
				]),
			),
		),
		mkBottom(true),
	);
}

/** Brings the display, the lamps and the keys' lights to what the instrument does. */
function paintMkFront() {
	if (!isMkShown() || mk.view !== "sim") return;
	const page = $("gvMk");
	const screen = page.querySelector(".mkscreen");
	if (!screen) return;
	const { program } = mk;
	const { sign, blinks } = mkDisplay();
	screen.replaceChildren(mkSevenBars(sign));
	screen.classList.toggle("blinks", !!blinks);
	screen.setAttribute("aria-label", `表示: ${sign}`);
	const light = (name, state) => {
		const key = page.querySelector(`[data-mkf="${name}"]`);
		key.classList.toggle("lit", state === "on" || state === true);
		key.classList.toggle("blinks", state === "blinks");
		key.setAttribute("aria-pressed", String(!!state));
	};
	const { shift, write, demo, fine, isShift } = mkFront;
	light("arp", !!program.all.arp);
	light("down", mk.octave < 0 || !!demo || !!fine);
	light("up", mk.octave > 0 || !!demo || !!fine);
	// One octave is green, two orange, three red, as value steps are too.
	for (const [name, reach] of [
		["down", -mk.octave],
		["up", mk.octave],
	])
		page.querySelector(`[data-mkf="${name}"]`).dataset.reach = fine ? 3 : Math.max(0, reach);
	light("side", (typeof write === "number" ? write : mkFront.place) >= 64);
	light("write", write === null ? "" : "blinks");
	light("shift", isShift || !!shift || write !== null || !!demo || !!fine);
	light("timbre", program.mode === "vocoder" && program.one.sense >= 127);
	const { all } = program;
	for (let i = 0; i < 8; i++) {
		let state = i === ((typeof write === "number" ? write : mkFront.place) & 7);
		if (demo) state = i < MK_DEMOS.length;
		else if (shift) state = shift.number === i + 1 && (mkShiftFunction(shift).isReady ? "blinks" : "on");
		else if (write === "global") state = "";
		else if (write === null && isMkStepping()) state = i > all.last ? "" : (all.steps >> i) & 1 ? "on" : "blinks";
		light(`n${i}`, state);
	}
	const led = (name, state) => {
		const lamp = page.querySelector(`[data-mkled="${name}"]`);
		lamp.classList.toggle("lit", !!state && state !== "blinks");
		lamp.classList.toggle("blinks", state === "blinks");
	};
	page.querySelector('[data-mkled="tempo"]').style.setProperty("--beat", `${60 / mkInTempo(program).tempo}s`);
	const solo = mk.player?.synth.solo ?? null;
	const isHeld = program.mode === "vocoder" && program.one.sense >= 127;
	const lampOf = (part, i) =>
		program.mode === "layer" && (mkFront.isSynced || mk.part === part) ? (solo === i ? "blinks" : "on") : "";
	led("timbre1", program.mode === "vocoder" ? isHeld : lampOf("one", 0));
	led("timbre2", lampOf("two", 1));
	led("original", mkFront.shown?.isOriginal);
	for (const dial of [1, 2]) {
		const isLit = !mkFront.active || mkFront.active === dial;
		led(`synth${dial}`, !!shift || (isLit && program.mode !== "vocoder"));
		led(`vocoder${dial}`, !!shift || (isLit && program.mode === "vocoder"));
	}
}
