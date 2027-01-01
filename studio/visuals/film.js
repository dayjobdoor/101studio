// Exports a music video frame by frame, independent of the Mac's speed, aligned to the audio by sample.

const FILM_SHAPES = {
	wide: [1920, 1080, "横 16:9"],
	tall: [1080, 1920, "縦 9:16"],
	square: [1080, 1080, "正方形"],
	hd: [1280, 720, "横 16:9（軽い）"],
	uhd: [3840, 2160, "横 4K"],
	tall4k: [2160, 3840, "縦 4K"],
};
const FILM_PIECE = 48e6;
/** H.264 at its best profile, from the smallest pictures and fewest frames it can do up; then plainer ones. */
const FILM_CODECS = ["avc1.640028", "avc1.64002a", "avc1.640033", "avc1.640034", "avc1.4d0028", "avc1.42e028"];
/**
 * Bits a second. Grain, smoke and thousands of stars take more than a talking head: 16 Mbit for Full HD at 30 frames, and
 * less for each point the more points there are, and the less a frame differs from the one before.
 */
const filmBits = (width, height, fps) =>
	Math.round(16e6 * ((width * height) / (1920 * 1080)) ** 0.7 * (fps / 30) ** 0.65);

const filmSettings = { shape: "wide", what: "daw", secs: 0, from: 0, fps: 30 };

async function filmSource(what) {
	if (what === "daw") {
		if (!clips().length) throw new Error("DTM にクリップがありません");
		const rendered = await mixdown({ tail: 2 });
		return {
			b: rendered,
			name: songTitle() || "DTM ミックス",
			artist: project.out?.artist || "",
			beatAt: (time) => time / secondsPerBeat(),
			lineAt: (time) => lyricLineAt(time / secondsPerBeat()),
		};
	}
	const song = allSongs().find((song) => song.id === what) ?? deckOnAir()?.track;
	if (!song) throw new Error("曲を選んでください");
	const grid = await prepareSong(song);
	await updateCoverColors(song);
	const beatNumber = (seconds) => {
		const { beats } = grid;
		if (!beats) return ((seconds - grid.off) * grid.bpm) / 60;
		let lo = 0;
		let hi = beats.length - 1;
		if (seconds <= beats[0]) return (seconds - beats[0]) / (beats[1] - beats[0]);
		while (hi - lo > 1) {
			const middle = (lo + hi) >> 1;
			beats[middle] <= seconds ? (lo = middle) : (hi = middle);
		}
		return lo + (seconds - beats[lo]) / (beats[hi] - beats[lo]);
	};
	// Counted from the first beat of a bar, as the deck counts.
	const down = !grid.beats ? 0 : grid.down != null ? Math.round(beatNumber(grid.down)) : grid.downBeat || 0;
	return {
		b: grid.buffer,
		name: speakableTitle(song.name),
		artist: song.artist || "",
		beatAt: (seconds) => beatNumber(seconds) - down,
		lineAt: () => null,
	};
}

