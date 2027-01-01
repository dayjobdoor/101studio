// Choosing a unit: from the catalog, from the address of its maker's page or PDF, or from pasted text.

const PICKER_TABS = { catalog: "一覧から選ぶ", address: "ページから読む", paste: "貼り付ける" };
/** Which kinds suit a way: the lowest one needs a cabinet's figures. */
const kindsForWay = (i, count) =>
	i === 0 ? ["full", "woofer", "coax"] : i === count - 1 ? ["tweeter", "horn", "full"] : ["mid", "full", "woofer"];
const PICKER_SIZES = { "": [0, 1000], small: [0, 11.5], middle: [11.5, 18], large: [18, 28], huge: [28, 1000] };

/** What the catalog shows, by what is asked: {text, maker, kind, size, now}. */
function unitsMatching({ text = "", maker = "", kind = "", size = "", now = false }) {
	const words = foldText(text).split(/\s+/).filter(Boolean);
	const kinds = kind ? kind.split(" ") : null;
	const [least, most] = PICKER_SIZES[size];
	return UNIT_CATALOG.filter(
		(unit) =>
			(!maker || unit.maker === maker) &&
			(!kinds || kinds.includes(unit.kind)) &&
			(!now || unit.now) &&
			unit.cm >= least &&
			unit.cm < most &&
			words.every((word) => foldText(`${unit.maker} ${unit.name} ${unit.cm}cm`).includes(word)),
	);
}

/** Which cabinet a unit's own figures ask for, in a word; nothing for one that needs none. */
function cabinetForUnit(solved) {
	if (!solved.complete) return "";
	if (solved.ebp < 50) return "密閉向き";
	return solved.ebp > 100 ? "バスレフ、ホーン向き" : "密閉、バスレフ向き";
}

/** Puts `unit` into way `i`, or in the place of the unit `id` when no way is meant; the cabinet follows the lowest way's. */
function takeUnit(unit, way, id = null) {
	const made = { ...unit, id: createId() };
	/** What else follows from the choice, to be said. */
	const also = [];
	setDesign((design) => {
		if (way === null) {
			const at = design.units.findIndex((one) => one.id === id);
			design.units[at] = { ...made, id };
		} else {
			const before = design.ways[way].unit;
			design.units.push(made);
			design.ways[way].unit = made.id;
			// The one that was there goes, unless another way plays it or it is the person's own.
			const old = design.units.find((one) => one.id === before);
			if (old && (old.example || old.source) && !design.ways.some((one) => one.unit === before))
				design.units = design.units.filter((one) => one !== old);
		}
		const lowest = way === 0 || design.ways[0]?.unit === id;
		if (lowest && !solveUnit(made.ts).complete) also.push("低音の計算に要る数値が足りないので、箱は前のままです。");
		else if (lowest) {
			// What a large unit takes would burn a small one, and what a small one takes says nothing of a large one.
			const most = (solveUnit(made.ts).values.pe ?? 0) * (design.ways[0]?.count ?? 1);
			const { watts } = design.net;
			if (most) design.net.watts = watts > most ? most : watts < most / 10 ? +(most / 4).toPrecision(2) : watts;
			if (design.net.watts !== watts) also.push(`アンプの出力は ${design.net.watts} W にしました。`);
			also.push("箱の大きさ、共振、ポートも、このユニットに合わせました。");
			suitBox(design, design.box.type);
			if (design.box.type === "vented") setPortArea(design, quietPort(cleanDesign(design)).area);
		}
		if (design.ways.length > 1) {
			also.push("ユニットごとの音量と極性も合わせ直しました。");
			matched(cleanDesign(design)).ways.forEach(({ pad, flip }, i) => {
				Object.assign(design.ways[i], { pad, flip });
			});
		}
	});
	speaker.unit = way === null ? id : made.id;
	renderSpeaker();
	showToast([`「${unit.name}」にしました。`, ...also].join(" "));
}

