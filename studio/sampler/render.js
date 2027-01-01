// Renders the sampler page: pads, steps, knobs and modes.

const padButtons = Array.from({ length: 16 }, (_, i) => {
	const button = el("button", { className: "pad" }, el("small", { textContent: i + 1 }), el("span"));
	bindPress(
		button,
		() => strikePad(i),
		() => liftPad(i),
	);
	$("pads").append(button);
	return button;
});

const NEXT_STEP_LEVEL = { ".": "X", x: "X", X: "o", o: "2", 2: "3", 3: "4", 4: "?", "?": "x" };

const stepButtons = Array.from({ length: 16 }, (_, i) => {
	const button = el("button", {
		textContent: i + 1,
		title: "押すと置く / 消す。Shift+クリックか右クリックで 強 → 弱 → 2連 → 3連 → 4連 → 半分の確率",
	});
	const put = (level) => {
		const stepIndex = samplerState.page * 16 + i;
		const marks = sequenceOf(samplerState.sel).split("");
		marks[stepIndex] = level(marks[stepIndex]);
		commit({ [sequenceKey(samplerState.sel)]: marks.join("") });
	};
	button.onclick = (event) => put((mark) => (event.shiftKey ? NEXT_STEP_LEVEL[mark] : mark === "." ? "x" : "."));
	button.oncontextmenu = (event) => {
		event.preventDefault();
		put((mark) => NEXT_STEP_LEVEL[mark]);
	};
	button.style.setProperty("--s", ["#e8503a", "#f08a30", "#f0cf4a", "#eeeade"][i >> 2]);
	$("steps").append(button);
	return button;
});

const padKnobs = {};

for (const [key, label, min, max, stepSize, def] of [
	["pitch", "ピッチ", -24, 24, 0.01, 0],
	["vol", "音量", 0, 1, 0.01, 0.8],
	["start", "開始", 0, 0.99, 0.001, 0],
	["end", "終了", 0.01, 1, 0.001, 1],
	["cut", "音色", 0, 1, 0.01, 1],
	["dec", "減衰", 0.05, 1, 0.01, 1],
]) {
	const x = el("input", { type: "range", min, max, step: stepSize, value: def, ariaLabel: "パッドの" + label });
	x.onchange = () => {
		if (!padAt(samplerState.sel)) return;
		const isEdge = key === "start" || key === "end";
		const value = isEdge ? padEdgeWithin(padAt(samplerState.sel), key, +x.value) : +x.value;
		updatePad(samplerState.sel, { [key]: value });
	};
	x.ondblclick = () => padAt(samplerState.sel) && updatePad(samplerState.sel, { [key]: def });
	padKnobs[key] = { x, def };
	const dial = createKnob(
		x,
		label,
		key === "pitch"
			? signed
			: key === "cut"
				? (value) => (value >= 0.995 ? "OFF" : Math.round(120 * 150 ** value) + " Hz")
				: percent,
		key === "pitch" ? 0 : key === "end" || key === "cut" || key === "dec" ? 1 : null,
	);
	dial.style.setProperty("--k", "50px");
	$("knobs").append(dial);
}

const padModeButtons = [
	["one", "ワンショット"],
	["gate", "押す間"],
	["loop", "ループ"],
	["rev", "逆再生"],
	["mute", "ミュート"],
].map(([mode, label]) => {
	const button = el("button", {
		textContent: label,
		onclick: () => {
			const pad = padAt(samplerState.sel);
			if (pad)
				updatePad(samplerState.sel, mode === "rev" || mode === "mute" ? { [mode]: !pad[mode] } : { mode: mode });
		},
	});
	button.k = mode;
	$("pMode").append(button);
	return button;
});

for (const edge of ["start", "end"])
	padKnobs[edge].x.addEventListener("input", () => {
		samplerState.cut = { ...(samplerState.cut || {}), [edge]: +padKnobs[edge].x.value };
		needsRedraw = true;
	});

for (const [key, label, min] of [
	["flt", "フィルター", -1],
	["echo", "ディレイ", 0],
	["lofi", "ローファイ", 0],
	["rev", "リバーブ", 0],
]) {
	const x = el("input", { type: "range", min, max: 1, step: 0.01, value: 0, ariaLabel: label });
	x.oninput = () => {
		samplerState.fx[key] = +x.value;
		applySamplerFx();
	};
	x.ondblclick = () => {
		x.value = 0;
		x.oninput();
	};
	const dial = createKnob(
		x,
		label,
		key === "flt" ? (value) => (value ? (value < 0 ? "LP " : "HP ") + percent(Math.abs(value)) : "OFF") : percent,
		0,
	);
	dial.style.setProperty("--k", "50px");
	$("fx").append(dial);
}

