// Hills made of the sound: columns whose height is the spectrum, with the latest nearest, rolling away to a low sun. Each
// column is met exactly by the ray (a walk from cell to cell), so its edges stay straight at any distance.

const HILL_CELL = 0.34;
const HILL_LIB = `
const float CELL = ${HILL_CELL};
const float DEPTH = 26.;
// How far the eye has come: whole cells, and the rest. Counted apart, so that nothing trembles after hours.
uniform vec2 Way;`;

const SCENE_SPECTRUM_HILLS = {
	id: "hills",
	name: "スペクトラムの山",
	note: "音の高低が柱になって、夕日へ続く",
	steady: 0.8,
	lens: 0.006,
	light: 1.1,
	inputs: "uniform sampler2D Heights, Beyond;",
	parts: {
		// The height of every column in reach, once a frame: column x (64 of them) by row z, which wraps round at 128.
		rise: `${SCENE_SHADER_LIB}
${HILL_LIB}
void main() {
	vec2 at = floor(gl_FragCoord.xy);
	float first = Way.x - 4.;
	vec2 cell = vec2(at.x - 32., first + mod(at.y - first, 128.));
	float z = (cell.y - Way.x + .5) * CELL - Way.y, x = abs((cell.x + .5) * CELL);
	float age = clamp(z / DEPTH, 0., 1.), level = past(pow(x / 8.5, .8), age);
	float valley = smoothstep(.5, 2.8, x), near = smoothstep(.2, 2.2, z);
	float h = .05 + level * level * level * 4.4 * (.10 + .90 * valley) * mix(.35, 1., near) + 1.1 * valley * sq(noise(cell * .21)) + .07 * hash(cell);
	o = vec4(h, level, 0., 1.);
}`,
		// The highest column of each row, and then of all rows from there on: a ray above that will meet nothing more.
		crest: `${SCENE_SHADER_LIB}
uniform sampler2D Rise;
void main() {
	float most = 0.; int row = int(gl_FragCoord.y);
	for (int x = 0; x < 64; x++) most = max(most, texelFetch(Rise, ivec2(x, row), 0).r);
	o = vec4(most, 0., 0., 1.);
}`,
		beyond: `${SCENE_SHADER_LIB}
${HILL_LIB}
uniform sampler2D Crest;
void main() {
	float most = 0.; int first = int(mod(Way.x - 4., 128.)), mine = (int(gl_FragCoord.y) - first + 128) & 127;
	for (int i = 0; i < 128; i++) if (i >= mine) most = max(most, texelFetch(Crest, ivec2(0, (first + i) & 127), 0).r);
	o = vec4(most, 0., 0., 1.);
}`,
	},
	simulate(kit) {
		const rise = kit.target(64, 128, "exact", { sharp: true });
		const crest = kit.target(1, 128, "exact", { sharp: true });
		const beyond = kit.target(1, 128, "exact", { sharp: true });
		let way = [0, 0];
		return {
			targets: [rise, crest, beyond],
			pictures: () => ({ Heights: rise, Beyond: beyond, Way: way }),
			step(inputs) {
				const far = inputs.T * 1.9;
				way = [Math.floor(far / HILL_CELL), far % HILL_CELL];
				kit.pass("hills:rise", rise, { ...inputs, Way: way });
				kit.pass("hills:crest", crest, { Rise: rise });
				kit.pass("hills:beyond", beyond, { Way: way, Crest: crest });
			},
		};
	},
	paint: `
${HILL_LIB}
const float GAPS = .47;   // half a column's width, against its cell
vec2 column(vec2 cell) { return texelFetch(Heights, ivec2(int(clamp(cell.x, -32., 31.)) + 32, int(mod(cell.y + Way.x, 128.))), 0).rg; }
float heightOf(vec2 cell) { return column(cell).x; }
const vec3 SUN = vec3(.0, .0847, .9964);
vec3 sunColor() { return mix(ca, vec3(1., .80, .52) * luma(ca) * 1.6, .28); }
// Ranges far behind the columns, each paler than the one before it.
float ranges(float x, float seed) {
	float h = 0., a = .5; x = x * 2.2 + seed;
	for (int i = 0; i < 5; i++) { h += a * (1. - abs(noise(vec2(x, seed + float(i) * 3.)) * 2. - 1.)); x = x * 2.1 + 5.; a *= .47; }
	return h;
}
// The air by height, with the light the sun gives it. \`soft\`: what a rough surface mirrors, without small things.
vec3 air(vec3 rd) {
	float up = max(rd.y, 0.), a = acos(clamp(dot(rd, SUN), -1., 1.));
	vec3 c = mix(mix(ca, cb, .30) * .13, cb * .024 + ca * .012, smoothstep(0., .26, up));
	c = mix(c, vec3(.003, .004, .011) + cb * .003, smoothstep(.12, .70, up));
	return c + sunColor() * (.022 / (.028 + a * a * 1.7)) * (.22 + .34 * E + .22 * B) * exp(-up * .8);
}
vec3 sky(vec3 rd, float px) {
	vec3 c = air(rd);
	float up = max(rd.y, 0.), wide = .235 + .010 * B;
	vec2 at = vec2(rd.x, rd.y - SUN.y) / wide;
	float r = length(at);
	c += starField(rd, .10) * smoothstep(.16, .5, up) * .7;
	if (r < 1.1) {
		// The sun: a ball that darkens to its rim, with grains and dark flecks that turn with it.
		float ball = sqrt(max(1. - r * r, 0.)), edge = smoothstep(1. + px / wide, 1. - px / wide, r);
		vec2 on = at / (.55 + .45 * ball) + vec2(T * .006, 0.);
		float seas = smoothstep(.36, .66, fbm(on * 1.15 + 9.)), grain = fbm(on * vec2(9., 11.) + 3.), veins = abs(fbm(on * 4.2 + 17.) - .5) * 2.;
		float low = clamp(at.y * .5 + .5, 0., 1.);
		vec3 hot = mix(sunColor() * vec3(1., .62, .50) * .62, mix(sunColor(), vec3(luma(sunColor())) * vec3(1.12, 1., .84), .42) * 1.5, smoothstep(0., .85, low));
		vec3 body = hot * (.42 + .75 * pow(ball, .55)) * (1. - .62 * seas) * (.78 + .44 * grain) * (1. - .16 * smoothstep(.16, .0, veins));
		// Its light swells with the bass, as rings that run to the rim.
		body *= 1. + .30 * K * exp(-sq((r - (1. - K) * 1.1) * 4.)) + .15 * E;
		c = mix(c, c * .15 + body * 1.5, edge);
	}
	// Long clouds across it, lit along their upper edges where the sun stands behind them.
	float slow = T * .010;
	for (int i = 0; i < 6; i++) {
		float k = float(i), y = .012 + .027 * k + .0065 * k * k, thick = .0105 - .0006 * k;
		float swell = noise(vec2(rd.x * (2.3 - .15 * k) + slow * (1. + .3 * k) + k * 17., k * 3.)), wisp = fbm(vec2(rd.x * 11. + slow * 4. + k * 5., rd.y * 90.));
		float body = thick * (smoothstep(.22, .75, swell) * 1.9 - .25) + (wisp - .5) * .010, d = rd.y - y - .010 * (noise(vec2(rd.x * 3. + k * 9., 1.)) - .5);
		float cover = smoothstep(-.0025, .0035 + px, body - abs(d) * (d > 0. ? 1. : 1.7)) * (.92 - .09 * k);
		float lit = smoothstep(.55, .0, abs(d - body * .8) / max(body, .003)) * smoothstep(1.5, .5, r);
		c = mix(c, air(rd) * .62 + sunColor() * (.03 + .55 * lit * smoothstep(1.7, .2, r)), cover);
	}
	// High streaks of ice.
	float ice = smoothstep(.50, .85, fbm(vec2(rd.x * 3.2 + rd.y * 2. + slow * 2., rd.y * 19. - rd.x * 2.) + 7.)) * smoothstep(.12, .3, up) * smoothstep(.75, .35, up);
	c += (cb * .018 + sunColor() * .16 * exp(-r * .7)) * ice;
	float x = rd.x / max(rd.z, .1), y = rd.y / max(rd.z, .1);
	for (int i = 0; i < 3; i++) {
		float k = float(i), top = (.056 - .013 * k) * (.35 + .65 * smoothstep(.02, .75 - .1 * k, abs(x + .06 * (k - 1.)))) * (.35 + 1.1 * ranges(x + T * .0002 * k, 3. + k * 11.)) - .004;
		vec3 tone = mix(air(normalize(vec3(rd.x, .02, rd.z))), vec3(.006, .008, .014) + cb * .02, .34 + .17 * k);
		tone = mix(air(normalize(vec3(rd.x, .012, rd.z))) * .92, tone, smoothstep(-.010, .030, y));
		c = mix(c, tone, smoothstep(px, -px, y - top));
	}
	return c;
}
// Walks the cells under the ray, each with a column a little narrower than itself; answers where one is met.
float walk(vec3 ro, vec3 rd, int steps, float far, out vec2 cell, out vec3 n) {
	vec2 at = ro.xz / CELL, dir = rd.xz / CELL;
	dir += vec2(1e-5) * vec2(dir.x < 0. ? -1. : 1., dir.y < 0. ? -1. : 1.);
	cell = floor(at);
	vec2 way = sign(dir), grow = abs(1. / dir), next = (way * (cell - at) + way * .5 + .5) * grow;
	float t = 0.; n = vec3(0., 1., 0.);
	for (int i = 0; i < steps; i++) {
		float h = heightOf(cell), leave = min(next.x, next.y);
		if (min(ro.y + rd.y * t, ro.y + rd.y * leave) < h) {
			vec2 mid = (cell + .5 - at) / dir, half_ = GAPS * grow, a = mid - half_, b = mid + half_;
			float in_ = max(max(a.x, a.y), 0.), out_ = min(b.x, b.y);
			if (in_ < out_) {
				if (ro.y + rd.y * in_ < h) { if (in_ > 0.) { n = a.x > a.y ? vec3(-way.x, 0., 0.) : vec3(0., 0., -way.y); return in_; } }
				else { float top = (h - ro.y) / rd.y; if (rd.y < 0. && top < out_) { n = vec3(0., 1., 0.); return top; } }
			}
		}
		if (rd.y > 0. && rd.z > 0. && ro.y + rd.y * t > texelFetch(Beyond, ivec2(0, int(mod(cell.y + Way.x, 128.))), 0).r) break;
		t = leave;
		if (next.x < next.y) { next.x += grow.x; cell.x += way.x; } else { next.y += grow.y; cell.y += way.y; }
		float y = ro.y + rd.y * t;
		if (t > far || y > 5.6 || y < -.2) break;
	}
	return -1.;
}
vec3 tintOf(vec2 cell, float z) { return pal(abs((cell.x + .5) * CELL) / 8.5 * .75 + z * .25 + Sec * .33); }
float wavefront(float z) { return exp(-sq((z * DEPTH - fract(Bt) * 22.) * .8)) * K; }
// How strongly a column's inlay shines: the tone it stands for, and a kick that runs away over all of them.
float shine(vec2 cell, float level, float z) {
	float hat = C * step(.93, hash(cell + vec2(Hits.z * 7., Way.x))) * 1.6, snare = S * smoothstep(1.6, 3.6, abs((cell.x + .5) * CELL)) * .7;
	return .05 + 5.2 * level * level * level * level + 1.8 * wavefront(z) + hat + snare * level;
}
vec4 paint(vec2 frag) {
	vec2 u = centered(frag);
	float z0 = Way.y, px = 1. / min(R.x, R.y);
	vec3 ro = vec3(1.2 * sin(T * .11), 1.72 + .28 * sin(T * .19) + .05 * K, z0 - .4);
	vec3 rd = lookAt(ro, ro + vec3(-.35 * sin(T * .11), -.055, 2.), u, 1.45, .06 * sin(T * .13));
	vec2 cell; vec3 n;
	float t = walk(ro, rd, 120, DEPTH, cell, n);
	if (t < 0.) return vec4(sky(rd, px), .22);
	vec3 p = ro + rd * t, v = -rd;
	vec2 col = column(cell);
	float h = col.x, level = col.y, z = clamp(((cell.y + .5) * CELL - z0) / DEPTH, 0., 1.), foot = t * px * 1.4;
	vec2 in_ = (fract(p.xz / CELL) - .5) * CELL;
	float half_ = GAPS * CELL, own = hash(cell + vec2(3., Way.x)), deep = h - p.y;
	bool top = n.y > .5;
	vec3 tint = tintOf(cell, z), key = sunColor();
	// Where on its face: across from the middle, and how far to the nearest edges.
	vec2 e = half_ - abs(in_);
	float side = top ? min(e.x, e.y) : abs(n.x) > .5 ? e.y : e.x;
	// Edges are ground round: the light turns there from one face to the next.
	float round_ = max(.020, foot * 1.2), a = smoothstep(round_, 0., side), b = top ? 0. : smoothstep(round_, 0., deep);
	vec3 bent = n;
	if (top) bent += (e.x < e.y ? vec3(sign(in_.x), 0., 0.) : vec3(0., 0., sign(in_.y))) * a;
	else bent += (abs(n.x) > .5 ? vec3(0., 0., sign(in_.y)) : vec3(sign(in_.x), 0., 0.)) * a + vec3(0., 1., 0.) * b;
	// Cast stone, brushed on top: grains, pores, streaks of rain below the edge, and each block a little out of level.
	vec2 face = top ? in_ : vec2(abs(n.x) > .5 ? in_.y : in_.x, p.y);
	float seen = exp(-foot * 26.), fine = exp(-foot * 130.);
	float grain = mix(.5, noise(face * (top ? vec2(6., 60.) : vec2(150., 3.)) + own * 90.), exp(-foot * 170.)), pore = mix(.5, noise(face * 95. + own * 50.), fine);
	float streak = top ? 0. : smoothstep(.45, .8, noise(vec2(face.x * 26. + own * 40., face.y * 1.1))) * smoothstep(1.6, 0., deep) * seen * .5;
	bent += (vec3(own, .5, hash1(own * 91.)) - .5) * .030;
	bent += (vec3(grain, .5, pore) - .5) * (top ? .0015 : .06) * seen;
	bent = normalize(bent);
	float rough = clamp((top ? .20 : .42) + .22 * (grain - .5) + .20 * (pore - .5), .12, .8);
	vec3 base = mix(vec3(.020, .022, .029), vec3(.044, .043, .047), own) * (.80 + .25 * grain + .2 * pore) * (1. - .45 * streak);
	// Neighbors that stand higher keep the light away; deep between the columns it is dark.
	float shade = 1.;
	vec3 spill = vec3(0.);
	for (int i = 0; i < 4; i++) {
		vec2 o = i < 2 ? vec2(i * 2 - 1, 0) : vec2(0, i * 2 - 5);
		if (!top && dot(vec3(o.x, 0., o.y), n) < .5) continue;
		vec2 by = column(cell + o); float over = by.x - h;
		vec3 glow = tintOf(cell + o, z) * shine(cell + o, by.y, z);
		if (top) {
			float near = half_ + CELL * (1. - 2. * GAPS) - dot(in_, o);
			shade *= 1. - .72 * clamp(over / CELL, 0., 1.) * exp(-near * 6.);
			// The inlay of a higher neighbor shines down on this one.
			if (over > 0.) spill += glow * near / (near * near + sq(over - .05) + .004) * .010 * CELL;
		} else {
			// Between two walls: open above the neighbor, darker the deeper below its top.
			float below = by.x - p.y;
			shade = below > 0. ? .06 + .30 * exp(-below * 5.) : 1. - .55 * exp(below * 4.);
			spill += glow * exp(-abs(below) * 5.) * .10 * smoothstep(-.6, .0, below + .2);
		}
	}
	float direct = max(dot(bent, SUN), 0.);
	if (direct > 0. && dot(n, SUN) > 0.) { vec2 c2; vec3 n2; if (walk(p + n * .004, SUN, 14, 5., c2, n2) > 0.) direct = 0.; }
	vec3 c = base * (cb * .42 + ca * .10 + .10) * (.30 + .70 * max(bent.y, 0.)) * shade * (top ? 1. : .45 + .55 * exp(-deep * 1.1));
	c += base * key * direct * 7.;
	c += key * ggx(bent, v, SUN, rough) * .55 * step(.0001, direct);
	// Sun round the edge of what stands against it.
	float rim = max(a, b) * pow(max(dot(rd, SUN), 0.), 5.) * smoothstep(0., .6, p.y);
	c += key * rim * .45 * shade;
	// What it mirrors: near ones truly, other columns and their light in it; the rest the air, softened as it is rough.
	vec3 m = normalize(reflect(rd, bent) + (hash(vec3(frag, mod(Fr, 64.))) - .5) * rough * (top ? .16 : .10));
	m.y = abs(m.y) + .001;
	float bend = 1. - max(dot(bent, v), 0.), mirror = (.045 + .75 * bend * bend * bend * bend * bend) * (1. - rough * .7);
	vec3 back = air(m) * (.35 + .65 * shade);
	if (top && t < 13. && mirror > .05) {
		vec2 c2; vec3 n2; float t2 = walk(p + vec3(0., .004, 0.), m, 22, 7., c2, n2);
		if (t2 > 0.) {
			vec3 p2 = p + m * t2; vec2 l2 = column(c2); float line = smoothstep(.075, .02, abs(l2.x - p2.y - .045));
			back = base * (cb * .3 + .06) * exp(-(l2.x - p2.y)) + tintOf(c2, z) * shine(c2, l2.y, z) * (line * 1.6 + .10 * exp(-(l2.x - p2.y) * 3.));
			back = mix(back, air(m), smoothstep(.5, 4.6, t2));
		}
	}
	c += back * mirror * (top ? 1.6 : 1.1);
	// The inlay: a tube of light let into a groove below the top, all round, and a hair line on the top.
	float on = shine(cell, level, z), wide = max(.0085, foot * .8), thin = min(1., .0085 / (foot * .8));
	float line = top ? smoothstep(wide, wide * .3, abs(side - .038)) * .30 : smoothstep(wide, wide * .35, abs(deep - .045)) * smoothstep(0., .02 + foot, side);
	float groove = top ? 0. : smoothstep(wide * 2.6, wide * 1.4, abs(deep - .045));
	c *= 1. - .75 * groove * thin;
	c += tint * line * thin * on * 5.;
	// Its light runs down the wall, and lies on the top near the edge.
	c += (tint * on * (top ? .045 * exp(-side * 26.) : .15 * exp(-max(deep, 0.) * 9.) + .013 * exp(-max(deep, 0.) * 1.6)) + spill) * (.25 + base * 26.) * (.85 + .3 * grain);
	// Haze: thin, thick in the valley and far away, and it glows towards the sun.
	vec3 far = air(normalize(vec3(rd.x, max(rd.y, .012), rd.z)));
	float lowly = exp(-max(p.y, 0.) * 1.3), fog = 1. - exp(-t * t * .0040 - t * lowly * .010);
	c = mix(c, far * .92 + tint * .006, fog);
	return vec4(c, clamp((2.6 - t) * .55, 0., 1.) + clamp((t - 14.) * .02, 0., .22));
}`,
};
