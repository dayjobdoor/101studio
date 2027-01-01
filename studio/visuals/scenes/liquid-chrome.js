// Liquid metal over a black, wet floor in a round studio. Drops leave and join the body with the bands of the sound,
// kicks throw small ones off it that fall back in; soft lamps glide over it, and a ring of lights around it, a light to
// a band, stands in the metal, in the floor and, out of focus, behind.

const SCENE_LIQUID_CHROME = {
	id: "chrome",
	name: "液体クローム",
	note: "音の高さごとに波打つ、鏡のような液体の金属",
	steady: 0.72,
	light: 1.0,
	inputs: "uniform vec4 Drops[7]; uniform vec4 Beads[12]; uniform float Reach;",
	/** Seven drops on their ways, each as large and as far out as its band of the sound is loud; and the small ones. */
	simulate: () => {
		const drops = new Float32Array(28);
		const beads = new Float32Array(48);
		const speeds = new Float32Array(36);
		let reach = 2;
		let next = 0;
		let heard = null;
		/** Throws a small drop off the body, in a direction that follows from how many there have been. */
		const throwBead = (speed, size) => {
			const i = 3 + (next % 9);
			const [turn, up] = [next * 2.39996, Math.sin(next * 1.7) * 0.75];
			next++;
			const flat = Math.sqrt(1 - up * up);
			const way = [Math.cos(turn) * flat, up, Math.sin(turn) * flat];
			way.forEach((x, k) => {
				beads[i * 4 + k] = x * 0.8;
				speeds[i * 3 + k] = x * speed;
			});
			beads[i * 4 + 3] = size * (0.7 + 0.6 * Math.abs(Math.sin(next * 5.3)));
		};
		return {
			targets: [],
			pictures: () => ({ "Drops[0]": drops, "Beads[0]": beads, Reach: reach }),
			step({ T: time, Hits: hits }, steps) {
				reach = 1.3;
				for (let i = 0; i < 7; i++) {
					const loud = visualState.ear.columns[Math.round((0.05 + i * 0.12) * (EAR_COLUMNS - 1))];
					const a = time * (0.31 + i * 0.043) + i * 2.4;
					const far = 0.7 + 0.72 * loud + 0.2 * Math.sin(time * 0.4 + i);
					drops[i * 4] = Math.sin(a) * Math.cos(a * 0.53 + i) * far * 1.3;
					drops[i * 4 + 1] = Math.sin(a * 0.71 + i * 1.7) * far * 0.8;
					drops[i * 4 + 2] = Math.cos(a * 0.93 + i * 0.6) * far;
					drops[i * 4 + 3] = 0.27 + 0.34 * loud * loud + 0.07 * Math.sin(i * 5);
					reach = Math.max(reach, Math.hypot(...drops.subarray(i * 4, i * 4 + 3)) + drops[i * 4 + 3] + 0.1);
				}
				if (heard && hits[0] !== heard[0]) for (let k = 0; k < 3; k++) throwBead(4.6, 0.075);
				if (heard && hits[1] !== heard[1]) for (let k = 0; k < 2; k++) throwBead(5.4, 0.045);
				heard = [...hits];
				// Three keep circling; the others fly out, and the body draws them back in.
				for (let i = 0; i < 3; i++) {
					const a = time * (0.23 + 0.05 * i) + i * 2.1;
					beads[i * 4] = Math.cos(a) * (1.95 + 0.2 * i);
					beads[i * 4 + 1] = 0.55 * Math.sin(a * 0.8 + i * 2);
					beads[i * 4 + 2] = Math.sin(a) * (1.95 + 0.2 * i);
					beads[i * 4 + 3] = 0.1 - 0.022 * i;
				}
				for (let n = 0; n < steps; n++)
					for (let i = 3; i < 12; i++) {
						if (!beads[i * 4 + 3]) continue;
						for (let k = 0; k < 3; k++) {
							speeds[i * 3 + k] += (-3.4 * beads[i * 4 + k] - 1.1 * speeds[i * 3 + k]) * SCENE_STEP;
							beads[i * 4 + k] += speeds[i * 3 + k] * SCENE_STEP;
						}
						const at = Math.hypot(beads[i * 4], beads[i * 4 + 1], beads[i * 4 + 2]);
						if (at < 0.6) beads[i * 4 + 3] = 0;
					}
			},
		};
	},
	paint: `
const float FLOOR = -1.72, WALL = 8.;
float blend(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * h * k / 6.; }
float map(vec3 p) {
	float l = length(p), d = l - .88 - .22 * B - .08 * K;
	for (int i = 0; i < 7; i++) d = blend(d, length(p - Drops[i].xyz) - Drops[i].w, .85);
	// Ripples run from the middle with every kick; the highs roughen the skin.
	return d + .020 * K * sin(l * 17. - fract(Bt) * 20.) + .010 * H * sin(p.x * 11. + T * 2.) * sin(p.y * 12. - T * 1.7) * sin(p.z * 10.5);
}
vec3 normalAt(vec3 p) {
	vec2 e = vec2(.0025, -.0025);
	return normalize(e.xyy * map(p + e.xyy) + e.yyx * map(p + e.yyx) + e.yxy * map(p + e.yxy) + e.xxx * map(p + e.xxx));
}
// The finest waves, too small to move the shape: they cross each other over the skin and stand up with the hats.
vec3 shiver(vec3 p, vec3 n) {
	float high = .0035 + .030 * C + .014 * H, t = mod(T, 628.318);
	vec3 a = vec3(.62, .31, .72), b = vec3(-.71, .52, .47), c = vec3(.18, -.88, .44);
	vec3 w = a * cos(dot(p, a) * 33. + t * 5.) + b * cos(dot(p, b) * 41. - t * 6.) + c * cos(dot(p, c) * 29. + t * 4.) + .7 * (a - b) * cos(dot(p, a - c) * 47. + t * 7.);
	w *= .4 + 1.2 * noise(p * 2.6 + vec3(0., t * .4, 0.));
	return normalize(n + (w - n * dot(w, n)) * high);
}
// A soft box, brightest in its middle.
float panel(vec3 r, vec3 to, vec2 size, float soft, float roll) {
	vec3 f = normalize(to), s = normalize(cross(vec3(0., 1., 0.), f));
	float z = dot(r, f);
	if (z < .05) return 0.;
	vec2 p = vec2(dot(r, s), dot(r, cross(f, s))) / z * rot(roll), d = abs(p) - size;
	return smoothstep(soft, -soft, max(d.x, d.y)) * z * (.30 + .95 * exp(-dot(p / size, p / size) * 1.3));
}
// The round wall and the lights standing before it, a ray from \`o\` seen as sharp as \`soft\` allows.
vec3 wallAt(vec3 o, vec3 r, float soft) {
	float a = max(dot(r.xz, r.xz), 1e-5), b = dot(o.xz, r.xz), t = (sqrt(max(b * b + a * (WALL * WALL - dot(o.xz, o.xz)), 0.)) - b) / a;
	vec3 p = o + r * t;
	float turn = atan(p.x, p.z) / TAU, up = p.y - FLOOR, side = turn * 18., k = floor(side), x = (fract(side) - .5) * TAU * WALL / 18.;
	vec3 wall = mix(cb, ca, .5 + .5 * sin(turn * TAU + T * .06 + Sec * 2.));
	// Washed with light from its foot, uneven as plaster is, and dark above.
	vec3 c = wall * exp(-max(up, 0.) * .46) * .20 * (.55 + .6 * E) * (.75 + .5 * noise(vec2(p.x * .7 + p.z * .9, p.y * .9)));
	c += mix(wall, vec3(.5), .3) * .006;
	// The bands go up from one side to the other and back, so that no two unlike ones meet.
	float band = abs(mod(k + 9., 18.) - 9.) / 9., loud = spec(.04 + .8 * band), tall = .5 + 3.2 * loud;
	float out_ = length(vec2(x, max(max(up - tall, .12 - up), 0.))), wide = .055 + soft;
	vec3 tone = pal(band * .66 + Sec * .33);
	c += (mix(tone, vec3(1.), .12) * smoothstep(wide, wide * .6, out_) * (1.25 - .85 * sq(min(out_ / wide, 1.))) * .11 / (.03 + wide) + tone * .16 * exp(-out_ * 2.6)) * (.30 + 2.3 * loud * loud);
	return c * smoothstep(-.4, .1, up);
}
// All that hangs over the scene to be mirrored.
vec3 lampsAt(vec3 r, float soft) {
	vec3 c = vec3(1., .97, .92) * panel(r, vec3(.2, 1., .25), vec2(.95, .46), .05 + soft, .3 + .2 * sin(T * .11)) * (2.1 + 1.9 * K);
	c += vec3(1., .97, .92) * panel(r, vec3(-.7, .55, 1.), vec2(.34, .62), .05 + soft, .2) * 1.0;
	c += ca * panel(r, vec3(-1., .35, -.35), vec2(.13, 1.2), .03 + soft, .14 * sin(T * .3)) * (4.5 + 7. * B);
	c += cb * panel(r, vec3(1., .30, .25), vec2(.15, 1.2), .04 + soft, -.16) * (4. + 6. * M);
	return c;
}
// The studio as a mirror at \`o\` sees it: the floor below only gives back what stands around it.
vec3 studio(vec3 o, vec3 r) {
	if (r.y > -.001 || (FLOOR - o.y) / r.y > 7.) return wallAt(o, r, .02) + lampsAt(r, 0.);
	vec3 p = o + r * ((FLOOR - o.y) / r.y), m = vec3(r.x, -r.y, r.z);
	// Under the body lies its shadow.
	float dark = 1. - .8 * exp(-dot(p.xz, p.xz) * .45);
	return (wallAt(p, m, .10) * .30 + lampsAt(m, .14) * .045) * dark + mix(ca, cb, .5) * .004;
}
float march(vec3 ro, vec3 rd, int steps, float near) {
	// Only within the ball that holds the body and its drops.
	float b = dot(ro, rd), c = dot(ro, ro) - Reach * Reach, h = b * b - c;
	if (h < 0.) return -1.;
	h = sqrt(h);
	float t = max(-b - h, .01), far = -b + h, d;
	for (int i = 0; i < steps; i++) {
		d = map(ro + rd * t);
		// The last step is taken too: else layers of nearly the same place would show, enlarged by the second mirror.
		if (d < near * (.3 + t)) return t + d;
		// Never less than a little: along a hollow the steps would grow too small to get out of it.
		t += max(d * .92, near * 3.);
		if (t > far) return -1.;
	}
	// A ray that still creeps along the skin has all but met it.
	return d < max(near * 20., .02) ? t : -1.;
}
// The small drops are true balls: met by reckoning. Answers the way to the nearest one before \`far\`, and which.
float beadAt(vec3 ro, vec3 rd, float far, out vec3 n) {
	float t = -1.;
	for (int i = 0; i < 12; i++) {
		if (Beads[i].w <= 0.) continue;
		vec3 o = ro - Beads[i].xyz;
		float b = dot(o, rd), h = b * b - dot(o, o) + Beads[i].w * Beads[i].w, s = -b - sqrt(max(h, 0.));
		if (h > 0. && s > .01 && s < far) { far = t = s; n = normalize(o + rd * s); }
	}
	return t;
}
vec3 filmOf(float facing, vec3 p) { return mix(vec3(1.), pal(facing * 1.1 + T * .02 + p.y * .12) * 1.7 + .12, .34); }
// What the metal gives back at a place of the body: the studio, or itself.
vec3 metal(vec3 p, vec3 n, vec3 rd, bool twice) {
	vec3 r = reflect(rd, n), seen, m;
	float facing = max(dot(n, -rd), 0.), fresnel = pow(1. - facing, 5.);
	float t = twice ? march(p + n * .02, r, 40, .0006) : -1., s = twice ? beadAt(p + n * .02, r, t > 0. ? t : 9., m) : -1.;
	if (s > 0.) seen = studio(p, reflect(r, m)) * .85;
	else if (t > 0.) {
		vec3 p2 = p + n * .02 + r * t, n2 = normalAt(p2);
		seen = studio(p2, reflect(r, n2)) * .82 * mix(vec3(1.), pal(.3 + p2.y * .2), .3);
	} else seen = studio(p, r);
	float open_ = clamp(map(p + n * .22) / .22, 0., 1.);
	return seen * mix(vec3(.80, .82, .86), vec3(1.), fresnel) * filmOf(facing, p) * (.45 + .55 * open_);
}
vec4 paint(vec2 frag) {
	vec2 u = centered(frag);
	float turn = T * .16 + .4;
	vec3 ro = vec3(sin(turn) * 4.6, .42 + .34 * sin(T * .13), cos(turn) * 4.6), rd = lookAt(ro, vec3(0., -.16, 0.), u, 1.75, .05 * sin(T * .2)), n, c;
	float ground = rd.y < -.001 ? (FLOOR - ro.y) / rd.y : 1e4, t = march(ro, rd, 64, .0011), s = beadAt(ro, rd, t > 0. ? t : 9., n);
	if (s > 0. && s < ground) {
		vec3 p = ro + rd * s;
		return vec4(metal(p, shiver(p, n), rd, false), 1.);
	}
	if (t > 0. && t < ground) {
		vec3 p = ro + rd * t;
		return vec4(metal(p, shiver(p, normalAt(p)), rd, true), 1.);
	}
	// Behind: the wall and its lights out of focus.
	c = wallAt(ro, rd, .10) * .62;
	vec3 p = ro + rd * ground;
	float off = length(p.xz);
	if (ground < 40. && off < WALL) {
		// A film of water on black stone: each kick sends a ring over it, the bass keeps it trembling.
		float ring = off * 5.5 - fract(Bt) * 9., run = (.030 * K * exp(-sq(off - .4 - fract(Bt) * 3.2) * 1.2) + .006 * B) * cos(ring * 2.);
		vec2 way = p.xz / max(off, .01);
		vec2 swell = vec2(noise(p.xz * 3.2 + T * .25), noise(p.xz * 3.2 - T * .22 + 30.)) - .5, grit = vec2(noise(p.xz * 38.), noise(p.xz * 38. + 50.)) - .5;
		vec3 m = normalize(vec3(way * run + swell * .020 + grit * .008, 0.).xzy + vec3(0., 1., 0.)), r = reflect(rd, m), k;
		float shine = .07 + .93 * pow(1. - max(-dot(rd, m), 0.), 5.), t2 = march(p, r, 28, .004), s2 = beadAt(p, r, t2 > 0. ? t2 : 9., k);
		vec3 seen;
		if (s2 > 0.) seen = studio(p + r * s2, reflect(r, k));
		else if (t2 > 0.) { vec3 p2 = p + r * t2; seen = metal(p2, normalAt(p2), r, false); }
		else seen = wallAt(p, r, .22) * .8;
		float dark = 1. - .75 * exp(-off * off * .5);
		vec3 stone = seen * shine * 2.1 + mix(ca, cb, .5 + .5 * sin(atan(p.x, p.z) + T * .06)) * .020 * dark * (.6 + .5 * noise(p.xz * 9.)) * (.6 + E);
		// A pool of light from the soft box above.
		stone += vec3(1., .97, .92) * exp(-dot(p.xz - vec2(.5, .6), p.xz - vec2(.5, .6)) * .28) * .012 * dark * (1. + 1.5 * K);
		c = mix(stone, c, smoothstep(4.5, WALL, off) * .8);
	}
	return vec4(c + vec3(.002, .0025, .004), 1.);
}`,
};
