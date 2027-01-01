// Dispatches key presses to the shortcuts of the current page.

const isTyping = (event) =>
	!!document.querySelector("dialog[open]") ||
	isConverting(event) ||
	event.target.matches?.("input:not([type=range]),select,textarea") ||
	(event.target.type === "range" && event.code.startsWith("Arrow"));

/** The keys that mean the same on every page, also while something is written. */
addEventListener("keydown", (event) => {
	if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey || event.defaultPrevented) return;
	const page = PAGE_KEYS[event.code];
	if (!page && event.code !== "KeyS") return;
	event.preventDefault(); // The browser would save the page.
	if (event.repeat || document.querySelector("dialog[open]")) return;
	if (page) showPage(page);
	else keepVersionNow();
});

addEventListener("keydown", (event) => {
	if (isTyping(event) || event.defaultPrevented) return;
	if ((event.metaKey || event.ctrlKey) && event.code === "KeyZ") {
		event.preventDefault();
		event.shiftKey ? redoHere() : undoHere();
		return;
	}
	if (
		(event.metaKey || event.ctrlKey) &&
		currentPage === "daw" &&
		((event.code === "KeyC" && daw.sel) || event.code === "KeyV")
	) {
		event.preventDefault();
		editClip(event.code === "KeyC" ? "copy" : "paste");
		return;
	}
	if (
		(event.repeat && !(currentPage === "dj" && event.code.startsWith("Arrow"))) ||
		event.metaKey ||
		event.ctrlKey ||
		event.altKey
	)
		return;
	if ((event.code === "Space" || event.code === "Enter") && event.target.tagName === "BUTTON") return;
	if (visualKey(event)) return;
	if (currentPage === "daw" && daw.view === "dub") {
		const digit = /^Digit([1-9])$/.exec(event.code)?.[1];
		const button = digit && document.querySelectorAll("[data-g]")[digit - 1];
		if (button) {
			event.preventDefault();
			button.click();
			return;
		}
	}
	let act =
		currentPage === "voice" || currentPage === "gear"
			? null
			: currentPage === "home"
				? { Space: $("hPlay").hidden ? null : () => $("hPlay").click() }[event.code]
				: currentPage === "air"
					? {
							Space: () => $("airP").click(),
							KeyN: () => $("airNx").click(),
							KeyP: () => $("airPv").click(),
							ArrowRight: () => controlMacPlayer("by", 10),
							ArrowLeft: () => controlMacPlayer("by", -10),
							ArrowUp: () =>
								controlMacPlayer("volume", Math.min(130, (macState.now?.player.volume ?? PLAYER_VOLUME) + 5)),
							ArrowDown: () =>
								controlMacPlayer("volume", Math.max(0, (macState.now?.player.volume ?? PLAYER_VOLUME) - 5)),
							KeyM: () => $("airSay").focus(),
						}[event.code]
					: currentPage === "dj"
						? DJ_KEYS[event.code]
						: currentPage === "daw"
							? DAW_KEYS[event.code]
							: event.code === "Space"
								? () => $("sPlay").click()
								: null;
	if (currentPage === "pads") {
		const i = PAD_KEYS.indexOf(event.code);
		if (i >= 0) act = () => strikePad(i);
	}
	if (currentPage === "dj" && CUE_KEYS[event.code]) {
		const [cue, i] = CUE_KEYS[event.code];
		act = () => {
			cue.down8(i, event.shiftKey);
			renderDj();
		};
	}
	if (act) {
		event.preventDefault();
		act();
	}
});

addEventListener("keyup", (event) => {
	if (CUE_KEYS[event.code]) {
		const [cue, i] = CUE_KEYS[event.code];
		cue.up8(i);
	}
	const i = PAD_KEYS.indexOf(event.code);
	if (currentPage === "pads" && i >= 0 && !isTyping(event)) liftPad(i);
});

addEventListener("click", (event) => {
	if (event.detail > 0 && document.activeElement?.tagName === "BUTTON") document.activeElement.blur();
}); // Space keeps meaning play after a click on a control.
