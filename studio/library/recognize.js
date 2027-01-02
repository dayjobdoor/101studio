// Recognizes a playing song by microphone, deck, or audio file among the library's songs or via free-tier external
// recognition APIs (AudD), and searches/plays tracks directly from YouTube via yt-dlp + mpv.

const fingerprintBook = new Map();
const fingerprintSongs = [];
const fingerprintedIds = new Set();

let maySendSound = false;
/** Asks before a sound, which may be the room's, leaves this Mac: once each time the studio is opened. */
async function askToSendSound() {
	if (maySendSound) return true;
	maySendSound = await confirmDialog(
		"手持ちの曲には見つかりませんでした。聴いた音（最長12秒）を外部の曲名認識サービス AudD に送って調べますか？ マイクで聴いたときは、まわりの声も入っていることがあります。",
		"送って調べる",
	);
	return maySendSound;
}

const KEY_PLACES = {
	file: "保存済み（この Mac のファイル）",
	env: "環境変数のものを使っています",
};
/**
 * Lets a person give the token of a service. It is kept in a file on the Mac that only they may read (`mac/lookup-keys.ts`):
 * the frame has no storage of its own, and the project is everybody's. The page never gets it back, only where it lies.
 */
function lookupKeyPanel(service, name, { open, row, input, save }) {
	const field = $(input);
	const show = async () => {
		field.value = "";
		field.placeholder = `${name} のトークン`;
		if (!pi.desk) return;
		try {
			const place = (await callMac("lookupKeys", {}))[service];
			if (KEY_PLACES[place]) field.placeholder = `${KEY_PLACES[place]}。入れ直すか、空で保存すると消えます`;
		} catch {}
	};
	$(open).onclick = () => {
		$(row).hidden = !$(row).hidden;
		if ($(row).hidden) return;
		show();
		field.focus();
	};
	$(save).onclick = async () => {
		const token = field.value.trim();
		try {
			const place = (await callMac("lookupKeys", { [service]: token }))[service];
			$(row).hidden = true;
			field.value = "";
			showToast(
				token
					? `${name} のトークンを、この Mac に保存しました。`
					: place === "env"
						? `保存した ${name} のトークンを消しました。環境変数のものを使います。`
						: `${name} のトークンを消しました。`,
			);
		} catch (error) {
			showToast("トークンを保存できませんでした。" + explainMacError(error.message), true);
		}
	};
}

function addFingerprint(id, print) {
	if (fingerprintedIds.has(id)) return;
	fingerprintedIds.add(id);
	const songIndex = fingerprintSongs.push(id) - 1;
	const times = printTimes(print);
	for (let i = 0; i < print.h.length; i++) {
		let entries = fingerprintBook.get(print.h[i]);
		if (!entries) fingerprintBook.set(print.h[i], (entries = []));
		if (entries.length < 400) entries.push(songIndex, times[i]);
	}
}

/** The print goes by the file's name and length as all that is kept of a song: with another length the sound is the same. */
async function movePrint(from, to) {
	const print = await pi.files.get("fp:" + from);
	if (print) await pi.files.put({ id: "fp:" + to, name: "fp:" + to, type: "", use: "print" }, print);
	await pi.files.remove("fp:" + from);
}

async function fingerprintOf(song) {
	const key = "fp:" + fileKey(song);
	if (pi.files) {
		const blob = await pi.files.get(key).catch(() => null);
		if (blob) {
			const bytes = await blob.arrayBuffer();
			const count = bytes.byteLength / 6;
			return { h: new Uint32Array(bytes, 0, count), t: new Uint16Array(bytes, count * 4, count) };
		}
	}
	const buffer = await decodeAudio(song.file);
	const print = await runInWorker({ kind: "prints", ch: buffer.getChannelData(0).slice(), sr: buffer.sampleRate });
	if (pi.files)
		pi.files.put({ id: key, name: key, type: "", use: "print" }, new Blob([print.h, print.t])).catch(() => {});
	return print;
}

