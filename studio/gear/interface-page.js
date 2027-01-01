// The page of an audio interface, whoever made it: which socket does what in the studio, and the interface's own mixer.
// The mixer comes from the maker's program where the studio can speak to it, else from what the driver lets any program
// set (`mac/gear/desks.ts`). RME's TotalMix FX is drawn by `rme.js`.

const face = {
	/** The interface looked at, by its id; "" for the one that is in use. */
	chosen: "",
	/** Whose mixer is shown: "mac" for the driver's own controls, else the maker's. "" for the maker's when there is one. */
	desk: "",
	side: "",
	status: "waiting",
	words: "",
	name: "",
	version: 0,
	strips: [],
	mixes: [],
	mix: "",
	values: new Map(),
	/** What a hand moved since the last question: only the last value of each control is sent. */
	sends: new Map(),
	asking: false,
	asked: "",
	drawn: "",
};

const DESK_NAMES = {
	rme: "TotalMix FX",
	ua: "UA Console",
	motu: "CueMix",
	focusrite: "Focusrite Control",
	mac: "本体の設定",
};
/** Not what is built into the Mac, without wires, or no device at all. */
const NO_INTERFACE = new Set(["built-in", "bluetooth", "virtual", "screen", "airplay", "phone"]);
const interfacesOf = (now) => (now?.devices ?? []).filter(({ kind }) => !NO_INTERFACE.has(kind));
const plugged = () => interfacesOf(gearLine.now);

/**
 * One that was just connected can be taken into use at once. A controller with sound of its own comes as two devices, the
 * keys and the sound, in either order: whichever is last offers it.
 */
function noteInterfaces(before, now) {
	if (before?.status !== "on" || !before.devices.length) return;
	const were = new Set(before.devices.map(({ id }) => id));
	const keys = new Set(before.inputs?.map(({ id }) => id));
	const newKeys = (now.inputs ?? []).filter(({ id }) => !keys.has(id)).map(({ name }) => name);
	const isNew = ({ id, name }) => !were.has(id) || newKeys.some((key) => name.startsWith(key));
	const come = interfacesOf(now).find((one) => isNew(one) && one.outs >= 2 && one.id !== now.output);
	if (come) showToast(`${come.name} をつなぎました。`, false, ["ここで鳴らす", () => takeInterface(come)]);
}

/** The interface the page shows: the one chosen here, else the one in use, else the one with the most sockets. */
function shownInterface() {
	const there = plugged();
	return (
		there.find(({ id }) => id === face.chosen) ??
		there.find(({ id }) => id === gearLine.now?.output) ??
		[...there].sort((a, b) => b.ins + b.outs - a.ins - a.outs)[0]
	);
}
const desksOf = (device) => [...(socketsOf(device).desk ? [socketsOf(device).desk] : []), "mac"];
const shownDesk = (device) => (desksOf(device).includes(face.desk) ? face.desk : desksOf(device)[0]);

// MARK: the line

function forgetFace() {
	Object.assign(face, { status: "waiting", words: "", name: "", version: 0, strips: [], mixes: [], mix: "" });
	face.values.clear();
	face.sends.clear();
}

async function syncFace() {
	const device = shownInterface();
	if (!device) return;
	const desk = shownDesk(device);
	if (desk === "rme") return;
	const key = `${device.id} ${desk}`;
	if (face.asked !== key) {
		forgetFace();
		face.asked = key;
	}
	const sends = [...face.sends].map(([id, value]) => ({ id, value }));
	face.sends.clear();
	const answer = await pi.desk("mixerSync", {
		desk,
		device: desk === "motu" ? (project.motu?.at ?? "") : desk === "mac" ? device.id : "",
		mix: face.mix,
		sends,
		since: face.version,
	});
	// Another interface was chosen meanwhile.
	if (face.asked !== key) return;
	const { status, words, name, version, strips, mixes, mix, values } = answer;
	Object.assign(face, { status, words, name, version, mixes, mix });
	if (strips) {
		face.strips = strips;
		face.values.clear();
	}
	for (const { id, value } of values) if (!face.sends.has(id)) face.values.set(id, value);
}

const FACE_EVERY_MS = 90;
setInterval(async () => {
	if (!pi.desk || face.asking || currentPage !== "gear" || gearView.view !== "rme" || document.hidden) return;
	face.asking = true;
	try {
		await syncFace();
	} catch (error) {
		Object.assign(face, { status: "failed", words: explainMacError(error.message) });
	}
	face.asking = false;
	if (faceSignature() !== face.drawn && !gearView.sliding) renderRouting();
}, FACE_EVERY_MS);

