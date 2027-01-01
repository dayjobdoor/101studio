// The loudspeaker designer's page: the design's name and its copies, the four steps, the controls of one step beside its
// graph and drawings.

const SPEAKER_STEPS = { units: "ユニット", box: "キャビネット", net: "ネットワーク", done: "結果" };
const BOX_PARTS = { sound: "鳴り方", measures: "寸法", boards: "板取り" };

let speakerGraph = null;
let speakerCabinet = null;

function showSpeakerStep(step) {
	speaker.step = step;
	renderSpeaker();
	$("gvSpeaker").scrollTop = 0;
	$("spkControls").scrollTop = $("spkStage").scrollTop = 0;
}

/** Builds the page for the design in hand. */
function renderSpeaker() {
	readDesign();
	if (currentPage !== "gear" || gearView.view !== "speaker") return;
	speakerGraph ??= createSpeakerGraph();
	speakerCabinet ??= createCabinetView();
	speaker.live = [];
	const focused = document.activeElement?.closest?.("#gvSpeaker [data-spk]")?.dataset.spk;
	const { step, part } = speaker;
	$("spkHead").replaceChildren(...speakerHead());
	$("spkSteps").replaceChildren(...Object.entries(SPEAKER_STEPS).map(stepButton));
	$("spkControls").replaceChildren(...speakerControls());
	$("spkStage").replaceChildren(...speakerStage());
	$("gvSpeaker").dataset.step = step === "box" ? `box-${part}` : step;
	if (focused)
		[...document.querySelectorAll("#gvSpeaker [data-spk]")]
			.find((one) => one.dataset.spk === focused)
			?.focus({ preventScroll: true });
	refreshSpeaker(false);
	// On a narrow page the views' tabs may be scrolled away.
	const tab = document.querySelector('[data-gv="speaker"]');
	tab.parentElement.scrollLeft = tab.offsetLeft;
}

/** The controls of the step one is at. Without a unit there is nothing to measure or to divide yet. */
function speakerControls() {
	const { step, part, result } = speaker;
	if (step === "units") return unitsPanel();
	if (step === "box") return [boxTabs(), ...partOfBox(part, !!result)];
	if (step === "net") return result ? networkPanel() : [];
	return resultsPanel();
}
function partOfBox(part, known) {
	if (part === "sound") return soundOfBox();
	if (!known) return [];
	return part === "measures" ? measuresOfBox() : boardsOfBox();
}

/** Shows the design again after a change, without building anything anew. */
function refreshSpeaker(texts = true) {
	if (currentPage !== "gear" || gearView.view !== "speaker") return;
	if (texts) for (const update of speaker.live) update();
	speakerGraph.refresh();
	if (speakerCabinet.canvas.isConnected) speakerCabinet.draw();
	followAudition();
}

function speakerHead() {
	const saved = savedDesigns();
	const pick = el(
		"select",
		{ id: "spkPick", ariaLabel: "設計を選ぶ" },
		...(speaker.id ? [] : [el("option", { value: "", textContent: `${speaker.design.name}（例）` })]),
		...saved.map(({ id, design }) => el("option", { value: id, textContent: plainName(design.name) || "1" })),
		el(
			"optgroup",
			{ label: "新しく作る" },
			...Object.entries(EXAMPLE_DESIGNS).map(([kind, [name]]) =>
				el("option", { value: `+${kind}`, textContent: name }),
			),
		),
	);
	pick.value = speaker.id ?? "";
	pick.onchange = () => {
		if (pick.value[0] === "+") openDesign(null, pick.value.slice(1));
		else openDesign(pick.value);
	};
	const rename = async () => {
		const name = await confirmDialog("設計の名前", "決める", speaker.design.name);
		if (name !== false && name.trim())
			setDesign((design) => {
				design.name = name.trim();
			});
	};
	const icon = (name, title, onclick, disabled = false) => {
		const button = el("button", { className: "spkic", title, ariaLabel: title, onclick, disabled }, createIcon(name));
		button.dataset.spk = `head-${name}`;
		return button;
	};
	return [
		pick,
		icon("plus", "新しい設計", openNewDesign),
		icon("dup", "この設計を複製する", duplicateDesign),
		el("button", { textContent: "名前", title: "設計の名前を変える", onclick: rename }),
		icon("del", "この設計を消す", removeDesign, !speaker.id),
		el("span", { className: "push" }),
		spkWatts(),
	];
}
/** The watts everything is shown for. */
function spkWatts() {
	const box = spkSlider({
		key: "watts",
		label: "入れる電力",
		min: 1,
		max: 2000,
		log: true,
		digits: 2,
		format: wattText,
		get: (one) => one.net.watts,
		put: (one, value) => (one.net.watts = value),
	});
	box.classList.add("spkwatts");
	box.title = "アンプから入れる電力。音圧、コーンの動き、ポートの風速がこれで決まります";
	return box;
}

