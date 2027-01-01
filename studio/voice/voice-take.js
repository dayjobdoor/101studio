// Records a voice over the song and shows the singer that it is heard: the count before it begins, how loud it is, the words
// to sing, and the recording growing on its track. Once it is stopped it is played back, with "again" beside it. The strip
// that shows this stands in the DAW and in the singing view alike.

const COUNT_BEATS = 4;
/** From here a sample counts as cut off, and a voice as heard (-36 dB); below the last (-66 dB) not even a room is heard. */
const [VOICE_CUT, VOICE_HEARD, VOICE_NONE] = [0.98, 0.016, 0.0005];
const LISTENED_SECONDS = 2;
/** A take is stopped by a hand that needs a moment: what is played back ends this long after it. */
const TAKE_TAIL_BEATS = 0.5;

/**
 * The take in hand, or the last one until its strip is closed. `phase`: "open" (the microphone opens), "count", "sing",
 * "keep" (it is being saved) or "done". `start`: the pass of the song it was sung to. `clip`: where it was laid. `job`: the
 * playing that lets it be heard again.
 */
let voiceTake = null;

const isTakeRunning = () => !!voiceTake && ["open", "count", "sing"].includes(voiceTake.phase);
const isTakeHeardAgain = () => voiceTake?.phase === "done" && daw.playing && daw.job === voiceTake.job;
/** Where the take began, while it is played back; else null. */
const heardTakeStart = () => (isTakeHeardAgain() ? voiceTake.from : null);

/** The track a running take is drawn on: that of the voice it is sung over, one that is free so far, or null for a new one. */
function takeTrack({ over, from, start }) {
	const clip = over && project["clip:" + over];
	if (isVoiceRecording(clip) && from >= clip.at - 1e-6 && from < clip.at + clip.len) return clip.trk;
	return freeVoiceTrack(from, Math.max(from, start ? dawPosition() : from) + 0.01);
}
const isTakeOnNewTrack = () => isTakeRunning() && voiceTake.track === null;

/** What the last two seconds of a recording say: "cut" off, a "voice", only the "room", or "none" at all. */
function takeHearing(peaks, secondsEach) {
	const last = peaks.slice(-Math.ceil(LISTENED_SECONDS / secondsEach));
	const loudest = Math.max(0, ...last);
	if (loudest >= VOICE_CUT) return "cut";
	if (loudest >= VOICE_HEARD) return "voice";
	return loudest < VOICE_NONE && last.length * secondsEach >= LISTENED_SECONDS * 0.8 ? "none" : "room";
}
const TAKE_HEARING = {
	cut: "音が割れています。マイクから少し離れるか、入力を下げてください。",
	voice: "声が届いています",
	room: "マイクは入っています",
	none: "マイクから何も届いていません。つなぎ方と、消音になっていないかを確かめてください。",
};
const secondsEachPeak = ({ n, rate, peaks }) => n / rate / Math.max(1, peaks.length);

/** Where the file of a take begins on the timeline, in beats. */
const takeFileBeat = ({ start, recorder }) => start.from + (recorder.t0 - outputLag() - start.t) / start.spb;

/** Starts to record at `from`, over the clip `over`; both are what is chosen on the timeline when left out. */
async function startVoiceTake({ from, over } = {}) {
	if (memoRecording) {
		showToast("ほかの録音を止めてから始めてください。", true);
		return;
	}
	if (daw.playing) stopDaw();
	const take = {
		phase: "open",
		from: from ?? daw.pos,
		over: over ?? daw.sel,
		loop: daw.loop ? playRange() : null,
		start: null,
		track: null,
		recorder: null,
		level: 0,
		drawn: 0,
	};
	take.track = takeTrack(take);
	voiceTake = take;
	// The menu is filled once: drawn anew under the hand it would close.
	for (const { choose } of takeStrips)
		choose.replaceChildren(
			el("option", { value: "", textContent: "歌詞を出す" }),
			...lyrics().map((lyric) => el("option", { value: lyric.id, textContent: lyric.title || "無題" })),
		);
	daw.view = "edit";
	ensureAudio();
	const lost = () => closeVoiceTake(take);
	try {
		const opened = startMemo((id, dur) => layDownTake(take, id, dur), lost);
		take.recorder = memoRecording;
		followVoiceTake();
		await opened;
		if (memoRecording !== take.recorder) return;
		await playDaw(take.from, COUNT_BEATS * secondsPerBeat());
	} catch {
		// Why the microphone did not open was said there.
		if (memoRecording === take.recorder) dropMemo();
		lost();
		return;
	}
	if (memoRecording !== take.recorder) return;
	take.start = daw.passes[0];
	take.from = take.start.from;
	take.phase = "count";
	for (let i = COUNT_BEATS; i > 0; i--)
		scheduleClick(take.start.t - i * take.start.spb, i === COUNT_BEATS ? 1600 : 1000, 0.4);
	renderDaw();
	// A new track is drawn below the others, where it may be out of sight.
	if (take.track === null) $("lanes").parentElement.scrollTop = 1e6;
}