/** What the page shows, without the meters: a change draws it again. */
function faceSignature() {
	const meters = new Set(face.strips.map(({ meter }) => meter));
	return JSON.stringify([
		gearLine.now?.devices,
		gearLine.now?.output,
		project.phones,
		project.mic,
		face.status,
		face.words,
		face.name,
		face.mix,
		face.mixes,
		face.strips.length,
		[...face.values].filter(([id]) => !meters.has(id)),
	]);
}

const setControl = ({ id, twin }, value) => {
	for (const one of twin ? [id, twin] : [id]) {
		face.values.set(one, value);
		face.sends.set(one, value);
	}
};

// MARK: the sockets

/** Makes `device` the studio's: its sound goes out there, recordings come in there, and the headphones where it has them. */
async function takeInterface(device) {
	const orders = [];
	if (device.outs) orders.push({ do: "output", id: device.id });
	if (device.ins) orders.push({ do: "input", id: device.id });
	try {
		await callMac("gearDo", { orders });
	} catch (error) {
		showToast("変えられませんでした。" + explainMacError(error.message), true);
		return;
	}
	// A DDJ has the speakers on its first pair and the headphones on its second.
	const phones = socketsOf(device).phones ?? (ddjModel(device.name) && device.outs === 4 ? 2 : undefined);
	const own = phones !== undefined && device.outs >= 4;
	await commit(
		{
			...(device.ins ? { mic: { ...micSettings(), device: device.name, channel: device.ins > 2 ? 0 : "all" } } : {}),
			...(own
				? { phones: { ...(project.phones || {}), mode: "pair", main: phones === 0 ? 2 : 0, cue: phones } }
				: {}),
		},
		false,
	);
	applyRouting();
	showToast(
		own
			? `${device.name} で鳴らします。スピーカーは ${pairName(phones === 0 ? 2 : 0, device)}、ヘッドホンは ${pairName(phones, device)} です。`
			: `${device.name} を使います。`,
	);
	renderRouting();
}

const SOCKET_ROLES = [
	["main", "スピーカー"],
	["cue", "ヘッドホン"],
];
function outputSocket(device, first) {
	const settings = phonesSettings();
	const inUse = device.id === gearLine.now?.output;
	const paired = phonesMode(settings, device.outs) === "pair";
	const roles = SOCKET_ROLES.map(([key, name]) => {
		const on = inUse && (key === "main" ? settings.main === first : paired && settings.cue === first);
		return stripButton(name, `${pairName(first, device)} を${name}にする`, on, async () => {
			const other = key === "main" ? "cue" : "main";
			await updatePhones({
				...(key === "cue" ? { mode: "pair" } : {}),
				[key]: first,
				// Both on one pair would mix them: the other one takes the pair that was left.
				...(settings[other] === first ? { [other]: settings[key] } : {}),
			});
			renderRouting();
		});
	});
	for (const role of roles) role.disabled = !inUse || device.outs < 4;
	return el(
		"div",
		{ className: "skt" },
		el("span", { className: "sname", textContent: pairName(first, device) }),
		...(device.outs >= 4 ? [el("div", { className: "seg" }, ...roles)] : []),
	);
}

function inputSocket(device, channel) {
	const mic = micSettings();
	const on = mic.device === device.name && mic.channel === channel;
	const button = stripButton("録音に使う", `${inputName(device, channel)} から録音する`, on, async () => {
		await setMicInput({ device: device.name, channel });
		renderRouting();
	});
	return el(
		"div",
		{ className: "skt" },
		el("span", { className: "sname", textContent: inputName(device, channel) }),
		button,
	);
}

