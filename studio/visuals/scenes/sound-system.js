// A wall of a sound system: scoops, eighteens, twelves and horns, stacked, with amplifiers on top that glow. The cones are
// thrown by the bass, lamps sweep the haze and the boxes, dust jumps before the cones, and the wet floor mirrors it all.
// The camera takes another place every four bars.
//
// How it is drawn: one sample a pixel, each frame a little beside the last. What was drawn before is looked up where it
// stood then (every point knows how far away it is), so that many samples meet on each edge at the price of one.

/** The camera's takes: from, to and what it looks at there, and its zoom. */
const SYSTEM_TAKES = [
	{ from: [-3.1, -0.95, -8.9], to: [1.9, -0.6, -8.2], at: [-0.9, 0.75, 0], until: [0.7, 0.95, 0], zoom: 1.72 },
	{ from: [4.4, -1.35, -3.7], to: [-0.9, -1.15, -3.9], at: [1.9, 0.62, -0.3], until: [-3.2, 0.85, -0.3], zoom: 1.35 },
	{
		from: [1.55, 0.45, -2.75],
		to: [0.75, 0.72, -2.45],
		at: [0.02, 0.84, -0.75],
		until: [-0.08, 0.9, -0.75],
		zoom: 1.42,
	},
	{ from: [-3.7, -0.7, -4.7], to: [-1.9, -0.55, -4.9], at: [-0.7, 2.25, 0], until: [0.3, 2.35, 0], zoom: 1.5 },
];
/** Lamps before the wall, then those behind it. */
const SYSTEM_BEAMS = [
	[-5.1, 5.4, -2.6],
	[-1.7, 5.6, -3.0],
	[1.7, 5.6, -3.0],
	[5.1, 5.4, -2.6],
	[-4.9, -0.5, 1.9],
	[4.9, -0.5, 1.9],
	[0, 1.0, 2.4],
];
const SYSTEM_DUST = 420;

const SYSTEM_LIB = `uniform vec3 BeamAt[7], BeamAim[7], BeamLight[7];
uniform vec3 Eye, Side, Over, Ahead;     // the camera: its place, to its right, up and ahead
uniform float Zoom, Focus;
uniform vec2 Shift;                      // this frame's place within a pixel
`;

