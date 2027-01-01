// The last step: what to look out for, what to buy, what to cut, and the design as files.

const NOTE_STEPS = { units: "ユニット", box: "キャビネット", net: "ネットワーク" };

function resultsPanel() {
	const { notes } = speaker;
	const order = { bad: 0, care: 1, good: 2 };
	return [
		spkGroup(
			"確かめること",
			el(
				"ul",
				{ className: "spknotes" },
				...[...notes]
					.sort((a, b) => order[a.kind] - order[b.kind])
					.map(({ kind, step, text }) =>
						el(
							"li",
							{ className: `n-${kind}` },
							createIcon(kind === "good" ? "check" : "flag"),
							el("span", { textContent: text }),
							...(kind === "good"
								? []
								: [
										el("button", {
											textContent: NOTE_STEPS[step],
											ariaLabel: `${NOTE_STEPS[step]}へ`,
											onclick: () => showSpeakerStep(step),
										}),
									]),
						),
					),
				el(
					"li",
					{ className: "n-tip" },
					createIcon("help"),
					el("span", {
						textContent:
							"これは計算です。作る前に小さく試し、できたらインピーダンスと音を測って確かめてください。",
					}),
				),
				el(
					"li",
					{ className: "n-tip" },
					createIcon("ear"),
					el("span", {
						textContent: "大きな音は耳を傷めます。試すときは耳栓をして、小さな音から始めてください。",
					}),
				),
			),
		),
		...(isKnown(speaker.design) ? [knownPanel(speaker.design.model)] : []),
		...(speaker.result ? [driveControls()] : []),
		auditionPanel(),
		spkGroup(
			"書き出す",
			el(
				"div",
				{ className: "spkfiles" },
				...[
					["設計書", "数値、部品、板の一覧（テキスト）", exportReport],
					["グラフの数値", "表計算で開ける CSV", exportCurves],
					["部品表", "買い物の一覧（CSV）", exportParts],
					["板取り図", "切る板の図（SVG）", exportSheets],
					...(speaker.design.net.kind === "passive" && speaker.result?.ways.some((way) => way.elements.length)
						? [["回路図", "ネットワークの図（SVG）", exportCircuit]]
						: []),
					["FRD", "音圧と位相。ほかの設計ソフトへ", () => exportMeasured("frd")],
					["ZMA", "インピーダンスと位相", () => exportMeasured("zma")],
				].map(([name, hint, run]) =>
					el(
						"button",
						{ onclick: run, disabled: !speaker.result },
						createIcon("down"),
						el("span", {}, el("b", { textContent: name }), el("small", { textContent: hint })),
					),
				),
			),
		),
	];
}

const speakerFile = (kind, ending) => `${speaker.design.name.replace(/[\\/:*?"<>|]/g, "_")} ${kind}.${ending}`;
async function saveSpeakerFile(name, text, type) {
	try {
		await pi.save(name, new Blob([text], { type }));
		showToast(`「${name}」を書き出しました。`);
	} catch {
		showToast("書き出せませんでした。", true);
	}
}
/** One field of a CSV. A name that a spreadsheet would run as a formula is kept as text; a negative number stays one. */
const csvField = (value) => {
	const isFormula = typeof value === "string" && /^[=+\-@\t]/.test(value) && !/^-?\d+(\.\d+)?$/.test(value);
	const text = isFormula ? `'${value}` : String(value);
	return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};
const csvText = (rows) => `\ufeff${rows.map((row) => row.map(csvField).join(",")).join("\r\n")}\r\n`;

