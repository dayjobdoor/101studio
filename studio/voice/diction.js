// Articulation practice, the heart of voice training: lines of syllables spoken ten times each to a beat, as they stand on the
// whiteboard of a rehearsal room. Without a microphone it counts along; with one it hears syllables that are missing,
// swallowed, early or late. Whether a syllable was the right one it can't hear, and says so.
//
// `project.say` {lines: the board's text, speed: syllables a second, demo, listen, faster}

/** The board: a line each, "words（how they are read）×times". Those after an empty line stand in the frame beside. */
const DICTION_BOARD = `じゃじじゅじぇじょ ×10
ぎゃぎぎゅげぎょ ×10
びゃびびゅべびょ ×10
らりるれろ ×10
たちつてと ×10
さしすせそ ×10
なにぬねの ×10
まみむめも ×10
ばびぶべぼ ×10
ぱぴぷぺぽ ×10

生むぎ 生ごめ 生たまご（なまむぎなまごめなまたまご）×10`;
const DICTION_DEFAULTS = { lines: null, speed: 4, demo: true, listen: true, faster: false };
const DICTION_SPEEDS = [2, 9];
const DICTION_REST = 8; // Syllables of rest before a line, in which it is counted in.
const DICTION_ROWS = {
	ら: "ら行",
	た: "た行",
	さ: "さ行",
	な: "な行",
	ま: "ま行",
	ば: "ば行",
	ぱ: "ぱ行",
	か: "か行",
	は: "は行",
	が: "が行",
	ざ: "ざ行",
	だ: "だ行",
};

const dictionSettings = () => ({ ...DICTION_DEFAULTS, ...(project.say || {}) });
const saveDiction = (changes) => commit({ say: { ...dictionSettings(), ...changes } }, false);

const diction = {
	on: false,
	asked: null,
	chosen: 0,
	/** What is still to be spoken: indexes of lines. */
	queue: [],
	/** The line in hand: {line, slot, from, reps: [{at, slot, judged, marks, score}], ends} */
	take: null,
	next: 0,
	listens: false,
	/** The last seconds the microphone heard: [{at, samples, rate}]. */
	heard: [],
	lean: 0.05,
	results: new Map(),
	timer: 0,
	voices: [],
};

/** The lines of a board's text: {text, reading, morae, times, aside}. Lines without kana to read are left out. */
function dictionLines(text = dictionSettings().lines ?? DICTION_BOARD) {
	const out = [];
	let aside = false;
	for (const raw of text.split("\n")) {
		if (!raw.trim()) {
			aside ||= out.length > 0;
			continue;
		}
		const [, words, , count] = /^(.*?)(\s*[×xX*]\s*(\d{1,3}))?\s*$/.exec(raw);
		const read = /^(.*?)[（(]([^）)]*)[）)]\s*$/.exec(words);
		const morae = toMorae(read ? read[2] : words).slice(0, 48);
		if (!morae.length) continue;
		out.push({ text: (read ? read[1] : words).trim(), morae, times: clamp(Number(count) || 10, 1, 100), aside });
	}
	return out;
}
/** The first line with something but kana in what is to be read aloud, or undefined: its syllables could not be counted. */
const unreadDictionLine = (text) =>
	text.split("\n").find((raw) => {
		const words = raw.replace(/\s*[×xX*]\s*\d{1,3}\s*$/, "");
		const read = /[（(]([^）)]*)[）)]\s*$/.exec(words)?.[1] ?? words;
		return /[\p{L}\p{N}]/u.test(read.replace(/[\p{Script=Hiragana}\p{Script=Katakana}ー]/gu, ""));
	});
/** A row of the kana table goes by its name, as on the board. */
const dictionName = ({ text, morae }) =>
	(morae.length === 5 && /^(.)(.)(.)(.)(.)$/.test(text) && DICTION_ROWS[morae[0]]) || text;
/** How many syllables' time a line takes, the breath after it included: whole groups of four. */
const dictionSlots = (line) => Math.ceil((line.morae.length + 1) / 4) * 4;

// MARK: the beat

