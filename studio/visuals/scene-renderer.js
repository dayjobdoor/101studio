// Draws one frame of the visuals: the scene (two while one fades into the next), then what a camera and a film would make
// of it. The live view and the film draw the same way; nothing here looks at a clock, so a film comes out the same each time.

const SCENE_NAMES = VISUAL_SCENES.map((scene) => scene.name);

const visualState = {
	on: false,
	film: null,
	auto: false,
	scene: 0,
	/** The scene that comes, until its programs are compiled. */
	wanted: null,
	/** {from, share, seconds}: the scene it came from, and how far the new one has come. */
	fade: null,
	/** Settings being tried with a knob that is still held. */
	try: null,
	gl: null,
	kit: null,
	ear: createEar(),
	time: 0,
	frames: 0,
	stages: new Map(),
	words: { text: "", drawn: "", shown: 0 },
};

/** Simulations run in steps of this length, however long a frame takes. */
const SCENE_STEP = 1 / 60;

function initVisuals() {
	if (visualState.gl) return;
	const canvas = $("vizC");
	const gl = canvas.getContext("webgl2", {
		antialias: false,
		alpha: false,
		depth: false,
		stencil: false,
		powerPreference: "high-performance",
	});
	if (!gl) throw new Error("この画面では映像を描けません");
	// The canvas has the same context again: what is made before it comes back never works.
	if (gl.isContextLost()) throw new Error("映像の準備ができていません。少し待ってから、もう一度開いてください。");
	const kit = new PictureKit(gl);
	for (const [key, source] of Object.entries(POST_SHADERS)) kit.define(key, source);
	for (const scene of VISUAL_SCENES) {
		if (scene.paint) {
			const source = SCENE_SHADER_LIB + (scene.inputs ?? "") + scene.paint + SCENE_SHADER_MAIN;
			kit.define(scene.id, source);
			kit.define(scene.id + ":twice", source.replace("precision highp int;", "precision highp int;\n#define TWICE"));
		}
		for (const [part, source] of Object.entries(scene.parts ?? {}))
			kit.define(`${scene.id}:${part}`, ...[source].flat());
	}
	const table = (width, height, inner, format, type, wrapS) => {
		const texture = gl.createTexture();
		gl.bindTexture(gl.TEXTURE_2D, texture);
		for (const [name, value] of [
			[gl.TEXTURE_MIN_FILTER, gl.LINEAR],
			[gl.TEXTURE_MAG_FILTER, gl.LINEAR],
			[gl.TEXTURE_WRAP_S, wrapS],
			[gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
		])
			gl.texParameteri(gl.TEXTURE_2D, name, value);
		gl.texImage2D(gl.TEXTURE_2D, 0, inner, width, height, 0, format, type, null);
		return texture;
	};
	canvas.addEventListener(
		"webglcontextlost",
		(event) => {
			event.preventDefault();
			if (visualState.on || visualState.film)
				showToast("映像が途切れました。もう一度開くと、続きから描きます。", true);
			closeVisuals();
			forgetPictures();
		},
		{ once: true },
	);
	const wordCanvas = document.createElement("canvas");
	Object.assign(visualState, {
		gl,
		kit,
		spectrumTable: table(EAR_COLUMNS, EAR_ROWS, gl.R8, gl.RED, gl.UNSIGNED_BYTE, gl.CLAMP_TO_EDGE),
		waveTable: table(EAR_WAVE, 1, gl.R16F, gl.RED, gl.FLOAT, gl.REPEAT),
		coverTable: table(1, 1, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, gl.CLAMP_TO_EDGE),
		wordTable: table(4, 4, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, gl.CLAMP_TO_EDGE),
		grain2: kit.noise(256, 2),
		grain3: kit.noise(64, 3),
		wordCanvas,
		art: null,
	});
}

/** After the graphics chip has let go of everything: the next opening begins anew. */
function forgetPictures() {
	Object.assign(visualState, {
		gl: null,
		kit: null,
		glow: null,
		toned: null,
		crisp: null,
		mixed: null,
		artOf: null,
		art: null,
	});
	visualState.stages.clear();
	liveView.waiting = [];
	visualState.words.drawn = "";
}

/** The programs a scene is drawn with. */
const programsOf = (scene, twice = false) => [
	...(scene.paint ? [scene.id + (twice ? ":twice" : "")] : []),
	...Object.keys(scene.parts ?? {}).map((part) => `${scene.id}:${part}`),
];

/** What one scene keeps from frame to frame: its pictures, its words, and its simulation where it has one. */
function stageOf(index) {
	const known = visualState.stages.get(index);
	if (known) return known;
	const scene = VISUAL_SCENES[index];
	const { kit } = visualState;
	const stage = { scene, simulation: scene.simulate?.(kit) ?? null, words: "", fresh: true, debt: 0 };
	visualState.stages.set(index, stage);
	return stage;
}

/** Lets go of the pictures of scenes that are not on the screen. */
function dropIdleStages(kept) {
	for (const [index, stage] of visualState.stages) {
		if (kept.includes(index)) continue;
		visualState.kit.drop(stage.picture, stage.steady, stage.trail, stage.lens, ...(stage.simulation?.targets ?? []));
		stage.simulation?.forget?.();
		visualState.stages.delete(index);
	}
}

/** A target of the size asked for in `holder[name]`; one of another size hands its picture on. */
function sized(holder, name, width, height, { pair = false } = {}) {
	const { kit } = visualState;
	const known = holder[name];
	const first = known?.made?.[0] ?? known;
	if (first?.width === width && first.height === height) return known;
	const made = pair ? kit.pair(width, height) : kit.target(width, height);
	if (first) {
		kit.pass("copy", pair ? made.old : made, { S: first });
		kit.drop(known);
	}
	holder[name] = made;
	return made;
}

/** Halton's sequence: points that fill a pixel evenly, whatever number of frames is averaged. */
function haltonPoint(index, base) {
	let result = 0;
	for (let share = 1 / base, i = index; i > 0; i = Math.floor(i / base), share /= base) result += (i % base) * share;
	return result;
}

/** What the scenes are told of the sound, by the names in `SCENE_SHADER_LIB`. */
function soundInputs(settings, beat) {
	const { ear, time, frames } = visualState;
	const [colorA, colorB, colorC] = sceneColors(settings);
	const strong = (value) => Math.min(1.35, value * settings.sens);
	return {
		T: time,
		Fr: frames,
		Bt: beat,
		E: strong(ear.energy),
		B: strong(ear.bass),
		M: strong(ear.mid),
		H: strong(ear.high),
		K: strong(ear.kick),
		S: strong(ear.snare),
		C: strong(ear.hat),
		Hits: [ear.hits.kick, ear.hits.snare, ear.hits.hat],
		Sec: ear.section,
		Hs: ear.scroll,
		Art: visualState.art ? 1 : 0,
		ca: colorA,
		cb: colorB,
		cc: colorC,
		F: visualState.spectrumTable,
		W: visualState.waveTable,
		A: visualState.coverTable,
		Grain2: visualState.grain2,
		Grain3: visualState.grain3,
	};
}

/** One scene's picture, as light: drawn, seen through the lens, averaged and trailed as the scene asks for. */
function scenePicture(index, width, height, settings, inputs, seconds, twice) {
	const { kit, frames } = visualState;
	const stage = stageOf(index);
	const { scene, simulation } = stage;
	const picture = sized(stage, "picture", width, height);
	stage.debt = Math.min(stage.debt + (seconds * clamp(settings.speed, 0.25, 2)) / SCENE_STEP, 5);
	const steps = Math.floor(stage.debt + 1e-4);
	stage.debt -= steps;
	const own = { ...inputs, R: [width, height], Jit: [0, 0] };
	simulation?.step(own, steps, settings);
	if (scene.steady && !twice)
		own.Jit = [haltonPoint((frames % 8) + 1, 2) - 0.5, haltonPoint((frames % 8) + 1, 3) - 0.5];
	if (scene.paint) {
		Object.assign(own, simulation?.pictures());
		kit.pass(scene.id + (twice ? ":twice" : ""), picture, own);
	} else simulation.draw(picture, own, settings, seconds);
	let result = picture;
	if (scene.lens) {
		result = sized(stage, "lens", width, height);
		kit.pass("lens", result, { S: picture, size: scene.lens * height, Fr: frames });
	}
	if (scene.steady) {
		const steady = sized(stage, "steady", width, height, { pair: true });
		const share = stage.fresh ? 0 : scene.steady ** Math.min(4, seconds * 60);
		kit.pass("steady", steady.next, { S: result, G: steady.old, share });
		steady.flip();
		result = steady.old;
	}
	// Above its middle the knob gives trails to scenes that have none of their own.
	const trail = clamp((scene.trail ?? 0) * settings.trail + Math.max(0, settings.trail - 1) * 0.5, 0, 0.93);
	if (trail > 0.01) {
		const echo = sized(stage, "trail", width, height, { pair: true });
		const frameShare = Math.min(4, seconds * 60);
		kit.pass("trail", echo.next, {
			S: result,
			G: echo.old,
			keep: stage.fresh ? 0 : trail ** frameShare,
			grow: (0.004 + 0.007 * inputs.K) * frameShare,
		});
		echo.flip();
		result = echo.old;
	}
	stage.fresh = false;
	return result;
}

/** The glow around light: the picture ever smaller, then all sizes mixed. */
function glowOf(picture) {
	const { kit } = visualState;
	const levels = Math.max(3, Math.min(7, Math.floor(Math.log2(Math.min(picture.width, picture.height))) - 3));
	if (visualState.glow?.of !== `${picture.width}x${picture.height}`) {
		kit.drop(...(visualState.glow?.down ?? []), ...(visualState.glow?.up ?? []));
		const sizes = Array.from({ length: levels }, (_, i) => [picture.width, picture.height].map((x) => x >> (i + 1)));
		visualState.glow = {
			of: `${picture.width}x${picture.height}`,
			down: sizes.map(([width, height]) => kit.target(width, height)),
			up: sizes.slice(0, -1).map(([width, height]) => kit.target(width, height)),
		};
	}
	const { down, up } = visualState.glow;
	down.forEach((level, i) => kit.pass("halve", level, { S: i ? down[i - 1] : picture, first: i ? 0 : 1 }));
	let last = down.at(-1);
	for (let i = up.length - 1; i >= 0; i--) {
		kit.pass("widen", up[i], { S: last, G: down[i], share: 0.62 });
		last = up[i];
	}
	return last;
}

/**
 * Draws the next frame on the canvas. `seconds` have passed since the last one; `scale` is the share of the canvas' size
 * the scene is drawn at, `lift` how far the words are moved up, as a share of the height. `text` is shown; `song`, its title
 * and artist on two lines, is for scenes that write it on something of theirs. `twice`: true, or which scenes are drawn
 * with two samples a pixel.
 */
function renderScene(
	outputWidth,
	outputHeight,
	settings,
	{
		beat = 0,
		text = "",
		song = "\n",
		scale = 1,
		lift = 0,
		seconds = 1 / 60,
		twice = (scene) => isDrawnTwice(scene, settings),
	} = {},
) {
	const { gl, kit, ear, words } = visualState;
	const width = Math.max(32, Math.round((outputWidth * scale) / 8) * 8);
	const height = Math.max(32, Math.round((outputHeight * scale) / 8) * 8);
	gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
	gl.bindTexture(gl.TEXTURE_2D, visualState.spectrumTable);
	gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, EAR_COLUMNS, EAR_ROWS, gl.RED, gl.UNSIGNED_BYTE, ear.history);
	gl.bindTexture(gl.TEXTURE_2D, visualState.waveTable);
	gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, EAR_WAVE, 1, gl.RED, gl.FLOAT, ear.wave);
	const inputs = soundInputs(settings, beat);
	const scene = VISUAL_SCENES[visualState.scene];
	Object.assign(inputs, { words: text, song, screen: [outputWidth, outputHeight] });
	stageOf(visualState.scene).words = text;

	const isTwice = (i) => (typeof twice === "function" ? twice(VISUAL_SCENES[i]) : twice);
	let picture = scenePicture(visualState.scene, width, height, settings, inputs, seconds, isTwice(visualState.scene));
	const { fade } = visualState;
	let light = scene.light ?? 1;
	let glow = scene.glow ?? 1;
	if (fade) {
		const from = VISUAL_SCENES[fade.from];
		// The words are the new scene's by now: the old one leaves with those it had.
		const own = { ...inputs, words: stageOf(fade.from).words };
		const old = scenePicture(fade.from, width, height, settings, own, seconds, isTwice(fade.from));
		const mixed = sized(visualState, "mixed", width, height);
		const share = clamp(fade.share, 0, 1);
		kit.pass("fade", mixed, { S: old, G: picture, share });
		picture = mixed;
		light = (from.light ?? 1) + (light - (from.light ?? 1)) * share;
		glow = (from.glow ?? 1) + (glow - (from.glow ?? 1)) * share;
		fade.share += seconds / fade.seconds;
		if (fade.share >= 1) {
			visualState.fade = null;
			dropIdleStages([visualState.scene]);
		}
	}

	const { gl: _, toned: known } = visualState;
	if (known?.width !== width || known.height !== height) {
		kit.drop(known, visualState.crisp);
		visualState.toned = kit.target(width, height, "bytes");
		visualState.crisp = kit.target(width, height, "bytes");
	}
	const [, , colorC] = sceneColors(settings);
	kit.pass("tones", visualState.toned, {
		S: picture,
		G: glowOf(picture),
		glow: clamp(0.13 * settings.bloom * glow, 0, 0.6),
		light: 1.9 * light * settings.bright,
		sat: settings.sat,
		fringe: 0.0025 + 0.005 * inputs.K,
		edge: 0.62,
		shade: colorC.map((channel, i) => channel * 0.5 + [0.1, 0.14, 0.3][i]),
	});
	kit.pass("edges", visualState.crisp, { S: visualState.toned, crisp: 0.14, even: scene.points ? 0 : 1 });
	drawSceneWords(scene.ownWords ? "" : text, outputWidth, outputHeight, settings, seconds);
	kit.pass(
		"screen",
		null,
		{
			S: visualState.crisp,
			O: visualState.wordTable,
			words: words.shown,
			lift,
			grain: 0.016,
			Fr: visualState.frames,
		},
		{ size: [outputWidth, outputHeight] },
	);
	visualState.frames++;
}

