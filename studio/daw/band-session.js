// Live multi-genre Band Session: virtual musicians (Drums, Bass, Chords, Lead) jam in sync while the user plays along
// or sends the whole session into editable DTM tracks.

const BAND_GENRES = {
	reggae: {
		name: "レゲエ / ダブ",
		bpm: 76,
		key: 9,
		mode: "minor",
		prog: "ワンドロップ（i–VII）",
		swing: 12,
		players: {
			drums: {
				label: "ワン・ドロップ",
				kit: { kick: "........X.......", rim: "........x.......", hat: "x.o.x.o.x.o.x.o." },
				busy: { kick: "........X.....o.", hat: "x.o.x.x.x.o.x.x.", open: "..............o." },
			},
			bass: {
				label: "ダブ・ベース",
				inst: "deep",
				steps: [
					[2, 2, 0],
					[6, 3, 4],
					[10, 2, 0],
					[13, 2, 2],
				],
			},
			chords: {
				label: "スカンク＆バブル",
				inst: "guitar",
				steps: [
					[4, 1],
					[12, 1],
				],
				busy: [
					[4, 1],
					[6, 1],
					[12, 1],
					[14, 1],
				],
			},
			lead: {
				label: "メロディカ / ホーン",
				inst: "melodica",
				phrase: [
					[0, 3, 0],
					[4, 2, 2],
					[8, 4, 4],
					[13, 2, 2],
				],
			},
		},
	},
	jazz: {
		name: "ジャズ",
		bpm: 118,
		key: 0,
		mode: "major",
		prog: "ツーファイブ",
		swing: 36,
		players: {
			drums: {
				label: "スウィング・ライド",
				kit: { kick: "x...............", snare: "....o.......o...", hat: "x...x..ox...x..o" },
				busy: {
					kick: "x.........o.....",
					snare: "....o..o....o...",
					hat: "x..ox..ox..ox..o",
					open: "....o.......o...",
				},
			},
			bass: {
				label: "ウォーキングベース",
				inst: "upright",
				steps: [
					[0, 3, 0],
					[4, 3, 2],
					[8, 3, 4],
					[12, 3, 6],
				],
			},
			chords: {
				label: "ローズ・コンピング",
				inst: "epiano",
				steps: [
					[0, 3],
					[6, 2],
					[10, 3],
				],
				busy: [
					[0, 2],
					[3, 2],
					[6, 2],
					[10, 2],
					[14, 2],
				],
			},
			lead: {
				label: "サックス / トランペット",
				inst: "sax",
				phrase: [
					[2, 2, 4],
					[5, 3, 5],
					[10, 2, 2],
					[12, 3, 0],
				],
			},
		},
	},
	funk: {
		name: "ファンク / ソウル",
		bpm: 104,
		key: 4,
		mode: "minor",
		prog: "ステッパーズ",
		swing: 10,
		players: {
			drums: {
				label: "16ビート・ポケット",
				kit: { kick: "X.....x...x.....", snare: "....X.......X...", hat: "x.x.x.x.x.x.x.x." },
				busy: {
					kick: "X.....x...x..o..",
					snare: "....X..o....X..o",
					hat: "x.x.x.x.x.x.x.x.",
					open: "..............o.",
				},
			},
			bass: {
				label: "ファンクベース",
				inst: "fingerbass",
				steps: [
					[0, 2, 0],
					[3, 1, 0],
					[6, 2, 4],
					[10, 2, 5],
					[14, 2, 2],
				],
			},
			chords: {
				label: "カッティング",
				inst: "epiano",
				steps: [
					[0, 1],
					[3, 1],
					[6, 1],
					[10, 1],
					[14, 1],
				],
				busy: [
					[0, 1],
					[2, 1],
					[3, 1],
					[6, 1],
					[8, 1],
					[10, 1],
					[12, 1],
					[14, 1],
				],
			},
			lead: {
				label: "ホーン・セクション",
				inst: "trumpet",
				phrase: [
					[0, 2, 0],
					[3, 1, 2],
					[8, 2, 4],
					[11, 2, 2],
				],
			},
		},
	},
	rock: {
		name: "ロック / ブルース",
		bpm: 118,
		key: 9,
		mode: "major",
		prog: "ブルース12",
		swing: 4,
		players: {
			drums: {
				label: "ドライビング 8ビート",
				kit: { kick: "X.......X.x.....", snare: "....X.......X...", hat: "x.x.x.x.x.x.x.x." },
				busy: {
					kick: "X.....o.X.x...o.",
					snare: "....X.......X..o",
					hat: "x.x.x.x.x.x.x.x.",
					tomL: "..............x.",
				},
			},
			bass: {
				label: "ルート・ドライブ",
				inst: "fingerbass",
				steps: [
					[0, 2, 0],
					[2, 2, 0],
					[4, 2, 2],
					[6, 2, 4],
					[8, 2, 0],
					[10, 2, 0],
					[12, 2, 4],
					[14, 2, 2],
				],
			},
			chords: {
				label: "クランチギター",
				inst: "rockguitar",
				steps: [
					[0, 3],
					[4, 3],
					[8, 3],
					[12, 3],
				],
				busy: [
					[0, 2],
					[2, 2],
					[4, 2],
					[6, 2],
					[8, 2],
					[10, 2],
					[12, 2],
					[14, 2],
				],
			},
			lead: {
				label: "リードギター",
				inst: "rockguitar",
				phrase: [
					[0, 3, 0],
					[4, 2, 3],
					[6, 2, 4],
					[10, 4, 2],
				],
			},
		},
	},
	lofi: {
		name: "ローファイ",
		bpm: 80,
		key: 5,
		mode: "minor",
		prog: "丸の内",
		swing: 28,
		players: {
			drums: {
				label: "ブーンバップ・チル",
				kit: { kick: "x......x..x.....", snare: "....x.......x...", hat: "x.o.x.o.x.o.x.o." },
				busy: { kick: "x......x..x...o.", snare: "....x.......x..o", shaker: "x.o.x.o.x.o.x.o." },
			},
			bass: {
				label: "ウォームサブ",
				inst: "sub",
				steps: [
					[0, 6, 0],
					[8, 4, 4],
					[12, 3, 2],
				],
			},
			chords: {
				label: "メロウ・ローズ",
				inst: "epiano",
				steps: [[0, 14]],
				busy: [
					[0, 7],
					[8, 6],
				],
			},
			lead: {
				label: "アコギ・フレーズ",
				inst: "acguitar",
				phrase: [
					[2, 3, 2],
					[6, 3, 4],
					[10, 4, 0],
				],
			},
		},
	},
	bossa: {
		name: "ボサノバ",
		bpm: 122,
		key: 0,
		mode: "major",
		prog: "ツーファイブ",
		swing: 0,
		players: {
			drums: {
				label: "リム＆シェイカー",
				kit: { kick: "X.....x.X.....x.", rim: "x..x..x...x..x..", shaker: "x.o.x.o.x.o.x.o." },
				busy: { kick: "X.....x.X.....x.", rim: "x..x..x...x..x.o", shaker: "x.x.x.x.x.x.x.x." },
			},
			bass: {
				label: "ボッサベース",
				inst: "upright",
				steps: [
					[0, 5, 0],
					[6, 2, 4],
					[8, 5, 0],
					[14, 2, 4],
				],
			},
			chords: {
				label: "ナイロン・ギター",
				inst: "acguitar",
				steps: [
					[0, 2],
					[3, 2],
					[6, 2],
					[10, 2],
					[12, 2],
				],
				busy: [
					[0, 2],
					[3, 2],
					[6, 2],
					[8, 2],
					[11, 2],
					[14, 2],
				],
			},
			lead: {
				label: "メロウ・エレピ",
				inst: "epiano",
				phrase: [
					[0, 3, 4],
					[4, 2, 2],
					[8, 3, 0],
					[12, 3, 2],
				],
			},
		},
	},
};

