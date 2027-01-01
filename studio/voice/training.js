// Voice training: exercises, pitch scoring and vocal range.

const DRILLS = {
	free: ["チューナー（自由に歌う）", []],
	long: ["ロングトーン", [[0, 4]]],
	five: [
		"5音スケール",
		[
			[0, 1],
			[2, 1],
			[4, 1],
			[5, 1],
			[7, 1],
			[5, 1],
			[4, 1],
			[2, 1],
			[0, 2],
		],
	],
	arp: [
		"アルペジオ",
		[
			[0, 1],
			[4, 1],
			[7, 1],
			[12, 1],
			[7, 1],
			[4, 1],
			[0, 2],
		],
	],
	oct: [
		"オクターブ",
		[
			[0, 2],
			[12, 2],
			[0, 2],
		],
	],
	semi: [
		"半音の上り下り",
		[
			[0, 1],
			[1, 1],
			[2, 1],
			[3, 1],
			[2, 1],
			[1, 1],
			[0, 2],
		],
	],
	minor: [
		"マイナー5音",
		[
			[0, 1],
			[2, 1],
			[3, 1],
			[5, 1],
			[7, 1],
			[5, 1],
			[3, 1],
			[2, 1],
			[0, 2],
		],
	],
};

const TRAINING_DEFAULTS = { tol: 35, bpm: 84, gv: 1, cv: 1 };
const trainingSettings = () => ({ ...TRAINING_DEFAULTS, ...(project.trp || {}) });
/** The lowest and highest note sung with ease; a common range until it is measured. */
const voiceRange = () => project.voice || { lo: 48, hi: 67 };
const trainingState = { on: false, line: [], plan: [], t0: 0, base: 50, score: [], range: null, asked: null, hz: 0 };
const noteName = (midi) => NOTE_NAMES[mod(Math.round(midi), 12)] + (Math.floor(Math.round(midi) / 12) - 1);
const frequencyToMidi = (frequency) => 69 + 12 * Math.log2(frequency / (+project.a4 || 440));
/** The last samples the microphone heard. */
const micTail = new Float32Array(4096);

function scorePitch(samples, rate) {
	if (samples.length >= 4096) micTail.set(samples.subarray(samples.length - 4096));
	else {
		micTail.copyWithin(0, samples.length);
		micTail.set(samples, 4096 - samples.length);
	}
	const pitch = detectPitch(micTail.subarray(4096 - Math.round(rate * 0.062)), rate, 65, 1150);
	trainingState.hz = pitch.hz;
	trainingState.line.push([now() - outputLag() - 0.045, pitch.hz ? frequencyToMidi(pitch.hz) : null, pitch.level]);
	if (trainingState.line.length > 4000) trainingState.line.splice(0, 1000);
	needsRedraw = true;
	if (trainingState.range) trackRange(pitch);
}

function playGuideNote(midi, time, seconds) {
	const oscillator = audioCtx.createOscillator();
	const overtone = audioCtx.createOscillator();
	const gain = audioCtx.createGain();
	const frequency = noteFrequency(midi, mod(trainingState.base, 12));
	oscillator.type = "triangle";
	oscillator.frequency.value = frequency;
	overtone.frequency.value = frequency * 2;
	const overtoneGain = audioCtx.createGain();
	overtoneGain.gain.value = 0.25;
	gain.gain.setValueAtTime(0, time);
	gain.gain.linearRampToValueAtTime(0.32 * trainingSettings().gv, time + 0.015);
	gain.gain.setTargetAtTime(0.16 * trainingSettings().gv, time + 0.05, 0.2);
	gain.gain.setTargetAtTime(0, time + seconds - 0.05, 0.02);
	oscillator.connect(gain);
	overtone.connect(overtoneGain).connect(gain);
	gain.connect(masterGain);
	oscillator.start(time);
	overtone.start(time);
	oscillator.stop(time + seconds + 0.1);
	overtone.stop(time + seconds + 0.1);
	trainingState.live.push(oscillator, overtone);
}

