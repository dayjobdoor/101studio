// Step three: the crossover. Where the ways part, how loud each is, and what else stands before a unit.

function networkPanel() {
	const { design } = speaker;
	const count = design.ways.length;
	const passive = design.net.kind === "passive";
	const kind = spkGroup(
		"分け方",
		spkChoice({
			key: "kind",
			label: "どこで分けるか",
			options: [
				["passive", "箱の中の部品で", "アンプ1台。コイルとコンデンサーで分ける"],
				["active", "アンプの前で", "チャンネルデバイダーか DSP で分け、帯域ごとにアンプを使う"],
			],
			get: (one) => one.net.kind,
			put: (one, value) => {
				one.net.kind = value;
				if (value === "passive") for (const way of one.ways) way.pad = Math.min(0, way.pad);
			},
		}),
		spkChoice({
			key: "amp",
			label: "アンプが鳴らせる、いちばん低い公称 Ω",
			options: [2, 4, 8].map((n) => [n, `${n} Ω`]),
			get: (one) => one.net.amp,
			put: (one, value) => (one.net.amp = value),
			again: false,
		}),
	);
	if (count < 2)
		return [
			kind,
			spkGroup(
				"クロスオーバー",
				spkNote(
					"この設計は1ウェイなので、分ける所がありません。「ユニット」でウェイを増やすと、ここで分け方を決められます。",
				),
			),
			wayPanel(0),
		];
	const crossings = design.cross.map((cross, i) =>
		spkGroup(
			count > 2 ? `${wayName(i, count)}と${wayName(i + 1, count)}のあいだ` : "クロスオーバー",
			spkSlider({
				key: `cross${i}`,
				label: "分ける高さ",
				min: 30,
				max: 18_000,
				log: true,
				color: WAY_COLORS[i + 1],
				format: hzText,
				get: (one) => one.cross[i]?.f ?? 1000,
				put: (one, value) => moveCross(one, i, value),
			}),
			spkSelect({
				key: `kind${i}`,
				label: "形",
				options: Object.entries(FILTER_WORDS).map(([value, [name]]) => [value, name]),
				get: (one) => one.cross[i]?.kind,
				put: (one, value) => (one.cross[i].kind = value),
			}),
			spkChoice({
				key: `order${i}`,
				label: "1オクターブごとに下がる量",
				options: FILTER_ORDERS[cross.kind].map((order) => [order, `${order * 6} dB`]),
				get: (one) => one.cross[i]?.order,
				put: (one, value) => (one.cross[i].order = value),
				again: false,
			}),
			spkNote(FILTER_WORDS[cross.kind][1] + "。"),
		),
	);
	const helpers = el(
		"div",
		{ className: "spkadvice two" },
		el(
			"button",
			{ onclick: matchLevels },
			el("b", { textContent: "帯域をそろえる" }),
			el("small", { textContent: passive ? "大きい帯域を抵抗で下げる" : "帯域ごとの音量を合わせる" }),
		),
		el(
			"button",
			{ onclick: matchPolarity },
			el("b", { textContent: "＋−を合わせる" }),
			el("small", { textContent: "クロスで打ち消さない向きにする" }),
		),
	);
	const tabs = choiceButtons({
		label: "帯域",
		options: design.ways.map((_, i) => [i, wayName(i, count)]),
		chosen: speaker.way,
		onPick: (i) => {
			speaker.way = i;
			renderSpeaker();
		},
		each: (button, i) => {
			button.dataset.spk = `way${i}`;
			button.style.setProperty("--c", WAY_COLORS[i]);
		},
	});
	return [
		kind,
		...crossings,
		spkGroup("帯域ごと", helpers, tabs),
		wayPanel(speaker.way),
		passive
			? spkGroup(
					"部品の値",
					spkChoice({
						key: "values",
						label: "計算のしかた",
						options: [
							["fit", "実際のユニットに合わせる", "ユニットのインピーダンスで、ねらいの形になるまで値を動かす"],
							["book", "教科書の式", "ユニットを抵抗とみなす"],
						],
						get: (one) => one.net.values,
						put: (one, value) => (one.net.values = value),
					}),
					design.net.values === "book" && design.ways.some((way) => way.step)
						? spkNote(
								"教科書の式には、箱の段差を直す部品の影響が入っていません。そのぶん、高い音の止まり方がねらいからずれます。ずれは、グラフの「理想のフィルター」の線で見られます。",
							)
						: null,
					spkChoice({
						key: "round",
						label: "売っている値に丸める",
						options: [
							["E12", "E12"],
							["E24", "E24"],
							["exact", "丸めない"],
						],
						get: (one) => one.net.round,
						put: (one, value) => (one.net.round = value),
						again: false,
					}),
					spkSlider({
						key: "dcr",
						label: "コイルの線の抵抗（1 mH あたり）",
						min: 0,
						max: 1.5,
						digits: 2,
						format: (v) => `${v.toFixed(2)} Ω`,
						get: (one) => one.net.dcr,
						put: (one, value) => (one.net.dcr = value),
					}),
					design.ways.some((way) => Object.keys(way.own).length)
						? el("button", {
								className: "spkwide",
								textContent: "自分で決めた部品の値を、計算の値に戻す",
								onclick: () => setDesign((one) => one.ways.forEach((way) => (way.own = {}))),
							})
						: null,
				)
			: null,
	].filter(Boolean);
}

