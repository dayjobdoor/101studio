// Practising a tune or an exercise: hearing it, going on note by note, or playing in time with a click; with a judgement
// for every note and what to do next.

const harpRun = {
	on: false,
	mode: null,
	entire: true,
	passes: [],
	timer: 0,
	voices: [],
	waiter: null,
	notes: [],
	open: 0,
};
/** The microphone here: `on` while it is open, `wanted` when it stays so between runs. */
const harpEar = { samples: new Float32Array(16384), on: false, wanted: false, beats: { last: null, held: [] } };

/** Every stretch of the microphone's sound, looked at twice: about every twentieth of a second. */
function hearHarp(samples, rate) {
	const { samples: kept } = harpEar;
	if (samples.length >= kept.length) kept.set(samples.subarray(samples.length - kept.length));
	else {
		kept.copyWithin(0, samples.length);
		kept.set(samples, kept.length - samples.length);
	}
	// A hand on the screen's harmonica is not heard twice.
	if (harpHand.voice) return;
	const size = Math.round(rate * 0.046);
	for (const back of [samples.length >> 1, 0]) {
		const end = kept.length - back;
		const piece = kept.subarray(end - size, end);
		const heard = detectHarpPitch(piece, rate);
		const at = now() - outputLag() - 0.037 - back / rate;
		const midi = heard.hz ? frequencyToMidi(heard.hz) : null;
		const steady = harpSettings().kind === "tremolo" ? withoutBeats(harpEar.beats, midi) : { midi, wrong: [] };
		const frame = takeHarpFrame(at, steady.midi, heard.level, null, { piece, rate });
		for (const earlier of steady.wrong) earlier[1] = midi;
		if (steady.bridged) harpEar.beats.held.push(frame);
	}
}

/** Answers whether it listens: not when it was closed again before the microphone was open. */
async function openHarpEar() {
	if (!harpEar.on) await openMic(hearHarp);
	harpEar.on = microphone.users.has(hearHarp);
	return harpEar.on;
}

function closeHarpEar() {
	closeMic(hearHarp);
	if (!harpEar.on) return;
	harpEar.on = false;
	if (!harpHand.voice) Object.assign(harpLive, { place: null, midi: null });
}

/** One moment of playing, from the microphone or from the screen: shown, and judged when practising. */
function takeHarpFrame(time, midi, level, hand, sound = null) {
	needsRedraw = true;
	const due = dueHarpNote(time);
	let breath = null;
	harpLive.holes = null;
	if (due?.chord) {
		if (hand) breath = hand.breath === due.breath ? 1 : 0;
		else if (sound && level > 0.01) {
			const heard = heardBreath(sound.piece, sound.rate, harpBoard.holes, due.holes, +project.a4 || 440);
			if (heard) breath = heard === due.breath ? 1 : 0;
			if (heard) {
				harpLive.holes = due.holes;
				harpLive.place = { hole: due.hole, breath: heard, slide: false, over: false, natural: due.midi, down: 0 };
				harpLive.midi = null;
			}
		}
	}
	if (hand) {
		harpLive.midi = hand.chord ? null : midi;
		harpLive.place = {
			hole: hand.hole,
			breath: hand.breath,
			slide: hand.slide,
			over: hand.over,
			natural: hand.midi + hand.bend,
			down: hand.midi + hand.bend - midi,
		};
	} else if (!harpLive.holes) {
		const place = midi == null ? null : locateHarpNote(harpBoard.holes, midi, harpLive.place, due);
		// One moment without a pitch is a consonant of the breath, not a rest.
		if (place) harpLive.quiet = 0;
		if (place || ++harpLive.quiet > 2) Object.assign(harpLive, { place, midi: place ? midi : null });
	}
	const frame = breath == null ? [time, midi, level] : [time, midi, level, breath];
	if (!harpRun.on) return frame;
	if (harpRun.mode === "time") harpRun.frames.push(frame);
	else if (harpRun.mode === "wait") {
		const said = harpRun.waiter.hear(frame);
		if (said === "right") passHarpNote();
	}
	return frame;
}

/** The note that is asked for at this time, for the board; it decides between two holes with the same note. */
function dueHarpNote(time) {
	if (!harpRun.on) return harpView.marked;
	if (harpRun.mode === "wait") return harpRun.notes[harpRun.waiter.at]?.finger ?? null;
	const pass = harpRun.passes.find((one) => time < one.end) ?? harpRun.passes.at(-1);
	const at = time - (pass?.start ?? 0);
	// The next one is shown a little ahead, as the breath has to turn.
	return pass?.notes.find((note) => at < note.end - Math.min(0.12, (note.end - note.start) / 3))?.finger ?? null;
}

