// The live view of the visuals: listens to the master, keeps the picture as sharp as the machine allows, and goes from one
// scene to the next without a jump. Nothing is drawn while it is closed.

const liveView = {
	analyser: null,
	decibels: new Float32Array(EAR_FFT / 2).fill(-120),
	samples: new Float32Array(EAR_FFT),
	pace: createPace(),
	/** Frames the graphics chip has not finished yet. */
	waiting: [],
	last: 0,
	turn: {},
	beatSeconds: 0.5,
	songShown: null,
	/** Whether a scene was asked for since the page was loaded; until then the project's last one is shown. */
	chosen: false,
	lift: 0,
};

const wantsCalm = matchMedia("(prefers-reduced-motion: reduce)");

/** Where the music is: the deck on air, the DAW, or null. */
function heardBeat() {
	const deck = deckOnAir();
	if (deck) return deck.bn(deck.heard());
	return daw.playing ? dawPosition(outputLag()) : null;
}

function listenToMaster() {
	if (!audioCtx) return;
	if (liveView.analyser?.context !== audioCtx) {
		liveView.analyser = audioCtx.createAnalyser();
		liveView.analyser.fftSize = EAR_FFT;
		// The ear smooths by itself, each thing at its own speed.
		liveView.analyser.smoothingTimeConstant = 0;
		masterOut.connect(liveView.analyser);
	}
	liveView.analyser.getFloatFrequencyData(liveView.decibels);
	liveView.analyser.getFloatTimeDomainData(liveView.samples);
}

/** The title and the artist of what plays, on two lines. */
const songLines = (deck) =>
	deck?.track
		? `${speakableTitle(deck.track.name)}\n${deck.track.artist || ""}`
		: `${project.proj?.name || "101 Studio"}\n`;

// The text over the picture: the song's name as it comes on, the line that is sung, or nothing.
function sceneText(settings, deck) {
	const ownWords = VISUAL_SCENES[visualState.scene].ownWords;
	if (settings.text === "off" && !ownWords) return "";
	if (settings.text === "lyric" || ownWords) {
		const line = currentLine();
		if (line) return line;
		if (line === "" && !ownWords) return "";
	}
	const song = deck?.track;
	if (!song) return ownWords ? songLines(deck) : "";
	if (liveView.songShown?.id !== song.id) liveView.songShown = { id: song.id, at: performance.now() };
	return ownWords || settings.text === "always" || performance.now() - liveView.songShown.at < 9000
		? songLines(deck)
		: "";
}

/** Counts the frames the graphics chip is behind; `true` when the next should wait for it. */
function isChipBehind() {
	const { gl } = visualState;
	liveView.waiting = liveView.waiting.filter((fence) => {
		const done = gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.SIGNALED;
		if (done) gl.deleteSync(fence);
		return !done;
	});
	return liveView.waiting.length > 2;
}

function renderVisualFrame(at) {
	if (!visualState.on || visualState.film) return;
	requestAnimationFrame(renderVisualFrame);
	const { gl } = visualState;
	if (!gl || gl.isContextLost()) return;
	let settings = visualState.try || visualSettings();
	const quality = visualQuality(settings);
	const gap = liveView.last ? at - liveView.last : quality.gap;
	// To save power every second frame of the screen is enough.
	if (gap < quality.gap - 6) return;
	if (isChipBehind() && gap < 200) return;
	liveView.last = at;
	const seconds = clamp(gap / 1000, 0.001, 0.05);
	if (wantsCalm.matches) settings = { ...settings, sens: settings.sens * 0.55, speed: settings.speed * 0.5 };

	const canvas = $("vizC");
	const dpr = Math.min(2, devicePixelRatio || 1);
	const across = Math.min(dpr, quality.sharp < 1 ? 1.5 : 2);
	const width = Math.max(16, Math.round(canvas.clientWidth * across));
	const height = Math.max(16, Math.round(canvas.clientHeight * across));
	if (canvas.width !== width || canvas.height !== height) {
		canvas.width = width;
		canvas.height = height;
	}
	listenToMaster();
	updateCoverColors();
	const beat = heardBeat();
	if (beat != null && liveView.turn.beat != null && beat > liveView.turn.beat)
		liveView.beatSeconds = clamp(
			eased(liveView.beatSeconds, seconds / (beat - liveView.turn.beat), 1, 9, 9),
			0.25,
			1.2,
		);
	try {
		hearFrame(
			{
				decibels: liveView.decibels,
				samples: liveView.samples,
				rate: audioCtx?.sampleRate ?? 48000,
				seconds,
				beat,
			},
			settings,
		);
		if (visualState.auto && beat != null) {
			const next = sceneAfter(visualState.scene, settings.among, VISUAL_SCENES.length);
			// Compiled long before its turn, one program after the other, while nothing else changes.
			if (!visualState.fade) areScenePrograms(next, "ready");
			const turn = { beat, every: settings.every, section: visualState.ear.section, parts: settings.parts };
			if (isSceneOver(liveView.turn, turn)) showScene(next, liveView.beatSeconds * 4);
		} else liveView.turn = { beat };
		takeWantedScene();
		if (areScenePrograms(visualState.scene, "ready") && arePostPrograms("ready")) {
			// While two scenes are drawn at once a slow frame says nothing about either.
			const full = visualState.fade
				? SHARPNESS_STEPS[liveView.pace.step]
				: pacePicture(liveView.pace, gap, quality.gap);
			const share = clamp(((settings.res * quality.sharp) / 0.85) * full, 0.15, across);
			// While the row of scenes is shown the words stand above it.
			const row = $("viz").classList.contains("idle") ? 0 : 118 / Math.max(300, canvas.clientHeight);
			liveView.lift = eased(liveView.lift, row, seconds, 0.12, 0.12);
			renderScene(width, height, settings, {
				lift: liveView.lift,
				beat: beat ?? visualState.ear.beat,
				text: sceneText(settings, deckOnAir()),
				song: songLines(deckOnAir()),
				scale: share / across,
				seconds,
			});
			liveView.waiting.push(gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0));
			gl.flush();
			$("viz").classList.add("drawn");
		}
	} catch (error) {
		closeVisuals();
		showToast(error.message, true);
	}
}

