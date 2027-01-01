// Updates the DJ page's text and buttons from the state of the decks.

let lastDjSignature = "";

function renderDj() {
	needsRedraw = true;
	for (const deck of [deckA, deckB]) {
		const controls = deck.q;
		const no = !deck.buffer;
		controls.name.textContent = deck.loading ? "準備中…" : (deck.track?.name ?? "曲がありません");
		controls.name.title = deck.track?.name ?? "";
		controls.info.textContent = deck.track
			? [
					Math.round(deck.bpm) + " BPM",
					deck.keyName + (deck.semi ? ` (${signed(deck.semi)})` : ""),
					deck.track.file ? (deck.sure === false ? "要確認" : "補正") : "",
				]
					.filter(Boolean)
					.join("  ·  ")
			: "一覧から読み込んでください";
		controls.info.disabled = !deck.track?.file;
		controls.info.classList.toggle("warn", deck.sure === false);
		controls.info.title = deck.track?.file ? "BPM と拍の位置を直す" : "";
		controls.info.ariaLabel = `デッキ${deck.id} ${controls.info.textContent}`;
		setButtonIcon(
			controls.play,
			deck.playing ? "pause" : "play",
			`デッキ${deck.id} ${deck.playing ? "一時停止" : "再生"}`,
		);
		setPressed(controls.play, deck.playing);
		setPressed(controls.sync, deck.sync);
		setPressed(controls.key, deck.lock);
		setPressed(controls.slip, deck.slipOn);
		setPressed(controls.ear, deck.ear);
		for (const button of [controls.cue, controls.play, controls.sync]) button.disabled = no;
		controls.modes.forEach((button) => setPressed(button, button.textContent === padModeName(deck.mode)));
		controls.pads.forEach((button, i) => {
			const pad = deck.mode === "PAD" ? padAt(i) : null;
			const set = deck.mode === "CUE" && deck.hot[i] != null;
			const lit =
				set ||
				(deck.mode === "STEM" && isStemLit(deck, i)) ||
				(deck.mode === "KEY" && KEY_SHIFTS[i] === deck.semi) ||
				(deck.mode === "LOOP" && deck.loop?.beats === LOOP_BEATS[i]);
			const col = set
				? CUE_COLORS[i]
				: pad
					? padColor(pad)
					: deck.mode !== "CUE" && deck.mode !== "PAD"
						? DECK_COLORS[deck.id] + (lit ? "" : "77")
						: "";
			button.textContent =
				deck.mode === "CUE"
					? set
						? formatTime(deck.hot[i])
						: i + 1
					: deck.mode === "PAD"
						? (pad?.name ?? "—")
						: deck.mode === "FX"
							? DECK_EFFECTS[i]
							: deck.mode === "STEM"
								? STEM_LABELS[i]
								: deck.mode === "KEY"
									? KEY_SHIFTS[i] == null
										? "合わせる"
										: KEY_SHIFTS[i]
											? signed(KEY_SHIFTS[i])
											: "0"
									: deck.mode === "JUMP"
										? (JUMP_BEATS[i] > 0 ? "+" : "−") + Math.abs(JUMP_BEATS[i])
										: beatFraction((deck.mode === "LOOP" ? LOOP_BEATS : ROLL_BEATS)[i]);
			button.title =
				deck.mode === "CUE" ? (set ? "押すと移動。右クリックか Shift+クリックで消す" : "押すと今の位置を記録") : "";
			button.classList.toggle("lit", lit);
			button.classList.toggle("on", lit);
			if (col) button.style.setProperty("--pc", col);
			else button.style.removeProperty("--pc");
			button.ariaLabel = `デッキ${deck.id} ${padModeName(deck.mode)} ${button.textContent}`;
			button.disabled = no && deck.mode !== "PAD";
		});
		controls.pct.textContent = (deck.pct >= 0 ? "+" : "") + deck.pct.toFixed(2) + "%";
		controls.pct.classList.toggle("mod", !!deck.pct);
		controls.tempo.value = deck.pct;
	}
	const next = nextDeck();
	const button = $("auto");
	const signature = [
		deckA.playing,
		deckB.playing,
		deckA.track?.id,
		deckB.track?.id,
		crossfade < 0.5,
		deckA.lock,
		deckB.lock,
		Math.round(deckA.pct),
		Math.round(deckB.pct),
	].join();
	if (signature !== lastDjSignature) {
		lastDjSignature = signature;
		renderSongList();
	}
	button.style.setProperty("--c", next ? DECK_COLORS[next.id] : "var(--go)");
	if (!activeFade) button.style.removeProperty("--q");
	const words = autoDjStatus();
	button.dataset.t = words;
	button.title = words;
	button.replaceChildren(
		createIcon(activeFade ? "stop" : next ? "send" : "play"),
		el("span", { textContent: activeFade ? "自動ミックスを中止" : words }),
	);
	// The one thing to press next: to begin, or to go on to the song that is ready. With the auto DJ on it goes by itself.
	const isNext = !activeFade && !autoDjOn && !!(next ?? deckA).buffer && !(next ?? deckA).loading;
	button.classList.toggle("on", isNext);
	button.classList.toggle("hot", isNext);
	setPressed($("dj"), autoDjOn);
	setPressed($("qz"), quantizeOn);
	const on = !!(deckA.playing || deckB.playing || daw.playing || samplerState.playing);
	if (on !== wasPlaying) {
		wasPlaying = on;
		pi.awake?.(on).catch(() => {});
	}
}

let wasPlaying = false;
