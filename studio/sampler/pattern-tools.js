// Sampler tools: chop at hits, keep what was just played, chain patterns, and resample to a pad.

$("pHits").onclick = async () => {
	const pad = padAt(samplerState.sel);
	if (!pad) {
		showToast("先に、音の入ったパッドを選んでください。");
		return;
	}
	const buffer = (await ensureSource(pad.src)).buffer;
	const from = (pad.start ?? 0) * buffer.duration;
	const until = (pad.end ?? 1) * buffer.duration;
	const piece = sliceBuffer(buffer, from, until);
	const on = detectOnsets(piece).filter((time) => time < piece.duration - 0.04);
	const at = [0, ...on.filter((time) => time > 0.05)].slice(0, 16);
	if (at.length < 2) {
		showToast("音の頭が見つかりませんでした。「16分割」を試してください。", true);
		return;
	}
	const changes = {};
	for (let i = 0; i < 16; i++)
		changes["pad:" + (16 + i)] =
			at[i] == null
				? null
				: {
						...deepCopy(pad),
						name: `${pad.name.slice(0, 8)} ${i + 1}`,
						start: +((from + at[i]) / buffer.duration).toFixed(5),
						end: +((from + (at[i + 1] ?? piece.duration)) / buffer.duration).toFixed(5),
						mode: "one",
					};
	samplerState.bank = 1;
	samplerState.sel = 16;
	await commit(changes);
	showToast(`音の頭で ${at.length} 個に分けて、バンクBに入れました。`);
};

$("pPrint").onclick = async () => {
	const src = patternSource();
	if (!src) {
		showToast("先に、パターンに音を置いてください。");
		return;
	}
	if (!pi.files) {
		showToast("録り直しは、Pi のプラグイン版だけで使えます。", true);
		return;
	}
	const to = Array.from({ length: 32 }, (_, i) => i).find((i) => i > 12 && !padAt(i));
	if (to == null) {
		showToast("空いているパッドがありません。", true);
		return;
	}
	showToast("パターンを1つの音にしています…");
	try {
		const built = await ensureSource(src);
		const id = "print" + createId();
		await pi.files.put({ id, name: "リサンプル.wav", type: "audio/wav", use: "clip" }, encodeWav(built.buffer));
		audioFiles.set(id, built.buffer);
		await commit({
			["pad:" + to]: {
				name: "リサンプル",
				src: { t: "file", id },
				vol: 0.85,
				pitch: 0,
				start: 0,
				end: 1,
				mode: "loop",
			},
		});
		samplerState.bank = to >> 4;
		samplerState.sel = to;
		renderSampler();
		showToast(`パッド ${"AB"[to >> 4]}${(to % 16) + 1} に入れました。高さや音色を変えて重ねられます。`);
	} catch (error) {
		showToast("音にできませんでした。" + error.message, true);
	}
};

$("sKeep").onclick = () => {
	const stepSeconds = 60 / samplerTempo() / 4;
	const stepCount = patternBars() * 16;
	const played = (samplerState.past || []).filter(
		([time]) => time > now() - outputLag() - stepCount * stepSeconds * 1.02 - 0.3,
	);
	if (played.length < 2) {
		showToast("少し叩いてから押してください。直前の演奏をパターンにします。");
		return;
	}
	const startTime =
		played.at(-1)[0] - played[0][0] > (stepCount - 1) * stepSeconds
			? played.at(-1)[0] - (stepCount - 1) * stepSeconds
			: played[0][0];
	const changes = {};
	for (const [time, i] of played) {
		if (time < startTime - stepSeconds / 2) continue;
		const stepIndex = mod(Math.round((time - startTime) / stepSeconds), stepCount);
		const key = sequenceKey(i);
		const marks = (changes[key] ?? sequenceOf(i)).split("");
		marks[stepIndex] = "x";
		changes[key] = marks.join("");
	}
	commit(changes);
	samplerState.past = [];
	showToast("直前の演奏をパターンに残しました。「戻す」で取り消せます。");
};

const renderPatternChain = () => {
	const on = !!samplerState.chainOn;
	setPressed($("sChain"), on);
	$("sChain").textContent = on ? (project.chain || "").split("").join(" ") : "つなげる";
};

$("sChain").onclick = async () => {
	if (samplerState.chainOn) {
		samplerState.chainOn = false;
		renderPatternChain();
		return;
	}
	const typed = await confirmDialog(
		"パターンを順番に演奏します。A、B、C、D を並べてください（例: AABAACBD）",
		"決定",
		project.chain || "AAB",
	);
	if (typed === false) return;
	const letters = typed
		.toUpperCase()
		.normalize("NFKC")
		.replace(/[^ABCD]/g, "")
		.slice(0, 64);
	if (!letters) {
		showToast("A、B、C、D で書いてください。", true);
		return;
	}
	await commit({ chain: letters });
	samplerState.chainOn = true;
	samplerState.ci = -1;
	renderPatternChain();
	if (!samplerState.playing) playSequence();
};