/** A choice of examples, with what each is for. */
function openNewDesign() {
	const dialog = el(
		"dialog",
		{ id: "spkNew", ariaLabel: "新しい設計" },
		el("h2", { textContent: "新しい設計" }),
		el("p", { className: "spknote", textContent: "近いものから始めて、ユニットと箱を自分のものに替えてください。" }),
		el(
			"div",
			{ className: "spkstart" },
			...Object.entries(EXAMPLE_DESIGNS).map(([kind, [name, hint, design]]) =>
				el(
					"button",
					{
						onclick: () => {
							dialog.close();
							openDesign(null, kind);
						},
					},
					boxPicture(design.box.type),
					el("span", {}, el("b", { textContent: name }), el("small", { textContent: hint })),
				),
			),
		),
		...knownStart(() => dialog.close()),
		...nagaokaStart(() => dialog.close()),
		el(
			"div",
			{ className: "bar" },
			el("span", { className: "push" }),
			el("button", { textContent: "閉じる", onclick: () => dialog.close() }),
		),
	);
	dialog.onclose = () => dialog.remove();
	document.querySelector("main").append(dialog);
	dialog.showModal();
}

/** What each step has come to, in a few words. */
function stepSummary(step) {
	const { design, result, figures, notes } = speaker;
	if (!result) return "ユニットを入れてください";
	if (step === "units")
		return result.ways
			.map(({ way, unit }) => `${unit.name.replace(/^(例|Example): /, "")}${way.count > 1 ? ` ×${way.count}` : ""}`)
			.join(" + ");
	if (step === "box") {
		const tuned = ["vented", "passive", "bandpass"].includes(design.box.type) ? ` · ${hzText(result.box.fb)}` : "";
		return `${literText(result.cabinet.liters)}${tuned}`;
	}
	if (step === "net")
		return design.cross.length ? design.cross.map((cross) => hzText(cross.f)).join(" / ") : "1 ウェイ";
	const bad = notes.filter(({ kind }) => kind !== "good").length;
	return `${figures.whole.f3 ? `${hzText(figures.whole.f3)}〜` : ""}${bad ? ` · 確認 ${bad}` : ""}`;
}
function stepButton([step, name], i) {
	const button = el(
		"button",
		{ onclick: () => showSpeakerStep(step) },
		el("i", { textContent: i + 1 }),
		el(
			"span",
			{},
			el("b", { textContent: name }),
			spkText("small", "", () => stepSummary(step)),
		),
	);
	button.dataset.spk = `step-${step}`;
	setPressed(button, speaker.step === step);
	spkLive(() => {
		const kinds = speaker.notes.filter((note) => note.step === step && note.kind !== "good").map(({ kind }) => kind);
		button.dataset.note = kinds.includes("bad") ? "bad" : kinds.length ? "care" : "";
	});
	return button;
}
const boxTabs = () =>
	choiceButtons({
		label: "キャビネット",
		options: Object.entries(BOX_PARTS),
		chosen: speaker.part,
		onPick: (part) => {
			speaker.part = part;
			renderSpeaker();
		},
		each: (button, part) => {
			button.dataset.spk = `part-${part}`;
		},
	});

// MARK: the stage

function speakerStage() {
	const { step, part, result } = speaker;
	if (!result)
		return [
			el("div", { className: "panel spkempty", textContent: "ユニットを1つ入れると、ここに計算の結果が出ます。" }),
		];
	if (step === "box" && part === "measures")
		return [sectionPanel(), cabinetPanel(), result.box.fold ? ductsPanel() : wavesPanel()];
	if (step === "box" && part === "boards") return [sheetsPanel()];
	const extra =
		step === "box"
			? [sectionPanel(), cabinetPanel()]
			: step === "net" && result.ways.some((way) => way.elements.length)
				? [circuitPanel()]
				: step === "done"
					? [
							checksPanel(),
							el(
								"div",
								{ className: "panel" },
								el("h3", { textContent: "買うもの（1台分）" }),
								el("div", { className: "spkscroll" }, partsTable()),
							),
							drivePanel(),
							...(speaker.design.net.matrix ? [matrixPanel()] : []),
							powerPanel(),
						]
					: [];
	return [graphPanel(), figuresPanel(), ...extra];
}

