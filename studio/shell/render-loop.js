// The animation loop, and `window.dj`: the functions Pi can call when the page runs as an HTML widget.

let meterFrame = 0;

function renderFrame() {
	// Asked for first: a picture that meets an error must not be the last one of the whole studio.
	requestAnimationFrame(renderFrame);
	lastFrameAt = performance.now();
	if (visualState.on || document.hidden) {
		needsRedraw = true;
		return;
	}
	const live = [
		false,
		deckA.playing || deckB.playing || deckA.scr || deckB.scr,
		daw.playing,
		samplerState.playing,
		trainingState.on || harpRun.on || !!memoRecording,
		mcState.on || ["playing", "paused"].includes(macState.now?.player.status),
	];
	document.querySelectorAll("[data-go]").forEach((pageButton, i) => pageButton.classList.toggle("live", !!live[i]));
	if (currentPage === "pads") drawPads();
	else if (currentPage === "air") drawRadio();
	else if (currentPage === "gear") drawRouting();
	else if (currentPage === "home") {
		if (needsRedraw) {
			needsRedraw = false;
			renderHome();
		}
		drawHome();
	} else if (currentPage === "voice") {
		if (needsRedraw || trainingState.on || diction.on || memoRecording) {
			needsRedraw = false;
			drawVoice();
		}
	} else if (needsRedraw || live[currentPage === "dj" ? 1 : 2]) {
		needsRedraw = false;
		if (currentPage === "dj") drawDj();
		else {
			drawLanes();
			if ((meterFrame ^= 1) || !daw.playing) drawMeters();
			drawRoll();
			drawKeyboard();
		}
	}
}

new ResizeObserver(() => {
	needsRedraw = true;
	if (currentPage === "daw" && !daw.fading && !daw.d) renderDaw();
}).observe(document.body);

// Functions the HTML widget tool's run() can call in the open frame.
window.dj = {
	status: () => ({
		crossfader: crossfade,
		mixing: !!activeFade,
		...Object.fromEntries(
			[deckA, deckB].map((deck) => [
				deck.id,
				{
					track: deck.track?.name ?? null,
					bpm: +(deck.bpm * deck.rate).toFixed(1),
					key: deck.track?.key ?? null,
					playing: deck.playing,
					position: +deck.pos().toFixed(1),
					duration: +deck.dur.toFixed(1),
					sync: deck.sync,
				},
			]),
		),
	}),
	load: async (id, track) => {
		const song = allSongs().find((song) => song.id === track);
		if (!song) throw new Error("曲がありません: " + track);
		await deckById(id).load(song);
	},
	play: (id) => {
		if (!navigator.userActivation?.hasBeenActive && !audioCtx)
			throw new Error("先に画面を一度クリックしてもらう必要があります");
		deckById(id).play();
	},
	pause: (id) => deckById(id).pause(),
	mix: (beats) => startAutoMix(beats),
	crossfade: setCrossfade,
	set: (id, param, value) => {
		if (!MIXER_PARAMS[param]) throw new Error("不明なつまみ: " + param);
		setMixerParam(deckById(id), param, value);
	},
	go: showPage,
};