/** The design in words: everything one needs beside the saw and the soldering iron. */
function speakerReport() {
	const { design, result, figures, notes } = speaker;
	const { cabinet, port, box, ways } = result;
	const { whole, alone } = figures;
	const plan = cuttingPlan();
	const lines = [design.name, "101 Studio のスピーカー設計。計算の値です。作る前と後に測って確かめてください。", ""];
	const part = (title, rows) => lines.push(`■ ${title}`, ...rows.filter(Boolean), "");
	part(
		"ユニット",
		ways.map(({ unit, solved, way }, i) => {
			const known = Object.keys(UNIT_FIGURES).filter((key) => solved.values[key] !== undefined);
			return `${wayName(i, ways.length)}: ${unit.name} × ${way.count}${way.count > 1 ? `（${WIRE_WORDS[way.wire]}）` : ""}${unit.source ? `\n  出典: ${unit.source}` : ""}\n  ${known.map((key) => `${FIGURE_WORDS[key][0]} ${+solved.values[key].toPrecision(3)} ${UNIT_FIGURES[key].unit}`.trim()).join(", ")}`;
		}),
	);
	if (isKnown(design))
		part("もとの箱", [...cabinetFacts(design.model).map(([name, text]) => `${name}: ${text}`), KNOWN_LINE]);
	part("キャビネット", [
		`種類: ${BOX_WORDS[design.box.type][0]}${ROUGH_BOXES.includes(design.box.type) ? "（目安の計算）" : ""}`,
		`設計の容積: ${literText(cabinet.liters)}`,
		`実際の容積: ${literText(Math.max(0, cabinet.size.net))}（下の内側の寸法から、ユニット、ポート、中の板の分を引いたもの）`,
		...roomTexts(cabinet.size).map(([name, text]) => `${name}: ${text}`),
		["vented", "bandpass", "passive"].includes(design.box.type) ? `共振: ${hzText(box.fb)}` : null,
		port
			? `ポート: ${portText(port)}、${["", "long"].includes(port.fault) ? `長さ ${centimeterText(port.length)}${port.fault ? "、箱にまっすぐ入りません" : ""}` : "この寸法では作れません"}`
			: null,
		...[...lineTexts(design.box), ...ductTexts(result)].map(([name, text]) => `${name}: ${text}`),
		box.fold ? NAGAOKA_LINE : null,
		design.box.type === "scoop" || box.fold
			? null
			: `吸音材: ${fillText(design.box.fill)}${design.box.fill && design.box.type !== "tl" ? `、${waddingText(result)}` : ""}`,
		design.box.type === "passive"
			? `パッシブラジエーター: ${Math.round(design.box.pr.n)} 本、重り ${Math.round(box.pr.add)} g ずつ`
			: null,
		...ways.map(({ way }, i) =>
			i && way.vol ? `${wayName(i, ways.length)}だけの部屋: ユニット1本あたり ${literText(way.vol)}` : null,
		),
		`外側: ${measureText(cabinet.size.outer)}`,
		`内側: ${measureText(cabinet.size.inner)}`,
		`板: ${WOOD_WORDS[design.cab.wood]} ${design.cab.t} mm、およそ ${cabinet.weight.toFixed(1)} kg（1台、下の一覧の板だけ）`,
	]);
	part("前板の穴（1台分）", [
		...ways.map(({ unit, way }, i) =>
			!i && ["bandpass", "horn"].includes(design.box.type)
				? `${wayName(i, ways.length)}（${unit.name}）: 前板ではなく、中の仕切りに付ける × ${way.count}`
				: unit.fit.cut
					? `${wayName(i, ways.length)}（${unit.name}）: 直径 ${Math.round(unit.fit.cut)} mm × ${way.count}`
					: `${wayName(i, ways.length)}（${unit.name}）: メーカーの図面の寸法 × ${way.count}`,
		),
		port?.shape === "round"
			? `ポート: 管の外径に合わせる（内径 ${Math.round(port.d * 10)} mm）× ${port.n}`
			: port?.shape === "rect"
				? `ポート: ${Math.round(port.w * 10)} × ${Math.round(port.h * 10)} mm × ${port.n}`
				: port
					? `ポート: いちばん下に、幅 ${Math.round(port.w * 10)} × 高さ ${Math.round(port.h * 10)} mm`
					: null,
	]);
	if (port && !port.fault)
		part(
			"ポートの長さの計算",
			portSteps(result).map(([what, value, how]) => `${what}: ${value}（${how}）`),
		);
	if (box.fold)
		part(
			"音の通り道（コーンの側から。長さはまん中で測る）",
			ductRows(result).map(
				([name, long, high, area]) => `音道 ${name}: 長さ ${long} mm、高さ ${high} mm、断面積 ${squareText(area)}`,
			),
		);
	part(`板（${design.cab.made} 台分）`, [
		...plan.pieces.map(
			(piece) => `${piece.letter}  ${boardName(piece.name)}  ${piece.a} × ${piece.b} mm  ${piece.n} 枚`,
		),
		`${SHEET_WORDS[design.cab.sheet]} を ${plan.sheets.length} 枚（のこぎりの幅 ${design.cab.kerf} mm）`,
		...tooBigTexts(plan),
		...unlistedBoards(design),
	]);
	if (ways.length > 1)
		part("ネットワーク", [
			design.net.kind === "passive" ? "箱の中の部品で分ける" : "アンプの前で分ける",
			...design.cross.map(
				(cross, i) =>
					`${wayName(i, ways.length)} / ${wayName(i + 1, ways.length)}: ${hzText(cross.f)}、${FILTER_WORDS[cross.kind][0]} ${cross.order * 6} dB/oct`,
			),
			...ways.map(
				({ way }, i) =>
					`${wayName(i, ways.length)}: ${dbText(way.pad)}${way.flip ? "、＋−は逆" : ""}${way.delay && design.net.kind === "active" ? `、${way.delay} ms 遅らせる` : ""}`,
			),
		]);
	part(
		"買うもの（1台分）",
		partsToBuy().map(
			([name, value, n, note]) => `${name}: ${value}${n === "–" ? "" : ` × ${n}`}${note ? `（${note}）` : ""}`,
		),
	);
	part("アンプとケーブル", driveLines(result));
	part("鳴らすときの条件", [
		design.cab.place === "air"
			? "置き方: 床や壁から離す（低音は最大 6 dB 弱くなります）"
			: "置き方: 床や壁に付ける（離すと、低音が最大 6 dB 弱くなります）",
		design.net.sub
			? `サブソニックフィルター: ${hzText(design.net.sub)} より下を 24 dB/oct で切る。アンプの前に入れます`
			: "サブソニックフィルター: なし",
		design.net.sub && whole.travel
			? `フィルターを入れないと、${wattText(design.net.watts)} でコーンが ${whole.travel.unfiltered.toFixed(1)} mm 動きます${result.motor.xmax ? `（Xmax ${+(result.motor.xmax * 1000).toFixed(1)} mm）` : ""}`
			: null,
	]);
	part("計算の結果", [
		`低音の限界 (−3 dB): ${hzText(whole.f3)}、(−10 dB): ${hzText(whole.f10)}`,
		`能率 (2.83 V、1 m): ${whole.sensitivity.toFixed(1)} dB`,
		(whole.lowest ?? alone.lowest)
			? `最も低いインピーダンス: ${ohmText((whole.lowest ?? alone.lowest).ohms)}（${hzText((whole.lowest ?? alone.lowest).f)}）`
			: null,
		whole.travel
			? `${wattText(design.net.watts)} でのコーンの動き: ${whole.travel.mm.toFixed(1)} mm（${hzText(whole.travel.f)}）`
			: null,
		whole.passive
			? `${wattText(design.net.watts)} でのパッシブラジエーターの動き: ${whole.passive.mm.toFixed(1)} mm（${hzText(whole.passive.f)}）`
			: null,
		whole.speed ? `${wattText(design.net.watts)} でのポートの風速: ${whole.speed.v.toFixed(0)} m/s` : null,
	]);
	part(
		"検算",
		designChecks(result).map(({ what, value, wanted, ok }) => `${ok ? "○" : "×"} ${what}: ${value}（${wanted}）`),
	);
	part(
		"確かめること",
		notes.map(({ text }) => `・${text}`),
	);
	return lines.join("\n");
}
const exportReport = () => saveSpeakerFile(speakerFile("設計書", "txt"), speakerReport(), "text/plain");
function exportCurves() {
	const { result, figures } = speaker;
	const { freqs, volts, z } = result;
	const degrees = anglesOf(result.sum).map((angle) => (angle * 180) / Math.PI);
	const delays = groupDelay(freqs, result.sum);
	const most = loudest(result, true).levels;
	const rows = freqs.map((f, i) => [
		f.toFixed(2),
		(inDecibels(cAbs(result.sum[i]) / HEARING_THRESHOLD) + inDecibels(volts)).toFixed(2),
		degrees[i].toFixed(1),
		(delays[i] * 1000).toFixed(3),
		cAbs(z?.[i] ?? result.alone.z[i]).toFixed(3),
		figures.whole.travel?.curve[i].toFixed(3) ?? "",
		figures.whole.speed?.curve[i].toFixed(2) ?? "",
		most[i]?.toFixed(2) ?? "",
	]);
	saveSpeakerFile(
		speakerFile("グラフ", "csv"),
		csvText([
			[
				"Hz",
				`音圧 dB（${wattText(speaker.design.net.watts)}、1 m）`,
				"位相 °",
				"群遅延 ms",
				"インピーダンス Ω",
				"コーンの動き mm",
				"ポートの風速 m/s",
				"最大音圧 dB",
			],
			...rows,
		]),
		"text/csv",
	);
}
const exportParts = () =>
	saveSpeakerFile(
		speakerFile("部品表", "csv"),
		csvText([["部品", "値", "個数（1台）", "メモ"], ...partsToBuy()]),
		"text/csv",
	);