function layOutExercise() {
	if (trainingState.drill === "free") return;
	const [, drill] = DRILLS[trainingState.drill];
	const beatSeconds = 60 / trainingSettings().bpm;
	while (trainingState.next < now() + 1.2) {
		const baseMidi = trainingState.base + trainingState.step;
		for (let i = 0; i < 4; i++)
			scheduleClick(trainingState.next + i * beatSeconds * 0.5, i ? 900 : 1300, 0.18 * trainingSettings().cv);
		let time = trainingState.next + 2 * beatSeconds;
		for (const [start, length] of drill) {
			playGuideNote(baseMidi + start, time, length * beatSeconds);
			trainingState.plan.push([time, time + length * beatSeconds, baseMidi + start]);
			time += length * beatSeconds;
		}
		trainingState.reps.push([trainingState.next + 2 * beatSeconds, time, baseMidi]);
		trainingState.next = time + beatSeconds;
		trainingState.step += trainingState.dir;
		const top = Math.max(...drill.map((x) => x[0]));
		if (trainingState.base + trainingState.step + top > trainingState.hi) trainingState.dir = -1;
		if (trainingState.step < 0) {
			trainingState.step = 0;
			trainingState.dir = 1;
		}
	}
	const done = trainingState.reps.find((row) => !row.done && now() - outputLag() > row[1] + 0.25);
	if (done) {
		done.done = true;
		const pts = trainingState.line.filter((point) => point[0] >= done[0] && point[0] < done[1]);
		const off = [];
		let sung = 0;
		for (const [time, midi] of pts) {
			const planned = trainingState.plan.find((x) => time >= x[0] + 0.1 && time < x[1] - 0.03);
			if (!planned) continue;
			sung++;
			if (midi != null) {
				let error = midi - planned[2];
				error -= Math.round(error / 12) * 12;
				off.push(error * 100);
				const pitchClass = mod(planned[2], 12);
				const tally = (trainingState.by[pitchClass] ??= [0, 0]);
				tally[0] += Math.abs(error * 100);
				tally[1]++;
			}
		}
		if (off.length > sung * 0.3 && off.length > 4) {
			const good = off.filter((error) => Math.abs(error) < trainingSettings().tol).length / off.length;
			const mean = off.reduce((a, b) => a + b, 0) / off.length;
			trainingState.score.push(good);
			$("trS").textContent =
				`${noteName(done[2])}: ${Math.round(good * 100)}点 · ${Math.abs(mean) < 8 ? "ちょうどよい高さ" : mean > 0 ? `${Math.round(mean)} セント高め` : `${Math.round(-mean)} セント低め`}`;
		} else $("trS").textContent = `${noteName(done[2])}: 声が聞こえませんでした`;
	}
}

/**
 * Opens the microphone for a training or for the range. Answers false when it can't, and when the training was stopped or
 * its page left before it was open.
 */
async function openTrainingMic() {
	const asked = {};
	trainingState.asked = asked;
	try {
		ensureAudio();
		await openMic(scorePitch);
	} catch (error) {
		if (trainingState.asked !== asked) return false;
		trainingState.asked = null;
		showToast("始められません。" + error.message, true);
		return false;
	}
	if (trainingState.asked !== asked) return false;
	trainingState.asked = null;
	return true;
}

async function startTraining() {
	if (trainingState.on) {
		stopTraining();
		return;
	}
	if (trainingState.asked) return;
	if (deckOnAir() && $("trD").value !== "free") {
		showToast("曲を止めてから始めてください。", true);
		return;
	}
	// A range that is being measured would take the notes of the exercise for the voice's lowest and highest.
	if (trainingState.range) stopTraining();
	if (!(await openTrainingMic())) return;
	const range = voiceRange();
	Object.assign(trainingState, {
		on: true,
		drill: $("trD").value,
		line: [],
		plan: [],
		reps: [],
		live: [],
		score: [],
		by: {},
		base: Math.round(range.lo) + 2,
		hi: Math.round(range.hi) - 1,
		step: 0,
		dir: 1,
		next: now() + 0.3,
	});
	trainingState.timer = setInterval(layOutExercise, 150);
	layOutExercise();
	renderTraining();
}