function socketsPanel(device) {
	const sockets = socketsOf(device);
	const inUse = device.outs ? device.id === gearLine.now?.output : micSettings().device === device.name;
	const loopback = new Set(sockets.loopback ?? []);
	const inputs = Array.from({ length: device.ins }, (_, i) => i).filter((i) => !loopback.has(i));
	return el(
		"section",
		{ className: "panel fsockets" },
		el(
			"div",
			{ className: "bar" },
			el("h2", { textContent: device.name }),
			el("span", { className: "tag", textContent: `${device.rate / 1000} kHz` }),
		),
		inUse
			? el("p", { className: "fuse on" }, createIcon("check"), "スタジオの音は、ここから出ています")
			: el("button", {
					className: "on hot fuse",
					textContent: "このインターフェースを使う",
					title: "音の出口、録音の入口、ヘッドホンをまとめて切り替えます",
					onclick: () => takeInterface(device),
				}),
		...(device.outs
			? [
					el("h3", { textContent: "出口" }),
					...Array.from({ length: Math.floor(device.outs / 2) }, (_, i) => outputSocket(device, i * 2)),
				]
			: []),
		...(sockets.phonesFollow ? [gearNote(`ヘッドホンの端子からは、${pairName(0, device)} と同じ音が出ます。`)] : []),
		...(inputs.length
			? [
					el("h3", { textContent: "入口" }),
					...inputs.map((i) => inputSocket(device, i)),
					el(
						"div",
						{ className: "bar" },
						el("button", {
							textContent: inputTest.on ? "止める" : "音が来ているか見る",
							onclick: () => setInputTest(!inputTest.on).then(renderRouting),
						}),
						el("div", { className: "gmeter" }, el("i", { id: "faceIn" })),
					),
				]
			: []),
		...(sockets.sure === "numbers"
			? [
					gearNote(
						"端子の名前が分からない機種なので、番号で出しています。1/2 から順に、本体の説明書と合わせてください。",
					),
				]
			: []),
	);
}

// MARK: the mixer

const CONTROL_WORDS = {
	level: "音量",
	gain: "ゲイン",
	pan: "PAN",
	mute: "消す",
	solo: "だけ聴く",
	phantom: "48V 電源（コンデンサーマイク用）",
	pad: "PAD（大きすぎる音を下げる）",
	phase: "位相を逆にする",
	lowcut: "低い音を切る",
	hiz: "ギターやベースを直接つなぐ",
	dim: "いったん小さくする",
	mono: "モノラルで聴く",
	talkback: "トークバック",
	source: "音のもと",
	clock: "クロックのもと",
	rate: "サンプルレート",
};
const CONTROL_MARKS = {
	mute: ["M", "var(--rec)"],
	solo: ["S", "var(--cue)"],
	phantom: ["48V", "var(--rec)"],
	pad: ["PAD", "var(--cue)"],
	phase: ["Ø", "var(--cue)"],
	lowcut: ["LOW CUT", "var(--cue)"],
	hiz: ["INST", "var(--cue)"],
	dim: ["DIM", "var(--cue)"],
	mono: ["MONO", "var(--cue)"],
	talkback: ["TALK", "var(--rec)"],
};
const controlValue = (control) => face.values.get(control.id);

/** Where a level lies on its fader: the top 30 dB take most of the way, as on a mixing desk. */
const levelPlace = ({ low, high }, db) => {
	const knee = high - 30;
	if (low >= knee) return clamp((db - low) / (high - low), 0, 1);
	return clamp(db >= knee ? 1 - ((high - db) / 30) * 0.7 : ((db - low) / (knee - low)) * 0.3, 0, 1);
};
const levelFrom = ({ low, high }, place) => {
	const knee = high - 30;
	if (low >= knee) return low + place * (high - low);
	return place >= 0.3 ? high - ((1 - place) / 0.7) * 30 : low + (place / 0.3) * (knee - low);
};
const faderText = (control, db) =>
	control.what === "level" && db <= control.low && control.low <= -50 ? "−∞" : dbName(Math.max(db, SILENT_DB + 0.1));

function faceSwitch(strip, control) {
	const on = !!controlValue(control);
	const [mark, color] = CONTROL_MARKS[control.what] ?? [control.name, "var(--cue)"];
	const words = CONTROL_WORDS[control.what] ?? control.name;
	const button = stripButton(
		mark,
		control.locked ? `${strip.name} ${words}。ここでは見るだけです。本体で切り替えます` : `${strip.name} ${words}`,
		on,
		() => {
			setControl(control, on ? 0 : 1);
			renderRouting();
		},
		color,
	);
	button.disabled = control.locked;
	return button;
}
function faceChoice(strip, control) {
	const words = CONTROL_WORDS[control.what] ?? control.name;
	const select = el(
		"select",
		{
			ariaLabel: `${strip.name} ${words}`,
			title: words,
			disabled: control.locked,
			onchange: async () => {
				const value = +select.value;
				// The whole device starts anew with another clock or rate: for a moment nothing sounds, also in other programs.
				const isTaken =
					!["clock", "rate"].includes(control.what) ||
					(await confirmDialog(
						"切り替えると、鳴っている音が一瞬止まります。録音中なら、終わってからにしてください。",
						"切り替える",
					));
				if (isTaken) setControl(control, value);
				renderRouting();
			},
		},
		...control.choices.map((name, i) => el("option", { value: i, textContent: name })),
	);
	select.value = controlValue(control) ?? 0;
	return select;
}