/** The notes to play, times in seconds from the start of the first bar, and the clicks between them. */
function harpPlan() {
	const { score } = harpView;
	const beat = 60 / ((score.bpm * harpSettings().tempo) / 100);
	const seconds = (ticks) => (ticks / TICKS) * beat;
	const played = harpView.loop ? playedScore(score, harpView.from, harpView.to) : playedScore(score, null);
	const notes = played.notes.map((note) => ({
		...note,
		start: seconds(note.at),
		end: seconds(note.at + note.len),
		// A loop may begin in the middle of a tied note.
		finger: harpView.fingers[harpView.firsts[note.ids[0]]] ?? null,
	}));
	for (const note of notes)
		if (note.finger?.chord) Object.assign(note, { chord: note.finger.chord, tab: note.finger.tab });
	const meters = barMeters(score);
	const leads = barLeads(score);
	const clicks = [];
	played.bars.forEach(({ bar, at, len }) => {
		const every = beatTicks(meters[bar]);
		// A pickup ends its bar: its beats are the last ones.
		const late = leads[bar];
		for (let tick = Math.ceil(late / every) * every; tick < late + len; tick += every)
			clicks.push({ at: seconds(at + tick - late), strong: tick === 0 });
	});
	const first = played.bars[0]?.bar ?? 0;
	const meter = meters[first] ?? score.meter;
	const every = beatTicks(meter);
	const full = barTicks(meter);
	// Before a pickup the count is what its bar lacks: "1, 2, 3" and in on 4; a whole bar more when that is too short.
	const lacking = leads[first] ?? 0;
	const lead = lacking >= 2 * every ? lacking : full + lacking;
	const countIn = [];
	for (let tick = 0; tick < lead; tick += every)
		countIn.push({ at: -seconds(lead - tick), strong: tick % full === 0 });
	return { notes, clicks, countIn, lead: seconds(lead), len: seconds(played.len) };
}

const toggleHarpRun = () => (harpRun.on ? stopHarpRun() : startHarpRun());

async function startHarpRun() {
	const { mode, click } = harpSettings();
	const ask = ++harpRun.open;
	if (!harpView.score) return;
	if (deckOnAir()) {
		showToast("曲を止めてから始めてください。", true);
		return;
	}
	ensureAudio();
	if (mode !== "listen")
		try {
			await openHarpEar();
		} catch (error) {
			showToast(`マイクなしで始めます。画面のハーモニカか、キーの 1〜0 と Q〜P で吹けます。${error.message}`, true);
		}
	if (ask !== harpRun.open || currentPage !== "voice" || voicePage !== "harp") return;
	const plan = harpPlan();
	const playable = plan.notes.filter((note) => note.finger);
	if (!playable.length) {
		showToast("このハーモニカで吹ける音がありません。「楽譜の設定」で、合うハーモニカをえらべます。", true);
		if (!harpEar.wanted) closeHarpEar();
		return;
	}
	Object.assign(harpRun, {
		on: true,
		mode,
		entire: true,
		passes: [],
		voices: [],
		frames: [],
		click: click || mode === "time",
		notes: playable,
		waiter: null,
		shown: null,
	});
	harpView.marks = {};
	harpView.result = null;
	harpView.marked = null;
	if (mode === "wait") {
		// From the note that was pressed on the sheet, if it is among them.
		const from = playable.findIndex((note) => note.ids.includes(harpView.cursor));
		harpRun.notes = playable.slice(Math.max(0, from));
		harpRun.entire = from <= 0;
		harpRun.waiter = createHarpWaiter(harpRun.notes);
	} else {
		const from = harpView.loop ? null : plan.notes.find((note) => note.ids.includes(harpView.cursor));
		const skipped = from ? (plan.clicks.findLast((one) => one.strong && one.at <= from.start + 1e-6)?.at ?? 0) : 0;
		const counts = harpRun.click ? plan.countIn : [];
		const start = now() + 0.15 + (counts.length ? plan.lead : 0);
		addHarpPass(plan, start, skipped);
		harpRun.entire = !skipped;
		if (harpRun.click)
			for (const { at, strong } of counts)
				harpRun.voices.push(scheduleClick(start + at, strong ? 1600 : 1000, 0.35));
		harpRun.timer = setInterval(runHarp, 60);
		runHarp();
	}
	renderHarpTransport();
	renderHarpWords();
	needsRedraw = true;
}