/** Stops the take. One that is stopped before its first beat was never sung: nothing of it is kept. */
async function stopVoiceTake() {
	const take = voiceTake;
	if (!isTakeRunning()) return;
	const isSung = take.start && now() - outputLag() > take.start.t;
	if (isSung) take.phase = "keep";
	const kept = isSung ? stopMemo() : dropMemo();
	if (daw.playing) stopDaw();
	daw.pos = take.from;
	if (!isSung) closeVoiceTake(take);
	renderDaw();
	renderVoiceTake();
	await kept;
}

/** Lays a kept recording on the timeline and plays it back. */
function layDownTake(take, id, dur) {
	const { start, loop } = take;
	const passes = recordedPasses({ beat: takeFileBeat(take), from: start.from }, dur / start.spb, loop);
	if (!passes.length) {
		closeVoiceTake(take);
		showToast("短すぎるので、DTM には置きませんでした。録音はメモに残っています。");
		return;
	}
	take.clip = placeVocalRecording({ id, passes, over: take.over });
	take.passes = passes.length;
	take.to = Math.max(...passes.map((pass) => pass.to));
	take.seconds = passes.reduce((sum, pass) => sum + pass.to - pass.from, 0) * start.spb;
	take.phase = "done";
	if (voiceTake !== take) return;
	renderDaw();
	if (isTakeInSight()) hearTake();
	else {
		closeVoiceTake(take);
		showToast("声を DTM に置きました。");
	}
}

const isTakeInSight = () => currentPage === "daw" || $("sing").open;

function hearTake() {
	const take = voiceTake;
	const playing = playDaw(take.from);
	take.job = daw.job;
	renderVoiceTake();
	return playing.then(renderVoiceTake);
}

function closeVoiceTake(take = voiceTake) {
	if (!take || voiceTake !== take) return;
	voiceTake = null;
	renderDaw();
	renderVoiceTake();
}

/** Closes the strip, and stops what it plays back. */
function dismissVoiceTake() {
	if (isTakeHeardAgain()) stopDaw();
	closeVoiceTake();
}

/** Looks after the take as long as there is one: also while the page is not drawn. */
setInterval(() => {
	const take = voiceTake;
	if (!take) return;
	// The song was stopped by its own button, or the recording by another one.
	if (["count", "sing"].includes(take.phase) && (!memoRecording || !daw.playing)) {
		if (memoRecording) stopVoiceTake();
		else {
			take.phase = "keep";
			if (daw.playing) stopDaw();
			daw.pos = take.from;
		}
	}
	if (isTakeRunning()) {
		const track = takeTrack(take);
		if (track !== take.track) {
			take.track = track;
			renderDaw();
		}
	}
	if (take.phase !== "done") return;
	if (isTakeHeardAgain() && !daw.loop && dawPosition(outputLag()) > take.to + TAKE_TAIL_BEATS) stopDaw();
	// The person went on to something else.
	if (!isTakeInSight()) dismissVoiceTake();
	else if (!project["clip:" + take.clip] || daw.sel !== take.clip) closeVoiceTake(take);
}, 100);

/** Draws the strip as long as a take runs: its count, its level and its words move with the sound. */
function followVoiceTake() {
	if (!voiceTake) return;
	renderVoiceTake();
	requestAnimationFrame(followVoiceTake);
}

/** The lyric that belongs to the song in work. */
const songLyric = () => project["lyric:" + (project.proj?.lyric ?? "")];
/** The words of the song at this beat: the line to sing, whether its time has come, and the next one; null without words. */
function takeWords(beat) {
	const lyric = songLyric();
	const lines = timedLines(lyric);
	if (!lines.length) return null;
	if (!lyric.tm?.length) return { lines };
	const reached = timedLineAt(lyric.tm, beat);
	const at = Math.max(0, reached);
	return { now: lines[at] ?? "", isSung: reached >= 0, next: lines[at + 1] ?? "" };
}

