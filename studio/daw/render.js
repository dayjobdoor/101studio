// Renders the DAW page: track headers, channel strips, the master and the clip bar.

function renderSongSelect() {
	$("dSong").replaceChildren(
		el("option", { value: "", textContent: "一覧の曲" }),
		...allSongs().map((song) => el("option", { value: song.id, textContent: song.name })),
	);
}

$("dSong").onchange = (event) => {
	const song = allSongs().find((song) => song.id === event.target.value);
	event.target.value = "";
	if (song) unpackSong(song);
};

const updateTrack = (track, changes) =>
	commit({ ["trk:" + track.id]: { ...deepCopy(project["trk:" + track.id]), ...changes } });

function muteSoloButtons(track) {
	const box = el("div", { className: "ms" });
	for (const [key, letter, color, label] of [
		["mute", "M", "#ff9b3d", "ミュート"],
		["solo", "S", "#f2d34b", "ソロ"],
	]) {
		const button = el("button", {
			textContent: letter,
			ariaLabel: track.name + " " + label,
			onclick: () => updateTrack(track, { [key]: !track[key] }),
		});
		button.style.setProperty("--c", color);
		setPressed(button, track[key]);
		box.append(button);
	}
	return box;
}

const volumeLabel = (value) =>
	value <= 0.001 ? "−∞ dB" : signed((20 * Math.log10(value ** 2 * 1.4)).toFixed(1)).replace("-", "−") + " dB";

/** The DAW without a track: ways to a first one. */
const noTracksYet = () =>
	blankPage(
		"まだトラックがありません",
		"言葉で頼むと1曲できます。弾いて録ることも、見本の曲をトラックに分けて試すこともできます。",
		[
			["言葉から作曲する", openComposePanel, "wand"],
			["鍵盤で弾く", openKeyMode, "keys"],
			["見本の曲を並べる", () => unpackSong(BUILTIN_SONGS[0]), "wave"],
		],
	);