function matchLevels() {
	const pads = levelPads(speaker.result);
	setDesign((design) => {
		for (const [i, way] of design.ways.entries()) way.pad = pads[i];
	});
	showToast("いちばん小さい帯域に、ほかの音量を合わせました。");
}
function matchPolarity() {
	const flips = bestPolarity(speaker.result);
	const same = speaker.design.ways.every((way, i) => way.flip === flips[i]);
	setDesign((design) => {
		for (const [i, way] of design.ways.entries()) way.flip = flips[i];
	});
	showToast(
		same ? "いまの向きで、いちばんよく足されています。" : "クロスオーバーでいちばんよく足される向きにしました。",
	);
}

function wayPanel(i) {
	const { design } = speaker;
	const way = design.ways[i];
	if (!way) return spkGroup("");
	const passive = design.net.kind === "passive";
	const single = design.ways.length < 2;
	const slide = (key, label, min, max, format, hint, digits = 3, none = 0) =>
		spkSlider({
			key: `${key}${i}`,
			label,
			hint,
			min,
			max,
			digits,
			color: WAY_COLORS[i],
			format,
			get: (one) => one.ways[i]?.[key] ?? 0,
			// What the label calls none is none, not a hair's breadth.
			put: (one, value) => (one.ways[i][key] = Math.abs(value) < none ? 0 : value),
		});
	const flag = (key, label, hint) =>
		spkSwitch({
			key: `${key}${i}`,
			label,
			hint,
			get: (one) => one.ways[i]?.[key],
			put: (one, value) => (one.ways[i][key] = value),
		});
	const box = spkGroup(
		"",
		slide(
			"pad",
			passive ? "音を下げる" : "音量",
			-24,
			passive ? 0 : 12,
			(v) => (Math.abs(v) < 0.05 ? "0 dB" : dbText(v)),
			passive ? "抵抗2本で下げます" : "",
		),
		single ? null : flag("flip", "＋と−を逆につなぐ"),
		passive
			? flag(
					"zobel",
					"コイルの影響を消す（ゾーベル）",
					"高い音でインピーダンスが上がるのを、抵抗とコンデンサーで平らにします",
				)
			: null,
		passive && i > 0 ? flag("peak", "共振の山を消す", "共振でインピーダンスが上がるのを、平らにします") : null,
		passive && i === 0
			? flag(
					"step",
					"箱の段差を直す（バッフルステップ）",
					"床や壁から離して置くと低音が 6 dB 弱くなるので、その分だけ上を下げます",
				)
			: null,
		passive
			? spkSwitch({
					key: `notch${i}`,
					label: "山をけずる（ノッチ）",
					hint: "決まった高さの出っぱりだけを下げます",
					get: (one) => one.ways[i]?.notch,
					put: (one, value) => (one.ways[i].notch = value ? { f: 3000, db: 4, q: 2 } : null),
				})
			: null,
		...(passive && way.notch
			? [
					["f", "けずる高さ", 60, 18_000, hzText, true],
					["db", "けずる量", 0.5, 15, (v) => dbText(-v), false],
					["q", "せまさ (Q)", 0.4, 10, (v) => v.toFixed(1), true],
				].map(([key, label, min, max, format, log]) =>
					spkSlider({
						key: `notch-${key}${i}`,
						label,
						min,
						max,
						log,
						format,
						color: WAY_COLORS[i],
						get: (one) => one.ways[i]?.notch?.[key] ?? min,
						put: (one, value) => one.ways[i].notch && (one.ways[i].notch[key] = value),
					}),
				)
			: []),
		i > 0 && solveUnit(design.units.find((unit) => unit.id === way.unit)?.ts).complete
			? slide(
					"vol",
					"このユニットだけの部屋（1本あたり）",
					0,
					100,
					(v) => (v < 0.2 ? "なし（壁に付けた状態）" : literText(v)),
					"箱の中に作る、閉じた小さな部屋",
					3,
					0.2,
				)
			: null,
		spkFold(
			`place${i}`,
			"位置と時間",
			passive ? null : slide("delay", "遅らせる", 0, 10, (v) => `${v.toFixed(2)} ms`, "DSP の遅れ"),
			slide(
				"back",
				"音の出る所の奥行き",
				-100,
				400,
				(v) => `${Math.round(v)} mm`,
				"前板から何 mm 奥で音が生まれるか。ウーファーのコーンの奥や、ホーンの長さ",
			),
			slide("up", "耳からの高さの差", -1500, 1500, (v) => `${Math.round(v)} mm`),
			i
				? null
				: spkSlider({
						key: "far",
						label: "聴く距離",
						min: 1,
						max: 20,
						log: true,
						format: (v) => `${v.toFixed(1)} m`,
						get: (one) => one.net.far,
						put: (one, value) => (one.net.far = value),
					}),
		),
	);
	box.style.setProperty("--c", WAY_COLORS[i]);
	return box;
}

