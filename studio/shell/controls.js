// Shared controls: icons, typed numbers, knobs, level meters, menus and the confirm dialog.

const ICON_PATHS = {
	play: "M7 4.5v15l12.5-7.5z",
	pause: "M6 5h4.2v14H6zM13.8 5H18v14h-4.2z",
	stop: "M6 6h12v12H6z",
	rew: "M5 5h2.4v14H5zM20 5v14L8.6 12z",
	rec: "M12 5.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z",
	loop: "*M17 3l3 3-3 3M20 6H8a4 4 0 0 0-4 4v1M7 21l-3-3 3-3M4 18h12a4 4 0 0 0 4-4v-1",
	cut: "*M12 3v18M7 8l-4 4 4 4M17 8l4 4-4 4",
	dup: "*M9 9h11v11H9zM5 15H4V4h11v1",
	del: "*M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
	undo: "*M8 5L4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3",
	plus: "*M12 5v14M5 12h14",
	minus: "*M5 12h14",
	note: "*M9 18V5l10-2v13M9 18a3 3 0 1 1-3-3 3 3 0 0 1 3 3zM19 16a3 3 0 1 1-3-3 3 3 0 0 1 3 3z",
	wave: "*M3 12h1M7 8v8M11 4v16M15 7v10M19 10v4",
	link: "*M10 14a4 4 0 0 0 6 .5l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6-.5l-3 3a4 4 0 0 0 6 6l1-1",
	send: "*M5 12h14M13 6l6 6-6 6",
	x: "*M6 6l12 12M18 6L6 18",
	redo: "*M16 5l4 4-4 4M20 9H10a6 6 0 0 0 0 12h3",
	fit: "*M4 8V4h4M20 8V4h-4M4 16v4h4M20 16v4h-4",
	down: "*M12 4v11M7 11l5 5 5-5M5 20h14",
	up: "*M12 20V9M7 13l5-5 5 5M5 4h14",
	expand: "*M7 9l5-5 5 5M7 15l5 5 5-5",
	mine: "*M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5L21 21M8 11.5v-2M10.5 13V8M13 11.5v-1.5",
	fork: "*M8 3v5a4 4 0 0 0 8 0V3M12 12v9",
	folder: "*M3 6h6l2 2h10v11H3z",
	ear: "*M7 10a5 5 0 0 1 10 0c0 4-4 4-4 8a3 3 0 0 1-5 2M10 10a2 2 0 0 1 4 0",
	cube: "*M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5",
	mic: "*M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM6 11a6 6 0 0 0 12 0M12 17v4",
	metro: "*M8 21h8L14 4h-4zM12 15l6-8M9 15h6",
	phones: "*M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v6H5a1 1 0 0 1-1-1zM20 14h-3v6h2a1 1 0 0 0 1-1z",
	chord: "*M5 19V9M10 19V5M15 19v-8M20 19V7M3 19h19",
	home: "*M4 11l8-7 8 7v9h-5v-6H9v6H4z",
	wand: "*M5 19L16 8M14 4l.8 1.8L16.6 6.6 14.8 7.4 14 9.2 13.2 7.4 11.4 6.6 13.2 5.8zM19 11l.6 1.4 1.4.6-1.4.6L19 15l-.6-1.4L17 13l1.4-.6zM6 5l.6 1.4L8 7l-1.4.6L6 9l-.6-1.4L4 7l1.4-.6z",
	cast: "*M12 12v8M8.5 15.5a5 5 0 1 1 7 0M5.5 18.5a9 9 0 1 1 13 0",
	film: "*M3 5h18v14H3zM7 5v14M17 5v14M3 9.5h4M3 14.5h4M17 9.5h4M17 14.5h4",
	sliders: "*M5 4v9M5 17v3M12 4v3M12 11v9M19 4v10M19 18v2M3 15h4M10 9h4M17 16h4",
	queue: "*M4 6h11M4 11h11M4 16h6M17 13v7M13.5 16.5h7",
	full: "*M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5",
	flag: "*M6 21V4M6 4h12l-3 4.5L18 13H6",
	keys: "*M3 5h18v14H3zM9 5v8M15 5v8M7.5 5v8h3V5M13.5 5v8h3V5M9 13v6M15 13v6",
	check: "*M5 12.5l4.5 4.5L19 7.5",
	prev: "*M15 5l-7 7 7 7",
	next: "*M9 5l7 7-7 7",
	star: "M12 3.2l2.7 5.6 6.1.8-4.5 4.3 1.1 6.100L12 17l-5.4 3 1.1-6.1-4.5-4.3 6.1-.8z",
	heart: "*M12 20S4 15 4 9.300A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 8 2.300C20 15 12 20 12 20z",
	hearted: "M12 20S4 15 4 9.300A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 8 2.300C20 15 12 20 12 20z",
	level: "*M4 20V13M9 20V8M14 20v-9M19 20V5M3 4h18",
	columns: "*M4 5h16v14H4zM10 5v14M15 5v14",
	find: "*M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5L21 21",
	more: "*M5 12h.01M12 12h.01M19 12h.01",
	help: "*M9 9a3 3 0 1 1 4.5 2.6c-1 .6-1.5 1.2-1.5 2.4M12 18h.01",
	pen: "*M4 20l1-4L16 5l3 3L8 19zM14 7l3 3",
	speaker: "*M6 3h12v18H6zM12 7.500h.01M12 11.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z",
	harp: "*M3 8h18v8H3zM7 11v2M10.500 11v2M14 11v2M17.500 11v2",
	plug: "*M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4",
	band: "*M16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20v-1a4 4 0 0 1 4-4h2a4 4 0 0 1 4 4v1M14 15h3a4 4 0 0 1 4 4v1",
	spark: "*M13 2L4 14h7l-1 8 10-12h-7z",
	video: "*M3 6.5A2.5 2.5 0 0 1 5.5 4h13A2.5 2.5 0 0 1 21 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5zM10 9l5.5 3-5.5 3z",
};

