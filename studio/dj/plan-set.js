// Plans a set: orders songs by tempo, key and energy along a curve. The plan can be played, saved as a playlist, or rendered.

const SET_CURVES = {
	rise: ["だんだん上げる", (x) => 0.15 + 0.75 * x],
	wave: ["波を作る", (x) => 0.5 + 0.32 * Math.sin(x * Math.PI * 3 - 1)],
	peak: ["中盤で最高潮", (x) => 0.25 + 0.7 * Math.sin(x * Math.PI)],
	calm: ["だんだん落ち着く", (x) => 0.8 - 0.65 * x],
	flat: ["一定に保つ", () => 0.5],
};

const setSettings = {
	minutes: 60,
	curve: "rise",
	from: "shelf",
	beats: 32,
	cut: "full",
	mc: 0,
	format: "mp3",
	name: "",
};

const songEnergy = (song) => {
	const facts = songFacts(song);
	const energy = facts.en;
	return energy != null ? energy : clamp(((facts.bpm || song.bpm || 90) - 65) / 90, 0, 1);
};

/** What one song is weighed by against another: its tempo and its place on the circle of fifths. */
const mixFacts = (song) => {
	const facts = songFacts(song);
	return { bpm: song.bpm || facts.bpm || 100, key: circleOfFifths({ key: song.key || facts.key }) };
};

const transitionCost = (a, b) => costBetween(mixFacts(a), mixFacts(b));

function costBetween({ bpm: bpmA, key: keyA }, { bpm: bpmB, key: keyB }) {
	const ratio = bpmB / bpmA;
	const tempoGap = Math.min(Math.abs(ratio * 0.5 - 1), Math.abs(ratio - 1), Math.abs(ratio * 2 - 1));
	const keySteps = keyA && keyB ? mod(keyA.n - keyB.n, 12) : -1;
	const key =
		keySteps < 0
			? 0.5
			: keySteps === 0
				? keyA.minor === keyB.minor
					? 0
					: 0.12
				: (keySteps === 1 || keySteps === 11) && keyA.minor === keyB.minor
					? 0.3
					: keySteps === 2 || keySteps === 10
						? 0.75
						: 1;
	return { d: tempoGap, key, cost: tempoGap * 20 + (tempoGap > 0.14 ? 2.5 : 0) + key * 1.1 };
}

function planSet({
	minutes = 60,
	curve = "rise",
	from = "shelf",
	seed = (Math.random() * 1e9) | 0,
	beats = 32,
	cut = "full",
} = {}) {
	const rnd = () => (seed = (seed * 16807 + 11) % 2147483647) / 2147483647;
	const here = allSongs()
		.filter(shelfTest(from === "all" ? "all" : currentShelf))
		.filter((song) => !song.dud && !isAway(song));
	const own = here.filter((song) => song.file);
	const offered = own.length >= 3 ? own : here;
	const pool = offered.filter((song) => (songLength(song) || 0) > 40);
	if (pool.length < 2)
		throw new Error(
			// A file's length is known once it was analysed: until then a shelf of new songs looks empty.
			offered.filter((song) => song.file && !songLength(song)).length >= 2
				? "曲を解析している途中です。終わってから選び直してください"
				: "曲が足りません。2曲以上ある棚を選んでください",
		);
	const ens = pool.map(songEnergy).sort((a, b) => a - b);
	const rank = (song) => {
		const energy = songEnergy(song);
		let i = 0;
		while (i < ens.length && ens[i] < energy) i++;
		return pool.length > 1 ? i / (pool.length - 1) : 0.5;
	};
	const goal = SET_CURVES[curve]?.[1] ?? SET_CURVES.rise[1];
	const played = new Set((project[tonightKey()]?.songs || []).map((x) => x[1]));
	const targetSeconds = minutes * 60;
	// Every song is weighed against the others at every step, for each of the runs that are followed. What that takes is
	// read once per song: read at every weighing, a large shelf held the page up for seconds, and with it a deck that
	// keeps its key.
	const known = pool.map((song) => ({
		song,
		facts: mixFacts(song),
		rank: rank(song),
		played: played.has(song.id),
		seconds: Math.max(
			30,
			Math.min(cut === "short" ? 150 : 1e9, songLength(song)) -
				(beats * 60) / (songFacts(song).bpm || song.bpm || 95),
		),
	}));
	const RUNS = 18;
	/** Puts a run among the `RUNS` with the lowest score, in the order a sort of all runs would give. */
	const keepAmongBest = (best, run) => {
		let at = best.length;
		while (at > 0 && run.score < best[at - 1].score) at--;
		best.splice(at, 0, run);
		if (best.length > RUNS) best.pop();
	};
	let beams = known
		.map((one) => ({
			l: [one],
			s: new Set([one]),
			sec: one.seconds,
			c: Math.abs(one.rank - goal(0)) * 2 + (one.played ? 1 : 0) + rnd() * 0.4,
		}))
		.sort((a, b) => a.c - b.c)
		.slice(0, RUNS);
	const done = [];
	for (let step = 0; step < 200 && beams.length; step++) {
		const next = [];
		for (const beam of beams) {
			if (beam.sec >= targetSeconds || beam.l.length >= pool.length) {
				done.push(beam);
				continue;
			}
			const last = beam.l.at(-1);
			const wanted = goal(Math.min(1, beam.sec / targetSeconds));
			const lately = beam.l.slice(-2).map((picked) => picked.song.artist);
			for (const one of known) {
				if (beam.s.has(one)) continue;
				const same = one.song.artist && lately.includes(one.song.artist) ? 0.8 : 0;
				const c =
					beam.c +
					costBetween(last.facts, one.facts).cost +
					Math.abs(one.rank - wanted) * 3.4 +
					(one.played ? 0.9 : 0) +
					same +
					rnd() * 0.25;
				const score = c / (beam.l.length + 1);
				if (next.length < RUNS || score < next[RUNS - 1].score) keepAmongBest(next, { b: beam, t: one, c, score });
			}
		}
		beams = next.map(({ b: beam, t: one, c }) => ({
			l: [...beam.l, one],
			s: new Set(beam.s).add(one),
			sec: beam.sec + one.seconds,
			c,
		}));
		if (done.length >= RUNS) break;
	}
	const best = [...done, ...beams].sort((a, b) => a.c / a.l.length - b.c / b.l.length)[0];
	return best.l.map(({ song, facts, rank }, i) => {
		const cost = i ? costBetween(best.l[i - 1].facts, facts) : null;
		return { t: song, why: joinWords(cost), en: rank };
	});
}