function renderSampler() {
	needsRedraw = true;
	if (currentPage !== "pads") return;
	const pad = padAt(samplerState.sel);
	const err = pad && builtSources.get(sourceKey(pad.src))?.err;
	$("lName").textContent =
		`${"AB"[samplerState.sel >> 4]}${(samplerState.sel % 16) + 1} ${pad ? pad.name : "空のパッド"}`;
	$("lInfo").textContent = err || (samplerState.playing ? "PLAY" : samplerState.rec ? "REC" : "");
	padButtons.forEach((button, i) => {
		const padIndex = samplerState.bank * 16 + i;
		const pad = padAt(padIndex);
		button.lastChild.textContent = pad ? pad.name : "";
		if (pad) button.style.setProperty("--pc", padColor(pad));
		else button.style.removeProperty("--pc");
		button.classList.toggle("empty", !pad);
		button.classList.toggle("off", !!pad?.mute);
		button.classList.toggle("sel", padIndex === samplerState.sel);
		button.ariaLabel = `パッド${i + 1} ${pad ? pad.name : "空"}`;
	});
	// An edge of the sound that is in hand stays there: the pad is struck to hear it meanwhile, which draws all this anew.
	if (!samplerState.drag) samplerState.cut = null;
	for (const key in padKnobs) {
		const value = pad ? (samplerState.cut?.[key] ?? pad[key] ?? padKnobs[key].def) : padKnobs[key].def;
		padKnobs[key].x.disabled = !pad;
		padKnobs[key].x.value = value;
	}
	$("lPar").replaceChildren(
		...(pad
			? [
					`PITCH ${signed(pad.pitch || 0)}`,
					`VOL ${Math.round((pad.vol ?? 0.8) * 100)}`,
					{ one: "ONE SHOT", gate: "GATE", loop: "LOOP" }[pad.mode || "one"] + (pad.rev ? " ◀" : ""),
					`${((builtSources.get(sourceKey(pad.src))?.r?.buffer.duration || 0) * ((pad.end ?? 1) - (pad.start ?? 0))).toFixed(2)} s`,
				]
			: ["叩いて選び、音を取り込みます"]
		).map((label) => el("span", { textContent: label })),
	);
	padModeButtons.forEach((button) => {
		button.disabled = !pad;
		setPressed(
			button,
			pad && (button.k === "rev" || button.k === "mute" ? pad[button.k] : (pad.mode || "one") === button.k),
		);
	});
	setPressed($("bankA"), !samplerState.bank);
	setPressed($("bankB"), samplerState.bank);
	setButtonIcon($("sPlay"), samplerState.playing ? "stop" : "play", samplerState.playing ? "停止" : "パターン再生");
	$("sSw").textContent = (+project.swing || 0) + "%";
	setPressed($("sPlay"), samplerState.playing);
	setPressed($("sRec"), samplerState.rec);
	setPressed($("sSync"), samplerState.sync);
	$("sLen").value = patternBars();
	$("sSwing").value = +project.swing || 0;
	$("sBpm").textContent = Math.round(samplerTempo()) + " BPM";
	if (samplerState.page >= patternBars()) samplerState.page = 0;
	$("sPages").replaceChildren(
		...(patternBars() > 1
			? Array.from({ length: patternBars() }, (_, i) => {
					const button = el("button", {
						textContent: i + 1,
						ariaLabel: `${i + 1}小節目を編集`,
						onclick: () => {
							samplerState.page = i;
							renderSampler();
						},
					});
					setPressed(button, i === samplerState.page);
					return button;
				})
			: []),
	);
	const stepText = sequenceOf(samplerState.sel);
	stepButtons.forEach((button, i) => {
		const mark = stepText[samplerState.page * 16 + i];
		const x = mark !== ".";
		button.classList.toggle("x", x);
		button.classList.toggle("hard", mark === "X");
		button.classList.toggle("soft", mark === "o");
		button.dataset.r = STEP_REPEATS[mark] ? "×" + mark : mark === "?" ? "?" : "";
		button.setAttribute("aria-pressed", x);
	});
	$("sSlots").replaceChildren(
		...["A", "B", "C", "D"].map((slotName, i) => {
			const full = Array.from({ length: 32 }, (_, key) => sequenceOf(key, i)).some(hasSteps);
			const button = el("button", {
				textContent: slotName,
				title: `パターン ${slotName}${full ? "" : "（空）"}。再生中は次の頭で切り替わります`,
				ariaLabel: "パターン " + slotName,
				onclick: () => {
					const isLater = samplerState.playing && i !== samplerState.slot;
					samplerState.want = isLater ? i : null;
					if (!isLater) samplerState.slot = i;
					renderSampler();
				},
			});
			setPressed(button, i === samplerState.slot);
			button.classList.toggle("wait", samplerState.want === i);
			button.classList.toggle("has", full);
			return button;
		}),
	);
	renderSamplerSongChoices();
	renderPerform();
}

