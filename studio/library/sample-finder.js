// The sample finder dialog: previews what was found in a song and sends it to pads or the DAW.

const sampleFinds = new Map();
let minedSong = null;
let mineRunId = 0;
let previewSource = null;
let mineWaveKey = "";

const beatTimes = (grid) => {
	if (grid.beats) return Float32Array.from(grid.beats);
	const len = 60 / grid.bpm;
	const times = [];
	for (let time = mod(grid.off, len); time < grid.buffer.duration; time += len) times.push(time);
	return Float32Array.from(times);
};

/** What was found goes by the song and by its beats as set by hand: other beats, other bars and loops. */
const findsKey = (song) => song.id + beatsKey(song.id);

async function findSongSamples(song) {
	const key = findsKey(song);
	if (sampleFinds.has(key)) return sampleFinds.get(key);
	const grid = await prepareSong(song);
	const beats = beatTimes(grid);
	if (beats.length < 20) throw new Error("曲が短すぎます");
	const facts = song.file ? songFacts(song) : {};
	const { mine } = await runInWorker({
		kind: "mine",
		ch: grid.buffer.getChannelData(0).slice(),
		sr: grid.buffer.sampleRate,
		beats: beats,
		cents: facts.tight > 0.22 ? facts.cents || 0 : 0,
	});
	mine.bpm = grid.bpm;
	mine.key = song.key || facts.key;
	sampleFinds.set(key, mine);
	return mine;
}

function stopPreview() {
	if (previewSource) {
		try {
			previewSource.stop();
		} catch {}
		previewSource = null;
	}
	mineWaveKey = "";
	document.querySelectorAll("#mineL .try.on").forEach((button) => {
		setPressed(button, false);
		button.replaceChildren(createIcon("play"));
	});
}

// Previews share the speakers with the decks, so they are refused while a song plays.
async function togglePreview(button, make, loop) {
	const wasOn = button.classList.contains("on");
	stopPreview();
	if (wasOn) return;
	if (isAnythingPlaying()) {
		showToast("今は曲が流れているので試聴できません。会場にも聞こえてしまいます。", true);
		return;
	}
	ensureAudio();
	try {
		const buffer = await make();
		const source = audioCtx.createBufferSource();
		const gain = audioCtx.createGain();
		source.buffer = buffer;
		source.loop = loop;
		gain.gain.value = 0.8;
		source.connect(gain).connect(masterGain);
		source.start();
		source.onended = () => {
			if (previewSource === source) stopPreview();
		};
		previewSource = source;
		setPressed(button, true);
		button.replaceChildren(createIcon("stop"));
	} catch (error) {
		showToast(`鳴らせませんでした。${error.message}`, true);
	}
}

const sliceSource = (song, range) => ({ t: "slice", track: song.id, a: range.a, b: range.b });
const DRUM_NAMES = { kick: "キック", snare: "スネア", hat: "ハット" };

function padFromSlice(i, song, range, name) {
	return {
		["pad:" + i]: {
			name: name.slice(0, 12),
			src: sliceSource(song, range),
			vol: 0.85,
			pitch: 0,
			start: 0,
			end: 1,
			mode: "one",
		},
	};
}

function firstBpm(found) {
	return clips().length ? {} : { bpm: clamp(found.bpm < 60 ? found.bpm * 2 : found.bpm, 60, 200) };
}