function startDictionLine() {
	const index = diction.queue[0];
	const line = dictionLines()[index];
	if (!line) return false;
	const { speed, faster } = dictionSettings();
	const from = Math.max(diction.next, now() + 0.15);
	const slot = 1 / speed;
	const reps = [];
	let at = from + DICTION_REST * slot;
	for (let i = 0; i < line.times; i++) {
		// Faster by a twenty-fifth each time: ten times on it is half as fast again.
		const each = faster ? slot / 1.04 ** i : slot;
		reps.push({ at, slot: each });
		at += dictionSlots(line) * each;
	}
	diction.chosen = index;
	diction.take = { index, line, slot, from, reps, ends: at, laid: -1 };
	diction.next = at + slot * 2;
	renderDiction();
	return true;
}

/** Sounds what comes within the next moment: the count, the beat of each round, and in the first two the example. */
function layDictionBeat() {
	const { take } = diction;
	if (!take) return;
	const { demo } = dictionSettings();
	const volume = trainingSettings().cv;
	const until = now() + 0.6;
	if (take.laid < 0 && take.from < until) {
		take.laid = 0;
		for (let i = 0; i < DICTION_REST; i += 2) scheduleClick(take.from + i * take.slot, i ? 900 : 1300, 0.2 * volume);
	}
	while (take.laid >= 0 && take.laid < take.reps.length && take.reps[take.laid].at < until) {
		const rep = take.reps[take.laid];
		for (let i = 0; i < dictionSlots(take.line); i += 2)
			scheduleClick(rep.at + i * rep.slot, i ? 820 : 1300, (i ? 0.07 : 0.2) * volume);
		if (demo && take.laid < 2) sayDictionLine(take.line, rep);
		take.laid++;
	}
	judgeDiction();
	const time = now() - outputLag();
	if (time > take.ends + 0.45) finishDictionLine();
}

/** The example: the Mac's syllables, each on its beat. Without the Mac's voice there is only the beat. */
function sayDictionLine({ morae }, { at, slot }) {
	for (const [i, mora] of morae.entries()) {
		const samples = syllableSounds.get(mora);
		if (!samples?.length) continue;
		const buffer = audioCtx.createBuffer(1, samples.length, SAMPLE_RATE);
		buffer.copyToChannel(samples, 0);
		const source = audioCtx.createBufferSource();
		const gain = audioCtx.createGain();
		const start = at + i * slot;
		source.buffer = buffer;
		gain.gain.setValueAtTime(0.8 * trainingSettings().gv, start);
		gain.gain.setValueAtTime(0.8 * trainingSettings().gv, start + slot * 0.9);
		gain.gain.linearRampToValueAtTime(0, start + slot * 1.15);
		source.connect(gain).connect(masterGain);
		source.start(start);
		source.stop(start + slot * 1.2);
		diction.voices.push(source);
	}
}

// MARK: listening

function hearDiction(samples, rate) {
	const at = now() - samples.length / rate;
	diction.heard.push({ at, samples: samples.slice(), rate });
	while (diction.heard.length && diction.heard[0].at < at - 30) diction.heard.shift();
}

/** What was heard between two times, as one piece; null when the microphone was silent or not open then. */
function dictionSamples(from, to) {
	const pieces = diction.heard.filter(({ at, samples, rate }) => at < to && at + samples.length / rate > from);
	if (!pieces.length) return null;
	const { rate } = pieces[0];
	const out = new Float32Array(Math.round((to - from) * rate));
	// Pieces come in bursts: their own lengths say where they belong, not the moments they arrived.
	let position = Math.round((pieces[0].at - from) * rate);
	for (const { samples } of pieces) {
		for (let i = Math.max(0, -position); i < samples.length && position + i < out.length; i++)
			out[position + i] = samples[i];
		position += samples.length;
	}
	return { samples: out, rate };
}

function judgeDiction() {
	const { take } = diction;
	const { demo } = dictionSettings();
	const time = now();
	for (const [i, rep] of take.reps.entries()) {
		const length = take.line.morae.length * rep.slot;
		if (rep.judged || time < rep.at + outputLag() + length + 0.4) continue;
		rep.judged = true;
		// While the example speaks, what the microphone hears may be the example.
		if (!diction.listens || (demo && i < 2)) continue;
		const from = rep.at + outputLag() - 0.3;
		const heard = dictionSamples(from, from + length + 0.75);
		if (!heard) continue;
		const syllables = hearSyllables(heard.samples, heard.rate, Math.min(0.07, rep.slot * 0.45));
		const due = take.line.morae.map((_, k) => 0.3 + k * rep.slot);
		const { score, marks, isOver, lean } = judgeSyllables(syllables, due, rep.slot, diction.lean);
		if (score === null) continue;
		diction.lean = lean;
		Object.assign(rep, { score, marks, isOver });
		renderDictionStage();
	}
}

