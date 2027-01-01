// Keyboard shortcuts of the DJ page, the DAW and the sampler.

/** With ⌘ or ⌃, from every page: a browser keeps ⌘1 to ⌘6 for its tabs. */
const PAGE_KEYS = {
	Digit1: "home",
	Digit2: "dj",
	Digit3: "daw",
	Digit4: "pads",
	Digit5: "voice",
	Digit6: "air",
};

let pausedDecks = [];
/** Pauses the decks that play; the next press plays them on. With none paused the deck the crossfader leads to plays. */
function togglePlayingDecks() {
	const playing = [deckA, deckB].filter((deck) => deck.playing);
	if (playing.length) {
		if (activeFade) stopAutoMix();
		pausedDecks = playing.map((deck) => [deck, deck.track]);
		for (const deck of playing) deck.toggle();
		return;
	}
	const paused = pausedDecks.filter(([deck, track]) => deck.buffer && deck.track === track).map(([deck]) => deck);
	pausedDecks = [];
	const [near, far] = crossfade < 0.5 ? [deckA, deckB] : [deckB, deckA];
	for (const deck of paused.length ? paused : [near.buffer ? near : far]) if (deck.buffer) deck.play();
}

const DJ_KEYS = {
	Space: () => togglePlayingDecks(),
	KeyV: () => previewSelected(),
	KeyQ: () => deckA.doCue(),
	KeyW: () => deckA.toggle(),
	KeyE: () => deckA.setSync(!deckA.sync),
	KeyI: () => deckB.doCue(),
	KeyO: () => deckB.toggle(),
	KeyP: () => deckB.setSync(!deckB.sync),
	KeyG: () => startAutoMix(),
	ArrowLeft: () => {
		if (activeFade) stopAutoMix();
		setCrossfade(crossfade - 0.05);
	},
	ArrowRight: () => {
		if (activeFade) stopAutoMix();
		setCrossfade(crossfade + 0.05);
	},
	ArrowDown: () => moveSongSelection(1),
	ArrowUp: () => moveSongSelection(-1),
	Enter: () => loadSelectedSong(),
};

const DAW_KEYS = {
	Space: () => $("dPlay").click(),
	KeyB: () => editClip("split"),
	KeyD: () => editClip("dup"),
	Backspace: () => editClip("del"),
	Delete: () => editClip("del"),
	ArrowLeft: () => editClip("left"),
	ArrowRight: () => editClip("right"),
};

const CUE_KEYS = {
	Digit1: [deckA, 0],
	Digit2: [deckA, 1],
	Digit3: [deckA, 2],
	Digit4: [deckA, 3],
	Digit7: [deckB, 0],
	Digit8: [deckB, 1],
	Digit9: [deckB, 2],
	Digit0: [deckB, 3],
}; // The first four pads of each deck.

const PAD_KEYS = [
	"Digit1",
	"Digit2",
	"Digit3",
	"Digit4",
	"KeyQ",
	"KeyW",
	"KeyE",
	"KeyR",
	"KeyA",
	"KeyS",
	"KeyD",
	"KeyF",
	"KeyZ",
	"KeyX",
	"KeyC",
	"KeyV",
];
