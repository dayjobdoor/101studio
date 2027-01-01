// The Mac's own programs. mpv plays on a separate output, for previews and as a spare player that outlives this page; ffmpeg
// writes exports; yt-dlp fetches songs.

// `mine`: the job this page began. `busy`: what is being opened. `why`: what the Mac said when it could not be asked.
// `previewAt`: where in a song a preview begins: its head ("0"), a quarter in ("q"), the half ("h") or three quarters ("t").
const macState = {
	now: null,
	outs: null,
	timer: null,
	at: 0,
	previewAt: "q",
	told: 0,
	mine: null,
	busy: null,
	why: "",
};

/** The volume the Mac's player begins at (`mac/player.ts`), in percent: what a double click on its volume goes back to. */
const PLAYER_VOLUME = 80;

const callMac = async (name, args) => {
	if (!pi.desk) throw new Error("Pi のプラグイン版だけで使えます");
	return pi.desk(name, args);
};

async function refreshMac() {
	if (!pi.desk) return;
	try {
		macState.now = await callMac("air");
		macState.at = performance.now();
		reportMacJob();
	} catch (error) {
		macState.now = null;
		macState.why = error.message;
	}
}

const MAC_SILENT_MS = 20_000;
/**
 * Waits for the Mac to finish job `id` and answers it. `meanwhile` is called with the job at every look; when it throws, the
 * job is stopped too.
 */
async function macJobDone(id, meanwhile = () => {}) {
	let silentSince = null;
	for (;;) {
		await refreshMac();
		const job = macState.now?.job;
		if (job?.id === id && job.status === "failed") throw new Error(explainMacError(job.words));
		if (job?.id === id && job.status !== "running") return job;
		// The Mac does one job at a time: another one took this one's place before its end was seen, or the Mac began anew.
		if (macState.now && job?.id !== id) throw new Error("Mac での作業が見つかりません。もう一度お試しください。");
		if (macState.now) silentSince = null;
		else silentSince ??= performance.now();
		if (silentSince !== null && performance.now() - silentSince > MAC_SILENT_MS)
			throw new Error("Mac から返事がありません");
		try {
			meanwhile(job);
		} catch (error) {
			if (job?.id === id) await callMac("deskControl", { action: "stopJob" }).catch(() => {});
			throw error;
		}
		await new Promise((resolve) => setTimeout(resolve, 300));
	}
}

const watchMac = () => {
	clearInterval(macState.timer);
	refreshMac().then(renderRadio);
	macState.timer = setInterval(() => {
		const mac = macState.now;
		if ($("fine").hidden && currentPage !== "air" && mac?.job?.status !== "running") {
			clearInterval(macState.timer);
			return;
		}
		refreshMac().then(renderRadio);
	}, 700);
};

// Reports a finished job once, on whichever page the person is.
function reportMacJob() {
	const j = macState.now?.job;
	if (!j || j.status === "running" || macState.told === j.id || macState.mine !== j.id) return;
	macState.told = j.id;
	if (j.status === "failed" && j.words === "stopped") {
		showToast("中止しました。");
		return;
	}
	if (j.status === "failed") {
		showToast(
			(j.kind === "fetch" ? "取り込めませんでした。" : "書き出せませんでした。") + explainMacError(j.words),
			true,
		);
		return;
	}
	if (j.file === "自然な声") {
		radioView.voices = null;
		voiceCache.clear();
		if (currentPage === "air") openRadio();
		showToast("自然な声が使えるようになりました。");
		return;
	}
	if (j.kind === "fetch") {
		showToast(`「${j.file}」を取り込みました。`);
		linkStudioFolder();
	} else {
		noteExportedFile(/\.mp4$/.test(j.file) ? "film" : "file", j);
		// An open panel tells of it itself.
		if (!/\.mp4$/.test(j.file) && ($("fine").hidden || finePanel.key !== "out"))
			showToast(`ミュージックの「101 Studio」に「${j.file}」を保存しました。${describeLoudness(j)}`, false, [
				"Finder で見る",
				() => showExportedFile(j.id),
			]);
	}
}

const describeLoudness = (loudness) =>
	`平均 ${loudness.lufs.toFixed(1)} LUFS、いちばん高い山 ${loudness.peak.toFixed(1)} dBTP。${loudness.peak > -0.2 ? "圧縮で山が高くなっています。マスタリングの上限を 1 dB ほど下げると安全です。" : ""}`;

const explainMacError = (message) =>
	/not a bot|sign in to confirm|cookies/i.test(message)
		? "YouTube がログインを求めています。yt-dlp の設定にログイン情報（cookies）を足すと使える場合があります。"
		: /unsupported url/i.test(message)
			? "このページには対応していません。"
			: / is not installed/.test(message)
				? `${message.replace(/ is not installed/, "")} が入っていません。ターミナルで「brew install ${message.replace(/ is not installed/, "")}」を実行すると使えます。`
				: /no MPEG-1 Layer III frames/.test(message)
					? "この MP3 には対応していません（サンプルレートが 32 kHz 未満など）。"
					: /loading failed|no audio or video data|unrecognized/i.test(message)
						? "音を開けませんでした。"
						: /took too long/.test(message)
							? "時間がかかりすぎたので止めました。"
							: /the song is locked/.test(message)
								? "曲のファイルがロックされているか、読み取り専用です。"
								: /\bbusy$/.test(message)
									? "前の作業がまだ終わっていません。"
									: /file is no longer there|file of that job is not known/.test(message)
										? "ファイルが見つかりません。動かしたか、名前を変えたようです。"
										: message;

async function linkStudioFolder() {
	if (!linkedFolders().some((folder) => folder.path === "101 Studio"))
		await commit({ ["dir:" + createId()]: { path: "101 Studio", name: "101 Studio", ord: Date.now() } });
	await readLinkedFolders(
		false,
		linkedFolders().filter((folder) => folder.path === "101 Studio" || (folder.path === "" && folder.deep)),
	);
}