const BAND_PLAYER_META = [
	["drums", "ドラム", "var(--a)", null],
	["bass", "ベース", "var(--b)", ["deep", "upright", "fingerbass", "rubber", "sub", "bass"]],
	[
		"chords",
		"コード",
		"var(--go)",
		["piano", "epiano", "acguitar", "rockguitar", "guitar", "bubble", "organ", "pad", "strings"],
	],
	[
		"lead",
		"リード",
		"var(--cue)",
		["sax", "trumpet", "melodica", "piano", "epiano", "acguitar", "rockguitar", "brass", "lead", "organ"],
	],
];

const BAND_JAM_SOUNDS = [
	"piano",
	"epiano",
	"acguitar",
	"rockguitar",
	"sax",
	"trumpet",
	"melodica",
	"organ",
	"guitar",
	"upright",
	"fingerbass",
	"brass",
	"lead",
	"strings",
];

const BAND_KEY_MAP = "awsedftgyhujkolp";

const bandState = {
	genre: "reggae",
	bpm: 76,
	key: 9,
	mode: "minor",
	prog: "ワンドロップ（i–VII）",
	playing: false,
	step: 0,
	nextTime: 0,
	timer: 0,
	uiTimers: new Set(),
	bus: null,
	gains: {},
	mySound: "epiano",
	myOct: 60,
	held: new Map(),
	/** The note each pressed key of the computer began: the octave may change before it is let go. */
	keys: new Map(),
	players: {
		drums: { on: true, solo: false, vol: 0.85, level: 1, inst: "drums" },
		bass: { on: true, solo: false, vol: 0.82, level: 1, inst: "deep" },
		chords: { on: true, solo: false, vol: 0.72, level: 1, inst: "guitar" },
		lead: { on: true, solo: false, vol: 0.65, level: 1, inst: "melodica" },
	},
};

