// RME's TotalMix FX in the studio. It shows one row of its mixer at a time, eight or more channels from a place on, as its
// remote control does; the faders of the inputs and the playbacks are the levels into the output it calls the submix.
//
// `project.rme` {to, from}: TotalMix's incoming and outgoing ports

const rmeSettings = () => ({ to: 7001, from: 9001, ...(project.rme || {}) });
const rmeState = {
	status: "off",
	words: "",
	version: 0,
	values: new Map(),
	bus: "Output",
	submix: 0,
	asking: false,
	drawn: "",
};
const RME_BUSES = [
	["Input", "入力"],
	["Playback", "再生"],
	["Output", "出口"],
];

const rmeValue = (address) => rmeState.values.get(address) ?? 0;
const rmeLevel = (i) => Math.max(+rmeValue(`/1/level${i}Left`) || 0, +rmeValue(`/1/level${i}Right`) || 0);

async function syncRme(sends = []) {
	const was = rmeState.status;
	const answer = await pi.desk("rmeSync", {
		...rmeSettings(),
		sends: sends.map(([at, value]) => ({ at, value })),
		since: rmeState.version,
	});
	// A line opened anew counts from zero again.
	if (answer.version < rmeState.version) rmeState.values.clear();
	Object.assign(rmeState, { status: answer.status, words: answer.words, version: answer.version });
	for (const { at, number, text } of answer.values) rmeState.values.set(at, number ?? text);
	// The Mac's side chooses the outputs whenever it opens the line or TotalMix answers again, and a page loaded anew
	// shows the outputs whatever TotalMix has: the row shown here is chosen there, or its faders would move another row.
	if (was !== "on" && answer.status === "on") {
		if (rmeState.bus === "Output") await sendRme([["/1/busOutput", 1]]);
		else await chooseRmeBus(rmeState.bus);
	}
}

const sendRme = (sends) =>
	syncRme(sends).catch((error) =>
		showToast("TotalMix FX に送れませんでした。" + explainMacError(error.message), true),
	);

/** What the strips show, without the meters: a change draws them again. */
const rmeSignature = () =>
	JSON.stringify([
		rmeState.status,
		rmeState.words,
		rmeState.bus,
		[...rmeState.values].filter(([at]) => !at.includes("level")),
	]);

setInterval(async () => {
	if (!pi.desk || rmeState.asking || currentPage !== "gear" || !showsTotalMix() || document.hidden) return;
	rmeState.asking = true;
	try {
		await syncRme();
	} catch (error) {
		rmeState.status = "failed";
		rmeState.words = explainMacError(error.message);
	}
	rmeState.asking = false;
	const signature = rmeSignature();
	if (signature !== rmeState.drawn && !gearView.sliding) renderRouting();
}, 90);

const chooseRmeBus = (bus) => {
	rmeState.bus = bus;
	for (const at of [...rmeState.values.keys()])
		if (/^\/1\/(trackname|volume|level)/.test(at)) rmeState.values.delete(at);
	return sendRme([["/1/bus" + bus, 1]]);
};

async function recallRmeSnapshot(number) {
	// Its remote lists the snapshots from the last to the first.
	await sendRme([[`/3/snapshots/${9 - number}/1`, 1]]);
	// The snapshots are on another page: choosing the mixer's makes TotalMix send it anew.
	await new Promise((resolve) => setTimeout(resolve, 250));
	await sendRme([["/1/bus" + rmeState.bus, 1]]);
	showToast(`TotalMix FX のスナップショット ${number} を呼び出しました。`);
}

/** The next submix. Submixes count single channels, so a stereo one is passed in two steps. */
async function stepRmeSubmix(step) {
	const was = rmeValue("/1/labelSubmix");
	for (let i = 0; i < 2; i++) {
		rmeState.submix = Math.max(0, rmeState.submix + step);
		await sendRme([["/setSubmix", rmeState.submix]]);
		await new Promise((resolve) => setTimeout(resolve, 150));
		await sendRme([]);
		if (rmeValue("/1/labelSubmix") !== was) break;
	}
	renderRouting();
}

/** On a known interface its outputs can be chosen by name: submixes are numbered by single channels. */
function submixButtons() {
	const known = (gearLine.now?.devices ?? [])
		.map(socketsOf)
		.find(({ desk, sure, outputs }) => desk === "rme" && sure === "table" && outputs.length > 1);
	if (!known) return [];
	return [
		el(
			"div",
			{ className: "seg" },
			...known.outputs.slice(0, 4).map((name, i) =>
				stripButton(name, `${name} へのミックス`, rmeState.submix === i * 2, async () => {
					rmeState.submix = i * 2;
					await sendRme([["/setSubmix", rmeState.submix]]);
					renderRouting();
				}),
			),
		),
	];
}

