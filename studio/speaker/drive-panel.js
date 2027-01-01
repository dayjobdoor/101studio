// Amplifier and cable in the last step: how loud and how far, what that asks of an amplifier, which ones have it, what the
// cable takes away, and the matrix connection.

const USE_WORDS = { home: "家庭用", pa: "PA 用" };
const FIT_TEXTS = { good: "合う", few: "少なめ", many: "余る" };

const loadsNow = () => drivenLoads(speaker.result, speaker.figures);
const loadName = ({ way }) => (way === null ? "" : wayName(way, speaker.design.ways.length));
const smallOhms = (v) => `${v.toFixed(v < 0.1 ? 3 : 2)} Ω`;
const cableText = (net) => `CANARE ${net.cable}、${+net.cord.toFixed(1)} m`;

function driveControls() {
	return spkGroup(
		"アンプとケーブル",
		spkSlider({
			key: "loud",
			label: "聴く大きさ（ふだんの平均）",
			hint: "聴く場所での音圧。話し声が 60 dB、大きめに聴く音楽が 85 dB くらい",
			min: 65,
			max: 115,
			format: (v) => `${Math.round(v)} dB`,
			get: (one) => one.net.loud,
			put: (one, value) => (one.net.loud = Math.round(value)),
			marks: [
				["静か 70", 70],
				["ふつう 80", 80],
				["大きめ 85", 85],
				["会場 100", 100],
			],
		}),
		spkNote(() =>
			speaker.design.net.loud > 90
				? "85 dB を超える大きさは、長く聴くほど耳を傷めます。100 dB なら15分ほどが目安です。"
				: "",
		),
		spkSlider({
			key: "drive-far",
			label: "聴く距離",
			min: 1,
			max: 20,
			log: true,
			format: (v) => `${v.toFixed(1)} m`,
			get: (one) => one.net.far,
			put: (one, value) => (one.net.far = value),
		}),
		spkSelect({
			key: "cable",
			label: "スピーカーケーブル",
			options: Object.entries(SPEAKER_CABLES).map(([name, { mm2 }]) => [
				name,
				`CANARE ${name}（${mm2.toFixed(1)} mm²）${name === "4S8" ? " 定番" : ""}`,
			]),
			get: (one) => one.net.cable,
			put: (one, value) => (one.net.cable = value),
			again: false,
		}),
		spkSlider({
			key: "cord",
			label: "ケーブルの長さ（片道）",
			min: 0.5,
			max: 60,
			log: true,
			digits: 2,
			format: (v) => `${+v.toFixed(1)} m`,
			get: (one) => one.net.cord,
			put: (one, value) => (one.net.cord = value),
		}),
		spkFold(
			"matrix",
			"マトリックスでつなぐ",
			spkSwitch({
				key: "matrix",
				label: "左右の差だけを鳴らす2本をつなぐ",
				hint: "ライブ録音の響きや拍手が、部屋に広がって聞こえます。ふつうのスピーカーに足して使います",
				get: (one) => one.net.matrix,
				put: (one, value) => (one.net.matrix = value),
			}),
			spkNote(
				"長岡鉄男氏は1980年に、L−R、L、R、R−L の4本を1つの箱に収めた MX-1 を発表しました。ここで扱うのは、差を鳴らす2本だけの、いちばん簡単なつなぎ方です。",
			),
		),
	);
}

