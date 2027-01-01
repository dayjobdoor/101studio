// The sections for controllers, audio devices and headphones, on the page `routing-page.js` shows.

const micSettings = () => ({ device: "", channel: "all", ...(project.mic || {}) });
const inputTest = { level: 0, on: false };

function hearInputTest(samples) {
	let peak = 0;
	for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
	inputTest.level = Math.max(peak, inputTest.level * 0.8);
}

async function setInputTest(on) {
	if (on === inputTest.on) return;
	inputTest.on = on;
	inputTest.level = 0;
	if (on)
		try {
			await openMic(hearInputTest);
		} catch (error) {
			inputTest.on = false;
			showToast(error.message, true);
		}
	else closeMic(hearInputTest);
	drawGearPanel();
}

async function setMicInput(changes) {
	await commit({ mic: { ...micSettings(), ...changes } }, false);
	if (inputTest.on) {
		await setInputTest(false);
		await setInputTest(true);
	}
	drawGearPanel();
}

const gearNote = (words) => el("p", { className: "gnote", textContent: words });

function gearSection(title, ...parts) {
	return el("section", { className: "gsec" }, el("h3", { textContent: title }), ...parts);
}

function gearRow(label, ...parts) {
	return el("label", { className: "grow" }, el("span", { className: "lb", textContent: label }), ...parts);
}

function gearSelect(label, options, value, onPick) {
	const select = el(
		"select",
		{ ariaLabel: label, onchange: () => onPick(select.value) },
		...options.map(([key, words]) => el("option", { value: key, textContent: words })),
	);
	select.value = value;
	return gearRow(label, select);
}

const GEAR_STATUS = {
	off: "機器を調べています。",
	building: "初めて使う準備をしています。数秒で終わります。",
	missing: "Mac の開発ツールが必要です。ターミナルで xcode-select --install を実行し、開き直してください。",
	failed: `機器につなげませんでした。Mac にログインし直したあとは、${HOST_APP} を完全に終了して開き直してください。`,
};

function controllerSection() {
	const { now } = gearLine;
	if (!pi.desk) return gearSection("コントローラー", gearNote("Pi のプラグイン版だけで使えます。"));
	if (!now || now.status !== "on") return gearSection("コントローラー", gearNote(GEAR_STATUS[now?.status ?? "off"]));
	const rows = [...controllers.values()].map((controller) => {
		const lamp = el("i", { className: "glamp" });
		lamp.dataset.port = controller.name;
		return el(
			"div",
			{ className: "gdev" },
			lamp,
			el("b", { textContent: controller.name }),
			el("span", {
				className: "tag",
				textContent: controller.model ? "そのまま使えます" : "鍵盤、パッド、割り当て",
			}),
		);
	});
	if (!rows.length)
		return gearSection(
			"コントローラー",
			gearNote("USB か Bluetooth でつなぐと、ここに出ます。DDJ シリーズは設定なしで使えます。"),
		);
	const ddj = [...controllers.values()].find((controller) => controller.model);
	const { turning } = gearLine;
	const measure = ddj
		? [
				el("button", {
					textContent: turning ? "やめる" : "ジョグの1回転を合わせる",
					title: "スクラッチの動きが手の動きとずれるときに",
					onclick: () => {
						gearLine.turning = turning ? null : { steps: 0 };
						drawGearPanel();
					},
				}),
				...(turning ? [gearNote("ジョグの上に手を置き、ちょうど1回転させてから離してください。")] : []),
			]
		: [];
	return gearSection(
		"コントローラー",
		...rows,
		el("p", { id: "gearLast", className: "gnote" }),
		...measure,
		teachBox(),
	);
}

const teachChoice = { action: "play", deck: "A" };