/** What to buy: [name, value, how many for one loudspeaker, note]. */
function partsToBuy() {
	const { result, design, watts } = speaker;
	const count = design.ways.length;
	const rows = [];
	for (const [i, { unit, way, elements }] of result.ways.entries()) {
		rows.push([wayName(i, count), unit.name, way.count, ""]);
		if (!i && design.box.type === "passive") rows.push(passiveToBuy(result.box.pr));
		for (const element of elements)
			for (const part of element.parts) {
				const heat = watts[i].parts[`${element.id}.${part.k}`];
				const off = part.v / part.exact - 1;
				rows.push([
					`${wayName(i, count)}の${PART_NAMES[part.k]}`,
					partText(part.k, part.v),
					1,
					[
						PART_ROLES[element.role],
						Math.abs(off) >= 0.005
							? `計算は ${partText(part.k, part.exact)}（${off > 0 ? "+" : "−"}${Math.abs(off * 100).toFixed(0)}%）`
							: "",
						// Three times what pink noise makes of it: resistors in a closed box run hot.
						part.k === "R" && heat
							? `${wattText(Math.max(1, heat))} の熱。${wattText(niceWatts(heat * 3))} 以上のもの`
							: "",
						part.k === "L" ? `線の抵抗 ${part.r.toFixed(2)} Ω で計算` : "",
					]
						.filter(Boolean)
						.join("、"),
				]);
			}
	}
	return [...rows, ...wiringToBuy(result)];
}
const passiveToBuy = ({ n, sd, vas, fs, xmax, add }) => [
	"パッシブラジエーター",
	`Sd ${Math.round(sd)} cm², Vas ${literText(vas)}, Fs ${hzText(fs)}`,
	Math.round(n),
	`Xmax ${+xmax.toFixed(1)} mm、重り ${Math.round(add)} g ずつ`,
];
const niceWatts = (watts) => [5, 10, 20, 50, 100, 200].find((one) => one >= watts) ?? Math.ceil(watts / 100) * 100;
