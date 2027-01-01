// The automatic blend from one deck to the other.

function stopAutoMix() {
	if (!activeFade) return;
	clearInterval(activeFade.timer);
	for (const deck of [deckA, deckB]) {
		if (deck.held8.some((effect) => effect === "FX")) continue;
		stopDeckEffect(deck, 0);
		if (audioCtx) glideTo(deck.n.ef.gain, djSettings().efb);
	}
	setMixerParam(deckA, "low", activeFade.lowA);
	setMixerParam(deckB, "low", activeFade.lowB);
	activeFade = null;
	renderDj();
}

let mixBeats = 32;

function startAutoMix(beats = mixBeats) {
	if (activeFade) {
		stopAutoMix();
		showToast("自動ミックスを中止しました。");
		return;
	}
	const from = deckOnAir();
	if (!from) {
		deckA.play();
		setCrossfade(0);
		return;
	}
	const to = from.other;
	if (!to.buffer || to.loading) {
		showToast("つなぐ先のデッキに曲を読み込んでください。", true);
		return;
	}
	const x1 = to === deckB ? 1 : 0;
	if (!to.playing && !to.setSync(true, true)) {
		cutWithEcho(from, to, x1);
		return;
	}
	if (!to.playing) {
		if (!to.at || to.at === to.cue) to.at = to.cue || to.head;
		to.play();
	} else to.setSync(true, true);
	const x0 = crossfade;
	const startTime = now();
	const len = (beats * 60) / from.pace;
	activeFade = { lowA: deckA.p.low, lowB: deckB.p.low };
	const mine = activeFade;
	const keep = to === deckB ? activeFade.lowB : activeFade.lowA;
	setMixerParam(to, "low", -26);
	let swapped = false;
	activeFade.timer = setInterval(() => {
		const progress = clamp((now() - startTime) / len, 0, 1);
		$("auto").style.setProperty("--q", progress);
		setCrossfade(x0 + (x1 - x0) * progress);
		if (progress >= 0.5 && !swapped) {
			swapped = true;
			setMixerParam(to, "low", keep);
			setMixerParam(from, "low", -26);
		}
		if ((progress >= 1 || !from.playing) && activeFade === mine) {
			setCrossfade(x1);
			if (from.playing) from.pause();
			from.fresh = false;
			to.sync = false;
			stopAutoMix();
		}
	}, 40);
	showToast(`デッキ${to.id}へ ${beats} 拍かけてつなぎます。`);
	renderDj();
}

// Tempos too far apart to overlap: the old song leaves with an echo and the new one starts on its next beat.
function cutWithEcho(from, to, x1) {
	const beatNumber = from.bn(from.pos());
	const unit = from.grid === 4 ? 4 : 1;
	const wait = (from.bt((Math.floor(beatNumber / unit) + 1) * unit) - from.pos()) / from.rate;
	activeFade = { lowA: deckA.p.low, lowB: deckB.p.low };
	startDeckEffect(from, 0);
	from.n.ef.gain.setTargetAtTime(0.68, now(), 0.05);
	activeFade.timer = setTimeout(
		() => {
			stopDeckEffect(from, 0);
			from.pause();
			from.fresh = false;
			setCrossfade(x1);
			if (!to.at || to.at === to.cue) to.at = to.cue || to.head;
			to.sync = false;
			to.play();
			setTimeout(() => glideTo(from.n.ef.gain, djSettings().efb), 4000);
			clearTimeout(activeFade?.timer);
			activeFade = null;
			renderDj();
		},
		Math.max(60, wait * 1000),
	);
	showToast("テンポが離れているので、エコーを残して切り替えます。");
	renderDj();
}
