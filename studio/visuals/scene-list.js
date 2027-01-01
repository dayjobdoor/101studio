// The scenes in the order they are counted. Settings, looks and the `film` tool name a scene by its place here: new ones go
// at the end.
//
// A scene has a name, a note, and either `paint` (GLSL drawn over the whole picture), or `simulate`, which keeps pictures
// of its own from frame to frame, or both. `steady`: the share of earlier frames averaged in; `trail`: how long light stays
// behind; `lens`: how wide the blur of what is out of focus may get, as a share of the height; `light` and `glow`: against
// the other scenes; `points`: made of points, which the smoothing of edges would turn into crosses.

const VISUAL_SCENES = [
	SCENE_SOUND_SYSTEM,
	SCENE_ECHO_TUNNEL,
	SCENE_SPECTRUM_HILLS,
	SCENE_AURORA,
	SCENE_LIQUID_CHROME,
	SCENE_KALEIDOSCOPE,
	SCENE_RECORD,
	SCENE_GALAXY,
	SCENE_INK,
	SCENE_CORAL,
	SCENE_DANCEHALL,
	SCENE_OSCILLOSCOPE,
	SCENE_WHIRL,
	SCENE_WORDS,
];
