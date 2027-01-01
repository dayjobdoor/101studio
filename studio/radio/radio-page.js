// The Radio page: the Mac player with stations and a queue, and the show's controls.

const radioView = { found: [], words: "", asking: false, voices: null };

const RADIO_GENRES = [
	["reggae", "レゲエ"],
	["dub", "ダブ"],
	["dancehall", "ダンスホール"],
	["ska", "スカ"],
	["lofi", "ローファイ"],
	["jazz", "ジャズ"],
	["hiphop", "ヒップホップ"],
	["house", "ハウス"],
	["ambient", "アンビエント"],
	["japan", "日本"],
];

const favoriteStations = () => (isList(project.fav) ? project.fav : []).filter((one) => isText(one?.url));

const controlMacPlayer = async (action, to) => {
	try {
		macState.now = await callMac("airDo", { action, ...(to == null ? {} : { to }) });
		macState.at = performance.now();
		renderRadio();
	} catch (error) {
		showToast("操作できませんでした。" + explainMacError(error.message), true);
	}
};

async function playOnMac(from, what = "", name = "", add = false) {
	try {
		macState.busy = name || what || "101 Studio のテーマ";
		renderRadio();
		macState.now = await callMac("airPlay", { from, what, name: name.slice(0, 400), at: 0, add });
		macState.at = performance.now();
		watchMac();
		if (add) showToast(`「${name || what}」をキューに足しました。`);
	} catch (error) {
		showToast("再生できませんでした。" + explainMacError(error.message), true);
	}
	macState.busy = null;
	renderRadio();
}

async function searchStations(words) {
	const query = words.trim();
	if (!query) {
		$("airW").focus();
		return;
	}
	radioView.asking = true;
	radioView.words = query;
	renderRadio();
	// A search made after this one has taken its place, whichever is answered first.
	const isAsked = () => radioView.words === query;
	try {
		const found = await callMac("airStations", { query: query });
		if (!isAsked()) return;
		radioView.found = found;
		if (!found.length) showToast(`「${query}」に合う局は見つかりませんでした。`);
	} catch (error) {
		if (!isAsked()) return;
		radioView.found = [];
		showToast("ラジオを探せませんでした。" + explainMacError(error.message), true);
	}
	radioView.asking = false;
	renderRadio();
}

const isFavorite = (url) => favoriteStations().some((favorite) => favorite.url === url);
/** How many favorite stations, and how many lines of the script, are kept: one more is refused, none is dropped for it. */
const FAVORITES_MAX = 60;
const SCRIPT_LINES_MAX = 60;

function toggleFavorite(station) {
	if (!isFavorite(station.url) && favoriteStations().length >= FAVORITES_MAX) {
		showToast(`お気に入りは ${FAVORITES_MAX} 局までです。どれかを外してから入れてください。`, true);
		return;
	}
	commit(
		{
			fav: isFavorite(station.url)
				? favoriteStations().filter((other) => other.url !== station.url)
				: [
						...favoriteStations(),
						{
							name: station.name,
							url: station.url,
							country: station.country || "",
							codec: station.codec || "",
							kbps: station.kbps || "",
							tags: "",
						},
					],
		},
		false,
	).then(renderRadio);
}

const stationRow = (station) => {
	const on =
		macState.now?.player.station &&
		macState.now.player.queue.some((item) => item.current && item.name === station.name);
	const button = el(
		"button",
		{
			className: "x",
			title: isFavorite(station.url) ? "お気に入りから外す" : "お気に入りに入れる",
			ariaLabel: `${station.name} をお気に入り${isFavorite(station.url) ? "から外す" : "に入れる"}`,
			onclick: () => toggleFavorite(station),
		},
		isFavorite(station.url) ? "★" : "☆",
	);
	setPressed(button, isFavorite(station.url));
	const box = el(
		"div",
		{ className: "ar" + (on ? " on2" : "") },
		el(
			"button",
			{ className: "arn", onclick: () => playOnMac("station", station.url, station.name) },
			createIcon(on ? "wave" : "play"),
			el("span", { textContent: station.name }),
			el("small", {
				textContent: [
					station.country,
					station.codec !== "UNKNOWN" && station.codec,
					station.kbps && station.kbps + "k",
				]
					.filter(Boolean)
					.join(" · "),
			}),
		),
		button,
	);
	return box;
};