/** One line on the watts, for a load. */
function wattsText({ need, most, tooMany, can }) {
	const { net } = speaker.design;
	const wanted = `平均 ${Math.round(net.loud)} dB を ${net.far.toFixed(1)} m で聴くには ${wattText(need)}`;
	if (!most) return `${wanted}。許容入力が分からないので、上の限りは出せません。`;
	return need > most
		? `${wanted} 要りますが、ユニットが受けられるのは ${wattText(most)} です。平均 ${Math.floor(can)} dB までにしてください。`
		: `${wanted}。${wattText(tooMany)} を超えるアンプは、音量を上げすぎるとユニットを傷めます。`;
}
/** What a design's level means, in words. */
function levelText({ sens, nominal }) {
	const one = sens + 10 * Math.log10(nominal / 8);
	const { far } = speaker.design.net;
	const there = one - 20 * Math.log10(far);
	const watt =
		Math.abs(nominal - 8) < 0.05
			? "公称 8 Ω では、ちょうど 1 W にあたります。"
			: `公称 ${ohmText(nominal)} では ${wattText(8 / nominal)} にあたり、1 W に直すと ${one.toFixed(1)} dB です。`;
	return `能率 ${sens.toFixed(1)} dB は、2.83 V を入れて 1 m で聴いたときの値です。${watt}1 W の音は、${far.toFixed(1)} m では ${there.toFixed(1)} dB になります（直接届く音だけ。部屋では響きの分だけ大きくなります）。`;
}
function cableTexts(result) {
	const { net } = result.design;
	const { nominal } = result;
	const { ohms, loss, tilt, damping, q } = cableEffect(result);
	const best = cableFor(nominal, net.cord);
	const reach = cableReach(net.cable, nominal);
	const thicker = best && SPEAKER_CABLES[best].mm2 > SPEAKER_CABLES[net.cable].mm2;
	return {
		ohms,
		loss,
		tilt,
		damping,
		q,
		advice: thicker
			? `この長さなら ${best} を。${net.cable} は、公称 ${ohmText(nominal)} では ${reach.toFixed(0)} m までが目安です。`
			: best
				? `${net.cable} で足ります。公称 ${ohmText(nominal)} なら ${reach.toFixed(0)} m までが目安です。`
				: "この長さでは、どの太さでも目安を超えます。アンプをスピーカーの近くに置いてください。",
		fine: !!best && !thicker,
	};
}

function drivePanel() {
	const box = el("div", { className: "spkdrive" });
	spkLive(() => {
		const { result, design } = speaker;
		if (!result) return;
		const loads = loadsNow();
		box.replaceChildren(
			...loads.map((load) => {
				const rows = amplifiersFor(load);
				return el(
					"section",
					{},
					...(load.way === null ? [] : [el("h4", { textContent: `${loadName(load)}のアンプ` })]),
					driveTiles(load),
					el("p", { className: "spknote", textContent: wattsText(load) }),
					rows.length
						? el("div", { className: "spkscroll" }, amplifierTable(rows, load))
						: el("p", {
								className: "spkwarn",
								textContent: `公称 ${ohmText(load.nominal)} を鳴らせるアンプが、この一覧にありません。つなぎ方を変えて、4 Ω 以上にしてください。`,
							}),
				);
			}),
			el("p", { className: "spknote", textContent: levelText(loads[0]) }),
			el("p", {
				className: "spknote",
				textContent:
					"必要な W は、音楽の瞬間の山のために平均より 12 dB 上まで見ています。アンプの値はメーカーの製品ページのもので、測り方はメーカーごとに違います。",
			}),
			el("h4", { textContent: `スピーカーケーブル: ${cableText(design.net)}` }),
			cableTiles(result),
		);
	});
	return el("div", { className: "panel" }, el("h3", { textContent: "アンプとケーブル" }), box);
}
const factTile = (name, value, note, state = "") => {
	const tile = el(
		"div",
		{},
		el("small", { textContent: name }),
		el("b", { textContent: value }),
		el("span", { textContent: note }),
	);
	tile.dataset.note = state;
	return tile;
};
const driveTiles = ({ need, most, tooMany, nominal, lowest }) =>
	el(
		"div",
		{ className: "spktiles facts" },
		factTile(
			"アンプの出力",
			most && need < tooMany ? `${wattText(need)}〜${wattText(tooMany)}` : wattText(tooMany ?? need),
			`公称 ${ohmText(nominal)} のとき`,
			most && need > most ? "care" : "",
		),
		factTile("許容入力", most ? wattText(most) : "–", most ? "続けて入れられる電力" : "公表されていません"),
		factTile(
			"最も低い負荷",
			ohmText(lowest),
			lowest >= nominal * 0.8 ? `公称 ${ohmText(nominal)} の範囲` : `公称 ${ohmText(nominal)} より低め`,
			lowest >= speaker.design.net.amp * 0.8 ? "" : "bad",
		),
	);
