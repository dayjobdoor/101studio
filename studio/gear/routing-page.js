// The page for devices and routing: the mixer in rows as TotalMix has it, sources above and outputs below. The faders above
// are the levels into the output chosen below, so every output is a mix of its own. The matrix shows all of them at once.

// `sliding`: a fader or a dial is held: the page is not drawn anew under the hand, and the level it tries out stays.
const gearView = { view: "mix", output: "main", saving: false, before: "dj", sliding: false };
const GEAR_VIEWS = ["mix", "matrix", "rme", "devices", "mt40", "mk", "speaker"];

// A fader let go where it was taken sends no `change`: the hand that leaves it ends the sliding too. After `change`, which
// would find its fader replaced.
for (const leaving of ["pointerup", "pointercancel", "blur"])
	addEventListener(leaving, () => {
		if (gearView.sliding)
			setTimeout(() => {
				gearView.sliding = false;
				renderRouting();
			});
	});

/**
 * A fader of a real amplifier or preamp follows the hand and never jumps to where it was pressed: a slip must not send the
 * loudest there is to somebody's ears. The keys go in small steps for the same reason.
 */
function moveCarefully(fader) {
	let from = null;
	fader.addEventListener("pointerdown", (event) => {
		if (fader.disabled || event.button) return;
		event.preventDefault();
		fader.focus();
		fader.setPointerCapture?.(event.pointerId);
		from = { y: event.clientY, value: +fader.value, height: Math.max(1, fader.offsetHeight) };
	});
	fader.addEventListener("pointermove", (event) => {
		if (!from) return;
		fader.value = clamp(from.value + (from.y - event.clientY) / from.height, 0, 1);
		fader.oninput();
	});
	const leave = () => {
		if (from) fader.onchange();
		from = null;
	};
	fader.addEventListener("pointerup", leave);
	fader.addEventListener("pointercancel", leave);
	fader.addEventListener("keydown", (event) => {
		if (["Home", "End", "PageUp", "PageDown"].includes(event.key)) event.preventDefault();
	});
}

/** One strip: name, pan, fader with its meter, level and buttons. A `fixed` one has no level to set: its fader stands still. */
function routeStrip({
	name,
	color,
	position,
	label,
	onSlide,
	onSet,
	onType,
	pan,
	onPan,
	meter,
	buttons,
	chosen,
	onChoose,
	fixed = false,
	onReset = () => onSet(dbToFader(0)),
	careful = false,
}) {
	const fader = el("input", {
		type: "range",
		className: "f v",
		min: 0,
		max: 1,
		step: 0.001,
		value: position,
		ariaLabel: `${name} の音量`,
		disabled: fixed,
	});
	const level = fixed
		? el("span", { className: "db", textContent: label(position) })
		: el("button", { className: "db", textContent: label(position), title: "押して dB を入力" });
	fader.oninput = () => {
		gearView.sliding = true;
		level.textContent = label(+fader.value);
		onSlide(+fader.value);
	};
	fader.onchange = () => {
		gearView.sliding = false;
		onSet(+fader.value);
	};
	if (careful) moveCarefully(fader);
	fader.ondblclick = () => fixed || onReset?.();
	if (!fixed)
		level.onclick = () =>
			openNumberInput(level, level.textContent, (text) => {
				const db = typedDb(text);
				if (Number.isFinite(db)) (onType ?? ((value) => onSet(dbToFader(value))))(db);
			});
	const lamp = el("span", { className: "led" }, el("i"));
	if (meter) lamp.dataset.meter = meter;
	const title = onChoose
		? el("button", { className: "rname", textContent: name, onclick: onChoose })
		: el("span", { className: "rname", textContent: name });
	if (onChoose) setPressed(title, chosen);
	const box = el("div", { className: "rstrip" + (chosen ? " chosen" : "") }, title);
	box.style.setProperty("--c", color);
	if (onPan) {
		const x = el("input", { type: "range", min: -1, max: 1, step: 0.02, value: pan, ariaLabel: `${name} のパン` });
		x.oninput = () => {
			gearView.sliding = true;
			onPan(+x.value, false);
		};
		x.onchange = () => {
			gearView.sliding = false;
			onPan(+x.value, true);
		};
		x.ondblclick = () => onPan(0, true);
		const dial = createKnob(x, "PAN", panName, 0);
		dial.style.setProperty("--k", "32px");
		box.append(dial);
	}
	box.append(
		el("div", { className: "fad" }, fader, ...(meter ? [lamp] : [])),
		level,
		el("div", { className: "bar rbtn" }, ...buttons),
	);
	return box;
}

