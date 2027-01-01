// The design in hand. Saved ones are `project["spk:<id>"]`; while a slider moves only the copy here changes, and letting go
// saves it. An example is saved with its first change.

const SPEAKER_FREQS = frequencyGrid(8, 24_000, 400);
const speaker = {
	id: null,
	example: "stack",
	/** Whether the example is chosen, not only shown for want of a saved design. */
	fresh: false,
	/** The design last begun here: {id, from: the one it was copied from or null, undone}, for undo and redo. */
	begun: null,
	design: null,
	saved: "",
	result: null,
	/** Worked out from `result`: its figures {alone, whole}, the watts of its parts, what to check. */
	figures: null,
	watts: null,
	notes: [],
	step: "box",
	part: "sound",
	view: "level",
	low: false,
	way: 0,
	unit: null,
	shown: new Set(),
	keptDesign: null,
	/** Which folded parts of the controls are open. */
	folds: {},
	live: [],
	sliding: false,
};

const savedDesigns = () =>
	entriesOf("spk:")
		.map((entry) => ({ id: entry.id, at: entry.at ?? 0, design: entry }))
		.sort((a, b) => a.at - b.at);

/** Takes the design from the project when it is another than the one in hand. */
function readDesign() {
	const { begun } = speaker;
	const known = (id) => !!project[`spk:${id}`];
	if (speaker.id && !known(speaker.id)) {
		const undone = begun?.id === speaker.id;
		if (undone) begun.undone = true;
		speaker.id = undone && known(begun.from) ? begun.from : null;
		speaker.fresh = undone && !begun.from;
	} else if (begun?.undone && known(begun.id)) {
		begun.undone = false;
		speaker.id = begun.id;
	}
	if (!speaker.id && !speaker.fresh) speaker.id = savedDesigns().at(-1)?.id ?? null;
	const text = speaker.id ? JSON.stringify(project[`spk:${speaker.id}`]) : speaker.example;
	if (text === speaker.saved && speaker.design) return false;
	speaker.saved = text;
	speaker.design = speaker.id ? cleanDesign(project[`spk:${speaker.id}`]) : exampleDesign(speaker.example);
	speaker.way = Math.min(speaker.way, Math.max(0, speaker.design.ways.length - 1));
	if (!speaker.design.units.some((unit) => unit.id === speaker.unit))
		speaker.unit = speaker.design.units[0]?.id ?? null;
	workOut();
	return true;
}

function workOut() {
	speaker.result = computeDesign(speaker.design, SPEAKER_FREQS);
	const { result } = speaker;
	speaker.figures = result && { alone: designFigures(result, false), whole: designFigures(result, true) };
	speaker.watts = result && powerShares(result);
	speaker.notes = result ? designNotes(result, speaker.figures, speaker.watts) : [];
}

/** Changes the design in hand and shows it, without saving: while something moves. */
function tryDesign(change) {
	change(speaker.design);
	speaker.design = cleanDesign(speaker.design);
	workOut();
	refreshSpeaker();
}
/**
 * Changes the design and saves it. `again` builds the controls anew, for changes that bring others; `from` is the design a new one
 * is copied from.
 */
function setDesign(change, again = true, from = null) {
	change?.(speaker.design);
	speaker.design = cleanDesign(speaker.design);
	if (!speaker.id) {
		speaker.id = createId();
		speaker.begun = { id: speaker.id, from, undone: false };
	}
	speaker.fresh = false;
	const at = project[`spk:${speaker.id}`]?.at ?? Date.now();
	const value = { ...speaker.design, at };
	speaker.saved = JSON.stringify(value);
	workOut();
	commit({ [`spk:${speaker.id}`]: value });
	if (again) renderSpeaker();
	else refreshSpeaker();
}
/** Shows a saved design, or with `example` one of the examples. */
function openDesign(id, example = null) {
	Object.assign(speaker, { id, fresh: !id, begun: null, design: null, saved: "", way: 0, unit: null });
	if (example) speaker.example = example;
	readDesign();
	showSpeakerStep(speaker.step);
}
function duplicateDesign() {
	const from = speaker.id;
	speaker.shown.add(from);
	speaker.id = null;
	// {0} is the name of the design it was made from.
	setDesign(
		(design) => {
			design.name = `${design.name} のコピー`;
		},
		true,
		from,
	);
	showToast("複製しました。元の設計の線も、グラフに重ねて見られます。");
}
async function removeDesign() {
	const { id, design } = speaker;
	if (!id || !(await confirmDialog(`「${design.name}」を消しますか？ 「元に戻す」で戻せます。`, "消す"))) return;
	speaker.shown.delete(id);
	speaker.id = null;
	speaker.begun = null;
	speaker.design = null;
	await commit({ [`spk:${id}`]: null });
	readDesign();
	renderSpeaker();
}