/** What a line's rounds say together: {score, times, marks: how often each syllable went wrong, and how}. */
function dictionResult({ line, reps }) {
	const judged = reps.filter(({ score }) => score != null);
	const faults = line.morae.map((_, k) => {
		const wrong = judged.map(({ marks }) => marks[k]).filter((mark) => mark !== "ok");
		const often = [...new Set(wrong)]
			.map((mark) => [mark, wrong.filter((one) => one === mark).length])
			.sort((one, other) => other[1] - one[1])[0];
		return { count: wrong.length, mark: often?.[0] ?? null };
	});
	return {
		score: judged.length ? Math.round(judged.reduce((sum, { score }) => sum + score, 0) / judged.length) : null,
		heard: judged.length,
		over: judged.filter(({ isOver }) => isOver).length,
		faults,
	};
}
const DICTION_FAULTS = {
	missed: "が聞こえません",
	weak: "が弱くなります",
	early: "が早くなります",
	late: "が遅れます",
};
function dictionAdvice({ line }, { score, heard, over, faults }) {
	if (!heard) return "";
	if (over > heard / 2) return "書いてあるより多くの音が聞こえます。1回ずつ、拍に合わせて言ってみましょう。";
	const worst = faults
		.map((fault, k) => ({ ...fault, mora: line.morae[k] }))
		.filter(({ count }) => count >= Math.max(2, heard * 0.3))
		.sort((one, other) => other.count - one.count)[0];
	if (worst) return `「${worst.mora}」${DICTION_FAULTS[worst.mark]}（${heard}回のうち${worst.count}回）`;
	return score >= 88
		? "粒がそろっています。少し速くしてみましょう。"
		: "大きな抜けはありません。拍にそろえてみましょう。";
}

function finishDictionLine() {
	const { take } = diction;
	const result = dictionResult(take);
	diction.results.set(take.index, { ...result, advice: dictionAdvice(take, result) });
	const spoken = [Date.now(), `say:${take.line.text}`, result.score, take.reps.length];
	commit({ voicelog: [...(project.voicelog || []), spoken].slice(-400) }, false);
	diction.queue.shift();
	diction.take = null;
	if (!diction.queue.length || !startDictionLine()) stopDiction();
}

// MARK: start and stop

/** Practises the lines of these indexes, one after the other. */
async function startDiction(queue) {
	if (diction.on || diction.asked) {
		stopDiction();
		return;
	}
	if (deckOnAir()) {
		showToast("曲を止めてから始めてください。", true);
		return;
	}
	const lines = dictionLines();
	const wanted = queue.filter((i) => lines[i]);
	if (!wanted.length) return;
	stopTraining();
	ensureAudio();
	const asked = {};
	diction.asked = asked;
	renderDiction();
	const { demo, listen } = dictionSettings();
	diction.listens = false;
	if (listen)
		try {
			await openMic(hearDiction);
			diction.listens = true;
		} catch {
			// The count goes on without: a voice needs no microphone.
			if (diction.asked === asked) showToast("マイクを使えないので、採点せずに数えます。");
		}
	if (demo && diction.asked === asked) await loadSyllables(wanted.flatMap((i) => lines[i].morae)).catch(() => {});
	if (diction.asked !== asked) {
		closeMic(hearDiction);
		return;
	}
	Object.assign(diction, { asked: null, on: true, queue: wanted, heard: [], results: new Map(), voices: [] });
	diction.next = now() + 0.2;
	startDictionLine();
	diction.timer = setInterval(layDictionBeat, 60);
}

function stopDiction() {
	if (!diction.on && !diction.asked) return;
	clearInterval(diction.timer);
	for (const voice of diction.voices)
		try {
			voice.stop();
		} catch {}
	closeMic(hearDiction);
	Object.assign(diction, { on: false, asked: null, take: null, queue: [], voices: [], heard: [] });
	renderDiction();
}

// MARK: drawing