/** Encodes mono PCM downsampled to 16 kHz 16-bit WAV base64 (~250 KB for 8 seconds) for fast external API upload. */
function encodeMono16kWavBase64(samples, sampleRate) {
	const targetRate = 16000;
	const maxSeconds = 12;
	const sound = resampleBy(samples.subarray(0, Math.floor(sampleRate * maxSeconds)), sampleRate / targetRate);
	const outLen = sound.length;
	const bytes = new Uint8Array(44 + outLen * 2);
	const view = new DataView(bytes.buffer);
	const writeStr = (at, s) => {
		for (let i = 0; i < s.length; i++) bytes[at + i] = s.charCodeAt(i);
	};
	writeStr(0, "RIFF");
	view.setUint32(4, 36 + outLen * 2, true);
	writeStr(8, "WAVE");
	writeStr(12, "fmt ");
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true);
	view.setUint16(22, 1, true);
	view.setUint32(24, targetRate, true);
	view.setUint32(28, targetRate * 2, true);
	view.setUint16(32, 2, true);
	view.setUint16(34, 16, true);
	writeStr(36, "data");
	view.setUint32(40, outLen * 2, true);
	for (let i = 0; i < outLen; i++) {
		const v = clamp(sound[i], -1, 1);
		view.setInt16(44 + i * 2, Math.round(v * 32767), true);
	}
	let binary = "";
	for (let i = 0; i < bytes.length; i += 0x8000) {
		binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	}
	return btoa(binary);
}

/** Captures `seconds` of mono audio from `pi.mic` or falls back to Web `getUserMedia` (muted to avoid feedback). */
async function captureListeningAudio(seconds = 8) {
	if (pi.mic) return startPitchWatch(seconds);
	if (!navigator.mediaDevices?.getUserMedia) throw new Error("この環境ではマイクを使えません");
	const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
	ensureAudio();
	const source = audioCtx.createMediaStreamSource(stream);
	const proc = audioCtx.createScriptProcessor(4096, 1, 1);
	const silent = audioCtx.createGain();
	silent.gain.value = 0;
	const chunks = [];
	let total = 0;
	const target = Math.round(audioCtx.sampleRate * seconds);
	return new Promise((resolve) => {
		let finished = false;
		const done = () => {
			if (finished) return;
			finished = true;
			try {
				proc.disconnect();
				silent.disconnect();
				source.disconnect();
				for (const track of stream.getTracks()) track.stop();
			} catch {}
			const merged = new Float32Array(total);
			let at = 0;
			for (const piece of chunks) {
				merged.set(piece, at);
				at += piece.length;
			}
			resolve({ data: merged, rate: audioCtx.sampleRate });
		};
		proc.onaudioprocess = (event) => {
			const input = event.inputBuffer.getChannelData(0);
			chunks.push(new Float32Array(input));
			total += input.length;
			if (total >= target) done();
		};
		source.connect(proc);
		proc.connect(silent);
		silent.connect(audioCtx.destination);
		setTimeout(done, (seconds + 0.5) * 1000);
	});
}

async function ensureLibraryFingerprints(statusEl) {
	const own = [...localSongs, ...folderSongs].filter((song) => song.file && !song.dud);
	let received = 0;
	for (const song of own) {
		if (!fingerprintedIds.has(song.id)) {
			const msg = `ライブラリを学習中… ${++received}/${own.length}`;
			if (statusEl) statusEl.textContent = msg;
			else showToast(msg);
			// One song that cannot be read must not keep the others from being found.
			try {
				addFingerprint(song.id, await fingerprintOf(song));
			} catch {}
		}
	}
	return own;
}