async function makeFilm({ what = "daw", shape = "wide", secs = 0, from = 0, fps = 30, name }, tell = () => {}) {
	if (typeof VideoEncoder === "undefined") throw new Error("この画面では動画を作れません");
	if (!pi.desk) throw new Error("動画の書き出しは、Pi のプラグイン版だけで使えます");
	if (visualState.film) throw new Error("前の動画を作っています");
	const [width, height] = FILM_SHAPES[shape] || FILM_SHAPES.wide;
	initVisuals();
	// The scene on the screen, or the one on its way there.
	const scene = visualState.wanted?.scene ?? firstScene();
	// Read once: what is chosen while the film is made is for the live view after it.
	const { auto } = visualState;
	/** `next`: the scene chosen meanwhile. */
	const job = (visualState.film = { stop: false, next: null });
	const song = what === "daw" ? await idOfSongInWork() : "";
	let enc = null;
	try {
		tell("音を用意しています…", 0);
		const src = await filmSource(what);
		const sampleRate = src.b.sampleRate;
		const firstSample = Math.floor(from * sampleRate);
		const len = Math.min(src.b.length - firstSample, secs ? secs * sampleRate : Infinity);
		const chs = [0, Math.min(1, src.b.numberOfChannels - 1)].map((i) =>
			src.b.getChannelData(i).slice(firstSample, firstSample + len),
		);
		if (len < sampleRate) throw new Error("短すぎます");
		if (secs && firstSample + len < src.b.length)
			for (const channel of chs)
				for (let i = 0, n = Math.min(len, (sampleRate * 1.5) | 0); i < n; i++) channel[len - 1 - i] *= i / n;
		const cut = new AudioBuffer({ length: len, numberOfChannels: 2, sampleRate: sampleRate });
		chs.forEach((channel, i) => cut.copyToChannel(channel, i));
		const mono = chs[0].map((sample, i) => (sample + chs[1][i]) / 2);
		// The film goes to the Mac as it grows: a long one in 4K would not fit in the page's memory.
		let parts = [];
		let held = 0;
		let sent = 0;
		const sendParts = async () => {
			const piece = new Blob(parts);
			parts = [];
			held = 0;
			await pi.deskTake("film-v", piece, sent);
			sent += piece.size;
		};
		let broke = null;
		enc = new VideoEncoder({
			output: (chunk) => {
				const bytes = new Uint8Array(chunk.byteLength);
				chunk.copyTo(bytes);
				parts.push(bytes);
				held += bytes.length;
			},
			error: (error) => {
				broke = error;
			},
		});
		const cfg = {
			width: width,
			height: height,
			bitrate: filmBits(width, height, fps),
			framerate: fps,
			latencyMode: "realtime",
			avc: { format: "annexb" },
		};
		let ok = null;
		for (const codec of FILM_CODECS)
			if ((await VideoEncoder.isConfigSupported({ codec, ...cfg }).catch(() => null))?.supported) {
				ok = codec;
				break;
			}
		if (!ok) throw new Error("この Mac では動画を圧縮できません");
		enc.configure({ codec: ok, ...cfg });
		const canvas = $("vizC");
		canvas.width = width;
		canvas.height = height;
		canvas.classList.add("filming");
		// From nothing, in even steps, at the best quality: the same song gives the same frames.
		resetPictures();
		visualState.scene = scene;
		const settings = visualSettings();
		const frameCount = Math.floor((len / sampleRate) * fps);
		const decibels = new Float32Array(EAR_FFT / 2);
		const samples = new Float32Array(EAR_FFT);
		const turn = {};
		let beatBefore = null;
		const startedAt = performance.now();
		for (let i = 0; i < frameCount; i++) {
			if (job.stop) throw new Error("止めました");
			if (broke) throw broke;
			const at = Math.round((i / fps) * sampleRate);
			const beat = src.beatAt((firstSample + at) / sampleRate);
			for (let k = 0; k < EAR_FFT; k++) samples[k] = mono[at - EAR_FFT + k] || 0;
			hearFrame(
				{ decibels: decibelsAt(mono, at, decibels), samples, rate: sampleRate, seconds: 1 / fps, beat },
				settings,
			);
			if (auto) {
				const { section } = visualState.ear;
				if (isSceneOver(turn, { beat, every: settings.every, section, parts: settings.parts })) {
					// One bar long, by the length of the beat now.
					const beatSeconds = 1 / fps / Math.max(0.01, beat - (beatBefore ?? beat - 0.07));
					enterScene(
						sceneAfter(visualState.scene, settings.among, VISUAL_SCENES.length),
						clamp(beatSeconds * 4, 1, 3),
					);
				}
				beatBefore = beat;
			}
			const sec = i / fps;
			const { ownWords } = VISUAL_SCENES[visualState.scene];
			const line = settings.text === "lyric" || ownWords ? src.lineAt((firstSample + at) / sampleRate) : null;
			const title = `${src.name}\n${src.artist}`;
			let text = settings.text === "always" || (sec < 6 && !firstSample) ? title : "";
			if (ownWords) text = line || title;
			else if (settings.text === "off") text = "";
			else if (line != null) text = line;
			renderScene(width, height, settings, { beat, text, song: title, seconds: 1 / fps, twice: true });
			const frame = new VideoFrame(canvas, {
				timestamp: Math.round((i * 1e6) / fps),
				duration: Math.round(1e6 / fps),
			});
			enc.encode(frame, { keyFrame: i % (fps * 2) === 0 });
			frame.close();
			if (i % 6 === 0 || enc.encodeQueueSize > 4) {
				tell(
					"描いています…",
					(i / frameCount) * 0.85,
					(((performance.now() - startedAt) / (i + 1)) * (frameCount - i)) / 1000,
				);
				await new Promise((resolve) => setTimeout(resolve));
				while (enc.encodeQueueSize > 8 && !broke) await new Promise((resolve) => setTimeout(resolve, 5));
				if (held > FILM_PIECE) await sendParts();
			}
		}
		await enc.flush();
		tell("Mac で音と合わせています…", 0.88);
		if (held || !sent) await sendParts();
		await pi.deskTake("film-a", new Blob([encodeWav(cut)]));
		macState.mine = await callMac("filmWrite", {
			video: "film-v",
			audio: "film-a",
			name: (name || src.name).slice(0, 200),
			fps,
			title: src.name.slice(0, 300),
			artist: src.artist.slice(0, 300),
		});
		if (what === "daw") noteSongExport(macState.mine, song);
		return await macJobDone(macState.mine, (running) => {
			if (job.stop) throw new Error("止めました");
			tell("Mac で音と合わせています…", 0.88 + 0.12 * (running?.share || 0));
		});
	} finally {
		if (enc && enc.state !== "closed") enc.close();
		$("vizC").classList.remove("filming");
		visualState.film = null;
		resetPictures();
		// A film may be far larger than the page.
		dropSharedPictures();
		visualState.scene = job.next ?? scene;
		renderSceneChoice();
		liveView.last = 0;
		if (visualState.on) requestAnimationFrame(renderVisualFrame);
	}
}