/** One time through, from `skipped` seconds after its beginning; heard at `start`. */
function addHarpPass(plan, start, skipped = 0) {
	const moved = (list) => list.filter((one) => (one.start ?? one.at) >= skipped - 1e-6).map((one) => ({ ...one }));
	harpRun.passes.push({
		plan,
		start: start - skipped,
		end: start - skipped + plan.len,
		notes: moved(plan.notes).filter((note) => note.finger),
		clicks: moved(plan.clicks),
		judged: 0,
		results: [],
		clicked: 0,
		sounded: 0,
	});
}

/** Sounds what comes next, and judges what is over. */
function runHarp() {
	const horizon = now() + 0.6;
	const last = harpRun.passes.at(-1);
	if (harpView.loop && last.end < horizon) addHarpPass(harpPlan(), last.end);
	for (const pass of harpRun.passes) {
		for (; pass.clicked < pass.clicks.length && pass.start + pass.clicks[pass.clicked].at < horizon; pass.clicked++) {
			const { at, strong } = pass.clicks[pass.clicked];
			if (harpRun.click && pass.start + at > now())
				harpRun.voices.push(scheduleClick(pass.start + at, strong ? 1600 : 1000, 0.3));
		}
		if (harpRun.mode === "listen")
			for (
				;
				pass.sounded < pass.notes.length && pass.start + pass.notes[pass.sounded].start < horizon;
				pass.sounded++
			) {
				const note = pass.notes[pass.sounded];
				harpRun.voices.push(
					playHarpTone(
						note.chord ?? [note.midi],
						Math.max(now(), pass.start + note.start),
						note.end - note.start,
						{
							beating: harpSettings().kind === "tremolo",
						},
					),
				);
			}
	}
	harpRun.voices = harpRun.voices.slice(-60);
	const heard = now() - outputLag();
	const pass = harpRun.passes[0];
	if (harpRun.mode === "time") {
		const inTime = (note) => ({ ...note, start: pass.start + note.start, end: pass.start + note.end });
		while (pass.judged < pass.notes.length && pass.start + pass.notes[pass.judged].end < heard - 0.12) {
			const i = pass.judged++;
			const result = judgeNotes(pass.notes.slice(Math.max(0, i - 1), i + 1).map(inTime), harpRun.frames).at(-1);
			pass.results.push(result);
			markHarpNote(pass.notes[i], result);
		}
		harpRun.frames = harpRun.frames.filter((frame) => frame[0] > heard - 12);
	}
	if (heard < pass.end + 0.25) return;
	if (harpRun.mode === "time") finishHarpPass(pass.notes, pass.results, true);
	harpRun.passes.shift();
	if (!harpRun.passes.length) stopHarpRun(true);
	else harpView.marks = {};
}

/** The note waited for was found: the next one is due. */
function passHarpNote() {
	const { waiter, notes } = harpRun;
	const i = waiter.at - 1;
	markHarpNote(notes[i], judgeWaited(waiter)[i]);
	if (waiter.at < notes.length) return;
	finishHarpPass(notes, judgeWaited(waiter), true);
	if (harpView.loop) {
		harpRun.waiter = createHarpWaiter(notes);
		harpView.marks = {};
	} else stopHarpRun(true);
}

function stopHarpRun(whole = false) {
	harpRun.open++;
	if (!harpRun.on) {
		// A start that still waits for the microphone needs it no more.
		if (!harpEar.on) closeHarpEar();
		return;
	}
	clearInterval(harpRun.timer);
	harpRun.on = false;
	for (const voice of harpRun.voices)
		try {
			voice.stop();
		} catch {}
	if (!whole) {
		const pass = harpRun.passes[0];
		if (harpRun.mode === "time" && pass?.results.length > 3)
			finishHarpPass(pass.notes.slice(0, pass.results.length), pass.results, false);
		if (harpRun.mode === "wait" && harpRun.waiter.at > 3)
			finishHarpPass(harpRun.notes.slice(0, harpRun.waiter.at), judgeWaited(harpRun.waiter), false);
	}
	harpRun.passes = [];
	if (!harpEar.wanted) closeHarpEar();
	renderHarpTransport();
	renderHarpWords();
	needsRedraw = true;
}

const HARP_MARKS = { good: "go1", missed: "rec1", other: "rec1" };

function markHarpNote(note, result) {
	for (const id of note.ids) harpView.marks[id] = HARP_MARKS[result.verdict] ?? "am1";
	needsRedraw = true;
}

