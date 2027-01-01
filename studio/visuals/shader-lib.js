// GLSL that every scene of the visuals shares: its inputs, noise, colors and the sound as functions.
//
// A scene is `vec4 paint(vec2 frag)`: linear light without an upper limit, and in `a` how far out of focus the point is
// (0 to 1) for the scenes with a lens. `scenePicture` in `scene-renderer.js` sets the inputs.

/** Mixes the bits of a whole number (Chris Wellons' search for such functions found it; in the public domain). */
const MIX_BITS =
	"uint mixBits(uint x) { x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; return x ^ (x >> 16); }";

const SCENE_SHADER_LIB = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler3D;
uniform vec2 R;            // the picture's size
uniform vec2 Jit;          // this frame's shift within a pixel, averaged away over frames
uniform float Fr;          // frames drawn, for noise that changes with each
uniform float T;           // seconds of the scene, which run faster while the music is strong
uniform float Bt;          // the beat, from the bar's first
uniform float E, B, M, H;  // how full the sound is, and its low, middle and high levels
uniform float K, S, C;     // light of the last kick, snare and hi-hat, falling away
uniform vec3 Hits;         // how many of each there were
uniform float Sec;         // the song's part, counted
uniform float Hs;          // how far the history's newest row has moved on, 0 to 1
uniform float Art;         // 1 when there is a cover
uniform vec3 ca, cb, cc;   // the palette
uniform sampler2D F, W, A; // spectrum history, wave, cover
uniform sampler2D Grain2; uniform sampler3D Grain3; // even noise, made once
out vec4 o;
#define PI 3.14159265
#define TAU 6.2831853
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
// Hashes over whole numbers: the same on every graphics chip, without the bands of a sine.
${MIX_BITS}
float hash1(float n) { return float(mixBits(floatBitsToUint(n + 0.5)) >> 8) / 16777216.; }
float hash(vec2 p) { return float(mixBits(floatBitsToUint(p.x + .5) ^ mixBits(floatBitsToUint(p.y + 7.25))) >> 8) / 16777216.; }
float hash(vec3 p) { return hash(vec2(hash(p.xy) * 811., p.z)); }
vec2 hash2(vec2 p) { float a = hash(p); return vec2(a, hash1(a * 917. + 3.)); }
// Two numbers for a cell, from a table of even noise.
vec2 cell2(vec2 i) { ivec2 c = ivec2(i); return vec2(texelFetch(Grain2, c & 255, 0).r, texelFetch(Grain2, (c + ivec2(91, 137)) & 255, 0).r); }
// Smooth noise from the table: the chip blends its neighbors in one look.
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); return texture(Grain2, (i + f * f * f * (f * (f * 6. - 15.) + 10.) + .5) / 256.).r; }
float noise(vec3 p) { vec3 i = floor(p), f = fract(p); return texture(Grain3, (i + f * f * (3. - 2. * f) + .5) / 64.).r; }
float fbm(vec2 p) { float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a * noise(p); p = rot(.6) * p * 2.03; a *= .5; } return s; }
float fbm(vec3 p) { float a = .5, s = 0.; for (int i = 0; i < 3; i++) { s += a * noise(p); p = p * 2.07 + 3.1; a *= .5; } return s * 1.14; }
// The sound: x from low (0) to high (1), z from now (0) to two seconds ago (1).
float spec(float x) { return texture(F, vec2(clamp(x, .004, .996), .5 / 64.)).r; }
float past(float x, float z) { return texture(F, vec2(clamp(x, .004, .996), (clamp(z, 0., 1.) * 62. + .5 + Hs) / 64.)).r; }
float wave(float x) { return texture(W, vec2(fract(x), .5)).r; }
// The palette as a ring.
vec3 pal(float t) {
	t = fract(t) * 3.;
	return t < 1. ? mix(ca, cb, smoothstep(0., 1., t)) : t < 2. ? mix(cb, cc, smoothstep(0., 1., t - 1.)) : mix(cc, ca, smoothstep(0., 1., t - 2.));
}
float sq(float x) { return x * x; }
float luma(vec3 c) { return dot(c, vec3(.2126, .7152, .0722)); }
// Evenly spread noise for the first step of a ray (interleaved gradient noise): its grain averages out over few frames.
float dither(vec2 frag) { frag += 5.588238 * mod(Fr, 64.); return fract(52.9829189 * fract(dot(frag, vec2(.06711056, .00583715)))); }
// The picture's middle is 0, its shorter side reaches from -1 to 1.
vec2 centered(vec2 frag) { return R.x < R.y ? (frag * 2. - R) / R.x * .82 : (frag * 2. - R) / R.y; }
vec3 lookAt(vec3 from, vec3 to, vec2 u, float zoom, float roll) {
	vec3 f = normalize(to - from), r = normalize(cross(vec3(sin(roll), cos(roll), 0.), f));
	return normalize(f * zoom + r * u.x + cross(f, r) * u.y);
}
float ggx(vec3 n, vec3 v, vec3 l, float rough) {
	vec3 h = normalize(v + l);
	float a = rough * rough, nh = max(dot(n, h), 0.), k = nh * nh * (a * a - 1.) + 1., d = a * a / (PI * k * k + 1e-5);
	float nl = max(dot(n, l), 0.), nv = max(dot(n, v), .02);
	return d * nl * .5 / (nl * sqrt(nv * nv * (1. - a * a) + a * a) + nv * sqrt(nl * nl * (1. - a * a) + a * a) + 1e-4);
}
// Light met on the way through a lamp's beam: as bright as it is narrow there, times the length of the way through it.
// \`p\` is where the ray passes nearest to the beam's middle, for the smoke that is lit there.
float beam(vec3 ro, vec3 rd, float far, vec3 at, vec3 aim, float start, float spread, out vec3 p) {
	vec3 w = ro - at;
	float b = dot(rd, aim), k = max(1. - b * b, .012), t = clamp((b * dot(aim, w) - dot(rd, w)) / k, 0., far);
	p = ro + rd * t;
	float s = dot(p - at, aim), wide = start + spread * max(s, 0.), x = length(p - at - aim * s) / wide;
	return s < 0. || x > 1. ? 0. : pow(1. - x * x, 1.4) / (wide * sqrt(k)) * smoothstep(0., .15, s);
}
vec3 starField(vec3 rd, float amount) {
	vec3 c = vec3(0.);
	vec2 u = vec2(atan(rd.x, rd.z), asin(clamp(rd.y, -1., 1.)));
	for (int k = 0; k < 2; k++) {
		vec2 g = u * (k == 0 ? 46. : 97.), i = floor(g);
		vec2 h = hash2(i + float(k) * 71.);
		vec2 d = fract(g) - .2 - .6 * hash2(i + 19.);
		float on = step(1. - amount, h.x), size = .012 + .03 * pow(h.y, 6.);
		c += on * mix(vec3(.7, .82, 1.), vec3(1., .86, .7), h.y) * (.25 + 3. * pow(h.y, 8.)) * (.75 + .25 * sin(T * (1. + 3. * h.y) + h.x * 400.)) * smoothstep(size * 2.4, size * .4, length(d));
	}
	return c;
}
`;

/** `paint` once a pixel, or twice where there is time for it: a film, and scenes at the best quality (`isDrawnTwice`). */
const SCENE_SHADER_MAIN = `
// No isnan() here: a shader that has it is compiled without fast arithmetic and runs eight times slower on Apple's chips.
vec4 finite(vec4 c) { return min(max(c, vec4(0.)), vec4(60., 60., 60., 1.)); }
void main() {
	vec2 p = gl_FragCoord.xy + Jit;
#ifdef TWICE
	vec4 a = finite(paint(p + vec2(.25, .22))), b = finite(paint(p - vec2(.25, .22)));
	// Averaged as the eye will see them, so that one bright sample does not fray an edge.
	float wa = 1. / (1. + luma(a.rgb)), wb = 1. / (1. + luma(b.rgb));
	o = vec4((a.rgb * wa + b.rgb * wb) / (wa + wb), (a.a + b.a) * .5);
#else
	o = finite(paint(p));
#endif
}`;

const SCREEN_VERTEX_SHADER = `#version 300 es
out vec2 q;
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); q = p; gl_Position = vec4(p * 2. - 1., 0., 1.); }`;