const bandInstLabel = (key) =>
	INSTRUMENT_PRESETS[key]?.[0] ?? $("rSound")?.querySelector(`option[value="${key}"]`)?.textContent ?? key;

function bandScaleSteps(mode) {
	return SCALE_DEGREES[mode] || SCALE_DEGREES.major;
}

function bandDegrees() {
	const prog = progressionOf(bandState.prog);
	return (prog?.[1] || [1, 4, 5, 1]).slice(0, 4);
}

function bandChordInfo(barIndex) {
	const degrees = bandDegrees();
	const deg = degrees[barIndex % degrees.length] - 1;
	const scale = bandScaleSteps(bandState.mode);
	const root = (bandState.key + scale[deg % 7]) % 12;
	const third = (scale[(deg + 2) % 7] - scale[deg % 7] + 12) % 12;
	const fifth = (scale[(deg + 4) % 7] - scale[deg % 7] + 12) % 12;
	const seventh = (scale[(deg + 6) % 7] - scale[deg % 7] + 12) % 12;
	const isMin = third === 3;
	const isDim = isMin && fifth === 6;
	const suffix = isDim ? "m7♭5" : isMin ? "m7" : seventh === 11 ? "maj7" : "7";
	const midiBase = 48 + root;
	return {
		name: NOTE_NAMES[root] + suffix,
		root,
		deg,
		notes: [midiBase, midiBase + third, midiBase + fifth, midiBase + seventh],
	};
}

function ensureBandBus() {
	ensureAudio();
	if (bandState.bus && bandState.bus.ctx === audioCtx) return bandState.bus;
	const master = audioCtx.createGain();
	master.gain.value = 0.85;
	master.connect(sourceInput("daw"));
	const gains = {};
	for (const [id] of BAND_PLAYER_META) {
		const g = audioCtx.createGain();
		g.connect(master);
		gains[id] = g;
	}
	bandState.gains = gains;
	bandState.bus = { ctx: audioCtx, master, gains };
	applyBandMix();
	return bandState.bus;
}

function applyBandMix() {
	if (!bandState.bus) return;
	const anySolo = Object.values(bandState.players).some((p) => p.solo);
	for (const [id, p] of Object.entries(bandState.players)) {
		const active = p.on && (!anySolo || p.solo);
		const gain = bandState.gains[id];
		if (gain) glideTo(gain.gain, active ? p.vol : 0, 0.02);
	}
}

