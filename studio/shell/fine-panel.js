// The fine settings panel: every value of a page as a number with its unit. It does not block the page, and changes are heard
// while dragging.

const formatHz = (value) =>
	value >= 1000 ? (value / 1000).toFixed(value >= 10000 ? 1 : 2) + " kHz" : Math.round(value) + " Hz";
const formatMs = (value) => (value < 10 ? +(+value).toFixed(1) : Math.round(value)) + " ms";
const formatDb = (value) => signed(+(+value).toFixed(1)) + " dB";
const roundFine = (value) => +(+value).toFixed(4);
const finePanel = { knobs: [], tick: null, ok: null, end: null, key: "", frame: 0 };

// A knob with its value below. `get` reads the stored value, `live` applies it while dragging, `set` stores it.
function fineKnob({
	l: label,
	min,
	max,
	st: stepSize = 0.01,
	def,
	f: format = String,
	get,
	set,
	live,
	log = false,
	mid = null,
	raw = true,
}) {
	const input = el("input", { type: "range", min, max, step: stepSize, ariaLabel: label });
	input.log = log;
	input.raw = raw;
	let busy = false;
	input.oninput = () => {
		busy = true;
		live?.(roundFine(input.value));
	};
	input.onchange = () => {
		busy = false;
		set(roundFine(input.value));
	};
	input.ondblclick = () => {
		input.value = def;
		set(def);
	};
	const dial = createKnob(input, label, format, mid);
	dial.classList.add("full2");
	input.value = get();
	finePanel.knobs.push(() => {
		const value = get();
		if (!busy && Math.abs(+input.value - value) > stepSize * 0.51) input.value = value;
	});
	return dial;
}

// A value shown as a button that opens a number input, for ranges too wide for a knob.
function fineNumber({ l: label, f: format, get, set }) {
	const button = el("button", {
		className: "num",
		ariaLabel: label,
		onclick: () =>
			openNumberInput(button, String(roundFine(get())), (text) => {
				const value = parseNumber(text);
				if (Number.isFinite(value)) set(value);
			}),
	});
	const row = el("label", { className: "fv" }, el("span", { className: "lb", textContent: label }), button);
	const refresh = () => {
		const text = format(get());
		if (button.textContent !== text) button.textContent = text;
	};
	refresh();
	finePanel.knobs.push(refresh);
	return row;
}

function fineSelect({ l: label, opts, get, set }) {
	const select = el(
		"select",
		{
			ariaLabel: label,
			onchange: () => {
				set(select.value);
			},
		},
		...opts.map(([value, text]) => el("option", { value: value, textContent: text })),
	);
	select.value = get();
	finePanel.knobs.push(() => {
		if (document.activeElement !== select) select.value = get();
	});
	return el("label", { className: "fv" }, el("span", { className: "lb", textContent: label }), select);
}

const fineGroup = (name, ...children) =>
	el("section", {}, el("h3", { textContent: name }), el("div", { className: "fk" }, ...children));

function openFinePanel(key, title, make, { tick, ok, end, reset } = {}) {
	closeFinePanel();
	const box = $("fine");
	Object.assign(finePanel, { key, tick, ok, end, knobs: [] });
	const parts = make();
	$("fineT").textContent = title;
	$("fineR").hidden = !reset;
	$("fineR").onclick = reset || null;
	$("fineC").replaceChildren(...parts);
	$("fineN").hidden = !$("fineC").querySelector(".dial");
	box.hidden = false;
	$("fineC").scrollTop = 0;
	setPressed($("fineB"), true);
	// One round of refreshing, also when the panel was closed and opened within a frame: the round before would go on.
	cancelAnimationFrame(finePanel.frame);
	finePanel.frame = requestAnimationFrame(tickFinePanel);
}

function closeFinePanel() {
	if ($("fine").hidden) return;
	$("fine").hidden = true;
	finePanel.end?.();
	finePanel.end = finePanel.tick = finePanel.ok = null;
	finePanel.knobs = [];
	setPressed($("fineB"), false);
}

function tickFinePanel() {
	if ($("fine").hidden) return;
	if (finePanel.ok && !finePanel.ok()) {
		closeFinePanel();
		return;
	}
	for (const refresh of finePanel.knobs) refresh();
	finePanel.tick?.();
	finePanel.frame = requestAnimationFrame(tickFinePanel);
}

$("fineX").onclick = closeFinePanel;

$("fine").addEventListener("keydown", (event) => {
	if (event.key === "Escape") {
		event.stopPropagation();
		closeFinePanel();
		$("fineB").focus();
	}
});

{
	const header = $("fineH");
	let drag = null;
	header.onpointerdown = (event) => {
		if (event.target.closest("button") || innerWidth < 560) return;
		const rect = $("fine").getBoundingClientRect();
		drag = { x: event.clientX - rect.left, y: event.clientY - rect.top };
		header.setPointerCapture(event.pointerId);
	};
	header.onpointermove = (event) => {
		if (!drag) return;
		const panel = $("fine");
		const rect = panel.getBoundingClientRect();
		panel.style.left = clamp(event.clientX - drag.x, 0, innerWidth - rect.width) + "px";
		panel.style.top = clamp(event.clientY - drag.y, 0, innerHeight - 60) + "px";
		panel.style.right = panel.style.bottom = "auto";
	};
	header.onpointerup = header.onpointercancel = () => {
		drag = null;
	};
}

addEventListener("resize", () => {
	const style = $("fine").style;
	style.left = style.top = style.right = style.bottom = "";
});