function graphPanel() {
	const views = el(
		"div",
		{ className: "spkviews", role: "group", ariaLabel: "グラフの種類" },
		...Object.entries(SPEAKER_VIEWS)
			.filter(([view]) => view !== "speed" || speaker.result.port)
			.map(([view, name]) => {
				const button = el("button", {
					textContent: name,
					title: VIEW_HINTS[view],
					onclick: () => showSpeakerView(view),
				});
				button.dataset.spk = `view-${view}`;
				button.dataset.view = view;
				return button;
			}),
	);
	const zoom = el(
		"div",
		{ className: "seg spkzoom", role: "group", ariaLabel: "見る範囲" },
		...[false, true].map((low) => {
			const button = el("button", {
				textContent: low ? "低音だけ" : "全帯域",
				onclick: () => {
					speaker.low = low;
					refreshSpeaker();
				},
			});
			button.dataset.spk = `low-${low}`;
			return button;
		}),
	);
	const keep = el("button", {
		title: "いまの線を残して、変えたあととくらべる",
		onclick: () => {
			speaker.keptDesign = speaker.keptDesign ? null : deepCopy(speaker.design);
			refreshSpeaker();
		},
	});
	const legend = el("div", { className: "spklegend" });
	const hint = el("p", { className: "spknote" });
	if (speaker.view === "speed" && !speaker.result.port) speaker.view = "level";
	spkLive(() => {
		for (const button of views.children) setPressed(button, button.dataset.view === speaker.view);
		for (const [i, button] of [...zoom.children].entries()) setPressed(button, !!i === speaker.low);
		setPressed(keep, !!speaker.keptDesign);
		keep.textContent = speaker.keptDesign ? "残した線を消す" : "線を残す";
		hint.textContent = `${VIEW_HINTS[speaker.view]}。`;
		speakerGraph.refresh();
		const { lines } = speakerGraph.contents;
		legend.hidden = lines.length < 2;
		legend.replaceChildren(
			...lines.map(({ name, color, dash }) => {
				const chip = el("span", { className: dash ? "dash" : "" }, el("i"), name);
				chip.style.setProperty("--c", color);
				return chip;
			}),
		);
	});
	const others = savedDesigns().filter(({ id }) => id !== speaker.id);
	const compare = others.length
		? el(
				"div",
				{ className: "spkcmp" },
				el("span", { className: "lb", textContent: "重ねる" }),
				...others.map(({ id, design }) => {
					const button = el("button", {
						textContent: plainName(design.name) || "1",
						onclick: () => {
							speaker.shown.has(id) ? speaker.shown.delete(id) : speaker.shown.add(id);
							setPressed(button, speaker.shown.has(id));
							refreshSpeaker();
						},
					});
					button.dataset.spk = `cmp-${id}`;
					setPressed(button, speaker.shown.has(id));
					return button;
				}),
			)
		: null;
	return el(
		"div",
		{ className: "panel spkgraph" },
		views,
		speakerGraph.canvas,
		speakerGraph.read,
		el("div", { className: "spkunder" }, legend, hint, zoom, keep),
		...(compare ? [compare] : []),
	);
}
function showSpeakerView(view) {
	speaker.view = view;
	refreshSpeaker();
}