/** The level a person typed, in dB: a number, or "−∞" ("-inf", "oo") for silence, as a silent level is shown. */
const typedDb = (text) => (/^[-−]?(∞|oo|inf)/i.test(text.trim()) ? SILENT_DB : parseNumber(text));
const panName = (pan) => (pan ? (pan < 0 ? "L " : "R ") + Math.round(Math.abs(pan) * 100) : "C");

function stripButton(text, title, on, onclick, color) {
	const button = el("button", { textContent: text, title, ariaLabel: title, onclick });
	if (color) button.style.setProperty("--c", color);
	setPressed(button, on);
	return button;
}

function sourceStrip([id, name, color]) {
	const settings = routeSettings();
	const { output } = gearView;
	const followsMain = output === "rec" && settings.recSame;
	const [db, pan] = sendOf(id, followsMain ? "main" : output, settings);
	const tryIt = (value, at) =>
		applyRouting({
			...settings,
			...(followsMain
				? recordingLikeMain(settings, id, value, at)
				: { sends: { ...settings.sends, [`${id}:${output}`]: [value, at] } }),
		});
	const done = () => renderRouting();
	return routeStrip({
		name,
		color,
		position: dbToFader(db),
		label: (position) => dbName(position <= 0 ? SILENT_DB : faderToDb(position)),
		onSlide: (position) => tryIt(faderToDb(position), pan),
		onSet: (position) => setSend(id, output, faderToDb(position), pan).then(done),
		onType: (value) => setSend(id, output, clamp(value, SILENT_DB, 6), pan).then(done),
		pan,
		onPan: (value, keep) => (keep ? setSend(id, output, db, value).then(done) : tryIt(db, value)),
		meter: "source:" + id,
		buttons: [
			stripButton(
				"M",
				`${name} を消す`,
				!!settings.mute[id],
				() => toggleSource("mute", id).then(done),
				"var(--rec)",
			),
			stripButton(
				"S",
				`${name} だけ聴く`,
				!!settings.solo[id],
				() => toggleSource("solo", id).then(done),
				"var(--cue)",
			),
			...(id === "mic"
				? [stripButton("ON", "入力を使う", !!routing.mic, () => useMicSource(!routing.mic), "var(--go)")]
				: []),
		],
	});
}

const OUTPUT_COLORS = { main: "#eef0f2", phones: "#5fd38a", rec: "#ff5648" };

function outputStrip([id, name]) {
	const settings = routeSettings();
	const muted = !!settings.outs[id]?.mute;
	const done = () => renderRouting();
	const mute = stripButton(
		"M",
		`${name} を消す`,
		muted,
		() => setOutput(id, { mute: !muted }).then(done),
		"var(--rec)",
	);
	const common = {
		name,
		color: OUTPUT_COLORS[id] ?? "#7db8ff",
		meter: "output:" + id,
		chosen: gearView.output === id,
		onChoose: () => {
			gearView.output = id;
			renderRouting();
		},
	};
	const inDb = (gain) => dbName(gain > 0.0006 ? 20 * Math.log10(gain) : SILENT_DB);
	if (id === "main") {
		const set = (value) => {
			masterKnobs[0].value = clamp(value, 0, 1);
			masterKnobs[0].oninput();
		};
		return routeStrip({
			...common,
			position: masterVolume,
			label: inDb,
			onSlide: set,
			onSet: (value) => {
				set(value);
				renderRouting();
			},
			onType: (db) => {
				set(10 ** (Math.min(0, db) / 20));
				renderRouting();
			},
			buttons: [mute],
		});
	}
	if (id === "phones") {
		const gainOf = (level) => level ** 2 * 1.5;
		return routeStrip({
			...common,
			position: phonesSettings().level,
			label: (level) => inDb(gainOf(level)),
			onSlide: (level) => applyPhones({ ...phonesSettings(), level }),
			onSet: (level) => updatePhones({ level }).then(done),
			onType: (db) => updatePhones({ level: clamp(Math.sqrt(10 ** (db / 20) / 1.5), 0, 1) }).then(done),
			buttons: [mute],
		});
	}
	if (id === "rec")
		return routeStrip({
			...common,
			position: dbToFader(0),
			label: () => (settings.recSame ? "スピーカーと同じ" : "別のミックス"),
			fixed: true,
			buttons: [
				stripButton("=", "スピーカーと同じミックスにする", settings.recSame, () =>
					updateRouting(
						settings.recSame ? recordingLikeMain(settings, "A", ...sendOf("A", "main")) : { recSame: true },
					).then(done),
				),
			],
		});
	return routeStrip({
		...common,
		position: dbToFader(settings.outs[id]?.level ?? 0),
		label: (position) => dbName(position <= 0 ? SILENT_DB : faderToDb(position)),
		onSlide: (position) =>
			applyRouting({
				...settings,
				outs: { ...settings.outs, [id]: { ...settings.outs[id], level: faderToDb(position) } },
			}),
		onSet: (position) => setOutput(id, { level: +faderToDb(position).toFixed(2) }).then(done),
		onType: (db) => setOutput(id, { level: clamp(db, SILENT_DB, 6) }).then(done),
		buttons: [mute],
	});
}