function renderDaw() {
	needsRedraw = true;
	if (currentPage !== "daw") return;
	const trackList = tracks();
	RULER_HEIGHT = 28 + (arrangementMarks().length ? MARKER_HEIGHT : 0);
	setButtonIcon($("dPlay"), daw.playing ? "stop" : "play", daw.playing ? "停止" : "再生");
	setPressed($("dPlay"), daw.playing);
	setPressed($("dLoop"), daw.loop);
	if (document.activeElement !== $("dBpm")) $("dBpm").value = Math.round(projectBpm());
	renderSongName();
	const view = daw.view || "edit";
	$("dMix").hidden = view !== "mix";
	$("dEdit").hidden = view !== "edit";
	$("dDub").hidden = view !== "dub";
	$("dTools").hidden = view === "dub";
	$("dTools").dataset.view = view;
	const voiceRow = isTakeOnNewTrack();
	const blank = !trackList.length && !noteTake.on && !voiceRow;
	if (blank && !$("dBlank").childElementCount) $("dBlank").replaceChildren(noTracksYet());
	$("dBlank").hidden = !blank;
	document.querySelectorAll("[data-v]").forEach((button) => setPressed(button, button.dataset.v === view));
	if (view === "dub") renderDub();
	renderClipBar();
	for (const b of document.querySelectorAll("[data-e=split],[data-e=dup],[data-e=del],[data-e=copy]"))
		b.disabled = !daw.sel;
	if (daw.fading) return;
	const had = document.activeElement?.ariaLabel;
	const meter = (track) => {
		const i = el("i");
		i.dataset.m = track.id;
		return el("span", { className: "led" }, i);
	};
	$("dHeads").replaceChildren(
		el("div", { style: `height:${RULER_HEIGHT}px` }),
		...trackList.map((track, i) => {
			const button = el("button", {
				className: "nm2",
				textContent: track.name,
				title: "ダブルクリックで名前を変更",
				onclick: () => {
					daw.trk = track.id;
					renderDaw();
				},
				ondblclick: async () => {
					const newName = await confirmDialog("トラック名", "変更する", track.name);
					// Called off, the question answers false.
					if (typeof newName === "string" && newName.trim())
						updateTrack(track, { name: newName.trim().slice(0, 40) });
				},
			});
			const buttons = muteSoloButtons(track);
			buttons.append(
				el(
					"button",
					{
						className: "x",
						title: "トラックを削除",
						ariaLabel: track.name + " を削除",
						onclick: () => {
							const changes = { ["trk:" + track.id]: null };
							for (const clip of clips()) if (clip.trk === track.id) changes["clip:" + clip.id] = null;
							commit(changes);
							showToast(`「${track.name}」を削除しました。「戻す」で戻せます。`);
						},
					},
					createIcon("x"),
				),
			);
			const box = el(
				"div",
				{ className: "th" + (daw.trk === track.id ? " sel" : "") },
				button,
				buttons,
				meter(track),
			);
			box.style.setProperty("--c", trackColor(track, i));
			return box;
		}),
		...(voiceRow ? [el("div", { className: "th taken" }, el("span", { className: "nm2", textContent: "声" }))] : []),
	);
	const rows = trackList.length + ((noteTake.on && !noteTake.track) || voiceRow ? 1 : 0); // A take without a track is drawn below them.
	trackRowHeight = clamp(
		Math.floor(($("dEdit").clientHeight - $("mini").clientHeight - RULER_HEIGHT - 3) / Math.max(3, rows)),
		42,
		64,
	);
	$("dEdit").style.setProperty("--row", trackRowHeight + "px");
	$("lanes").style.height = RULER_HEIGHT + Math.max(3, rows) * trackRowHeight + "px";
	if (daw.view === "mix") {
		const strips = trackList.map((track, i) => {
			const tryIt = (changes) => {
				const channel = channelStrips.get(track.id);
				if (channel) channel.set({ ...track, ...changes }, tracks());
			};
			const dbLabel = el("span", { className: "db", textContent: volumeLabel(track.vol ?? 0.8) });
			const inp = (key, min, max, label, def, stepSize = 0.01) => {
				const x = el("input", {
					type: "range",
					min,
					max,
					step: stepSize,
					value: key === "hp" ? lowCutStep(track.hp) : (track[key] ?? def),
					ariaLabel: track.name + " " + label,
				});
				x.oninput = () => {
					daw.fading = true;
					tryIt({ [key]: +x.value });
					if (key === "vol") dbLabel.textContent = volumeLabel(+x.value);
				};
				x.onchange = () => {
					daw.fading = false;
					updateTrack(track, { [key]: +x.value });
				};
				x.ondblclick = () => updateTrack(track, { [key]: def });
				return x;
			};
			const addKnob = (x, label, format, mid) => {
				const dial = createKnob(x, label, format, mid);
				dial.style.setProperty("--k", "34px");
				return dial;
			};
			const dbText = (value) => signed(value) + " dB";
			const value = inp("vol", 0, 1, "音量", 0.8, 0.001);
			value.className = "f v";
			const box = el(
				"div",
				{ className: "strip" },
				el(
					"div",
					{ className: "kk" },
					addKnob(inp("hi", -15, 12, "高音", 0, 0.1), "HI", dbText, 0),
					(() => {
						const x = inp("cp", 0, 1, "コンプレッサー", 0);
						x.oninput = () => {
							daw.fading = true;
							tryIt({ cp: +x.value, c: null });
						};
						x.onchange = () => {
							daw.fading = false;
							updateTrack(track, { cp: +x.value, c: undefined });
						};
						x.ondblclick = () => updateTrack(track, { cp: 0, c: undefined });
						return addKnob(x, "COMP", (value) =>
							track.c && value === (track.cp || 0)
								? compressorOf(track).ra + ":1"
								: value
									? percent(value)
									: "OFF",
						);
					})(),
					addKnob(inp("md", -15, 12, "中音", 0, 0.1), "MID", dbText, 0),
					addKnob(inp("es", 0, 1, "エコーへ送る量", 0), "ECHO", percent),
					addKnob(inp("lo", -15, 12, "低音", 0, 0.1), "LOW", dbText, 0),
					addKnob(inp("rs", 0, 1, "リバーブへ送る量", 0), "REV", percent),
					addKnob(
						inp("pan", -1, 1, "パン", 0),
						"PAN",
						(x) => (x ? (x < 0 ? "L " : "R ") + Math.round(Math.abs(x) * 100) : "C"),
						0,
					),
					addKnob(inp("hp", 0, BIG_KNOB_HZ.length - 1, "低音カット", 0, 1), "CUT", (x) =>
						x ? (x === lowCutStep(track.hp) ? lowCutHz(track.hp) : BIG_KNOB_HZ[x]) + "" : "OFF",
					),
				),
				muteSoloButtons(track),
				el("div", { className: "fad" }, value, meter(track)),
				dbLabel,
				el("button", {
					className: "t",
					textContent: track.name,
					title: "このトラックを細かく調整",
					ariaLabel: track.name + " を細かく調整",
					onclick: () => openTrackSettings(track.id),
				}),
			);
			dbLabel.title = "押して dB を入力";
			dbLabel.onclick = () =>
				openNumberInput(dbLabel, dbLabel.textContent, (text) => {
					const parsed = parseKnobInput(value, volumeLabel, text);
					if (parsed != null) updateTrack(track, { vol: +parsed.toFixed(4) });
				});
			box.style.setProperty("--c", trackColor(track, i));
			return box;
		});
		if (!daw.mst) {
			const i = el("i", { id: "mstL" });
			daw.mst = el(
				"div",
				{ className: "strip mst" },
				el("div", { id: "mstBox" }),
				el(
					"div",
					{ className: "fad", style: "justify-content:center" },
					createMasterKnob("46px"),
					el("span", { className: "led", style: "width:12px" }, i),
				),
				el("button", {
					className: "t",
					textContent: "マスタリング",
					title: "マスタリングを細かく調整",
					onclick: () => openMasterSettings(),
				}),
			);
		}
		$("dMix").replaceChildren(...(strips.length ? strips : [noTracksYet()]), daw.mst);
		renderMaster();
	}
	if (had)
		for (const x of document.querySelectorAll("#dMix input,#dHeads button,#dMix button"))
			if (x.ariaLabel === had) {
				x.focus();
				break;
			}
	const clip = project["clip:" + daw.sel];
	if (clip?.src?.t === "notes") renderRollControls(clip);
	renderKeyboard();
}