function pulseBandLed(id, strength = 1) {
	const led = document.querySelector(`[data-bn-led="${id}"]`);
	if (!led) return;
	led.style.width = `${Math.round(clamp(strength, 0.15, 1) * 100)}%`;
	clearTimeout(led._t);
	led._t = setTimeout(() => {
		led.style.width = "0%";
	}, 140);
}

function scheduleBandUi(when, fn) {
	const delayMs = Math.max(0, (when - audioCtx.currentTime) * 1000);
	const id = setTimeout(() => {
		bandState.uiTimers.delete(id);
		if (bandState.playing) fn();
	}, delayMs);
	bandState.uiTimers.add(id);
}

function playBandDrumHit(kind, when, velocity) {
	const bus = ensureBandBus();
	const p = bandState.players.drums;
	const anySolo = Object.values(bandState.players).some((x) => x.solo);
	if (!p.on || (anySolo && !p.solo)) return;
	ensureSource({ t: "hit", k: kind }).then((built) => {
		const buffer = built?.buffer;
		if (!buffer || !bandState.playing) return;
		const src = audioCtx.createBufferSource();
		const g = audioCtx.createGain();
		src.buffer = buffer;
		g.gain.value = velocity * 0.72;
		src.connect(g).connect(bus.gains.drums);
		src.start(Math.max(audioCtx.currentTime, when));
	});
	scheduleBandUi(when, () => pulseBandLed("drums", velocity));
}

function playBandNote(playerId, midi, when, seconds, velocity = 82) {
	const bus = ensureBandBus();
	const p = bandState.players[playerId];
	const anySolo = Object.values(bandState.players).some((x) => x.solo);
	if (!p.on || (anySolo && !p.solo)) return;
	const spec = instrumentSource(p.inst);
	startVoice(audioCtx, bus.gains[playerId], {
		sound: spec.sound,
		p: spec.p,
		midi,
		velocity,
		when: Math.max(audioCtx.currentTime + 0.005, when),
		seconds: Math.max(0.06, seconds),
		level: playerId === "chords" ? 0.36 : playerId === "bass" ? 0.72 : 0.56,
	});
	scheduleBandUi(when, () => pulseBandLed(playerId, velocity / 100));
}

/** The bar's hits by drum, a character a step: the live jam and the DAW play the same. */
function bandBarDrums(bar) {
	const part = BAND_GENRES[bandState.genre].players.drums;
	const { level } = bandState.players.drums;
	const hits = { ...(level === 2 ? part.busy : part.kit) };
	if (level === 0) for (const hit in hits) hits[hit] = hits[hit].replaceAll("o", ".");
	if (level === 2 && bar === 3)
		for (const [hit, at, mark] of [
			["snare", 12, "x"],
			["snare", 14, "x"],
			["tomL", 15, "X"],
		]) {
			const steps = hits[hit] ?? ".".repeat(16);
			if (!/x/i.test(steps[at])) hits[hit] = steps.slice(0, at) + mark + steps.slice(at + 1);
		}
	return hits;
}

/** The bar's notes of a player, [step, steps long, MIDI, velocity]: the live jam and the DAW play the same. */
function bandBarNotes(id, bar) {
	const part = BAND_GENRES[bandState.genre].players[id];
	const { level } = bandState.players[id];
	const chord = bandChordInfo(bar);
	const scale = bandScaleSteps(bandState.mode);
	const pitchOf = (degree) => (bandState.key + scale[degree % 7]) % 12;
	if (id === "bass") {
		const notes = part.steps
			.filter(([step]) => level > 0 || step < 10)
			.map(([step, len, off]) => {
				const degree = chord.deg + off;
				return [step, len, clamp(36 + pitchOf(degree) + (degree >= 7 ? 12 : 0), 31, 55), level === 2 ? 95 : 82];
			});
		if (level === 2) notes.push([15, 1, 36 + ((bandChordInfo(bar + 1).root + 11) % 12), 68]);
		return notes;
	}
	if (id === "chords")
		return (level === 2 ? part.busy : part.steps)
			.filter(([step]) => level > 0 || step <= 4)
			.flatMap(([step, len]) => chord.notes.map((midi) => [step, len, midi, level === 2 ? 84 : 70]));
	if (level === 0 && bar % 2 === 0) return [];
	const shift = bar === 2 ? 1 : bar === 3 ? 2 : 0;
	return part.phrase
		.filter(([step]) => level > 0 || step <= 6)
		.map(([step, len, off]) => {
			const midi = 60 + pitchOf(chord.deg + off + shift) + (off >= 4 ? 12 : 0);
			return [step, len, clamp(midi, 55, 84), level === 2 ? 86 : 70];
		});
}

