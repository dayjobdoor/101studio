// The preview panel: plays the selected song through mpv, and the spare player.

const previewStart = (song) => {
	const seconds = songLength(song) || 0;
	return macState.previewAt === "0"
		? 0
		: macState.previewAt === "q"
			? seconds * 0.25
			: macState.previewAt === "h"
				? seconds * 0.5
				: seconds * 0.75;
};

// Sends a song to mpv: by path when it lies in Music, else uploaded from this page.
async function previewSelected(song = allSongs().find((song) => song.id === selectedSongId)) {
	if (!song) {
		showToast("先に、一覧で曲を選んでください。");
		return;
	}
	if (!pi.desk) {
		showToast("試し聴きは、Pi のプラグイン版だけで使えます。", true);
		return;
	}
	try {
		if ($("fine").hidden || finePanel.key !== "mon") openPreviewPanel();
		macState.busy = song.name;
		let from = "music";
		let what = song.id.slice(2);
		if (!song.dir) {
			from = "upload";
			what = "ear";
			await pi.deskTake(
				"ear",
				song.file
					? new Blob([await song.file.arrayBuffer()])
					: new Blob([encodeWav((await prepareSong(song)).buffer)]),
			);
		}
		macState.now = await callMac("airPlay", {
			from,
			what,
			name: song.name.slice(0, 400),
			at: +previewStart(song).toFixed(2),
			add: false,
		});
		watchMac();
	} catch (error) {
		showToast("試し聴きできませんでした。" + explainMacError(error.message), true);
	}
	macState.busy = null;
}

const playPreview = async (from, what) => {
	try {
		macState.busy = what || "フォルダ";
		macState.now = await callMac("airPlay", { from, what, name: "", at: 0, add: false });
		watchMac();
	} catch (error) {
		showToast("再生できませんでした。" + explainMacError(error.message), true);
	}
	macState.busy = null;
};

const controlPreview = async (action, more = {}) => {
	try {
		const isForDesk = action === "output" || action === "stopJob";
		const reply = await callMac(isForDesk ? "deskControl" : "airDo", { action, ...more });
		macState.now = isForDesk ? await callMac("air") : reply;
		macState.at = performance.now();
	} catch (error) {
		showToast("操作できませんでした。" + explainMacError(error.message), true);
	}
};

