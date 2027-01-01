// The visuals' controls over the picture: scenes, looks, colors and what they do by themselves; and the cover's colors.

async function updateCoverColors(song = deckOnAir()?.track) {
	if (!visualState.gl || !song || visualState.artOf === song.id) return;
	Object.assign(visualState, { artOf: song.id, art: null, artPal: null });
	if (!song.file) return;
	try {
		const x = listedTags(new Uint8Array(await song.file.arrayBuffer()));
		if (!x.art || visualState.artOf !== song.id) return;
		const im = await createImageBitmap(new Blob([x.art.bytes], { type: x.art.type }), {
			resizeWidth: 512,
			resizeHeight: 512,
		});
		// The next song may have come on meanwhile.
		if (visualState.artOf !== song.id) return;
		useCoverPicture(im);
		visualState.artPal = coverColors(im);
		renderVisualControls();
	} catch {}
}

/** Puts a cover on the record's label. */
function useCoverPicture(picture) {
	const { gl } = visualState;
	gl.bindTexture(gl.TEXTURE_2D, visualState.coverTable);
	gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
	visualState.art = true;
}

function coverColors(im) {
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = 24;
	const pen = canvas.getContext("2d", { willReadFrequently: true });
	pen.drawImage(im, 0, 0, 24, 24);
	const pixels = pen.getImageData(0, 0, 24, 24).data;
	const colors = [];
	for (let i = 0; i < pixels.length; i += 4) {
		const [red, green, blue] = [pixels[i], pixels[i + 1], pixels[i + 2]];
		const max = Math.max(red, green, blue);
		const min = Math.min(red, green, blue);
		colors.push([(max - min) * (max / 255 + 0.2) + max * 0.15, red, green, blue]);
	}
	colors.sort((a, b) => b[0] - a[0]);
	const out = [];
	for (const [, red, green, blue] of colors) {
		if (out.every((color) => Math.hypot(color[0] - red, color[1] - green, color[2] - blue) > 90))
			out.push([red, green, blue]);
		if (out.length === 3) break;
	}
	while (out.length < 3) out.push(out[0]);
	return out.map((color) => {
		const scale = 255 / Math.max(60, ...color);
		return (
			"#" +
			color
				.map((channel) =>
					Math.min(255, Math.round(channel * Math.min(2.4, scale)))
						.toString(16)
						.padStart(2, "0"),
				)
				.join("")
		);
	});
}

/** Looks to begin with: [name, scene, settings]. */
const BUILT_IN_LOOKS = [
	["ルーツの夜", 0, { pal: "roots", sat: 1.05 }],
	["ネオンの回廊", 1, { pal: "neon", trail: 1.25, bloom: 1.3 }],
	["真夜中のダンス", 10, { pal: "neon", sens: 1.15 }],
	["静かな湖", 3, { pal: "ocean", speed: 0.7, sens: 0.85 }],
];
/** The large knobs, each over one setting: [setting, label, least, most, what it does]. */
const VISUAL_MACROS = [
	["sens", "反応", 1 / 3, 3, "音への反応の大きさ"],
	["speed", "速さ", 0.25, 4, "動きの速さ"],
	["bloom", "光", 0.25, 4, "光のにじみの強さ"],
	["trail", "残像", 0.5, 2, "光の跡の長さ"],
	["sat", "色", 0, 2, "色の濃さ"],
];
const AUTO_BARS = [4, 8, 16, 32];

const keptLooks = () => entriesOf("vlook:").sort((a, b) => (a.at || 0) - (b.at || 0));
const lookOf = (settings) => Object.fromEntries(LOOK_KEYS.map((key) => [key, settings[key]]));

/** Goes over to a look: its scene fades in while its settings take hold. What it doesn't say is as at the beginning. */
function applyLook({ scene, set }) {
	const known = Object.fromEntries(Object.entries(set ?? {}).filter(([key]) => LOOK_KEYS.includes(key)));
	saveVisualSettings({ ...lookOf(VISUAL_DEFAULTS), ...known, scene });
	showScene(scene);
}

const allLooks = () => [...BUILT_IN_LOOKS.map(([name, scene, set]) => ({ name, scene, set })), ...keptLooks()];
let lookAt = -1;
const nextLook = () => {
	const looks = allLooks();
	lookAt = (lookAt + 1) % looks.length;
	applyLook(looks[lookAt]);
	showToast(`見た目「${looks[lookAt].name}」`);
};

async function saveLook() {
	const settings = visualSettings();
	const { scene } = visualState;
	const palette = settings.pal === "art" ? "ジャケットの色" : (PALETTES[settings.pal]?.[0] ?? "");
	const name = await confirmDialog("この見た目の名前", "保存", `${SCENE_NAMES[scene]} ${palette}`.trim());
	if (!name?.trim()) return;
	await commit({
		["vlook:" + createId()]: { name: name.trim().slice(0, 40), at: Date.now(), scene, set: lookOf(settings) },
	});
	renderVisualControls();
}

async function renameLook(look) {
	const name = await confirmDialog("見た目の名前", "変える", look.name);
	if (!name?.trim()) return;
	const { id, ...kept } = look;
	await commit({ ["vlook:" + id]: { ...kept, name: name.trim().slice(0, 40) } });
	renderVisualControls();
}