/** How much later than written a step is played, in steps: every second one swings. */
const bandSwing = (step) => (step % 2 ? BAND_GENRES[bandState.genre].swing / 200 : 0);

function scheduleBandStep(step, when) {
	const stepSec = 60 / bandState.bpm / 4;
	const bar = Math.floor(step / 16) % 4;
	const s = step % 16;
	const at = when + bandSwing(s) * stepSec;

	scheduleBandUi(at, () => {
		$("bnBeat").textContent = `${bar + 1} | ${Math.floor(s / 4) + 1}`;
		document.querySelectorAll("#bnChordRow .bnch").forEach((elBar, i) => elBar.classList.toggle("now", i === bar));
	});

	for (const [hit, steps] of Object.entries(bandBarDrums(bar)))
		if (steps[s] !== ".") playBandDrumHit(hit, at, { X: 1, x: 0.78, o: 0.48 }[steps[s]]);
	for (const id of ["bass", "chords", "lead"])
		bandBarNotes(id, bar)
			.filter(([begins]) => begins === s)
			.forEach(([, len, midi, velocity], i) => {
				playBandNote(id, midi, at + i * 0.012, len * stepSec * 0.92, velocity);
			});
}

function tickBandSession() {
	if (!bandState.playing) return;
	const stepSec = 60 / bandState.bpm / 4;
	// A page that was held back goes on from now: what it missed would sound all at once.
	const missed = Math.max(0, Math.floor((audioCtx.currentTime - bandState.nextTime) / stepSec));
	bandState.step = (bandState.step + missed) % 64;
	bandState.nextTime += missed * stepSec;
	while (bandState.nextTime < audioCtx.currentTime + 0.14) {
		scheduleBandStep(bandState.step, bandState.nextTime);
		bandState.step = (bandState.step + 1) % 64;
		bandState.nextTime += stepSec;
	}
}

function startBandSession() {
	ensureBandBus();
	if (bandState.playing) return;
	bandState.playing = true;
	bandState.step = 0;
	bandState.nextTime = audioCtx.currentTime + 0.05;
	bandState.timer = setInterval(tickBandSession, 30);
	renderBandTransport();
}

function releaseAllBandJamKeys() {
	bandState.keys.clear();
	for (const [midi, voice] of [...bandState.held.entries()]) {
		try {
			voice.stop(audioCtx?.currentTime || 0);
		} catch {}
		bandState.held.delete(midi);
		document.querySelector(`[data-bn-midi="${midi}"]`)?.classList.remove("lit");
	}
}

function stopBandSession() {
	bandState.playing = false;
	clearInterval(bandState.timer);
	bandState.timer = 0;
	for (const id of bandState.uiTimers) clearTimeout(id);
	bandState.uiTimers.clear();
	releaseAllBandJamKeys();
	for (const id of Object.keys(bandState.players)) pulseBandLed(id, 0);
	document.querySelectorAll("#bnChordRow .bnch.now").forEach((node) => node.classList.remove("now"));
	renderBandTransport();
}

function selectBandGenre(genreId) {
	const g = BAND_GENRES[genreId];
	if (!g) return;
	bandState.genre = genreId;
	bandState.bpm = g.bpm;
	bandState.key = g.key;
	bandState.mode = g.mode;
	bandState.prog = g.prog;
	for (const [id] of BAND_PLAYER_META) {
		bandState.players[id].inst = g.players[id].inst || "drums";
	}
	renderBandSession();
}