function showRecognitionMatch(song, atSeconds) {
	const resultBox = $("ytEarR");
	if (!resultBox) return;
	const tags = songTags(song);
	const query = [tags.artist, tags.title].filter(Boolean).join(" ").trim() || song.name;
	resultBox.replaceChildren(
		el(
			"div",
			{ className: "ytmatch" },
			el(
				"div",
				{},
				el("b", { textContent: song.name }),
				el("small", {
					className: "lb",
					textContent: `${[tags.artist, tags.album].filter(Boolean).join(" · ")}${atSeconds != null ? ` · ${formatTime(Math.max(0, atSeconds))} あたりで一致` : ""}`,
				}),
			),
			el(
				"div",
				{ className: "bar" },
				el("button", {
					type: "button",
					textContent: "デッキA",
					style: "color:var(--a)",
					onclick: () => {
						$("ytDlg").close();
						loadDeck(deckA, song);
					},
				}),
				el("button", {
					type: "button",
					textContent: "デッキB",
					style: "color:var(--b)",
					onclick: () => {
						$("ytDlg").close();
						loadDeck(deckB, song);
					},
				}),
				el("button", {
					type: "button",
					textContent: "タグ編集",
					onclick: () => {
						$("ytDlg").close();
						openSongDetails(song);
					},
				}),
				el("button", {
					type: "button",
					className: "on go",
					textContent: "YouTube で探す",
					onclick: () => {
						$("ytQ").value = query;
						runYouTubeSearch(query);
					},
				}),
			),
		),
	);
}

function showExternalRecognitionMatch(hit, sourceSong = null) {
	const resultBox = $("ytEarR");
	if (!resultBox) return;
	const query = [hit.artist, hit.title].filter(Boolean).join(" ").trim();
	const pic = el("span", { className: "sgc" }, createIcon("wave"));
	if (hit.cover && pi.desk) {
		callMac("songCover", { cover: hit.cover })
			.then(({ type, base64 }) => {
				if (!type) return;
				const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
				const img = el("img", { alt: "", src: URL.createObjectURL(new Blob([bytes], { type })) });
				img.onload = img.onerror = () => URL.revokeObjectURL(img.src);
				pic.replaceChildren(img);
			})
			.catch(() => {});
	}
	const actions = [
		el("button", {
			type: "button",
			className: "on go",
			textContent: "YouTube で探す",
			onclick: () => {
				$("ytQ").value = query;
				runYouTubeSearch(query);
			},
		}),
	];
	if (sourceSong?.file) {
		actions.push(
			el("button", {
				type: "button",
				textContent: "タグへ反映",
				onclick: () => {
					$("ytDlg").close();
					openSongDetails(sourceSong);
					takeFound({
						from: "itunes",
						title: hit.title,
						artist: hit.artist,
						album: hit.album,
						year: hit.year,
						label: hit.label,
						cover: hit.cover,
					});
				},
			}),
		);
	}
	resultBox.replaceChildren(
		el(
			"div",
			{ className: "ytmatch" },
			el(
				"div",
				{ className: "bar", style: "flex-wrap:nowrap" },
				pic,
				el(
					"div",
					{ style: "display:grid;gap:2px;min-width:0" },
					el("b", { textContent: `${hit.title}${hit.artist ? " — " + hit.artist : ""}` }),
					el("small", {
						className: "lb",
						textContent: [hit.album, hit.label, hit.year, hit.timecode, hit.provider.toUpperCase()]
							.filter(Boolean)
							.join(" · "),
					}),
				),
			),
			el("div", { className: "bar" }, ...actions),
		),
	);
}

