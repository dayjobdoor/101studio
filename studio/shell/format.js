// Formats times, marks buttons as pressed, and makes a row of buttons of which one is chosen.

const formatTime = (seconds) => `${(seconds / 60) | 0}:${String((seconds % 60) | 0).padStart(2, "0")}`;

const setPressed = (button, pressed) => {
	button.classList.toggle("on", !!pressed);
	button.setAttribute("aria-pressed", !!pressed);
};

/** Buttons side by side, of which one is chosen: `options` are [value, name, title]; `each` is given every button. */
function choiceButtons({ options, chosen, onPick, label, className = "seg full", each }) {
	const buttons = options.map(([value, textContent, title = ""]) => {
		const button = el("button", { textContent, title, onclick: () => onPick(value) });
		if (title) button.ariaLabel = title;
		setPressed(button, value === chosen);
		each?.(button, value);
		return button;
	});
	return el("div", { className, ...(label && { role: "group", ariaLabel: label }) }, ...buttons);
}
