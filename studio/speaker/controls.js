// The designer's controls: sliders one can also type into, choices, switches. Each tells `speaker.live` how to show the
// design again, so that a moving slider updates all others without building them anew.

const spkLive = (update) => {
	speaker.live.push(update);
	update();
};
/** A text that follows the design. */
const spkText = (tag, className, text) => {
	const element = el(tag, { className });
	spkLive(() => {
		const now = text();
		if (element.textContent !== now) element.textContent = now;
	});
	return element;
};
const spkNote = (text) =>
	typeof text === "function" ? spkText("p", "spknote", text) : el("p", { className: "spknote", textContent: text });

/**
 * A slider over `min` to `max` (evenly to the ear with `log`), with its value as a button to type a number. `get` and `put`
 * read and write it on a design; `marks` are values to press.
 */
function spkSlider({
	key,
	label,
	hint,
	min,
	max,
	log = false,
	digits = 3,
	format,
	get,
	put,
	marks = [],
	color,
	again = false,
}) {
	const STEPS = 1000;
	const toPlace = (value) => (log ? Math.log(value / min) / Math.log(max / min) : (value - min) / (max - min));
	const toValue = (place) => +(log ? min * (max / min) ** place : min + place * (max - min)).toPrecision(digits);
	const range = el("input", { type: "range", min: 0, max: STEPS, step: 1, ariaLabel: label });
	const value = el("button", { className: "spkv", title: "押して数値を入力" });
	const box = el(
		"div",
		{ className: "spksl" },
		el("span", { className: "spkl", textContent: label, title: hint ?? "" }),
		value,
		range,
	);
	if (color) box.style.setProperty("--c", color);
	range.dataset.spk = key;
	value.dataset.spk = `${key}=`;
	const show = () => {
		const now = get(speaker.design);
		const place = clamp(toPlace(clamp(now, min, max)), 0, 1);
		range.value = Math.round(place * STEPS);
		range.style.setProperty("--p", `${place * 100}%`);
		value.textContent = range.ariaValueText = format(now);
		value.ariaLabel = `${label} ${format(now)}`;
	};
	const change = (next) => (design) => put(design, clamp(next, min, max));
	range.oninput = () => {
		speaker.sliding = true;
		tryDesign(change(toValue(range.value / STEPS)));
	};
	range.onchange = () => {
		speaker.sliding = false;
		setDesign(null, again);
	};
	// Let go where it was taken, it sends no `change`.
	range.onpointerup = range.onpointercancel = () =>
		setTimeout(() => {
			if (speaker.sliding) range.onchange();
		});
	value.onclick = () =>
		openNumberInput(value, String(+get(speaker.design).toPrecision(4)), (text) => {
			const typed = parseNumber(text);
			if (Number.isFinite(typed)) setDesign(change(typed), again);
		});
	spkLive(show);
	if (marks.length)
		box.append(
			el(
				"div",
				{ className: "spkmarks" },
				...marks.map(([name, at, title]) =>
					el("button", {
						textContent: name,
						title: title ?? "",
						onclick: () => setDesign(change(typeof at === "function" ? at() : at), again),
					}),
				),
			),
		);
	return box;
}

/** Choices side by side: [[value, name, title]]. */
function spkChoice({ key, label, options, get, put, again = true }) {
	const buttons = options.map(([value, name, title]) => {
		const button = el("button", {
			textContent: name,
			title: title ?? "",
			onclick: () => setDesign((design) => put(design, value), again),
		});
		button.dataset.spk = `${key}:${value}`;
		return button;
	});
	spkLive(() => {
		for (const [i, [value]] of options.entries()) setPressed(buttons[i], get(speaker.design) === value);
	});
	const seg = el("div", { className: "seg full", role: "group", ariaLabel: label }, ...buttons);
	return el("div", { className: "spkch" }, el("span", { className: "spkl", textContent: label }), seg);
}
/** One of many, in a menu. */
function spkSelect({ key, label, options, get, put, again = true }) {
	const select = el(
		"select",
		{ ariaLabel: label },
		...options.map(([value, name]) => el("option", { value, textContent: name })),
	);
	select.dataset.spk = key;
	select.onchange = () => setDesign((design) => put(design, select.value), again);
	spkLive(() => {
		select.value = get(speaker.design);
	});
	return el("label", { className: "spkch" }, el("span", { className: "spkl", textContent: label }), select);
}
/** On or off, with a sentence on what it does. */
function spkSwitch({ key, label, hint, get, put, again = true }) {
	const button = el(
		"button",
		{ className: "spksw", role: "switch" },
		el("i"),
		el("span", {}, el("b", { textContent: label }), ...(hint ? [el("small", { textContent: hint })] : [])),
	);
	button.dataset.spk = key;
	button.onclick = () => setDesign((design) => put(design, !get(design)), again);
	spkLive(() => {
		button.classList.toggle("on", !!get(speaker.design));
		button.ariaChecked = String(!!get(speaker.design));
	});
	return button;
}
const spkGroup = (title, ...parts) =>
	el(
		"section",
		{ className: "spkgr" },
		...(title ? [el("h3", { textContent: title })] : []),
		...parts.filter(Boolean),
	);
/** More that few need, folded away; it stays as it was left. */
function spkFold(key, title, ...parts) {
	const fold = el(
		"details",
		{ className: "spkfold", open: !!speaker.folds[key] },
		el("summary", { textContent: title }),
		...parts.filter(Boolean),
	);
	fold.ontoggle = () => {
		speaker.folds = { ...speaker.folds, [key]: fold.open };
	};
	return fold;
}
/** A few numbers to count up and down. */
function spkCount({ key, label, min, max, get, put, format = String }) {
	const less = el("button", {
		textContent: "−",
		ariaLabel: `${label} を減らす`,
		onclick: () => setDesign((design) => put(design, get(design) - 1)),
	});
	const more = el("button", {
		textContent: "＋",
		ariaLabel: `${label} を増やす`,
		onclick: () => setDesign((design) => put(design, get(design) + 1)),
	});
	less.dataset.spk = `${key}-`;
	more.dataset.spk = `${key}+`;
	const now = el("output");
	spkLive(() => {
		const value = get(speaker.design);
		now.textContent = format(value);
		less.disabled = value <= min;
		more.disabled = value >= max;
	});
	return el(
		"div",
		{ className: "spkcn" },
		el("span", { className: "spkl", textContent: label }),
		el("div", { className: "seg" }, less, now, more),
	);
}