/** The strip, for one of its two places. `words`: whether it shows the song's words; the singing view has its own. */
function createTakeStrip(words) {
	const part = (tag, className, ...children) => el(tag, { className }, ...children);
	const button = (textContent, icon, onclick, more = {}) =>
		el("button", { onclick, ...more }, createIcon(icon), el("span", { textContent }));
	const strip = {
		count: part("b", "vtn"),
		said: part("span", "vtt"),
		now: part("p", "vtw"),
		next: part("p", "vtx"),
		all: part("div", "vta"),
		level: part("i", ""),
		hearing: el("p", { className: "vts", role: "status" }),
		stop: button("止める", "stop", () => stopVoiceTake(), { className: "vtstop" }),
		large: button("歌詞を大きく", "full", openSongWords),
		choose: el("select", {
			ariaLabel: "この曲の歌詞",
			onchange: (event) => commit({ proj: { ...songInWork(), lyric: event.target.value || null } }, false),
		}),
		again: button("もう一度", "rec", () => startVoiceTake({ from: voiceTake.from, over: voiceTake.clip }), {
			className: "on hot",
			title: "同じ所から録り直す。前の声も残り、良いところを選べます",
		}),
		hear: el("button", { className: "go", onclick: () => (isTakeHeardAgain() ? stopDaw() : hearTake()) }),
		edit: el("button", {
			onclick: () => {
				const { clip } = voiceTake;
				if (daw.playing) stopDaw();
				closeVoiceTake();
				$("sing").close();
				showPage("daw");
				openVocalEditor(clip);
			},
		}),
		close: el("button", { className: "x", ariaLabel: "閉じる", onclick: dismissVoiceTake }, createIcon("x")),
	};
	strip.meter = part("div", "vtl", strip.level);
	strip.box = el(
		"section",
		{ className: "vt", hidden: true, ariaLabel: "声の録音" },
		part("div", "vth", strip.count, strip.said),
		part("div", "vtm", strip.now, strip.next, strip.all, strip.meter, strip.hearing),
		part("div", "vtb", strip.hear, strip.edit, strip.choose, strip.large, strip.again, strip.stop, strip.close),
	);
	strip.words = words;
	return strip;
}

const takeStrips = [createTakeStrip(true), createTakeStrip(false)];
$("dTake").replaceWith(takeStrips[0].box);
$("singK").replaceWith(takeStrips[1].box);

const prefersStillness = () => matchMedia("(prefers-reduced-motion:reduce)").matches;
const setText = (part, text) => {
	if (part.textContent !== text) part.textContent = text;
	part.hidden = !text;
};

/** How many beats of the count are left, as the singer hears it. */
const takeCount = ({ start }) => clamp(Math.ceil((start.t - (now() - outputLag())) / start.spb - 0.02), 0, COUNT_BEATS);

function renderVoiceTake() {
	const take = voiceTake;
	const running = isTakeRunning();
	setPressed($("dMic"), running);
	$("dMic").lastElementChild.textContent = running ? "止める" : "声";
	$("v-daw").classList.toggle("singing", !!take);
	renderSingControls();
	if (!take) {
		for (const { box } of takeStrips) box.hidden = true;
		return;
	}
	const count = take.start ? takeCount(take) : 0;
	if (take.phase === "count" && !count) take.phase = "sing";
	const { recorder, phase } = take;
	const peaks = recorder?.peaks ?? [];
	// Up at once, down slowly, as a meter's needle.
	take.level = Math.max(0, ...peaks.slice(take.drawn), take.level * 0.9);
	take.drawn = peaks.length;
	const secondsSung = take.start ? Math.max(0, now() - outputLag() - take.start.t) : 0;
	const beat = take.start && phase === "sing" ? dawPosition(outputLag()) : take.from;
	const clip = project["clip:" + take.clip];
	const takeCountOfClip = clip?.src.takes?.length ?? 1;
	for (const strip of takeStrips) {
		const words = strip.words && running ? takeWords(beat) : null;
		strip.box.hidden = false;
		strip.box.dataset.phase = phase;
		if (phase === "count" && strip.count.textContent !== String(count) && !prefersStillness())
			strip.count.animate?.([{ opacity: 0.35, scale: 1.18 }, {}], { duration: 220, easing: "ease-out" });
		setText(strip.count, phase === "count" ? String(count) : phase === "sing" ? formatTime(secondsSung) : "");
		setText(
			strip.said,
			{
				open: "マイクを開いています…",
				count: "",
				sing: "録音中",
				keep: "残しています…",
				done: `録れました ${formatTime(take.seconds || 0)}`,
			}[phase],
		);
		setText(strip.now, words?.now ?? "");
		strip.now.classList.toggle("lit", phase === "sing" && !!words?.isSung);
		setText(strip.next, words?.next ?? "");
		setText(strip.all, words?.lines?.join("\n") ?? "");
		strip.meter.hidden = !running;
		strip.level.style.width = `${clamp(1 + (20 * Math.log10(take.level || 1e-6)) / 48, 0, 1) * 100}%`;
		const hearing = running && peaks.length ? takeHearing(peaks, secondsEachPeak(recorder)) : "";
		strip.hearing.dataset.hearing = hearing;
		const heardBy = microphone.name && ["voice", "room"].includes(hearing) ? ` · ${microphone.name}` : "";
		setText(
			strip.hearing,
			phase === "done" ? takeAdvice(take, takeCountOfClip) : (TAKE_HEARING[hearing] ?? "") + heardBy,
		);
		strip.stop.hidden = !running;
		strip.large.hidden = !words;
		strip.choose.hidden = !running || !strip.words || !!songLyric() || !lyrics().length;
		for (const button of [strip.again, strip.hear, strip.edit, strip.close]) button.hidden = phase !== "done";
		setButtonFace(strip.hear, isTakeHeardAgain() ? "stop" : "play", isTakeHeardAgain() ? "止める" : "聴く");
		if (clip) strip.edit.textContent = vocalEditorLabel(clip);
	}
}