function renderBandTransport() {
	const btn = $("bnPlay");
	if (!btn) return;
	setButtonIcon(btn, bandState.playing ? "stop" : "play", bandState.playing ? "停止" : "セッション開始");
	btn.append(bandState.playing ? "停止" : "セッション開始");
	btn.classList.toggle("on", bandState.playing);
	btn.classList.toggle("hot", bandState.playing);
}

function renderBandChords() {
	const row = $("bnChordRow");
	if (!row) return;
	row.replaceChildren(
		...Array.from({ length: 4 }, (_, i) => {
			const info = bandChordInfo(i);
			return el(
				"button",
				{
					type: "button",
					className: "bnch" + (bandState.playing && Math.floor(bandState.step / 16) % 4 === i ? " now" : ""),
					onclick: () => {
						bandState.step = i * 16;
						if (!bandState.playing) startBandSession();
					},
				},
				el("small", { textContent: `${i + 1} 小節目` }),
				el("b", { textContent: info.name }),
			);
		}),
	);
}

function renderBandPlayers() {
	const box = $("bnPlayers");
	if (!box) return;
	const g = BAND_GENRES[bandState.genre];
	const anySolo = Object.values(bandState.players).some((p) => p.solo);
	box.replaceChildren(
		...BAND_PLAYER_META.map(([id, title, color, choices]) => {
			const p = bandState.players[id];
			const active = p.on && (!anySolo || p.solo);
			const muteBtn = el("button", {
				type: "button",
				className: p.on ? "on go" : "",
				textContent: p.on ? "ON" : "MUTE",
				onclick: () => {
					p.on = !p.on;
					applyBandMix();
					renderBandPlayers();
				},
			});
			const soloBtn = el("button", {
				type: "button",
				className: p.solo ? "on am" : "",
				textContent: "SOLO",
				onclick: () => {
					p.solo = !p.solo;
					applyBandMix();
					renderBandPlayers();
				},
			});
			const vol = el("input", {
				type: "range",
				className: "f h",
				min: 0,
				max: 1,
				step: 0.01,
				value: p.vol,
				ariaLabel: `${title} 音量`,
			});
			vol.oninput = () => {
				p.vol = +vol.value;
				applyBandMix();
			};
			const intensity = el(
				"div",
				{ className: "seg bnpl-int", role: "group", ariaLabel: `${title} の強さ` },
				...["控えめ", "ふつう", "熱い"].map((word, lv) =>
					el("button", {
						type: "button",
						className: p.level === lv ? "on hot" : "",
						textContent: word,
						onclick: () => {
							p.level = lv;
							renderBandPlayers();
						},
					}),
				),
			);
			const select = choices
				? el(
						"select",
						{
							ariaLabel: `${title} の楽器`,
							onchange: (event) => {
								p.inst = event.target.value;
							},
						},
						...choices.map((key) =>
							el("option", { value: key, textContent: bandInstLabel(key), selected: p.inst === key }),
						),
					)
				: null;
			const led = el("i");
			led.dataset.bnLed = id;
			const card = el(
				"div",
				{ className: "bnpl" + (active ? "" : " muted") },
				el(
					"div",
					{ className: "bnpl-h" },
					el("b", { textContent: title }),
					el("span", { className: "bnpl-role", textContent: g.players[id].label }),
				),
				el("div", { className: "bnpl-led" }, led),
				el("div", { className: "bnpl-act" }, muteBtn, soloBtn),
				el("div", { className: "bnpl-vol" }, el("span", { className: "lb", textContent: "音量" }), vol),
				intensity,
				...(select ? [select] : []),
			);
			card.style.setProperty("--pl-c", color);
			return card;
		}),
	);
}

function playJamKey(midi, down) {
	if (down) {
		if (bandState.held.has(midi)) return;
		const bus = ensureBandBus();
		const spec = instrumentSource(bandState.mySound);
		const voice = startVoice(audioCtx, bus.master, {
			sound: spec.sound,
			p: spec.p,
			midi,
			velocity: 92,
			when: audioCtx.currentTime,
			level: 0.72,
		});
		bandState.held.set(midi, voice);
		$("bnNoteNow").textContent =
			`${NOTE_NAMES[midi % 12]}${Math.floor(midi / 12) - 1} · ${bandInstLabel(bandState.mySound)}`;
	} else {
		const voice = bandState.held.get(midi);
		if (voice) {
			voice.stop(audioCtx.currentTime);
			bandState.held.delete(midi);
		}
	}
	document.querySelector(`[data-bn-midi="${midi}"]`)?.classList.toggle("lit", down);
}