/** The figures of a unit as one reads them on a data sheet, and where they are from. */
function unitFacts({ ts, fit = {}, rough = [], source = "" }) {
	const solved = solveUnit(ts);
	const chips = ["fs", "qts", "qes", "qms", "vas", "sd", "re", "xmax", "spl", "fhi", "pe", "z"]
		.filter((key) => solved.values[key] !== undefined)
		.map((key) => {
			const given = ts[key] !== undefined && !rough.includes(key);
			return el(
				"span",
				{
					className: given ? "" : "guess",
					title: given ? "" : "この数値は、ほかの数値から計算したか、見積もったものです",
				},
				el("b", { textContent: FIGURE_WORDS[key][0] }),
				` ${+solved.values[key].toPrecision(3)} ${UNIT_FIGURES[key].unit}`,
			);
		});
	const mounting = [
		fit.cut && `取付穴 ${Math.round(fit.cut)} mm`,
		fit.outer && `外径 ${Math.round(fit.outer)} mm`,
		fit.deep && `奥行き ${Math.round(fit.deep)} mm`,
	].filter(Boolean);
	return [
		el("div", { className: "spkchips" }, ...chips),
		mounting.length ? el("p", { className: "spknote", textContent: `${mounting.join("、")}。` }) : null,
		...solved.problems.map((one) => el("p", { className: "spkwarn", textContent: problemText(one) })),
		source ? sourceLine(source) : null,
	].filter(Boolean);
}
/** The address a unit's figures are from. The page can't open it by itself: it is copied. */
const sourceLine = (source) =>
	el(
		"p",
		{ className: "spksource" },
		el("span", { textContent: "出典" }),
		el("code", { textContent: source.replace(/^https:\/\/(www\.)?/, "") }),
		el("button", {
			textContent: "アドレスをコピー",
			onclick: () => {
				try {
					copyText(source);
					showToast("アドレスをコピーしました。");
				} catch {
					showToast("コピーできませんでした。", true);
				}
			},
		}),
	);

/** What a page that was read could not be: words for what the Mac's side answers. */
const SHEET_FETCH_WORDS = [
	[/pictures only/, "この PDF は文字のない画像です。数値を見ながら、手で入れてください。"],
	[/no page and no PDF/, "ページでも PDF でもありませんでした。"],
	[/not on the public|only https|not an address/, "https:// で始まる、公開されたページのアドレスを入れてください。"],
	[
		/answered (40[13]|429)/,
		"このサイトは、アプリからの読み取りを断っています。ページを開いて、仕様の部分を貼り付けてください。",
	],
	[/answered 404/, "そのページは見つかりませんでした。アドレスを確かめてください。"],
	[/5 MB/, "ファイルが大きすぎます（5 MB まで）。"],
	[/15 seconds/, "サーバーの返事がありません。しばらくしてから試してください。"],
];

function openUnitPicker(way, unit = null) {
	const count = speaker.design.ways.length;
	const wanted = {
		text: "",
		maker: "",
		kind: way === null ? "" : kindsForWay(way, count).join(" "),
		size: "",
		now: false,
	};
	let chosen = null;
	const use = el("button", { textContent: "このユニットを使う", className: "on hot", disabled: true });
	const facts = el("div", { className: "spkfacts", role: "status" });
	const choose = (next) => {
		chosen = next;
		use.disabled = !next;
		facts.replaceChildren(
			...(next
				? [el("b", { textContent: next.name }), ...unitFacts(next)]
				: [el("p", { className: "spknote", textContent: "ユニットを選ぶと、ここに数値が出ます。" })]),
		);
	};
	const dialog = el("dialog", { id: "spkPicker", ariaLabel: "ユニットを選ぶ" });
	use.onclick = () => {
		dialog.close();
		takeUnit(chosen, way, unit?.id);
	};
	const pages = {
		catalog: () => catalogPage(wanted, choose, () => use.click()),
		address: () => addressPage(choose),
		paste: () => pastePage(choose),
	};
	const page = el("div", { className: "spkpage" });
	const tabs = choiceButtons({
		label: "選び方",
		options: Object.entries(PICKER_TABS).filter(([tab]) => tab !== "address" || pi.desk),
		chosen: "catalog",
		onPick: (tab) => show(tab),
		each: (button, tab) => {
			button.dataset.tab = tab;
		},
	});
	const show = (tab) => {
		for (const button of tabs.querySelectorAll("button")) setPressed(button, button.dataset.tab === tab);
		choose(null);
		page.replaceChildren(...pages[tab]());
		page.querySelector("input,textarea")?.focus();
	};
	dialog.append(
		el(
			"header",
			{},
			el("h2", {
				textContent: way === null ? `「${unit.name}」を替える` : `${wayName(way, count)}のユニットを選ぶ`,
			}),
			tabs,
		),
		page,
		facts,
		el(
			"div",
			{ className: "bar" },
			el("span", { className: "push" }),
			el("button", { textContent: "閉じる", onclick: () => dialog.close() }),
			use,
		),
	);
	dialog.onclose = () => dialog.remove();
	document.querySelector("main").append(dialog);
	dialog.showModal();
	show("catalog");
}