const amplifierTable = (rows, { nominal }) =>
	el(
		"table",
		{ className: "spktable amps" },
		el(
			"thead",
			{},
			el(
				"tr",
				{},
				...["アンプ", "8 / 4 Ω", `${+nominal.toFixed(1)} Ω では`, "負荷", ""].map((name) =>
					el("th", { textContent: name, scope: "col" }),
				),
			),
		),
		el(
			"tbody",
			{},
			...rows.map(({ name, use, w8, w4, least, digital, watts, fits }) => {
				const mark = el("em", { textContent: FIT_TEXTS[fits] });
				mark.dataset.fits = fits;
				return el(
					"tr",
					{},
					el(
						"td",
						{},
						el("b", { textContent: name }),
						el("small", { textContent: `${USE_WORDS[use]}${digital ? "、D 級" : ""}` }),
					),
					el("td", { textContent: `${w8} / ${w4 ?? "–"} W` }),
					el("td", { textContent: wattText(watts) }),
					el("td", { textContent: `${least} Ω〜` }),
					el("td", {}, mark),
				);
			}),
		),
	);
function cableTiles(result) {
	const { ohms, loss, tilt, damping, q, advice, fine } = cableTexts(result);
	return el(
		"div",
		{},
		el(
			"div",
			{ className: "spktiles facts" },
			factTile("往復の抵抗", smallOhms(ohms), "4本の線を2本ずつ並列に"),
			factTile("失う音量", `${loss.toFixed(2)} dB`, `目安は ${CABLE_LIMIT} dB まで`, fine ? "" : "care"),
			factTile(
				"高さごとの差",
				`${tilt.toFixed(2)} dB`,
				result.ways.length > 1 ? "帯域のつながりも含む" : "インピーダンスの山と谷で",
			),
			factTile(
				"ダンピング",
				damping.toFixed(0),
				q ? `低音のユニットの Q0 は ${q[0].toFixed(3)} から ${q[1].toFixed(3)} に` : "アンプを 200 として",
			),
		),
		el("p", { className: fine ? "spknote" : "spkwarn", textContent: advice }),
		el("p", {
			className: "spknote",
			textContent:
				"ケーブルで変わるのは、太さと長さで決まる抵抗の分だけです。抵抗が小さければ、銘柄や材質による差は、この計算には出てきません。プレーヤーやミキサーからアンプまでの線は、CANARE L-4E6S が定番です。",
		}),
	);
}

// MARK: the matrix

