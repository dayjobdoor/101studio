// Turntables and CD players work the decks through control records (DVS). The Mac's side reads the record on an input of an
// audio interface (`mac/gear/gear.swift`); here its movement becomes the deck's.
//
// `project.records` {on, device: its name, A, B: the first channel of the deck's pair or null}

const STILL_RECORD = { mode: "stop", speed: 0, steady: 0, still: 1, off: 0 };
const recordLine = { sent: "", decks: { A: null, B: null } };

const recordSettings = () => {
	const saved = project.records || {};
	const inputs = (gearLine.now?.devices ?? []).filter((device) => device.ins >= 2);
	const device = saved.device
		? inputs.find((one) => one.name === saved.device)
		: (inputs.find((one) => socketsOf(one).records) ?? inputs.find((one) => /SL ?\d/i.test(one.name)) ?? inputs[0]);
	const [A, B] = socketsOf(device).records ?? [0, 2];
	return { on: false, A, B, ...saved, device: saved.device ?? device?.name };
};
const recordDevice = () =>
	gearLine.now?.devices.find((device) => device.name === recordSettings().device && device.ins >= 2);

/** Tells the Mac's side what to read, when that is not what it reads already. */
function applyRecords() {
	const settings = recordSettings();
	const device = recordDevice();
	const isOn = settings.on && gearLine.now?.status === "on" && !!device;
	const decks = isOn
		? ["A", "B"].flatMap((deck) =>
				settings[deck] != null && settings[deck] + 1 < device.ins ? [{ deck, first: settings[deck] }] : [],
			)
		: [];
	// The Mac's side reads at the rate the interface had when it began: at another rate it begins anew.
	const wanted = JSON.stringify([device?.id, decks, device?.rate]);
	if (wanted === recordLine.sent || (!decks.length && !recordLine.sent)) return;
	recordLine.sent = decks.length ? wanted : "";
	for (const id of ["A", "B"]) {
		const follows = decks.some((one) => one.deck === id);
		if (!follows) letGoOfRecord(deckById(id));
		recordLine.decks[id] = follows ? { ...STILL_RECORD, at: null, seen: null } : null;
	}
	sendMidi([{ do: "records", id: device?.id ?? "", decks }]);
}

const updateRecords = (changes) =>
	commit({ records: { ...(project.records || {}), ...changes } }, false).then(() => {
		applyRecords();
		drawGearPanel();
	});

function letGoOfRecord(deck) {
	if (!recordLine.decks[deck.id]) return;
	recordLine.decks[deck.id] = null;
	if (deck.scr) deck.drop();
}

/** The deck was put elsewhere by a cue or a click: the record goes on from there. */
function recordGoesOnFrom(deck, position) {
	const record = recordLine.decks[deck.id];
	if (!record) return;
	record.at = position;
	if (deck.scr) deck.scr.cur = deck.scr.to = position;
}

/** A new song is on the deck: a turning record starts it from its start, wherever the needle is. */
function recordStartsOver(deck) {
	const record = recordLine.decks[deck.id];
	if (record) recordLine.decks[deck.id] = { ...record, ...STILL_RECORD, at: null };
}

function moveByRecord(moved) {
	const deck = deckById(moved.deck);
	const was = recordLine.decks[deck.id];
	if (!was) return;
	const record = { ...was, ...followRecord(was, moved), seen: moved };
	recordLine.decks[deck.id] = record;
	if (!deck.buffer) return;
	record.at ??= deck.pos();
	const speed = moved.level > NEEDLE_LEVEL ? moved.speed : 0;
	record.at += speed * moved.over;
	if (deck.loop && record.mode === "play") record.at = deck.pos();
	// The report tells of a moment ago; the record has moved on since.
	const late = clamp((Date.now() - moved.at) / 1000, 0, 0.25);
	const at = clamp(record.at + late * speed, 0, deck.dur - 0.02);
	if (record.mode === "play") {
		const apart = at - deck.pos();
		// Set down, or gone too far apart to be caught up unheard.
		if (was.mode !== "play" || !deck.playing || Math.abs(apart) > 0.15) {
			deck.putDown(at);
			deck.glide((record.speed - 1) * 100);
		} else deck.glide((record.speed - 1 + clamp(apart * 0.8, -0.02, 0.02)) * 100);
		return;
	}
	if (!deck.scr) {
		if (record.mode === "stop" && !deck.playing) return;
		deck.grab();
	}
	deck.scr.was = false;
	deck.scr.to = at;
	deck.scr.speed = record.mode === "stop" ? 0 : speed;
	needsRedraw = true;
}

// The Mac's program may have been started anew, and an interface may come and go.
setInterval(() => {
	if (gearLine.now?.status !== "on") recordLine.sent = "";
	applyRecords();
}, 1500);

function recordQuality(record) {
	const { seen } = record ?? {};
	if (!seen) return "信号を待っています";
	if (seen.level <= NEEDLE_LEVEL) return "針が上がっているか、音が来ていません";
	return `${(record.speed * (100 / 3)).toFixed(1)} 回転`;
}

function recordsSection() {
	const inputs = (gearLine.now?.devices ?? []).filter((device) => device.ins >= 2);
	const settings = recordSettings();
	const choice = (options, value, onPick) => choiceButtons({ options, chosen: value, onPick });
	if (!inputs.length)
		return gearSection(
			"レコードで操作（DVS）",
			gearNote(
				"ターンテーブルをつないだオーディオインターフェースがあると、コントロールバイナルでデッキを動かせます。",
			),
		);
	const device = recordDevice() ?? inputs[0];
	const pairs = [
		["", "使わない"],
		...Array.from({ length: Math.floor(device.ins / 2) }, (_, i) => [String(i * 2), inputPairName(device, i * 2)]),
	];
	return gearSection(
		"レコードで操作（DVS）",
		choice(
			[
				[false, "切"],
				[true, "入"],
			],
			settings.on,
			(on) => updateRecords({ on, device: device.name, A: settings.A, B: settings.B }),
		),
		...(settings.on
			? [
					gearSelect(
						"つないだ機器",
						inputs.map((one) => [one.name, one.name]),
						device.name,
						(name) => updateRecords({ device: name, A: undefined, B: undefined }),
					),
					...["A", "B"].flatMap((id) => [
						gearSelect(
							`デッキ ${id}`,
							pairs,
							settings[id] != null && settings[id] + 1 < device.ins ? String(settings[id]) : "",
							(first) => updateRecords({ [id]: first === "" ? null : +first }),
						),
						Object.assign(gearNote(""), { id: "record" + id }),
					]),
				]
			: []),
		gearNote(
			`1 kHz の音が入ったコントロールバイナルと CD（Serato など）で、盤の動きに合わせます。針を置いた場所は読みません。ターンテーブルは、フォノイコライザーを通して入力につなぎます。音が来ないときは、Mac の「プライバシーとセキュリティ」→「マイク」で ${LISTENING_APP} をオンにしてください。`,
		),
	);
}

function tickRecords() {
	for (const id of ["A", "B"]) {
		const line = $("record" + id);
		if (!line) continue;
		const words = recordLine.decks[id] ? recordQuality(recordLine.decks[id]) : "";
		if (line.textContent !== words) line.textContent = words;
	}
}
