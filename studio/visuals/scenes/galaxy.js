// A galaxy as a telescope shows it, and in motion. Its light is of two kinds: the clouds (glow of the arms, pink gas, dark
// dust, the core) are one map of the disc, drawn once and seen through its thickness; before and behind them fly hundreds
// of thousands of stars, each on its orbit. A kick sends a wave through the disc that throws them up, and they find back by
// themselves. Places and speeds live in two textures, moved on the graphics chip.

const GALAXY_LIB = `
uniform float Side;
uniform sampler2D Place, Speed, Clouds;
#define REACH 4.4   // the map of the clouds reaches so far from the core
#define WIND 2.9    // how tightly the arms are wound
float rnd(float n) { return hash1(n); }
// How far the arms have turned. They are a wave: stars and gas pass through them.
float armTurn() { return mod(T * .035, TAU); }
// Where star n belongs now: a round core, two trailing arms, and a few stars far above and below.
vec3 home(float n, out float r) {
	float a = rnd(n), b = rnd(n + .37e6), c = rnd(n + .71e6), d = rnd(n + 1.13e6);
	float g1 = sqrt(-2. * log(max(b, 1e-5))) * cos(TAU * c), g2 = sqrt(-2. * log(max(b, 1e-5))) * sin(TAU * c);
	float e = rnd(n + 1.61e6);
	if (d < .13) {
		// The core is a ball, a little flat, and turns slowly as one.
		r = .05 + .62 * a * a;
		float up = e * 2. - 1., flatR = r * sqrt(max(1. - up * up, 0.)), angle = TAU * c + T * .24;
		return vec3(cos(angle) * flatR, r * up * .72, sin(angle) * flatR);
	}
	bool far = d > .985;
	r = .22 + 3.7 * pow(a, .74);
	float angle = TAU * c + mod(T * .456 / (.35 + r), TAU);
	// The arms are a wave the stars pass through: they gather there, and few stay between them.
	angle -= .40 * sin(2. * (angle + WIND * log(r + .25) - armTurn()));
	float thick = far ? .7 : .018 + .05 * exp(-r);
	return vec3(cos(angle) * r + g1 * (.03 + .04 * r), g2 * thick, sin(angle) * r + (e - .5) * (.08 + .12 * r));
}
// The camera goes slowly around the disc, rises and sinks, and comes nearer and goes. A point of the disc, seen from it.
vec4 view() { return vec4(mod(T * .05, TAU) + .6 * sin(T * .021) + .5, .66 + .27 * sin(T * .083), -.30 + .10 * sin(T * .037), 4.75 - .25 * E + .55 * sin(T * .057)); }
vec3 seen(vec3 p, vec4 v) { p.xz *= rot(v.x); p.yz *= rot(-v.y); p.xy *= rot(v.z); return p + vec3(-.12, .10, v.w); }
vec3 unseen(vec3 p, vec4 v) { p.xy *= rot(-v.z); p.yz *= rot(v.y); p.xz *= rot(-v.x); return p; }
// Dust, glow of the arms, pink gas and old light at a point of the disc.
vec4 clouds(vec2 p) { return textureLod(Clouds, p * rot(-armTurn()) / (2. * REACH) + .5, 0.); }
// The front of the last beat's wave, running outwards.
float front(float r) { return exp(-sq((r - fract(Bt) * 4.6) * 2.6)); }
// Each ring of the disc sounds with its own tone.
float tone(float r) { float s = spec(clamp(r / 3.9, .02, .98)); return s * s * s; }
// How colorful the palette is: with a gray one nothing here may be warm or blue of itself.
float strong(vec3 c) { return 1. - min(c.r, min(c.g, c.b)) / max(max(c.r, max(c.g, c.b)), .02); }
float hue() { return smoothstep(.35, .8, max(strong(ca), max(strong(cb), strong(cc)))); }
// The palette by its warmth, whatever order it is in: old stars take its warmest color, young ones its coolest.
vec3 byWarmth(float k) {
	vec3 w = exp(k * vec3(ca.r - ca.b, cb.r - cb.b, cc.r - cc.b) / (vec3(max(max(ca.r, ca.g), ca.b), max(max(cb.r, cb.g), cb.b), max(max(cc.r, cc.g), cc.b)) + .02));
	vec3 c = (ca * w.x + cb * w.y + cc * w.z) / (w.x + w.y + w.z);
	return c / max(max(c.r, c.g), max(c.b, .05));
}
vec3 warm() { return mix(mix(vec3(.88), vec3(1., .66, .36), hue()), byWarmth(7.), .38); }
vec3 young() { return mix(byWarmth(-7.), mix(vec3(.9), vec3(.55, .76, 1.), hue()), .28); }
// Hydrogen shines pink; from part to part of the song it leans to another of the three colors.
vec3 pink() { vec3 c = pal(.67 + Sec * .33); return mix(mix(vec3(.75), vec3(1., .20, .34), hue()), c / max(max(c.r, c.g), c.b), .42); }
`;