function exportSheets() {
	const plan = cuttingPlan();
	const sheet = SHEET_SIZES[speaker.design.cab.sheet];
	const [w, h] = sheet;
	const list = plan.pieces.map(
		(piece, i) =>
			`<text x="0" y="${plan.sheets.length * (h + 120) + 60 + i * 64}" font-size="46" fill="#111">${piece.letter}  ${svgText(boardName(piece.name))}  ${piece.a} × ${piece.b} mm × ${piece.n}</text>`,
	);
	const cautions = [...tooBigTexts(plan), ...unlistedBoards(speaker.design)];
	// No letter is wider than it is high, so this fits the sheet's width.
	for (const text of cautions)
		list.push(
			`<text x="0" y="${plan.sheets.length * (h + 120) + 60 + list.length * 64}" font-size="${Math.min(46, Math.floor(w / text.length))}" fill="#111">${svgText(text)}</text>`,
		);
	const tall = plan.sheets.length * (h + 120) + list.length * 64 + 60;
	const drawing = [
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-20 -20 ${w + 40} ${tall + 40}" width="${w / 5}mm" height="${tall / 5}mm" font-family="sans-serif"><rect x="-20" y="-20" width="${w + 40}" height="${tall + 40}" fill="#fff"/>`,
		...plan.sheets.map(
			(placed, i) =>
				`<g transform="translate(0 ${i * (h + 120)})">${sheetDrawing(placed, plan, sheet, true).replace(/^<svg[^>]*>|<\/svg>$/g, "")}</g>`,
		),
		...list,
		"</svg>",
	].join("\n");
	saveSpeakerFile(speakerFile("板取り", "svg"), drawing, "image/svg+xml");
}
const exportCircuit = () =>
	saveSpeakerFile(speakerFile("回路図", "svg"), crossoverDrawing(speaker.result, PAPER_PAINT), "image/svg+xml");