function createIcon(name) {
	const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
	const node = document.createElementNS(svg.namespaceURI, "path");
	const path = ICON_PATHS[name];
	svg.setAttribute("viewBox", "0 0 24 24");
	svg.setAttribute("aria-hidden", "true");
	if (path[0] === "*") svg.setAttribute("class", "s");
	node.setAttribute("d", path.replace("*", ""));
	svg.append(node);
	return svg;
}

document.querySelectorAll("[data-ic]").forEach((button) => button.prepend(createIcon(button.dataset.ic)));

const setButtonIcon = (button, name, label) => {
	if (button.face !== name) {
		button.face = name;
		button.replaceChildren(createIcon(name));
	}
	button.ariaLabel = label;
};

const INPUT_VALUE = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
const signed = (value) => (value > 0 ? "+" + value : String(value));
const percent = (value) => Math.round(value * 100) + "%";

// Parses what a person typed as the number they mean: "−6", "1.2k", "L 30", "LP 40%".
const parseNumber = (text) => {
	text = String(text)
		.trim()
		.replace(/[−–ー]/g, "-")
		.replace(/[０-９．]/g, (digit) => String.fromCharCode(digit.charCodeAt(0) - 65248))
		.replace(/,/g, "");
	if (/^-?(∞|inf)/i.test(text)) return -Infinity;
	const match = text.match(/-?\d*\.?\d+/);
	if (!match) return /^(off|c$|元|orig)/i.test(text) ? 0 : NaN;
	let value = +match[0];
	if (/\d\s*k/i.test(text)) value *= 1000;
	return /^(l|lp)\s*\d/i.test(text) ? -Math.abs(value) : value;
};

// Finds the range input's value whose displayed text is closest to the typed number.
function parseKnobInput(x, fmt, text) {
	const min = +x.min;
	const max = +x.max;
	const stepSize = +x.step || 0.01;
	const value = parseNumber(text);
	if (Number.isNaN(value)) return null;
	if (value === -Infinity) return min;
	if (x.raw) return clamp(value, min, max);
	let best = null;
	let smallestGap = Infinity;
	for (let i = 0, n = Math.round((max - min) / stepSize); i <= n; i++) {
		const candidate = min + i * stepSize;
		const gap = Math.abs(parseNumber(fmt(+candidate.toFixed(5))) - value);
		if (gap < smallestGap) {
			smallestGap = gap;
			best = candidate;
		}
	}
	return best;
}

/** A field in the place of `at` to type a number in, or a name (`more`: how the field differs then). Escape leaves things as they were. */
function openNumberInput(at, text, ok, { width: wide = 74, left = null, ...more } = {}) {
	const rect = at.getBoundingClientRect();
	const i = el("input", { type: "text", className: "typein", value: text, ariaLabel: "数値を入力", ...more });
	let done = false;
	const width = Math.max(wide, rect.width + 12);
	const end = (keep) => {
		if (done) return;
		done = true;
		const value = i.value;
		i.remove();
		if (keep && value !== text) ok(value);
	};
	Object.assign(i.style, {
		left: clamp(left ?? rect.left + rect.width / 2 - width / 2, 2, innerWidth - width - 2) + "px",
		top: clamp(rect.top + rect.height / 2 - 14, 2, innerHeight - 30) + "px",
		width: width + "px",
	});
	i.onkeydown = (event) => {
		event.stopPropagation();
		if (isConverting(event)) return;
		if (event.key === "Enter") end(true);
		else if (event.key === "Escape") end(false);
	};
	i.onblur = () => end(true);
	(at.closest("dialog") || document.body).append(i);
	i.focus();
	i.select();
}