function rmeStrip(i) {
	const name = String(rmeValue(`/1/trackname${i}`));
	const toggle = (kind, text, title, color) => {
		const on = !!rmeValue(`/1/${kind}/1/${i}`);
		return stripButton(text, `${name} ${title}`, on, () => sendRme([[`/1/${kind}/1/${i}`, on ? 0 : 1]]), color);
	};
	const isOutput = rmeState.bus === "Output";
	return routeStrip({
		name,
		color: isOutput ? "#5fd38a" : "#4aaef5",
		position: +rmeValue(`/1/volume${i}`) || 0,
		label: (position) => dbName(position <= 0 ? SILENT_DB : faderToDb(position)),
		onSlide: (position) => sendRme([[`/1/volume${i}`, position]]),
		onSet: (position) => {
			rmeState.values.set(`/1/volume${i}`, position);
			sendRme([[`/1/volume${i}`, position]]).then(renderRouting);
		},
		pan: (+(rmeState.values.get(`/1/pan${i}`) ?? 0.5) - 0.5) * 2,
		onPan: (pan) => sendRme([[`/1/pan${i}`, pan / 2 + 0.5]]),
		meter: "rme:" + i,
		buttons: [
			toggle("mute", "M", "を消す", "var(--rec)"),
			isOutput ? toggle("cue", "CUE", "を CUE で聴く", "var(--go)") : toggle("solo", "S", "だけ聴く", "var(--cue)"),
		],
	});
}

function renderRme(box) {
	rmeState.drawn = rmeSignature();
	if (!pi.desk || rmeState.status !== "on") {
		const { to, from } = rmeSettings();
		const port = (key, value, label) => {
			const input = el("input", { type: "text", inputMode: "numeric", value, ariaLabel: label });
			input.onchange = () => {
				const number = Math.round(parseNumber(input.value));
				if (number >= 1024 && number <= 65535) commit({ rme: { ...rmeSettings(), [key]: number } }, false);
				else showToast("1024 から 65535 の数を入れてください。", true);
			};
			return gearRow(label, input);
		};
		box.replaceChildren(
			el(
				"section",
				{ className: "panel grme" },
				el("h2", {
					textContent: rmeState.status === "failed" ? "つなげませんでした" : "TotalMix FX を待っています",
				}),
				gearNote(
					rmeState.words ||
						"RME のオーディオインターフェースを、ここから操作できます。TotalMix FX で次のように設定してください。",
				),
				el(
					"ol",
					{},
					el("li", {
						textContent: "Options → Settings → OSC で 1 を選び、In Use と Send Peak Level をオンにする",
					}),
					el("li", {
						textContent: `Port incoming に ${to}、Port outgoing に ${from}、Remote Control の IP に 127.0.0.1 を入れる`,
					}),
					el("li", {
						textContent: "Options → Enable MIDI / OSC Control（版によっては Enable OSC Control）をオンにする",
					}),
				),
				port("to", to, "Port incoming"),
				port("from", from, "Port outgoing"),
			),
		);
		return;
	}
	const count = Array.from({ length: 24 }, (_, i) => i + 1).filter((i) => {
		const name = rmeState.values.get(`/1/trackname${i}`);
		return typeof name === "string" && name.trim() !== "" && !/^n\.?a\.?$/i.test(name.trim());
	});
	const buses = el(
		"div",
		{ className: "seg" },
		...RME_BUSES.map(([bus, name]) => stripButton(name, name, rmeState.bus === bus, () => chooseRmeBus(bus))),
	);
	const step = (iconName, title, action) => {
		const button = el("button", { title, ariaLabel: title, onclick: action });
		button.append(createIcon(iconName));
		return button;
	};
	const state = (address, name, title) =>
		stripButton(name, title, !!rmeValue(address), () => sendRme([[address, 1]]), "var(--cue)");
	const main = routeStrip({
		name: "Main",
		color: "#eef0f2",
		position: +rmeValue("/1/mastervolume") || 0,
		label: (position) => dbName(position <= 0 ? SILENT_DB : faderToDb(position)),
		onSlide: (position) => sendRme([["/1/mastervolume", position]]),
		onSet: (position) => {
			rmeState.values.set("/1/mastervolume", position);
			sendRme([["/1/mastervolume", position]]).then(renderRouting);
		},
		meter: "rme:0",
		buttons: [
			state("/1/mainSpeakerB", "B", "スピーカー B に切り替える"),
			state("/1/mainRecall", "RCL", "決めておいた音量に戻す"),
		],
	});
	box.replaceChildren(
		el(
			"div",
			{ className: "bar" },
			buses,
			step("prev", "前の8チャンネル", () => sendRme([["/1/bank-", 1]])),
			step("next", "次の8チャンネル", () => sendRme([["/1/bank+", 1]])),
			...(rmeState.bus === "Output"
				? []
				: [
						el("span", { className: "lb", textContent: "送り先" }),
						step("prev", "前の出口", () => stepRmeSubmix(-1)),
						el("b", { textContent: String(rmeValue("/1/labelSubmix") || "—") }),
						step("next", "次の出口", () => stepRmeSubmix(1)),
						...submixButtons(),
					]),
		),
		el("div", { className: "rrow tall" }, ...count.map(rmeStrip), main),
	);
}
