// Notes played on something outside the page (a MIDI keyboard, pads). Whoever wants them listens; the listener added last
// that takes a note keeps it from the others. A note: `{ on, note: 0-127, velocity: 0-1, at }`, `at` in audio time.

const noteListeners = [];

/** Listens to played notes; `listener` answers true for a note it took. Returns the way to stop. */
function onPlayedNote(listener) {
	noteListeners.push(listener);
	return () => {
		const i = noteListeners.indexOf(listener);
		if (i >= 0) noteListeners.splice(i, 1);
	};
}

function playedNote(note) {
	for (let i = noteListeners.length - 1; i >= 0; i--) if (noteListeners[i](note) === true) return true;
	return false;
}
