// The export panel: writes the mix as an audio file.

function openExportPanel() {
	if (!clips().length) {
		showToast("まだクリップがありません。", true);
		return;
	}
	const saved = project.out || {};
	// The song's name, unless another title was typed for an export of it; the time as long as it has neither.
	const offered = saved.title || songFileName();
	const fields = { title: offered, artist: saved.artist || "", album: saved.album || "" };
	const inp = (key, label) => {
		const x = el("input", {
			type: "text",
			maxLength: 200,
			value: fields[key],
			ariaLabel: label,
			oninput: () => {
				fields[key] = x.value;
			},
		});
		return el("label", { className: "fv wide2" }, el("span", { className: "lb", textContent: label }), x);
	};
	let format = saved.format || "mp3";
	const told = el("p", { className: "lb", style: "white-space:normal;margin:0", role: "status" });
	const bar = el("div", { className: "monb", hidden: true }, el("i"));
	const result = el("div", { className: "bar", hidden: true });
	const go = el("button", { className: "on hot", textContent: "ミュージックに保存" });
	const stop = el("button", {
		textContent: "中止",
		hidden: true,
		onclick: () => callMac("deskControl", { action: "stopJob" }).catch(() => {}),
	});
	let busy = false;
	let shown = null;
	go.onclick = async () => {
		busy = true;
		stopExportedSound();
		shown = null;
		told.textContent = "ミックスを作っています…";
		try {
			const typed = fields.title.trim();
			const isTyped = typed && typed !== offered;
			const title = isTyped || saved.title ? { title: typed || offered } : {};
			// A song without a name gets the title that was typed for it.
			const named = isTyped && !songTitle() ? { proj: { ...songInWork(), name: typed.slice(0, 60) } } : {};
			await commit({ out: { format, artist: fields.artist, album: fields.album, ...title }, ...named }, false);
			await exportMix(typed || offered, format, {
				title: typed || offered,
				artist: fields.artist,
				album: fields.album,
			});
			await refreshMac();
			watchMac();
		} catch (error) {
			told.textContent = "";
			showToast("書き出せませんでした。" + explainMacError(error.message), true);
		}
		busy = false;
	};
	openFinePanel(
		"out",
		"ミックスの書き出し",
		() => [
			fineGroup(
				"ファイル",
				fineSelect({
					l: "形式",
					opts: [
						["flac", "FLAC 16-bit（ロスレス）"],
						["flac24", "FLAC 24-bit（ハイレゾ・ロスレス）"],
						["alac", "ALAC .m4a（Apple Lossless）"],
						["aiff", "AIFF 16-bit（CDJ・タグ対応）"],
						["aiff24", "AIFF 24-bit（ハイレゾ・CDJ対応）"],
						["wav", "WAV 16-bit"],
						["wav24", "WAV 24-bit"],
						["mp3", "MP3 320k"],
						["m4a", "M4A AAC 256k"],
						["opus", "Opus 160k"],
					],
					get: () => format,
					set: (value) => {
						format = value;
					},
				}),
				inp("title", "曲名"),
				inp("artist", "アーティスト"),
				inp("album", "アルバム"),
			),
			el("p", {
				className: "lb",
				style: "white-space:normal;margin:0",
				textContent:
					"曲の終わりに 3 秒の余韻を付けて、ミュージックの「101 Studio」フォルダに保存します。同じ名前があれば番号を付け、上書きしません。保存したファイルそのものの大きさも測ります。",
			}),
			el("div", { className: "bar" }, go, stop),
			bar,
			told,
			result,
		],
		{
			ok: () => currentPage === "daw",
			end: stopExportedSound,
			tick: () => {
				const j = macState.now?.job;
				const mine = !busy && j && j.id === macState.mine ? j : null;
				const run = j?.status === "running";
				go.disabled = busy || run;
				stop.hidden = bar.hidden = mine?.status !== "running";
				bar.firstChild.style.width = `${(mine?.share ?? 0) * 100}%`;
				const isDone = mine?.status === "done" && mine.kind === "export";
				result.hidden = !isDone;
				if (busy) return;
				told.textContent =
					mine?.status === "running"
						? `書き出しています… ${Math.round(mine.share * 100)}%`
						: isDone
							? `「${mine.file}」を保存しました。${describeLoudness(mine)}`
							: "";
				if (!isDone || shown === mine.id) return;
				shown = mine.id;
				result.replaceChildren(
					...(/\.mp4$/.test(mine.file) ? [] : [hearFileButton(mine.file)]),
					showFileButton(mine.id),
					el("button", { onclick: () => $("dFilm").click() }, createIcon("film"), "動画にする"),
				);
			},
		},
	);
}

/** The file of an export that is played, straight from the Music folder: what was written, not the song as it is now. */
const exportedSound = { source: null, asks: 0, stopped: null };

function stopExportedSound() {
	exportedSound.asks++;
	const { source, stopped } = exportedSound;
	Object.assign(exportedSound, { source: null, stopped: null });
	source?.stop();
	stopped?.();
}

function hearFileButton(file) {
	const button = el("button", { className: "go" });
	const rest = () => {
		setButtonFace(button, "play", "聴く");
		button.disabled = false;
	};
	rest();
	button.onclick = async () => {
		const wasOn = exportedSound.stopped === rest;
		stopExportedSound();
		if (wasOn) return;
		if (daw.playing) stopDaw();
		ensureAudio();
		const ask = exportedSound.asks;
		exportedSound.stopped = rest;
		button.disabled = true;
		try {
			const buffer = await decodeAudio(await pi.music.read(`101 Studio/${file}`));
			if (ask !== exportedSound.asks) return;
			const source = audioCtx.createBufferSource();
			source.buffer = buffer;
			source.connect(masterGain);
			source.onended = () => exportedSound.source === source && stopExportedSound();
			source.start();
			exportedSound.source = source;
			setButtonFace(button, "stop", "止める");
			button.disabled = false;
		} catch (error) {
			if (ask !== exportedSound.asks) return;
			stopExportedSound();
			showToast("再生できません。" + explainMacError(error.message), true);
		}
	};
	return button;
}

/** Shows the file that a job of the Mac wrote, in its folder. */
const showExportedFile = (job) =>
	callMac("deskShow", { job }).catch((error) =>
		showToast("Finder で見せられませんでした。" + explainMacError(error.message), true),
	);
const showFileButton = (job) =>
	el("button", { onclick: () => showExportedFile(job) }, createIcon("folder"), "Finder で見る");

$("dOut").onclick = openExportPanel;

if (!pi.desk) $("dOut").hidden = true;
