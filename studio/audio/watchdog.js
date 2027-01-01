// Detects stalled audio output, and suspends the audio engine when nothing has played for a while.

let lastAudioTime = 0;
let lastAudioTimeAt = performance.now();
let lastSoundCheckAt = lastAudioTimeAt;
const isAnythingPlaying = () =>
	deckA.playing || deckB.playing || daw.playing || samplerState.playing || bandState.playing;

function watchSound() {
	const stuck =
		audioCtx && isAnythingPlaying() && (audioCtx.state !== "running" || performance.now() - lastAudioTimeAt > 1500);
	$("lost").hidden = !stuck;
	if (stuck && audioCtx.state !== "running") audioCtx.resume().catch(() => {});
}

// A stalled page, or sound that has only just started, does not count as lost output.
setInterval(() => {
	const startedAt = performance.now();
	const held = startedAt - lastSoundCheckAt > 900;
	lastSoundCheckAt = startedAt;
	if (!audioCtx) return;
	if (audioCtx.currentTime !== lastAudioTime || !isAnythingPlaying() || held) {
		lastAudioTime = audioCtx.currentTime;
		lastAudioTimeAt = startedAt;
	}
	watchSound();
}, 400);

$("lostB").onclick = async () => {
	await audioCtx.suspend().catch(() => {});
	await audioCtx.resume().catch(() => {});
	for (const deck of [deckA, deckB]) if (deck.playing) deck.start(deck.pos(), now() + 0.02);
	lastAudioTimeAt = performance.now();
	watchSound();
};

document.addEventListener("visibilitychange", () => {
	if (!document.hidden && audioCtx && isAnythingPlaying()) audioCtx.resume();
});

// Suspends the audio engine after IDLE_SLEEP_MS of silence, because its reverbs would keep computing. ensureAudio(), which
// every start goes through, resumes it. On the sampler page it stays awake, so that a hit is never late.
let lastActiveAt = performance.now();
let IDLE_SLEEP_MS = 30_000;

const isAudioInUse = () =>
	!audioCtx ||
	isAnythingPlaying() ||
	deckA.scr ||
	deckB.scr ||
	activeFade ||
	mcState.on ||
	mcState.till > now() ||
	memoRecording ||
	memoPlayback ||
	trainingState.on ||
	trainingState.range ||
	castState.on ||
	recording ||
	microphone.users.size ||
	visualState.film ||
	(currentPage === "pads" && !document.hidden) ||
	analyserPeak(masterAnalyser) > 1e-4;

setInterval(() => {
	const startedAt = performance.now();
	if (isAudioInUse()) {
		lastActiveAt = startedAt;
		return;
	}
	if (startedAt - lastActiveAt > IDLE_SLEEP_MS && audioCtx.state === "running") audioCtx.suspend().catch(() => {});
}, 2000);
