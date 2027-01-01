// Ink in water, as a macro film shows it: a flowing sheet of fluid, computed on the graphics chip (Jos Stam's method). Each
// kick, snare and hi-hat lets ink in and pushes the water; the bass stirs it. The sheet has no rim: what leaves on one side
// comes back on the other, outside the picture. It is seen three times, as three depths: sharp in the middle, out of
// focus behind and close before the lens.

const INK_LIB = `
uniform sampler2D Flow, Ink, Push, Curl, Soft, Wide;
uniform vec2 Cell;                       // one cell of the flow, as a share of the picture
uniform float Aspect;
vec2 place() { return gl_FragCoord.xy / vec2(textureSize(Flow, 0)); }
// The way from a drop to a point, the short way round the sheet; the sheet's height is 1.
vec2 wayFrom(vec2 p, vec2 at) { vec2 w = p - at; w -= round(w); w.x *= Aspect; return w; }
`;
// Folded sheets of the three inks, bent by whole waves only, so that the sides fit together; `t` folds them otherwise.
const INK_SHEETS = `vec3 sheets(vec2 p, float t) {
	vec2 a = p * TAU, w = a + vec2(sin(a.y + 1. + t) + .5 * sin(a.x * 2. - a.y + 2.), sin(a.x + 4. - t * .7) + .5 * sin(a.y * 2. + a.x + t * 1.3)) * .9;
	w += .28 * vec2(sin(w.y * 3. + 1.), sin(w.x * 3. + 2.));
	return smoothstep(.25, .95, vec3(sin(w.x + w.y), sin(w.y * 2. - w.x + 2.), sin(w.x * 2. + w.y + 4.4)));
}`;
const inkPart = (body) => `${SCENE_SHADER_LIB}${INK_LIB}${body}`;
const INK_DROPS = ["A", "B", "C", "D", "E"];
const inkDropInputs = (kind, name) => `uniform ${kind} ${INK_DROPS.map((drop) => name + drop).join(", ")};`;