// The wall as a solid shape: how far a point is from it, and of what the nearest thing is made.
const SYSTEM_SHAPE = `
const float PITCH = 2.04;
vec2 nearer(vec2 a, vec2 b) { return a.x < b.x ? a : b; }
float box(vec3 p, vec3 b, float r) { vec3 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, max(q.y, q.z)), 0.) - r; }
float disc(vec3 p, float r, float h) { vec2 d = vec2(length(p.xy) - r, abs(p.z) - h); return min(max(d.x, d.y), 0.) + length(max(d, 0.)); }
// A driver seen from its front, z into the box: 5 its frame, 7 bolts, 3 the rubber edge, 2 the paper cone, 4 the cap.
vec2 driver(vec3 q, float r, float push) {
	float l = length(q.xy), out_ = max(l - r * 1.1, abs(q.z - .15 * r) - .45 * r);
	if (out_ > .22) return vec2(out_ + .02, 5.);
	vec2 d = vec2(max(abs(l - r * .985) - r * .06, abs(q.z + .012) - .016) - .006, 5.);
	if (l > r * .9) {
		float step_ = PI / 4., a = mod(atan(q.y, q.x) + step_ * .5, step_) - step_ * .5;
		d = nearer(d, vec2(disc(vec3(cos(a) * l - r * .985, sin(a) * l, q.z + .034), r * .026, .012) - .004, 7.));
	}
	// The rubber holds the cone in its frame and follows it halfway.
	vec2 a = vec2(l - r * .912, q.z - .010), b = vec2(-r * .115, push);
	d = nearer(d, vec2(length(a - b * clamp(dot(a, b) / dot(b, b), 0., 1.)) - r * .046, 3.));
	float ribs = .0022 * sin(l * 95. / r) * smoothstep(.26, .32, l / r);
	float z = r * .40 * (1. - clamp(l / (r * .80), 0., 1.)) + push + ribs;
	d = nearer(d, vec2(max(abs(q.z - z) * .84 - .007, l - r * .80), 2.));
	return nearer(d, vec2((length(vec3(q.xy, (q.z - r * .31 - push) * 1.75)) - r * .27) * .7, 4.));
}
// How far out the cones of each column stand: the scoop's, the eighteen's, the twelves'.
uniform vec3 Push[7];
vec2 cabinet(vec3 q, float c) {
	float front = -q.z - 1.05;
	if (front > .3) return vec2(front, 1.);
	vec3 push = Push[int(c) + 3]; float low = push.x, far = abs(c);
	// The wall is a hill: its outer columns are lower, and on two of them stand the amplifiers.
	if (far > 2.5 && q.y > 1.755) return vec2(box(q - vec3(0., .90, 0.), vec3(.99, .845, .80), .022), 1.);
	if (far > 1.5 && q.y > 2.945) {
		vec3 a = q - vec3(0., 3.225, -.10);
		vec2 d = vec2(min(box(a, vec3(.78, .27, .42), .03), box(q - vec3(0., 2.35, 0.), vec3(.99, .585, .66), .02)), 1.);
		return nearer(d, vec2(box(a - vec3(0., 0., -.41), vec3(.70, .19, .025), .008), 8.));
	}
	if (q.y < .05) {
		q.y += .95;
		float o = box(q, vec3(.99, .985, .86), .02);
		vec3 m = q - vec3(0., -.30, -.86);
		o = max(o, -max(box(m, vec3(.86, .56, 1.2), .03), length(vec2(m.y - .30, m.z + .02)) - 1.02));
		o = max(o, -box(q - vec3(0., .37, -.86), vec3(.86, .21, .5), .02));
		vec2 d = nearer(vec2(o, 1.), driver(q - vec3(0., .02, -.40), .62, low));
		return nearer(d, vec2(box(q - vec3(0., .18, -.80), vec3(.86, .028, .05), .008), 1.));
	}
	if (q.y < 1.755) {
		q.y -= .90;
		float o = max(box(q, vec3(.99, .845, .80), .022), -disc(q - vec3(0., 0., -.62), .72, .36));
		vec2 d = nearer(vec2(o, 1.), driver(q - vec3(0., 0., -.80), .735, push.y));
		vec3 h = vec3(abs(q.x) - .88, q.y + .70, q.z + .80);
		return nearer(d, vec2(box(h, vec3(.05, .05, .02), .012), 7.));
	}
	if (q.y < 2.945) {
		q.y -= 2.35;
		vec3 g = vec3(abs(q.x) - .47, q.yz);
		float o = max(box(q, vec3(.99, .585, .66), .02), -disc(g - vec3(0., 0., -.52), .40, .24));
		return nearer(vec2(o, 1.), driver(g - vec3(0., 0., -.66), .41, push.z));
	}
	q.y -= 3.42;
	float o = box(q, vec3(.99, .455, .52), .018);
	vec3 g = vec3(mod(q.x + .985, .6567) - .3283, q.yz);
	float deep = clamp((q.z + .54) / .62, 0., 1.);
	vec2 e = abs(g.xy) - mix(vec2(.285, .34), vec2(.045), pow(deep, .42));
	float rim = max(e.x, e.y), hole = max(rim, abs(q.z + .24) - .32);
	return vec2(max(o, -hole * .72), rim < .03 ? 6. : 1.);
}
vec2 wall(vec3 p) {
	vec2 d = vec2(99., 0.);
	float c = clamp(floor(p.x / PITCH + .5), -3., 3.);
	vec3 q = p; q.x -= c * PITCH;
	vec2 w = cabinet(q, c);
	// Next to the gap the neighbor may be the nearer one: no step goes far past the line between them.
	if (w.x > 0. && q.z > -1.3 && q.y < 4.1) w.x = min(w.x, max(PITCH * .5 - abs(q.x), 0.) + .06);
	d = nearer(d, w);
	// Lamps on a string over the middle, down to masts outside the picture.
	if (p.y > 1.6) {
		vec3 lamp = p - vec3(0., 4.05 + .10 * cos(p.x * 1.35) - .05 * sq(max(abs(p.x) - 3.1, 0.)), -.35);
		d = nearer(d, vec2((length(lamp.yz) - .012) * .8, 9.));
		lamp.x = mod(p.x + .4, .8) - .4; lamp.y += .07;
		if (abs(p.x) < 9.) d = nearer(d, vec2(length(lamp) * .9 - .045, 10.));
	} else if (p.y < -.2 && p.z < -.8) {
		// Cables from box to box along the floor.
		vec2 a = vec2(p.y + 1.915, p.z + 1.42 + .16 * sin(p.x * 1.7) + .10 * sin(p.x * 3.9 + 1.)), b = vec2(p.y + 1.918, p.z + 1.60 + .22 * sin(p.x * 1.1 + 2.) + .06 * sin(p.x * 5.1));
		d = nearer(d, vec2(min(length(a) - .024, length(b) - .020) * .8, 9.));
	}
	return d;
}
vec2 map(vec3 p) { return nearer(vec2(p.y + 1.94, 0.), wall(p)); }
// There is nothing before the plane of the boxes' fronts and the floor: a ray sets out from there.
float setOut(vec3 ro, vec3 rd) {
	float t = min(rd.z > 0. ? (-1.80 - ro.z) / rd.z : 30., rd.y < 0. ? (-1.88 - ro.y) / rd.y : 30.) * .995;
	if (rd.z > 0. && ro.y + rd.y * t > -1.75) t = max(t, (-1.01 - ro.z) / rd.z * .995);
	return max(t, 0.);
}`;