function renderMaster() {
	const master = masterSettings();
	const box = $("mstBox") ?? daw.mst.querySelector("#mstBox");
	const on = el("button", {
		textContent: master.on ? "オン" : "オフ",
		onclick: () => commit({ mst: masterWith({ on: master.on ? 0 : 1 }) }),
	});
	setPressed(on, master.on);
	on.style.setProperty("--c", "var(--go)");
	const select = el(
		"select",
		{
			ariaLabel: "目標の音量",
			onchange: (event) => commit({ mst: masterWith({ target: +event.target.value }) }, false),
		},
		...[
			[-14, "配信 −14"],
			[-11, "標準 −11"],
			[-9, "大きめ −9"],
			...([-14, -11, -9].includes(master.target)
				? []
				: [[master.target, String(master.target).replace("-", "−") + " LUFS"]]),
		].map(([value, label]) => el("option", { value: value, textContent: label, selected: value === master.target })),
	);
	const go = el("button", {
		className: "on hot",
		textContent: "おまかせ",
		title: "ミックス全体を測り、音の傾きと音量を整えます",
		// Each setting it saves draws this button anew: what runs is kept beside it, not on it.
		disabled: daw.mastering,
		onclick: async () => {
			if (daw.mastering) return;
			if (!clips().length) {
				showToast("まだクリップがありません。", true);
				return;
			}
			daw.mastering = true;
			renderMaster();
			showToast("ミックス全体を測って、整えています…");
			try {
				const result = await autoMaster(+select.value);
				showToast(
					`マスタリングしました。${result.was.toFixed(1)} → ${result.now.toFixed(1)} LUFS、低音 ${signed(result.low)}、高音 ${signed(result.high)} dB。`,
				);
			} catch (error) {
				showToast("マスタリングできませんでした。" + error.message, true);
			}
			daw.mastering = false;
			renderDaw();
		},
	});
	const addKnob = (key, label, min, max, stepSize, format, mid) => {
		const x = el("input", {
			type: "range",
			min,
			max,
			step: stepSize,
			value: master[key],
			ariaLabel: "マスター " + label,
		});
		x.oninput = () => {
			daw.fading = true;
			if (liveDesk) liveDesk.master({ ...masterSettings(), [key]: +x.value }, now());
		};
		x.onchange = () => {
			daw.fading = false;
			commit({ mst: masterWith({ [key]: +x.value }) });
		};
		x.ondblclick = () => commit({ mst: masterWith({ [key]: MASTER_DEFAULTS[key] }) });
		const dial = createKnob(x, label, format, mid);
		dial.style.setProperty("--k", "34px");
		return dial;
	};
	const dbText = (value) => signed(value) + " dB";
	const button = el("button", {
		textContent: "聴き比べ",
		title: "押している間、マスタリング前の音",
		disabled: !master.on,
	});
	bindHold(
		button,
		() => {
			if (liveDesk) {
				liveDesk.master(MASTER_DEFAULTS, now());
				rampTo(liveDesk.out.gain, 1, now());
			}
		},
		() => updateStrips(),
	);
	box.replaceChildren(
		el("div", { className: "bar mm" }, on, go, button, select),
		el(
			"div",
			{ className: "kk" },
			addKnob("low", "LOW", -9, 9, 0.1, dbText, 0),
			addKnob("mid", "MID", -9, 9, 0.1, dbText, 0),
			addKnob("high", "HIGH", -9, 9, 0.1, dbText, 0),
			(() => {
				const dial = addKnob("glue", "GLUE", 0, 1, 0.01, (value) =>
					master.gc && value === master.glue ? master.gc.ra + ":1" : percent(value),
				);
				const x = dial.querySelector("input");
				x.oninput = () => {
					daw.fading = true;
					liveDesk?.master({ ...masterSettings(), glue: +x.value, gc: undefined }, now());
				};
				x.onchange = () => {
					daw.fading = false;
					commit({ mst: masterWith({ glue: +x.value, gc: undefined }) });
				};
				return dial;
			})(),
			addKnob("width", "WIDTH", -1, 1, 0.01, (value) => (value ? signed(Math.round(value * 100)) + "%" : "元"), 0),
		),
		el("div", {
			className: "lb",
			textContent: master.lufs != null && master.on ? `${master.lufs.toFixed(1)} LUFS` : "未計測",
		}),
	);
}

