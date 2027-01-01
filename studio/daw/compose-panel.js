// The panel that makes a song: a wish in words, the settings read from it, three songs to choose from, and changes to the one
// that was chosen.

const composeState = {
	wish: "",
	plan: { ...PLAN_DEFAULTS },
	fromWords: new Set(),
	found: [],
	text: "",
	takes: [],
	taken: -1,
	busy: false,
	part: "m",
	section: "-1",
	added: "hook",
	more: false,
	example: 0,
};

const WISH_EXAMPLES = [
	"切ない夜のワンドロップ、女性ボーカル向け、BPM 75、Am、短め",
	"明るいダンスホール、ブラス、速め、音数多め",
	"甘いラヴァーズロック、オルガン、男性の声、長め",
	"暗くて重いダブ、ゆっくり、音数少なめ、メロディなし",
];

function readWish(wish) {
	const state = composeState;
	const { plan, found, text } = planFromWords(wish);
	for (const field of state.fromWords) if (!(field in plan)) state.plan[field] = PLAN_DEFAULTS[field];
	Object.assign(state.plan, plan);
	Object.assign(state, { wish, found, text, fromWords: new Set(Object.keys(plan)) });
}

/** Three songs of one plan, each with other chords where the plan leaves a choice. */
function composeTakes(plan) {
	const takes = [];
	const used = new Set();
	for (let i = 0; takes.length < 3; i++) {
		const song = composeParts({ ...plan, seed: 1 + Math.floor(Math.random() * 1e6) });
		const chords = String(song.sections.find((section) => section.kind === "hook")?.chords);
		if (used.has(chords) && i < 24) continue;
		used.add(chords);
		takes.push({ song, id: createId(), keys: null });
	}
	return takes;
}

const isTakeOpen = (take) => !!take && project.proj?.id === take.id;
/** The open one of the three as it is now, with its name: to tell whether anything was done to it. */
const openTakeAsText = () => JSON.stringify([projectName(), project.proj?.lyric ?? null]) + songAsText();
/** One of the three that was only heard: the list of songs is the person's own, and holds it once something was done to it. */
const isOnlyHeardTake = () => {
	const take = composeState.takes.find(isTakeOpen);
	// Not `composeState.taken`: that names the next one already while the one before is still being left.
	return !!take && (!take.made || take.made === openTakeAsText());
};

/**
 * Leaves the one of the three that is open. Its changes stay with it, and one that was worked on is kept as a song first,
 * since the three live only as long as the page and the next three. One that was only heard is not: the list of songs is
 * the person's own. Tells whether it was kept.
 */
async function leaveOpenTake() {
	await finishTakes();
	const take = composeState.takes[composeState.taken];
	take.keys = { ...currentSongKeys(), proj: deepCopy(project.proj) };
	const text = openTakeAsText();
	if (!pi.files || text === take.made) return false;
	await saveProject();
	// Saved as it is now: leaving it again unchanged saves nothing.
	take.made = text;
	return true;
}

/**
 * Opens one of the three and plays it from its chorus. `left`: the song that is open was one of the three before
 * these, and has been left already.
 */
async function openTake(i, left = false) {
	const state = composeState;
	const take = state.takes[i];
	// One of the three may be open because it was chosen from the list of songs.
	const open = state.takes.findIndex(isTakeOpen);
	if (open >= 0) state.taken = open;
	if (!left && open >= 0) {
		const name = projectName();
		if (await leaveOpenTake()) showToast(`手を入れた「${name}」は、曲の一覧にあります。`);
	} else if (!left) await saveBeforeLeaving();
	take.keys = (await listedSongKeys(take.id)) ?? take.keys ?? songKeys(take.song, take.id);
	state.taken = i;
	const keys = { ...take.keys };
	const lyric = take.song.plan.lyric && project["lyric:" + take.song.plan.lyric];
	// The lines light up where the tune sings them. Times a person has set by hand stay.
	if (lyric && (!lyric.tm?.length || lyric.tmBy === "compose"))
		keys["lyric:" + take.song.plan.lyric] = {
			...deepCopy(lyric),
			tm: sungLineBeats(take.song.sections),
			tmBy: "compose",
		};
	await swapProject(keys);
	take.made ??= openTakeAsText();
	daw.keys = false;
	// Heard on Home, where the next steps are; anywhere else in the DAW.
	if (currentPage !== "home") showSongInDaw();
	renderComposePanel();
	await hearSong(take.song.sections.find((section) => section.kind === "hook")?.at ?? 0);
}