function exportMeasured(kind) {
	const { result, design } = speaker;
	const curve = kind === "frd" ? result.sum : (result.z ?? result.alone.z);
	const rows = curve.map((at) => ({
		at,
		level: kind === "frd" ? inDecibels((cAbs(at) * 2.83) / HEARING_THRESHOLD) : cAbs(at),
	}));
	saveSpeakerFile(
		speakerFile(kind.toUpperCase(), kind),
		measuredText(
			result.freqs,
			rows,
			`${design.name} - 101 Studio, simulated${kind === "frd" ? ", 2.83 V, 1 m" : ""}`,
		),
		"text/plain",
	);
}

/**
 * The design worked out a second time by other ways than the one that made it: [{what, value, wanted, ok}]. The tuning from the
 * port as it is to be cut, and from the dip of the impedance that one will measure; the air from the list of cuts; and a unit's
 * whole Q from its two parts.
 */
function designChecks(result) {
	const { design, port, cabinet, motor, ways } = result;
	const checks = [];
	const add = (what, value, wanted, ok) => checks.push({ what, value, wanted, ok });
	if (port && !port.fault) {
		const cut = Math.round(port.length * 10) / 10;
		// What the box adds is worked out anew for this length: the length itself was found by going round.
		const { spread, wall, narrow } = airOfCut(result, cut);
		const tuned = portTuning(port, port.liters, cut, spread + wall + narrow);
		add(
			"切った長さから逆に求めた共振",
			hzText(tuned),
			`${centimeterText(cut)} に切ったとき。狙いは ${hzText(design.box.fb)}`,
			Math.abs(tuned / design.box.fb - 1) < 0.01,
		);
	}
	if (motor && design.box.type === "vented") {
		const freqs = frequencyGrid(design.box.fb * 0.6, design.box.fb * 1.6, 400);
		// Without the coil, which moves the dip a little up the scale.
		const sizes = cabinetCurves({ ...motor, le: 0 }, result.box, freqs).z.map(cAbs);
		const dip = freqs[sizes.indexOf(Math.min(...sizes))];
		add(
			"インピーダンスの谷",
			hzText(dip),
			"出来上がった箱を測ると、2つの山のあいだの谷がここに出ます。共振とほぼ同じ高さ",
			Math.abs(dip / design.box.fb - 1) < 0.06,
		);
	}
	const { fold } = cabinet.size;
	if (fold) checks.push(...ductChecks(result));
	const board = Object.fromEntries(cabinet.boards.map((one) => [one.name, one]));
	const deep = board.side.b - design.cab.t * (1 + design.cab.front);
	const gross = (board.front.a * board.front.b * deep) / 1e6;
	const air = gross - (cabinet.size.gross - cabinet.size.net);
	if (!fold)
		add(
			"板の寸法から求めた空気の容積",
			literText(Math.max(0, air)),
			`ユニット、ポート、中の板の分 ${literText(cabinet.size.gross - cabinet.size.net)} を引いたもの。設計は ${literText(cabinet.liters)}`,
			Math.abs(air / cabinet.liters - 1) < 0.015,
		);
	for (const { unit, solved } of ways.filter((way, i) => ways.findIndex((other) => other.unit === way.unit) === i)) {
		const { qes, qms, qts } = solved.values;
		if (!qes || !qms || unit.ts.qts === undefined || solved.source.qms === "guessed") continue;
		const whole = (qes * qms) / (qes + qms);
		add(
			`「${unit.name}」の Qts`,
			whole.toFixed(2),
			`Qes ${+qes.toFixed(2)} と Qms ${+qms.toFixed(2)} から。仕様の値は ${+qts.toFixed(2)}`,
			Math.abs(whole / qts - 1) < 0.06,
		);
	}
	return checks;
}
function checksPanel() {
	const list = el("div", { className: "spkchecks" });
	spkLive(() => {
		if (!speaker.result) return;
		list.replaceChildren(
			...designChecks(speaker.result).map(({ what, value, wanted, ok }) =>
				el(
					"div",
					{ className: ok ? "ok" : "off" },
					el("i", { textContent: ok ? "○" : "×", ariaLabel: ok ? "合っている" : "合っていない" }),
					el("span", {}, el("b", { textContent: what }), el("small", { textContent: wanted })),
					el("strong", { textContent: value }),
				),
			),
		);
	});
	return el(
		"div",
		{ className: "panel" },
		el("h3", { textContent: "検算" }),
		spkNote("設計を求めたのとは別の道で計算し直し、同じ答えになるかを確かめています。"),
		list,
	);
}

/** Everything to buy, as a table. */
const partsTable = () =>
	el(
		"table",
		{ className: "spktable parts" },
		el(
			"thead",
			{},
			el("tr", {}, ...["部品", "値", "個数", "メモ"].map((name) => el("th", { textContent: name, scope: "col" }))),
		),
		el(
			"tbody",
			{},
			...partsToBuy().map(([name, value, n, note]) =>
				el(
					"tr",
					{},
					el("td", { textContent: name }),
					el("td", {}, el("b", { textContent: value })),
					el("td", { textContent: n }),
					el("td", { textContent: note }),
				),
			),
		),
	);