function stopTraining() {
	if (trainingState.asked) {
		trainingState.asked = null;
		closeMic(scorePitch);
	}
	if (!trainingState.on && !trainingState.range) return;
	clearInterval(trainingState.timer);
	for (const oscillator of trainingState.live || [])
		try {
			oscillator.stop();
		} catch {}
	closeMic(scorePitch);
	const scored = trainingState.score?.length;
	trainingState.on = false;
	trainingState.range = null;
	renderTraining();
	if (scored) {
		const score = Math.round((trainingState.score.reduce((a, b) => a + b, 0) / scored) * 100);
		$("trS").textContent = `お疲れさまでした。平均 ${score}点（${scored}回）`;
		const history = [...(project.voicelog || []), [Date.now(), trainingState.drill, score, scored]].slice(-400);
		const map = { ...(project.voicemap || {}) };
		for (const pitchClass in trainingState.by) {
			const [hits, count] = trainingState.by[pitchClass];
			const before = map[pitchClass] || [0, 0];
			map[pitchClass] = [+(before[0] * 0.7 + hits).toFixed(0), +(before[1] * 0.7 + count).toFixed(1)];
		}
		// Counted once: measuring the range ends here as well.
		Object.assign(trainingState, { score: [], by: {} });
		commit({ voicelog: history, voicemap: map }, false).then(renderTraining);
	}
}

async function measureRange() {
	if (trainingState.on || trainingState.range) {
		stopTraining();
		return;
	}
	if (trainingState.asked || !(await openTrainingMic())) return;
	trainingState.range = { lo: null, hi: null, run: [] };
	trainingState.line = [];
	$("trS").textContent =
		"楽な声で、いちばん低い音と、いちばん高い音を、それぞれ1秒のばしてください。終わったら「音域を測る」をもう一度押します。";
	renderTraining();
}

function trackRange(pitch) {
	const range = trainingState.range;
	if (!pitch.hz || pitch.clear < 0.8) {
		range.run = [];
		return;
	}
	const midi = frequencyToMidi(pitch.hz);
	range.run.push(midi);
	if (range.run.length > 10) range.run.shift();
	if (range.run.length >= 8 && Math.max(...range.run) - Math.min(...range.run) < 0.8) {
		const average = range.run.reduce((a, b) => a + b, 0) / range.run.length;
		if (range.lo == null || average < range.lo) range.lo = average;
		if (range.hi == null || average > range.hi) range.hi = average;
		$("trR").textContent = `${noteName(range.lo)} 〜 ${noteName(range.hi)}`;
		if (range.hi - range.lo > 4) commit({ voice: { lo: Math.round(range.lo), hi: Math.round(range.hi) } }, false);
	}
}

function renderTraining() {
	if (currentPage !== "voice") return;
	const select = $("trB");
	const tempo = String(trainingSettings().bpm);
	select.querySelector("[data-own]")?.remove();
	if (![...select.options].some((option) => option.value === tempo)) {
		const option = el("option", { value: tempo, textContent: tempo + " BPM" });
		option.dataset.own = "1";
		select.append(option);
	}
	select.value = tempo;
	setPressed($("trGo"), trainingState.on);
	$("trGo").replaceChildren(createIcon(trainingState.on ? "stop" : "play"), trainingState.on ? "終わる" : "始める");
	setPressed($("trRg"), !!trainingState.range);
	const savedRange = project.voice;
	if (!trainingState.range)
		$("trR").textContent = savedRange
			? `${noteName(savedRange.lo)} 〜 ${noteName(savedRange.hi)}`
			: "未測定（C3 〜 G4 とみなします）";
	const weak = Object.entries(project.voicemap || {})
		.filter(([, [, count]]) => count > 8)
		.map(([key, [off, count]]) => [NOTE_NAMES[key], off / count])
		.sort((a, b) => b[1] - a[1])
		.filter((x) => x[1] > 22)
		.slice(0, 3);
	$("trH").textContent = weak.length
		? `ずれやすい音: ${weak.map(([note, cents]) => `${note}（${Math.round(cents)}セント）`).join("、")}`
		: "";
	needsRedraw = true;
}

$("trB").onchange = (event) => commit({ trp: { ...trainingSettings(), bpm: +event.target.value } }, false);
$("trD").onchange = () => {
	if (!trainingState.on) return;
	stopTraining();
	startTraining();
};
$("trGo").onclick = startTraining;
$("trRg").onclick = measureRange;