/** Puts an icon and a word on a button, when they are not there already: a press must not lose the button under it. */
function setButtonFace(button, icon, words) {
	if (button.face === icon) return;
	button.face = icon;
	button.replaceChildren(createIcon(icon), el("span", { textContent: words }));
	setPressed(button, icon === "stop");
}

/** What is worth knowing of a take that was just laid down. */
function takeAdvice({ recorder, passes }, takes) {
	const loudest = Math.max(0, ...recorder.peaks);
	if (loudest >= VOICE_CUT) return "音の割れた所があります。マイクから少し離れて、もう一度録るときれいになります。";
	if (loudest < VOICE_NONE) return "音が入っていません。マイクのつなぎ方を確かめてください。";
	if (loudest < 0.06) return "小さめに録れています。マイクに近づくと、きれいに録れます。";
	if (passes > 1) return `${passes} 回分をテイクにしました。良いところを選べます。`;
	return takes > 1
		? `テイク${takes} です。前の声も残っていて、良いところを選べます。`
		: "もう一度録っても、この声は残ります。";
}

/** The song's words in the singing view, which goes on with the take. */
function openSongWords() {
	if (!songLyric()) return;
	currentLyricId = project.proj.lyric;
	openSingView();
}

/** Draws the running take on its track: red, with the wave as far as it has been heard. */
function drawVoiceTake(pen, x, cssWidth, trackList) {
	const take = voiceTake;
	if (!isTakeRunning() || !take.start) return;
	const { start, recorder, loop } = take;
	const found = trackList.findIndex((track) => track.id === take.track);
	const top = RULER_HEIGHT + (found < 0 ? trackList.length : found) * trackRowHeight + 2;
	const height = trackRowHeight - 5;
	// Counted on without the loop's jumps back, the beats of the song and those of the file run together.
	const heard = Math.max(start.from, start.from + (now() - outputLag() - start.t) / start.spb);
	const loopBeats = loop ? loop[1] - loop[0] : 0;
	const round = loop && heard >= loop[1] ? 1 + Math.floor((heard - loop[1]) / loopBeats) : 0;
	const first = round ? loop[0] : start.from;
	const [left, right] = [x(first), Math.max(x(first) + 3, x(heard - round * loopBeats))];
	pen.save();
	roundedRect(pen, left, top, right - left, height, 4);
	pen.clip();
	pen.fillStyle = "#4b2023";
	pen.fillRect(left, top, right - left, height);
	pen.fillStyle = "#ff5648";
	pen.fillRect(left, top, right - left, 15);
	if (recorder.peaks.length) {
		const fileBeat = takeFileBeat(take);
		const secondsEach = secondsEachPeak(recorder);
		const middle = top + 17 + (height - 19) / 2;
		const peakAt = (column) => {
			const beat = first + ((column - left) / (right - left)) * (heard - round * loopBeats - first);
			return Math.floor(((beat + round * loopBeats - fileBeat) * start.spb) / secondsEach);
		};
		for (let column = Math.max(0, left); column < Math.min(cssWidth, right); column++) {
			const [from, to] = [peakAt(column), peakAt(column + 1)];
			const peak = Math.max(0, ...recorder.peaks.slice(Math.max(0, from), Math.max(0, from, to) + 1));
			const half = Math.max(0.5, Math.sqrt(peak) * ((height - 19) / 2));
			pen.fillStyle = peak >= VOICE_CUT ? "#fff" : "#ff9a90";
			pen.fillRect(column, middle - half, 1, half * 2);
		}
	}
	pen.fillStyle = "#1a0705";
	pen.font = '600 11px -apple-system,"Hiragino Sans",sans-serif';
	pen.fillText(round ? `録音中 ${round + 1}回目` : "録音中", Math.max(left, 0) + 6, top + 11.5);
	pen.restore();
}

$("dMic").onclick = () => (isTakeRunning() ? stopVoiceTake() : startVoiceTake());

addEventListener("keydown", (event) => {
	if (event.key !== "Escape" || isTyping(event) || event.defaultPrevented) return;
	if (currentPage === "daw" && voiceTake?.phase === "done") dismissVoiceTake();
});
