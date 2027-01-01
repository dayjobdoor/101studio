// Live streaming and recording of the broadcast.

// `how` and `withShow` are the panel's choices: kept here, so that a panel opened again ends the broadcast as it was begun.
// `retry`: the timer of the one try that is due after a stream broke off.
const castState = {
	on: false,
	rec: null,
	q: [],
	busy: false,
	now: null,
	tries: 0,
	to: "",
	video: false,
	how: "file",
	withShow: true,
	off: null,
	retry: 0,
};

async function startCast() {
	ensureAudio();
	const types = castState.video
		? ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4", "video/webm;codecs=vp8,opus"]
		: ["audio/mp4", "audio/webm;codecs=opus"];
	const type = types.find((type) => MediaRecorder.isTypeSupported(type));
	if (!type) throw new Error("この画面では配信できません");
	castState.now = await callMac("castStart", { to: castState.to, video: castState.video, name: mcSettings().name });
	try {
		recordBroadcast(type);
	} catch (error) {
		// The Mac already waits for the broadcast's pieces.
		haltCastRecorder();
		await callMac("castStop").catch(() => null);
		throw error;
	}
	castState.on = true;
}

/** Records what goes out, a second at a time, for `sendCastPieces`. */
function recordBroadcast(type) {
	const to = audioCtx.createMediaStreamDestination();
	recordOutput().connect(to);
	castState.off = () => {
		try {
			recordOutput().disconnect(to);
		} catch {}
	};
	const stream = new MediaStream(to.stream.getAudioTracks());
	if (castState.video) {
		if (!visualState.on) openVisuals();
		for (const track of $("vizC").captureStream(30).getVideoTracks()) stream.addTrack(track);
	}
	const recorder = (castState.rec = new MediaRecorder(stream, {
		mimeType: type,
		audioBitsPerSecond: 192e3,
		videoBitsPerSecond: 45e5,
	}));

	castState.q = [];
	recorder.ondataavailable = (event) => {
		if (event.data.size) {
			castState.q.push(event.data);
			sendCastPieces();
		}
	};
	recorder.start(1000);
}

async function sendCastPieces() {
	if (castState.busy) return;
	castState.busy = true;
	try {
		while (castState.q.length) {
			const piece = castState.q.shift();
			castState.now = await pi.cast(piece);
			if (castState.now.status === "failed") {
				reconnectCast();
				break;
			}
			if (castState.now.status === "live") castState.tries = 0;
		}
	} catch {
		reconnectCast();
	}
	castState.busy = false;
	if (castState.q.length > 60) {
		castState.q = [];
		reconnectCast();
	}
}

function reconnectCast() {
	if (!castState.on) return;
	// What the stopped recorder still hands out belongs to the stream that broke: sent, it would count as a second break.
	if (castState.rec) castState.rec.ondataavailable = null;
	castState.q = [];
	haltCastRecorder();
	if (castState.to && castState.tries++ < 20) {
		showToast(`配信が切れました。つなぎ直しています（${castState.tries} 回目）…`, true);
		castState.on = true;
		castState.retry = setTimeout(
			() => {
				if (castState.on)
					startCast().catch(() => {
						// A try that could not be recorded switched the stream off, but nobody ended it: the next try is due.
						castState.on = true;
						reconnectCast();
					});
			},
			Math.min(30_000, 2000 * castState.tries),
		);
	} else showToast("配信が止まりました。" + (castState.now?.words || ""), true);
}

function haltCastRecorder() {
	castState.on = false;
	clearTimeout(castState.retry);
	try {
		if (castState.rec?.state !== "inactive") castState.rec.stop();
	} catch {}
	castState.off?.();
	castState.rec = null;
}

async function endCast() {
	haltCastRecorder();
	await new Promise((resolve) => setTimeout(resolve, 600));
	for (let i = 0; i < 50 && (castState.busy || castState.q.length); i++)
		await new Promise((resolve) => setTimeout(resolve, 100));
	castState.now = await callMac("castStop").catch(() => null);
	// The address holds the stream key, which is for the time of the stream only.
	castState.to = "";
}

