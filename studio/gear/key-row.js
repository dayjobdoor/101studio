// A row of piano keys to play with the mouse or fingers, for the instruments drawn on the gear page.

/**
 * `range` [lowest, highest] MIDI notes; `press(midi, strength 0-1)` and `release(midi)` are told as pointers move over it.
 * Struck near its front edge a key is loudest. The element has `data-midi` on each key.
 */
function keyRow({ className = "", range: [low, high], press, release, label }) {
	const midis = Array.from({ length: high - low + 1 }, (_, i) => low + i);
	const whites = midis.filter((midi) => !isBlackKey(midi)).length;
	const pointers = new Map();
	let left = 0;
	const row = el("div", { className: `keyrow ${className}`, role: "group", ariaLabel: label });
	for (const midi of midis) {
		const black = isBlackKey(midi);
		const key = el("i", { className: black ? "bk" : "wk" });
		key.dataset.midi = midi;
		key.style.setProperty("--x", (black ? left - 0.32 : left) / whites);
		key.style.setProperty("--w", (black ? 0.64 : 1) / whites);
		if (!black) left++;
		row.append(key);
	}
	const keyAt = (event) => {
		const key = document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-midi]");
		return key && row.contains(key) ? key : null;
	};
	const move = (event, key) => {
		const midi = key ? +key.dataset.midi : null;
		const was = pointers.get(event.pointerId) ?? null;
		if (was === midi) return;
		if (was !== null) release(was);
		pointers.set(event.pointerId, midi);
		if (midi === null) return;
		const { top, height } = key.getBoundingClientRect();
		press(midi, height ? 0.5 + 0.5 * clamp((event.clientY - top) / height / 0.7, 0, 1) : 1);
	};
	row.onpointerdown = (event) => {
		if (event.button) return;
		event.preventDefault();
		row.setPointerCapture?.(event.pointerId);
		pointers.set(event.pointerId, null);
		move(event, keyAt(event));
	};
	row.onpointermove = (event) => {
		if (pointers.has(event.pointerId)) move(event, keyAt(event));
	};
	row.onpointerup =
		row.onpointercancel =
		row.onlostpointercapture =
			(event) => {
				if (!pointers.has(event.pointerId)) return;
				move(event, null);
				pointers.delete(event.pointerId);
			};
	return row;
}