async function removeLook(look) {
	if (!(await confirmDialog(`見た目「${look.name}」を消しますか？`, "消す"))) return;
	await commit({ ["vlook:" + look.id]: null });
	renderVisualControls();
}

const paletteColors = (key) =>
	key === "art"
		? (visualState.artPal ?? ["#555b66", "#3b404a", "#777e8a"])
		: (PALETTES[key]?.[1] ?? [DECK_COLORS.A, DECK_COLORS.B, "#c9b6ff"]);

function lookRow(look) {
	const palette = el("span", { className: "vdots" });
	palette.append(
		...paletteColors(look.set?.pal ?? "deck").map((color) => {
			const dot = el("i");
			dot.style.background = color;
			return dot;
		}),
	);
	const scene = VISUAL_SCENES[look.scene] ?? VISUAL_SCENES[0];
	const row = el(
		"div",
		{ className: "vlook" },
		el(
			"button",
			{ className: "vgo", onclick: () => applyLook(look), title: `${scene.name}: ${look.name}` },
			el("img", { src: SCENE_THUMBNAILS[scene.id], alt: "" }),
			el("span", { textContent: look.name }),
			palette,
		),
	);
	if (look.id)
		row.append(
			el(
				"button",
				{
					className: "vmore",
					ariaLabel: `「${look.name}」の名前を変える`,
					title: "名前を変える",
					onclick: () => renameLook(look),
				},
				createIcon("pen"),
			),
			el(
				"button",
				{ className: "vmore", ariaLabel: `「${look.name}」を消す`, title: "消す", onclick: () => removeLook(look) },
				createIcon("del"),
			),
		);
	return row;
}

/** Whether scene `i` takes part in the auto mode; none chosen means all. */
const isAmong = (settings, i) => !settings.among.length || settings.among.includes(i);
function toggleAmong(i) {
	const settings = visualSettings();
	const chosen = VISUAL_SCENES.map((_, k) => k).filter((k) => isAmong(settings, k) !== (k === i));
	if (!chosen.length) {
		showToast("自動で使う場面を、1つは残してください。");
		return;
	}
	saveVisualSettings({ among: chosen.length === VISUAL_SCENES.length ? [] : chosen });
}

const choices = (box, list, chosen, choose) => {
	refill(
		box,
		...list.map(([value, name]) => {
			const button = el("button", { role: "radio", textContent: name, onclick: () => choose(value) });
			button.ariaChecked = String(value === chosen);
			button.classList.toggle("on", value === chosen);
			return button;
		}),
	);
};

const sceneTiles = VISUAL_SCENES.map((scene, i) => {
	const pick = el(
		"button",
		{
			className: "vpick",
			title: scene.note,
			onclick: () => {
				showScene(i);
				saveVisualSettings({ scene: i });
			},
		},
		el("img", { src: SCENE_THUMBNAILS[scene.id], alt: "", draggable: false }),
		el("span", { textContent: scene.name }),
	);
	const use = el(
		"button",
		{ className: "vuse", ariaLabel: `「${scene.name}」を自動で使う`, onclick: () => toggleAmong(i) },
		el("i", {}, createIcon("check")),
	);
	return { box: el("div", { className: "vscene" }, pick, use), pick, use };
});
$("vizS").append(...sceneTiles.map(({ box }) => box));

/** Brings a scene's tile to the middle of its row. */
function bringTileIntoView(tile, behavior) {
	const row = $("vizS");
	row.scrollTo({ left: tile.offsetLeft - row.offsetLeft - (row.clientWidth - tile.offsetWidth) / 2, behavior });
}

/** Shows which scene is on, and which one is being prepared. */
function renderSceneChoice() {
	const waiting = visualState.film?.next ?? visualState.wanted?.scene;
	const chosenNow = chosenScene();
	const shown = VISUAL_SCENES[chosenNow];
	$("vizN").textContent = shown.name;
	$("vizD").textContent = shown.note;
	$("vizWait").style.setProperty("--scene", `url("${SCENE_THUMBNAILS[shown.id]}")`);
	sceneTiles.forEach(({ box, pick }, i) => {
		const chosen = i === chosenNow;
		if (chosen && pick.ariaPressed !== "true") bringTileIntoView(box, wantsCalm.matches ? "auto" : "smooth");
		pick.ariaPressed = String(chosen);
		pick.classList.toggle("wait", i === waiting);
	});
}

const macroKnobs = VISUAL_MACROS.map(([key, label, min, max, what]) => {
	const input = el("input", { type: "range", min, max, step: 0.01, ariaLabel: `${label}: ${what}`, title: what });
	input.log = min > 0;
	let held = false;
	input.oninput = () => {
		held = true;
		visualState.try = { ...visualSettings(), [key]: +input.value };
	};
	const keep = (value) => {
		held = false;
		visualState.try = null;
		saveVisualSettings({ [key]: value });
	};
	input.onchange = () => keep(+(+input.value).toFixed(2));
	input.ondblclick = () => keep(VISUAL_DEFAULTS[key]);
	const knob = createKnob(input, label, (value) => value.toFixed(2) + "×", 1);
	$("vizMac").append(knob);
	return () => {
		if (!held) input.value = visualSettings()[key];
	};
});