const radioSignatures = {};

const redrawIfChanged = (id, sig, make) => {
	const signature = JSON.stringify(sig);
	if (radioSignatures[id] === signature) return;
	radioSignatures[id] = signature;
	$(id).replaceChildren(...make());
};

function renderRadio() {
	if (currentPage !== "air") return;
	const mac = macState.now;
	const player = mac?.player;
	const status = player?.status || "idle";
	const queue = player?.queue || [];
	const settings = mcSettings();
	$("airT").textContent =
		macState.busy && status !== "playing"
			? macState.busy
			: player?.title ||
				(mac && !mac.mpv
					? "mpv が入っていません"
					: !pi.desk
						? "Pi のプラグイン版だけで使えます"
						: "何も流していません");
	$("airS").textContent = player?.problem
		? explainMacError(player.problem)
		: status === "loading" || macState.busy
			? "開いています…"
			: [player?.artist, player?.station !== player?.title && player?.station].filter(Boolean).join(" · ") ||
				(status === "idle" ? "局か曲を選ぶか、▶ で 101 Studio のテーマを流せます" : " ");
	setButtonIcon($("airP"), status === "playing" ? "pause" : "play", status === "playing" ? "一時停止" : "再生");
	$("airL").hidden = !(player?.live && status !== "idle");
	if (document.activeElement !== $("airV")) {
		$("airV").value = player?.volume ?? PLAYER_VOLUME;
	}
	$("airVt").textContent = (player?.volume ?? PLAYER_VOLUME) + "%";
	redrawIfChanged("airQ", [queue, status], () =>
		queue.length > 1 || (queue.length && status !== "idle")
			? queue.map((x, i) => {
					const box = el(
						"div",
						{ className: "ar" + (x.current ? " on2" : "") },
						el(
							"button",
							{ className: "arn", onclick: () => controlMacPlayer("go", i) },
							el("em", { textContent: x.current ? "▶" : i + 1 }),
							el("span", { textContent: x.name }),
						),
						el(
							"button",
							{
								className: "x",
								ariaLabel: `${x.name} をキューから外す`,
								title: "キューから外す",
								onclick: () => controlMacPlayer("remove", i),
							},
							createIcon("x"),
						),
					);
					return box;
				})
			: [
					el("p", {
						className: "lb",
						textContent: "キューは空です。曲名や URL を「キューに入れる」で並べられます。",
					}),
				],
	);
	redrawIfChanged(
		"airR",
		[
			radioView.asking,
			radioView.words,
			radioView.found,
			favoriteStations(),
			player?.station,
			queue.find((x) => x.current)?.name,
		],
		() =>
			radioView.asking
				? [el("p", { className: "lb", textContent: "探しています…" })]
				: [
						...(radioView.found.length
							? [el("h3", { textContent: `「${radioView.words}」の局` }), ...radioView.found.map(stationRow)]
							: []),
						...(favoriteStations().length
							? [el("h3", { textContent: "お気に入り" }), ...favoriteStations().map(stationRow)]
							: radioView.found.length
								? []
								: [
										el("p", {
											className: "lb",
											textContent: "ジャンルを押すか、局名で探してください。☆ で残せます。",
										}),
									]),
					],
	);
	const showButton = $("airOn");
	setPressed(showButton, mcState.on);
	showButton.lastElementChild.textContent = mcState.on ? "番組を終える" : "番組を始める";
	$("airBo").classList.toggle("air", mcState.on);
	$("airLa").textContent = mcState.on ? "ON AIR" : "OFF AIR";
	drawCaption();
	const deck = deckOnAir();
	$("airN").textContent = !deck
		? "DJ デッキは止まっています"
		: `DECK ${deck.id} · ${deck.track?.name || ""}${deck.other.fresh && deck.other.track ? ` → 次: ${deck.other.track.name}` : ""}`;
	if ($("airDeckTog"))
		setButtonIcon(
			$("airDeckTog"),
			deck?.playing ? "pause" : "play",
			deck?.playing ? "DJ デッキを一時停止" : "DJ デッキを再生",
		);
	if ($("airMix")) $("airMix").disabled = !deck && !deckA.buffer && !deckB.buffer;
	if ($("airIntro")) $("airIntro").disabled = !deck?.track || !pi.desk;
	if (document.activeElement !== $("airNm")) $("airNm").value = settings.name;
	document
		.querySelectorAll("[data-mcs]")
		.forEach((button) => setPressed(button, button.dataset.mcs === settings.style));
	document
		.querySelectorAll("[data-mct]")
		.forEach((button) => setPressed(button, button.dataset.mct === settings.talk));
	if (radioView.voices && document.activeElement !== $("airVo"))
		$("airVo").value = radioView.voices.some((voice) => voice.id === settings.voice) ? settings.voice : "";
	redrawIfChanged("airK", settings.quick, () => [
		...settings.quick.map((words, i) =>
			el(
				"button",
				{
					className: "chip",
					title: words + "（右クリックで書き換え）",
					onclick: () => sayNow(words),
					oncontextmenu: async (event) => {
						event.preventDefault();
						const typed = await confirmDialog("ワンタッチの言葉（空にすると消えます）", "決定", words);
						if (typed === false) return;
						const quickWords = [...mcSettings().quick];
						typed.trim() ? (quickWords[i] = typed.trim()) : quickWords.splice(i, 1);
						updateMcSettings({ quick: quickWords }).then(renderRadio);
					},
				},
				words.length > 16 ? words.slice(0, 15) + "…" : words,
			),
		),
		el(
			"button",
			{
				className: "chip",
				ariaLabel: "ワンタッチの言葉を足す",
				title: "ワンタッチの言葉を足す",
				onclick: addQuickWords,
			},
			createIcon("plus"),
		),
	]);
	redrawIfChanged("airLn", [settings.lines, Object.keys(settings.songs).length], () => [
		...settings.lines.map((words, i) =>
			el(
				"div",
				{ className: "ar" },
				el("span", { className: "arw", textContent: words }),
				el(
					"button",
					{
						className: "x",
						ariaLabel: "この台本を今話す",
						title: "今話す",
						onclick: () => {
							updateMcSettings({ lines: mcSettings().lines.filter((_, index) => index !== i) });
							sayNow(words);
						},
					},
					createIcon("mic"),
				),
				el(
					"button",
					{
						className: "x",
						ariaLabel: "この台本を消す",
						title: "消す",
						onclick: () =>
							updateMcSettings({ lines: mcSettings().lines.filter((_, index) => index !== i) }).then(
								renderRadio,
							),
					},
					createIcon("x"),
				),
			),
		),
		el("p", {
			className: "lb",
			textContent: settings.lines.length
				? `曲の合間に、上から順に話します。${Object.keys(settings.songs).length ? `曲ごとの台本: ${Object.keys(settings.songs).length} 曲` : ""}`
				: "曲の合間に読む言葉を足せます。お便りや告知に。Pi に番組の台本を書いてもらうこともできます。",
		}),
	]);
	redrawIfChanged("airSd", mcState.said, () =>
		mcState.said.length
			? mcState.said.slice(0, 12).map(([time, words]) =>
					el(
						"div",
						{ className: "ar" },
						el("em", {
							textContent: new Date(time).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" }),
						}),
						el("span", { className: "arw", textContent: words }),
					),
				)
			: [el("p", { className: "lb", textContent: "MC が話した言葉が、ここに残ります。" })],
	);
}