/** Makes three songs of a plan and plays the first. */
async function makeTakes(wanted = composeState.plan) {
	ensureAudio(); // While the press is handled, or the browser keeps silent.
	const state = composeState;
	if (state.busy) return;
	state.busy = true;
	renderComposePanel();
	try {
		const plan = { ...wanted };
		const lyric = project["lyric:" + plan.lyric];
		if (lyric) {
			const blocks = await lyricBlocks(lyric);
			if (blocks.length) plan.lines = blocks;
			else showToast("この歌詞には、まだ歌える行がありません。歌詞なしで作ります。");
		}
		const fromTake = isTakeOpen(state.takes[state.taken]);
		const takes = composeTakes(plan);
		const kept = fromTake ? await leaveOpenTake() : !isProjectEmpty() && !!pi.files;
		state.takes = takes;
		state.taken = -1;
		await openTake(0, fromTake);
		showToast(`3つ作って、1つ目をサビから流しています。${kept ? "前の曲も残してあります。" : ""}`);
	} catch (error) {
		showToast("作れませんでした。" + error.message, true);
	}
	state.busy = false;
	renderComposePanel();
	composeView.takes?.scrollIntoView({ block: "nearest" });
}

const songKeyName = (key, mode) => NOTE_NAMES[key] + (mode === "minor" ? "m" : "");

function planChip(field, label, options, { get, set } = {}) {
	const { plan } = composeState;
	const select = el(
		"select",
		{ ariaLabel: label },
		...options.map(([value, text]) => el("option", { value, textContent: text })),
	);
	select.value = get ? get() : String(plan[field]);
	const fields = field === "key" ? ["key", "mode"] : [field];
	select.onchange = () => {
		if (set) set(select.value);
		else plan[field] = typeof PLAN_DEFAULTS[field] === "number" ? +select.value : select.value;
		for (const name of fields) composeState.fromWords.delete(name);
		renderComposePanel();
	};
	const chip = el("label", { className: "pchip" }, el("span", { className: "lb", textContent: label }), select);
	chip.classList.toggle(
		"said",
		fields.some((name) => composeState.fromWords.has(name)),
	);
	chip.classList.toggle("set", field === "genre" || !fields.every((name) => plan[name] === PLAN_DEFAULTS[name]));
	return chip;
}

function tempoChip() {
	const { plan, fromWords } = composeState;
	const button = el("button", { textContent: plan.bpm ? String(Math.round(plan.bpm)) : "おまかせ", ariaLabel: "BPM" });
	button.onclick = () =>
		openNumberInput(button, String(plan.bpm || ""), (text) => {
			const bpm = parseNumber(text);
			plan.bpm = Number.isFinite(bpm) && bpm > 0 ? Math.round(clamp(bpm, 60, 200)) : 0;
			fromWords.delete("bpm");
			renderComposePanel();
		});
	const chip = el("label", { className: "pchip" }, el("span", { className: "lb", textContent: "BPM" }), button);
	chip.classList.toggle("said", fromWords.has("bpm"));
	chip.classList.toggle("set", !!plan.bpm);
	return chip;
}

const instrumentChoices = (keys) => [
	["", "おまかせ"],
	...keys.map((key) => [
		key,
		INSTRUMENT_PRESETS[key]?.[0] ?? $("rSound").querySelector(`option[value="${key}"]`).textContent,
	]),
];