// Wraps a range input in a dial. The input stays the control, so its handlers, keys and label keep working.
function createKnob(x, label, fmt, mid) {
	const val = el("b");
	const dial = el("div", { className: "dial" }, x);
	const box = el("div", { className: "knob" }, dial, el("span", {}, el("i", { textContent: label }), val));
	const min = +x.min;
	const max = +x.max;
	const two = mid != null && mid > min && mid < max;
	let drag = null;
	// The default points to twelve o'clock even when the range is asymmetric (EQ: -26 to +6 dB).
	const logarithmic = x.log && min > 0;
	const toQ = (value) =>
		logarithmic
			? Math.log(value / min) / Math.log(max / min)
			: two
				? value < mid
					? (value - min) / (mid - min) / 2
					: 0.5 + (value - mid) / (max - mid) / 2
				: (value - min) / (max - min);
	const toV = (position) =>
		logarithmic
			? min * (max / min) ** position
			: two
				? position < 0.5
					? min + position * 2 * (mid - min)
					: mid + (position - 0.5) * 2 * (max - mid)
				: min + position * (max - min);
	const paint = () => {
		const value = toQ(+INPUT_VALUE.get.call(x));
		const middle = mid == null ? 0 : toQ(mid);
		box.style.setProperty("--v", value);
		box.style.setProperty("--lo", Math.min(value, middle));
		box.style.setProperty("--hi", Math.max(value, middle));
		val.textContent = x.ariaValueText = fmt(+INPUT_VALUE.get.call(x));
	};
	Object.defineProperty(x, "value", {
		configurable: true,
		get() {
			return INPUT_VALUE.get.call(x);
		},
		set(value) {
			INPUT_VALUE.set.call(x, value);
			paint();
		},
	});
	x.addEventListener("input", paint);
	dial.onpointerdown = (event) => {
		if (event.button || x.disabled) return;
		event.preventDefault();
		x.focus({ focusVisible: false });
		dial.setPointerCapture(event.pointerId);
		drag = { x: event.clientX, y: event.clientY, q: toQ(+x.value), moved: false };
		box.classList.add("live");
	};
	dial.onpointermove = (event) => {
		if (!drag) return;
		drag.q = clamp(
			drag.q + ((drag.y - event.clientY + (event.clientX - drag.x) * 0.6) / 150) * (event.shiftKey ? 0.1 : 1),
			0,
			1,
		);
		drag.x = event.clientX;
		drag.y = event.clientY;
		drag.moved = true;
		x.value = two && Math.abs(drag.q - 0.5) < 0.02 ? mid : toV(drag.q);
		x.dispatchEvent(new Event("input"));
	};
	dial.onpointerup = dial.onpointercancel = () => {
		if (drag?.moved) x.dispatchEvent(new Event("change"));
		drag = null;
		box.classList.remove("live");
	};
	dial.ondblclick = () => x.dispatchEvent(new Event("dblclick"));
	const put = (value) => {
		x.value = value;
		x.dispatchEvent(new Event("input"));
		x.dispatchEvent(new Event("change"));
	};
	const ask = () => {
		if (!x.disabled)
			openNumberInput(box, x.raw ? String(+(+x.value).toFixed(4)) : fmt(+x.value), (text) => {
				const value = parseKnobInput(x, fmt, text);
				if (value != null) put(value);
			});
	};
	dial.title = "上下にドラッグ。Shift で10倍細かく。ダブルクリックで初期値。名前を押すか右クリックで数値入力";
	box.lastChild.onclick = ask;
	box.oncontextmenu = (event) => {
		event.preventDefault();
		ask();
	};
	x.onkeydown = (event) => {
		if (event.key === "Enter") {
			event.preventDefault();
			event.stopPropagation();
			ask();
		}
	};
	let roll = 0;
	dial.addEventListener(
		"wheel",
		(event) => {
			if (document.activeElement !== x || x.disabled) return;
			event.preventDefault();
			roll -= event.deltaY || event.deltaX;
			if (Math.abs(roll) < 24) return;
			const stepSize = +x.step || 0.01;
			const position = toQ(+x.value) + Math.sign(roll) * 0.01;
			const value = toV(clamp(position, 0, 1));
			const one = +x.value + Math.sign(roll) * stepSize;
			roll = 0;
			put(clamp(event.shiftKey || Math.abs(value - x.value) < stepSize ? one : value, min, max));
		},
		{ passive: false },
	);
	box.onpointerenter = (event) => {
		if (event.pointerType === "mouse") box.classList.add("live");
	};
	box.onpointerleave = () => {
		if (!drag) box.classList.remove("live");
	};
	x.onfocus = () => {
		if (x.matches(":focus-visible")) box.classList.add("live");
	};
	x.onblur = () => box.classList.remove("live");
	paint();
	return box;
}

