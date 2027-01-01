// Small helpers every file uses: element lookup and creation, number helpers, and the toast.

const $ = (id) => document.getElementById(id);
/** Text as it is compared in a search: one width, no case, no accents, katakana as hiragana. */
const foldText = (text) =>
	String(text)
		.normalize("NFKD")
		.replace(/[\u0300-\u036f]/g, "")
		.normalize("NFC")
		.toLowerCase()
		.replace(/[ァ-ヶ]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 96));

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const mod = (value, modulus) => ((value % modulus) + modulus) % modulus;

const el = (tag, props = {}, ...kids) => {
	const element = Object.assign(document.createElement(tag), props);
	element.append(...kids);
	return element;
};

/** Whether a key goes to the kana that are being converted: in WebKit the Enter that ends it says so by its number alone. */
const isConverting = (event) => event.isComposing || event.keyCode === 229;

/** Lets a press outside a window close it. One that began inside, to mark a text, or on the window's rim does not. */
function closeOutside(dialog) {
	const isOutside = ({ clientX, clientY }) => {
		const { left, right, top, bottom } = dialog.getBoundingClientRect();
		return clientX < left || clientX > right || clientY < top || clientY > bottom;
	};
	let beganOutside = false;
	dialog.addEventListener("pointerdown", (event) => {
		beganOutside = isOutside(event);
	});
	dialog.addEventListener("click", (event) => {
		if (event.target === dialog && beganOutside && isOutside(event)) dialog.close();
	});
}

/** Gives a box new content; the button in the place of the one that had the keyboard has it again. */
const refill = (box, ...kids) => {
	const at = [...box.querySelectorAll("button")].indexOf(document.activeElement);
	box.replaceChildren(...kids);
	if (at >= 0) box.querySelectorAll("button")[at]?.focus({ preventScroll: true });
};

let toastTimer = 0;

/** `action` [words, what it does]: a button beside the text. */
const showToast = (text, bad = false, action = null) => {
	const toast = $("msg");
	if (toast.showPopover) {
		if (toast.matches(":popover-open")) toast.hidePopover();
		toast.showPopover();
	}
	toast.textContent = text;
	if (action) {
		const [words, run] = action;
		const button = el("button", { textContent: words });
		button.onclick = () => {
			toast.classList.remove("show");
			run();
		};
		toast.append(button);
	}
	toast.className = "show" + (bad ? " bad" : "");
	clearTimeout(toastTimer);
	toastTimer = setTimeout(
		() => {
			toast.classList.remove("show");
			setTimeout(() => {
				if (!toast.classList.contains("show") && toast.matches(":popover-open")) toast.hidePopover();
			}, 250);
		},
		bad || action ? 8000 : 4200,
	);
};

/** Opens a dialog at its beginning. No button in it is marked: nothing was chosen yet. A field to write in keeps the focus. */
function showDialog(dialog) {
	dialog.tabIndex = -1;
	dialog.showModal();
	if (!document.activeElement?.matches("input:not([type=range]), textarea")) dialog.focus({ preventScroll: true });
	dialog.scrollTop = 0;
}

/** What an empty page shows: what it is for, and buttons [words, action, icon] to begin with, the first one the usual way. */
const blankPage = (title, words, actions) =>
	el(
		"div",
		{ className: "blank" },
		el("b", { textContent: title }),
		el("p", { textContent: words }),
		el(
			"div",
			{ className: "bar" },
			...actions.map(([name, onclick, icon], i) => {
				const button = el("button", { className: i ? "" : "on hot", onclick }, name);
				if (icon) button.prepend(createIcon(icon));
				return button;
			}),
		),
	);
