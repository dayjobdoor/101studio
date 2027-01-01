// A reef that grows by itself: two substances spread and react with each other (Gray and Scott's model), as in corals and
// the coats of animals. Kicks plant new buds, the sound decides how it grows. A lens goes slowly over it, close enough to
// see the ribs on its walls and the polyps between them.

// Boulders under the folds, of whole waves as the sheet is.
const CORAL_MOUND = `float mound(vec2 x, float w) { vec2 q = x * TAU / vec2(w, 1.); return .050 * sin(q.x * 2. + .8 * sin(q.y)) * sin(q.y + 1.) + .030 * sin(q.y * 2. + q.x + 2.); }
`;

const SCENE_CORAL = {
	id: "coral",
	name: "サンゴ",
	note: "ひとりでに育つ模様。キックで種がまかれる",
	light: 1.0,
	steady: 0.6,
	lens: 0.011,
	inputs: "uniform sampler2D Skin; uniform vec3 Bud;",
	parts: {
		// The sheet has no rim: every side goes on at the other, so that the lens can go on for ever.
		grow: `${SCENE_SHADER_LIB}
uniform sampler2D Grown; uniform float Aspect, Begin; uniform vec4 Seed;
vec2 near_(ivec2 d) { ivec2 size = textureSize(Grown, 0); return texelFetch(Grown, (ivec2(gl_FragCoord.xy) + d + size) % size, 0).xy; }
void main() {
	vec2 size = vec2(textureSize(Grown, 0)), p = gl_FragCoord.xy / size, q = p * TAU;
	if (Begin > .5) {
		float n = noise(p * vec2(Aspect, 1.) * 13.) * .6 + noise(p * vec2(Aspect, 1.) * 31.) * .4;
		o = vec4(1., smoothstep(.54, .62, n) * .5, 0., 1.);
		return;
	}
	vec2 c = near_(ivec2(0, 0));
	vec2 spread = (near_(ivec2(1, 0)) + near_(ivec2(-1, 0)) + near_(ivec2(0, 1)) + near_(ivec2(0, -1))) * .2 + (near_(ivec2(1, 1)) + near_(ivec2(-1, 1)) + near_(ivec2(1, -1)) + near_(ivec2(-1, -1))) * .05 - c;
	// Maps of whole waves: where it is fed more it grows long folds, where less it splits into buds; and where the
	// substances spread less, all of it is finer. The maps drift, and the bass pulls at them.
	float kind = .5 + .27 * sin(q.x + 1.6 * sin(q.y + T * .021) - T * .017) + .23 * sin(q.y * 2. - q.x + 1.3 * sin(q.x + T * .013));
	float fine = .5 + .30 * sin(q.x - q.y + 1.5 * sin(q.y * 2. + 2.)) + .20 * sin(q.x * 2. + q.y * 2. + 4.);
	float feed = mix(.034, .0525, kind) + .002 * (M - .4), kill = mix(.0607, .0628, kind) - .0005 * B;
	spread *= mix(.42, 1., fine);
	float a = c.x, b = c.y, react = a * b * b;
	a += .97 * spread.x - react + feed * (1. - a);
	b += .485 * spread.y + react - (kill + feed) * b;
	// Buds: a handful of dots no wider than a fold, so that they grow on instead of leaving a hole.
	if (Seed.w > 0.) {
		vec2 d = p - Seed.xy; d = (d - round(d)) * vec2(Aspect, 1.) / Seed.z;
		float a5 = atan(d.y, d.x), r5 = length(d), t5 = TAU / 5., k5 = mod(a5 + Seed.w, t5) - t5 * .5;
		float bud = min(r5, length(vec2(cos(k5), sin(k5)) * r5 - vec2(2.6, 0.)));
		b = max(b, .55 * smoothstep(1., .5, bud));
	}
	o = vec4(clamp(a, 0., 1.), clamp(b, 0., 1.), 0., 1.);
}`,
		// What the light needs to know of it: \`r\` its height, \`g\` that of its surroundings, \`b\` ribs that run down its walls, \`a\` the boulder it is on.
		skin: `${SCENE_SHADER_LIB}
uniform sampler2D Grown;
${CORAL_MOUND}
float level(vec2 p) {
	vec2 size = vec2(textureSize(Grown, 0)), g = p * size - .5, i = floor(g), f = g - i;
	vec2 w0 = (1. - f) * (1. - f) * (1. - f) / 6., w1 = 2. / 3. - f * f * (1. - .5 * f), w3 = f * f * f / 6., s0 = w0 + w1, s1 = 1. - s0;
	vec2 a = (i - .5 + w1 / s0) / size, b = (i + 1.5 + w3 / s1) / size;
	return (texture(Grown, a).y * s0.x + texture(Grown, vec2(b.x, a.y)).y * s1.x) * s0.y + (texture(Grown, vec2(a.x, b.y)).y * s0.x + texture(Grown, b).y * s1.x) * s1.y;
}
void main() {
	vec2 size = vec2(textureSize(Grown, 0)), p = gl_FragCoord.xy / (size * 2.), e = 1. / size;
	float h = level(p), sum = 0.;
	vec2 slope = vec2(texture(Grown, p + vec2(e.x, 0.)).y - texture(Grown, p - vec2(e.x, 0.)).y, texture(Grown, p + vec2(0., e.y)).y - texture(Grown, p - vec2(0., e.y)).y);
	for (int i = 0; i < 10; i++) { float a = float(i) * 2.39996, r = 2. + float(i) * 1.6; sum += texture(Grown, p + vec2(cos(a), sin(a)) * r * e).y; }
	// Even noise drawn out along the slope is ribs, as on the walls of a brain coral. The table repeats with the sheet.
	vec2 way = slope / (length(slope) + .004), cells = size.x > size.y ? vec2(512., 256.) : vec2(256., 512.); float ribs = 0.;
	for (int i = -3; i <= 3; i++) ribs += texture(Grain2, (p + way * float(i) * 1.05 * e) * cells / 256.).r;
	ribs = (ribs / 7. - .5) * 4.;
	// They end below the crest: there the two walls' ribs would meet as teeth. A fold has two lips and a groove between them.
	float up = clamp(h / .36, 0., 1.); ribs *= smoothstep(.015, .07, length(slope)) * smoothstep(.90, .35, up);
	o = vec4(sq(1. - sq(1. - up)) - .30 * smoothstep(.72, 1.08, h / .36), sum / 10. / .36, clamp(ribs, -1., 1.), mound(p * vec2(size.x / size.y, 1.), size.x / size.y));
}`,
	},
	paint: `
const float RIDGE = .030;
float wideOf() { vec2 s = vec2(textureSize(Skin, 0)); return s.x / s.y; }
${CORAL_MOUND}float ground(vec2 x, float w, float lod) { return dot(textureLod(Skin, x / vec2(w, 1.), lod).ra, vec2(RIDGE, 1.)); }
// Sunlight bent by waves far above: bright threads that wander over the ground.
float threads(vec2 x) {
	vec2 q = x * 9.; float s = 0., t = T * .55;
	for (int i = 0; i < 3; i++) { q += vec2(sin(q.y * 1.3 + t), cos(q.x * 1.1 - t * .8)) * .9; s += 1. / (1. + 9. * abs(sin(q.x + q.y * .4))); q = rot(1.1) * q * 1.18 + 2.; }
	return s * s * .38;
}
// The skin through a curve instead of from point to point: a crest that runs askew to the points would be a stair.
vec4 smoothly(vec2 p, float lod) {
	vec2 size = vec2(textureSize(Skin, 0)), g = p * size - .5, i = floor(g), f = g - i;
	vec2 w0 = (1. - f) * (1. - f) * (1. - f) / 6., w1 = 2. / 3. - f * f * (1. - .5 * f), w3 = f * f * f / 6., s0 = w0 + w1, s1 = 1. - s0;
	vec2 a = (i - .5 + w1 / s0) / size, b = (i + 1.5 + w3 / s1) / size;
	return (textureLod(Skin, a, lod) * s0.x + textureLod(Skin, vec2(b.x, a.y), lod) * s1.x) * s0.y + (textureLod(Skin, vec2(a.x, b.y), lod) * s0.x + textureLod(Skin, b, lod) * s1.x) * s1.y;
}
vec4 paint(vec2 frag) {
	vec2 u = centered(frag); float w = wideOf(), tall = R.x < R.y ? 1. : 0.;
	vec2 at = vec2(w * fract(T * .0070 / w), fract(T * .0098)), head = vec2(sin(T * .031) * .35, 1.); head = normalize(head);
	float high = .40 + .03 * sin(T * .05) - .010 * K;
	vec3 ro = vec3(at.x, high, at.y), rd = lookAt(ro, vec3(at.x + head.x * .40, 0., at.y + head.y * .40) - vec3(0., .10, .04) * tall, u, 1.75 - .15 * tall, .06 * sin(T * .037));
	vec3 sun = normalize(vec3(-.70, .46, .55)), water = cc * .006 + vec3(.002, .005, .010);
	float pixel = 2. / (min(R.x, R.y) * 1.75) * 720.;
	// Down to the highest a fold can reach, then on by a share of the height above the ground.
	float t = max((.115 - ro.y) / min(rd.y, -.02), 0.), end = 2.2, last = t; bool hit = false;
	for (int i = 0; i < 28; i++) {
		vec3 x = ro + rd * t; float d = x.y - ground(x.xz, w, log2(max(t * pixel, 1.)));
		if (d < .0004 * t) break;
		last = t; t += max(d * .60, .0010 + .0006 * t);
		if (t > end) break;
	}
	// A ray that ran out of steps grazes a fold: it is as good as there.
	hit = t < end; float lod = log2(max(t * pixel, 1.));
	if (hit) for (int i = 0; i < 4; i++) { float half_ = (last + t) * .5; vec3 x = ro + rd * half_; if (x.y < ground(x.xz, w, lod)) t = half_; else last = half_; }
	vec3 x = ro + rd * t; vec2 p = x.xz / vec2(w, 1.);
	vec4 skin = smoothly(p, lod);
	float h = skin.r, around = skin.g, e = max(.0014, t * pixel / 720. * .8);
	#define up_(d) (mound(x.xz + d, w) + dot(textureLod(Skin, (x.xz + d) / vec2(w, 1.), lod).rb, vec2(RIDGE, .0008)))
	// Four looks askew, each between the points: their slope has no steps, as straight ones would.
	float ne = up_(vec2(e)), nw = up_(vec2(-e, e)), se = up_(vec2(e, -e)), sw = up_(vec2(-e));
	vec3 n = normalize(vec3(nw + sw - ne - se, 4. * e, se + sw - ne - nw));
	// Grain of the skin, two sizes, where it is near enough to be seen.
	float grain = smoothstep(1.2, .3, t); vec2 g1 = x.xz * 420., g2 = x.xz * 1100.;
	n = normalize(n + grain * (.16 * (vec3(noise(g1), .5, noise(g1 + 31.)) - .5) + .10 * (vec3(noise(g2), .5, noise(g2 + 17.)) - .5)));
	// Shadow: what stands towards the sun, soft as the way is long. Folds let some of it through.
	float shade = 0., s = .0028 * (.7 + .6 * dither(frag));
	for (int i = 0; i < 7; i++) { vec3 y = x + sun * s; shade = max(shade, (ground(y.xz, w, lod + 1.) - y.y) / (s * .30 + .0016)); s *= 1.6; }
	float lit = 1. - smoothstep(-.35, 1., shade), open_ = clamp(1.0 - (around - h) * 1.5 - around * .30, .04, 1.);
	float region = .5 + .5 * sin(p.x * TAU + 2. * sin(p.y * TAU)), top = smoothstep(.25, .85, h);
	float tone = spec(.08 + .84 * (.5 + .5 * sin(p.x * TAU * 2. + sin(p.y * TAU * 2.) * 1.5))); tone = smoothstep(.45, 1., tone);
	vec3 flesh = pal(.02 + .24 * region + Sec * .33), glow = pal(.42 + .20 * region + Sec * .33); glow *= sqrt(glow) / sqrt(max(max(glow.r, glow.g), max(glow.b, .05)));
	vec3 rich = flesh * flesh / max(max(flesh.r, flesh.g), max(flesh.b, .05));
	vec3 base = mix(mix(glow, rich, .5) * .05, mix(flesh, rich, .35) * .70, smoothstep(.12, .6, h)) * (.80 + .35 * noise(x.xz * 60.) + .34 * skin.b);
	vec3 view = -rd; float nl = dot(n, sun), fres = pow(1. - max(dot(n, view), 0.), 5.);
	float net = threads(x.xz + x.y), key = 2.5 * (.50 + .75 * net + .35 * K);
	// The light comes down in a wide pool, so that the picture has a middle.
	vec2 pool = x.xz - at - head * .50; key *= .16 + .84 * exp(-dot(pool, pool) * 3.4);
	vec3 c = base * max(nl, 0.) * lit * key * 1.5;
	// Under the skin light wanders on: the shaded side of a fold is not grey but deeper in color.
	c += rich * (max(nl * .5 + .5, 0.) * (.10 + .90 * lit) * .24 + .55 * pow(max(dot(rd, sun), 0.), 2.) * top) * key * .42 * open_;
	c += base * (n.y * .5 + .5) * open_ * (cb * .10 + cc * .07 + .02);
	// Wet: the sun as a small sharp light and a wide one, and the bright water above in every edge that turns away.
	c += (ggx(n, view, sun, .17) * .20 + ggx(n, view, sun, .42) * .16) * lit * key * mix(vec3(1.), flesh, .25);
	c += fres * open_ * (mix(cc, vec3(1.), .4) * .30 + .04) * smoothstep(-.2, .8, reflect(rd, n).y);
	// The valleys glow of themselves, each stretch with its tone; a ring of it runs out from where the kick planted.
	vec2 off = p - Bud.xy; off = (off - round(off)) * vec2(w, 1.);
	float ring = exp(-sq((length(off) - Bud.z * .75) * 13.)) * exp(-Bud.z * 2.2);
	float valley = sq(1. - smoothstep(.0, .55, h)) * smoothstep(.05, .45, around), inner = .004 + .03 * B + .30 * tone * tone + 1.3 * ring;
	c += glow * valley * inner * (.35 + 1.3 * sq(noise(x.xz * 150.))) + base * glow * (1. - h) * inner * 2.2 + mix(flesh, glow, .5) * top * ring * .25;
	// Polyps sit on the walls; the hi-hat opens some of them, others with every hit.
	vec2 g = x.xz * 74., cell = floor(g); vec3 dots = vec3(0.);
	for (int k = 0; k < 4; k++) {
		vec2 c0 = cell + vec2(k & 1, k >> 1) - step(fract(g), vec2(.5)), wrap = mod(c0, vec2(floor(74. * w), 74.)), r2 = hash2(wrap);
		vec2 spot = c0 + .25 + .5 * r2; float where_ = textureLod(Skin, spot / 74. / vec2(w, 1.), 0.).r;
		float sits = smoothstep(.16, .04, where_), opened = step(.72, hash(wrap + mod(Hits.z, 97.) * 1.7)) * C;
		float size = .17 + .13 * r2.x + .18 * opened, d = length(g - spot) / size;
		dots += sits * (smoothstep(1., .55, d) * mix(glow, vec3(luma(glow) + .3), .45) * (.05 + .10 * r2.y + 2.4 * opened) + exp(-d * d * .35) * glow * opened * .5);
	}
	c += dots * smoothstep(1.5, .5, t);
	// Water takes the far away, warm colors first; the snare lights the haze.
	float fog = 1. - exp(-sq(max(t - .42, 0.) * 1.7));
	vec3 haze = water * (1. + 1.2 * S) + cc * .014 * (1. + .8 * E) * smoothstep(-.9, -.1, rd.y);
	c = mix(hit ? c : haze, haze, hit ? fog : 1.);
	float sharp = .52 + .05 * sin(T * .07);
	return vec4(c * 1.05, hit ? clamp(abs(t - sharp) / t * 1.9 - .10, 0., 1.) : 1.);
}`,
	simulate(kit) {
		const { gl } = kit;
		let grown = null;
		let skin = null;
		let of = "";
		let planted = -1;
		let turns = 0;
		let bud = [0.5, 0.5, 9];
		return {
			get targets() {
				return [grown, skin];
			},
			pictures: () => ({ Skin: skin, Bud: bud }),
			step(inputs, steps) {
				const wide = inputs.R[0] >= inputs.R[1];
				const [width, height] = wide ? [640, 360] : [360, 640];
				const values = { ...inputs, Aspect: width / height, Seed: [0, 0, 0.02, 0], Begin: 0 };
				if (of !== `${width}`) {
					kit.drop(grown, skin);
					of = `${width}`;
					grown = kit.pair(width, height, "exact", { repeat: true });
					skin = kit.target(width * 2, height * 2, "hdr", { repeat: true });
					gl.bindTexture(gl.TEXTURE_2D, skin.texture);
					gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
					kit.pass("coral:grow", grown.old, { ...values, Grown: grown.next, Begin: 1 });
					steps = 364;
				}
				const kicks = inputs.Hits[0];
				bud[2] += steps < 60 ? steps / 60 : 0;
				for (let i = 0; i < steps * 5; i++) {
					let seed = values.Seed;
					if (planted !== kicks && i === 0) {
						if (planted >= 0) {
							// Before the lens, which moves over the sheet: the places \`paint\` looks at.
							const turn = kicks * 2.399963;
							const far = 0.05 + 0.2 * ((kicks * 0.618034) % 1);
							const aspect = width / height;
							const x = (inputs.T * 0.007) / aspect + (Math.cos(turn) * far * 1.3) / aspect;
							const y = inputs.T * 0.0098 + 0.36 + Math.sin(turn) * far;
							bud = [mod(x, 1), mod(y, 1), 0];
							seed = [bud[0], bud[1], 0.0085, 1 + (kicks % 7)];
						}
						planted = kicks;
					}
					kit.pass("coral:grow", grown.next, { ...values, Grown: grown.old, Seed: seed });
					grown.flip();
				}
				// It changes slowly: its light is worked out for every other step.
				turns += steps;
				if (turns < 2) return;
				turns = 0;
				kit.pass("coral:skin", skin, { ...values, Grown: grown.old });
				gl.bindTexture(gl.TEXTURE_2D, skin.texture);
				gl.generateMipmap(gl.TEXTURE_2D);
			},
		};
	},
};