// What the light makes of it: paint, paper, rubber and metal, lamps, shadows. How much of the first lamp and of
// the night around reaches the point is given in `hid`.
const SYSTEM_SURFACE = `
float wetness(vec2 p) { return smoothstep(.36, .52, fbm(p * .55 + 3.) + .05 * noise(p * 9.)); }
vec3 normalAt(vec3 p, float t) {
	vec2 e = vec2(1., -1.) * (.0008 + .0005 * t);
	return normalize(e.xyy * map(p + e.xyy).x + e.yyx * map(p + e.yyx).x + e.yxy * map(p + e.yxy).x + e.xxx * map(p + e.xxx).x);
}
// The plane before which nothing of the wall stands, by the height.
float before_(float y) { return y > 1.76 ? -.82 : y > .05 ? -1. : -.92; }
float shadow(vec3 p, vec3 l, float far) {
	float t = .03, s = 1.;
	for (int i = 0; i < 8; i++) {
		float d = map(p + l * t).x;
		s = min(s, 12. * d / t);
		t += clamp(d, .07, 1.);
		// Before the plane of the fronts nothing stands in the light's way.
		if (s < .01 || t > far || p.z + l.z * t < before_(p.y + l.y * t)) break;
	}
	return smoothstep(0., 1., s);
}
float open_(vec3 p, vec3 n) {
	float a = 0., s = 1.;
	for (int i = 1; i < 4; i++) { float h = .05 * float(i * i); a += (h - map(p + n * h).x) * s; s *= .6; }
	return clamp(1. - 1.7 * a, .06, 1.);
}
float digits(vec2 p) {
	vec2 one = vec2(abs(p.x) - .27, p.y);
	return min(length(max(abs(one) - vec2(.018, .15), 0.)) - .028, abs(length(p * vec2(1.25, .82)) - .145) - .034);
}
const vec3 KEY = vec3(-6.2, 5.6, -5.4);  // the first lamp, whose shadows are drawn
struct Lamp { vec3 at, color; };
vec3 lit(vec3 p, vec3 rd, vec3 n, float id, vec2 hid) {
	if (id > 9.5) { float n_ = floor((p.x + .4) / .8); return mix(vec3(1., .60, .24), ca, .2) * (3.4 + 5. * K * step(.5, fract(n_ * .5 + floor(Bt) * .5)) + 9. * C * step(.62, hash(vec2(n_, Hits.z)))); }
	vec3 v = -rd, base = vec3(.02);
	float rough = .6, metal = 0., c = floor(p.x / PITCH + .5);
	vec3 q = p; q.x -= c * PITCH;
	float speck = noise(p.xy * 95.) * .6 + noise(p.zy * 90.) * .4;
	if (id < .5) {
		float wet = wetness(p.xz);
		base = mix(vec3(.050, .046, .042) * (.5 + .7 * fbm(p.xz * 6.)) * (.7 + .6 * speck), vec3(.012), wet);
		rough = mix(.62, .07, wet);
		n = normalize(n + vec3(noise(p.xz * 24.) - .5, 0., noise(p.xz * 24. + 7.) - .5) * mix(.35, .015, wet));
	} else if (id < 1.5) {
		// Black paint from a roller, on boxes that were carried up and down for years: chipped at the edges down to the
		// plywood, scratched, dusty on top.
		float rows = p.y < .05 ? abs(p.y + .95) - .985 : p.y < 1.755 ? abs(p.y - .90) - .845 : p.y < 2.945 ? abs(p.y - 2.35) - .585 : abs(p.y - 3.42) - .455;
		float edge = min(-rows, .99 - abs(q.x)), wear = 0., scratch = 0.;
		if (edge < .08) {
			float chip = noise(p.xy * 13. + c * 31.) * .6 + noise(p.xy * 37.) * .4;
			wear = smoothstep(.012, -.004, edge - .075 * smoothstep(.50, .95, chip)) * smoothstep(.35, .6, noise(p.xy * 2.3 + c * 5.));
		}
		vec2 cut = rot(.45 + c * .21) * p.xy; float where_ = smoothstep(.55, .75, noise(cut * 2.1 + 17.));
		if (where_ > 0.) scratch = where_ * smoothstep(.80, .92, noise(vec2(cut.x * 2.2 + 9. * c, cut.y * 130.)));
		float grime = noise(vec2(p.x * 5. + c * 3., p.y * .9)) * .6 + noise(vec2(p.x * 11., p.y * 2.3)) * .3, dust = smoothstep(.55, .95, n.y) + .25 * smoothstep(.12, .0, -rows) * speck;
		base = vec3(.020, .0195, .020) * (.65 + .8 * speck) * (.7 + .6 * grime);
		base = mix(base, vec3(.10, .092, .085), scratch * .55);
		if (wear > 0.) base = mix(base, vec3(.20, .135, .080) * (.45 + .8 * noise(vec2(p.x * 3., p.y * 95.))), wear * .85);
		base = mix(base, vec3(.085, .08, .074), dust * .5);
		rough = mix(.36 + .22 * speck + .16 * grime, .72, max(wear, dust * .6));
		n = normalize(n + (vec3(noise(p.xy * 62.), noise(p.xy * 62. + 9.), .5) - .5) * .20 * (1. - wear));
		if (n.z < -.5 && p.y < 0. && p.y > -.34 && abs(q.x) < .8) {
			// Sprayed through a stencil, long ago.
			float ink = smoothstep(.014, -.008, digits(vec2(q.x, p.y + .165) * 1.42)) * smoothstep(.20, .42, fbm(p.xy * 9. + c * 4.) + .15);
			base = mix(base, mix(ca, vec3(.8), .45) * .42 * (.75 + .5 * speck), ink * (1. - wear) * (1. - scratch)); rough = mix(rough, .75, ink);
		}
	} else if (id < 2.5) {
		// Paper cones, each with its own age; a few were replaced. Dust lies where it is thrown to.
		float age = hash1(c * 3. + floor(p.y * .9) * 13. + step(0., q.x) * 5.);
		base = mix(vec3(.030, .029, .029), vec3(.105, .088, .066), age * age) * (.7 + .4 * noise(p.xy * 40.) + .3 * noise(p.xy * 190.)); rough = .50 + .1 * age;
	}
	else if (id < 3.5) { base = vec3(.012); rough = .32; }
	else if (id < 4.5) { base = vec3(.024, .023, .023); rough = .26; }
	else if (id < 5.5) { base = vec3(.30, .29, .28) * (.55 + .6 * smoothstep(.3, .6, fbm(p.xy * 7.))); rough = .30 + .22 * noise(p.xy * 12.) + .08 * speck; metal = 1.; }
	else if (id < 6.5) { base = vec3(.030); rough = .3 + .2 * speck; }
	else if (id < 7.5) { base = vec3(.55, .54, .52); rough = .28; metal = 1.; }
	else if (id < 8.5) {
		// The amplifier's face: two needles that follow the sound, and tubes that glow behind a grille.
		vec2 f = vec2(q.x, p.y - 3.225); base = vec3(.10, .095, .09); rough = .34; metal = .8;
		vec2 dial = vec2(abs(f.x) - .22, f.y); float level = f.x < 0. ? B : M;
		vec3 glow = vec3(0.);
		if (max(abs(dial.x) - .15, abs(dial.y) - .115) < 0.) {
			vec2 w = dial + vec2(0., .13); float a = atan(w.x, w.y), needle = abs(a - mix(-.72, .72, clamp(level, 0., 1.))) * length(w);
			glow = mix(vec3(1., .66, .30), ca, .2) * .55 * (.5 + .5 * exp(-dot(dial, dial) * 40.));
			glow *= 1. - .92 * smoothstep(.006, .002, needle) * step(.05, length(w)); glow *= 1. - .8 * smoothstep(.004, .0, abs(length(w) - .19)) * step(abs(a), .75);
			if (a > .42 && abs(length(w) - .205) < .006) glow = vec3(.9, .1, .05);
		} else if (abs(abs(f.x) - .54) < .12 && abs(f.y) < .13) {
			float x = (abs(f.x) - .54) / .08, k = floor(x + .5), cell_ = x - k;
			glow = mix(vec3(1., .34, .08), ca, .2) * exp(-sq(cell_ * 5.)) * exp(-sq((f.y + .03) * 13.)) * (1.0 + 2.2 * B) * smoothstep(.30, .42, abs(fract(f.y * 38.) - .5));
		}
		if (n.z > -.5) glow *= 0.;
		base *= .6 + .6 * speck; return glow * 1.3 + base * .02;
	}
	vec3 f0 = mix(vec3(.04), base, metal), diffuse = base * (1. - metal), sum = vec3(0.);
	float air = hid.y;
	Lamp lamps[4];
	lamps[0] = Lamp(KEY, mix(vec3(1., .82, .62), ca, .45) * 105. * (.75 + .6 * K));
	lamps[1] = Lamp(vec3(7.4, 2.6, -3.6), cb * 78. * (.45 + .8 * M + .5 * S));
	lamps[2] = Lamp(vec3(-7.4, .2, -2.2), ca * 34. * (.4 + 1.3 * B));
	lamps[3] = Lamp(vec3(p.x, min(4., 4.05 - .05 * sq(max(abs(p.x) - 3.1, 0.))), -.95), mix(vec3(1., .60, .28), ca, .2) * 2.4);
	for (int i = 0; i < 4; i++) {
		vec3 l = lamps[i].at - p;
		float d2 = dot(l, l), d = sqrt(d2);
		l /= d;
		float nl = max(dot(n, l), 0.);
		if (nl <= 0.) continue;
		float s = i == 0 ? hid.x : 1.;
		vec3 fresnel = f0 + (1. - f0) * pow(1. - max(dot(normalize(l + v), v), 0.), 5.);
		sum += lamps[i].color / d2 * s * (diffuse * nl / PI * 1.6 + fresnel * ggx(n, v, l, rough));
	}
	// The moving lamps leave pools of light where they fall.
	for (int i = 0; i < 4; i++) {
		vec3 v_ = p - BeamAt[i]; float along = dot(v_, BeamAim[i]), off = length(v_ - BeamAim[i] * along) / (.07 + .13 * along);
		if (along < 0. || off > 1.) continue;
		vec3 l = -normalize(v_);
		float nl = max(dot(n, l), 0.);
		sum += BeamLight[i] * smoothstep(1., .55, off) * 22. / (4. + along * along) * (diffuse * nl / PI * 1.6 + (f0 + (1. - f0) * pow(1. - max(dot(normalize(l + v), v), 0.), 5.)) * ggx(n, v, l, rough)) * air;
	}
	vec3 around = mix(vec3(.007, .008, .012), mix(ca, cb, .5) * .022, .6) * (.6 + .7 * E);
	sum += (diffuse * 3. + f0 * 2.) * around * air;
	sum += pow(1. - max(dot(n, v), 0.), 4.) * mix(ca, cb, smoothstep(-3., 3., p.x)) * .07 * air;
	return sum * mix(.22, 1., air);
}
vec3 skyAt(vec3 rd) {
	// Behind the wall it is night, and lamps that shine up into the smoke.
	return mix(vec3(.006, .007, .012), vec3(.002, .0025, .006), smoothstep(0., .5, rd.y)) + mix(ca, cb, smoothstep(-.9, .9, rd.x)) * (.045 * exp(-max(rd.y + .05, 0.) * 4.5) + .006) * (.45 + .6 * E + .35 * K) * (.45 + 1.1 * fbm(vec3(rd.xy * 3.2 + vec2(T * .03, -T * .02), T * .05)));
}`;

