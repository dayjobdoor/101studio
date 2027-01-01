// Binds press and release for pointer and keyboard alike.

function bindPress(button, down, up) {
	let held = false;
	const press = (event) => {
		if (button.disabled || held) return;
		held = true;
		down(event);
	};
	const release = () => {
		if (held) {
			held = false;
			up?.();
		}
	};
	button.onpointerdown = (event) => {
		if (event.button) return;
		try {
			button.setPointerCapture(event.pointerId);
		} catch {}
		press(event);
	};
	button.onpointerup = button.onpointercancel = release;
	button.oncontextmenu = (event) => event.preventDefault();
	button.onkeydown = (event) => {
		if ((event.key === "Enter" || event.key === " ") && !event.repeat) {
			event.preventDefault();
			press(event);
		}
	};
	button.onkeyup = (event) => {
		if (event.key === "Enter" || event.key === " ") {
			event.preventDefault();
			release();
		}
	};
	button.onblur = release;
}

/** A button that works while it is held, and shows that it is. */
const bindHold = (button, on, off) =>
	bindPress(
		button,
		() => {
			button.classList.add("down");
			on();
		},
		() => {
			button.classList.remove("down");
			off?.();
		},
	);