/** The days in a row on which lines were spoken, today included, and how many rounds today. */
function dictionDays(log = project.voicelog || [], today = new Date()) {
	const dayOf = (time) => {
		const date = new Date(time);
		return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
	};
	const spoken = log.filter(([, drill]) => String(drill).startsWith("say:"));
	const days = new Set(spoken.map(([time]) => dayOf(time)));
	const day = new Date(today);
	const key = dayOf(day);
	let row = 0;
	// A day that has only begun doesn't break the row.
	if (!days.has(key)) day.setDate(day.getDate() - 1);
	while (days.has(dayOf(day))) {
		row++;
		day.setDate(day.getDate() - 1);
	}
	return { row, times: spoken.filter(([time]) => dayOf(time) === key).reduce((sum, [, , , times]) => sum + times, 0) };
}

function dictionRow(line, i) {
	const result = diction.results.get(i);
	const button = el(
		"button",
		{
			className: dictionName(line) !== line.text ? "dcline" : "dcline long",
			title: "この行だけ練習する",
			onclick: () => startDiction([i]),
		},
		// In the frame beside, each word stands below the other.
		el(
			"b",
			{},
			...(line.aside
				? line.text.split(/\s+/).map((word) => el("span", { textContent: `${word} ` }))
				: [dictionName(line)]),
		),
		el("small", { textContent: `×${line.times}` }),
		...(result?.score != null
			? [
					el("em", {
						className: result.score >= 80 ? "ok" : result.score >= 55 ? "so" : "no",
						textContent: `${result.score}点`,
					}),
				]
			: result
				? [el("em", { className: "ok", textContent: "済" })]
				: []),
	);
	setPressed(button, diction.take?.index === i);
	if (diction.on && diction.take?.index !== i) button.disabled = true;
	return button;
}

function renderDiction() {
	if (currentPage !== "voice") return;
	const lines = dictionLines();
	const settings = dictionSettings();
	const board = lines.map((line, i) => [line, i]);
	const isRunning = diction.on || !!diction.asked;
	refill(
		$("dcBoard"),
		el(
			"div",
			{ className: "dcmain" },
			...board.filter(([line]) => !line.aside).map(([line, i]) => dictionRow(line, i)),
		),
		...(lines.some(({ aside }) => aside)
			? [
					el(
						"div",
						{ className: "dcaside" },
						...board.filter(([line]) => line.aside).map(([line, i]) => dictionRow(line, i)),
					),
				]
			: []),
	);
	$("trSay").classList.toggle("run", isRunning);
	$("dcGo").replaceChildren(createIcon(isRunning ? "stop" : "play"), isRunning ? "終わる" : "上から通す");
	setPressed($("dcGo"), isRunning);
	for (const [id, key] of [
		["dcDemo", "demo"],
		["dcListen", "listen"],
		["dcFaster", "faster"],
	]) {
		setPressed($(id), settings[key]);
		$(id).disabled = isRunning;
	}
	$("dcSpeed").value = settings.speed;
	$("dcSpeed").disabled = isRunning;
	$("dcEdit").disabled = isRunning;
	$("dcSpeedV").textContent = `1秒に ${+(+settings.speed).toFixed(1)} 音`;
	const { row, times } = dictionDays();
	$("dcDays").textContent = times ? `きょう ${times}回 · ${row}日つづいています` : row ? `${row}日つづいています` : "";
	renderDictionStage();
	needsRedraw = true;
}

/** The line in hand in large letters, and its rounds as dots. */
function renderDictionStage() {
	const stage = $("dcStage");
	const { take } = diction;
	const last = diction.results.get(diction.chosen);
	stage.classList.toggle("on", !!take);
	if (!take) {
		refill(
			stage,
			el("p", {
				className: "dcsay",
				textContent:
					last?.advice ||
					(diction.asked
						? "用意しています…"
						: "「上から通す」で、ホワイトボードの順に進みます。行を押すと、その行だけ練習します。"),
			}),
		);
		return;
	}
	const latest = take.reps.findLast(({ marks }) => marks);
	refill(
		stage,
		el(
			"div",
			{ className: "dcmorae", lang: "ja" },
			...take.line.morae.map((mora, k) => {
				const mark = latest?.marks[k];
				return el("span", { textContent: mora, className: mark && mark !== "ok" ? "bad" : "" });
			}),
		),
		el(
			"div",
			{ className: "dcdots", role: "img", ariaLabel: `${take.reps.length}回` },
			...take.reps.map(({ score }) =>
				el("i", { className: score == null ? "" : score >= 80 ? "ok" : score >= 55 ? "so" : "no" }),
			),
		),
		el("p", { className: "dcsay", id: "dcNow" }),
	);
	drawDiction();
}

