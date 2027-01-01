// How the visuals look: palettes, quality, the settings in `vz`, and the looks people kept (`vlook:<id>`).

/** [name, three colors as light; the third also tints the shadows]; null: the colors of the decks. */
const PALETTES = {
	deck: ["デッキの色", null],
	neon: ["ネオン", ["#ff2e88", "#2ed9ff", "#8a5cff"]],
	roots: ["ルーツ", ["#e8402a", "#ffc531", "#2fae4e"]],
	sunset: ["夕焼け", ["#ff6a3d", "#ff2f6e", "#5b2bd6"]],
	ocean: ["深海", ["#19e0c8", "#1f7bff", "#0b2a8a"]],
	gold: ["金", ["#ffb84a", "#ff7a1a", "#fff0c8"]],
	ice: ["氷", ["#bfe8ff", "#4aa8ff", "#eaf6ff"]],
	mono: ["白黒", ["#ffffff", "#8f96a3", "#d6dbe4"]],
};

const VISUAL_DEFAULTS = {
	sens: 1,
	bright: 1,
	speed: 1,
	res: 0.85,
	every: 64,
	bloom: 1,
	trail: 1,
	sat: 1,
	pal: "deck",
	text: "title",
	font: 1,
	quality: "standard",
	scene: 0,
	/** Scenes of the auto mode, by their numbers; empty: all of them. */
	among: [],
	parts: false,
};
/** What a kept look consists of, beside its scene: how it looks, not how this machine draws it. */
const LOOK_KEYS = ["sens", "bright", "speed", "bloom", "trail", "sat", "pal", "text", "font"];

/**
 * `sharp`: how many pixels are drawn at most for each point of the page, against `res`: a screen of two pixels a point shows
 * what is drawn at two in full, and a slower chip steps down by itself (`pace.js`); `gap`: the time a frame may take (ms);
 * `twice`: two samples a pixel (`isDrawnTwice`); `grains`: particles of the galaxy.
 */
const VISUAL_QUALITIES = {
	eco: { name: "省電力", sharp: 0.7, gap: 33, twice: false, grains: 256 },
	standard: { name: "標準", sharp: 1.35, gap: 16.7, twice: false, grains: 512 },
	best: { name: "最高", sharp: 2, gap: 16.7, twice: true, grains: 768 },
};

const visualSettings = () => ({ ...VISUAL_DEFAULTS, ...(project.vz || {}) });
const visualQuality = (settings) => VISUAL_QUALITIES[settings.quality] ?? VISUAL_QUALITIES.standard;
/**
 * Whether a scene is drawn with two samples a pixel while it is watched. One that averages its frames is smooth without,
 * and on a screen of two pixels a point the same work shows more as finer pixels.
 */
const isDrawnTwice = (scene, settings) =>
	visualQuality(settings).twice && !scene.steady && (devicePixelRatio || 1) < 1.5;
const saveVisualSettings = (changes) => commit({ vz: { ...visualSettings(), ...changes } }, false);

const hexToLinearRgb = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);

function sceneColors(settings) {
	const palette =
		settings.pal === "art" && visualState.artPal
			? visualState.artPal
			: (PALETTES[settings.pal]?.[1] ?? [DECK_COLORS.A, DECK_COLORS.B, "#c9b6ff"]);
	return palette.map(hexToLinearRgb);
}

/** How much color the palette has: 1, or little where it is all but gray. Wood, skin and warm lamps follow it. */
function chromaOf({ ca, cb, cc }) {
	const spread = Math.max(...[ca, cb, cc].map((color) => 1 - Math.min(...color) / Math.max(...color, 1e-3)));
	return clamp((spread - 0.3) * 6, 0.35, 1);
}
