// Reports what plays to Pi's title bar and obeys its buttons, also while another page of Pi is shown.

let pausedSources = [];
let lastNowPlaying = "";
/** What is lost when the page closes now: a recording, or a mix or a film that is made here. */
const isRecordingOrWorking = () =>
	!!memoRecording ||
	!!recording ||
	noteTake.on ||
	(dubState.rec && daw.playing) ||
	!!activeMix ||
	!!visualState.film ||
	mixdowns > 0;
/** Whether it was told that this page records or works: the Mac app asks before it quits in the middle of that. */
let wasRecording = false;
const isMacPlaying = () => ["playing", "loading"].includes(macState.now?.player?.status);

function nowPlaying() {
	const deck = deckOnAir();
	const player = macState.now?.player;
	if (deck)
		return {
			on: true,
			title: deck.track?.name || "",
			by: deck.track?.artist || (mcState.on ? mcSettings().name : ""),
			next: !!(deck.other.buffer || autoDjOn),
		};
	if (daw.playing) return { on: true, title: project.proj?.name || "DTM", by: "", next: false };
	if (samplerState.playing) return { on: true, title: "サンプラー", by: "", next: false };
	if (isMacPlaying() || player?.status === "paused")
		return {
			on: isMacPlaying(),
			title: player.title || player.station || "",
			by: player.artist || (player.title ? player.station : "") || "",
			next: player.count > 1,
		};
	if (pausedSources.length)
		return { title: "", by: "", next: false, ...JSON.parse(lastNowPlaying || "{}"), on: false };
	return null;
}

function reportNowPlaying() {
	if (!pi.now) return;
	const playing = nowPlaying();
	const isRecording = isRecordingOrWorking();
	const words = JSON.stringify(playing);
	if (words === lastNowPlaying && isRecording === wasRecording) return;
	pi.now(playing, isRecording);
	lastNowPlaying = words;
	wasRecording = isRecording;
}

const PI_ACTIONS = {
	toggle: async () => {
		const on = [
			[deckA.playing, () => deckA.pause(), () => deckA.play()],
			[deckB.playing, () => deckB.pause(), () => deckB.play()],
			[daw.playing, () => stopDaw(), () => playDaw()],
			[samplerState.playing, () => stopSequence(), () => playSequence()],
		].filter((x) => x[0]);
		if (on.length) {
			if (activeFade) stopAutoMix();
			pausedSources = on;
			for (const x of on) x[1]();
			return;
		}
		if (isMacPlaying() || (macState.now?.player?.status === "paused" && !pausedSources.length)) {
			await callMac("airDo", { action: "toggle" });
			await refreshMac();
			return;
		}
		const paused = pausedSources;
		pausedSources = [];
		// What `requireSound` says is for agents: a person reads the page's language.
		await requireSound().catch(() => {
			throw new Error("スタジオの画面を一度押すと、音を出せます。");
		});
		if (paused.length) for (const x of paused) x[2]();
		else if (deckA.buffer) deckA.play();
	},
	next: async () => {
		if (deckOnAir()) {
			if (!activeFade) startAutoMix();
		} else if (macState.now?.player?.count > 1) {
			await callMac("airDo", { action: "next" });
			await refreshMac();
		}
	},
	stop: async () => {
		pausedSources = [];
		if (autoDjOn) setAutoDj(false);
		if (mcState.on) await setShow(false);
		if (activeFade) stopAutoMix();
		for (const deck of [deckA, deckB]) if (deck.playing) deck.pause();
		if (daw.playing) stopDaw();
		if (samplerState.playing) stopSequence();
		if (isMacPlaying() || macState.now?.player?.status === "paused") {
			await callMac("airDo", { action: "stop" });
			await refreshMac();
		}
	},
	shelf: () => restoreStoredSongs(),
};

pi.onDo?.((action) =>
	Promise.resolve(Object.hasOwn(PI_ACTIONS, action) ? PI_ACTIONS[action]() : null)
		.then(renderDj)
		.catch((error) => showToast(error.message, true))
		.finally(reportNowPlaying),
);

setInterval(() => {
	if (booted) reportNowPlaying();
}, 700);
