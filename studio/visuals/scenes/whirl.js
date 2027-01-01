// The picture feeds itself: every frame is the one before, bent, turned and tinted, with the sound drawn on top, the way
// MilkDrop has done it since 2001. The way it bends changes with each part of the song and every eight bars. What flows is
// silk: a soft cloth of light with a bright thread in it for every sixteenth, thicker where a kick fell.

const SCENE_WHIRL = {
	id: "whirl",
	name: "うずまき",
	note: "前の絵が渦になって流れ、音の線がその上を走る",
	light: 1.0,
	glow: 1.0,
	parts: {
		bend: `${SCENE_SHADER_LIB}
uniform sampler2D Old; uniform float Keep, Ticks, Begin;
vec2 flow(vec2 u, float way) {
	float r = length(u), a = atan(u.y, u.x);
	// Each way answers a step per tick, small and smooth.
	if (way < .5) return u * (-.016 - .010 * K) + vec2(-u.y, u.x) * (.012 * sin(T * .3) + .010 / (.3 + r)) + .004 * vec2(sin(u.y * 9. + T), cos(u.x * 9. - T));
	if (way < 1.5) return u * (.012 * cos(a * 5. + T * .7) - .012) + vec2(-u.y, u.x) * .014 * sin(r * 6. - T * .9) - u * .012 * K;
	if (way < 2.5) return vec2(sin(u.y * 3.1 + T * .5), sin(u.x * 3.7 - T * .4)) * .0085 - u * (.006 + .012 * K);
	vec2 p = vec2(.55 * sin(T * .21), .35 * cos(T * .17)), d1 = u - p, d2 = u + p;
	return vec2(-d1.y, d1.x) * .010 / (.12 + dot(d1, d1)) * .55 - vec2(-d2.y, d2.x) * .010 / (.12 + dot(d2, d2)) * .55 - u * (.007 + .010 * K);
}
// The old picture between its points, by a curve through sixteen of them in five looks (Catmull and Rom's; the corners
// are left out): bent again and again, a thread stays a thread.
vec3 old(vec2 q) {
	vec2 at = q * R - .5, i = floor(at) + .5, f = at - floor(at);
	vec2 w0 = f * (-.5 + f * (1. - .5 * f)), w1 = 1. + f * f * (-2.5 + 1.5 * f), w2 = f * (.5 + f * (2. - 1.5 * f)), w3 = f * f * (-.5 + .5 * f), w12 = w1 + w2;
	vec2 p0 = (i - 1.) / R, p3 = (i + 2.) / R, p12 = (i + w2 / w12) / R;
	vec4 s = vec4(texture(Old, vec2(p12.x, p0.y)).rgb, 1.) * w12.x * w0.y + vec4(texture(Old, vec2(p0.x, p12.y)).rgb, 1.) * w0.x * w12.y
		+ vec4(texture(Old, p12).rgb, 1.) * w12.x * w12.y + vec4(texture(Old, vec2(p3.x, p12.y)).rgb, 1.) * w3.x * w12.y + vec4(texture(Old, vec2(p12.x, p3.y)).rgb, 1.) * w12.x * w3.y;
	return max(s.rgb / s.a, 0.);
}
void main() {
	vec2 q = gl_FragCoord.xy / R, u = centered(gl_FragCoord.xy), s = R.x < R.y ? vec2(.5 / .82, .5 / .82 * R.x / R.y) : vec2(.5 * R.y / R.x, .5);
	float turn = Bt / 32., way = mod(floor(turn) + Sec, 4.), go = smoothstep(.94, 1., fract(turn)), r = length(u);
	vec2 v = mix(flow(u, way), flow(u, mod(way + 1., 4.)), go) * Ticks;
	vec2 from = q + v * s;
	vec3 c = old(from);
	// The colors walk round the palette as they age, without growing darker or lighter by it.
	float l = luma(c);
	vec3 aim = pal(.30 * r - T * .035 + Sec * .33 + .16 * sin(u.x * 1.7 + T * .11) * sin(u.y * 2.1 - T * .07));
	c = mix(c, aim * l / max(luma(aim), .02), .020 * Ticks);
	// Calm places: wide pools that wander, where light goes out sooner. The fine threads need something dark beside them.
	float pool = sin(u.x * 1.9 + 1.7 * sin(u.y * 1.3 + T * .09) - T * .06) * sin(u.y * 2.3 + 1.4 * sin(u.x * 1.1 - T * .07) + T * .05);
	float calm = smoothstep(.10, .85, pool) * .017 + smoothstep(.22, .02, r) * .10;
	c = c * pow(Keep - calm, Ticks) - .0012 * Ticks;
	// Bright places hold themselves back, so that the picture never fills up.
	c *= 1. - .060 * Ticks * smoothstep(.30, 2.0, l);
	o = vec4(Begin > .5 ? vec3(0.) : max(c, 0.), 1.);
}`,
		lines: [
			`${SCENE_SHADER_LIB}
in float across; in vec3 tint;
in float sheet, thread;
// The cloth is wide and even, the thread in it a third as wide.
void main() { float d = across * across; o = vec4(tint * (sheet * exp(-d * 4.) * (1. - d) + thread * exp(-d * 60.)), 1.); }`,
			`${SCENE_SHADER_LIB.replace("out vec4 o;", "")}
out float across, sheet, thread; out vec3 tint;
uniform float Points, Copy;
vec2 point(float i) {
	float x = i / Points, a = x * TAU, mode = mod(floor(Bt / 16.) + Sec, 3.);
	// The ring is closed: its last points run over into the first. Neighbors are averaged, or the edge would be torn.
	float w = 0., loud = 0.;
	for (int k = -5; k <= 5; k++) {
		float y = fract(x + float(k) * .0075), share = (6. - abs(float(k))) / 36.;
		w += share * mix(wave(y * .5), wave(y * .5 + .5), smoothstep(.8, 1., y) * (mode < .5 || mode > 1.5 ? 1. : 0.));
		loud += share * past(abs(fract(y * 2. + float(k) * .008) - .5) * 1.6 + .04, Copy * .06);
	}
	if (mode < .5) { float r = .34 + .10 * Copy + .16 * w + .20 * loud * loud; return vec2(cos(a), sin(a)) * r * rot(T * .1); }
	if (mode < 1.5) { vec2 p = vec2((x * 2. - 1.) * 1.35, w * .34 + (Copy - .5) * .3); return p * rot(T * .23 + Copy * 1.571); }
	float r = .20 + .52 * sqrt(sq(cos(a * 2.5 + T * .2)) + .012) * (.5 + .8 * loud) + .08 * w; return vec2(cos(a), sin(a)) * r * rot(-T * .13 + Copy);
}
void main() {
	float i = float(gl_InstanceID), x = float(gl_VertexID / 2), y = float(gl_VertexID % 2) * 2. - 1.;
	vec2 a = point(i), b = point(i + 1.), d = normalize(b - a + 1e-6), p = mix(a, b, x) + vec2(-d.y, d.x) * y * (.0115 + .004 * K);
	across = y;
	tint = pal(i / Points + Copy * .4 + T * .03 + Sec * .33) * (Copy < .5 ? 1. : .55);
	sheet = .05 + .27 * E + .34 * K;
	// A thread for every sixteenth: the rhythm is laid down in the flow as rings are in wood.
	thread = (.10 + .55 * E) * (.18 + 1.9 * pow(.5 + .5 * cos(TAU * Bt * 4.), 6.)) + 1.5 * K;
	gl_Position = vec4(R.x < R.y ? p * vec2(1., R.x / R.y) / .82 : p * vec2(R.y / R.x, 1.), 0., 1.);
}`,
		],
		sparks: `${SCENE_SHADER_LIB}
uniform sampler2D Old; uniform vec2 Struck;
void main() {
	vec2 u = centered(gl_FragCoord.xy); vec3 c = texture(Old, gl_FragCoord.xy / R).rgb;
	// Snares throw a handful of lights into the flow, hi-hats dust: once each, or they would leave rows of beads.
	for (int k = 0; k < 7; k++) { vec2 h = hash2(vec2(mod(Hits.y, 997.), float(k) + 3.)), d = u - (h * 2. - 1.) * vec2(R.x < R.y ? .8 : 1.4, .85); float l = length(d); c += pal(h.x + .3) * Struck.x * (.0007 / (.00007 + l * l) * smoothstep(.09, .0, l)); }
	vec2 g = u * 17., at = floor(g), h = hash2(at + mod(Hits.z, 997.)); c += pal(h.x) * Struck.y * step(.90, h.y) * exp(-sq(length(fract(g) - .3 - .4 * hash2(at + 5.)) * (7. + 5. * h.x))) * (2. + 3. * h.x);
	o = vec4(c, 1.);
}`,
		// The flow without its threads: what lies deep, and the folds of the cloth.
		soften: `${SCENE_SHADER_LIB}
uniform sampler2D Old; uniform float Reach;
void main() {
	vec2 q = gl_FragCoord.xy / vec2(textureSize(Old, 0)), e = Reach / vec2(textureSize(Old, 0)); vec3 sum = vec3(0.);
	if (Reach > 1.9) { q = gl_FragCoord.xy * 4. * e / Reach; for (int y = 0; y < 2; y++) for (int x = 0; x < 2; x++) sum += texture(Old, q + (vec2(x, y) - .5) * e).rgb * .25; }
	else for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) sum += texture(Old, q + vec2(x, y) * e).rgb * exp(-float(x * x + y * y) * .35) * .1167;
	o = vec4(sum, 1.);
}`,
		show: `${SCENE_SHADER_LIB}
uniform sampler2D Old, Soft;
float tall(vec2 q) { return log(1. + 3. * luma(texture(Old, q).rgb)); }
float fold(vec2 q) { return log(1. + 3. * luma(texture(Soft, q).rgb)); }
void main() {
	vec2 q = gl_FragCoord.xy / R, e = 1.25 / R * max(1., min(R.x, R.y) / 1000.), wide = 7. / vec2(textureSize(Soft, 0)) * .5, side = vec2(R.y / R.x, 1.);
	vec3 c = texture(Old, q).rgb, soft = texture(Soft, q).rgb;
	// Read as cloth under a lamp: threads give it a grain, folds a body.
	vec2 fine = vec2(tall(q + vec2(e.x, 0.)) - tall(q - vec2(e.x, 0.)), tall(q + vec2(0., e.y)) - tall(q - vec2(0., e.y)));
	vec2 body = vec2(fold(q + vec2(wide.x, 0.)) - fold(q - vec2(wide.x, 0.)), fold(q + vec2(0., wide.y)) - fold(q - vec2(0., wide.y)));
	float l = luma(c), here = tall(q);
	vec3 n = normalize(vec3(-fine * .8 - body * 1.5, .62)), lamp = normalize(vec3(-.55, .70, .50));
	// What stands higher towards the lamp throws a shadow, wide and soft.
	float shade = 0.;
	for (int i = 1; i <= 5; i++) { float s = float(i) * float(i) * .0045; shade = max(shade, fold(q + normalize(lamp.xy) * s * side * .5) - here - s * 1.2); }
	float lit = exp(-shade * 2.2), face = max(dot(n, lamp), 0.);
	vec3 deep = c * c / max(max(c.r, c.g), max(c.b, .02));
	vec3 lay = mix(deep, c, .45) * (.10 + 1.9 * face * face) * lit;
	// Silk shines along its folds, and more where it turns away.
	float shine = pow(max(dot(reflect(-lamp, n), vec3(0., 0., 1.)), 0.), 26.), rim = pow(1. - n.z, 2.5);
	lay += mix(c, vec3(l), .35) * shine * lit * 1.9 + (soft * .8 + mix(cb, cc, .5) * .03) * rim * .7;
	// Under the threads the flow goes on in the deep, out of focus: calm places are dark, not empty.
	vec3 under = texture(Soft, .5 + (q - .5) * .82 + .012 * vec2(sin(T * .07), cos(T * .09))).rgb;
	lay += under * under / (.35 + luma(under)) * .62 * exp(-l * 4.) + mix(cb, cc, .5) * (.004 + .010 * exp(-3. * dot(q - .5, q - .5)));
	o = vec4(lay * 1.35, 1.);
}`,
	},
	simulate(kit) {
		const holder = {};
		let hits = null;
		return {
			get targets() {
				return [holder.flow, holder.soft];
			},
			step() {},
			draw(target, inputs, settings, seconds) {
				const [width, height] = inputs.R;
				const begin = holder.flow ? 0 : 1;
				const flow = sized(holder, "flow", width, height, { pair: true });
				const ticks = Math.min(3, seconds * 60 * clamp(settings.speed, 0.25, 2));
				const keep = clamp(1 - 0.026 / settings.trail, 0.8, 0.993);
				const struck = (drum) => (hits && hits[drum] !== inputs.Hits[drum] ? 1 : 0);
				const Struck = [struck(1) * inputs.S, struck(2) * inputs.C];
				hits = [...inputs.Hits];
				const values = { ...inputs, Ticks: ticks, Keep: keep, Begin: begin, Struck };
				kit.pass("whirl:bend", flow.next, { ...values, Old: flow.old });
				flow.flip();
				kit.pass("whirl:sparks", flow.next, { ...values, Old: flow.old });
				flow.flip();
				for (let copy = 0; copy < 2; copy++)
					kit.pass("whirl:lines", flow.old, { ...values, Points: 480, Copy: copy }, { strips: 480, add: true });
				const soft = sized(holder, "soft", width >> 2, height >> 2, { pair: true });
				kit.pass("whirl:soften", soft.next, { ...values, Old: flow.old, Reach: 2 });
				soft.flip();
				for (const reach of [1, 1.8]) {
					kit.pass("whirl:soften", soft.next, { ...values, Old: soft.old, Reach: reach });
					soft.flip();
				}
				kit.pass("whirl:show", target, { ...inputs, Old: flow.old, Soft: soft.old });
			},
		};
	},
};