const SCENE_SOUND_SYSTEM = {
	id: "system",
	name: "サウンドシステム",
	note: "低音でコーンが動く、積み上げたスピーカーの壁",
	// The wall is averaged here; this is for the grain of the lens.
	steady: 0.55,
	lens: 0.011,
	light: 1.25,
	parts: {
		// How far a bundle of rays, eight pixels wide, goes before it comes near something: the rays need not walk that way.
		reach: `${SCENE_SHADER_LIB}${SYSTEM_LIB}${SYSTEM_SHAPE}
uniform vec2 Full;
void main() {
	vec2 u = R.x < R.y ? (gl_FragCoord.xy * 16. - Full) / Full.x * .82 : (gl_FragCoord.xy * 16. - Full) / Full.y;
	vec3 rd = normalize(Ahead * Zoom + Side * u.x + Over * u.y);
	float t = setOut(Eye, rd), wide = 13. / min(Full.x, Full.y) / Zoom;
	for (int i = 0; i < 40; i++) {
		float d = map(Eye + rd * t).x - t * wide;
		if (d < .004 || t > 26.) break;
		t += d * .86;
	}
	o = vec4(t * .996 - .012, 0., 0., 1.);
}`,
		// What the wet floor mirrors. Half the size will do: water on concrete is no good mirror.
		mirror: `${SCENE_SHADER_LIB}${SYSTEM_LIB}${SYSTEM_SHAPE}${SYSTEM_SURFACE}
void main() {
	vec2 u = centered(gl_FragCoord.xy + Shift); vec3 rd = normalize(Ahead * Zoom + Side * u.x + Over * u.y);
	o = vec4(0., 0., 0., 1.);
	if (rd.y > -.001) return;
	float t = (-1.94 - Eye.y) / rd.y; vec3 p = Eye + rd * t;
	if (t > 26. || p.z > -.8 || wetness(p.xz) < .01) return;
	// The bass shivers in the puddles.
	float ring = sin(length(p.xz - vec2(0., -1.)) * 26. - Bt * TAU * 2.) * .010 * K, rt = .02, hit = -1.;
	vec3 r = reflect(rd, normalize(vec3((noise(p.xz * 8.) - .5) * .022 + ring, 1., (noise(p.xz * 8. + 5.) - .5) * .022 + ring)));
	// It is the wall we look for: from the plane of its front on.
	rt = max((-1.01 - p.z) / max(r.z, .001), .02);
	if (r.z > 0.) for (int i = 0; i < 18; i++) { vec2 d = wall(p + r * rt); if (d.x < .010) { hit = d.y; break; } rt += d.x * .9; if (rt > 12.) break; }
	vec3 m = skyAt(r) * .6;
	if (hit > .5) { vec3 rp = p + r * rt; m = lit(rp, r, normalAt(rp, rt + t), hit, vec2(1., .7)); }
	o = vec4(min(m, vec3(30.)), 1.);
}`,
		// Where each ray meets the wall, and on what.
		march: `${SCENE_SHADER_LIB}${SYSTEM_LIB}${SYSTEM_SHAPE}
uniform sampler2D Reach;
void main() {
	vec2 u = centered(gl_FragCoord.xy + Shift); vec3 rd = normalize(Ahead * Zoom + Side * u.x + Over * u.y);
	float t = max(setOut(Eye, rd), texelFetch(Reach, ivec2(gl_FragCoord.xy) / 8, 0).r), id = -1.;
	for (int i = 0; i < 60; i++) {
		vec2 d = map(Eye + rd * t);
		if (d.x < .0009 * (1. + t)) { id = d.y; break; }
		t += d.x * .88;
		if (t > 26.) break;
	}
	o = vec4(id < -.5 ? 26. : t, id, 0., 1.);
}`,
		// Shadows and corners, at half the size: both are soft.
		hide: `${SCENE_SHADER_LIB}${SYSTEM_LIB}${SYSTEM_SHAPE}${SYSTEM_SURFACE}
uniform sampler2D March;
void main() {
	ivec2 at = ivec2(gl_FragCoord.xy) * 2 + ivec2(int(mod(Fr, 2.)), int(mod(Fr * .5, 2.))); vec2 there = texelFetch(March, min(at, textureSize(March, 0) - 1), 0).rg;
	o = vec4(1., 1., 0., there.x);
	if (there.y < -.5 || there.y > 9.5) return;
	vec2 u = centered(vec2(at) + .5 + Shift); vec3 p = Eye + normalize(Ahead * Zoom + Side * u.x + Over * u.y) * there.x, n = normalAt(p, there.x), l = KEY - p;
	float d = length(l); l /= d;
	if (dot(n, l) > 0. && p.z > before_(p.y)) o.r = shadow(p + n * .012, l, min(d, 8.));
	o.g = open_(p, n);
}`,
		wall: `${SCENE_SHADER_LIB}${SYSTEM_LIB}${SYSTEM_SHAPE}${SYSTEM_SURFACE}
uniform sampler2D March, Hide, Mirror;
// Of the four nearest places those that lie as far away as this point count.
vec2 hidden(vec2 at, float t) {
	vec2 p = at * .5 - .5, i = floor(p), f = p - i, sum = vec2(0.); float all = 0.; ivec2 last = textureSize(Hide, 0) - 1;
	for (int k = 0; k < 4; k++) {
		vec2 s = vec2(k & 1, k >> 1), w = mix(1. - f, f, s); vec4 h = texelFetch(Hide, clamp(ivec2(i + s), ivec2(0), last), 0);
		float share = (w.x * w.y + .02) / (.0004 + sq((h.a - t) / t)); sum += h.rg * share; all += share;
	}
	return sum / all;
}
void main() {
	vec2 frag = gl_FragCoord.xy + Shift, u = centered(frag);
	vec3 ro = Eye, rd = normalize(Ahead * Zoom + Side * u.x + Over * u.y);
	vec2 there = texelFetch(March, ivec2(gl_FragCoord.xy), 0).rg;
	float t = there.x, id = there.y; vec3 p = ro + rd * t;
	vec3 sky = skyAt(rd), c = sky;
	if (id > -.5) {
		c = lit(p, rd, normalAt(p, t), id, hidden(gl_FragCoord.xy, t));
		if (id < .5) c += texture(Mirror, frag / R).rgb * mix(.05, 1.3, wetness(p.xz)) * mix(.40, 1., .05 + .95 * pow(1. - max(-rd.y, 0.), 5.));
		c = mix(c, sky * 1.3, 1. - exp(-t * .012));
	}
	// The haze in front of the wall and behind it, and the lamps that light it.
	vec3 haze = vec3(0.), q;
	float end = min(t, 22.), first = dither(gl_FragCoord.xy);
	for (int k = 0; k < 7; k++) {
		float on = beam(ro, rd, end, BeamAt[k], BeamAim[k], .07, k < 4 ? .13 : .10, q);
		if (on <= 0.) continue;
		vec3 w = q - BeamAt[k]; float s = dot(w, BeamAim[k]), off = dot(w, normalize(cross(BeamAim[k], rd))) / (.07 + .13 * s);
		vec3 drift = q * vec3(.8, 1.1, .8) + vec3(T * .09, -T * .05, 0.);
		float fine = noise(drift * 4.1 + 7.), cloud = noise(drift) * .58 + noise(drift * 2.07 + 3.1) * .29 + fine * .13;
		haze += BeamLight[k] * min(on, 5.) * (.34 + 1.7 * smoothstep(.28, .80, cloud + .14 * (fine - .5))) * (.65 + .7 * noise(vec2(off * 3. + 30. + T * .3, float(k) * 7.))) * (.8 + .8 * exp(-off * off * 8.)) * exp(-s * .10)
			// What lies right before the lens would lay a veil over everything.
			* smoothstep(.4, 3.6, dot(q - ro, rd));
	}
	c += haze * .058;
	for (int i = 0; i < 3; i++) {
		q = ro + rd * (float(i) + first) / 3. * min(end, 14.);
		// Low smoke, thicker over the floor.
		c += mix(ca, cb, clamp(.5 + .08 * q.x, 0., 1.)) * (.10 + 1.2 * smoothstep(.30, .75, fbm(q * vec3(.6, 1., .6) + vec3(T * .09, -T * .05, 0.)))) * exp(-max(q.y + 1.9, 0.) * .55) * min(end, 14.) * .00073 * (.6 + 2.2 * B);
	}
	c = min(max(c * 1.5, vec3(0.)), vec3(60.));
	o = vec4(c, t);
}`,
		// This frame and those before it, looked up where they were seen from the last place of the camera.
		gather: `${SCENE_SHADER_LIB}${SYSTEM_LIB}
uniform sampler2D Now, Old; uniform float Keep, ZoomOld; uniform vec3 EyeOld, SideOld, OverOld, AheadOld;
vec3 toned(vec3 c) { return c / (1. + luma(c)); }
// The old picture between its pixels, without the blur that a plain look would add each time (Catmull-Rom).
vec3 old(vec2 uv) {
	vec2 size = vec2(textureSize(Old, 0)), p = uv * size, c = floor(p - .5) + .5, f = p - c;
	vec2 w0 = f * (-.5 + f * (1. - .5 * f)), w1 = 1. + f * f * (-2.5 + 1.5 * f), w2 = f * (.5 + f * (2. - 1.5 * f)), w3 = f * f * (-.5 + .5 * f), w = w1 + w2, m = (c + w2 / w) / size, a = (c - 1.) / size, b = (c + 2.) / size;
	vec4 s = vec4(texture(Old, vec2(m.x, a.y)).rgb, 1.) * w.x * w0.y + vec4(texture(Old, vec2(a.x, m.y)).rgb, 1.) * w0.x * w.y + vec4(texture(Old, m).rgb, 1.) * w.x * w.y + vec4(texture(Old, vec2(b.x, m.y)).rgb, 1.) * w3.x * w.y + vec4(texture(Old, vec2(m.x, b.y)).rgb, 1.) * w.x * w3.y;
	return max(s.rgb / s.a, vec3(0.));
}
void main() {
	ivec2 p = ivec2(gl_FragCoord.xy), last = textureSize(Now, 0) - 1;
	vec4 here = texelFetch(Now, p, 0);
	vec3 sum = vec3(0.), squares = vec3(0.); float near_ = 99.;
	for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
		vec4 s = texelFetch(Now, clamp(p + ivec2(x, y), ivec2(0), last), 0); vec3 c = toned(s.rgb);
		sum += c; squares += c * c; near_ = min(near_, s.a);
	}
	vec3 mean = sum / 9., wide = sqrt(max(squares / 9. - mean * mean, 0.)) * 1.3 + .001;
	// The nearer of what meets at an edge carries it along.
	vec2 u = centered(gl_FragCoord.xy);
	vec3 at = Eye + normalize(Ahead * Zoom + Side * u.x + Over * u.y) * near_ - EyeOld;
	vec2 v = vec2(dot(at, SideOld), dot(at, OverOld)) / max(dot(at, AheadOld), .01) * ZoomOld, uv = (R.x < R.y ? (v * R.x / .82 + R) * .5 : (v * R.y + R) * .5) / R;
	float keep = Keep * step(0., min(min(uv.x, uv.y), 1. - max(uv.x, uv.y)));
	vec3 c = mix(toned(here.rgb), clamp(toned(old(uv)), mean - wide, mean + wide), keep);
	o = vec4(c / max(1. - luma(c), .02), here.a);
}`,
		// A microphone waits before the wall. And how far out of focus each point is, for the lens.
		whole: `${SCENE_SHADER_LIB}${SYSTEM_LIB}
uniform sampler2D Whole; uniform float Mic, Chroma;
float rod(vec2 p, vec2 a, vec2 b, float r, float s) { p -= a; b -= a; float h = clamp(dot(p, b) / dot(b, b), 0., 1.); return length(p - b * h) - mix(r, s, h); }
void main() {
	vec4 c = texelFetch(Whole, ivec2(gl_FragCoord.xy), 0); float t = c.a, blur = clamp(abs(t - Focus) / t * 1.1 - .04, 0., 1.);
	if (t > 25.) blur = .5;
	if (Mic > .5) {
		vec2 u = centered(gl_FragCoord.xy); vec3 rd = normalize(Ahead * Zoom + Side * u.x + Over * u.y), p = Eye + rd * ((-6.7 - Eye.z) / rd.z);
		vec2 q = p.xy - vec2(-1.55, -.42); q.x += .004 * sin(T * .9) + .006 * K * sin(Bt * 40.);
		vec2 up = normalize(vec2(-.42, .55)), m = vec2(dot(q, vec2(up.y, -up.x)), dot(q, up));
		float head = length(m - vec2(0., .10)) - .036, ring = max(abs(m.y - .068) - .007, abs(m.x) - .038), body = rod(m, vec2(0., .055), vec2(0., -.10), .026, .016), stand = min(rod(q, vec2(.012, -.03), vec2(.02, -1.6), .010, .012), rod(q, vec2(.0, -.055), vec2(.02, -.09), .020, .017));
		float cable = abs(q.x - .036 - .030 * sin(q.y * 6. + 1.)) - .0055 + max(q.y + .10, 0.) * 9.;
		float d = min(min(head, ring), min(min(body, stand), cable)), soft_ = .0060;
		// Each part is round: which way its surface looks follows from how far beside its middle we are.
		vec3 n; vec2 right = vec2(up.y, -up.x); float rough = .35, base = .03;
		if (d == head) { vec2 w = (m - vec2(0., .10)) / .036; n = vec3(right * w.x + up * w.y, 0.); base = .10 * smoothstep(.15, .85, .5 + .5 * sin(m.x * 1150.) * sin(m.y * 1150.)); rough = .4; }
		else if (d == ring) { n = vec3(right * m.x / .038, 0.); base = .30; }
		else if (d == body) n = vec3(right * m.x / mix(.016, .026, clamp((m.y + .1) / .155, 0., 1.)), 0.);
		else if (d == cable) { n = vec3(0.); base = .01; }
		else { n = vec3(clamp((q.x - .012 + .005 * q.y) / .0125, -.95, .95), 0., 0.); base = .12; rough = .25; }
		float l = min(dot(n, n), 1.); n = vec3(n.xy, sqrt(1. - l));
		vec3 v = vec3(0., 0., 1.), one = normalize(vec3(-.8, .45, -.15)), two = normalize(vec3(.85, .35, -.1)), key = normalize(vec3(-.5, .8, .5));
		vec3 lit_ = (ca * (max(dot(n, one), 0.) * base + (.06 + .5 * pow(1. - n.z, 3.)) * ggx(n, v, one, rough)) + cb * (max(dot(n, two), 0.) * base + (.06 + .5 * pow(1. - n.z, 3.)) * ggx(n, v, two, rough))) * (.7 + .8 * E + .6 * K);
		lit_ += (max(dot(n, key), 0.) * base + .05 * ggx(n, v, key, rough)) * mix(vec3(1.), ca, .5) * .8;
		float cover = smoothstep(soft_, -soft_, d);
		c.rgb = mix(c.rgb, lit_, cover); blur *= 1. - cover;
	}
	o = vec4(mix(vec3(luma(c.rgb)), c.rgb, Chroma), blur);
}`,
		// Dust in the light. A kick throws what floats before the cones.
		dust: [
			`${SCENE_SHADER_LIB.replace("out vec4 o;", "")}
in vec2 at; flat in vec3 light; out vec4 o;
void main() { float r = length(at); o = vec4(light * smoothstep(1., .55, r) * (.7 + .5 * smoothstep(.4, .9, r)), 0.); }`,
			`${SCENE_SHADER_LIB.replace("out vec4 o;", "")}${SYSTEM_LIB}
out vec2 at; flat out vec3 light;
void main() {
	float n = float(gl_InstanceID), a = hash1(n), b = hash1(n + .37e4), c = hash1(n + .71e4), d = hash1(n + 1.13e4);
	at = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; light = vec3(0.); gl_Position = vec4(9., 9., 9., 1.);
	// They fill a room around what the camera looks at, and drift through it.
	vec3 mid = Eye + Ahead * mix(2.2, Focus, .6), room = vec3(3.4, 2.2, 2.4) * mix(.45, 1.5, smoothstep(1.5, 8., Focus));
	vec3 p = vec3(a, b, c) * 2. - 1.; p += vec3(T * (.010 + .012 * d) + .05 * sin(T * .3 + a * 40.), -T * .008 * (.5 + c), .04 * sin(T * .23 + b * 40.)) / room.x * 1.5 - mid / room;
	p = (fract(p * .5 + .5) * 2. - 1.) * room + mid;
	if (p.z > -1.12 || p.y < -1.9) return;
	float column = floor(p.x / 2.04 + .5) * 2.04, before = exp(-sq((p.x - column) / .75) - sq((p.y - .9) / .75)) * exp(-(-1.1 - p.z) * .9);
	p.z -= before * K * (.35 + .5 * d); p.xy += (p.xy - vec2(column, .9)) * before * K * .25;
	vec3 v = p - Eye; float deep = dot(v, Ahead);
	if (deep < .35) return;
	float px = 2. / min(R.x, R.y), real = (.0022 + .0035 * d * d * d) / deep * Zoom, blur = .020 * abs(1. - deep / Focus) / deep * 1.6, wide = max(sqrt(real * real + blur * blur), px * 1.1);
	vec2 u = vec2(dot(v, Side), dot(v, Over)) / deep * Zoom + at * min(wide, .05);
	gl_Position = vec4(R.x < R.y ? vec2(u.x / .82, u.y * R.x / (R.y * .82)) : vec2(u.x * R.y / R.x, u.y), 0., 1.);
	vec3 sum = mix(ca, cb, smoothstep(-3., 3., p.x)) * .10;
	for (int i = 0; i < 4; i++) { vec3 w = p - BeamAt[i]; float s = dot(w, BeamAim[i]), off = length(w - BeamAim[i] * s) / (.07 + .13 * max(s, 0.)); if (s > 0.) sum += BeamLight[i] * smoothstep(1.1, .5, off) * 1.3; }
	// Flakes turn, and flash when they lie right.
	light = sum * (real * real) / (wide * wide) * (.6 + 5. * pow(.5 + .5 * sin(T * (1.5 + 3. * a) + b * 60.), 8.)) * (.7 + 1.6 * before * K) * 5.;
}`,
		],
	},
	simulate: (kit) => {
		const beams = {
			"BeamAt[0]": new Float32Array(SYSTEM_BEAMS.flat()),
			"BeamAim[0]": new Float32Array(21),
			"BeamLight[0]": new Float32Array(21),
			"Push[0]": new Float32Array(21),
		};
		const targets = {};
		let known = "";
		let camera = null;
		let take = -1;
		const cameraAt = ({ Bt: beat, T: time, Sec: section, K: kick, R: [width, height] }) => {
			const here = mod(Math.floor(beat / 16) + section, SYSTEM_TAKES.length);
			const { from, to, at, until, zoom } = SYSTEM_TAKES[here];
			// It starts and stops softly within its take.
			const share = mod(beat / 16, 1);
			const go = share + 0.08 * Math.sin(share * 2 * Math.PI) * -1;
			const between = (a, b) => a.map((value, k) => value + (b[k] - value) * go);
			const eye = between(from, to);
			// Held by hand, and shaken by the kick.
			eye[0] += Math.sin(time * 0.5) * 0.04 + Math.sin(time * 31) * 0.004 * kick;
			eye[1] += Math.cos(time * 0.4) * 0.03 + Math.cos(time * 27) * 0.004 * kick;
			const way = between(at, until).map((value, k) => value - eye[k]);
			const far = Math.hypot(...way);
			const ahead = way.map((value) => value / far);
			const flat = Math.hypot(ahead[0], ahead[2]);
			const side = [ahead[2] / flat, 0, -ahead[0] / flat];
			const over = [
				ahead[1] * side[2] - ahead[2] * side[1],
				ahead[2] * side[0] - ahead[0] * side[2],
				ahead[0] * side[1] - ahead[1] * side[0],
			];
			const cut = here !== take;
			take = here;
			return {
				cut,
				values: {
					Eye: eye,
					Side: side,
					Over: over,
					Ahead: ahead,
					Zoom: zoom * (width < height && here === 0 ? 1.2 : 1),
					Focus: far - 0.6,
				},
			};
		};
		return {
			get targets() {
				return Object.values(targets);
			},
			step({ T: time, Bt: beat, M: mid, B: bass, E: energy, K: kick, S: snare, Hits: hits, ca, cb, cc }) {
				for (let i = 0; i < 7; i++) {
					// The bass pushes a cone out, a kick throws it; no two boxes hang on quite the same signal.
					const own = 0.8 + 0.3 * haltonPoint(i + 1, 3);
					const hum = 0.006 * bass * Math.sin(beat * Math.PI * 8 + i);
					const pushed = [0, 0.35].map((more) => -(0.03 * bass + 0.115 * kick * (own + 0.2 * more) + hum));
					beams["Push[0]"].set([...pushed, -0.04 * mid - 0.05 * snare], i * 3);
				}
				SYSTEM_BEAMS.forEach((_, i) => {
					const swing = 0.42 * Math.sin(time * 0.32 + i * 1.9) + 0.25 * Math.sin((beat * Math.PI) / 8 + i);
					// Those before the wall sweep down over it; those behind it stand up into the night.
					const aim =
						i < 4
							? [swing, -1, 0.02 + 0.36 * Math.cos(time * 0.27 + i * 1.3)]
							: [(i === 4 ? -0.35 : i === 5 ? 0.35 : 0) + 0.6 * swing, 1, -0.12];
					const length = Math.hypot(...aim);
					const power =
						i < 4
							? 0.45 + 0.9 * mid + ((hits[0] + i) % 2 ? 1.5 * kick : 0)
							: 0.35 + 0.7 * energy + 1.4 * snare * (i === 6 ? 1 : 0.6);
					beams["BeamAim[0]"].set(
						aim.map((value) => value / length),
						i * 3,
					);
					beams["BeamLight[0]"].set(
						[ca, cb, cc, cb, ca, cb, cc][i].map((channel) => channel * power),
						i * 3,
					);
				});
			},
			draw(target, inputs) {
				const { width, height } = target;
				if (known !== `${width}x${height}`) {
					kit.drop(...Object.values(targets));
					targets.reach = kit.target(Math.ceil(width / 8), Math.ceil(height / 8), "exact", { sharp: true });
					targets.march = kit.target(width, height, "exact", { sharp: true });
					targets.hide = kit.target(width >> 1, height >> 1);
					targets.mirror = kit.target(width >> 1, height >> 1);
					targets.wall = kit.target(width, height);
					targets.whole = kit.pair(width, height);
					known = `${width}x${height}`;
					camera = null;
				}
				const { cut, values } = cameraAt(inputs);
				const old = camera ?? values;
				const all = { ...inputs, ...beams, ...values };
				const turn = (inputs.Fr % 16) + 1;
				all.Shift = [haltonPoint(turn, 2) - 0.5, haltonPoint(turn, 3) - 0.5];
				kit.pass("system:reach", targets.reach, { ...all, Full: inputs.R });
				const { mirror } = targets;
				kit.pass("system:mirror", mirror, { ...all, R: [mirror.width, mirror.height] });
				const { march, hide } = targets;
				kit.pass("system:march", march, { ...all, Reach: targets.reach });
				kit.pass("system:hide", hide, { ...all, March: march });
				kit.pass("system:wall", targets.wall, { ...all, March: march, Hide: hide, Mirror: mirror });
				const before = Object.fromEntries(
					["Eye", "Side", "Over", "Ahead", "Zoom"].map((name) => [`${name}Old`, old[name]]),
				);
				kit.pass("system:gather", targets.whole.next, {
					...all,
					...before,
					Now: targets.wall,
					Old: targets.whole.old,
					Keep: cut || !camera ? 0 : 0.9,
				});
				targets.whole.flip();
				camera = values;
				kit.pass("system:whole", target, {
					...all,
					Whole: targets.whole.old,
					Mic: take === 0 ? 1 : 0,
					Chroma: chromaOf(inputs),
				});
				kit.pass("system:dust", target, all, { strips: SYSTEM_DUST, add: true });
			},
		};
	},
};