function renderBandKeyboard() {
	const box = $("bnKeys");
	if (!box) return;
	const scale = new Set(bandScaleSteps(bandState.mode).map((s) => (bandState.key + s) % 12));
	const base = bandState.myOct;
	$("bnOct").textContent = `C${Math.floor(base / 12) - 1}`;
	const nodes = [];
	for (let i = 0; i < 20; i++) {
		const midi = base + i;
		const pc = midi % 12;
		const blk = [1, 3, 6, 8, 10].includes(pc);
		const btn = el("button", {
			type: "button",
			className:
				"bnk" + (blk ? " blk" : "") + (scale.has(pc) ? " in-scale" : "") + (pc === bandState.key ? " root" : ""),
			textContent: blk ? "" : NOTE_NAMES[pc],
		});
		btn.dataset.bnMidi = String(midi);
		btn.onpointerdown = (event) => {
			event.preventDefault();
			btn.setPointerCapture(event.pointerId);
			playJamKey(midi, true);
		};
		btn.onpointerup = btn.onpointercancel = () => playJamKey(midi, false);
		nodes.push(btn);
	}
	box.replaceChildren(...nodes);
}

function renderBandSession() {
	$("bnGenres").replaceChildren(
		...Object.entries(BAND_GENRES).map(([id, g]) =>
			el("button", {
				type: "button",
				className: bandState.genre === id ? "on hot" : "",
				textContent: g.name,
				onclick: () => selectBandGenre(id),
			}),
		),
	);
	$("bnBpm").value = String(bandState.bpm);
	$("bnKey").value = String(bandState.key);
	$("bnMode").value = bandState.mode;
	$("bnProg").value = bandState.prog;
	$("bnMySound").value = bandState.mySound;
	renderBandTransport();
	renderBandChords();
	renderBandPlayers();
	renderBandKeyboard();
}

/** Exports the active Band Session into editable multi-track DTM clips (4-bar loop). */
async function sendBandToDaw() {
	const g = BAND_GENRES[bandState.genre];
	const bars = 4;
	const everyBar = Array.from({ length: bars }, (_, bar) => bar);
	// A song in work keeps its tempo: its recordings and other parts go by it.
	const ops = isProjectEmpty() ? { bpm: bandState.bpm } : {};
	const order = (tracks().at(-1)?.ord ?? -1) + 1;

	// Drums clip (4 bars of pattern steps)
	if (bandState.players.drums.on) {
		const hitMap = { kick: 0, snare: 1, clap: 2, hat: 3, open: 4, rim: 5, cow: 6, shaker: 7, tomL: 8, tomH: 9 };
		const played = everyBar.map(bandBarDrums);
		const steps = {};
		for (const hit of new Set(played.flatMap(Object.keys)))
			steps[hitMap[hit]] = played.map((hits) => hits[hit] ?? ".".repeat(16)).join("");
		const pads = Object.fromEntries(Object.keys(steps).map((i) => [i, deepCopy(DEFAULT_KIT[i])]));
		const trkId = createId();
		ops["trk:" + trkId] = {
			name: `${g.name} ドラム`,
			ord: order,
			vol: bandState.players.drums.vol,
			pan: 0,
			color: TRACK_COLORS[0],
		};
		ops["clip:" + createId()] = {
			trk: trkId,
			at: 0,
			len: bars * 4,
			off: 0,
			name: g.players.drums.label,
			src: {
				t: "seq",
				bars,
				swing: g.swing / 2,
				pads,
				steps,
			},
		};
	}

	// Bass, Chords, Lead note clips
	const noteParts = [
		["bass", `${g.name} ベース`, 1],
		["chords", `${g.name} コード`, 2],
		["lead", `${g.name} リード`, 3],
	];
	for (const [id, trkName, offset] of noteParts) {
		const p = bandState.players[id];
		if (!p.on) continue;
		const notes = everyBar.flatMap((bar) =>
			bandBarNotes(id, bar).map(([step, ...rest]) => [bar * 16 + step + bandSwing(step), ...rest]),
		);
		const trkId = createId();
		ops["trk:" + trkId] = {
			name: trkName,
			ord: order + offset,
			vol: p.vol,
			pan: id === "chords" ? -0.15 : id === "lead" ? 0.15 : 0,
			color: TRACK_COLORS[offset],
		};
		ops["clip:" + createId()] = {
			trk: trkId,
			at: 0,
			len: bars * 4,
			off: 0,
			name: bandInstLabel(p.inst),
			src: { t: "notes", ...instrumentSource(p.inst), bars, notes },
		};
	}

	if (!Object.keys(ops).some((key) => key.startsWith("clip:"))) {
		showToast("演奏している人がいません。だれかの ON を押してください。", true);
		return;
	}
	stopBandSession();
	if (!(await commit(ops))) return;
	$("band").close();
	daw.view = "edit";
	showPage("daw");
	showToast(`「${g.name}」のバンドセッションを DTM に展開しました。`);
}