const QUALITY_NOTES = {
	eco: "画素とコマ数を減らして、電池と発熱をおさえます。",
	standard: "なめらかさを優先して、重いときは画素を自動で減らします。",
	best: "細かく描きます。発熱と電池の減りが大きくなります。",
};

/** Brings every control in line with the settings, which another window may have changed too. */
function renderVisualControls() {
	if (!visualState.on) return;
	const settings = visualSettings();
	$("viz").classList.toggle("auto", visualState.auto);
	setPressed($("vizA"), visualState.auto);
	setPressed($("vizL"), !$("vizK").hidden);
	$("vizL").ariaExpanded = String(!$("vizK").hidden);
	sceneTiles.forEach(({ use }, i) => {
		use.ariaPressed = String(isAmong(settings, i));
	});
	renderSceneChoice();
	if ($("vizK").hidden) return;
	refill($("vizLooks"), ...allLooks().map(lookRow));
	for (const refresh of macroKnobs) refresh();
	refill(
		$("vizP"),
		...[...Object.entries(PALETTES).map(([key, [name]]) => [key, name]), ["art", "ジャケットの色"]].map(
			([key, name]) => {
				const strip = el("i");
				strip.style.background = `linear-gradient(90deg, ${paletteColors(key).join(", ")})`;
				const button = el(
					"button",
					{ className: "vpal", role: "radio", onclick: () => saveVisualSettings({ pal: key }) },
					strip,
					el("span", { textContent: name }),
				);
				button.ariaChecked = String(settings.pal === key);
				return button;
			},
		),
	);
	choices(
		$("vizEvery"),
		AUTO_BARS.map((bars) => [bars * 4, `${bars}小節`]),
		settings.every,
		(every) => saveVisualSettings({ every }),
	);
	$("vizParts").checked = settings.parts;
	choices(
		$("vizQ"),
		Object.entries(VISUAL_QUALITIES).map(([key, { name }]) => [key, name]),
		settings.quality,
		(quality) => {
			liveView.pace = createPace();
			saveVisualSettings({ quality });
		},
	);
	$("vizQn").textContent = QUALITY_NOTES[settings.quality] ?? "";
	$("vizW").value = settings.text;
}

function toggleAutoScenes() {
	visualState.auto = !visualState.auto;
	liveView.turn = {};
	renderVisualControls();
	const { every } = visualSettings();
	showToast(visualState.auto ? `曲に合わせて、${every / 4}小節ごとに場面を変えます。` : "場面の自動を止めました。");
}

function toggleLookPanel(open = $("vizK").hidden) {
	$("vizK").hidden = !open;
	if (open) closeFinePanel();
	renderVisualControls();
	showVisualControls();
}

const stepScene = (by) => {
	const i = mod(chosenScene() + by, VISUAL_SCENES.length);
	showScene(i);
	saveVisualSettings({ scene: i });
};

let hideVisualControls = 0;

function showVisualControls() {
	$("viz").classList.remove("idle");
	clearTimeout(hideVisualControls);
	hideVisualControls = setTimeout(() => {
		const busy = !$("fine").hidden || !$("vizK").hidden || $("viz").querySelector(":focus-visible");
		if (visualState.on && !busy) $("viz").classList.add("idle");
	}, 3500);
}

$("viz").onpointermove = $("viz").onpointerdown = $("viz").onkeydown = showVisualControls;
$("vizC").onclick = () => toggleLookPanel(false);
$("vizC").ondblclick = () => $("vizU").click();
$("vizB").onclick = openVisuals;
$("vizX").onclick = closeVisuals;
$("vizA").onclick = toggleAutoScenes;
$("vizL").onclick = () => toggleLookPanel();
$("vizU").onclick = () => $("full").click();
$("vizB4").onclick = () => stepScene(-1);
$("vizAf").onclick = () => stepScene(1);
$("vizSave").onclick = saveLook;
$("vizParts").onchange = (event) => saveVisualSettings({ parts: event.target.checked });
$("vizW").onchange = (event) => saveVisualSettings({ text: event.target.value });
pi.state.watch(renderVisualControls);

/** Keys while the visuals are open. They leave the keys of the page below alone: decks, pads and piano go on. */
const VISUAL_KEYS = {
	Comma: () => stepScene(-1),
	Period: () => stepScene(1),
	Slash: toggleAutoScenes,
	KeyL: nextLook,
	KeyF: () => $("vizU").click(),
	KeyH: () => {
		toggleLookPanel(false);
		clearTimeout(hideVisualControls);
		$("viz").classList.add("idle");
	},
	Escape: () => ($("vizK").hidden ? closeVisuals() : toggleLookPanel(false)),
};

function visualKey(event) {
	const run = VISUAL_KEYS[event.code];
	const isTaken = currentPage === "pads" && PAD_KEYS.includes(event.code);
	if (!visualState.on || !run || isTaken) return false;
	event.preventDefault();
	run();
	return true;
}