function openCastPanel() {
	const url = el("input", {
		type: "text",
		ariaLabel: "配信先のアドレス",
		placeholder: "rtmp://a.rtmp.youtube.com/live2",
		maxLength: 900,
		autocomplete: "off",
	});
	const key = el("input", {
		type: "password",
		ariaLabel: "ストリームキー",
		placeholder: "ストリームキー",
		maxLength: 900,
		autocomplete: "off",
	});
	const text = el("p", { className: "lb", style: "white-space:normal;margin:0" });
	const go = el("button", { className: "rec", style: "min-height:44px;min-width:140px" });
	const fields = el("div", { style: "display:grid;gap:6px" }, url, key);
	const showFields = () => {
		fields.hidden = castState.how === "file";
		key.hidden = castState.how !== "rtmp";
	};
	go.onclick = async () => {
		go.disabled = true;
		try {
			if (castState.on) {
				await endCast();
				if (mcState.on && castState.withShow) await setShow(false);
				showToast("配信を終えました。");
			} else {
				const base = url.value.trim();
				if (castState.how === "rtmp" && !/^rtmps?:\/\//i.test(base)) {
					showToast("配信先のアドレス（rtmp:// で始まるもの）を入れてください。", true);
					url.focus();
					go.disabled = false;
					return;
				}
				if (castState.how === "ice" && !/^icecast:\/\//i.test(base)) {
					showToast("icecast://source:パスワード@ホスト:8000/名前 の形で入れてください。", true);
					url.focus();
					go.disabled = false;
					return;
				}
				castState.to =
					castState.how === "file"
						? ""
						: castState.how === "ice"
							? base
							: base.replace(/\/+$/, "") + (key.value.trim() ? "/" + key.value.trim() : "");
				castState.tries = 0;
				await startCast();
				key.value = "";
				if (castState.withShow && !mcState.on) await setShow(true);
				showToast(
					castState.how === "file"
						? "放送を録音しています。"
						: "配信を始めました。相手側の画面で届いているか確かめてください。",
				);
			}
		} catch (error) {
			haltCastRecorder();
			showToast("配信を始められませんでした。" + explainMacError(error.message), true);
		}
		go.disabled = false;
	};
	openFinePanel(
		"cast",
		"配信",
		() => [
			fineGroup(
				"送り先",
				el(
					"div",
					{ className: "wide2" },
					fineSelect({
						l: "方法",
						opts: [
							["file", "ファイルに録る（試し放送）"],
							["rtmp", "YouTube・Twitch など（RTMP）"],
							["ice", "ラジオサーバー（Icecast）"],
						],
						get: () => castState.how,
						set: (value) => {
							castState.how = value;
							showFields();
						},
					}),
				),
				fineSelect({
					l: "映像",
					opts: [
						[0, "なし"],
						[1, "いまの映像"],
					],
					get: () => (castState.video ? "1" : "0"),
					set: (value) => {
						castState.video = value === "1";
					},
				}),
				fineSelect({
					l: "番組も一緒に",
					opts: [
						[1, "始める"],
						[0, "始めない"],
					],
					get: () => (castState.withShow ? "1" : "0"),
					set: (value) => {
						castState.withShow = value === "1";
					},
				}),
			),
			fields,
			el("div", { className: "bar" }, go, text),
			el("p", {
				className: "lb",
				style: "white-space:normal;margin:0",
				textContent:
					"切れたときは自動でつなぎ直します。キーは保存せず、配信中だけ使います。ほかの人の曲を配信するには、権利者や管理団体の許可が必要です。まず「ファイルに録る」で試してください。",
			}),
		],
		{
			tick: () => {
				const status = castState.now;
				const statusText = castState.on
					? status?.status === "live"
						? `配信中 ${formatTime(status.seconds)} · ${status.kbps} kbps · ${status.to}`
						: "つないでいます…"
					: status?.status === "failed"
						? "止まりました。" + status.words
						: "";
				if (text.textContent !== statusText) text.textContent = statusText;
				const buttonText = castState.on ? "配信を終える" : "配信を始める";
				if (go.textContent !== buttonText) go.textContent = buttonText;
				setPressed(go, castState.on);
			},
		},
	);
	showFields();
}

$("airCa").onclick = () => ($("fine").hidden || finePanel.key !== "cast" ? openCastPanel() : closeFinePanel());