async function addQuickWords() {
	const typed = await confirmDialog("新しいワンタッチの言葉", "決定", "");
	if (typed === false || !typed.trim()) return;
	await updateMcSettings({ quick: [...mcSettings().quick, typed.trim()] });
	renderRadio();
}

// The words the MC is saying now; between them, what the show is doing.
function drawCaption() {
	// Of the words said and still to say, those that sound now: others may wait behind them.
	const time = Date.now();
	const [, words] = mcState.said.find(([begins, , ends]) => time >= begins - 150 && time < ends) ?? [];
	const speaking = words !== undefined && !!audioCtx && now() < mcState.till;
	const text = speaking ? words : mcState.on ? "曲を流しています" : "曲をつなぎながら、MC が曲名や時刻を話します";
	const caption = $("airCp");
	if (caption.textContent !== text) caption.textContent = text;
	caption.classList.toggle("said", speaking);
}

function drawRadio() {
	drawCaption();
	const player = macState.now?.player;
	if (!player) return;
	const elapsed = Math.min(
		player.duration || 1e9,
		player.position + (player.status === "playing" ? (performance.now() - macState.at) / 1000 : 0),
	);
	const text =
		player.status === "idle"
			? ""
			: player.duration
				? `${formatTime(elapsed)} / ${formatTime(player.duration)}`
				: formatTime(elapsed);
	if ($("airC").textContent !== text) $("airC").textContent = text;
	$("airB").firstElementChild.style.width = (player.duration ? clamp(elapsed / player.duration, 0, 1) * 100 : 0) + "%";
}