function teachBox() {
	const action = el(
		"select",
		{
			ariaLabel: "覚えさせる操作",
			onchange: () => {
				teachChoice.action = action.value;
				drawGearPanel();
			},
		},
		...Object.entries(GEAR_ACTIONS).map(([key, { name }]) => el("option", { value: key, textContent: name })),
	);
	action.value = teachChoice.action;
	const needsDeck = GEAR_ACTIONS[teachChoice.action].deck;
	const decks = choiceButtons({
		className: "seg",
		options: ["A", "B"].map((id) => [id, id, `デッキ${id}`]),
		chosen: teachChoice.deck,
		onPick: (id) => {
			teachChoice.deck = id;
			drawGearPanel();
		},
	});
	decks.hidden = !needsDeck;
	const learning = !!gearLine.learning;
	const teach = el("button", {
		textContent: learning ? "やめる" : "覚えさせる",
		onclick: () => {
			gearLine.learning = learning
				? null
				: { action: teachChoice.action, deck: needsDeck ? teachChoice.deck : null };
			drawGearPanel();
		},
	});
	setPressed(teach, learning);
	const taught = [...controllers.values()].flatMap((controller) =>
		Object.entries(taughtMap(controller.name)).map(([key, [name, deck]]) =>
			el(
				"div",
				{ className: "gdev" },
				el("span", {
					className: "gname",
					textContent: `${GEAR_ACTIONS[name]?.name ?? name}${deck ? ` ${deck}` : ""}`,
				}),
				el("button", {
					className: "x",
					textContent: "×",
					ariaLabel: `${GEAR_ACTIONS[name]?.name ?? name} の割り当てを消す`,
					onclick: () => {
						const { [key]: _, ...rest } = taughtMap(controller.name);
						commit({ ["gearmap:" + controller.name]: Object.keys(rest).length ? rest : null }, false).then(
							drawGearPanel,
						);
					},
				}),
			),
		),
	);
	return el(
		"details",
		{
			className: "gteach",
			open: learning || gearPanelOpen.teach,
			ontoggle: (event) => (gearPanelOpen.teach = event.target.open),
		},
		el("summary", { textContent: "割り当てを変える" }),
		el("div", { className: "bar" }, action, decks, teach),
		gearNote(
			learning
				? "コントローラーのボタンを押すか、つまみを動かしてください。"
				: "操作を選んで「覚えさせる」を押します。",
		),
		...taught,
	);
}

const gearPanelOpen = { teach: false };

function audioSection() {
	const { now } = gearLine;
	const devices = now?.devices ?? [];
	if (!devices.length) return [];
	const outs = devices.filter((device) => device.outs);
	const ins = devices.filter((device) => device.ins);
	const output = outs.find((device) => device.id === now.output);
	const mic = micSettings();
	const input = ins.find((device) => device.name === mic.device);
	const order = (orders) =>
		callMac("gearDo", { orders }).catch((error) =>
			showToast("変えられませんでした。" + explainMacError(error.message), true),
		);
	const nameOf = (device, count) => (count > 2 ? `${device.name}（${count} チャンネル）` : device.name);
	return [
		gearSection(
			"音の出口",
			gearSelect(
				"出口",
				outs.map((device) => [device.id, nameOf(device, device.outs)]),
				now.output,
				(id) => order([{ do: "output", id }]),
			),
			...(output && output.rates.length > 1
				? [
						gearSelect(
							"サンプルレート",
							output.rates.map((rate) => [String(rate), rate / 1000 + " kHz"]),
							String(output.rate),
							(rate) => order([{ do: "rate", id: output.id, rate: +rate }]),
						),
					]
				: []),
			gearNote("Mac 全体の音の出口が変わります。"),
		),
		gearSection(
			"録音の入口",
			gearSelect(
				"入口",
				[["", "Mac の設定に合わせる"], ...ins.map((device) => [device.name, nameOf(device, device.ins)])],
				input ? mic.device : "",
				(device) => setMicInput({ device, channel: "all" }),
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
							(channel) => setMicInput({ channel: channel === "all" ? "all" : +channel }),
						),
					]
				: []),
			el(
				"div",
				{ className: "bar" },
				el("button", {
					textContent: inputTest.on ? "止める" : "音が来ているか見る",
					onclick: () => setInputTest(!inputTest.on),
				}),
				el("div", { className: "gmeter" }, el("i", { id: "gearIn" })),
			),
		),
	];
}

/** Which pair the speakers and which the headphones are on. */
function pairChoices(settings, channels) {
	const pairs = Array.from({ length: Math.floor(channels / 2) }, (_, i) => [String(i * 2), pairName(i * 2)]);
	const choose = (key, other) => (value) =>
		updatePhones({
			[key]: +value,
			// Both on one pair would mix them: the other one takes the pair that was left.
			...(settings[other] === +value ? { [other]: settings[key] } : {}),
		}).then(drawGearPanel);
	return [
		gearSelect("スピーカー", pairs, String(settings.main), choose("main", "cue")),
		gearSelect("ヘッドホン", pairs, String(settings.cue), choose("cue", "main")),
	];
}