/** Lets the sound move the scene's time on: it runs with the music and all but rests in silence. */
function hearFrame(sound, settings) {
	const { ear } = visualState;
	earHears(ear, sound);
	visualState.time += sound.seconds * settings.speed * (0.5 + 0.6 * ear.energy + 0.45 * ear.kick);
}

/** Lets go of the pictures all scenes share; they are made anew, in the size needed, when something is drawn. */
function dropSharedPictures() {
	const { kit, glow, toned, crisp, mixed } = visualState;
	kit?.drop(...(glow?.down ?? []), ...(glow?.up ?? []), toned, crisp, mixed);
	Object.assign(visualState, { glow: null, toned: null, crisp: null, mixed: null });
}

/** The scenes begin as if nothing had ever been drawn: what a film starts from. */
function resetPictures() {
	Object.assign(visualState, { ear: createEar(), time: 0, frames: 0, fade: null, wanted: null });
	Object.assign(visualState.words, { drawn: "", text: "", shown: 0 });
	if (visualState.kit) dropIdleStages([]);
}

// The words over the picture: the song's name low on the left with its artist, a line of the lyrics large in the middle.
// They fade in and out; new words wait until the old ones have gone.
function drawSceneWords(text, width, height, settings, seconds) {
	const { words, gl, wordCanvas: canvas } = visualState;
	const wanted = text ? `${text}|${width}x${height}|${settings.font}` : "";
	if (words.drawn === wanted) {
		if (wanted) words.shown = Math.min(1, words.shown + seconds * 3.5);
		return;
	}
	words.shown = Math.max(0, words.shown - seconds * 5);
	if (words.shown > 0) return;
	words.drawn = wanted;
	if (!wanted) return;
	canvas.width = Math.min(2560, Math.max(480, width));
	canvas.height = Math.round((canvas.width * height) / width);
	const pen = canvas.getContext("2d");
	const [title, artist] = text.split("\n");
	const small = Math.min(canvas.width, canvas.height);
	const isTitle = artist !== undefined;
	const wished = small * (isTitle ? 0.062 : 0.078) * settings.font;
	const margin = small * 0.07;
	const room = canvas.width - margin * 2;
	const font = (weight, size) => `${weight} ${size}px "Hiragino Sans",-apple-system,"Noto Sans JP",sans-serif`;
	// Three lines at most: longer words are written smaller, down to half the size.
	let fontSize = wished;
	let lines;
	for (; ; fontSize *= 0.94) {
		pen.font = font(700, fontSize);
		lines = linesWithin(title, room, (part) => pen.measureText(part).width);
		if (lines.length <= 3 || fontSize < wished / 2) break;
	}
	lines = lines.slice(0, 3);
	const step = fontSize * 1.32;
	const bottom = canvas.height - margin * (isTitle ? 1 : 1.5) - (artist ? fontSize * 0.95 : 0);
	pen.textAlign = isTitle ? "left" : "center";
	const x = isTitle ? margin : canvas.width / 2;
	pen.shadowColor = "#000a";
	// A wide soft shadow, then a close one: legible on any picture without a box.
	for (const blur of [fontSize * 0.7, fontSize * 0.12]) {
		pen.shadowBlur = blur;
		pen.fillStyle = "#fff";
		pen.font = font(700, fontSize);
		lines.forEach((line, i) => pen.fillText(line, x, bottom - (lines.length - 1 - i) * step));
		if (!artist) continue;
		pen.fillStyle = "#ffffffc8";
		pen.font = font(500, fontSize * 0.52);
		pen.fillText(artist, x + fontSize * 0.04, bottom + fontSize * 0.92, room);
	}
	gl.bindTexture(gl.TEXTURE_2D, visualState.wordTable);
	gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
	gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
	gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
}

/**
 * Breaks words into lines by `widthOf`: between words where there are any, else anywhere. Only a word that is wider than
 * `room` by itself makes a wider line.
 */
const wrapWords = (text, room, widthOf) =>
	joinedParts(/\s/.test(text) ? text.split(/(?<=[\s　])/) : [...text], room, widthOf);

/** The same with no line wider than `room`: Japanese may have a space and yet a long phrase without any. */
const linesWithin = (text, room, widthOf) =>
	wrapWords(text, room, widthOf).flatMap((line) =>
		widthOf(line) > room ? joinedParts([...line], room, widthOf) : [line],
	);

/** Puts parts of a text one after another on lines of `room`. */
function joinedParts(parts, room, widthOf) {
	const lines = [];
	let line = "";
	for (const part of parts) {
		if (line && widthOf((line + part).trimEnd()) > room) {
			lines.push(line.trim());
			line = part;
		} else line += part;
	}
	return [...lines, line.trim()].filter(Boolean);
}
