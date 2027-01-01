// Records the master output to a file.

let recording = null;

const renderRecordingTime = () => {
	if (recording) $("recT").textContent = formatTime((performance.now() - recording.t) / 1000);
};

setInterval(renderRecordingTime, 500);

$("rec").onclick = () => {
	if (recording) {
		recording.r.stop();
		return;
	}
	// The button is hidden where nothing can be recorded or kept, but the finder and a controller press it all the same.
	const type =
		window.MediaRecorder &&
		pi.save &&
		["audio/mp4", "audio/webm"].find((type) => MediaRecorder.isTypeSupported(type));
	if (!type) {
		showToast("この画面では録音できません。", true);
		return;
	}
	ensureAudio();
	const to = audioCtx.createMediaStreamDestination();
	const parts = [];
	recordOutput().connect(to);
	const recorder = new MediaRecorder(to.stream, { mimeType: type, audioBitsPerSecond: 256e3 });
	recorder.ondataavailable = (event) => {
		if (event.data.size) parts.push(event.data);
	};
	recorder.onstop = async () => {
		recordOutput().disconnect(to);
		recording = null;
		setPressed($("rec"), false);
		$("recT").textContent = "";
		try {
			await pi.save(`DJ ${timestamp()}.${type === "audio/mp4" ? "m4a" : "webm"}`, new Blob(parts, { type }));
			showToast("録音をダウンロードしました。");
		} catch {
			showToast("録音を保存できませんでした。", true);
		}
	};
	recorder.start(1000);
	recording = { r: recorder, t: performance.now() };
	setPressed($("rec"), true);
	renderRecordingTime();
	showToast("録音を始めました。もう一度押すと止まり、ファイルに保存します。");
};
