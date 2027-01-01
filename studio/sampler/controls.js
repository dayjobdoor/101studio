// Sampling from a deck, and the sampler's buttons.

function sampleDeck(deck) {
	if (!deck.buffer) {
		showToast(`デッキ${deck.id}に曲がありません。`, true);
		return;
	}
	const beats = +$("capLen").value;
	const position = deck.heard();
	let start;
	let end;
	if (deck.loop) {
		start = deck.loop.a;
		end = deck.loop.b;
	} else {
		const firstBeat = Math.floor(deck.bn(position) + 1e-6) - (deck.playing ? beats : 0);
		start = deck.bt(firstBeat);
		end = deck.bt(firstBeat + beats);
		if (start < 0) {
			start = Math.max(0, deck.bt(Math.ceil(deck.bn(0))));
			end = deck.bt(Math.round(deck.bn(start)) + beats);
		}
		end = Math.min(end, deck.dur);
	}
	const song = deck.track;
	const src = { t: "slice", track: song.id, a: +start.toFixed(5), b: +end.toFixed(5) };
	commit({
		["pad:" + samplerState.sel]: {
			name: song.name.slice(0, 12),
			src,
			vol: 0.8,
			pitch: deck.lock ? 0 : +(12 * Math.log2(deck.rate)).toFixed(2),
			start: 0,
			end: 1,
			mode: "one",
		},
	});
	showToast(`デッキ${deck.id}の ${(end - start).toFixed(1)} 秒をパッド ${(samplerState.sel % 16) + 1} に入れました。`);
}

document
	.querySelectorAll("[data-cap]")
	.forEach((button) => (button.onclick = () => sampleDeck(deckById(button.dataset.cap))));
$("pFile").onclick = () => $("pFileIn").click();

$("pFileIn").onchange = (event) => {
	const file = event.target.files[0];
	const i = samplerState.sel;
	event.target.value = "";
	if (file)
		placeFile(file, (id, _buffer, name) =>
			commit({
				["pad:" + i]: {
					name: name.slice(0, 12),
					src: { t: "file", id },
					vol: 0.8,
					pitch: 0,
					start: 0,
					end: 1,
					mode: "one",
				},
			}),
		);
};

function renderSamplerSongChoices() {
	const select = $("pMineSong");
	if (!select) return;
	const keep = select.value;
	const items = [];
	if (deckA.track) items.push([`deck:A`, `デッキA: ${deckA.track.name}`]);
	if (deckB.track) items.push([`deck:B`, `デッキB: ${deckB.track.name}`]);
	for (const song of allSongs().slice(0, 80)) items.push([song.id, song.name]);
	select.replaceChildren(
		...(items.length
			? items.map(([value, textContent]) => el("option", { value, textContent }))
			: [el("option", { value: "", textContent: "曲を選んでください" })]),
	);
	if (items.some(([v]) => v === keep)) select.value = keep;
}

if ($("pMineB"))
	$("pMineB").onclick = () => {
		const choice = $("pMineSong")?.value;
		const song =
			choice === "deck:A"
				? deckA.track
				: choice === "deck:B"
					? deckB.track
					: allSongs().find((one) => one.id === choice) || deckA.track || deckB.track || allSongs()[0];
		if (!song) return showToast("先に曲を追加するか、「曲を渡す」からファイルを選んでください。");
		openSampleFinder(song);
	};

if ($("pMineUp")) $("pMineUp").onclick = () => $("pMineFile").click();

if ($("pMineFile"))
	$("pMineFile").onchange = async (event) => {
		const file = event.target.files[0];
		event.target.value = "";
		if (!file) return;
		const [song] = takeFiles([file]).songs;
		if (!song) return showToast("音声ファイルが見つかりませんでした。", true);
		showToast(`「${file.name}」のブレイクポイントを解析しています…`);
		renderSamplerSongChoices();
		openSampleFinder(song);
	};

$("pChop").onclick = () => {
	const pad = padAt(samplerState.sel);
	if (!pad) {
		showToast("先に、音の入ったパッドを選んでください。");
		return;
	}
	const start = pad.start ?? 0;
	const length = ((pad.end ?? 1) - start) / 16;
	const changes = {};
	for (let i = 0; i < 16; i++)
		changes["pad:" + (16 + i)] = {
			...deepCopy(pad),
			name: `${pad.name.slice(0, 8)} ${i + 1}`,
			start: start + length * i,
			end: start + length * (i + 1),
			mode: "one",
		};
	samplerState.bank = 1;
	samplerState.sel = 16;
	commit(changes);
	showToast("バンクBに16分割しました。");
};

$("pUndo").onclick = undoChange;
$("pStop").onclick = stopSequence;

$("bankA").onclick = () => {
	samplerState.bank = 0;
	samplerState.sel %= 16;
	renderSampler();
};

$("bankB").onclick = () => {
	samplerState.bank = 1;
	samplerState.sel = (samplerState.sel % 16) + 16;
	renderSampler();
};

$("sPlay").onclick = () => (samplerState.playing ? stopSequence() : playSequence());

$("sRec").onclick = () => {
	samplerState.rec = !samplerState.rec;
	samplerState.take = null;
	if (samplerState.rec && !samplerState.playing) playSequence();
	renderSampler();
};

$("sSync").onclick = () => {
	samplerState.sync = !samplerState.sync;
	if (samplerState.sync && !syncDeck()) showToast("デッキの再生を始めると、そのテンポに合います。");
	if (samplerState.playing) playSequence();
	applySamplerFx();
	renderSampler();
};

$("sLen").onchange = (event) => {
	samplerState.page = 0;
	commit({ seqlen: +event.target.value });
};

$("sSwing").onchange = (event) => commit({ swing: +event.target.value });
$("sClr").onclick = () => commit({ [sequenceKey(samplerState.sel)]: null });

$("sDaw").onclick = () => {
	const src = patternSource();
	if (!src) {
		showToast("先に、パターンに音を置いてください。");
		return;
	}
	daw.trk = null;
	const id = addClip(src, src.bars * 4 * 4, "ビート");
	showPage("daw");
	daw.sel = id;
	showToast("ビートを DTM に並べました。端をドラッグすると伸ばせます。");
};