// LED meter, -48 to 0 dB, with a fast rise and slow fall.
// Quantized to the LEDs, so it repaints only when another one lights.
function setMeter(lamp, level) {
	const held = Math.max(level, (lamp.m || 0) * 0.9);
	lamp.m = held < 0.003 ? 0 : held;
	if (lamp.m) needsRedraw = true;
	const lit = held < 0.004 ? 0 : Math.round(clamp(1 + (20 * Math.log10(held)) / 48, 0, 1) * 34);
	if (lamp.n === lit) return;
	lamp.n = lit;
	lamp.style.clipPath = `inset(${100 - (lit / 34) * 100}% 0 0 0)`;
}

const roundedRect = (pen, x, y, width, height, radius) => {
	pen.beginPath();
	pen.roundRect(
		x,
		y,
		Math.max(0.5, width),
		Math.max(0.5, height),
		Math.max(0, Math.min(radius, width / 2, height / 2)),
	);
};

/** Draws a part of the page anew and leaves the focus where it was: on the control of that name, else on the one in its place. */
function redrawKeepingFocus(box, draw) {
	const held = box.contains(document.activeElement) ? document.activeElement : null;
	if (!held) return draw();
	const nameOf = (control) => `${control.tagName} ${control.ariaLabel || control.textContent}`;
	const controls = () => [...box.querySelectorAll("button, input, select, textarea")];
	const alike = () => controls().filter((control) => nameOf(control) === nameOf(held));
	const [place, turn] = [controls().indexOf(held), alike().indexOf(held)];
	draw();
	if (held.isConnected) return;
	const inPlace = controls()[place];
	(alike()[turn] ?? (inPlace?.tagName === held.tagName ? inPlace : null))?.focus({ preventScroll: true });
}

/** Puts `text` on the clipboard. The frame may not use `navigator.clipboard`; the older way works while a press is handled. */
function copyText(text) {
	const field = el("textarea", { value: text, readOnly: true, ariaHidden: "true", style: "position:fixed;opacity:0" });
	const before = document.activeElement;
	// What lies outside an open dialog can't be selected.
	(before?.closest("dialog") ?? document.body).append(field);
	field.select();
	const done = document.execCommand("copy");
	field.remove();
	before?.focus({ preventScroll: true });
	if (!done) throw new Error("the clipboard did not take it");
}

// Asks within the page: the browser's own confirm() would block the script, and the audio with it.
function confirmDialog(text, yes, field) {
	const dialog = $("sure");
	$("sureT").textContent = text;
	$("sureY").textContent = yes;
	$("sureF").hidden = field == null;
	$("sureF").value = field ?? "";
	dialog.returnValue = "";
	dialog.showModal();
	if (field != null) $("sureF").select();
	return new Promise((ok) => {
		dialog.onclose = () => ok(dialog.returnValue === "yes" ? (field != null ? $("sureF").value : true) : false);
	});
}

$("sureY").onclick = () => $("sure").close("yes");
$("sureN").onclick = () => $("sure").close();

$("sureF").onkeydown = (event) => {
	if (event.key === "Enter" && !isConverting(event)) {
		event.preventDefault();
		$("sure").close("yes");
	}
};

const closeMenu = (menu) => {
	menu.classList.remove("open");
	menu.querySelector(".mnb").ariaExpanded = "false";
};

// A button that opens a menu.
document.querySelectorAll("[data-menu]").forEach((menu) => {
	const opener = menu.querySelector(".mnb");
	const popover = menu.querySelector(".mnp");
	const set = (on) => {
		menu.classList.toggle("open", on);
		opener.ariaExpanded = String(on);
		if (on) {
			for (const openMenu of document.querySelectorAll(".mnu.open")) if (openMenu !== menu) closeMenu(openMenu);
			popover.style.translate = "";
			const rect = popover.getBoundingClientRect();
			const shift = rect.left < 6 ? 6 - rect.left : rect.right > innerWidth - 6 ? innerWidth - 6 - rect.right : 0;
			if (shift) popover.style.translate = shift + "px 0";
		}
	};
	opener.ariaHasPopup = "true";
	opener.ariaExpanded = "false";
	opener.onclick = () => set(!menu.classList.contains("open"));
	popover.addEventListener("click", (event) => {
		if (event.target.closest("button")) set(false);
	});
	menu.addEventListener("keydown", (event) => {
		if (event.key === "Escape" && menu.classList.contains("open")) {
			event.stopPropagation();
			set(false);
			opener.focus();
		}
	});
});

addEventListener(
	"pointerdown",
	(event) => {
		for (const menu of document.querySelectorAll(".mnu.open")) if (!menu.contains(event.target)) closeMenu(menu);
	},
	true,
);