// MARK: what to look out for

/** What a design asks one to check: [{kind: "bad", "care" or "good", step, text}]. */
function designNotes(result, { alone, whole }, watts) {
	const { design, port, cabinet, motor, ways, box } = result;
	const notes = [];
	const say = (kind, step, text) => notes.push({ kind, step, text });
	for (const { unit, solved } of ways.filter((way, i) => ways.findIndex((other) => other.unit === way.unit) === i))
		if (solved.problems.length)
			say(
				"care",
				"units",
				`「${unit.name}」の数値に、互いに合わないものがあります。ユニットの欄で確かめてください。`,
			);
	if (!motor) say("bad", "units", lackingText(ways[0].solved));
	if (motor && design.box.type === "sealed") {
		const { qtc } = sealedFigures(motor, design.box.vb, design.box.fill);
		if (qtc > 1.1) say("care", "box", `箱が小さめです（Qtc ${qtc.toFixed(2)}）。低音に山ができ、響きが残ります。`);
	}
	if (port) {
		if (narrowedText(result)) say("care", "box", narrowedText(result));
		if (port.fault === "unsettled")
			say(
				"bad",
				"box",
				"この寸法では、ポートの長さが1つに決まりません。スリットを細くするか、箱を深くしてください。",
			);
		else if (port.fault === "long")
			say(
				"bad",
				"box",
				`スリットの長さ ${centimeterText(port.length)} は、この箱にまっすぐ入りません。板の一覧に入れていません。細くするか、箱を深くしてください。`,
			);
		else if (port.fault === "short")
			say(
				"bad",
				"box",
				"この容積と高さでは、ポートが短くなりすぎて作れません。ポートを太くするか、共振を下げてください。",
			);
		else if (portGap(result) < 2)
			say(
				"care",
				"box",
				cabinet.size.rooms
					? `ポートの長さ ${centimeterText(port.length)} は、奥行き ${centimeterText(portRoom(cabinet.size) / 10)} の前の部屋にまっすぐ入りません。曲げるか、細くするか、前の部屋を大きくしてください。`
					: `ポートの長さ ${centimeterText(port.length)} は、奥行き ${centimeterText(cabinet.size.inner.d / 10)} の箱にまっすぐ入りません。曲げるか、細くするか、奥を深くしてください。`,
			);
		else if (portGap(result) < roomBehind(port) * 0.75)
			say(
				"care",
				"box",
				`ポートの奥の端から裏板まで ${centimeterText(portGap(result))} しかありません。口の大きさと同じくらい（${centimeterText(roomBehind(port))}）空けると、空気が乱れにくくなります。長さの計算には、近い分も入っています。`,
			);
		if (whole.speed.v > PORT_SPEED * 2)
			say(
				"bad",
				"box",
				`${wattText(design.net.watts)} でポートの風速が ${Math.round(whole.speed.v)} m/s になります。風切り音がはっきり出ます。`,
			);
		else if (whole.speed.v > PORT_SPEED)
			say(
				"care",
				"box",
				`${wattText(design.net.watts)} でポートの風速が ${Math.round(whole.speed.v)} m/s になります。目安の ${PORT_SPEED} m/s を超えると、風切り音が聞こえることがあります。`,
			);
	}
	if (design.box.type === "passive" && box.fb < design.box.fb / 1.03)
		say(
			"care",
			"box",
			`パッシブラジエーターは重りなしでも ${hzText(box.fb)} で共振します。それより高くはできません。`,
		);
	if (motor?.xmax && whole.travel) {
		const { mm, f } = whole.travel;
		const most = motor.xmax * 1000;
		const above = f < (whole.f3 ?? 0) * 0.8 && !design.net.sub;
		if (mm > most)
			say(
				mm > most * 1.5 && !above ? "bad" : "care",
				"box",
				above
					? `${wattText(design.net.watts)} を入れると、${hzText(f)} あたりでコーンが ${mm.toFixed(1)} mm 動き、Xmax の ${+most.toFixed(1)} mm を超えます。「鳴り方」のサブソニックフィルターを入れると防げます。`
					: `${wattText(design.net.watts)} を入れると、${hzText(f)} でコーンが ${mm.toFixed(1)} mm 動き、Xmax の ${+most.toFixed(1)} mm を超えます。`,
			);
	}
	if (whole.passive) {
		const { mm, f } = whole.passive;
		const most = design.box.pr.xmax;
		if (mm > most)
			say(
				mm > most * 1.5 ? "bad" : "care",
				"box",
				`${wattText(design.net.watts)} を入れると、${hzText(f)} でパッシブラジエーターが ${mm.toFixed(1)} mm 動き、Xmax の ${+most.toFixed(1)} mm を超えます。本数か面積を増やすか、入れる電力を下げてください。`,
			);
	}
	const { net } = cabinet.size;
	// A folded horn leaves corners of its cabinet unused, up to about a third of it.
	const spare = ["scoop", "horn"].includes(design.box.type) ? 0.5 : 0.01;
	if (net < cabinet.liters * 0.99 || net > cabinet.liters * (1 + spare))
		say(
			net > 0 ? "care" : "bad",
			"box",
			`この寸法の容積は ${literText(Math.max(0, net))} で、設計の ${literText(cabinet.liters)} と合いません。グラフは設計の容積で計算しています。「寸法」で1つを「残りから決める」にすると合います。`,
		);
	for (const [i, { unit }] of ways.entries()) {
		const { deep } = unit.fit;
		if (!deep || (i && ways[i].way.vol)) continue;
		// Within the box: what is behind the front boards, and air for the magnet to breathe.
		const inside = deep - design.cab.t * design.cab.front;
		const room =
			box.fold?.behind ?? (i === 0 && cabinet.size.rooms ? cabinet.size.rooms.back.d : cabinet.size.inner.d);
		if (inside > room)
			say(
				"bad",
				"box",
				`「${unit.name}」の奥行き ${Math.round(deep)} mm が、内側の奥行き ${Math.round(room)} mm の箱に入りません。箱を深くしてください。`,
			);
		else if (inside > room - 30)
			say(
				"care",
				"box",
				`「${unit.name}」の後ろが裏板まで ${Math.round(room - inside)} mm しかありません。30 mm 以上空けてください。`,
			);
	}
	if (box.fold) for (const note of ductNotes(result, { alone, whole })) say(...note);
	if (!cabinet.layout.fits)
		say("care", "box", "前板に、ユニットとポートが並びきりません。箱を広げるか、寸法を自分で決めてください。");
	if (ROUGH_BOXES.includes(design.box.type))
		say("care", "box", "管とホーンの計算は目安です。折り曲げ、口の形、板の響きは入っていません。");
	const ohms = whole.lowest ?? alone.lowest;
	if (ohms) {
		const rated = design.net.amp;
		// An amplifier for 4 Ω expects loudspeakers named 4 Ω, which may fall to 80 % of that (IEC 60268-5).
		if (ohms.ohms < rated * 0.8)
			say(
				"bad",
				"net",
				`インピーダンスが ${hzText(ohms.f)} で ${ohmText(ohms.ohms)} まで下がります。${rated} Ω までのアンプには低すぎます。`,
			);
		else
			say(
				"good",
				"net",
				`最も低いインピーダンスは ${ohmText(ohms.ohms)}（${hzText(ohms.f)}）。${rated} Ω までのアンプで鳴らせます。`,
			);
	}
	if (!whole.lowest && design.net.kind === "active" && ways.length > 1)
		for (const [i, way] of ways.entries()) {
			const lowest = Math.min(
				...way.seen.filter((_, k) => result.freqs[k] >= 20 && result.freqs[k] <= 20_000).map(cAbs),
			);
			if (i && lowest < design.net.amp * 0.8)
				say(
					"bad",
					"net",
					`${wayName(i, ways.length)}のインピーダンスが ${ohmText(lowest)} まで下がります。${design.net.amp} Ω までのアンプには低すぎます。`,
				);
		}
	for (const [i, { unit, most }] of watts.entries())
		if (most && unit > most)
			say(
				"bad",
				"net",
				`${wayName(i, ways.length)}のユニットに ${wattText(unit)} が入ります。許容入力は ${wattText(most)} です。`,
			);
	for (const [i, { filters, resonance, solved }] of ways.entries()) {
		const { fs } = resonance;
		if (i && filters.hp && fs && filters.hp.f < fs * 1.5)
			say(
				"care",
				"net",
				fs > solved.values.fs
					? `${wayName(i, ways.length)}のユニットは、部屋に入れると ${hzText(fs)} で共振します。クロスオーバー ${hzText(filters.hp.f)} が近すぎます。2倍より上を目安にしてください。`
					: `${wayName(i, ways.length)}のユニットの共振 ${hzText(fs)} に、クロスオーバー ${hzText(filters.hp.f)} が近すぎます。2倍より上を目安にしてください。`,
			);
	}
	return notes;
}
