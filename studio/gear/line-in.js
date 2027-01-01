// A real instrument at an input of the Mac: whether it arrives, hearing it through the studio, and recording it onto the
// timeline. The pages of the MT-40 and the microKORG share it; one instrument at a time.

const lineIn = {
	/** What is recorded, as it is called on the timeline. */
	name: "",
	level: 0,
	watches: false,
	monitors: false,
	/** How the input was heard before this page let it be heard: {on, send}. */
	before: null,
	recorder: null,
	redraw: () => {},
};

function hearLineIn(samples) {
	let peak = 0;
	for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
	lineIn.level = Math.max(peak, lineIn.level * 0.8);
}
async function watchLineIn(on) {
	if (on === lineIn.watches) return;
	lineIn.watches = on;
	lineIn.level = 0;
	if (!on) {
		closeMic(hearLineIn);
		if (lineIn.monitors) await monitorLineIn(false);
	} else
		try {
			await openMic(hearLineIn);
		} catch (error) {
			lineIn.watches = false;
			showToast(error.message, true);
		}
	lineIn.redraw();
}

/** Lets the instrument be heard through the studio, at 0 dB if its channel was closed; afterwards all is as it was. */
async function monitorLineIn(on) {
	if (on) {
		lineIn.before ??= { on: !!routing.mic, send: sendOf("mic", "main") };
		await useMicSource(true);
		lineIn.monitors = !!routing.mic;
		if (lineIn.monitors && lineIn.before.send[0] <= SILENT_DB) await setSend("mic", "main", 0);
	} else {
		const { before } = lineIn;
		lineIn.monitors = false;
		lineIn.before = null;
		if (before?.send[0] <= SILENT_DB) await setSend("mic", "main", ...before.send);
		if (!before?.on) await useMicSource(false);
	}
	lineIn.redraw();
}
async function toggleLineInMonitor() {
	const on = !lineIn.monitors;
	if (on && !lineIn.watches) await watchLineIn(true);
	if (on && !lineIn.watches) return;
	await monitorLineIn(on);
}

/** Records what comes in, and lays it on the timeline. */
async function recordLineIn() {
	if (lineIn.recorder) {
		lineIn.recorder = null;
		await stopMemo();
		lineIn.redraw();
		return;
	}
	if (memoRecording || isTakeRunning()) {
		showToast("ほかの録音を止めてから始めてください。", true);
		return;
	}
	const { name } = lineIn;
	const ended = () => {
		lineIn.recorder = null;
		lineIn.redraw();
	};
	try {
		const opened = startMemo((id, dur) => keepLineIn(name, id, dur).finally(ended), ended);
		lineIn.recorder = memoRecording;
		lineIn.recorder.name = name;
		lineIn.redraw();
		await opened;
	} catch {
		ended(); // Why the input did not open was said there.
	}
}
async function keepLineIn(name, id, dur) {
	const isFree = !clips().length;
	addClip({ t: "file", id }, +(dur / secondsPerBeat()).toFixed(4), name);
	if (!isFree) {
		showToast(`${name} の録音を DTM に置きました。`);
		return;
	}
	let bpm = null;
	try {
		const buffer = await audioFileById(id);
		const { tempo } = await runInWorker({
			kind: "grid",
			ch: buffer.getChannelData(0).slice(),
			sr: buffer.sampleRate,
		});
		if (tempo.sure !== false) bpm = clamp(Math.round(tempo.bpm), 60, 200);
	} catch {
		// Without a beat in it there is no tempo to offer.
	}
	showToast(
		bpm ? `${name} の録音を DTM に置きました。テンポは ${bpm} BPM ほどです。` : `${name} の録音を DTM に置きました。`,
		false,
		bpm && bpm !== projectBpm()
			? ["曲をこのテンポにする", () => commit({ bpm })]
			: ["DTM を開く", () => showPage("daw")],
	);
}

/** Leaves nothing open behind when the page is left. A recording goes on, and is told of once. */
function leaveLineIn() {
	if (lineIn.watches) watchLineIn(false);
	if (lineIn.recorder && !lineIn.recorder.told) {
		lineIn.recorder.told = true;
		showToast(`${lineIn.name} の録音は続いています。止めるときは、${lineIn.name} の画面に戻ってください。`);
	}
}

const setPressedButton = (button, on) => {
	setPressed(button, on);
	return button;
};
/** A numbered step of connecting something. */
const connectStep = (number, title, ...parts) =>
	el(
		"section",
		{ className: "gsec" },
		el("h3", {}, el("b", { className: "cstep", textContent: number }), title),
		...parts,
	);

/** The steps "choose the input" and "play and record", numbered from `first`. `redraw` draws the page that has them. */
function lineInSteps(name, first, redraw) {
	Object.assign(lineIn, { name, redraw });
	const inputs = (gearLine.now?.devices ?? []).filter((device) => device.ins);
	const mic = micSettings();
	const input = inputs.find((device) => device.name === mic.device);
	const pick = (changes) => setMicInput(changes).then(redraw);
	const meter = el("i");
	const time = el("b", { className: "lintime" });
	meter.dataset.linein = "level";
	time.dataset.linein = "time";
	return [
		connectStep(
			String(first),
			"入口を選ぶ",
			...(inputs.length
				? [
						gearSelect(
							"入口",
							[["", "Mac の設定に合わせる"], ...inputs.map((device) => [device.name, device.name])],
							input ? mic.device : "",
							(device) => pick({ device, channel: "all" }),
						),
						...(input && input.ins > 1
							? [
									gearSelect(
										"チャンネル",
										[
											["all", "すべて混ぜる"],
											...Array.from({ length: input.ins }, (_, i) => [String(i), inputName(input, i)]),
										],
										String(mic.channel),
										(channel) => pick({ channel: channel === "all" ? "all" : +channel }),
									),
								]
							: []),
					]
				: [gearNote("入力がまだ見つかりません。Mac の設定で選ばれている入力を使います。")]),
			el(
				"div",
				{ className: "bar" },
				el("button", {
					textContent: lineIn.watches ? "止める" : "音が来ているか見る",
					onclick: () => watchLineIn(!lineIn.watches),
				}),
				el("div", { className: "gmeter" }, meter),
			),
		),
		connectStep(
			String(first + 1),
			"弾いて録る",
			el(
				"div",
				{ className: "bar" },
				setPressedButton(
					el("button", { textContent: "スタジオから聴く", onclick: toggleLineInMonitor }),
					lineIn.monitors,
				),
				el("button", {
					textContent: lineIn.recorder ? "止めて DTM に置く" : "録音する",
					className: lineIn.recorder ? "rec on" : "rec",
					onclick: recordLineIn,
				}),
				time,
			),
			gearNote(
				"「スタジオから聴く」は、少し遅れて聞こえます。気になるときは、インターフェースのダイレクトモニターを使ってください。Mac のマイクが入口のときは、ハウリングするので使わないでください。",
			),
			gearNote("曲がまだ空なら、録ったリズムからテンポを測って、曲のテンポにできます。"),
		),
	];
}

/** With every picture: the level that comes in, and the time recorded. */
function tickLineIn(root) {
	const meter = root.querySelector('[data-linein="level"]');
	if (meter) {
		lineIn.level *= 0.96;
		meter.style.width = clamp(1 + (20 * Math.log10(lineIn.level + 1e-6)) / 54, 0, 1) * 100 + "%";
	}
	const time = root.querySelector('[data-linein="time"]');
	const text = lineIn.recorder ? formatTime(lineIn.recorder.n / lineIn.recorder.rate) : "";
	if (time && time.textContent !== text) time.textContent = text;
}