/** The figures a design is judged by; each opens the graph it is read from. */
function figuresPanel() {
	const pick = () => speaker.figures[speakerWhole() ? "whole" : "alone"];
	const tile = (name, view, value, note, state) => {
		const button = el(
			"button",
			{ onclick: () => showSpeakerView(view), title: VIEW_HINTS[view] },
			el("small", { textContent: name }),
			spkText("b", "", value),
			spkText("span", "", note),
		);
		button.dataset.spk = `fig-${name}`;
		spkLive(() => {
			button.dataset.note = state?.() ?? "";
		});
		return button;
	};
	const { port, motor } = speaker.result;
	const limit = () => (speaker.result.motor?.xmax ?? 0) * 1000;
	return el(
		"div",
		{ className: "spktiles" },
		tile(
			"低音の限界",
			"level",
			() => hzText(pick().f3),
			() => (pick().f10 ? `−3 dB。−10 dB は ${hzText(pick().f10)}` : "−3 dB"),
		),
		tile(
			"能率",
			"level",
			() => `${pick().sensitivity.toFixed(1)} dB`,
			() => "2.83 V、1 m",
		),
		tile(
			"最大音圧",
			"most",
			() => {
				const { levels } = loudest(speaker.result, speakerWhole());
				const from = pick().f3 ?? 30;
				const some = levels.filter(
					(level, i) => level !== null && SPEAKER_FREQS[i] >= from * 1.1 && SPEAKER_FREQS[i] <= from * 4,
				);
				return some.length ? `${Math.round(Math.min(...some))} dB` : "–";
			},
			() => "低音で、1 m。続けて出せる大きさ",
		),
		...(motor
			? [
					tile(
						"コーンの動き",
						"travel",
						() => `${pick().travel.mm.toFixed(1)} mm`,
						() =>
							limit()
								? `${hzText(pick().travel.f)}。Xmax は ${+limit().toFixed(1)} mm`
								: hzText(pick().travel.f),
						() => (limit() && pick().travel.mm > limit() ? "care" : ""),
					),
				]
			: []),
		...(speaker.figures.whole.passive
			? [
					tile(
						"パッシブの動き",
						"travel",
						() => `${pick().passive.mm.toFixed(1)} mm`,
						() => `${hzText(pick().passive.f)}。Xmax は ${+speaker.design.box.pr.xmax.toFixed(1)} mm`,
						() => (pick().passive.mm > speaker.design.box.pr.xmax ? "care" : ""),
					),
				]
			: []),
		...(port
			? [
					tile(
						"ポートの風速",
						"speed",
						() => `${pick().speed.v.toFixed(0)} m/s`,
						() =>
							pick().speed.v > PORT_SPEED
								? `目安の ${PORT_SPEED} m/s より速い`
								: `目安は ${PORT_SPEED} m/s まで`,
						() => (pick().speed.v > PORT_SPEED * 2 ? "bad" : pick().speed.v > PORT_SPEED ? "care" : ""),
					),
				]
			: []),
		tile(
			"最低インピーダンス",
			"ohms",
			() => ohmText((pick().lowest ?? speaker.figures.alone.lowest).ohms),
			() => hzText((pick().lowest ?? speaker.figures.alone.lowest).f),
			() => ((pick().lowest ?? speaker.figures.alone.lowest).ohms < speaker.design.net.amp * 0.8 ? "bad" : ""),
		),
	);
}

function cabinetPanel() {
	const apart = el("input", {
		type: "range",
		min: 0,
		max: 1,
		step: 0.01,
		value: cabinetView.apart,
		ariaLabel: "箱をばらして見る",
	});
	apart.style.setProperty("--p", `${cabinetView.apart * 100}%`);
	apart.oninput = () => {
		cabinetView.apart = +apart.value;
		apart.style.setProperty("--p", `${apart.value * 100}%`);
		speakerCabinet.draw();
	};
	return el(
		"div",
		{ className: "panel spkbox" },
		speakerCabinet.canvas,
		el(
			"div",
			{ className: "spkunder" },
			el("label", { className: "spkapart" }, el("span", { textContent: "ばらす" }), apart),
			el("span", { className: "spknote", textContent: "ドラッグで回せます。外側の寸法 (mm)" }),
		),
	);
}

/** The standing waves between the walls: marks over the frequencies, those that fall together in red. */
function wavesPanel() {
	const strip = el("div", { className: "spkwaves", role: "img" });
	const words = el("p", { className: "spknote" });
	const SIDES = ["幅", "高さ", "奥行き"];
	const DEPTHS = { front: "前の部屋の奥行き", back: "後ろの部屋の奥行き" };
	const sideOf = ({ n, room }) => DEPTHS[room] ?? SIDES[n.findIndex(Boolean)];
	spkLive(() => {
		const { modes } = speaker.result.cabinet;
		const axial = modes.filter((mode) => mode.axial);
		strip.replaceChildren(
			...modes.map((mode) => {
				const mark = el("i", {
					className: mode.near ? "near" : mode.axial ? "axial" : "",
					title: `${hzText(mode.f)}${mode.axial ? ` ${sideOf(mode)}` : ""}`,
				});
				mark.style.left = `${(mode.f / 1000) * 100}%`;
				return mark;
			}),
			...[0, 250, 500, 750, 1000].map((f) => {
				const label = el("span", { textContent: f ? hzText(f) : "0" });
				label.style.left = `${f / 10}%`;
				return label;
			}),
		);
		const near = axial.filter((mode) => mode.near);
		const first = axial.slice(0, 3).map((mode) => `${sideOf(mode)} ${hzText(mode.f)}`);
		strip.ariaLabel = `箱の中の定在波。低い方から ${first.join("、")}`;
		words.textContent = near.length
			? `向かい合う板のあいだの響き（${first.join("、")}）のうち、赤い ${near.length} 本が重なっています。比を変えると分けられます。`
			: `向かい合う板のあいだの響きは、低い方から ${first.join("、")}。重ならずに散っています。`;
	});
	return el(
		"div",
		{ className: "panel" },
		el("h3", { textContent: "箱の中の響き（定在波）" }),
		strip,
		words,
		placeSwitch(),
		spkText("p", "spknote", () => {
			const corner = baffleCorner(speaker.result.cabinet.size.outer.w / 1000);
			return `この幅では ${hzText(corner)} あたりが境目です（バッフルステップ。幅から求めた目安）。`;
		}),
	);
}

