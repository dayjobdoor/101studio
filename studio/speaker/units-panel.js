// Step one: which units, how many, and their figures: typed, pasted from a data sheet, measured, or an example's.

const ohmsOfWay = (way) => {
	const { values } = solveUnit(speaker.design.units.find((unit) => unit.id === way.unit)?.ts);
	const inLine = seriesCount(way.count, way.wire);
	return ((values.z ?? 8) * inLine * inLine) / way.count;
};

function addUnit(unit, way = null) {
	const id = createId();
	speaker.unit = id;
	setDesign((design) => {
		design.units.push({ ...deepCopy(unit), id });
		if (way !== null) design.ways[way].unit = id;
	});
	return id;
}

/** A design with one way more or less; the new one is an example that fits. */
function setWays(count) {
	tryDesign((design) => {
		const { ways, units, cross } = design;
		// The lowest and the highest stay; what comes and goes lies between them.
		while (ways.length > count) ways.splice(Math.max(1, ways.length - 2), 1);
		while (ways.length < count) {
			const kind = !ways.length ? "bass15" : ways.length === 1 ? "horn1" : ways.length === 2 ? "mid10" : "mid12";
			const id = units.find((unit) => unit.example && unit.name === EXAMPLE_UNITS[kind][0])?.id ?? createId();
			if (!units.some((unit) => unit.id === id)) units.push(exampleUnit(kind, id));
			ways.splice(ways.length < 2 ? ways.length : 1, 0, { unit: id, vol: { mid10: 10, mid12: 30 }[kind] ?? 0 });
		}
		const corners = { 2: [1400], 3: [300, 2500], 4: [160, 500, 2500] }[count] ?? [];
		if (cross.length !== count - 1) design.cross = corners.map((f) => ({ f, kind: "lr", order: 4 }));
	});
	speaker.way = Math.min(speaker.way, count - 1);
	setDesign(speaker.result ? matched : null);
}

function unitsPanel() {
	const { design } = speaker;
	const count = design.ways.length;
	const unchosen = (way) => !design.units.find((unit) => unit.id === way.unit)?.source;
	const ways = design.ways.map((way, i) => {
		const line = el(
			"div",
			{ className: "spkway" },
			el("button", {
				className: `${unchosen(way) && !design.ways.slice(0, i).some(unchosen) ? "on hot " : ""}spkpick`,
				textContent: "ユニットを選ぶ",
				title: "FOSTEX、JBL、YAMAHA の一覧、メーカーのページ、貼り付けから選びます",
				onclick: () => openUnitPicker(i),
			}),
			spkSelect({
				key: `unit${i}`,
				label: wayName(i, count),
				options: [
					...design.units.map((unit) => [unit.id, unit.name]),
					...Object.entries(EXAMPLE_UNITS)
						.filter(([, [name]]) => !design.units.some((unit) => unit.name === name))
						.map(([kind, [name]]) => [`+${kind}`, `${name} を加える`]),
				],
				get: (one) => one.ways[i]?.unit,
				put: (one, value) => {
					let id = value;
					if (value[0] === "+") {
						id = createId();
						one.units.push(exampleUnit(value.slice(1), id));
					}
					one.ways[i].unit = id;
					speaker.unit = id;
				},
			}),
			spkCount({
				key: `count${i}`,
				label: "本数",
				min: 1,
				max: 8,
				get: (one) => one.ways[i]?.count ?? 1,
				put: (one, value) => (one.ways[i].count = value),
			}),
		);
		line.style.setProperty("--c", WAY_COLORS[i]);
		if (way.count > 1)
			line.append(
				spkChoice({
					key: `wire${i}`,
					label: "つなぎ方",
					options: Object.entries(WIRE_WORDS).filter(([value]) => value !== "mixed" || canMix(way.count)),
					get: (one) => one.ways[i]?.wire,
					put: (one, value) => (one.ways[i].wire = value),
				}),
				spkNote(() => (speaker.design.ways[i] ? `合わせて公称 ${ohmText(ohmsOfWay(speaker.design.ways[i]))}` : "")),
			);
		return line;
	});
	return [
		spkGroup(
			"構成",
			el("span", { className: "spkl", textContent: "音を何個の帯域に分けるか" }),
			choiceButtons({
				label: "音を何個の帯域に分けるか",
				options: [1, 2, 3, 4].map((n) => [n, `${n} ウェイ`]),
				chosen: count,
				onPick: (n) => n !== count && setWays(n),
				each: (button, n) => {
					button.dataset.spk = `ways:${n}`;
				},
			}),
			...ways,
		),
		unitEditor(),
	];
}