const SIDE_COLORS = { input: "#c79bff", playback: "#4aaef5", output: "#5fd38a", device: "#7db8ff" };
function faceStrip(strip) {
	const find = (what) => strip.controls.find((one) => one.what === what && one.kind === "slider");
	const gain = find("gain");
	const main = find("level") ?? gain;
	const pan = find("pan");
	const rest = strip.controls.filter((one) => ![main, pan].includes(one));
	const switches = rest.filter(({ kind }) => kind === "switch").map((control) => faceSwitch(strip, control));
	const isPreamp = main?.what === "gain";
	const place = isPreamp
		? ({ low, high }, db) => clamp((db - low) / (high - low), 0, 1)
		: (control, db) => levelPlace(control, db);
	const at = isPreamp ? ({ low, high }, x) => low + x * (high - low) : levelFrom;
	const now = main ? (controlValue(main) ?? main.low) : 0;
	const put = (db) => setControl(main, clamp(+db.toFixed(1), main.low, main.high));
	const box = routeStrip({
		name: strip.name,
		color: isPreamp ? "#ffb45e" : SIDE_COLORS[strip.side],
		position: main ? place(main, now) : 0,
		label: (x) => (main ? faderText(main, at(main, x)) : "—"),
		onSlide: (x) => put(at(main, x)),
		onSet: (x) => {
			put(at(main, x));
			renderRouting();
		},
		onType: (db) => {
			put(db);
			renderRouting();
		},
		// A double press goes to 0 dB on a desk's fader. Here that could be a preamp, or the loudest an amplifier gets.
		onReset: null,
		careful: true,
		pan: pan ? (controlValue(pan) ?? 0) : 0,
		onPan: pan && !pan.locked ? (value) => setControl(pan, value) : null,
		meter: strip.meter ? "face:" + strip.meter : "",
		buttons: switches,
		fixed: !main || main.locked,
	});
	if (main) box.querySelector(".db").title = CONTROL_WORDS[main.what];
	const extra = rest.filter(({ kind }) => kind === "slider");
	for (const control of extra) {
		const x = el("input", {
			type: "range",
			min: control.low,
			max: control.high,
			step: 0.5,
			value: controlValue(control) ?? control.low,
			disabled: control.locked,
			ariaLabel: `${strip.name} ${CONTROL_WORDS[control.what] ?? control.name}`,
		});
		x.oninput = () => {
			gearView.sliding = true;
			setControl(control, +x.value);
		};
		x.onchange = () => {
			gearView.sliding = false;
			setControl(control, +x.value);
			renderRouting();
		};
		const label = control.what === "gain" ? "GAIN" : control.name;
		box.insertBefore(
			createKnob(x, label, (value) => dbName(value)),
			box.querySelector(".fad"),
		);
	}
	box.append(...rest.filter(({ kind }) => kind === "choice").map((control) => faceChoice(strip, control)));
	return box;
}

const FACE_SIDES = {
	input: "入口",
	playback: "再生",
	output: "出口",
};
/**
 * Left and right of a pair of outputs as one strip, while both stand alike: a driver has a control for each channel. Set
 * apart in another program they stay two.
 */
function joinedPairs(strips) {
	const channel = (strip) => +(/^output-(\d+)$/.exec(strip.id)?.[1] ?? 0);
	const rightOf = new Map(strips.filter((one) => channel(one) % 2 === 0).map((one) => [channel(one), one]));
	const alike = (left, right) =>
		left.controls.length === right.controls.length &&
		left.controls.every(
			(one, i) => one.what === right.controls[i].what && controlValue(one) === controlValue(right.controls[i]),
		);
	const joined = new Set();
	return strips.flatMap((strip) => {
		const right = channel(strip) % 2 === 1 && rightOf.get(channel(strip) + 1);
		if (joined.has(strip)) return [];
		if (!right || !alike(strip, right)) return [strip];
		joined.add(right);
		return [
			{ ...strip, pair: true, controls: strip.controls.map((one, i) => ({ ...one, twin: right.controls[i].id })) },
		];
	});
}