function planChips() {
	const { plan } = composeState;
	const any = ["", "おまかせ"];
	const withoutChip = planChip(
		"without",
		"使わない音",
		[
			["", "なし"],
			...SONG_TRACKS.map(([part, name]) => [part, name]),
			...(plan.without.length > 1 ? [["+", ""]] : []),
		],
		{
			get: () => (plan.without.length > 1 ? "+" : (plan.without[0] ?? "")),
			set: (value) => {
				plan.without = value ? [value] : [];
			},
		},
	);
	const several = withoutChip.querySelector('option[value="+"]');
	if (several)
		several.textContent = SONG_TRACKS.filter(([part]) => plan.without.includes(part))
			.map(([, name]) => name)
			.join(" ");
	withoutChip.classList.toggle("set", plan.without.length > 0);
	const main = [
		planChip(
			"genre",
			"ジャンル",
			Object.entries(SONG_GENRES).map(([key, [name]]) => [key, name]),
		),
		planChip("mood", "雰囲気", [any, ...Object.entries(SONG_MOODS).map(([key, { name }]) => [key, name])]),
		tempoChip(),
		planChip(
			"key",
			"キー",
			[
				[":", "おまかせ"],
				[":major", "メジャー"],
				[":minor", "マイナー"],
				...NOTE_NAMES.flatMap((name, key) => [
					[key + ":", name + " か " + name + "m"],
					[key + ":major", name],
					[key + ":minor", name + "m"],
				]),
			],
			{
				get: () => `${plan.key >= 0 ? plan.key : ""}:${plan.mode}`,
				set: (value) => {
					const [key, mode] = value.split(":");
					plan.key = key === "" ? -1 : +key;
					plan.mode = mode;
				},
			},
		),
		planChip(
			"form",
			"長さ",
			plan.lyric && project["lyric:" + plan.lyric]
				? [
						["short", "歌詞のまま"],
						["mid", "歌詞のまま"],
						["full", "最後にサビをもう一度"],
					].filter(([value]) => value !== (plan.form === "mid" ? "short" : "mid"))
				: Object.entries(SONG_FORMS).map(([key, [name]]) => [key, name]),
		),
		planChip("lyric", "歌詞", [
			["", "使わない"],
			...lyrics()
				.filter((lyric) => timedLines(lyric).length)
				.map((lyric) => [lyric.id, (lyric.title || "無題").slice(0, 24)]),
		]),
	];
	const rare = [
		planChip("notes", "音の数", [any, ["few", "少なめ"], ["some", "ふつう"], ["many", "多め"]]),
		planChip("voice", "歌う人の声域", [
			["", "決めない"],
			["female", "女性"],
			["male", "男性"],
		]),
		planChip("lead", "メロディの音", instrumentChoices(["melodica", "lead", "brass", "strings", "bubble", "pluck"])),
		planChip("comp", "コードの音", instrumentChoices(["guitar", "bubble", "organ", "pluck", "pad", "strings"])),
		planChip("deep", "響き", [
			["0", "ふつう"],
			["1", "深い"],
		]),
		withoutChip,
	];
	const untouched = rare.filter((chip) => !chip.classList.contains("set"));
	if (composeState.more || !untouched.length) return [...main, ...rare];
	const more = el("button", {
		className: "pmore",
		textContent: "ほかの設定",
		title: "音の数、声域、楽器、響き、使わない音",
		onclick: () => {
			composeState.more = true;
			renderComposePanel();
		},
	});
	return [...main, ...rare.filter((chip) => !untouched.includes(chip)), more];
}

/** The wish again, with the words that were found standing out. */
function wishEcho() {
	const { text, found } = composeState;
	if (!text.trim()) return [];
	const parts = [];
	let at = 0;
	for (const [from, to] of found) {
		if (from < at) continue;
		parts.push(text.slice(at, from), el("b", { textContent: text.slice(from, to) }));
		at = to;
	}
	parts.push(text.slice(at));
	return parts;
}

const takeRow = (take, i) => {
	const { song } = take;
	const open = i === composeState.taken && isTakeOpen(take);
	const playing = open && daw.playing;
	const hook = song.sections.find((section) => section.kind === "hook") ?? song.sections[0];
	const button = el(
		"button",
		{
			className: "take",
			ariaLabel: `${i + 1}つ目を${playing ? "止める" : "聴く"}`,
			onclick: () => (playing ? stopDaw() : openTake(i))?.catch((error) => showToast(error.message, true)),
		},
		createIcon(playing ? "stop" : "play"),
		el("b", { textContent: `${i + 1}` }),
		el(
			"span",
			{},
			`${songKeyName(song.key, song.mode)} · ${song.bpm} BPM`,
			el("small", {
				textContent: chordNames({ key: song.key, mode: song.mode, prog: hook.chords }).join(" "),
			}),
		),
	);
	setPressed(button, open);
	return button;
};

const busyWork = async (work, done) => {
	if (composeState.busy) return;
	composeState.busy = true;
	try {
		showToast(done(await work()));
	} catch (error) {
		showToast(error.message, true);
	}
	composeState.busy = false;
	renderComposePanel();
};