function phonesSection() {
	const settings = phonesSettings();
	const { now } = gearLine;
	const channels = now?.devices.find((device) => device.id === now.output)?.outs ?? outputChannels();
	const modes = choiceButtons({
		options: [
			["off", "使わない"],
			["pair", "別の出口"],
			["split", "分配ケーブル"],
		],
		chosen: settings.mode,
		onPick: (mode) => updatePhones({ mode }).then(drawGearPanel).then(renderDj),
	});
	const knob = (key, label, format) =>
		fineKnob({
			l: label,
			min: 0,
			max: 1,
			st: 0.01,
			def: PHONES_DEFAULTS[key],
			f: format,
			raw: false,
			get: () => phonesSettings()[key],
			live: (value) => {
				gearView.sliding = true;
				applyPhones({ ...phonesSettings(), [key]: value });
			},
			set: (value) => {
				gearView.sliding = false;
				return updatePhones({ [key]: value });
			},
		});
	return gearSection(
		"ヘッドホンで次の曲を聴く",
		modes,
		gearNote(
			settings.mode === "off"
				? "つなぐ前の曲を、自分だけ先に聴けます。"
				: settings.mode === "split"
					? "左右に分けるケーブルを使います。左がスピーカー、右がヘッドホンです。どちらもモノラルになります。"
					: channels < 4
						? "今の出口は 2 チャンネルです。DDJ や、4つ以上の出口があるオーディオインターフェースを「音の出口」で選んでください。"
						: "スピーカーとヘッドホンを、別の出口に分けます。",
		),
		...(settings.mode === "pair" && channels >= 4 ? pairChoices(settings, channels) : []),
		...(settings.mode === "off"
			? []
			: [
					el(
						"div",
						{ className: "fk" },
						knob("mix", "CUE ↔ マスター", (value) =>
							value <= 0 ? "CUE だけ" : value >= 1 ? "マスターだけ" : percent(value),
						),
						knob("level", "音量", percent),
					),
					gearNote("聴きたいデッキは、DJ 画面のフェーダーの下のヘッドホンで選びます。"),
				]),
	);
}

// The knobs made for the page's sections, refreshed while it is shown.
let deviceKnobs = [];

const openGearPanel = () => openGearPage("devices");

function drawGearPanel() {
	$("gearB").classList.toggle("live", controllers.size > 0);
	if (currentPage !== "gear" || gearView.view !== "devices") return;
	const others = finePanel.knobs;
	finePanel.knobs = [];
	const [controllersPart, audio, phones] = [controllerSection(), audioSection(), phonesSection()];
	const records = recordsSection();
	deviceKnobs = finePanel.knobs;
	finePanel.knobs = others;
	redrawKeepingFocus($("gvDevices"), () =>
		$("gvDevices").replaceChildren(
			el("div", { className: "panel" }, controllersPart),
			...(audio.length ? [el("div", { className: "panel" }, ...audio)] : []),
			el("div", { className: "panel hot" }, phones),
			el("div", { className: "panel hot" }, records),
		),
	);
}

/** What only the devices' view shows ends with it: a control being taught, a turn being measured, the test of the input. */
function leaveDevicesView() {
	gearLine.learning = gearLine.turning = null;
	setInputTest(false);
}

function closeGearPage() {
	leaveDevicesView();
	stopAudition();
	stopMt40();
	stopMk();
	leaveLineIn();
}

function tickGearPanel() {
	for (const refresh of deviceKnobs) refresh();
	tickRecords();
	const { last } = gearLine;
	const fresh = last && performance.now() - last.at < 160;
	for (const lamp of document.querySelectorAll(".glamp"))
		lamp.classList.toggle("lit", !!fresh && lamp.dataset.port === last.name);
	const line = $("gearLast");
	if (line && last) {
		const controller = [...controllers.values()].find((one) => one.name === last.name);
		const mapped = taughtMap(last.name)[last.key] ?? controller?.map.get(last.key);
		const words = `${mapped ? `${GEAR_ACTIONS[mapped[0]]?.name}${mapped[1] ? ` ${mapped[1]}` : ""}` : "割り当てなし"}  ${last.key} = ${last.value}`;
		if (line.textContent !== words) line.textContent = words;
	}
	const meter = $("gearIn");
	if (meter) {
		inputTest.level *= 0.96;
		meter.style.width = clamp(1 + (20 * Math.log10(inputTest.level + 1e-6)) / 54, 0, 1) * 100 + "%";
	}
}