function renderRouteMixer() {
	const outputs = routeOutputsNow();
	if (!outputs.some(([id]) => id === gearView.output)) gearView.output = "main";
	const [, outputName] = outputs.find(([id]) => id === gearView.output);
	$("gvMix").replaceChildren(
		el("h3", { textContent: `音のもと → ${outputName}` }),
		el("div", { className: "rrow" }, ...ROUTE_SOURCES.map(sourceStrip)),
		el("h3", { textContent: "出口（名前を押すと、上のフェーダーがその出口のミックスになります）" }),
		el("div", { className: "rrow outs" }, ...outputs.map(outputStrip)),
	);
}

function renderRouteMatrix() {
	const settings = routeSettings();
	const outputs = routeOutputsNow();
	const head = el("tr", {}, el("th"), ...outputs.map(([, name]) => el("th", { textContent: name, scope: "col" })));
	const rows = ROUTE_SOURCES.map(([source, name, color]) => {
		const title = el("th", { textContent: name, scope: "row" });
		title.style.setProperty("--c", color);
		return el(
			"tr",
			{},
			title,
			...outputs.map(([output, outputName]) => {
				const followsMain = output === "rec" && settings.recSame;
				const [db] = sendOf(source, followsMain ? "main" : output, settings);
				const cell = el("button", {
					className: db > SILENT_DB ? "sent" : "",
					textContent: db > SILENT_DB ? dbName(db) : "",
					ariaLabel: `${name} から ${outputName} へ ${dbName(db)} dB`,
					title: "押すと入り切り。右クリックで dB を入力",
				});
				cell.style.setProperty("--c", color);
				cell.style.setProperty("--l", dbToFader(db));
				cell.onclick = () => setSend(source, output, db > SILENT_DB ? SILENT_DB : 0).then(renderRouting);
				cell.oncontextmenu = (event) => {
					event.preventDefault();
					openNumberInput(cell, dbName(db), (text) => {
						const value = typedDb(text);
						if (Number.isFinite(value)) setSend(source, output, clamp(value, SILENT_DB, 6)).then(renderRouting);
					});
				};
				return el("td", {}, cell);
			}),
		);
	});
	$("gvMatrix").replaceChildren(
		el("table", {}, el("thead", {}, head), el("tbody", {}, ...rows)),
		el("p", {
			className: "gnote",
			textContent: "左が音のもと、上が出口です。押すと 0 dB で送り、もう一度押すと止めます。",
		}),
	);
}

function renderSnapshots() {
	const rme = showsTotalMix();
	$("gvSnaps").replaceChildren(
		...Array.from({ length: 8 }, (_, i) => {
			const number = i + 1;
			const saved = project.routesnaps?.[number];
			const button = el("button", {
				textContent: number,
				ariaLabel: `スナップショット ${number}`,
				title: rme
					? `TotalMix FX のスナップショット ${number} を呼び出す`
					: saved
						? `${saved.name} を呼び出す`
						: "まだ空です。「残す」を押してから番号を押すと、今のミックスを残せます",
				onclick: async () => {
					if (rme) return recallRmeSnapshot(number);
					if (gearView.saving) {
						const name = await confirmDialog(
							"スナップショットの名前",
							"残す",
							saved?.name ?? `ミックス ${number}`,
						);
						gearView.saving = false;
						if (name !== false) {
							await saveRouteSnapshot(number, name.trim().slice(0, 40) || `ミックス ${number}`);
							showToast(`今のミックスを ${number} 番に残しました。`);
						}
						renderRouting();
					} else if (!(await recallRouteSnapshot(number)))
						showToast("まだ空です。「残す」を押してから番号を押してください。");
				},
			});
			button.classList.toggle("empty", !rme && !saved);
			return button;
		}),
	);
	$("gvKeep").hidden = rme;
	setPressed($("gvKeep"), gearView.saving);
}