async function recognizeSamples(samples, rate, sourceName = "", sourceSong = null) {
	const status = $("ytEarS");
	const resultBox = $("ytEarR");
	let outcome = "";
	if (resultBox) resultBox.replaceChildren();
	const own = await ensureLibraryFingerprints(status);
	if (own.length) {
		if (status) status.textContent = "一致する曲を照合しています…";
		const match = await new Promise((ok) => setTimeout(() => ok(recognizeSong(fingerprintBook, samples, rate)), 30));
		const song = match.sure && own.find((one) => one.id === fingerprintSongs[match.song]);
		if (song) {
			selectedSongId = song.id;
			currentShelf = "all";
			renderShelves();
			renderSongList();
			markSelectedSong();
			const msg = `「${song.name}」です（${formatTime(Math.max(0, match.at))} あたり）。`;
			if (status) status.textContent = msg;
			showToast(msg);
			showRecognitionMatch(song, match.at);
			return;
		}
	}

	// Stage 2: Free-tier external API recognition
	if (pi.desk && samples.length > rate * 1.5 && (await askToSendSound())) {
		if (status) {
			status.textContent = `ローカル未一致のため、外部認識 API（AudD）で照合しています…`;
		}
		try {
			const audioBase64 = encodeMono16kWavBase64(samples, rate);
			const hit = await callMac("audioRecognize", { audioBase64 });
			if (hit.found && hit.title) {
				const query = [hit.artist, hit.title].filter(Boolean).join(" ").trim();
				if (status) {
					status.textContent = `外部認識で見つかりました: 「${query}」${hit.usedTestToken ? "（AudD 試用枠）" : ""}`;
				}
				showExternalRecognitionMatch(hit, sourceSong);
				$("ytQ").value = query;
				return;
			}
			if (hit.note) outcome = `外部認識で見つかりませんでした（${hit.note}）。下の YouTube 検索をお試しください。`;
		} catch (error) {
			outcome = `外部認識できませんでした。${explainMacError(error.message)}`;
		}
	}

	const fallbackQuery = speakableTitle(sourceName || "");
	if (status)
		status.textContent =
			outcome ||
			(own.length
				? "手持ちの曲の中には見つかりませんでした。下の YouTube 検索やタグ検索をお試しください。"
				: "ローカル曲がまだありません。下の YouTube 検索から曲を探して再生・取り込みできます。");
	// Only put into the field: nothing is asked of YouTube before a person presses its button.
	if (fallbackQuery && fallbackQuery !== "この曲" && !$("ytQ").value.trim()) $("ytQ").value = fallbackQuery;
}

async function recognizeByMic() {
	const button = $("ytMic") || $("ear");
	if (button) button.disabled = true;
	const status = $("ytEarS");
	try {
		if (status) status.textContent = "聴いています… 8秒ほど、曲をマイクに向けてください。";
		else showToast("聴いています… 8秒ほど、曲をマイクに向けてください。");
		const heard = await captureListeningAudio(8);
		await recognizeSamples(heard.data, heard.rate);
	} catch (error) {
		const msg = "聴き取れませんでした。" + error.message;
		if (status) status.textContent = msg;
		else showToast(msg, true);
	}
	if (button) button.disabled = false;
}

async function recognizeDeck(deck) {
	if (!deck?.buffer) {
		$("ytEarS").textContent = `デッキ${deck.id}に曲がありません。`;
		return;
	}
	const sr = deck.buffer.sampleRate;
	const startSec = Math.max(0, Math.min(deck.pos(), Math.max(0, deck.dur - 10)));
	const startSample = Math.floor(startSec * sr);
	const length = Math.min(deck.buffer.length - startSample, sr * 10);
	const slice = deck.buffer.getChannelData(0).subarray(startSample, startSample + length);
	$("ytEarS").textContent = `デッキ${deck.id}の音を解析しています…`;
	try {
		await recognizeSamples(slice, sr, deck.track?.name || "", deck.track || null);
	} catch (error) {
		$("ytEarS").textContent = "聴き取れませんでした。" + error.message;
	}
}