async function sayNow(words) {
	try {
		await speakMc(words, { soon: 0.1 });
	} catch (error) {
		showToast("MC が話せませんでした。" + explainMacError(error.message), true);
	}
}

async function openRadio() {
	if (!pi.desk) {
		renderRadio();
		return;
	}
	refreshMac().then(renderRadio);
	watchMac();
	if (!radioView.voices)
		try {
			radioView.voices = await callMac("airVoices");
			$("airBe").hidden = radioView.voices.some((voice) => /^(kk|vv):/.test(voice.id));
			const voiceOptions = (language) =>
				radioView.voices
					.filter((voice) => voice.lang.startsWith(language))
					.map((voice) =>
						el("option", {
							value: voice.id,
							textContent:
								(LANG === "en" && voice.id.startsWith("kk:")
									? `${voice.id[6].toUpperCase()}${voice.id.slice(7)} (${voice.id[4] === "f" ? "female" : "male"})`
									: voice.name) + (voice.lang.startsWith("en") ? ` (${voice.lang.slice(3)})` : ""),
						}),
					);
			const nat = radioView.voices.some((voice) => voice.id.startsWith("kk:"));
			$("airVo").replaceChildren(
				el("option", { value: "", textContent: nat ? "おまかせ（自然な声）" : "おまかせの声" }),
				...(nat ? [] : [el("option", { value: "get", textContent: "自然な声を入れる（約 380 MB）…" })]),
				el("optgroup", { label: "日本語" }, ...voiceOptions("ja")),
				el("optgroup", { label: "英語" }, ...voiceOptions("en")),
			);
			renderRadio();
		} catch (error) {
			showToast("Mac の声を調べられませんでした。" + explainMacError(error.message), true);
		}
}

$("airP").onclick = () => {
	const player = macState.now?.player.status;
	player === "playing" || player === "paused" ? controlMacPlayer("toggle") : playOnMac("own");
};

$("airX").onclick = () => controlMacPlayer("stop");
$("airNx").onclick = () => controlMacPlayer("next");
if ($("airDeckTog"))
	$("airDeckTog").onclick = () => {
		const deck = deckOnAir() || (deckA.buffer ? deckA : deckB.buffer ? deckB : null);
		if (!deck) return showToast("先に DJ デッキへ曲を読み込むか、「番組を始める」を押してください。");
		deck.toggle();
		renderRadio();
	};
if ($("airMix")) $("airMix").onclick = () => startAutoMix();
if ($("airIntro"))
	$("airIntro").onclick = () => {
		const deck = deckOnAir();
		if (!deck?.track) return showToast("DJ デッキで曲を流すと紹介できます。");
		sayNow(introFor(deck.track, deck.other.fresh ? deck.other.track : null, null));
	};
if ($("airToDj")) $("airToDj").onclick = () => showPage("dj");
$("airPv").onclick = () => controlMacPlayer("back");

$("airV").oninput = (event) => {
	$("airVt").textContent = event.target.value + "%";
};

$("airV").onchange = (event) => controlMacPlayer("volume", +event.target.value);
$("airV").ondblclick = () => controlMacPlayer("volume", PLAYER_VOLUME);