// Every change draws the page anew: a hand on the keys must find its fader or button again to go on.
function renderRouting() {
	if (currentPage !== "gear" || gearView.sliding) return;
	redrawKeepingFocus($("v-gear"), drawRoutingPage);
}

// What the routing's pages show of the project, as it was heard and drawn last.
let routingFollowed = "";

/** Lets a change of the routing that the page did not make itself (an undo, another window, an agent) be heard and seen. */
function followRouting() {
	const kept = JSON.stringify([project.routing, project.routesnaps, project.phones]);
	if (kept === routingFollowed) return;
	routingFollowed = kept;
	applyKeptRouting();
	renderRouting();
}

function drawRoutingPage() {
	for (const button of document.querySelectorAll("[data-gv]")) setPressed(button, button.dataset.gv === gearView.view);
	const rme = showsTotalMix();
	for (const view of GEAR_VIEWS) $("gv" + view[0].toUpperCase() + view.slice(1)).hidden = view !== gearView.view;
	$("gvRoom").hidden =
		["devices", "speaker", "mt40", "mk"].includes(gearView.view) || (gearView.view === "rme" && !rme);
	if (gearView.view !== "speaker") stopAudition();
	if (gearView.view !== "mt40") stopMt40();
	if (gearView.view !== "mk") stopMk();
	if (!["mt40", "mk"].includes(gearView.view)) leaveLineIn();
	if (gearView.view !== "devices" && gearView.view !== "rme") leaveDevicesView();
	renderSnapshots();
	setPressed($("gvDim"), rme ? rmeValue("/1/mainDim") : routing.dim);
	setPressed($("gvMono"), rme ? rmeValue("/1/mainMono") : routing.mono);
	setPressed($("gvTalk"), rme ? rmeValue("/1/mainTalkback") : routing.talking);
	if (gearView.view === "mix") renderRouteMixer();
	else if (gearView.view === "matrix") renderRouteMatrix();
	else if (gearView.view === "rme") renderInterfaces();
	else if (gearView.view === "speaker") renderSpeaker();
	else if (gearView.view === "mt40") renderMt40();
	else if (gearView.view === "mk") renderMk();
	else drawGearPanel();
}

function drawRouting() {
	if (gearView.view === "speaker") return;
	if (gearView.view === "mt40") {
		tickMt40();
		return;
	}
	if (gearView.view === "mk") {
		tickMk();
		return;
	}
	if (gearView.view === "devices") {
		tickGearPanel();
		return;
	}
	if (gearView.view === "rme") tickInterface();
	for (const lamp of document.querySelectorAll("#v-gear [data-meter]")) {
		const [kind, id] = lamp.dataset.meter.split(":");
		let level = 0;
		if (kind === "rme") level = rmeLevel(+id);
		else if (kind === "face") level = dbToGain(face.values.get(id) ?? SILENT_DB);
		else if (audioCtx && routing.sources) {
			const meter =
				kind === "source"
					? routing.sources[id].meter
					: id === "main" || id === "rec"
						? masterAnalyser
						: id === "phones"
							? phonesBus.meter
							: routing.outputs.get(id)?.meter;
			if (meter) level = analyserPeak(meter);
		}
		setMeter(lamp.firstElementChild, level);
	}
}

function openGearPage(view) {
	if (view) gearView.view = view;
	if (currentPage !== "gear") gearView.before = currentPage;
	showPage("gear");
}

for (const button of document.querySelectorAll("[data-gv]"))
	button.onclick = () => {
		gearView.view = button.dataset.gv;
		renderRouting();
	};
$("gearB").onclick = () => (currentPage === "gear" ? showPage(gearView.before) : openGearPage());
$("speakerB").onclick = () => openGearPage("speaker");
$("gvKeep").onclick = () => {
	gearView.saving = !gearView.saving;
	renderRouting();
};
$("gvDim").onclick = () => {
	if (showsTotalMix()) return sendRme([["/1/mainDim", 1]]);
	routing.dim = !routing.dim;
	applyRouting();
	renderRouting();
};
$("gvMono").onclick = () => {
	if (showsTotalMix()) return sendRme([["/1/mainMono", 1]]);
	routing.mono = !routing.mono;
	applyRouting();
	renderRouting();
};
bindHold(
	$("gvTalk"),
	() => (showsTotalMix() ? sendRme([["/1/mainTalkback", 1]]) : talk(true)),
	() => (showsTotalMix() ? sendRme([["/1/mainTalkback", 1]]) : talk(false)),
);