let ytSearchSeq = 0;
async function runYouTubeSearch(rawQuery) {
	const query = String(rawQuery || "").trim();
	if (!query) {
		$("ytQ").focus();
		return;
	}
	if (!pi.desk) {
		$("ytS").textContent = "YouTube 検索・再生は Mac アプリまたは Pi プラグイン版で使えます。";
		return;
	}
	const runId = ++ytSearchSeq;
	$("ytGo").disabled = true;
	$("ytS").textContent = `「${query}」を YouTube で検索しています…`;
	$("ytList").replaceChildren();
	try {
		const items = await callMac("youtubeSearch", { query });
		if (runId !== ytSearchSeq) return;
		$("ytS").textContent = items.length
			? `${items.length} 件見つかりました。そのまま再生するか、取り込んで DJ デッキで使えます。`
			: "見つかりませんでした。キーワードを変えてみてください。";
		$("ytList").replaceChildren(
			...items.map((item) => {
				const thumb = el("span", { className: "ytth" }, createIcon("video"));
				if (item.thumbnail) {
					callMac("songCover", { cover: item.thumbnail })
						.then(({ type, base64 }) => {
							if (!type) return;
							const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
							const img = el("img", { alt: "", src: URL.createObjectURL(new Blob([bytes], { type })) });
							img.onload = img.onerror = () => URL.revokeObjectURL(img.src);
							thumb.replaceChildren(img);
						})
						.catch(() => {});
				}
				return el(
					"div",
					{ className: "ytrow" },
					thumb,
					el(
						"div",
						{ className: "ytmeta" },
						el("b", { textContent: item.title }),
						el("small", {
							className: "lb",
							textContent: [item.channel, item.seconds ? formatTime(item.seconds) : ""]
								.filter(Boolean)
								.join(" · "),
						}),
					),
					el(
						"div",
						{ className: "bar" },
						el(
							"button",
							{
								type: "button",
								className: "on go",
								title: "YouTube からそのまま再生",
								onclick: () => playOnMac("web", item.url, item.title, false),
							},
							createIcon("play"),
							"再生",
						),
						el("button", {
							type: "button",
							title: "ラジオの再生キューに足す",
							textContent: "キュー",
							onclick: () => playOnMac("web", item.url, item.title, true),
						}),
						el("button", {
							type: "button",
							title: "音声を取り込んで DJ デッキやサンプラーで使う",
							textContent: "取り込む",
							onclick: async () => {
								try {
									macState.mine = await callMac("deskFetch", { address: item.url });
									watchMac();
									showToast(`「${item.title}」を取り込んでいます…`);
								} catch (error) {
									showToast("取り込めませんでした。" + explainMacError(error.message), true);
								}
							},
						}),
					),
				);
			}),
		);
	} catch (error) {
		if (runId === ytSearchSeq) $("ytS").textContent = "検索できませんでした。" + explainMacError(error.message);
	} finally {
		$("ytGo").disabled = false;
	}
}

function openSongSearch(initialQuery = "") {
	$("ytApiRow").hidden = true;
	if (initialQuery && $("ytQ")) $("ytQ").value = initialQuery;
	if (!$("ytDlg").open) showDialog($("ytDlg"));
	if (initialQuery) runYouTubeSearch(initialQuery);
}

$("ear").onclick = () => openSongSearch();
if ($("ytB")) $("ytB").onclick = () => openSongSearch($("find")?.value.trim() || "");
if ($("airYt")) $("airYt").onclick = () => openSongSearch($("airW")?.value.trim() || "");
if ($("ytX")) $("ytX").onclick = () => $("ytDlg").close();
if ($("ytMic")) $("ytMic").onclick = recognizeByMic;
if ($("ytDeckA")) $("ytDeckA").onclick = () => recognizeDeck(deckA);
if ($("ytDeckB")) $("ytDeckB").onclick = () => recognizeDeck(deckB);
lookupKeyPanel("audd", "AudD", { open: "ytApiB", row: "ytApiRow", input: "ytApiTok", save: "ytApiSave" });
if ($("ytFileB")) $("ytFileB").onclick = () => $("ytFile").click();
if ($("ytFile"))
	$("ytFile").onchange = async (event) => {
		const file = event.target.files[0];
		event.target.value = "";
		if (!file) return;
		try {
			$("ytEarS").textContent = `「${file.name}」を解析しています…`;
			const buf = await decodeAudio(file);
			const sr = buf.sampleRate;
			const len = Math.min(buf.length, sr * 12);
			await recognizeSamples(buf.getChannelData(0).subarray(0, len), sr, file.name);
		} catch (error) {
			$("ytEarS").textContent = "読み込めませんでした。" + error.message;
		}
	};
if ($("ytGo")) $("ytGo").onclick = () => runYouTubeSearch($("ytQ").value);
if ($("ytQ"))
	$("ytQ").onkeydown = (event) => {
		if (event.key === "Enter" && !isConverting(event)) {
			event.preventDefault();
			runYouTubeSearch($("ytQ").value);
		}
	};
if ($("ytDlg")) closeOutside($("ytDlg"));
