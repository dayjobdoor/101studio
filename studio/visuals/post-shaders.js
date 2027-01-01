// GLSL of what happens to a scene's picture on its way to the screen: frames averaged, trails, the lens, glow, film-like
// tones, smooth edges, and the words.

const postShader = (body) => `#version 300 es
precision highp float;
precision highp int;
in vec2 q;
out vec4 o;
${body}`;

const POST_SHADERS = {
	copy: postShader(`uniform sampler2D S; void main() { o = texture(S, q); }`),

	// Averages this frame with those before it. What moved away is held to the colors now around it, so it leaves no ghost.
	steady: postShader(`uniform sampler2D S, G; uniform float share;
vec3 toned(vec3 c) { return c / (1. + dot(c, vec3(.2126, .7152, .0722))); }
void main() {
	ivec2 p = ivec2(gl_FragCoord.xy), last = textureSize(S, 0) - 1;
	vec4 here = texelFetch(S, p, 0);
	vec3 sum = vec3(0.), squares = vec3(0.);
	for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
		vec3 c = toned(texelFetch(S, clamp(p + ivec2(x, y), ivec2(0), last), 0).rgb);
		sum += c; squares += c * c;
	}
	vec3 mean = sum / 9., width = sqrt(max(squares / 9. - mean * mean, 0.)) * 1.35 + .002;
	vec3 old = clamp(toned(texture(G, q).rgb), mean - width, mean + width);
	vec3 c = mix(toned(here.rgb), old, share);
	o = vec4(c / max(1. - dot(c, vec3(.2126, .7152, .0722)), .02), here.a);
}`),

	// The last picture, a little larger and dimmer, shines through where it is the brighter one.
	trail: postShader(`uniform sampler2D S, G; uniform float keep, grow;
void main() {
	vec3 now = texture(S, q).rgb, old = texture(G, (q - .5) * (1. - grow) + .5).rgb * keep;
	o = vec4(max(now, old - .0006), 1.);
}`),

	// Out of focus: light gathered over a disc as wide as the point is out of focus, on a golden spiral.
	lens: postShader(`uniform sampler2D S; uniform float size, Fr;
void main() {
	vec2 res = vec2(textureSize(S, 0));
	vec4 here = texture(S, q);
	float mine = here.a * size, turn = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588 * mod(Fr, 64.), vec2(.06711056, .00583715))));
	vec3 sum = here.rgb; float all = 1.;
	for (int i = 1; i < 44; i++) {
		float r = sqrt(float(i) / 44.) * size, a = float(i) * 2.3999632 + turn;
		vec4 c = textureLod(S, q + vec2(cos(a), sin(a)) * r / res, 0.);
		// A point reaches as far as it is blurred itself; a sharp one in front keeps its edge.
		float reach = min(c.a * size, max(mine, c.a * size * .35)), w = smoothstep(r - 1.5, r + .5, reach);
		// Bright points stay discs of light; brighter ones than these would show as grains, one for each look.
		w *= 1. + min(dot(c.rgb, vec3(.3)), 3.5);
		sum += c.rgb * w; all += w;
	}
	o = vec4(sum / all, here.a);
}`),

	// From one scene to the next: the bright parts of the new one come first, the old one drifts towards the eye.
	fade: postShader(`uniform sampler2D S, G; uniform float share;
void main() {
	vec3 from = texture(S, (q - .5) * (1. - .10 * share) + .5).rgb, to = texture(G, (q - .5) * (1.06 - .06 * share) + .5).rgb;
	float bright = clamp(dot(to, vec3(.5)) - dot(from, vec3(.25)), -1., 1.) * .28;
	float w = smoothstep(0., 1., clamp(share * 1.56 - .28 + bright, 0., 1.));
	o = vec4(mix(from, to, w), 1.);
}`),

	// Glow, a picture halved. Each point is the mean of six by six around it, weighted 1 5 10 10 5 1 both ways: as even as a
	// bell, so nothing flickers on the way down. Three looks a row take them in, each between two points: the middle one
	// holds 10 and 10, the outer ones 5 and 1, which meet a sixth of a point out from the nearer.
	halve: postShader(`uniform sampler2D S; uniform float first;
void main() {
	vec2 texel = 1. / vec2(textureSize(S, 0));
	vec3 sum = vec3(0.); float all = 0.;
	for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
		vec3 c = texture(S, q + vec2(x, y) * (5. / 3.) * texel).rgb;
		float share = (x == 0 ? 20. : 6.) * (y == 0 ? 20. : 6.);
		// One very bright pixel would blink as it moves: at first, each look counts less the brighter it is.
		if (first > .5) share /= 1. + max(c.r, max(c.g, c.b));
		sum += c * share; all += share;
	}
	o = vec4(sum / all, 1.);
}`),

	// And back up. Every size of glow is mixed in by its share, so that glow never adds light.
	widen: postShader(`uniform sampler2D S, G; uniform float share;
vec3 at(float x, float y) { return texture(S, q + vec2(x, y) * 1.1 / vec2(textureSize(S, 0))).rgb; }
void main() {
	vec3 c = at(0., 0.) * 4. + (at(-1., 0.) + at(1., 0.) + at(0., -1.) + at(0., 1.)) * 2. + at(-1., -1.) + at(1., -1.) + at(-1., 1.) + at(1., 1.);
	o = vec4(mix(texture(G, q).rgb, c / 16., share), 1.);
}`),

	// The tones of a film: AgX (after Troy Sobotka; Benjamin Wrensch's short form of it), in which strong light turns
	// pale by itself instead of clipping to a flat color. Shadows take a little of the palette.
	tones: postShader(`uniform sampler2D S, G; uniform float glow, light, sat, fringe, edge; uniform vec3 shade;
vec3 curve(vec3 x) { vec3 x2 = x * x, x4 = x2 * x2; return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + .4298 * x2 + .1191 * x - .00232; }
vec3 filmTones(vec3 c) {
	c = mat3(.842479062253094, .0423282422610123, .0423756549057051, .0784335999999992, .878468636469772, .0784336, .0792237451477643, .0791661274605434, .879142973793104) * c;
	c = curve(clamp((log2(max(c, 1e-10)) + 12.47393) / 16.5, 0., 1.));
	float l = dot(c, vec3(.2126, .7152, .0722));
	c = pow(max(c, 0.), vec3(1.32));
	c = l + sat * 1.38 * (c - l);
	c = mat3(1.19687900512017, -.0528968517574562, -.0529716355144438, -.0980208811401368, 1.15190312990417, -.0980434501171241, -.0990297440797205, -.0989611768448433, 1.15107367264116) * c;
	return clamp(c, 0., 1.);
}
void main() {
	vec2 v = q - .5, d = v * dot(v, v) * fringe;
	vec3 c = vec3(texture(S, q + d).r, texture(S, q).g, texture(S, q - d).b);
	c = mix(c, texture(G, q).rgb, glow);
	c *= 1. - edge * smoothstep(.12, .62, dot(v, v) * 1.15);
	c = filmTones(c * light);
	c += shade * (1. - c) * (1. - c) * .035;
	o = vec4(c, 1.);
}`),

	// Smooth edges (a short FXAA) where they are jagged, and everywhere else the detail brought out as far as its
	// surroundings bear it (after AMD's CAS): both at the size the scene was drawn at, before anything is enlarged.
	edges: postShader(`uniform sampler2D S; uniform float crisp, even;
const vec3 L = vec3(.299, .587, .114);
vec3 at(ivec2 p) { return texelFetch(S, clamp(p, ivec2(0), textureSize(S, 0) - 1), 0).rgb; }
void main() {
	ivec2 p = ivec2(gl_FragCoord.xy);
	vec2 e = 1. / vec2(textureSize(S, 0)), v = (vec2(p) + .5) * e;
	vec3 mid = at(p), n = at(p + ivec2(0, 1)), s = at(p - ivec2(0, 1)), w = at(p - ivec2(1, 0)), r = at(p + ivec2(1, 0));
	float m = dot(mid, L), nw = dot(at(p + ivec2(-1, 1)), L), ne = dot(at(p + 1), L), sw = dot(at(p - 1), L), se = dot(at(p + ivec2(1, -1)), L);
	float low = min(m, min(min(nw, ne), min(sw, se))), high = max(m, max(max(nw, ne), max(sw, se)));
	vec3 least = min(mid, min(min(n, s), min(w, r))), most = max(mid, max(max(n, s), max(w, r)));
	vec3 bears = sqrt(clamp(min(least, 1. - most) / max(most, .004), 0., 1.)), share = -bears * crisp;
	vec3 c = clamp((mid + (n + s + w + r) * share) / (1. + 4. * share), 0., 1.);
	// Against how bright it is there: a thin line in the dark frays as well.
	float jagged = smoothstep(.05, .14, (high - low) / (high + .1)) * even;
	if (jagged > 0.) {
		vec2 d = vec2(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se));
		d = clamp(d / (min(abs(d.x), abs(d.y)) + max((nw + ne + sw + se) * .03, .008)), -6., 6.) * e;
		vec3 a = (texture(S, v - d / 6.).rgb + texture(S, v + d / 6.).rgb) * .5;
		vec3 b = a * .5 + (texture(S, v - d * .5).rgb + texture(S, v + d * .5).rgb) * .25;
		float l = dot(b, L);
		c = mix(c, l < low || l > high ? a : b, jagged);
	}
	o = vec4(c, 1.);
}`),

	// To the screen's size, by a curve through the nearest sixteen points (Catmull-Rom in nine looks): lines stay lines where
	// a plain blend would melt them. Then the words, and grain, which also hides the steps between dark tones.
	screen: postShader(`uniform sampler2D S, O; uniform float grain, Fr, words, lift;
${MIX_BITS}
float white(vec2 p) { uvec2 u = uvec2(p); return float(mixBits(u.x ^ mixBits(u.y ^ mixBits(uint(Fr)))) >> 8) / 16777216.; }
vec3 enlarged(vec2 v) {
	vec2 size = vec2(textureSize(S, 0)), p = v * size, i = floor(p - .5) + .5, f = p - i;
	vec2 w0 = f * (-.5 + f * (1. - .5 * f)), w1 = 1. + f * f * (-2.5 + 1.5 * f), w2 = f * (.5 + f * (2. - 1.5 * f)), w3 = f * f * (-.5 + .5 * f);
	vec2 w12 = w1 + w2, a = (i - 1.) / size, b = (i + w2 / w12) / size, c = (i + 2.) / size;
	vec3 mid = texture(S, b).rgb, sum = mid * w12.x * w12.y;
	sum += texture(S, vec2(b.x, a.y)).rgb * w12.x * w0.y + texture(S, vec2(b.x, c.y)).rgb * w12.x * w3.y;
	sum += texture(S, vec2(a.x, b.y)).rgb * w0.x * w12.y + texture(S, vec2(c.x, b.y)).rgb * w3.x * w12.y;
	sum += texture(S, a).rgb * w0.x * w0.y + texture(S, vec2(c.x, a.y)).rgb * w3.x * w0.y;
	sum += texture(S, vec2(a.x, c.y)).rgb * w0.x * w3.y + texture(S, c).rgb * w3.x * w3.y;
	// Never brighter or darker than the four points around it: the curve would leave a rim beside strong edges.
	ivec2 q0 = ivec2(i - .5), last = textureSize(S, 0) - 1;
	vec3 k = texelFetch(S, clamp(q0, ivec2(0), last), 0).rgb, l = texelFetch(S, clamp(q0 + ivec2(1, 0), ivec2(0), last), 0).rgb;
	vec3 m = texelFetch(S, clamp(q0 + ivec2(0, 1), ivec2(0), last), 0).rgb, n = texelFetch(S, clamp(q0 + 1, ivec2(0), last), 0).rgb;
	return clamp(sum, min(min(k, l), min(m, n)), max(max(k, l), max(m, n)));
}
void main() {
	vec3 c = enlarged(q);
	vec4 t = texture(O, vec2(q.x, 1. - q.y + lift)) * words;
	c = c * (1. - t.a) + t.rgb;
	float n = white(gl_FragCoord.xy) + white(gl_FragCoord.xy + 811.) - 1.;
	c += n * (1.3 / 255. + grain * (.35 + .65 * (1. - dot(c, vec3(.333)))));
	o = vec4(c, 1.);
}`),
};