const SCENE_INK = {
	id: "ink",
	name: "インク",
	note: "太鼓のひと打ちごとに、水へインクが落ちる",
	light: 1.4,
	steady: 0.45,
	parts: {
		// Ink of three colors lies in the water from the start, in folded sheets: no moment of the scene is empty.
		begin: inkPart(
			`${INK_SHEETS} void main() { o = vec4(sheets(gl_FragCoord.xy / vec2(textureSize(Ink, 0)), 0.) * vec3(1.5, 1.4, .9), 0.); }`,
		),
		// The water carries itself and slows down.
		carry: inkPart(`uniform float Keep;
void main() { vec2 p = place(), v = texture(Flow, p).xy; o = vec4(texture(Flow, p - v * Cell).xyz * Keep, 1.); }`),
		curl: inkPart(
			`void main() { vec2 p = place(); o = vec4(texture(Flow, p + Cell * vec2(1., 0.)).y - texture(Flow, p - Cell * vec2(1., 0.)).y - texture(Flow, p + Cell * vec2(0., 1.)).x + texture(Flow, p - Cell * vec2(0., 1.)).x, 0., 0., 1.); }`,
		),
		// Small whirls that the coarse cells swallow are given back; then the drops push, the ink sinks, and the bass stirs.
		stir: inkPart(`${inkDropInputs("vec4", "Drop")} ${inkDropInputs("vec3", "Power")}
vec2 push_(vec2 p, vec4 d, vec3 power) { vec2 w = wayFrom(p, d.xy); return exp(-dot(w, w) / (d.z * d.z)) * (power.xy + w / d.z * power.z); }
void main() {
	vec2 p = place(), v = texture(Flow, p).xy;
	float l = abs(texture(Curl, p - Cell * vec2(1., 0.)).x), r = abs(texture(Curl, p + Cell * vec2(1., 0.)).x), b = abs(texture(Curl, p - Cell * vec2(0., 1.)).x), t = abs(texture(Curl, p + Cell * vec2(0., 1.)).x), c = texture(Curl, p).x;
	vec2 up = vec2(r - l, t - b);
	v += up.yx * vec2(1., -1.) / (length(up) + .02) * clamp(c, -5., 5.) * .085;
	v += push_(p, DropA, PowerA) + push_(p, DropB, PowerB) + push_(p, DropC, PowerC) + push_(p, DropD, PowerD) + push_(p, DropE, PowerE);
	// Ink is a little heavier than water: dense ink falls through thin and rolls up into caps.
	float d = dot(texture(Soft, p).rgb, vec3(1.));
	v.y -= .030 * (min(d, 3.) - .8);
	// Wide slow currents, made of whole waves so that the sheet's sides fit; the song's parts turn them.
	vec2 a = p * TAU; float t1 = T * .11 + Sec * 1.7;
	vec2 wind = vec2(cos(a.y + t1) + .7 * cos(a.y * 2. - a.x + t1 * 1.3), cos(a.x - t1 * .8) + .7 * cos(a.x * 2. + a.y + t1 * 1.1));
	v += wind * (.010 + .045 * B);
	v -= .02 * v * smoothstep(3., 12., length(v));
	o = vec4(clamp(v, -30., 30.), 0., 1.);
}`),
		spread: inkPart(
			`void main() { vec2 p = place(); o = vec4(.5 * (texture(Flow, p + Cell * vec2(1., 0.)).x - texture(Flow, p - Cell * vec2(1., 0.)).x + texture(Flow, p + Cell * vec2(0., 1.)).y - texture(Flow, p - Cell * vec2(0., 1.)).y), 0., 0., 1.); }`,
		),
		press: inkPart(
			`void main() { vec2 p = place(); o = vec4((texture(Push, p + Cell * vec2(1., 0.)).x + texture(Push, p - Cell * vec2(1., 0.)).x + texture(Push, p + Cell * vec2(0., 1.)).x + texture(Push, p - Cell * vec2(0., 1.)).x - texture(Curl, p).x) * .25, 0., 0., 1.); }`,
		),
		settle: inkPart(
			`void main() { vec2 p = place(); vec2 v = texture(Flow, p).xy; o = vec4(v - .5 * vec2(texture(Push, p + Cell * vec2(1., 0.)).x - texture(Push, p - Cell * vec2(1., 0.)).x, texture(Push, p + Cell * vec2(0., 1.)).x - texture(Push, p - Cell * vec2(0., 1.)).x), 0., 1.); }`,
		),
		// Ink goes with the water, thins out, and comes in with the drops. A second look back sharpens it (MacCormack).
		// \`rgb\` is how much there is of each of the three inks, not a color: so they meet without turning to mud. \`a\` is how
		// fresh the ink is.
		dye: inkPart(`${INK_SHEETS} ${inkDropInputs("vec4", "Drop")} ${inkDropInputs("vec3", "Tint")} uniform float Ticks;
vec4 drop_(vec2 p, vec4 d, vec3 tint) {
	vec2 w = wayFrom(p, d.xy);
	float l = length(w) / d.z;
	if (d.w <= 0. || l > 1.6) return vec4(0.);
	// Its rim is uneven, and it comes in strands, not as an even disc.
	vec2 g = rot(d.x * 9.) * w / d.z; float n = fbm(vec3(g * 1.9 + d.xy * 70., Ticks * .02)), fine = noise(vec3(g * 5.5 + 40., Ticks * .04));
	float heart = smoothstep(1.1, .35, l + (n - .5) * 1.7) * (.12 + 2.6 * sq(fine) * (.4 + 1.2 * n));
	return vec4(tint, 1.) * d.w * heart;
}
void main() {
	vec2 size = vec2(textureSize(Ink, 0)), p = gl_FragCoord.xy / size, flow = texture(Flow, p).xy, e = 1. / size;
	// Turbulence finer than the cells of the flow, as strong as the water is wild there: fronts wrinkle instead of blurring.
	vec2 g = p * vec2(Aspect, 1.) * 34.; float wild = min(abs(texture(Curl, p).x) * .5 + length(flow) * .22, 1.3), t = T * .35;
	flow += wild * .34 * (vec2(noise(vec3(g, t)), noise(vec3(g.yx + 17.3, t + 20.))) - .5);
	flow += wild * .20 * (vec2(noise(vec3(g * 2.3 + 5., t * 1.7)), noise(vec3(g.yx * 2.3 + 31.7, t * 1.7 + 9.))) - .5);
	vec2 v = flow * Cell, back = p - v;
	vec4 there = texture(Ink, back), again = texture(Ink, back + texture(Flow, back).xy * Cell), here = texture(Ink, p);
	vec4 a = texture(Ink, back + e * vec2(-.5, -.5)), b = texture(Ink, back + e * vec2(.5, -.5)), c = texture(Ink, back + e * vec2(-.5, .5)), d = texture(Ink, back + e * vec2(.5, .5));
	vec4 ink = clamp(there + .5 * (here - again), min(min(a, b), min(c, d)), max(max(a, b), max(c, d)));
	// Dense ink thins out sooner than veils: the picture never fills up, and never empties.
	float all = ink.x + ink.y + ink.z;
	// In silence it hangs in the water almost for good.
	float loss = .05 + .95 * min(E * 1.6, 1.);
	// Where a wide part of the water runs empty, ink stays, and more seeps in from the deep in strands, until there is
	// enough again: the drums alone would leave a side of the picture bare now and then.
	float bare = smoothstep(.50, .14, dot(texture(Wide, p).rgb, vec3(1.)));
	loss *= 1. - .7 * bare;
	ink.rgb *= 1. - loss * (.0054 + .0035 * clamp(all - .8, 0., 3.));
	// The last breath of a veil goes, or a haze would lie over everything.
	ink.rgb = max(ink.rgb - .00035 * loss, 0.);
	ink.a *= .965;
	if (bare > 0.) { vec2 f = p * vec2(Aspect, 1.); float strand = fbm(vec3(f * 7., T * .05)); ink.rgb += sheets(p + .05 * (strand - .5), T * .09) * bare * (.004 + .028 * min(E * 1.6, 1.)) * smoothstep(.46, .66, strand); }
	ink += drop_(p, DropA, TintA) + drop_(p, DropB, TintB) + drop_(p, DropC, TintC) + drop_(p, DropD, TintD) + drop_(p, DropE, TintE);
	o = clamp(ink, vec4(0.), vec4(5., 5., 5., 2.));
}`),
		// The same ink seen without its detail: for the depths out of focus, wide shadows, and its weight.
		soften: inkPart(`uniform float Reach;
void main() {
	vec2 size = vec2(textureSize(Soft, 0)), p = gl_FragCoord.xy / size; vec4 sum = vec4(0.);
	for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) { vec2 at = p + (vec2(x, y) - 1.5) * Reach / size; sum += Reach < .5 ? texture(Ink, at) : texture(Soft, at); }
	o = sum / 16.;
}`),
		// How much ink lies in a wide part of the water, on a handful of points.
		survey: inkPart(`void main() {
	vec2 p = gl_FragCoord.xy / vec2(textureSize(Wide, 0)), reach = vec2(.30 / Aspect, .30) * min(Aspect, 1.) ; vec4 sum = vec4(0.);
	for (int y = 0; y < 6; y++) for (int x = 0; x < 6; x++) sum += min(texture(Soft, p + (vec2(x, y) - 2.5) / 2.5 * reach), 1.);
	o = sum / 36.;
}`),
		show: inkPart(`
float amount(vec2 p) { return dot(texture(Ink, p).rgb, vec3(1.)); }
// The small picture without its cells: the chip's blending of four looks.
vec4 softly(vec2 p) {
	vec2 size = vec2(textureSize(Soft, 0)), g = p * size - .5, i = floor(g), f = g - i;
	vec2 w0 = (1. - f) * (1. - f) * (1. - f) / 6., w1 = 2. / 3. - f * f * (1. - .5 * f), w3 = f * f * f / 6., s0 = w0 + w1, s1 = 1. - s0;
	vec2 a = (i + .5 - 1. + w1 / s0) / size, b = (i + .5 + 1. + w3 / s1) / size;
	return (texture(Soft, a) * s0.x + texture(Soft, vec2(b.x, a.y)) * s1.x) * s0.y + (texture(Soft, vec2(a.x, b.y)) * s0.x + texture(Soft, b) * s1.x) * s1.y;
}
// Which ink is seen where several meet: the one there is most of, with a narrow seam.
vec3 hueOf(vec3 a) { a = a * a * a + 1e-6; return (ca * a.x + cb * a.y + cc * a.z) / (a.x + a.y + a.z); }
// Light that went through ink: what the ink does not have is swallowed.
vec3 through(vec3 hue, float d) { vec3 h = hue / max(max(hue.r, hue.g), max(hue.b, 1e-3)); return exp(-d * (1.12 - h)); }
void main() {
	vec2 q = (gl_FragCoord.xy + Jit) / R, m = q - .5, wide = vec2(Aspect, 1.);
	vec2 sway = vec2(sin(T * .043), cos(T * .037)) * .012;
	// A lamp stands behind the glass; it wanders, and each part of the song has it elsewhere.
	float side = Sec * 2.4 + T * .03;
	vec2 lamp = vec2(.24 * cos(side), .10 + .16 * sin(side * 1.3)), tol = (lamp - m) * wide;
	float r = length(tol), pool = .62 * exp(-r * r * 3.6) + .38 * exp(-r * r * .8), power = .55 + .45 * E + .55 * K;
	// Its light has the coolest of the three colors: warm ink stands out before it.
	#define cool(k) sq(sq((k.b + .02) / (k.r + k.g + k.b + .06)))
	vec3 glowing = mix(cc, (ca * cool(ca) + cb * cool(cb) + cc * cool(cc)) / (cool(ca) + cool(cb) + cool(cc)), .75);
	// The water before it is never black: slow clouds of light go through it.
	float cloud = .5 + .25 * sin(m.x * wide.x * 2.6 + 1.3 * sin(m.y * 2.1 + T * .07) + T * .11) + .25 * sin(m.y * 3.1 - m.x * 1.7 - T * .09);
	vec3 light = glowing * (pool * .19 + .022 + .034 * cloud) * power;

	// Far behind: the sheet turned over and farther away.
	vec4 back = softly(.5 - m * 1.55 + sway * .4 + .21);
	float bd = dot(back.rgb, vec3(1.)); bd *= smoothstep(.15, 1., bd);
	vec3 bh = hueOf(back.yzx), c = light * through(bh, bd * 1.5) * exp(-bd * .35) + bh * (1. - exp(-bd * .8)) * exp(-bd * .5) * (.004 + .075 * pool) * power;

	// The middle, sharp.
	vec2 p = .5 + m * (.90 - .012 * K) + sway;
	vec4 ink = texture(Ink, p), body = softly(p);
	vec2 e = 1.2 / vec2(textureSize(Ink, 0)), es = 2.2 / vec2(textureSize(Soft, 0));
	float d = ink.x + ink.y + ink.z, bulk = dot(body.rgb, vec3(1.));
	#define tall(q) log(1. + 2.6 * amount(q))
	vec2 fine = vec2(tall(p + vec2(e.x, 0.)) - tall(p - vec2(e.x, 0.)), tall(p + vec2(0., e.y)) - tall(p - vec2(0., e.y)));
	vec2 big = vec2(dot(softly(p + vec2(es.x, 0.)).rgb - softly(p - vec2(es.x, 0.)).rgb, vec3(1.)), dot(softly(p + vec2(0., es.y)).rgb - softly(p - vec2(0., es.y)).rgb, vec3(1.)));
	vec2 em = e * 4.5, middle = vec2(tall(p + vec2(em.x, 0.)) - tall(p - vec2(em.x, 0.)), tall(p + vec2(0., em.y)) - tall(p - vec2(0., em.y)));
	vec3 n = normalize(vec3(-fine * 1.6 - middle * .75 - big * 1.0, .55));
	// The key comes from above, before the glass. What stands between a point and it takes its light: the ink gets bodies.
	vec2 key = normalize(vec2(-.55, .83)); float shade = 0., step_ = .0035, start = .75 + .5 * dither(gl_FragCoord.xy);
	for (int i = 0; i < 9; i++) { float s = step_ * start; shade += max(amount(p + key * s / wide) - d * .35, 0.) * step_; start += 1.; step_ *= 1.36; start = start * .82; }
	float lit = exp(-shade * 34.), face = max(dot(n, normalize(vec3(key, .5))), 0.);
	vec3 hue = hueOf(ink.rgb), deep = hue * mix(vec3(1.), hue / max(max(hue.r, hue.g), max(hue.b, 1e-3)), .7);
	float solid = smoothstep(.05, 1.1, d) * (1. - exp(-d * 1.6)), folded = clamp(1. - (bulk - d) * .9, .12, 1.3);
	// From behind: veils shine in their color, cores stand dark before the lamp.
	c *= through(hue, d * d * 2.4 / (d + .25)) * exp(-d * .55);
	float edge = max(dot(n.xy, normalize(tol + 1e-4)), 0.);
	float veil = (1. - exp(-d * 1.3)) * smoothstep(.0, .5, d);
	c += hue * veil * exp(-d * 1.5) * (.006 + .62 * pool + .8 * edge * exp(-r * r * 1.6)) * power;
	c += deep * solid * (sq(face) * lit * 2.7 + .012) * folded * (.7 + .4 * E);
	// Where a fold turns to the key it shines, paler than its color, as fine pigment does.
	c += mix(hue, vec3(luma(hue) + .25), .45) * solid * pow(face, 14.) * lit * .8;
	// Fresh ink carries the light of its hit.
	c += hue * solid * ink.a * (.06 + 1.1 * face * lit) * .6;

	// Close before the lens, a veil far out of focus.
	vec4 near_ = softly(.5 + m * rot(.5) * .42 + vec2(.37, .13) + sway * 3.);
	float nd = max(dot(near_.rgb, vec3(1.)) - .75, 0.); vec3 nh = hueOf(near_.zxy);
	c = c * through(nh, nd * .55) * exp(-nd * .25) + nh * (1. - exp(-nd * .5)) * (.003 + .045 * pool) * power;
	o = vec4(c, 1.);
}`),
	},
	simulate(kit) {
		const flowSize = (aspect) => (aspect > 1 ? [Math.round(256 * aspect), 256] : [256, Math.round(256 / aspect)]);
		let of = "";
		let flow;
		let ink;
		let push;
		let curl;
		let soft;
		let wide;
		let ticks = 0;
		let seen = null;
		/** For each drum: how many steps its last drop has been running in. */
		const ages = [99, 99, 99];
		const kinds = [
			{ size: 0.09, thick: 0.8, force: 2.8, ring: 0.05, runs: 13 },
			{ size: 0.055, thick: 0.8, force: -2.6, ring: 0.1, runs: 8 },
			{ size: 0.017, thick: 0.6, force: 2.4, ring: 0, runs: 6 },
		];
		const drops = (inputs) => {
			const { Hits: hits, T: time } = inputs;
			const tintOf = (n) => [0, 1, 2].map((i) => (i === n % 3 ? 1 : 0));
			const made = kinds.map(({ size, thick, force, ring, runs }, which) => {
				if (seen && hits[which] !== seen[which]) ages[which] = 0;
				const age = ages[which]++;
				const on = age < runs ? 1 - age / runs : 0;
				// Golden steps over the picture: each drop lands away from the last ones, and is shot towards its middle.
				const n = hits[which] + which * 40;
				const x = 0.12 + 0.76 * ((n * 0.618034) % 1);
				const y = 0.2 + 0.68 * ((n * 0.754878 + which * 0.31) % 1);
				const turn = Math.atan2(0.42 - y, 0.5 - x) + 1.1 * Math.sin(n * 2.4);
				const [ax, ay] = [Math.cos(turn), Math.sin(turn)];
				// The nozzle runs along with its jet: a plume, not a blot.
				const gone = Math.min(age, runs) * 0.005;
				return [
					[x + ax * gone, y + ay * gone, size * (0.45 + (0.75 * age) / runs), on * thick],
					[ax * force * on, ay * force * on, ring * on],
					tintOf(hits[which] + which),
				];
			});
			seen = [...hits];
			// Two brushes go on drawing all the time, louder with the voice.
			for (const [k, level] of [inputs.M, inputs.H].entries()) {
				const a = time * (0.37 + 0.11 * k) + k * 3;
				const pen = [0.5 + 0.4 * Math.sin(a), 0.55 + 0.36 * Math.sin(a * 1.37 + 1 + k)];
				const way = [Math.cos(a), Math.cos(a * 1.37 + 1 + k)].map((x) => x * (0.1 + 0.25 * level));
				made.push([[...pen, 0.032 - 0.01 * k, 0.09 + 0.2 * level], [...way, 0], tintOf(Math.floor(time / 6) + k)]);
			}
			return Object.fromEntries(
				made.flatMap(([place, power, tint], i) => [
					["Drop" + INK_DROPS[i], place],
					["Power" + INK_DROPS[i], power],
					["Tint" + INK_DROPS[i], tint],
				]),
			);
		};
		return {
			get targets() {
				return [flow, ink, push, curl, soft, wide];
			},
			step(inputs, steps) {
				const aspect = clamp(inputs.R[0] / inputs.R[1], 0.4, 2.6);
				const [width, height] = flowSize(aspect);
				const values = { ...inputs, Cell: [1 / width, 1 / height], Aspect: aspect };
				const on = (key, target, more) =>
					kit.pass("ink:" + key, target, {
						...values,
						Flow: flow.old,
						Ink: ink.old,
						Curl: curl,
						Soft: soft.old,
						Wide: wide.old,
						...more,
					});
				const soften = () => {
					for (const reach of [0.25, 1]) {
						on("soften", soft.next, { Reach: reach });
						soft.flip();
					}
				};
				if (of !== `${width}x${height}`) {
					kit.drop(flow, ink, push, curl, soft, wide);
					of = `${width}x${height}`;
					const round = { repeat: true };
					flow = kit.pair(width, height, "hdr", round);
					push = kit.pair(width, height, "hdr", round);
					curl = kit.target(width, height, "hdr", round);
					ink = kit.pair(width * 4, height * 4, "hdr", round);
					soft = kit.pair(width >> 1, height >> 1, "hdr", round);
					wide = kit.pair(16, 16, "hdr", round);
					on("begin", ink.next);
					ink.flip();
					soften();
					steps = 40;
				}
				for (let i = 0; i < steps; i++) {
					const falling = { ...drops(inputs), Ticks: ticks++ % 100000 };
					on("carry", flow.next, { Keep: 0.991 });
					flow.flip();
					on("curl", curl);
					on("stir", flow.next, falling);
					flow.flip();
					on("spread", curl);
					// It begins with the pressure of the step before, which is nearly right.
					for (let k = 0; k < 24; k++) {
						on("press", push.next, { Push: push.old });
						push.flip();
					}
					on("settle", flow.next, { Push: push.old });
					flow.flip();
					on("curl", curl);
					on("survey", wide.next);
					wide.flip();
					on("dye", ink.next, falling);
					ink.flip();
					soften();
				}
			},
			draw(target, inputs) {
				const aspect = clamp(inputs.R[0] / inputs.R[1], 0.4, 2.6);
				kit.pass("ink:show", target, { ...inputs, Aspect: aspect, Flow: flow.old, Ink: ink.old, Soft: soft.old });
			},
		};
	},
};