/** The strips' names: the device's own, or those of its sockets. */
function namedStrip(device, strip) {
	if (strip.name && !strip.pair && !/^\d+$/.test(strip.name)) return strip;
	const channel = +(/-(\d+)$/.exec(strip.id)?.[1] ?? 0);
	if (!channel) return { ...strip, name: strip.side === "output" ? "全体の音量" : "全体" };
	const name =
		strip.side === "output"
			? pairName((channel - 1) & ~1, device) + (strip.pair ? "" : channel % 2 ? " L" : " R")
			: inputName(device, channel - 1);
	return { ...strip, name };
}

const FACE_STATUS = {
	waiting: "つないでいます",
	missing: "まだつながっていません",
	asking: "許可を待っています",
	failed: "つなげませんでした",
};
const DESK_HELP = {
	ua: "UAD のソフトウェアが入っていて、Apollo がつながっていれば、設定なしで出ます。Console の画面は閉じていてもかまいません。",
	motu: "CueMix 5 の機種は、MOTU のソフトウェアが入っていれば設定なしで出ます。AVB の機種は、下にアドレスを入れてください。",
	focusrite: "Focusrite Control を開き、「Settings」でこのスタジオを許可してください。",
};

/** What a desk's line says of itself, for a person; anything else is shown as it is. */
const DESK_TROUBLE = [
	[/has a password/, "MOTU にパスワードがかかっています。CueMix 5 で外してください。"],
	[/not known yet: (.*)/, "この機種のミキサーには、まだ対応していません。"],
	[
		/only an address in the local network/,
		"家やスタジオの中のアドレス（192.168 や 10 で始まるもの）を入れてください。",
	],
	[/not a MOTU AVB interface/, "このアドレスは MOTU の AVB 機種ではないようです。"],
	[
		/took too long|answered \d|too large|can't be read|without an end|not a WebSocket/,
		"相手の返事を読み取れませんでした。機器のソフトウェアを開き直してください。",
	],
];
const troubleText = (words) => DESK_TROUBLE.find(([says]) => says.test(words))?.[1] ?? words;

function faceWaiting(desk) {
	const title = FACE_STATUS[face.status] ?? FACE_STATUS.waiting;
	const address = el("input", {
		type: "text",
		value: project.motu?.at ?? "",
		placeholder: "192.168.1.20",
		ariaLabel: "MOTU のアドレス",
	});
	address.onchange = () => {
		commit({ motu: { at: address.value.trim().slice(0, 100) } }, false);
		face.asked = "";
	};
	return el(
		"section",
		{ className: "panel grme" },
		...[
			el("h2", { textContent: `${DESK_NAMES[desk]}: ${title}` }),
			gearNote((face.words && troubleText(face.words)) || DESK_HELP[desk] || ""),
			...(desk === "motu" ? [gearRow("アドレス", address)] : []),
			desk !== "mac" &&
				el("button", {
					textContent: "本体の設定だけを使う",
					onclick: () => {
						face.desk = "mac";
						renderRouting();
					},
				}),
		].filter(Boolean),
	);
}

/**
 * These makers' mixers were built from published notes and other people's captures. A maker whose device was tried goes out
 * of here: until then nobody knows whether a fader's scale is right.
 */
const untriedNote = () =>
	el("p", {
		className: "gnote funtried",
		textContent: "このミキサーの操作は、まだ実機で確かめていません。小さな音にしてから、少しずつ動かしてください。",
	});

function faceMixer(device, desk) {
	if (desk === "mac" && face.status !== "on" && face.status !== "failed") return [];
	if (face.status !== "on") return [faceWaiting(desk)];
	const strips = (desk === "mac" ? joinedPairs(face.strips) : face.strips).map((strip) => namedStrip(device, strip));
	const settings = strips
		.filter(({ side }) => side === "device")
		.flatMap((strip) => strip.controls.map((one) => [strip, one]));
	const sides = Object.keys(FACE_SIDES).filter((side) => strips.some((strip) => strip.side === side));
	if (!sides.includes(face.side)) face.side = strips.length > 14 ? sides[0] : "";
	const shown = strips.filter(({ side }) => side !== "device" && (!face.side || side === face.side));
	const directly = desk === "mac" ? { ...FACE_SIDES, playback: "入口をそのまま聴く" } : FACE_SIDES;
	const bar = [
		...(sides.length > 1
			? [
					choiceButtons({
						className: "seg",
						options: [
							...(strips.length > 14 ? [] : [["", "すべて"]]),
							...sides.map((side) => [side, directly[side]]),
						],
						chosen: face.side,
						onPick: (side) => {
							face.side = side;
							renderRouting();
						},
					}),
				]
			: []),
		...(face.mixes.length > 1 && face.side !== "output"
			? [
					el("span", { className: "lb", textContent: "送り先" }),
					choiceButtons({
						className: "seg",
						options: face.mixes.map(({ id, name }) => [id, name]),
						chosen: face.mix,
						onPick: (mix) => {
							Object.assign(face, { mix, version: 0 });
							renderRouting();
						},
					}),
				]
			: []),
		...settings.map(([strip, control]) =>
			control.kind === "choice"
				? el(
						"label",
						{ className: "bar" },
						el("span", { className: "lb", textContent: CONTROL_WORDS[control.what] ?? control.name }),
						faceChoice(strip, control),
					)
				: control.kind === "switch"
					? faceSwitch(strip, control)
					: "",
		),
	].filter(Boolean);
	if (!shown.length)
		return [
			el(
				"section",
				{ className: "panel grme" },
				el("h2", { textContent: "音量とゲインは、本体のつまみで" }),
				gearNote(
					"この機種は、Mac から動かせる音量やゲインを出していません。鳴らすことと録ることは、左の端子でそのままできます。",
				),
			),
		];
	return [
		...(desk === "mac" ? [] : [untriedNote()]),
		...(bar.length ? [el("div", { className: "bar" }, ...bar)] : []),
		el("div", { className: "rrow tall" }, ...shown.map(faceStrip)),
	];
}