function catalogPage(wanted, choose, take) {
	const list = el("div", { className: "spklist", role: "listbox", ariaLabel: "ユニットの一覧" });
	const found = el("span", { className: "lb", role: "status" });
	const fill = () => {
		const units = unitsMatching(wanted);
		found.textContent = `${units.length} 機種`;
		choose(null);
		list.replaceChildren(
			...units.map((unit) => {
				const solved = solveUnit(unit.ts);
				const { fs, qts, vas, spl } = solved.values;
				const cell = (name, text) => el("span", {}, el("small", { textContent: name }), text);
				const row = el(
					"button",
					{
						role: "option",
						ariaSelected: "false",
						onclick: () => {
							for (const other of list.children) other.ariaSelected = String(other === row);
							choose(catalogUnit(unit, null));
						},
						ondblclick: take,
					},
					el(
						"span",
						{ className: "spkwho" },
						el("b", { textContent: unit.name }),
						el("small", {
							textContent: `${unit.maker}・${unit.cm} cm ${KIND_WORDS[unit.kind]}${unit.now ? "" : "・生産終了"}`,
						}),
					),
					cell("Fs", fs && !unit.rough.includes("fs") ? hzText(fs) : "–"),
					cell("Qts", qts ? String(+qts.toFixed(2)) : "–"),
					cell("Vas", vas ? literText(vas) : "–"),
					cell("能率", spl ? `${+spl.toFixed(1)} dB` : "–"),
					el("em", { textContent: cabinetForUnit(solved) }),
				);
				return row;
			}),
			...(units.length
				? []
				: [
						el("p", {
							className: "spknote",
							textContent:
								"合うユニットがありません。条件をゆるめるか、「ページから読む」で取り込んでください。",
						}),
					]),
		);
		list.scrollTop = 0;
	};
	const search = el("input", { type: "text", placeholder: "型番で探す", ariaLabel: "型番で探す", spellcheck: false });
	search.oninput = () => {
		wanted.text = search.value;
		fill();
	};
	const menu = (key, label, options) => {
		const select = el(
			"select",
			{ ariaLabel: label },
			...options.map(([value, name]) => el("option", { value, textContent: name })),
		);
		select.value = wanted[key];
		select.onchange = () => {
			wanted[key] = select.value;
			fill();
		};
		return select;
	};
	const kinds = [["", "すべての種類"], ...Object.entries(KIND_WORDS)];
	if (wanted.kind.includes(" ")) kinds.unshift([wanted.kind, "この帯域に向くもの"]);
	const now = el("button", { textContent: "現行品だけ" });
	setPressed(now, wanted.now);
	now.onclick = () => {
		wanted.now = !wanted.now;
		setPressed(now, wanted.now);
		fill();
	};
	const makers = choiceButtons({
		label: "メーカー",
		options: [["", "すべて"], ...Object.keys(CATALOG_PAGES).map((maker) => [maker, maker])],
		chosen: wanted.maker,
		onPick: (maker) => {
			wanted.maker = maker;
			for (const button of makers.querySelectorAll("button")) setPressed(button, button.dataset.maker === maker);
			fill();
		},
		each: (button, maker) => {
			button.dataset.maker = maker;
		},
	});
	queueMicrotask(fill);
	return [
		el(
			"div",
			{ className: "spkfind" },
			search,
			makers,
			menu("kind", "種類", kinds),
			menu("size", "大きさ", [
				["", "すべての大きさ"],
				["small", "10 cm まで"],
				["middle", "12〜17 cm"],
				["large", "20〜25 cm"],
				["huge", "30 cm から"],
			]),
			now,
			found,
		),
		list,
	];
}