/** How a song follows the one before it, by what it costs to go there; the first song follows none. */
const joinWords = (cost) =>
	!cost
		? "始まり"
		: [
				cost.d < 0.03
					? "テンポが近い"
					: cost.d < 0.14
						? `テンポ ${Math.round(cost.d * 100)}% 差`
						: "テンポを切り替え",
				cost.key <= 0.12 ? "キーが同じ" : cost.key <= 0.3 ? "キーが合う" : "",
			]
				.filter(Boolean)
				.join("・");

let currentPlan = null;
/** How the open panel shows a mix in the making, and what came of it. A mix goes on while its panel is closed. */
let showMixInPanel = null;

function openSetPanel() {
	const planList = el("div", { className: "plan" });
	const info = el("p", { className: "lb", style: "white-space:normal;margin:0" });
	const bar = el("div", { className: "monb", hidden: true }, el("i"));
	const make = el("button", { className: "on hot", textContent: "1本のミックスを作る" });
	const stop = el("button", {
		textContent: "中止",
		hidden: true,
		onclick: () => {
			if (activeMix) activeMix.stop = true;
		},
	});
	const plan = () => {
		// A large shelf takes a moment to plan: a deck that keeps its key has its sound laid out for that long.
		for (const deck of [deckA, deckB]) if (deck.playing) deck.grains(1.6);
		try {
			currentPlan = planSet(setSettings);
		} catch (error) {
			currentPlan = null;
			info.textContent = error.message;
			planList.replaceChildren();
			return;
		}
		show();
	};
	/** The plan in another order: each song keeps its strength, and is said to follow the one that is before it now. */
	const inOrder = (planned) =>
		planned.map((x, i) => ({ ...x, why: joinWords(i ? transitionCost(planned[i - 1].t, x.t) : null) }));
	const replaceAt = (i, other) => {
		if (other < 0 || other >= currentPlan.length) return;
		const planned = [...currentPlan];
		[planned[i], planned[other]] = [planned[other], planned[i]];
		currentPlan = inOrder(planned);
		show();
	};
	const show = () => {
		const seconds = currentPlan.reduce(
			(a, x) => a + Math.min(setSettings.cut === "short" ? 150 : 1e9, songLength(x.t) || 0),
			0,
		);
		info.textContent = `${currentPlan.length} 曲、約 ${Math.round(seconds / 60)} 分`;
		planList.replaceChildren(
			...currentPlan.map((x, i) => {
				const facts = songFacts(x.t);
				const label = el("span", { className: "en", title: "強さ" });
				label.style.setProperty("--e", x.en);
				return el(
					"div",
					{ className: "ar" },
					el("em", { textContent: i + 1 }),
					label,
					el("span", { className: "arw one", textContent: x.t.name, title: x.why }),
					el("small", { textContent: `${Math.round(x.t.bpm || facts.bpm || 0)} ${x.t.key || facts.key || ""}` }),
					el("button", {
						className: "x",
						ariaLabel: `${x.t.name} を上へ`,
						textContent: "↑",
						onclick: () => replaceAt(i, i - 1),
					}),
					el(
						"button",
						{
							className: "x",
							ariaLabel: `${x.t.name} を外す`,
							onclick: () => {
								currentPlan = inOrder(currentPlan.filter((_, place) => place !== i));
								show();
							},
						},
						createIcon("x"),
					),
				);
			}),
		);
	};
	showMixInPanel = (ended) => {
		make.hidden = !!activeMix;
		stop.hidden = bar.hidden = !activeMix;
		if (activeMix?.words) {
			info.textContent = activeMix.words;
			bar.firstChild.style.width = activeMix.share * 100 + "%";
		} else if (ended) info.textContent = ended;
	};
	make.onclick = async () => {
		if (!currentPlan?.length) return;
		let ended;
		try {
			const mix = makeMix(
				currentPlan.map((x) => x.t),
				{
					beats: setSettings.beats,
					cut: setSettings.cut,
					mc: !!setSettings.mc,
					format: setSettings.format,
					name: setSettings.name || `${mcSettings().name} ${timestamp()}`,
				},
				(words, share) => {
					Object.assign(activeMix, { words, share });
					showMixInPanel();
				},
			);
			showMixInPanel();
			const job = await mix;
			ended = `「${job.file}」を、曲順の一覧と一緒にミュージックの「101 Studio」へ保存しました。${describeLoudness(job)}`;
			showToast(`ミックス「${job.file}」ができました。`);
		} catch (error) {
			ended = "作れませんでした。" + explainMacError(error.message);
		}
		// The panel that is open now says it, which may be another than the one that began the mix.
		showMixInPanel(ended);
	};
	openFinePanel(
		"pick",
		"自動選曲とミックス",
		() => [
			fineGroup(
				"選び方",
				fineSelect({
					l: "長さ",
					opts: [
						[15, "15分"],
						[30, "30分"],
						[60, "1時間"],
						[90, "1時間半"],
						[120, "2時間"],
						[180, "3時間"],
					],
					get: () => String(setSettings.minutes),
					set: (value) => {
						setSettings.minutes = +value;
						plan();
					},
				}),
				el(
					"div",
					{ className: "wide2" },
					fineSelect({
						l: "流れ",
						opts: Object.entries(SET_CURVES).map(([key, value]) => [key, value[0]]),
						get: () => setSettings.curve,
						set: (value) => {
							setSettings.curve = value;
							plan();
						},
					}),
				),
				fineSelect({
					l: "対象",
					opts: [
						["shelf", "今の棚"],
						["all", "全部の曲"],
					],
					get: () => setSettings.from,
					set: (value) => {
						setSettings.from = value;
						plan();
					},
				}),
			),
			el(
				"div",
				{ className: "bar" },
				el("button", { textContent: "選び直す", onclick: plan }),
				el("button", {
					className: "on hot",
					textContent: "この順で流す",
					onclick: () => {
						if (!currentPlan?.length) return;
						songQueue = currentPlan.map((x) => x.t.id);
						renderSongList();
						if (!autoDjOn) setAutoDj(true);
						showToast(`${currentPlan.length} 曲を順番に流します。`);
					},
				}),
				el("button", {
					textContent: "プレイリストに保存",
					onclick: async () => {
						if (!currentPlan?.length) return;
						const listName = await confirmDialog(
							"プレイリストの名前",
							"保存",
							`${SET_CURVES[setSettings.curve][0]} ${new Date().getMonth() + 1}/${new Date().getDate()}`,
						);
						if (!listName) return;
						const id = createId();
						await commit({
							["list:" + id]: {
								name: listName.slice(0, 40),
								ids: currentPlan.map((x) => x.t.id),
								ord: Date.now(),
							},
						});
						renderShelves();
						showToast(`「${listName}」を作りました。`);
					},
				}),
			),
			info,
			planList,
			fineGroup(
				"1本のファイルにする",
				fineSelect({
					l: "つなぐ長さ",
					opts: [
						[8, "8拍"],
						[16, "16拍"],
						[32, "32拍"],
						[64, "64拍"],
					],
					get: () => String(setSettings.beats),
					set: (value) => {
						setSettings.beats = +value;
					},
				}),
				fineSelect({
					l: "1曲の長さ",
					opts: [
						["full", "最後まで"],
						["short", "2分半まで"],
					],
					get: () => setSettings.cut,
					set: (value) => {
						setSettings.cut = value;
						if (currentPlan) show();
					},
				}),
				fineSelect({
					l: "MC",
					opts: [
						[0, "入れない"],
						[1, "入れる"],
					],
					get: () => String(setSettings.mc),
					set: (value) => {
						setSettings.mc = +value;
					},
				}),
				fineSelect({
					l: "形式",
					opts: [
						["mp3", "MP3"],
						["m4a", "M4A"],
						["flac", "FLAC"],
					],
					get: () => setSettings.format,
					set: (value) => {
						setSettings.format = value;
					},
				}),
			),
			el("div", { className: "bar" }, make, stop),
			bar,
		],
		{ ok: () => true },
	);
	// The plan a mix is being made of stays in view.
	if (activeMix && currentPlan) show();
	else plan();
	showMixInPanel();
}

$("pickB").onclick = () => ($("fine").hidden || finePanel.key !== "pick" ? openSetPanel() : closeFinePanel());