function changeControls() {
	const state = composeState;
	const sections = composedSections();
	if (!sections.length) return [];
	if (!sections[+state.section]) state.section = "-1";
	const partSeg = choiceButtons({
		options: [
			["c", "コード"],
			["b", "ベース"],
			["d", "ドラム"],
			["m", "メロディ"],
		],
		chosen: state.part,
		onPick: (part) => {
			state.part = part;
			renderComposePanel();
		},
	});
	const where = el(
		"select",
		{
			ariaLabel: "作り直す場所",
			onchange: () => {
				state.section = where.value;
			},
		},
		el("option", { value: "-1", textContent: "曲全体" }),
		...sections.map((section, i) =>
			el("option", { value: i, textContent: `${section.name}（${section.at / 4 + 1}小節目）` }),
		),
	);
	where.value = state.section;
	const added = el(
		"select",
		{
			ariaLabel: "足す部分",
			onchange: () => {
				state.added = added.value;
			},
		},
		...["verse", "hook", "bridge", "end"].map((kind) =>
			el("option", { value: kind, textContent: SECTION_NAMES[kind] }),
		),
	);
	added.value = state.added;
	return [
		el(
			"section",
			{ className: "cchange" },
			el("h3", { textContent: "この曲の一部だけ作り直す" }),
			partSeg,
			el(
				"div",
				{ className: "bar" },
				where,
				el("button", {
					textContent: "作り直して聴く",
					disabled: state.busy,
					onclick: () =>
						busyWork(
							async () => {
								const { from } = await remakePart(state.part, +state.section);
								await playDaw(from);
							},
							() =>
								state.part === "c"
									? "コードを作り直しました。ベースと広がりも合わせました。「戻す」で前に戻ります。"
									: "作り直しました。ほかのパートはそのままです。「戻す」で前に戻ります。",
						),
				}),
				el("button", { textContent: "戻す", onclick: undoChange }),
			),
			el(
				"div",
				{ className: "bar" },
				added,
				el("button", {
					textContent: "足して曲を延ばす",
					disabled: state.busy,
					onclick: () =>
						busyWork(
							() => extendSong(state.added),
							({ section, across }) =>
								`${section.at / 4 + 1}小節目に「${section.name}」を足しました。` +
								(across
									? `${across} 個のクリップはその場所をまたいでいるので、動かしていません。その先がずれていないか確かめてください。`
									: ""),
						),
				}),
			),
		),
	];
}

const composeView = {};

function renderComposePanel() {
	renderHome();
	if ($("fine").hidden || finePanel.key !== "maker" || !composeView.chips) return;
	const state = composeState;
	composeView.echo.replaceChildren(...wishEcho());
	composeView.echo.hidden = !state.text.trim();
	composeView.chips.replaceChildren(...planChips());
	composeView.make.disabled = state.busy;
	composeView.make.textContent = state.busy ? "作っています…" : "3つ作って聴く";
	composeView.make.className = state.takes.length ? "" : "on hot";
	composeView.takes.replaceChildren(...state.takes.map(takeRow));
	composeView.takes.hidden = !state.takes.length;
	composeView.change.replaceChildren(...changeControls());
	composeView.signature = composeSignature();
}

/** What the panel shows of the project, to draw it again when that changes elsewhere. */
const composeSignature = () =>
	JSON.stringify([daw.playing, project.proj?.id, project.marks?.length, project.made ? 1 : 0, lyrics().length]);

function openComposePanel() {
	const state = composeState;
	if (!project["lyric:" + state.plan.lyric]) state.plan.lyric = "";
	const wish = el("textarea", {
		className: "wish",
		rows: 2,
		maxLength: 400,
		value: state.wish,
		placeholder: `例: ${WISH_EXAMPLES[0]}`,
		ariaLabel: "作りたい曲",
		oninput: () => {
			readWish(wish.value);
			renderComposePanel();
		},
		onkeydown: (event) => {
			event.stopPropagation();
			if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) makeTakes();
		},
	});
	Object.assign(composeView, {
		echo: el("p", { className: "echo" }),
		chips: el("div", { className: "pchips" }),
		make: el("button", { onclick: () => makeTakes() }),
		takes: el("div", { className: "takes" }),
		change: el("div"),
	});
	openFinePanel(
		"maker",
		"おまかせ作曲",
		() => [
			el(
				"section",
				{},
				el(
					"div",
					{ className: "wishh" },
					el("h3", { textContent: "どんな曲を作りますか" }),
					el("button", {
						className: "chip",
						textContent: "例を入れる",
						onclick: () => {
							wish.value = WISH_EXAMPLES[state.example++ % WISH_EXAMPLES.length];
							readWish(wish.value);
							renderComposePanel();
						},
					}),
				),
				wish,
				composeView.echo,
			),
			composeView.chips,
			el(
				"div",
				{ className: "bar" },
				composeView.make,
				el("button", { textContent: "止める", onclick: () => stopDaw() }),
			),
			composeView.takes,
			composeView.change,
			el("p", {
				className: "lb",
				style: "white-space:normal;margin:0",
				textContent:
					"書いた言葉を決まった言葉の表と照らし合わせ、見つかったもの（上の太字）を設定にします。文の意味を読み取ってはいません。曲は音楽の決まりごとから組み立て、音符はすべて手で直せます。歌詞を選ぶと、1音に1つ音符が付くメロディになり、「仮歌」で歌わせられます。",
			}),
		],
		{
			ok: () => currentPage === "daw",
			tick: () => {
				if (composeView.signature !== composeSignature() && !document.activeElement?.closest(".pchips"))
					renderComposePanel();
			},
		},
	);
	renderComposePanel();
}

$("dMake").onclick = () => ($("fine").hidden || finePanel.key !== "maker" ? openComposePanel() : closeFinePanel());