function openPreviewPanel() {
	const currentPlayer = () => macState.now?.player;
	const title = el("b", { className: "mont" });
	const sub = el("span", { className: "lb" });
	const bar = el("div", { className: "monb", role: "slider", tabIndex: 0, ariaLabel: "再生位置" }, el("i"));
	const play = el("button", { className: "go" });
	const out = el("select", { ariaLabel: "音の出口", onchange: () => controlPreview("output", { output: out.value }) });
	const words = el("input", {
		type: "text",
		id: "monW",
		maxLength: 1900,
		placeholder: "URL または曲名",
		ariaLabel: "URL または曲名",
	});
	const get = el("button", { textContent: "取り込む", title: "URL の音声を、ミュージックの「101 Studio」に保存する" });
	const stopJ = el("button", { textContent: "中止", onclick: () => controlPreview("stopJob") });
	const job = el("p", { className: "lb", style: "white-space:normal;margin:0" });
	const select = el(
		"select",
		{ ariaLabel: "流すフォルダ" },
		...linkedFolders().map((folder) => el("option", { value: folder.path, textContent: folder.name })),
	);
	// Made as the panel is filled: a dial made before would not be among those the panel keeps up with the player.
	const volumeDial = () =>
		fineKnob({
			l: "音量",
			min: 0,
			max: 130,
			st: 1,
			def: PLAYER_VOLUME,
			f: (value) => value + "%",
			raw: true,
			get: () => currentPlayer()?.volume ?? PLAYER_VOLUME,
			set: (value) => controlPreview("volume", { to: value }),
		});
	const place = () => {
		const player = currentPlayer();
		return player
			? Math.min(
					player.duration || 1e9,
					player.position + (player.status === "playing" ? (performance.now() - macState.at) / 1000 : 0),
				)
			: 0;
	};
	const seek = (progress) => {
		const player = currentPlayer();
		if (player?.duration) controlPreview("seek", { to: +(clamp(progress, 0, 1) * player.duration).toFixed(2) });
	};
	bar.onpointerdown = (event) => {
		const rect = bar.getBoundingClientRect();
		seek((event.clientX - rect.left) / rect.width);
	};
	bar.onkeydown = (event) => {
		const player = currentPlayer();
		const seconds = event.key === "ArrowRight" ? 10 : event.key === "ArrowLeft" ? -10 : 0;
		if (seconds && player?.duration) {
			event.preventDefault();
			event.stopPropagation();
			seek((place() + seconds) / player.duration);
		}
	};
	play.onclick = () => {
		const status = currentPlayer()?.status;
		status === "playing"
			? controlPreview("pause")
			: status === "paused"
				? controlPreview("resume")
				: previewSelected();
	};
	const hear = () => {
		const typed = words.value.trim();
		if (typed) playPreview("web", typed);
		else words.focus();
	};
	words.onkeydown = (event) => {
		if (event.key === "Enter" && !isConverting(event)) {
			event.preventDefault();
			hear();
		}
	};
	get.onclick = async () => {
		const typed = words.value.trim();
		if (!/^https?:\/\//i.test(typed)) {
			showToast("取り込むには、曲のページの URL を貼ってください。", true);
			words.focus();
			return;
		}
		try {
			macState.mine = await callMac("deskFetch", { address: typed });
			watchMac();
		} catch (error) {
			showToast("取り込めませんでした。" + explainMacError(error.message), true);
		}
	};
	const outs = async () => {
		try {
			macState.outs = await callMac("deskOutputs");
			const value = currentPlayer()?.output || "auto";
			out.replaceChildren(
				...macState.outs.map((output) =>
					el("option", { value: output.id, textContent: output.id === "auto" ? "Mac の設定どおり" : output.name }),
				),
			);
			out.value = value;
		} catch (error) {
			out.replaceChildren(el("option", { textContent: "出口を調べられません" }));
		}
	};
	outs();
	const btn = (iconName, label, action) => {
		const button = el("button", { ariaLabel: label, title: label, onclick: action }, createIcon(iconName));
		return button;
	};
	openFinePanel(
		"mon",
		"この Mac のプレイヤー",
		() => [
			el(
				"div",
				{ className: "mon" },
				title,
				sub,
				bar,
				el(
					"div",
					{ className: "bar" },
					btn("prev", "前の曲", () => controlPreview("back")),
					play,
					btn("stop", "止める", () => controlPreview("stop")),
					btn("next", "次の曲", () => controlPreview("next")),
					el("button", {
						className: "on hot push",
						textContent: "選んだ曲を試し聴き (V)",
						onclick: () => previewSelected(),
					}),
				),
			),
			fineGroup(
				"出口と音量",
				el(
					"label",
					{ className: "fv wide2" },
					el("span", { className: "lb", textContent: "音の出口" }),
					el("div", { className: "bar", style: "flex-wrap:nowrap" }, out, btn("loop", "出口を調べ直す", outs)),
				),
				volumeDial(),
				fineSelect({
					l: "始める位置",
					opts: [
						["0", "頭から"],
						["q", "1/4 から"],
						["h", "まん中から"],
						["t", "3/4 から"],
					],
					get: () => macState.previewAt,
					set: (value) => {
						macState.previewAt = value;
					},
				}),
			),
			el("p", {
				className: "lb",
				style: "white-space:normal;margin:0",
				textContent:
					"デッキの音とは別の出口を選ぶと、会場に流さずに次の曲を聴けます。例: 会場は Bluetooth スピーカー、試し聴きは Mac につないだイヤホン。",
			}),
			el(
				"section",
				{},
				el("h3", { textContent: "ネットの曲（yt-dlp）" }),
				el(
					"div",
					{ className: "bar", style: "flex-wrap:nowrap" },
					words,
					el("button", { textContent: "聴く", onclick: hear }),
					get,
				),
				el("p", {
					className: "lb",
					style: "white-space:normal;margin:6px 0 0",
					textContent:
						"曲名で聴く場合は YouTube から探します。取り込みは、自分の曲や保存が許可された曲だけにしてください。",
				}),
			),
			el(
				"section",
				{},
				el("h3", { textContent: "予備プレイヤー" }),
				...(linkedFolders().length
					? [
							el(
								"div",
								{ className: "bar", style: "flex-wrap:nowrap" },
								select,
								el("button", {
									textContent: "このフォルダを流す",
									onclick: () => playPreview("folder", select.value),
								}),
							),
						]
					: []),
				el("p", {
					className: "lb",
					style: "white-space:normal;margin:6px 0 0",
					textContent: linkedFolders().length
						? `スタジオの画面が止まっても、${HOST_APP} が動いていれば流れ続けます。出口は会場側に切り替えてください。`
						: "「追加」からフォルダをつなぐと、ここから流し続けられます。",
				}),
			),
			el("div", { className: "bar", style: "flex-wrap:nowrap" }, job, stopJ),
		],
		{
			tick: () => {
				const mac = macState.now;
				const player = currentPlayer();
				const status = player?.status || "idle";
				const sig = mac ? status : "none";
				const set = (control, text) => {
					if (control.textContent !== text) control.textContent = text;
				};
				set(
					title,
					macState.busy && status !== "playing"
						? macState.busy
						: player?.title || (mac && !mac.mpv ? "mpv が入っていません" : "何も流していません"),
				);
				set(
					sub,
					!mac
						? macState.why || "Mac に問い合わせています…"
						: player.problem
							? explainMacError(player.problem)
							: status === "loading" || macState.busy
								? "開いています…"
								: status === "idle"
									? "V で、選んだ曲をここで聴けます"
									: `${formatTime(place())} / ${player.duration ? formatTime(player.duration) : "ライブ"}${player.count > 1 ? ` · ${player.place}/${player.count} 曲目` : ""}`,
				);
				bar.firstChild.style.width = (player?.duration ? clamp(place() / player.duration, 0, 1) * 100 : 0) + "%";
				const told = {
					ariaValueMin: "0",
					ariaValueMax: String(Math.round(player?.duration || 0)),
					ariaValueNow: String(Math.round(place())),
					ariaValueText: player?.duration ? `${formatTime(place())} / ${formatTime(player.duration)}` : "",
				};
				for (const [name, value] of Object.entries(told)) if (bar[name] !== value) bar[name] = value;
				if (play.dataset.s !== sig) {
					play.dataset.s = sig;
					play.ariaLabel = status === "playing" ? "一時停止" : "再生";
					play.replaceChildren(createIcon(status === "playing" ? "pause" : "play"));
				}
				const j = mac?.job;
				const go = j?.status === "running";
				stopJ.hidden = !go;
				get.disabled = !!go || (mac && !mac.ytdl);
				set(
					job,
					!j
						? ""
						: go
							? `${j.kind === "fetch" ? "取り込んでいます" : "書き出しています"}… ${Math.round(j.share * 100)}%`
							: "",
				);
				if (
					macState.outs &&
					document.activeElement !== out &&
					player &&
					out.value !== player.output &&
					macState.outs.some((output) => output.id === player.output)
				)
					out.value = player.output;
			},
		},
	);
	watchMac();
}

$("monB").onclick = () => ($("fine").hidden || finePanel.key !== "mon" ? openPreviewPanel() : closeFinePanel());

if (!pi.desk) $("monB").hidden = $("sgEar").hidden = true;

$("sgEar").onclick = () => {
	const [song] = sheetSongs;
	$("song").close();
	previewSelected(song);
};