async function openSampleFinder(song) {
	minedSong = song;
	const run = ++mineRunId;
	$("mineT").textContent = song.name;
	$("mineI").textContent = "曲を調べています…";
	$("mineL").replaceChildren();
	$("mineA").hidden = true;
	if ($("mineMap")) $("mineMap").hidden = true;
	$("mine").showModal();
	let found;
	let prepared;
	try {
		[found, prepared] = await Promise.all([findSongSamples(song), prepareSong(song)]);
	} catch (error) {
		if (run === mineRunId) $("mineI").textContent = `調べられませんでした。${error.message}`;
		return;
	}
	if (run !== mineRunId) return;
	const breakCount = found.breaks.length;
	$("mineI").textContent =
		`${Math.round(found.bpm)} BPM${found.key ? " · " + found.key : ""} · おすすめブレイク ${breakCount} 箇所 · ${found.bars}小節の繰り返し（そろい具合 ${Math.round(clamp(found.agree, 0, 1) * 100)}%）`;
	$("mineA").hidden = false;
	if ($("mineMap")) {
		$("mineMap").hidden = false;
		drawMineWaveform(prepared.buffer, found);
	}
	const rawSound = (range) => async () => sliceBuffer((await prepareSong(song)).buffer, range.a, range.b);
	const row = (what, note, make, loop, ...acts) => {
		const button = el("button", { className: "try", ariaLabel: what + " を試聴", title: "試聴" }, createIcon("play"));
		button.style.setProperty("--c", "var(--go)");
		button.onclick = () => togglePreview(button, make, loop);
		return el(
			"div",
			{ className: "mr" },
			button,
			el(
				"div",
				{ className: "mw" },
				el("b", { textContent: what }),
				el("span", { className: "lb", textContent: note }),
			),
			...acts,
		);
	};
	const actionButton = (text, title, action) => el("button", { textContent: text, title, onclick: action });
	const toPadButton = (range, name) =>
		actionButton("パッドへ", "選んでいるパッドに入れる", () => {
			commit(padFromSlice(samplerState.sel, song, range, name));
			showToast(`パッド ${"AB"[samplerState.sel >> 4]}${(samplerState.sel % 16) + 1} に入れました。`);
			samplerState.sel = (samplerState.sel + 1) % 32;
			samplerState.bank = samplerState.sel >> 4;
			renderSampler();
		});
	const toDawButton = (range, name) =>
		actionButton("DTMへ", "DTM の再生位置に置く。テンポに合わせて伸び縮みします", () => {
			daw.trk = null;
			const tempo = firstBpm(found);
			const put = () => addClip({ ...sliceSource(song, range), beats: range.beats }, range.beats * 2, name);
			tempo.bpm ? commit(tempo).then(put) : put();
			showToast("DTM に並べました。");
		});
	const section = (heading, why, rows) =>
		rows.length
			? [el("h3", { textContent: heading }), el("p", { className: "lb why", textContent: why }), ...rows]
			: [];
	const long = (range) =>
		`${formatTime(range.a)} から ${range.beats / 4 === Math.floor(range.beats / 4) ? range.beats / 4 + "小節" : range.beats + "拍"}`;
	$("mineL").replaceChildren(
		...section(
			"おすすめブレイクポイント",
			"ベースや和音が薄く、ドラムとリズムがくっきり前に出ているサンプリング向け区間",
			found.breaks.map((x, i) =>
				row(
					`おすすめブレイク #${i + 1}`,
					`${long(x)} · ドラム際立ち`,
					rawSound(x),
					true,
					toPadButton(x, `ブレイク${i + 1}`),
					toDawButton(x, `ブレイク ${i + 1}`),
				),
			),
		),
		...section(
			"ループ",
			"すぐ後の小節とよく似ていて、繰り返してもつながりやすい所",
			found.loops.map((x, i) =>
				row(
					`ループ ${i + 1}`,
					long(x),
					rawSound(x),
					true,
					toPadButton(x, `ループ${i + 1}`),
					toDawButton(x, `ループ ${i + 1}`),
				),
			),
		),
		...section(
			"単発の音",
			"前の音の残りが少なく、きれいに切れる音",
			found.shots.map((x) =>
				row(
					DRUM_NAMES[x.kind],
					`${formatTime(x.a)} · ${Math.round((x.b - x.a) * 1000)} ミリ秒`,
					rawSound(x),
					false,
					toPadButton(x, DRUM_NAMES[x.kind]),
				),
			),
		),
		...section(
			"MIDI",
			`${found.bars}小節の型を、曲全体の繰り返しから割り出した推定です。耳で確かめて直してください`,
			[
				...(found.bass.length
					? [
							row(
								"ベース",
								`${found.bass.length} 音 · 確かさ ${found.bassSure > 0.75 ? "高め" : found.bassSure > 0.6 ? "中くらい" : "低め"}`,
								() => renderMelodyPreview(found, found.bass, "bass"),
								true,
								actionButton("DTMへ", "ピアノロールで直せるクリップにする", () =>
									putNotes(found, found.bass, "bass", "ベース"),
								),
							),
						]
					: []),
				...(found.chords.length
					? [
							row(
								"コード",
								found.chords.map((chord) => chord.name).join(" → "),
								() => renderMelodyPreview(found, chordNotes(found), "pad"),
								true,
								actionButton("DTMへ", "ピアノロールで直せるクリップにする", () =>
									putNotes(found, chordNotes(found), "pad", "コード"),
								),
							),
						]
					: []),
				row(
					"ドラム",
					["kick", "snare", "hat"]
						.map((drum) => `${DRUM_NAMES[drum]} ${[...found.drums[drum]].filter((mark) => mark === "x").length}`)
						.join(" · "),
					() => renderDrumPreview(found),
					true,
					actionButton("サンプラーへ", "内蔵の音で同じパターンを組む", () => {
						const bars = Math.min(4, found.bars);
						const firstBars = (steps) => steps.slice(0, bars * 16);
						const changes = {
							seqlen: bars,
							swing: 0,
							[sequenceKey(0)]: firstBars(found.drums.kick),
							[sequenceKey(1)]: firstBars(found.drums.snare),
							[sequenceKey(3)]: firstBars(found.drums.hat),
						};
						for (let i = 0; i < 32; i++)
							if (!(sequenceKey(i) in changes) && project[sequenceKey(i)]) changes[sequenceKey(i)] = null;
						commit(changes);
						showToast("サンプラーにパターンを入れました。「戻す」で元に戻せます。");
					}),
				),
			],
		),
	);
}