function openFilmPanel() {
	const onAirSong = deckOnAir()?.track;
	const songs = [
		["daw", "DTM のミックス"],
		...(onAirSong ? [[onAirSong.id, `いまの曲: ${onAirSong.name.slice(0, 24)}`]] : []),
		...allSongs()
			.filter((song) => song !== onAirSong)
			.slice(0, 200)
			.map((song) => [song.id, song.name.slice(0, 34)]),
	];
	const out = el("p", { className: "lb", style: "white-space:normal;margin:0" });
	const bar = el("div", { className: "monb", hidden: true }, el("i"));
	const go = el("button", { className: "on hot", textContent: "動画を作る" });
	const result = el("div", { className: "bar" });
	const stop = el("button", {
		textContent: "中止",
		hidden: true,
		onclick: () => {
			if (visualState.film) visualState.film.stop = true;
		},
	});
	if (!clips().length && filmSettings.what === "daw" && onAirSong) filmSettings.what = onAirSong.id;
	go.onclick = async () => {
		go.hidden = true;
		stop.hidden = bar.hidden = false;
		result.replaceChildren();
		try {
			const job = await makeFilm({ ...filmSettings }, (words, progress, left) => {
				out.textContent =
					words +
					(left > 3 ? ` あと約 ${left > 90 ? Math.ceil(left / 60) + " 分" : Math.ceil(left) + " 秒"}` : "");
				bar.firstChild.style.width = progress * 100 + "%";
			});
			out.textContent = `ミュージックの「101 Studio」に「${job.file}」を保存しました。`;
			if ($("fine").hidden || finePanel.key !== "film")
				showToast(`動画「${job.file}」を保存しました。`, false, ["Finder で見る", () => showExportedFile(job.id)]);
			else result.replaceChildren(showFileButton(job.id));
		} catch (error) {
			out.textContent = "作れませんでした。" + error.message;
		}
		go.hidden = false;
		stop.hidden = bar.hidden = true;
	};
	openFinePanel(
		"film",
		"ミュージックビデオを作る",
		() => [
			fineGroup(
				"内容",
				el(
					"div",
					{ className: "wide2" },
					fineSelect({
						l: "曲",
						opts: songs,
						get: () => filmSettings.what,
						set: (value) => {
							filmSettings.what = value;
						},
					}),
				),
				el(
					"div",
					{ className: "wide2" },
					fineSelect({
						l: "形",
						opts: Object.entries(FILM_SHAPES).map(([key, value]) => [key, value[2]]),
						get: () => filmSettings.shape,
						set: (value) => {
							filmSettings.shape = value;
						},
					}),
				),
				fineSelect({
					l: "なめらかさ",
					opts: [
						[30, "毎秒 30 コマ"],
						[60, "毎秒 60 コマ"],
					],
					get: () => String(filmSettings.fps),
					set: (value) => {
						filmSettings.fps = +value;
					},
				}),
				fineSelect({
					l: "長さ",
					opts: [
						[0, "全部"],
						[15, "15 秒"],
						[30, "30 秒"],
						[60, "60 秒"],
					],
					get: () => String(filmSettings.secs),
					set: (value) => {
						filmSettings.secs = +value;
					},
				}),
				fineNumber({
					l: "始まり（秒）",
					f: (value) => formatTime(value),
					get: () => filmSettings.from,
					set: (value) => {
						filmSettings.from = Math.max(0, value);
					},
				}),
			),
			el("p", {
				className: "lb",
				style: "white-space:normal;margin:0",
				textContent:
					"今の場面、色、文字の設定で、1コマずつ描いて MP4 にします。Mac が重くてもコマは落ちません。「自動」を入れておくと場面が変わります。",
			}),
			el("div", { className: "bar" }, go, stop),
			bar,
			out,
			result,
		],
		{ ok: () => true },
	);
}

$("vizM").onclick = () => ($("fine").hidden || finePanel.key !== "film" ? openFilmPanel() : closeFinePanel());