const SCENE_GALAXY = {
	id: "galaxy",
	points: true,
	name: "粒子の銀河",
	note: "数十万の星。キックの波が円盤をわたる",
	light: 1.0,
	glow: 1.2,
	parts: {
		// Drawn once: a map can be as fine as it likes. It turns with the arms.
		clouds: `${SCENE_SHADER_LIB}${GALAXY_LIB}
float deep(vec2 p, int n, float keep) { float a = 1., s = 0., all = 0.; for (int i = 0; i < 9; i++) { if (i >= n) break; s += a * noise(p); all += a; p = rot(.6) * p * 2.03 + 17.3; a *= keep; } return s / all; }
// Threads: noise folded at its middle, finer ones hanging on the coarse.
float threads(vec2 p) { float a = .5, s = 0., last = 1.; for (int i = 0; i < 8; i++) { float n = 1. - abs(2. * noise(p) - 1.); n *= n; s += a * n * last; last = clamp(n * 1.7, 0., 1.); p = rot(.9) * p * 2.07 + 9.1; a *= .62; } return s; }
void main() {
	vec2 p = (gl_FragCoord.xy / R - .5) * 2. * REACH;
	float r = length(p), l = log(r + .25), bend = deep(p * 1.1 + 40., 6, .5) - .5;
	// Clouds are torn: every noise is read at a place that noise has moved.
	vec2 torn = p + .16 * (vec2(deep(p * 3.1 + 9., 7, .6), deep(p * 3.1 + 60., 7, .6)) - .5);
	// Unwound, an arm is a straight ray: noise laid out there runs along the arms.
	vec2 w = torn * rot(WIND * .92 * log(r + .35));
	float s = 2. * (atan(p.y, p.x) + WIND * l) + bend * 2.6 + (deep(p * 4.3, 7, .6) - .5) * 1.5;
	float arm = .5 + .5 * cos(s), lane = .5 + .5 * cos(s + 1.2), other = .5 + .5 * cos(s + 3.6 + bend * 5.);
	float rim = smoothstep(4.1, 2.1, r + bend * 2.2), hub = smoothstep(.30, 1.0, r);
	float along = smoothstep(.28, .72, deep(w * 2.6, 9, .62)), fine = threads(w * 2.1 + bend), feather = threads(torn * 1.7 + 5.);
	float dust = pow(lane, 2.) * (.1 + 2.1 * fine * fine) + 1.1 * feather * feather * along * (.25 + .75 * other) + .55 * fine * fine * exp(-sq((r - .6) * 2.6));
	dust *= smoothstep(.12, .6, r) * rim * smoothstep(.08, .7, dust) * 1.5;
	float grain = deep(torn * 9., 7, .72);
	// A soft glow of the many, on it the grain of the few.
	float blue = pow(arm, 1.7) * (.30 + .75 * along) * (.55 + .9 * smoothstep(.3, .75, grain)) + .16 * pow(other, 2.) * (.3 + along);
	blue *= .75 + 1.3 * exp(-r * .7);
	// Clusters: young stars are born in heaps.
	float heaps = pow(smoothstep(.46, .84, deep(torn * 15. + 3., 6, .6)), 3.) * pow(arm, 1.3);
	blue = (blue + 9. * heaps) * rim * hub;
	// Pink gas: small bubbles in rows along the dust, bright at the rim and torn into threads.
	float beads = 0.;
	for (int k = 0; k < 3; k++) {
		float size = 5. * pow(1.9, float(k)); vec2 g = torn * size, i = floor(g), h = cell2(i + float(k) * 41. + 128.), d = fract(g) - .25 - .5 * cell2(i + float(k) * 17. + 128.);
		float x = length(d) / (.06 + .16 * h.x * h.x);
		beads += step(.50, h.y) * (exp(-x * x) + .5 * exp(-x * 1.4) * smoothstep(1.6, .8, x)) * (.5 + h.x);
	}
	float rows = pow(.5 + .5 * cos(s + .60), 5.);
	float rosy = beads * rows * (.4 + 1.2 * grain) + .30 * rows * pow(threads(torn * 5.), 1.5) * (.3 + along);
	float old = exp(-r * 1.05) * (.6 + .5 * arm) * smoothstep(4.2, 2.4, r) * (.6 + .8 * along);
	o = vec4(dust, blue, rosy * rim * hub * 1.9, old);
}`,
		speed: `${SCENE_SHADER_LIB}${GALAXY_LIB}
uniform float Begin;
void main() {
	ivec2 at = ivec2(gl_FragCoord.xy); float n = float(at.x + at.y * int(Side)), r;
	vec3 p = texelFetch(Place, at, 0).xyz, v = texelFetch(Speed, at, 0).xyz, h = home(n, r);
	if (Begin > .5) { o = vec4(0.); return; }
	vec3 pull = (h - p) * 17. - v * 3.4;
	// The kick's front runs outwards over one beat. The core only trembles: there the wave would leave rings.
	float hit = K * front(r) * smoothstep(.35, 1.1, r);
	pull.y += hit * (7. + 24. * pow(rnd(n + 77.), 3.)) * sign(rnd(n + 5.) - .38);
	pull.xz += h.xz / max(r, .1) * hit * 6.;
	// Each ring of the disc sounds: its stars rise with its tone.
	pull.y += (rnd(n + 31.) - .5) * tone(r) * 22. * smoothstep(.5, 1.3, r);
	// And a slow wind that never repeats.
	vec3 q = p * 1.4 + mod(T * .11, 64.);
	pull += vec3(noise(q.yzx) - .5, (noise(q.zxy) - .5) * .5, noise(q + 7.) - .5) * (1.2 + 5. * S) * smoothstep(.1, .8, r);
	v += pull / 60.;
	o = vec4(v, 0.);
}`,
		place: `${SCENE_SHADER_LIB}${GALAXY_LIB}
uniform float Begin;
void main() {
	ivec2 at = ivec2(gl_FragCoord.xy); float n = float(at.x + at.y * int(Side)), r;
	if (Begin > .5) { o = vec4(home(n, r), 1.); return; }
	o = vec4(texelFetch(Place, at, 0).xyz + texelFetch(Speed, at, 0).xyz / 60., 1.);
}`,
		stars: [
			`${SCENE_SHADER_LIB.replace("out vec4 o;", "")}
in vec3 light; flat in vec2 shape; out vec4 o;
void main() {
	vec2 d = gl_PointCoord * 2. - 1.; float x = dot(d, d);
	if (shape.x < .5) { o = vec4(light * exp(-x * 3.6), 1.); return; }
	// A bright one as a mirror telescope shows it: a hard point, a halo, and four spikes from the struts.
	vec2 a = abs(d * rot(.26)) * shape.y;
	float spike = exp(-a.y * a.y * 1.1) / (1. + a.x * a.x * .05) + exp(-a.x * a.x * 1.1) / (1. + a.y * a.y * .05);
	o = vec4(light * (exp(-x * shape.y * shape.y * .30) * 1.6 + spike * .22 + .012 / (x + .02)) * smoothstep(1., .35, x), 1.);
}`,
			`${SCENE_SHADER_LIB.replace("out vec4 o;", "")}${GALAXY_LIB}
out vec3 light; flat out vec2 shape;
uniform float Count;
void main() {
	float n = float(gl_VertexID);
	ivec2 at = ivec2(gl_VertexID % int(Side), gl_VertexID / int(Side));
	vec3 p = texelFetch(Place, at, 0).xyz, v = texelFetch(Speed, at, 0).xyz;
	vec4 cam = view(); vec3 q = seen(p, cam);
	float r = length(p.xz), z = q.z, px = R.y / 1080., d = rnd(n + 1.13e6);
	vec2 u = q.xy / z * 1.75;
	gl_Position = vec4(R.x < R.y ? u * vec2(1., R.x / R.y) / .82 : u * vec2(R.y / R.x, 1.), 0., 1.);
	if (z < .15) gl_Position = vec4(9.);
	bool core = d < .13, far = d > .985;
	// Few stars are bright, most are faint: that, not their number, makes a sky deep.
	float a = rnd(n + 211.), rank = pow(1. - a, 5.), power = min(.16 / (1. - a + .0025), 26.) * .5, big = step(.99935, a);
	if (core) { power = min(power, 2.5); big = 0.; }
	vec4 here = clouds(p.xz);
	// Dust between the star and the eye: where its light crosses the middle of the disc.
	vec3 eye = unseen(-vec3(-.12, .10, cam.w), cam), way = normalize(p - eye);
	vec2 cross_ = p.xz - way.xz * p.y / min(way.y, -.12);
	float below = smoothstep(.05, -.05, p.y), hidden = exp(-clouds(cross_).r * mix(.35, 2.4, below) * step(length(cross_), 4.2));
	float youth = smoothstep(.25, 1.1, r) * smoothstep(.15, 1.3, here.g + .5 * here.b), heat = rnd(n + 3.);
	vec3 tint = mix(warm(), mix(young(), vec3(1.), .35 * heat), youth * step(.12, heat));
	if (heat > .93) tint = mix(tint, ca / max(luma(ca), .15) * .5, .7);
	float stir = min(length(v) * .16, 1.6);
	light = tint * power * (far ? .8 : core ? .10 : .10 + 1.05 * min(here.g, 2.6) + .25 * here.a) * hidden;
	light *= (1. + 2.4 * tone(r) + 2.2 * stir * stir + 2.2 * K * front(r));
	light *= .44 * 589824. / Count * (.85 + .15 * sin(T * (2. + 3. * heat) + n)) * smoothstep(.15, 1., z);
	float size = (1.2 + 1.5 * min(power * .12, 1.)) * (2.2 + 1.8 * 4. / z) / 4. * px, real = max(size, 2.1);
	// A star smaller than a pixel is drawn as one pixel, with less light.
	light *= size * size / (real * real);
	shape = vec2(0.);
	if (big > .5) {
		// The few that sparkle, each with a hi-hat of its own.
		float turn = step(.55, fract(heat * 7.31 + Hits.z * .381));
		shape = vec2(1., 15. + 9. * heat);
		float great = rnd(n + 911.); great *= great * great;
		real = clamp((16. + 84. * great) * px * sqrt(3.6 / z), 12., 240.);
		light = mix(heat > .3 ? young() : warm(), vec3(1.), .45) * (.18 + .7 * great) * (.8 + 2.6 * C * turn) * smoothstep(.25, .9, z) * (.3 + .7 * hidden);
	}
	gl_PointSize = real;
}`,
		],
		night: `${SCENE_SHADER_LIB}${GALAXY_LIB}
// Far stars, many faint ones and few bright ones; round, not a bare pixel, which the smoothing of edges would tear.
vec3 points(vec2 u, float size, float seed, float px) {
	vec2 g = u * size, i = floor(g), h = hash2(i + seed), d = (fract(g) - .15 - .7 * hash2(i + seed + 19.)) / (size * px);
	float power = .05 / (h.x + .012) * step(h.y, .5);
	return mix(mix(warm(), young(), smoothstep(.2, .8, fract(h.y * 9.7))), vec3(.8), .45) * power * exp(-dot(d, d) * .9);
}
// Galaxies far behind this one, each leaning its own way: some with arms, most only a smudge.
vec3 islands(vec2 u, float size, float seed, float px) {
	vec2 g = u * size, i = floor(g), h = hash2(i + seed), k = hash2(i + seed + 5.);
	if (h.x > .30) return vec3(0.);
	vec2 d = (fract(g) - .3 - .4 * k) * rot(h.y * 6.3) / size;
	float wide = .010 + .030 * pow(k.y, 3.);
	d.y /= .25 + .7 * k.x;
	float r = length(d) / wide, arms = .65 + .35 * cos(2. * atan(d.y, d.x) + 5. * log(r + .2)) * smoothstep(.2, 1., r);
	return (warm() * 1.1 * exp(-r * r * 9.) + mix(warm(), young(), k.x) * .32 * exp(-r * 1.7) * arms) * smoothstep(4., 2.5, r) * (.25 + .75 * k.y);
}
// Light of a ball that thins out from its middle, met on the way from the eye to \`end\`; and all of it.
vec2 ball(vec3 ro, vec3 rd, float wide, float end) {
	float k = length(rd); rd /= k; end *= k;
	float b = dot(ro, rd), a2 = wide * wide + max(dot(ro, ro) - b * b, 0.), a = sqrt(a2), s = end + b;
	float part = s / (2. * a2 * (a2 + s * s)) + atan(s / a) / (2. * a2 * a), whole = PI * .5 / (a2 * a);
	return vec2(part + whole * .5, whole) * wide * wide * wide;
}
void main() {
	vec2 u = centered(gl_FragCoord.xy);
	vec4 cam = view(); float px = 2. / min(R.x / .82, R.y);
	vec3 ro = unseen(-vec3(-.12, .10, cam.w), cam), rd = unseen(vec3(u, 1.75), cam); rd = normalize(rd);
	// The sky behind goes by as the camera turns.
	vec2 far = u * rot(cam.z) + vec2(-(T * .05 + .6 * sin(T * .021)) * 1.1, cam.y * 1.4);
	float mist = fbm(far * .9 + 3.) * fbm(far * 2.1 - 5.);
	vec3 sky = points(far, 26., 3., px * 1.15) * .65 + points(far, 61., 47., px * 1.05) * .28 + islands(far, 2.1, 11., px) * .55 + islands(far + 9.4, 4.7, 83., px) * .20;
	sky += mix(cb, cc, .5 + .3 * sin(far.x)) * mist * mist * .035 + vec3(.0012, .0015, .003);

	float down = min(rd.y, -.10), mid = -ro.y / down;
	vec3 c = vec3(0.), through = vec3(1.), old = warm(), blue = young(), rose = pink();
	// Dust takes blue light first; not in a gray palette.
	vec3 veil = mix(vec3(1.), vec3(.76, 1., 1.28), hue());
	float grain = dither(gl_FragCoord.xy);
	// The finest grain of the clouds, too fine for the map.
	vec2 plane = (ro + rd * mid).xz * rot(-armTurn());
	float fine = .55 + .9 * noise(plane * 34.) * (.4 + 1.2 * noise(plane.yx * 79. + 5.));
	const int LAYERS = 12;
	for (int i = 0; i < LAYERS; i++) {
		// From the top of the disc to its bottom, in level sheets.
		float h = ((float(i) + grain) / float(LAYERS) * 2. - 1.) * .085;
		vec3 p = ro + rd * ((h - ro.y) / down);
		float r = length(p.xz);
		if (r > 4.2) continue;
		vec4 m = clouds(p.xz);
		float hit = K * front(r), loud = tone(r);
		// Thick clouds stand higher: the edges of the dust are walls that are lit from the core.
		float dust = m.r * fine * exp(-sq(h / (.014 + .020 * m.r))) * 1.05;
		float lit = max(m.r - clouds(p.xz * (1. - .035 / max(r, .3))).r, 0.);
		vec3 glow = blue * m.g * (.35 + .65 * fine) * exp(-sq(h / .024)) * (.17 + .50 * loud + 1.0 * hit);
		glow += rose * m.b * exp(-sq(h / .016)) * (.34 + .8 * S + .35 * loud + .5 * hit);
		glow += old * m.a * exp(-sq(h / .04)) * .20 * (.8 + .5 * B);
		glow += mix(old, vec3(.6), .3) * lit * dust * .16 * exp(-r * .7);
		float thick = .085 * 2. / float(LAYERS) / max(-rd.y, .16) * 21.;
		through *= exp(-dust * veil * thick * .85);
		c += through * glow * thick * .62;
	}
	// The core stands out of the disc on both sides: the half behind the dust is dimmed by it.
	vec3 flatten = vec3(1., 1.45, 1.);
	vec2 wide = ball(ro * flatten, rd * flatten, .30, mid), tight = ball(ro * flatten, rd * flatten, .075, mid);
	float beat = .80 + .35 * B + .55 * K;
	vec3 heart = mix(old, vec3(1.), .45);
	c += (old * .85 * wide.x + heart * 1.15 * tight.x * beat) + through * (old * .85 * (wide.y - wide.x) + heart * 1.15 * (tight.y - tight.x) * beat);
	c += old * .010 / (.05 + sq(length(cross(ro, rd)))) * beat;
	o = vec4(c + sky * through, 1.);
}`,
	},
	simulate(kit) {
		let side = 0;
		let places = null;
		let speeds = null;
		let clouds = null;
		const drawClouds = (inputs, size) => {
			clouds = kit.target(size, size);
			kit.pass("galaxy:clouds", clouds, { ...inputs, R: [size, size] });
		};
		return {
			get targets() {
				return [places, speeds, clouds];
			},
			step(inputs, steps, settings) {
				const wanted = visualState.film ? VISUAL_QUALITIES.best.grains : visualQuality(settings).grains;
				if (side !== wanted) {
					kit.drop(places, speeds, clouds);
					side = wanted;
					// As fine as the picture needs: a film may be far larger than the page.
					drawClouds(inputs, clamp(Math.round(Math.min(...inputs.R) * 2.4), 1024, 3072));
					places = kit.pair(side, side, "exact", { sharp: true });
					speeds = kit.pair(side, side, "exact", { sharp: true });
					const begin = { ...inputs, Side: side, Begin: 1 };
					kit.pass("galaxy:place", places.old, { ...begin, Place: places.next, Speed: speeds.next });
				}
				for (let i = 0; i < steps; i++) {
					const values = { ...inputs, Side: side, Begin: 0, Place: places.old, Speed: speeds.old };
					kit.pass("galaxy:speed", speeds.next, values);
					speeds.flip();
					kit.pass("galaxy:place", places.next, { ...values, Speed: speeds.old });
					places.flip();
				}
			},
			draw(target, inputs) {
				const values = { ...inputs, Clouds: clouds, Side: side, Count: side * side };
				kit.pass("galaxy:night", target, values);
				const stars = { ...values, Place: places.old, Speed: speeds.old };
				kit.pass("galaxy:stars", target, stars, { points: side * side, add: true });
			},
		};
	},
};