const chordNotes = (found) => found.chords.flatMap((chord) => chord.notes.map((name) => [chord.step, chord.len, name]));

function renderAtTempo(found, make) {
	const stepSeconds = 60 / found.bpm / 4;
	const stepCount = found.bars * 16;
	return make(stepSeconds, stepCount);
}

const renderMelodyPreview = (found, notes, sound) =>
	renderAtTempo(found, (stepSeconds, stepCount) => {
		const samples = new Float32Array(Math.round(stepCount * stepSeconds * SAMPLE_RATE));
		for (const [start, length, midi] of notes) {
			const noteSamples = synthSound(sound, midi, length * stepSeconds * 0.96, pitchClassOf(found.key));
			const position = Math.round(start * stepSeconds * SAMPLE_RATE);
			for (let i = 0; i < noteSamples.length && position + i < samples.length; i++)
				samples[position + i] += noteSamples[i];
		}
		return createBuffer([samples]);
	});

const renderDrumPreview = (found) =>
	renderAtTempo(found, (stepSeconds, stepCount) => {
		const samples = new Float32Array(Math.round(stepCount * stepSeconds * SAMPLE_RATE));
		for (const [kind, volume] of [
			["kick", 0.8],
			["snare", 0.6],
			["hat", 0.4],
		]) {
			const x = synthDrum(kind);
			[...found.drums[kind]].forEach((mark, stepIndex) => {
				if (mark === "x") {
					const position = Math.round(stepIndex * stepSeconds * SAMPLE_RATE);
					for (let i = 0; i < x.length && position + i < samples.length; i++)
						samples[position + i] += x[i] * volume;
				}
			});
		}
		return createBuffer([samples]);
	});

function putNotes(found, notes, sound, name) {
	const bars = [1, 2, 4].includes(found.bars) ? found.bars : 4;
	const src = { t: "notes", sound, bars: bars, notes: notes.filter((x) => x[0] < bars * 16) };
	daw.trk = null;
	const tempo = firstBpm(found);
	const put = () => addClip(src, bars * 4, name);
	tempo.bpm ? commit(tempo).then(put) : put();
	showToast(`「${name}」を DTM に並べました。`);
}