/** Keeps what the run says about each hole, and its score when it went from the piece's beginning to its end (`ended`). */
function finishHarpPass(notes, results, ended) {
	const sum = sumUpRun(results);
	const { kind, mode, tempo } = harpSettings();
	const isPart = harpView.loop && (harpView.from > 0 || harpView.to < harpView.score.bars.length - 1);
	const whole = ended && harpRun.entire && !isPart;
	harpView.result = { ...sum, whole, mode: harpRun.mode, results, notes, tempo };
	const known = project.harpmap ?? {};
	const changes = {
		harpmap: {
			...known,
			[kind]: learnHarpTabs(
				known[kind],
				notes.map((note) => note.finger.tab),
				results,
			),
		},
	};
	if (whole && !harpView.loop && mode !== "listen")
		changes.harplog = [
			...(Array.isArray(project.harplog) ? project.harplog : []),
			[Date.now(), harpView.piece, harpRun.mode, sum.score, tempo, kind],
		].slice(-200);
	commit(changes, false).then(renderHarpList);
	renderHarpWords();
}

/** What to do next after a run: `{text, label?, run?}`. */
function harpAdvice({ results, notes, mode, time, score, count, tempo }) {
	const missed = results.filter((one) => one.verdict === "missed" || one.verdict === "other").length;
	const tempoTo = (to) => () => {
		setHarp({ tempo: to }).then(startHarpRun);
	};
	if (mode === "time" && missed > count * 0.35)
		return {
			text: `${count}音のうち ${missed}音が出ていません。まず、1音ずつ進む「待つ」で穴の場所を覚えます。`,
			label: "「待つ」で練習",
			run: () => setHarp({ mode: "wait" }).then(startHarpRun),
		};
	const own = learnHarpTabs(
		{},
		notes.map((note) => note.finger.tab),
		results,
	);
	const weak = Object.entries(own)
		.map(([tab, [points, times]]) => ({ tab, share: points / times }))
		.filter((one) => one.share < 0.7)
		.sort((x, y) => x.share - y.share)
		.slice(0, 3)
		.map((one) => one.tab);
	const late = results.filter((one) => one.verdict === "late").length;
	const early = results.filter((one) => one.verdict === "early").length;
	if (mode === "time" && time != null && time < 60 && tempo > 50)
		return {
			text:
				late > early
					? "音の出だしが遅れています。速さを落として、もう一度。"
					: "音の出だしが早めです。速さを落として、もう一度。",
			label: `${Math.max(50, tempo - 15)}% で吹く`,
			run: tempoTo(Math.max(50, tempo - 15)),
		};
	if (weak.length)
		return {
			text: `次は ${weak.map((tab) => tabInStyle(tab)).join("  ")} です。${wordsForWeak(weak[0], notes, results)}`,
			label: "この穴だけ練習",
			run: () => openHarpDrill(weak),
		};
	if (mode === "wait")
		return {
			text: "迷わず吹けています。次は、クリックに合わせて。",
			label: "「テンポで」吹く",
			run: () => setHarp({ mode: "time" }).then(startHarpRun),
		};
	if (score >= 85 && tempo < 120)
		return {
			text:
				tempo < 100 ? "安定しています。もとの速さに近づけましょう。" : "安定しています。少し速くしてみましょう。",
			label: `${tempo + 10 > 120 ? 120 : tempo + 10}% で吹く`,
			run: tempoTo(Math.min(120, tempo + 10)),
		};
	return { text: "同じ速さで、もう一度吹くと安定します。", label: "もう一度", run: startHarpRun };
}

/** What went wrong with a hole, in a sentence. */
function wordsForWeak(tab, notes, results) {
	const own = results.filter((_, i) => notes[i].finger.tab === tab);
	const count = (verdict) => own.filter((one) => one.verdict === verdict).length;
	const cents = own.filter((one) => one.cents != null).map((one) => one.cents);
	const off = cents.length ? Math.round(middleOf(cents)) : 0;
	const most = ["flat", "sharp", "late", "early", "short", "other", "missed"].reduce((x, y) =>
		count(y) > count(x) ? y : x,
	);
	if (!count(most)) return "";
	if (most === "flat") return `約 ${-off} セント低くなっています。`;
	if (most === "sharp")
		return tab.includes("'") ? `あと ${off} セント下げます。` : `約 ${off} セント高くなっています。`;
	if (most === "late") return "出だしが遅れがちです。";
	if (most === "early") return "出だしが早めです。";
	if (most === "short") return "音が途中で切れています。";
	return "別の音か、無音になっています。";
}