/** Whether all programs of scene `i` are compiled; begins the first that isn't. `how` is the way of asking the kit. */
function areScenePrograms(i, how) {
	const scene = VISUAL_SCENES[i];
	return programsOf(scene, isDrawnTwice(scene, visualSettings())).every((key) => visualState.kit[how](key));
}
const arePostPrograms = (how) => Object.keys(POST_SHADERS).every((key) => visualState.kit[how](key));

/** The scene that was asked for comes in as soon as it can be drawn. */
function takeWantedScene() {
	const { wanted } = visualState;
	if (!wanted || visualState.fade || !areScenePrograms(wanted.scene, "ready")) return;
	visualState.wanted = null;
	enterScene(wanted.scene, wanted.seconds);
}

/** Goes over to scene `i` within `seconds`; 0 cuts. */
function enterScene(i, seconds) {
	if (i === visualState.scene) return;
	visualState.fade = seconds > 0 ? { from: visualState.scene, share: 0, seconds } : null;
	visualState.scene = i;
	if (!seconds) dropIdleStages([i]);
	renderSceneChoice();
}

/** The scene to begin with: the one asked for here, else the one the project was left at. */
const firstScene = () =>
	liveView.chosen || visualState.on ? visualState.scene : mod(visualSettings().scene, VISUAL_SCENES.length);

/** The scene chosen last, though it may not be on the screen yet. */
const chosenScene = () => visualState.film?.next ?? visualState.wanted?.scene ?? visualState.scene;

/**
 * Shows scene `i` (counted round): it fades in while the visuals run, and is simply the next one when they don't. While a
 * film is made it waits for its end: the film draws on the same canvas.
 */
function showScene(i, seconds = 0.9) {
	const scene = mod(i, VISUAL_SCENES.length);
	liveView.chosen = true;
	if (visualState.film) visualState.film.next = scene;
	else if (visualState.on && visualState.frames > 0) {
		visualState.wanted = scene === visualState.scene ? null : { scene, seconds };
	} else {
		visualState.wanted = null;
		if (visualState.kit) enterScene(scene, 0);
		visualState.scene = scene;
	}
	renderSceneChoice();
}

function openVisuals() {
	try {
		initVisuals();
	} catch (error) {
		showToast(error.message, true);
		return;
	}
	if (!visualState.on) {
		if (!visualState.film) visualState.scene = firstScene();
		visualState.on = true;
		liveView.last = 0;
		requestAnimationFrame(renderVisualFrame);
	}
	$("viz").hidden = false;
	updateCoverColors();
	renderVisualControls();
	bringTileIntoView(sceneTiles[visualState.scene].box, "auto");
	showVisualControls();
}

function closeVisuals() {
	if (visualState.film) visualState.film.stop = true;
	visualState.on = false;
	visualState.try = null;
	$("viz").hidden = true;
	$("viz").classList.remove("drawn");
	if (visualState.kit && !visualState.film) {
		visualState.fade = visualState.wanted = null;
		dropIdleStages([visualState.scene]);
	}
	if (finePanel.key === "viz" || finePanel.key === "film") closeFinePanel();
}