const placeSwitch = () =>
	spkSwitch({
		key: "place",
		label: "床や壁から離して置く",
		hint: "スタンドなどに置くと、低音が箱の後ろへ回り、最大 6 dB 弱くなります。グラフに入ります",
		get: (one) => one.cab.place === "air",
		put: (one, value) => (one.cab.place = value ? "air" : "floor"),
		again: false,
	});

function sheetsPanel() {
	const box = el("div", { className: "spksheets" });
	const title = el("h3");
	const table = el("div", { className: "spkscroll" });
	spkLive(() => {
		const plan = cuttingPlan();
		const { cab } = speaker.design;
		title.textContent = plan.tooBig.length
			? `${plan.tooBig.map((name) => boardName(name)).join("、")}が、この板に入りません。大きな板を選んでください`
			: `${SHEET_WORDS[cab.sheet]} が ${plan.sheets.length} 枚。板の ${Math.round(plan.used * 100)} % を使います`;
		title.className = plan.tooBig.length ? "bad" : "";
		// Many equal sheets say nothing new: the first twelve are drawn.
		box.innerHTML = plan.sheets
			.slice(0, 12)
			.map((placed) => sheetDrawing(placed, plan, SHEET_SIZES[cab.sheet]))
			.join("");
		table.replaceChildren(boardTable(plan));
	});
	return el("div", { className: "panel spkcut" }, title, box, table);
}

function circuitPanel() {
	const box = el("div", { className: "spkscroll spkcircuit" });
	bindParts(box);
	spkLive(() => {
		box.innerHTML = crossoverDrawing(speaker.result, SCREEN_PAINT);
	});
	return el(
		"div",
		{ className: "panel" },
		el("h3", { textContent: "回路図" }),
		box,
		spkNote("部品を押すと、手元にある値に替えられます。替えた部品はオレンジで、消して決定すると計算の値に戻ります。"),
	);
}

/** Who takes the amplifier's watts, for noise with as much in every octave as music has at most. */
function powerPanel() {
	const box = el("div", { className: "spkpower" });
	spkLive(() => {
		const { watts, design } = speaker;
		box.replaceChildren(
			...watts.map(({ unit, most }, i) => {
				const bar = el("i");
				bar.style.width = `${clamp(unit / (most ?? design.net.watts), 0, 1) * 100}%`;
				const row = el(
					"div",
					{},
					el("span", { textContent: wayName(i, watts.length) }),
					el("span", { className: "spkmeter" }, bar),
					el("b", { textContent: wattText(unit) }),
					el("small", { textContent: most ? `許容入力 ${wattText(most)}` : "許容入力は不明" }),
				);
				row.style.setProperty("--c", most && unit > most ? "var(--rec)" : WAY_COLORS[i]);
				return row;
			}),
		);
	});
	return el(
		"div",
		{ className: "panel" },
		el("h3", { textContent: "ユニットに入る電力" }),
		box,
		spkText(
			"p",
			"spknote",
			() =>
				`ピンクノイズ（どのオクターブも同じ強さの雑音）を ${wattText(speaker.design.net.watts)} で鳴らし続けたとき。帯域ごとの分かれ方です。`,
		),
	);
}

pi.state.watch(() => {
	if (speaker.sliding) return;
	const changed = projectLoaded && readDesign();
	if (changed && currentPage === "gear" && gearView.view === "speaker") renderSpeaker();
});
new ResizeObserver(() => {
	if (!speakerGraph || currentPage !== "gear" || gearView.view !== "speaker") return;
	speakerGraph.draw();
	if (speakerCabinet.canvas.isConnected) speakerCabinet.draw();
}).observe($("gvSpeaker"));