function openBandSession() {
	if (!$("bnKey").options.length) {
		$("bnKey").replaceChildren(...NOTE_NAMES.map((name, i) => el("option", { value: String(i), textContent: name })));
		$("bnProg").replaceChildren(
			...Object.keys(PROGRESSIONS).map((name) => el("option", { value: name, textContent: name })),
		);
		$("bnMySound").replaceChildren(
			...BAND_JAM_SOUNDS.map((key) => el("option", { value: key, textContent: bandInstLabel(key) })),
		);
	}
	renderBandSession();
	if (!$("band").open) showDialog($("band"));
}

$("bnPlay").onclick = () => (bandState.playing ? stopBandSession() : startBandSession());
$("bnBpm").onchange = () => {
	bandState.bpm = clamp(Math.round(+$("bnBpm").value) || 100, 55, 170);
	$("bnBpm").value = String(bandState.bpm);
};
$("bnKey").onchange = () => {
	bandState.key = +$("bnKey").value;
	renderBandChords();
	renderBandKeyboard();
};
$("bnMode").onchange = () => {
	bandState.mode = $("bnMode").value;
	renderBandChords();
	renderBandKeyboard();
};
$("bnProg").onchange = () => {
	bandState.prog = $("bnProg").value;
	renderBandChords();
};
$("bnMySound").onchange = () => {
	bandState.mySound = $("bnMySound").value;
};
$("bnOctDn").onclick = () => {
	bandState.myOct = clamp(bandState.myOct - 12, 36, 72);
	renderBandKeyboard();
};
$("bnOctUp").onclick = () => {
	bandState.myOct = clamp(bandState.myOct + 12, 36, 72);
	renderBandKeyboard();
};
$("bnToDaw").onclick = sendBandToDaw;
$("bnX").onclick = () => {
	stopBandSession();
	$("band").close();
};
$("band").addEventListener("close", stopBandSession);
$("band").addEventListener("keydown", (event) => {
	if (event.target.matches("input, select") || event.metaKey || event.ctrlKey || event.altKey) return;
	if (event.code === "Space") {
		event.preventDefault();
		bandState.playing ? stopBandSession() : startBandSession();
		return;
	}
	const idx = BAND_KEY_MAP.indexOf(event.key.toLowerCase());
	if (idx >= 0 && !event.repeat) {
		event.preventDefault();
		bandState.keys.set(event.code, bandState.myOct + idx);
		playJamKey(bandState.myOct + idx, true);
	}
});
$("band").addEventListener("keyup", (event) => {
	const midi = bandState.keys.get(event.code);
	if (midi === undefined) return;
	bandState.keys.delete(event.code);
	playJamKey(midi, false);
});
window.addEventListener("blur", releaseAllBandJamKeys);
closeOutside($("band"));
if ($("dBand")) $("dBand").onclick = openBandSession;