/** Shows what was read out of `text`, and offers it as a unit. */
function readUnit(text, { name, source = "" }, choose) {
	const { figures, fit, read, several } = parseDataSheet(text);
	if (!read) {
		choose(null);
		return "読める数値がありませんでした。名前と数値が並んだ部分を貼り付けてください。";
	}
	choose({ name, maker: "", source, rough: [], fit, ts: figures });
	const { missing } = solveUnit(figures);
	return [
		`${read} 個の数値を読みました。元のページと見くらべてください。`,
		several ? "型ごとに値が分かれた表です。最初の型の値を読んだので、使う型と合っているか確かめてください。" : "",
		missing.length
			? `箱の計算に足りない数値: ${missing.map((key) => FIGURE_WORDS[key][0]).join("、")}。あとから入れられます。`
			: "",
	]
		.filter(Boolean)
		.join(" ");
}

function addressPage(choose) {
	const address = el("input", {
		type: "url",
		placeholder: "https://www.fostex.jp/products/fe103nv2/",
		ariaLabel: "ユニットのページか PDF のアドレス",
		spellcheck: false,
	});
	const go = el("button", { textContent: "読み込む", className: "on hot" });
	const words = el("p", { className: "spknote", role: "status" });
	const read = async () => {
		const at = address.value.trim();
		if (!/^https:\/\//i.test(at)) {
			words.textContent = "https:// で始まるアドレスを入れてください。";
			address.focus();
			return;
		}
		go.disabled = true;
		choose(null);
		words.textContent = "読み込んでいます…";
		try {
			const { title, text } = await callMac("sheetFetch", { address: at });
			if (!words.isConnected) return;
			const name = plainName(title.split(/\s*[|｜–—]\s*/)[0]) || "取り込んだユニット";
			words.textContent = readUnit(text, { name, source: at }, choose);
		} catch (error) {
			words.textContent = SHEET_FETCH_WORDS.find(([said]) => said.test(error.message))?.[1] ?? error.message;
		} finally {
			go.disabled = false;
		}
	};
	go.onclick = read;
	address.onkeydown = (event) => {
		if (event.key === "Enter" && !isConverting(event) && !go.disabled) read();
	};
	return [
		el("p", {
			className: "spknote",
			textContent:
				"メーカーの製品ページか、仕様書の PDF のアドレスを入れると、数値を読み取ります。読むのは、このアドレスの1ページだけです。",
		}),
		el("div", { className: "spkfind" }, address, go),
		words,
	];
}

function pastePage(choose) {
	const text = el("textarea", {
		rows: 9,
		ariaLabel: "データシートの文章",
		placeholder: "Fs 38 Hz\nQts 0.35\nVas 160 L\nSd 855 cm²\nXmax 8 mm …",
		spellcheck: false,
	});
	const words = el("p", { className: "spknote", role: "status" });
	text.oninput = () => {
		words.textContent = text.value.trim() ? readUnit(text.value, { name: "データシートのユニット" }, choose) : "";
		if (!text.value.trim()) choose(null);
	};
	return [
		el("p", {
			className: "spknote",
			textContent:
				"メーカーのページや PDF から、仕様の部分をそのままコピーして貼ってください。単位は自動で直します。",
		}),
		text,
		words,
	];
}