const tabInStyle = (tab) => {
	const note = noteOfTab(harpNotes(harpSettings().kind, harpSettings().key), tab);
	return note ? tabOf(note, harpSettings().tab) : tab;
};

/** The line between the sheet and the controls: a hint, how it goes, or the result with the next step. */
function renderHarpWords() {
	const box = $("hpSay");
	const { result } = harpView;
	const say = (text) => box.replaceChildren(el("p", { textContent: text }));
	if (harpRun.on)
		return say(
			{
				listen: "お手本です。光っている穴を目で追ってください。",
				wait: "光っている音を吹くと、次へ進みます。同じ音が続くときは、吹き直します。",
				time: "クリックのあとに始まります。ヘッドホンをつけると、クリックをマイクが拾いません。",
			}[harpRun.mode],
		);
	if (!result || !result.count) {
		const piece = harpPiece(harpView.piece);
		const missing = Object.values(harpView.fingers).filter((finger) => !finger).length;
		if (missing)
			return say(
				`× の ${missing}音は、このハーモニカにはありません。「楽譜の設定」で、合うハーモニカや移調をえらべます。`,
			);
		return say(piece?.why || "音符を押すと、その音が鳴り、そこから始められます。");
	}
	const next = harpAdvice(result);
	const part = (name, value) =>
		value == null
			? []
			: [
					el(
						"span",
						{ className: "hpx" },
						el("span", { className: "lb", textContent: name }),
						el("b", { textContent: value }),
					),
				];
	box.replaceChildren(
		el("b", { className: "hpz" }, String(result.score), el("small", { textContent: "点" })),
		...part("音程", result.pitch),
		...part("タイミング", result.time),
		...part("よい音", `${result.good} / ${result.count}`),
		el("p", { textContent: (result.whole ? "" : "曲の一部だけの点数です。") + next.text }),
		el("button", { className: "on hot", textContent: next.label, onclick: next.run }),
	);
}

function renderHarpTransport() {
	const { mode, tempo, click } = harpSettings();
	const go = $("hpGo");
	setPressed(go, harpRun.on);
	go.replaceChildren(
		createIcon(harpRun.on ? "stop" : "play"),
		harpRun.on ? "止める" : mode === "listen" ? "再生" : "始める",
	);
	document.querySelectorAll("[data-hm]").forEach((button) => {
		setPressed(button, button.dataset.hm === mode);
		button.disabled = harpRun.on;
	});
	$("hpTempo").value = tempo;
	$("hpTempo").disabled = harpRun.on || mode === "wait";
	$("hpTempoV").textContent = `${tempo}%`;
	setPressed($("hpClick"), click || mode === "time");
	$("hpClick").disabled = mode !== "listen" || harpRun.on;
	setPressed($("hpLoop"), harpView.loop);
	$("hpRange").hidden = !harpView.loop;
	for (const [id, value] of [
		["hpFrom", harpView.from + 1],
		["hpTo", harpView.to + 1],
	])
		if (document.activeElement !== $(id)) $(id).value = value;
	setPressed($("hpMic"), harpEar.wanted);
}

$("hpGo").onclick = toggleHarpRun;
document.querySelectorAll("[data-hm]").forEach((button) => {
	button.onclick = () => {
		harpView.result = null;
		setHarp({ mode: button.dataset.hm });
	};
});
$("hpTempo").oninput = (event) => ($("hpTempoV").textContent = `${event.target.value}%`);
$("hpTempo").onchange = (event) => setHarp({ tempo: +event.target.value });
$("hpClick").onclick = () => setHarp({ click: !harpSettings().click });
$("hpLoop").onclick = () => {
	harpView.loop = !harpView.loop;
	if (harpRun.on) stopHarpRun();
	renderHarpTransport();
	needsRedraw = true;
};
$("hpMic").onclick = async () => {
	const on = !harpEar.wanted;
	if (on)
		try {
			ensureAudio();
			if (!(await openHarpEar())) return;
		} catch (error) {
			showToast("マイクを使えません。" + error.message, true);
			return;
		}
	else if (!harpRun.on || harpRun.mode === "listen") closeHarpEar();
	harpEar.wanted = on;
	renderHarpTransport();
};
for (const [id, key] of [
	["hpFrom", "from"],
	["hpTo", "to"],
])
	$(id).onchange = (event) => {
		const value = parseNumber(event.target.value);
		if (Number.isFinite(value))
			chooseHarpBars(key === "from" ? value - 1 : harpView.from, key === "to" ? value - 1 : harpView.to);
		renderHarpTransport();
	};