/** With every picture: the syllable whose beat it is, and how many rounds are done. */
function drawDiction() {
	const { take } = diction;
	if (!take) return;
	const time = now() - outputLag();
	const at = take.reps.findIndex(({ at, slot }) => time < at + dictionSlots(take.line) * slot);
	const rep = take.reps[at];
	const letters = $("dcStage").querySelectorAll(".dcmorae span");
	const current = rep ? Math.floor((time - rep.at) / rep.slot) : -1;
	letters.forEach((letter, k) => {
		letter.classList.toggle("now", k === current);
		letter.classList.toggle("said", k < current);
	});
	$("dcStage")
		.querySelectorAll(".dcdots i")
		.forEach((dot, i) => {
			dot.classList.toggle("done", i < at || !rep);
			dot.classList.toggle("cur", i === at && time >= rep.at);
		});
	const words = !rep
		? "おつかれさまでした"
		: time < take.reps[0].at
			? `用意… ${Math.max(1, Math.ceil((take.reps[0].at - time) / (take.slot * 2)))}`
			: dictionSettings().demo && at < 2
				? `${at + 1}回目。お手本と一緒に`
				: `${at + 1}回目`;
	if ($("dcNow") && $("dcNow").textContent !== words) $("dcNow").textContent = words;
}

/** The board's text to change: a line each. */
function openDictionEditor() {
	const text = el("textarea", {
		lang: "ja",
		value: dictionSettings().lines ?? DICTION_BOARD,
		rows: 14,
		ariaLabel: "ホワイトボードの行",
	});
	const dialog = el(
		"dialog",
		{ className: "dcedit", ariaLabel: "ホワイトボードを書き直す" },
		el("h3", { textContent: "ホワイトボードを書き直す" }),
		el("p", {
			className: "gnote",
			textContent: "1行にひとつ。「×10」で回数、漢字には（）で読みを付けます。空の行から下は、右の枠に入ります。",
		}),
		text,
		el(
			"div",
			{ className: "bar" },
			el("button", { textContent: "はじめの内容に戻す", onclick: () => (text.value = DICTION_BOARD) }),
			el("span", { className: "push" }),
			el("button", { textContent: "やめる", onclick: () => dialog.close() }),
			el("button", {
				className: "hot",
				textContent: "書き直す",
				onclick: () => {
					const unread = unreadDictionLine(text.value);
					if (unread) {
						showToast(`「${unread.trim()}」に、（）で読みを付けてください。例: 東京（とうきょう）`, true);
						return;
					}
					if (!dictionLines(text.value).length) {
						showToast("かなで読める行がありません。", true);
						return;
					}
					diction.results.clear();
					saveDiction({ lines: text.value.trim() === DICTION_BOARD ? null : text.value }).then(renderDiction);
					dialog.close();
				},
			}),
		),
	);
	dialog.onclose = () => dialog.remove();
	closeOutside(dialog);
	document.body.append(dialog);
	dialog.showModal();
}

$("dcGo").onclick = () => startDiction(dictionLines().map((_, i) => i));
$("dcEdit").onclick = openDictionEditor;
$("dcSpeed").oninput = (event) => {
	$("dcSpeedV").textContent = `1秒に ${+(+event.target.value).toFixed(1)} 音`;
};
$("dcSpeed").onchange = (event) => saveDiction({ speed: clamp(+event.target.value, ...DICTION_SPEEDS) });
for (const [id, key] of [
	["dcDemo", "demo"],
	["dcListen", "listen"],
	["dcFaster", "faster"],
])
	$(id).onclick = () => saveDiction({ [key]: !dictionSettings()[key] }).then(renderDiction);

/** Voice training has two sides: "say", the whiteboard, and "sing", the pitch. */
let trainingSide = "say";
function showTrainingSide(side) {
	if (side !== "say") stopDiction();
	else stopTraining();
	trainingSide = side;
	for (const button of document.querySelectorAll("[data-tside]")) setPressed(button, button.dataset.tside === side);
	$("trSay").hidden = side !== "say";
	$("trSing").hidden = side !== "sing";
	renderVoice();
}
for (const button of document.querySelectorAll("[data-tside]"))
	button.onclick = () => showTrainingSide(button.dataset.tside);
showTrainingSide(trainingSide);