function drawMineWaveform(buffer, found) {
	const canvas = $("mineWave");
	if (!canvas || !buffer) return;
	const [pen, width, height, dpr] = fitCanvas(canvas);
	if (!width) return;
	const ch = buffer.getChannelData(0);
	const dur = buffer.duration || 1;
	const cols = Math.max(1, Math.floor(width));
	const step = Math.max(1, Math.floor(ch.length / cols));
	pen.fillStyle = "#0a0b0d";
	pen.fillRect(0, 0, width, height);

	// Highlight recommended regions behind waveform
	const regions = [
		...found.loops.map((r, i) => ({ ...r, kind: "loop", color: "#4aaef5", tag: `L${i + 1}`, loop: true })),
		...found.breaks.map((r, i) => ({ ...r, kind: "break", color: "#ff7a33", tag: `B${i + 1}`, loop: true })),
		...found.shots.map((r) => ({ ...r, kind: "shot", color: "#4fd58a", tag: "", loop: false })),
	];
	for (const r of regions) {
		const x1 = (r.a / dur) * width;
		const x2 = Math.max(x1 + 3 * dpr, (r.b / dur) * width);
		pen.fillStyle = r.color + (r.kind === "break" ? "44" : "2b");
		pen.fillRect(x1, 0, x2 - x1, height);
		pen.fillStyle = r.color;
		pen.fillRect(x1, 0, Math.max(2 * dpr, x2 - x1), 3 * dpr);
		if (r.tag) {
			pen.font = `600 ${Math.round(10 * dpr)}px -apple-system, sans-serif`;
			pen.fillText(r.tag, x1 + 3 * dpr, 13 * dpr);
		}
	}

	// Waveform peaks
	const mid = height / 2;
	pen.fillStyle = "#d9dee7cc";
	for (let x = 0; x < cols; x++) {
		let peak = 0;
		const from = x * step;
		const to = Math.min(ch.length, from + step);
		for (let i = from; i < to; i += Math.max(1, Math.floor(step / 16))) {
			const v = Math.abs(ch[i]);
			if (v > peak) peak = v;
		}
		const h = Math.max(dpr, peak * (height * 0.78));
		pen.fillRect(x, mid - h / 2, 1, h);
	}

	canvas.onclick = (event) => {
		const rect = canvas.getBoundingClientRect();
		const at = clamp((event.clientX - rect.left) / rect.width, 0, 1) * dur;
		const hit =
			regions.find((r) => r.kind === "break" && at >= r.a && at <= r.b) ||
			regions.find((r) => at >= r.a && at <= r.b) ||
			regions
				.filter((r) => r.kind === "break" || r.kind === "loop")
				.sort((a, b) => Math.abs(a.a - at) - Math.abs(b.a - at))[0];
		if (!hit) return;
		const key = `${hit.kind}:${hit.a}:${hit.b}`;
		if (mineWaveKey === key && previewSource) {
			stopPreview();
			return;
		}
		const fakeBtn = el("button");
		togglePreview(fakeBtn, async () => sliceBuffer(buffer, hit.a, hit.b), hit.loop).then(() => {
			if (previewSource) mineWaveKey = key;
		});
		showToast(`${hit.tag || "ポイント"}（${formatTime(hit.a)}〜）を試聴中`);
	};
}

$("mineP").onclick = () => {
	const song = minedSong;
	const found = song && sampleFinds.get(findsKey(song));
	if (!found) return;
	const got = [
		...found.breaks.slice(0, 6).map((x, i) => [x, `ブレイク${i + 1}`]),
		...found.loops.slice(0, 5).map((x, i) => [x, `ループ${i + 1}`]),
		...found.shots.map((x) => [x, DRUM_NAMES[x.kind]]),
	].slice(0, 16);
	const changes = {};
	for (let i = 0; i < 16; i++) changes["pad:" + (16 + i)] = null;
	got.forEach(([x, note], i) => Object.assign(changes, padFromSlice(16 + i, song, x, note)));
	samplerState.bank = 1;
	samplerState.sel = 16;
	commit(changes);
	showToast(`バンクBに ${got.length} 個並べました。「戻す」で元に戻せます。`);
};

$("mineM").onclick = async () => {
	const found = minedSong && sampleFinds.get(findsKey(minedSong));
	if (!found) return;
	try {
		await pi.save(
			`${minedSong.name.replace(/[\\/:*?"<>|]/g, " ").slice(0, 80)}.mid`,
			new Blob([midiBytes(found, found.bpm)], { type: "audio/midi" }),
		);
		showToast("MIDI ファイルを書き出しました。");
	} catch {
		showToast("書き出せませんでした。", true);
	}
};

if (!pi.save) $("mineM").hidden = true;
$("mineX").onclick = () => $("mine").close();

$("mine").onclose = () => {
	mineRunId++;
	stopPreview();
};