/** Both units between the two red terminals, the second one turned round. SVG. */
function matrixDrawing() {
	const ink = "var(--ink)";
	const dim = "var(--mute)";
	const text = (x, y, words, more = "") =>
		`<text x="${x}" y="${y}" font-size="13" fill="${ink}" text-anchor="middle" ${more}>${svgText(words)}</text>`;
	const post = (y, color, name) =>
		`<circle cx="96" cy="${y}" r="6" fill="${color}" stroke="${dim}"/><text x="82" y="${y + 4.5}" font-size="13" fill="${ink}" text-anchor="end">${svgText(name)}</text>`;
	const cone = (x, y, name) =>
		`<path d="M${x} ${y - 10}h12v20h-12zM${x + 12} ${y - 10}l14-13v46l-14-13z" fill="#2b2e35" stroke="${ink}" stroke-width="1.5"/>${text(x + 66, y + 5, name)}`;
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 430 190" class="spkmatrix" width="470" role="img" aria-label="${svgText("つなぎ方の図。左の＋から1本目の＋、1本目の−から2本目の−、2本目の＋から右の＋へ")}">
<rect x="8" y="16" width="102" height="158" rx="8" fill="none" stroke="${dim}"/>
${post(44, "#ff5648", "左 ＋")}${post(74, "#15171b", "左 −")}${post(116, "#15171b", "右 −")}${post(146, "#ff5648", "右 ＋")}
<g fill="none" stroke="#ff8d82" stroke-width="2"><path d="M102 44H250"/><path d="M102 146H250"/></g>
<path d="M250 64H222V126H250" fill="none" stroke="${dim}" stroke-width="2"/>
${cone(250, 54, "左 − 右")}${cone(250, 136, "右 − 左")}
${text(240, 38, "＋")}${text(240, 80, "−")}${text(240, 118, "−")}${text(240, 164, "＋")}
${text(172, 98, "− と − を結ぶ", 'opacity=".8" font-size="11.5"')}</svg>`;
}
function matrixPanel() {
	const words = el("div", { className: "spkdrive" });
	spkLive(() => {
		const { result } = speaker;
		if (!result) return;
		const each = result.nominal;
		const { alone, beside } = matrixLoads(each, each);
		words.replaceChildren(
			el(
				"div",
				{ className: "spktiles facts" },
				factTile("この2本だけ", ohmText(alone), "片側のアンプから見た、いちばん低い値"),
				factTile(
					"ふつうの2本と一緒に",
					ohmText(beside),
					`公称 ${ohmText(each)} の左右のスピーカーに足したとき`,
					beside < speaker.design.net.amp ? "bad" : "",
				),
			),
			el("p", {
				className: "spknote",
				textContent:
					"2本は、左右の信号の差の半分ずつを、互いに逆向きに鳴らします。まん中の歌やベースは左右で同じなので、ほとんど出ません。モノラルの曲では鳴りません。低い値になるのは、左右が正反対の信号のときです。",
			}),
			el("p", {
				className: "spkwarn",
				textContent: `左右のマイナス端子が中でつながっていないアンプ（BTL、ブリッジ接続など）では使わないでください。差が正しく取れず、つなぎ方しだいで壊れます。このスタジオの一覧では ${AMPLIFIERS.filter(
					({ apart }) => apart,
				)
					.map(({ name }) => name)
					.join("、")} がそうです。ほかのアンプも説明書で確かめてから、小さな音で始めてください。`,
			}),
		);
	});
	const drawing = el("div", { className: "spkcutaway" });
	drawing.innerHTML = matrixDrawing();
	return el("div", { className: "panel" }, el("h3", { textContent: "マトリックスのつなぎ方" }), drawing, words);
}

/** Terminals, wire and cable of one loudspeaker, for the list of things to buy. */
function wiringToBuy(result) {
	const { net } = result.design;
	const loud = result.ways.some(({ solved, way }) => (solved.values.pe ?? 0) * way.count >= 150);
	return [
		[
			"ターミナル",
			loud ? "スピコン（NL4）の受け口" : "バナナプラグの入るねじ式",
			1,
			loud ? "大きな電力でも触れず、抜けにくい" : "裏板に付ける。すき間から空気がもれないように",
		],
		["箱の中の線", "1.25 mm² くらいの、より線", "–", "CANARE 4S6 でもよい。2本ずつ並列で 1 mm²"],
		["スピーカーケーブル", `CANARE ${net.cable}`, `${+net.cord.toFixed(1)} m`, "4本の線を2本ずつ並列にまとめて使う"],
	];
}
/** Amplifier and cable for the design sheet. */
function driveLines(result) {
	const { net } = result.design;
	const { ohms, loss, damping, advice } = cableTexts(result);
	const loads = loadsNow();
	return [
		...loads.flatMap((load) => [
			`${load.way === null ? "アンプ" : `${loadName(load)}のアンプ`}: ${wattsText(load)}`,
			`  負荷: 公称 ${ohmText(load.nominal)}、最も低い所で ${ohmText(load.lowest)}`,
			`  この条件に近いもの: ${
				amplifiersFor(load)
					.filter(({ fits }) => fits === "good")
					.map(({ name, watts }) => `${name}（${wattText(watts)}）`)
					.join("、") || "一覧にありません"
			}`,
		]),
		levelText(loads[0]),
		`スピーカーケーブル: ${cableText(net)}。往復 ${smallOhms(ohms)}、失う音量 ${loss.toFixed(2)} dB、ダンピング ${damping.toFixed(0)}。${advice}`,
		net.matrix
			? "マトリックス: 左の＋、1本目の＋、1本目の−、2本目の−、2本目の＋、右の＋ の順につなぐ。BTL（ブリッジ接続）のアンプでは使わない"
			: null,
	];
}