// For audio clips: how the clip follows the tempo.
function renderClipBar() {
	const clip = project["clip:" + daw.sel];
	const isAudio = clip && (clip.src.t === "file" || clip.src.t === "slice");
	$("dClip").hidden = !clip || (daw.view || "edit") !== "edit";
	if (!clip) return;
	$("cName").textContent = clip.name;
	renderVoiceButton(clip);
	for (const [key, x] of Object.entries(clipKnobs)) {
		x.max = key === "g" ? 12 : Math.max(0.25, Math.floor(clip.len * 2) / 4);
		x.value = clip[key] || 0;
	}
	$("cFitL").hidden = !isAudio;
	if (!isAudio) return;
	$("cFit").value = clip.src.warp ? "warp" : clip.src.beats ? String(clip.src.beats) : "";
	$("cFit").querySelector("[value=warp]").disabled = clip.src.t !== "file";
}

const clipKnobs = {};

for (const [key, label, min, max, stepSize, format] of [
	["g", "音量", -36, 12, 0.1, (value) => signed(value) + " dB"],
	["fi", "フェードイン", 0, 16, 0.05, (value) => value + "拍"],
	["fo", "フェードアウト", 0, 16, 0.05, (value) => value + "拍"],
]) {
	const x = el("input", { type: "range", min, max, step: stepSize, value: 0, ariaLabel: "クリップの" + label });
	x.onchange = () => {
		const clip = project["clip:" + daw.sel];
		if (clip) commit({ ["clip:" + daw.sel]: { ...deepCopy(clip), [key]: +x.value } });
	};
	x.ondblclick = () => {
		x.value = 0;
		x.onchange();
	};
	clipKnobs[key] = x;
	const dial = createKnob(x, label, format, key === "g" ? 0 : null);
	dial.classList.add("row1");
	$("cKnobs").append(dial);
}

$("cFit").onchange = async (event) => {
	const id = daw.sel;
	const clip = project["clip:" + id];
	const mode = event.target.value;
	if (!clip) return;
	const { warp: _warp, beats: _beats, ...src } = clip.src;
	if (mode === "warp") src.warp = 1;
	else if (mode) src.beats = +mode;
	try {
		showToast("テンポを合わせています…");
		const built = await ensureSource(src);
		// It may have been moved or taken away in the meantime.
		const clipNow = project["clip:" + id];
		if (!clipNow) return;
		await commit({
			["clip:" + id]: {
				...deepCopy(clipNow),
				src,
				off: 0,
				len: mode && mode !== "warp" ? +mode : +(built.buffer.duration / secondsPerBeat()).toFixed(4),
			},
		});
		showToast(
			mode === "warp"
				? "曲の拍をグリッドにそろえました。"
				: mode
					? `${mode} 拍のループにしました。`
					: "もとの速さに戻しました。",
		);
	} catch (error) {
		showToast("合わせられませんでした。" + error.message, true);
		renderClipBar();
	}
};