function drawTraining() {
	const [pen, width, height, pixelRatio] = fitCanvas($("trC"));
	if (!width) return;
	const visibleSeconds = 6;
	const toTime = now() - outputLag() + visibleSeconds * 0.35;
	const fromTime = toTime - visibleSeconds;
	const savedRange = voiceRange();
	const lo = (trainingState.on ? trainingState.base : savedRange.lo) - 3;
	const hi = Math.max(lo + 14, (trainingState.on ? trainingState.hi : savedRange.hi) + 4);
	const midiToY = (midi) => height - ((midi - lo) / (hi - lo)) * height;
	const timeToX = (time) => ((time - fromTime) / visibleSeconds) * width;
	pen.clearRect(0, 0, width, height);
	for (let m = Math.ceil(lo); m <= hi; m++) {
		const isTonic = mod(m, 12) === 0;
		pen.fillStyle = isTonic ? "#ffffff30" : "#ffffff10";
		pen.fillRect(0, midiToY(m), width, pixelRatio);
		if (isTonic || hi - lo < 20) {
			pen.fillStyle = "#9ba1aa";
			pen.font = `${10 * pixelRatio}px -apple-system,sans-serif`;
			pen.fillText(noteName(m), 4 * pixelRatio, midiToY(m) - 2 * pixelRatio);
		}
	}
	const bar = Math.max(6 * pixelRatio, (height / (hi - lo)) * 0.8);
	for (const [start, end, midi] of trainingState.plan) {
		if (end < fromTime || start > toTime) continue;
		pen.fillStyle = "#4aaef566";
		roundedRect(
			pen,
			timeToX(start),
			midiToY(midi) - bar / 2,
			timeToX(end) - timeToX(start) - 2 * pixelRatio,
			bar,
			4 * pixelRatio,
		);
		pen.fill();
	}
	pen.lineWidth = 3 * pixelRatio;
	pen.lineCap = "round";
	let was = null;
	for (const [time, midi] of trainingState.line) {
		if (time < fromTime || midi == null) {
			was = null;
			continue;
		}
		const planned = trainingState.plan.find((x) => time >= x[0] && time < x[1]);
		let y = midi;
		if (planned) y = planned[2] + (midi - planned[2]) - Math.round((midi - planned[2]) / 12) * 12;
		const error = planned ? Math.abs(y - planned[2]) : 0;
		if (was && time - was[0] < 0.15 && Math.abs(y - was[1]) < 5) {
			pen.strokeStyle = !planned ? "#eef0f2" : error < 0.25 ? "#4fd58a" : error < 0.6 ? "#f1cf45" : "#ff7a5c";
			pen.beginPath();
			pen.moveTo(timeToX(was[0]), midiToY(was[1]));
			pen.lineTo(timeToX(time), midiToY(y));
			pen.stroke();
		}
		was = [time, y];
	}
	pen.fillStyle = "#ff4133";
	pen.fillRect(timeToX(now() - outputLag()), 0, 1.5 * pixelRatio, height);
	const midiNow = trainingState.hz ? frequencyToMidi(trainingState.hz) : null;
	$("trN").textContent =
		midiNow == null ? "—" : `${noteName(midiNow)} ${signed(Math.round((midiNow - Math.round(midiNow)) * 100))}`;
}

function drawScores() {
	const [pen, width, height, pixelRatio] = fitCanvas($("trG"));
	if (!width) return;
	pen.clearRect(0, 0, width, height);
	const scores = (project.voicelog || []).filter(([, drill]) => !String(drill).startsWith("say:")).slice(-40);
	const barWidth = Math.min(18 * pixelRatio, width / Math.max(12, scores.length));
	pen.fillStyle = "#9ba1aa";
	pen.font = `${10 * pixelRatio}px -apple-system,sans-serif`;
	if (!scores.length) {
		pen.fillText("練習すると、ここに点数の移り変わりが出ます", 6 * pixelRatio, height / 2 + 3 * pixelRatio);
		return;
	}
	scores.forEach((x, i) => {
		const y = Math.max(2 * pixelRatio, (x[2] / 100) * (height - 14 * pixelRatio));
		pen.fillStyle = x[2] >= 80 ? "#4fd58a" : x[2] >= 55 ? "#f1cf45" : "#ff7a5c";
		pen.fillRect(i * barWidth + 2 * pixelRatio, height - y, barWidth - 3 * pixelRatio, y);
		if (i === scores.length - 1 || (barWidth >= 18 * pixelRatio && i % 3 === 0)) {
			pen.fillStyle = "#d3d8de";
			pen.fillText(x[2], i * barWidth + 2 * pixelRatio, height - y - 3 * pixelRatio);
		}
	});
}