$("airVt").onclick = () =>
	openNumberInput($("airVt"), String($("airV").value), (text) => {
		const value = parseNumber(text);
		if (Number.isFinite(value)) controlMacPlayer("volume", clamp(Math.round(value), 0, 130));
	});

$("airB").onpointerdown = (event) => {
	const player = macState.now?.player;
	const rect = $("airB").getBoundingClientRect();
	if (player?.duration)
		controlMacPlayer("seek", +(clamp((event.clientX - rect.left) / rect.width, 0, 1) * player.duration).toFixed(2));
};

$("airOt").onclick = () => openPreviewPanel();

$("airG").append(
	...RADIO_GENRES.map(([query, label]) =>
		el("button", { className: "chip", textContent: label, onclick: () => searchStations(query) }),
	),
);

const submitRadioSearch = (how) => {
	const query = $("airW").value.trim();
	if (!query) {
		$("airW").focus();
		return;
	}
	how === "radio" ? searchStations(query) : playOnMac("web", query, "", how === "add");
};

$("airWr").onclick = () => submitRadioSearch("radio");
$("airWp").onclick = () => submitRadioSearch("play");
$("airWa").onclick = () => submitRadioSearch("add");

$("airW").onkeydown = (event) => {
	if (event.key === "Enter" && !isConverting(event)) {
		event.preventDefault();
		submitRadioSearch(/^https?:/i.test(event.target.value.trim()) ? "play" : "radio");
	}
};

$("airOn").onclick = () => setShow(!mcState.on);
if (!pi.desk) $("airOn").disabled = true;
$("airNm").onchange = (event) => updateMcSettings({ name: event.target.value.trim().slice(0, 60) || MC_DEFAULTS.name });

document
	.querySelectorAll("[data-mcs]")
	.forEach((button) => (button.onclick = () => updateMcSettings({ style: button.dataset.mcs }).then(renderRadio)));

document
	.querySelectorAll("[data-mct]")
	.forEach((button) => (button.onclick = () => updateMcSettings({ talk: button.dataset.mct }).then(renderRadio)));

async function installVoices() {
	if (
		!(await confirmDialog(
			"Mac の中だけで動く、自然な声（Kokoro、Apache 2.0）を入れますか？ 約 380 MB を取り込み、2〜5分かかります。入れるには、無料のソフト「uv」が要ります。まだなければ、先にターミナルで「brew install uv」を実行してください。",
			"入れる",
		))
	)
		return;
	try {
		macState.mine = await callMac("voicesGet");
		watchMac();
		$("airBe").hidden = true;
		showToast("声を取り込んでいます。このまま使えます。");
	} catch (error) {
		showToast("取り込めませんでした。" + explainMacError(error.message), true);
	}
}

$("airGe").onclick = installVoices;

$("airVo").onchange = async (event) => {
	if (event.target.value === "get") {
		event.target.value = "";
		return installVoices();
	}
	return updateMcSettings({ voice: event.target.value }).then(() => sayNow(pickPhrase("id")));
};

const readMcInput = () => {
	const words = $("airSay").value.trim();
	if (!words) $("airSay").focus();
	return words;
};

$("airSn").onclick = () => {
	const words = readMcInput();
	if (words) {
		sayNow(words);
		$("airSay").value = "";
	}
};

$("airSl").onclick = () => {
	const words = readMcInput();
	if (!words) return;
	if (mcSettings().lines.length >= SCRIPT_LINES_MAX) {
		showToast(`台本は ${SCRIPT_LINES_MAX} 行までです。どれかを話すか消してから足してください。`, true);
		return;
	}
	updateMcSettings({ lines: [...mcSettings().lines, words] }).then(renderRadio);
	$("airSay").value = "";
};

$("airSay").onkeydown = (event) => {
	if (event.key === "Enter" && !isConverting(event)) {
		event.preventDefault();
		$("airSn").click();
	}
};

$("airHu").onclick = silenceMc;

bindHold(
	$("airTk"),
	() => holdMusicDown(true),
	() => holdMusicDown(false),
);

$("airHo").onclick = () => {
	ensureAudio();
	playMcHorn().then(() => duckMusic(now(), now() + 0.8));
};

$("airFi").onclick = () => openMcSettings();