// MARK: the page

function interfaceEmpty() {
	const makers = [
		"RME",
		"Universal Audio",
		"MOTU",
		"Focusrite",
		"SSL",
		"Audient",
		"Steinberg",
		"YAMAHA",
		"PreSonus",
		"Apogee",
	];
	return el(
		"section",
		{ className: "panel grme" },
		el("h2", { textContent: "オーディオインターフェースをつないでください" }),
		gearNote(
			"USB か Thunderbolt でつなぐと、すぐここに出ます。Mac で音が出る機種なら、メーカーを問わず使えます。端子の名前、音量、マイクのゲインをまとめて見られます。",
		),
		el(
			"div",
			{ className: "bar fmakers" },
			...makers.map((name) => el("span", { className: "tag", textContent: name })),
		),
	);
}

function renderInterfaces() {
	face.drawn = faceSignature();
	const box = $("gvRme");
	const device = shownInterface();
	if (!pi.desk || !gearLine.now || gearLine.now.status !== "on") {
		box.replaceChildren(
			el("section", { className: "panel grme" }, gearNote(GEAR_STATUS[gearLine.now?.status ?? "off"])),
		);
		return;
	}
	if (!device) {
		box.replaceChildren(interfaceEmpty());
		return;
	}
	const there = plugged();
	const desks = desksOf(device);
	const desk = shownDesk(device);
	const head = el(
		"div",
		{ className: "bar fhead" },
		...(there.length > 1
			? [
					choiceButtons({
						className: "seg",
						label: "インターフェース",
						options: there.map(({ id, name }) => [id, name]),
						chosen: device.id,
						onPick: (id) => {
							face.chosen = id;
							renderRouting();
						},
					}),
				]
			: []),
		...(desks.length > 1
			? [
					el("span", { className: "lb", textContent: "ミキサー" }),
					choiceButtons({
						className: "seg",
						options: desks.map((one) => [one, DESK_NAMES[one]]),
						chosen: desk,
						onPick: (one) => {
							face.desk = one;
							renderRouting();
						},
					}),
				]
			: []),
	);
	const mixer = el("div", { className: "fmix" });
	if (desk === "rme") renderRme(mixer);
	else mixer.replaceChildren(...faceMixer(device, desk));
	const wasAt = box.querySelector(".fsockets")?.scrollTop ?? 0;
	const across = box.querySelector(".fmix .rrow")?.scrollLeft ?? 0;
	box.replaceChildren(
		...(head.children.length ? [head] : []),
		el("div", { className: "fface" }, socketsPanel(device), mixer),
	);
	box.querySelector(".fsockets").scrollTop = wasAt;
	const row = box.querySelector(".fmix .rrow");
	if (row) row.scrollLeft = across;
}

/** The snapshots, DIM and the rest of the page's bar are TotalMix's only while its mixer is shown. */
const showsTotalMix = () => {
	const device = gearView.view === "rme" && shownInterface();
	return !!device && shownDesk(device) === "rme";
};

function tickInterface() {
	const meter = $("faceIn");
	if (!meter) return;
	inputTest.level *= 0.96;
	meter.style.width = clamp(1 + (20 * Math.log10(inputTest.level + 1e-6)) / 54, 0, 1) * 100 + "%";
}