function drawPads() {
	const startedAt = performance.now();
	padButtons.forEach((button, i) => {
		const glow = samplerState.hits[samplerState.bank * 16 + i];
		button.classList.toggle("hit", glow != null && startedAt >= glow && startedAt < glow + 110);
	});
	let cur = -1;
	for (const queued of samplerState.q) if (queued.t <= now() - outputLag()) cur = queued.k;
	stepButtons.forEach((button, i) =>
		button.classList.toggle("now", samplerState.playing && cur === samplerState.page * 16 + i),
	);
	drawPattern(cur);
	const [pen, width, height, pixelRatio] = fitCanvas($("lWave"));
	if (!width) return;
	pen.clearRect(0, 0, width, height);
	const pad = padAt(samplerState.sel);
	if (!pad) return;
	const built = builtSource(pad.src);
	if (!built) return;
	const wave = built.wave.full;
	const startX = (samplerState.cut?.start ?? pad.start ?? 0) * width;
	const endX = (samplerState.cut?.end ?? pad.end ?? 1) * width;
	pen.fillStyle = "#24170a22";
	pen.fillRect(startX, 0, endX - startX, height);
	for (let x = 0; x < width; x += 2 * pixelRatio) {
		let peak = 0;
		for (
			let i = ((x / width) * wave.length) | 0;
			i <= ((x + 2 * pixelRatio) / width) * wave.length && i < wave.length;
			i++
		)
			peak = Math.max(peak, wave[i]);
		peak /= built.max;
		pen.fillStyle = x >= startX && x <= endX ? "#24170a" : "#24170a50";
		pen.fillRect(x, height / 2 - peak * height * 0.46, 1.4 * pixelRatio, Math.max(pixelRatio, peak * height * 0.92));
	}
	pen.fillStyle = "#9c2400";
	for (const [edgeX, direction] of [
		[startX, 1],
		[endX - 2 * pixelRatio, -1],
	]) {
		pen.fillRect(edgeX, 0, 2 * pixelRatio, height);
		pen.fillRect(direction > 0 ? edgeX : edgeX - 5 * pixelRatio, 0, 7 * pixelRatio, 9 * pixelRatio);
	}
}

{
	const canvas = $("lWave");
	const at = (event) => {
		const rect = canvas.getBoundingClientRect();
		return clamp((event.clientX - rect.left) / rect.width, 0, 1);
	};
	/** Lets go of the edge; `save`: at the place it was brought to. Another pad chosen meanwhile leaves both as they were. */
	const letGo = (save) => {
		const { drag, cut } = samplerState;
		samplerState.drag = samplerState.cut = null;
		if (save && drag && cut && drag.pad === samplerState.sel)
			updatePad(drag.pad, { start: +cut.start.toFixed(4), end: +cut.end.toFixed(4) });
		else renderSampler();
	};
	const move = (event) => {
		const pad = padAt(samplerState.sel);
		const { edge } = samplerState.drag;
		if (!pad || samplerState.drag.pad !== samplerState.sel) return letGo(false);
		const value = at(event);
		const start = samplerState.cut?.start ?? pad.start ?? 0;
		const end = samplerState.cut?.end ?? pad.end ?? 1;
		samplerState.cut = {
			start: start,
			end: end,
			[edge]: edge === "start" ? Math.min(value, end - 0.01, 0.99) : Math.max(value, start + 0.01),
		};
		padKnobs[edge].x.value = samplerState.cut[edge];
	};
	canvas.onpointerdown = (event) => {
		const pad = padAt(samplerState.sel);
		if (!pad) return;
		const value = at(event);
		const edge = Math.abs(value - (pad.start ?? 0)) <= Math.abs(value - (pad.end ?? 1)) ? "start" : "end";
		samplerState.drag = { edge, pad: samplerState.sel };
		canvas.setPointerCapture(event.pointerId);
		move(event);
	};
	canvas.onpointermove = (event) => samplerState.drag && move(event);
	canvas.onpointerup = () => samplerState.drag && letGo(true);
	canvas.onpointercancel = () => letGo(false);
}