/** Puts a measured curve ("frd" or "zma") into a unit. */
async function takeMeasured(file, id, key) {
	try {
		if (file.size > 5_000_000) throw new Error("too large");
		const data = parseMeasured(await file.text());
		setDesign((design) => {
			const unit = design.units.find((one) => one.id === id);
			unit[key] = { name: file.name, ...data };
		});
		showToast(
			`${file.name} を読みました。${hzText(data.f[0])} から ${hzText(data.f.at(-1))} まで、${data.p ? "位相つき" : "位相なし（音圧から計算します）"}。`,
		);
	} catch {
		showToast(
			"このファイルから数値を読めませんでした。周波数、値、位相を1行ずつ並べた FRD か ZMA を選んでください。",
			true,
		);
	}
}
/** Files dropped on the page belong to the unit whose figures are open. */
async function dropMeasured(files) {
	for (const file of files) await takeMeasured(file, speaker.unit, /\.zma$/i.test(file.name) ? "zma" : "frd");
}

function unitEditor() {
	const { design } = speaker;
	const unit = design.units.find((one) => one.id === speaker.unit) ?? design.units[0];
	const tabs = el(
		"div",
		{ className: "spkunits", role: "group", ariaLabel: "ユニット" },
		...design.units.map((one) => {
			const used = design.ways.findIndex((way) => way.unit === one.id);
			const button = el("button", {
				textContent: one.name,
				onclick: () => {
					speaker.unit = one.id;
					renderSpeaker();
				},
			});
			button.dataset.spk = `tab${one.id}`;
			if (used >= 0) button.style.setProperty("--c", WAY_COLORS[used]);
			button.classList.toggle("unused", used < 0);
			setPressed(button, one.id === unit?.id);
			return button;
		}),
		el("button", { textContent: "＋ 新しいユニット", onclick: () => addUnit({ name: "新しいユニット", ts: {} }) }),
	);
	if (!unit) return spkGroup("ユニットの数値", tabs);
	const change = (edit, again = true) =>
		setDesign((one) => {
			const mine = one.units.find((other) => other.id === unit.id);
			edit(mine);
			// Once changed it is the person's own, not an example any more.
			mine.example = false;
			mine.name = mine.name.replace(/^(例|Example): /, "");
		}, again);
	const name = el("input", { type: "text", value: unit.name, ariaLabel: "ユニットの名前", maxLength: 60 });
	name.onchange = () => change((mine) => (mine.name = name.value.trim() || mine.name));
	const used = design.ways.some((way) => way.unit === unit.id);
	const field = (key) => {
		const [sign, title, hint] = FIGURE_WORDS[key];
		const solved = solveUnit(unit.ts);
		const input = el("input", {
			type: "text",
			inputMode: "decimal",
			className: "num",
			ariaLabel: `${sign} ${title}`,
		});
		input.dataset.spk = `ts-${key}`;
		const entered = unit.ts[key];
		input.value = entered ?? "";
		const known = solved.values[key];
		if (entered == null && known != null) input.placeholder = String(+known.toPrecision(3));
		const problem = solved.problems.find((one) => one.key === key);
		input.onchange = () => {
			// A figure is copied from a sheet as it stands there: "5,4" is 5.4, not 54.
			const digits = input.value.normalize("NFKC").replace(/[^\d.,e-]/gi, "");
			const typed = !input.value.trim() ? null : /\d/.test(digits) ? sheetNumber(digits) : Number.NaN;
			if (Number.isNaN(typed)) {
				input.value = entered ?? "";
				showToast("数字で入れてください。前の値に戻しました。", true);
				return;
			}
			change((mine) => {
				if (typed === null) delete mine.ts[key];
				else mine.ts[key] = typed;
				mine.rough = mine.rough.filter((other) => other !== key);
			});
		};
		const box = el(
			"label",
			{ className: `spkfig${problem ? " bad" : ""}`, title: hint },
			el("b", { textContent: sign }),
			el("small", { textContent: title }),
			el("span", {}, input, el("i", { textContent: UNIT_FIGURES[key].unit })),
		);
		if (entered == null && known != null)
			box.append(el("em", { textContent: solved.source[key] === "guessed" ? "見当" : "計算" }));
		else if (unit.rough.includes(key)) box.append(el("em", { textContent: "見当" }));
		return box;
	};
	/** Its measures as a piece of hardware: they place it on the front board and tell whether the cabinet is deep enough. */
	const fitField = (key) => {
		const [sign, title, hint] = FIT_WORDS[key];
		const input = el("input", {
			type: "text",
			inputMode: "decimal",
			className: "num",
			ariaLabel: `${sign} ${title}`,
		});
		input.dataset.spk = `fit-${key}`;
		input.value = unit.fit[key] || "";
		input.onchange = () => {
			const typed = parseNumber(input.value);
			change((mine) => (mine.fit[key] = Number.isFinite(typed) ? typed : 0));
		};
		return el(
			"label",
			{ className: "spkfig", title: hint },
			el("b", { textContent: sign }),
			el("small", { textContent: title }),
			el("span", {}, input, el("i", { textContent: "mm" })),
		);
	};
	const solved = solveUnit(unit.ts);
	const problems = solved.problems.map(problemText);
	const measured = (key, title, hint) => {
		const curve = unit[key];
		const pick = el("input", { type: "file", accept: ".frd,.zma,.txt,.csv", hidden: true });
		pick.onchange = () => pick.files[0] && takeMeasured(pick.files[0], unit.id, key);
		return el(
			"div",
			{ className: "spkfile" },
			el(
				"div",
				{},
				el("b", { textContent: title }),
				el("small", {
					textContent: curve ? `${curve.name}（${hzText(curve.f[0])}〜${hzText(curve.f.at(-1))}）` : hint,
				}),
			),
			el("button", { textContent: curve ? "入れかえる" : "読み込む", onclick: () => pick.click() }),
			...(curve ? [el("button", { textContent: "外す", onclick: () => change((mine) => (mine[key] = null)) })] : []),
			pick,
		);
	};
	const { ebp } = solved;
	return spkGroup(
		"ユニットの数値",
		tabs,
		el(
			"div",
			{ className: "bar spkname" },
			name,
			el("button", { textContent: "ほかのユニットに替える", onclick: () => openUnitPicker(null, unit) }),
			...(used
				? []
				: [
						el("button", {
							textContent: "消す",
							onclick: () => setDesign((one) => (one.units = one.units.filter((other) => other.id !== unit.id))),
						}),
					]),
		),
		unit.example
			? spkNote("これは例です。どの製品のものでもありません。お使いのユニットのデータシートの数値に替えてください。")
			: null,
		unit.source ? sourceLine(unit.source) : null,
		solved.missing.length && design.ways[0]?.unit === unit.id
			? el("p", { className: "spkwarn", textContent: lackingText(solved) })
			: null,
		...problems.map((text) => el("p", { className: "spkwarn", textContent: text })),
		el(
			"div",
			{ className: "spkfigs" },
			...["fs", "qts", "qes", "qms", "vas", "sd", "re", "xmax", "z", "pe"].map(field),
		),
		el("div", { className: "spkfigs" }, ...Object.keys(FIT_WORDS).map(fitField)),
		spkNote("分かる分だけで大丈夫です。薄い数字は、ほかの数値から計算したものです。"),
		ebp
			? el(
					"p",
					{ className: "spkebp" },
					el("b", { textContent: `EBP ${Math.round(ebp)}` }),
					` ${ebp < 50 ? "密閉に向く数値です。" : ebp > 100 ? "バスレフやホーンに向く数値です。" : "密閉にも、バスレフにも使えます。"}（Fs ÷ Qes。50 より下は密閉、100 より上はバスレフ、という目安）`,
					...(solved.efficiency ? [` 能率は 1 W で ${(solved.efficiency * 100).toFixed(1)} %。`] : []),
				)
			: null,
		spkFold(
			"more",
			"ほかの数値と測定ファイル",
			el("div", { className: "spkfigs" }, ...["le", "bl", "mms", "cms", "spl", "size", "fhi", "vd"].map(field)),
			measured("frd", "周波数特性（FRD）", "測った音圧。2.83 V、1 m のもの"),
			measured("zma", "インピーダンス（ZMA）", "測ったインピーダンス"),
		),
	);
}
