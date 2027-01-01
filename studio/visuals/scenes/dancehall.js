// A dance at night, seen from within the crowd: moving lamps on a truss draw beams into the smoke, over a stage with stacks
// of speakers, and the people bounce to the beat, each in their own way. The lamps change their figure every eight beats
// and flash with the drums; the camera takes another place every eight bars.
//
// How it is made: people are puppets of a few parts (heads, trunks, arms, hands), each modeled once in the round and kept
// with its surface's direction in a table, so that the light behind them draws true edges on every one of them, however
// many there are. The rows near the lens are drawn apart and blurred. Smoke and beams are soft: half the size will do.

/** Where the lamps point, by their place in the row (-1 to 1), their number and the swing of the beat. */
const DANCE_FIGURES = [
	(x, i, b) => [x * 1.5 + 0.7 * Math.sin(b * 0.5 + i * 0.55), -1.7, -1.5 + 0.8 * Math.cos(b * 0.5 + i * 0.55)],
	(x, _, b) => [-x * 2.1, -1.35 - 0.35 * Math.sin(b), -1.9],
	(_, i, b) => [(i % 2 ? -1 : 1) * (1.1 + 0.5 * Math.sin(b)), -1.6, -1.3],
	(x, _, b) => [0.8 * Math.sin(b * 0.5 + x * 3), -0.45 + 0.7 * Math.sin(b * 0.25 + x * 2), -2],
	(x, _, b) => [x * 2.6, -0.65 - 0.55 * Math.abs(Math.sin(b * 0.5 + x)), -1.6],
];

const DANCE_LAMPS = 13;
/** Rows of people from the stage to behind the camera, and how many stand in each. */
const DANCE_ROWS = 14;
const DANCE_ROW = 28;
/** Parts of a person, in the order they are drawn: flag, two forearms, phone, trunk, two upper arms, headphones, head. */
const DANCE_PARTS = 9;
/** Lamps on the two strings over the crowd. */
const DANCE_BULBS = 44;

/** Where the camera stands and how it moves within a take: from, to, zoom, and which way it looks (sideways). */
const DANCE_TAKES = [
	{ from: [0.35, 2.0, 0.0], to: [-0.25, 1.96, 0.35], zoom: 2.3, turn: [0.0, 0.0] },
	{ from: [-1.9, 1.88, 1.5], to: [-1.35, 1.9, 1.75], zoom: 1.75, turn: [0.2, 0.13] },
	{ from: [0.5, 2.25, 2.3], to: [0.1, 2.12, 2.75], zoom: 1.95, turn: [-0.03, 0.02] },
	{ from: [2.1, 1.86, 0.9], to: [1.5, 1.92, 1.15], zoom: 1.9, turn: [-0.2, -0.14] },
];

// What all programs of the scene know: the lamps, the camera, and how a point of the hall comes to its place in the picture.
const DANCE_LIB = `
const int LAMPS = ${DANCE_LAMPS};
uniform vec3 LampAt[LAMPS], LampAim[LAMPS], LampLight[LAMPS];
uniform vec3 Eye, Side, Ahead;
uniform vec2 Lens;                       // zoom, and the height of the horizon in the picture
uniform float Up;                        // how ready the people are to raise their hands
uniform float Chroma;                    // 1, or little where the palette is all but gray: skin and wood follow it
uniform float Live;                      // how much they move, following the music slowly
// What someone wears: 0 a T-shirt, 1 a vest, 2 a string vest, 3 a football shirt, 4 a shirt, 5 a hoodie, 6 a jacket, 7 a rucksack.
int wears(float id) { float n = hash1(id + 71.); if (id == 900.) return 0; if (id == 901.) return 6; return n < .25 ? 0 : n < .34 ? 1 : n < .42 ? 2 : n < .57 ? 3 : n < .71 ? 4 : n < .83 ? 5 : n < .92 ? 6 : 7; }
vec3 rayOf(vec2 frag) { vec2 u = centered(frag); return normalize(Ahead * Lens.x + Side * u.x + vec3(0., u.y - Lens.y, 0.)); }
`;
// Another place for the picture's point, for programs of the vertex kind.
const DANCE_PLACE = `
vec2 toPicture(vec2 u) { return R.x < R.y ? vec2(u.x / .82, u.y * R.x / (R.y * .82)) : vec2(u.x * R.y / R.x, u.y); }
`;

// The parts of people as solid shapes, seen from behind (they look at the stage), in meters.
const DANCE_PARTS_SHADER = `${SCENE_SHADER_LIB}
uniform float Side4;                     // the size of one of the 4 by 6 fields
float ball(vec3 p, vec3 r) { float k = length(p / r); return k * (k - 1.) / max(length(p / (r * r)), 1e-4); }
float rod(vec3 p, vec3 a, vec3 b, float r, float s) { p -= a; b -= a; float h = clamp(dot(p, b) / dot(b, b), 0., 1.); return length(p - b * h) - mix(r, s, h); }
float block(vec3 p, vec3 b, float r) { vec3 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, max(q.y, q.z)), 0.) - r; }
float melt(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
float carve(float a, float b, float k) { return -melt(-a, b, k); }
// x: how far, y: what it is: 0 hair, 1 skin, 2 cloth, 3 its trimmings: neighbors in this row meet without a false edge.
vec2 nearest(vec2 a, vec2 b) { return a.x < b.x ? a : b; }
vec2 headPart(vec3 p, int kind) {
	// They don't all look straight ahead.
	float yaw = kind == 3 ? 2.15 : kind == 0 ? .35 : kind == 7 ? -.5 : kind == 4 ? -.75 : kind == 6 ? .3 : .1;
	vec3 q = p; q.xz = rot(p.y > -.09 ? yaw : yaw * smoothstep(-.2, -.09, p.y)) * q.xz;
	float slim = kind == 4 || kind == 5 ? .94 : 1.;
	float skull = melt(ball(q - vec3(0., .022, .012), vec3(.077, .094, .096) * slim), ball(q - vec3(0., -.058, -.034), vec3(.056, .066, .066) * slim), .05);
	skull = melt(skull, rod(q, vec3(0., -.012, -.095), vec3(0., -.032, -.108), .008, .012), .018);
	skull = melt(skull, rod(q, vec3(0., -.066, -.092), vec3(0., -.1, -.082), .012, .014), .02);
	vec3 e = vec3(abs(q.x) - .079 * slim, q.y + .006, q.z + .002);
	float ear = max(ball(e - vec3(.002, 0., 0.), vec3(.013, .032, .02)), -ball(e - vec3(.012, .004, -.004), vec3(.008, .02, .011)));
	vec2 d = vec2(melt(melt(skull, ear, .008), rod(p, vec3(0., -.07, .012), vec3(0., -.115, .016), .050 * slim, .051 * slim), .035), 1.);
	float strand = noise(vec2(atan(q.x, q.z) * 34., q.y * 11.)) - .5;
	if (kind == 0) {
		// Cropped, with a clean line at the neck.
		float h = ball(q - vec3(0., .028, .014), vec3(.082, .096, .102)) - .0016 * noise(q * 420.);
		d = nearest(d, vec2(max(h, max(-(q.y + .045 + .4 * min(q.z, 0.)), -(q.z + .055))), 0.));
	} else if (kind == 1) {
		vec3 w = q - vec3(0., .05, .02);
		float h = ball(w, vec3(.137, .128, .13)) + .018 * (noise(w * 26.) - .5) + .012 * (noise(w * 75.) - .5);
		d = nearest(d, vec2(h * .8, 0.));
	} else if (kind == 2 || kind == 6) {
		if (kind == 2) d = nearest(d, vec2(ball(q - vec3(0., .034, .016), vec3(.089, .1, .108)) + .006 * strand, 0.));
		// Locks: ropes that fall over the neck to the shoulders, each with its own bend.
		for (int i = 0; i < 17; i++) {
			float n = float(i), a = (n + .5) / 17. * 2. - 1., h = hash1(n * 3.7 + float(kind)), low = -.20 - .11 * h, y = clamp(p.y, low, .06);
			float round_ = smoothstep(.10, -.03, y);
			vec3 at = vec3(sin(a * 1.75) * mix(.055, .096 + .022 * h, round_) + .007 * sin(y * 38. + h * 50.) , y, cos(a * 1.45) * mix(.07, .098, round_) + .006 * sin(y * 31. + h * 90.) - .012);
			float w = length((p - at) * vec3(1., .8, 1.)) - (.0112 + .0022 * h) * (1. + .16 * sin(y * 190. + h * 70.));
			d = nearest(d, vec2(w * .8, 0.));
		}
		if (kind == 6) {
			// A tam: a knitted cap that is full of hair.
			float h = melt(ball(q - vec3(0., .085, .045), vec3(.118, .085, .118)), ball(q - vec3(0., .04, .01), vec3(.09, .04, .102)), .03);
			d = nearest(d, vec2(h + .0022 * sin(q.y * 330.) * sin(atan(q.x, q.z) * 40.), 2.));
		}
	} else if (kind == 3) {
		float h = ball(q - vec3(0., .034, .012), vec3(.082, .092, .1));
		d = nearest(d, vec2(max(h, max(-(q.y + .035), -(q.z + .05))), 0.));
		// A cap with its peak to the side the head is turned to.
		float dome = max(ball(q - vec3(0., .035, .008), vec3(.087, .094, .104)), -(q.y - .034));
		float peak = max(abs(q.y - .036 + 1.7 * sq(q.x) + .22 * max(-q.z - .1, 0.)) - .0035, length((q.xz - vec2(0., -.092)) / vec2(.074, .085)) - 1.) * .6;
		d = nearest(d, vec2(min(min(dome, peak * .5), length(q - vec3(0., .13, .008)) - .008), 2.));
	} else if (kind == 4) {
		float h = ball(q - vec3(0., .03, .02), vec3(.081, .096, .102)) + .003 * strand;
		vec3 w = q - vec3(0., .135, .055);
		h = melt(max(h, -(q.y + .05 + .55 * min(q.z, 0.))), ball(w, vec3(.05, .043, .047)) + .006 * sin(atan(w.x, w.y) * 5. + length(w) * 90.) * .7, .012);
		d = nearest(d, vec2(h * .85, 0.));
		d = nearest(d, vec2(abs(length((q - vec3(.084, -.058, -.004)).xy) - .017) - .0022 + max(abs(q.x - .084) - .02, 0.) + max(abs(q.z + .004) - .004, 0.), 1.));
	} else if (kind == 5) {
		// Long hair: close at the neck, then loose over the shoulders, in waves that end unevenly.
		float bend = .012 * sin(p.y * 24. + 1.) + .006 * sin(p.y * 51.), low = -.235 + .05 * (noise(vec2(p.x * 38., 3.)) - .5), wide_ = mix(.086, .072, smoothstep(.02, -.09, p.y)) + .030 * smoothstep(-.09, -.20, p.y);
		float hang = length(max(vec2(length((p.xz - vec2(bend, .030)) / vec2(wide_, .052)) - 1., 0.), 0.)) * .05 + min(length((p.xz - vec2(bend, .030)) / vec2(wide_, .052)) - 1., 0.) * .05;
		float h = melt(ball(p - vec3(0., .03, .016), vec3(.087, .1, .106)), max(hang, max(p.y - .02, low - p.y)), .04);
		float lock_ = noise(vec2((p.x - bend) * 70., p.y * 3.)) * .6 + noise(vec2((p.x - bend) * 170., p.y * 6.)) * .4;
		d = nearest(d, vec2((h + .012 * (lock_ - .5)) * .75, 0.));
	} else {
		// A bucket hat.
		float h = ball(q - vec3(0., .026, .014), vec3(.082, .094, .101));
		d = nearest(d, vec2(max(h, max(-(q.y + .045), -(q.z + .05))), 0.));
		float r = length(q.xz * vec2(1.06, .92) - vec2(0., .008)), crown = length(max(vec2(r - mix(.080, .066, smoothstep(.04, .13, q.y)), abs(q.y - .082) - .032), 0.)) - .017;
		float brim = max(abs(q.y - .036 + (r - .09) * .62) - .003, abs(r - .108) - .034) * .75;
		d = nearest(d, vec2(melt(crown, brim, .012), 2.));
	}
	return d;
}
// How cloth lies on a back: it is held at the shoulders, pulled together at the armpits, and falls from there.
float creases(vec3 p) {
	float side = abs(p.x), low = smoothstep(-.10, -.40, p.y);
	vec2 pit = vec2(side - .200, p.y + .165); float away = length(pit), turn_ = atan(pit.y, -pit.x) + (p.x > 0. ? 7. : 0.);
	float rays = 1. - abs(2. * noise(vec2(turn_ * 3.6, away * 5. + 3.)) - 1.), hang = 1. - abs(2. * noise(vec2(p.x * 15. + 1.6 * noise(p.xy * 6.), p.y * 2.6 + 9.)) - 1.);
	float across = 1. - abs(2. * noise(rot(.4) * p.xy * vec2(6., 15.) + 20. + 1.2 * noise(p.xy * 7. + 7.)) - 1.);
	return .015 * rays * rays * exp(-away * 5.5) * smoothstep(.03, .10, away) * smoothstep(.01, .08, side) + .016 * hang * hang * low + .007 * across * across * smoothstep(-.28, -.42, p.y) + .004 * (noise(p.xy * 31.) - .5);
}
// A torso, or what hangs from it: \`w\` its half width under the arms, \`waist\` further down, \`deep\` its half depth.
float torso(vec3 p, float w, float waist, float deep, float top) {
	float x = sqrt(p.x * p.x + .0006), half_ = mix(w, waist, smoothstep(-.12, -.42, p.y));
	vec2 e = max(vec2(x, abs(p.z)) - vec2(half_ - deep * .92, deep * .08), 0.);
	float round_ = length(e) - deep * .92;
	// Shoulders fall away from the neck.
	float slope = (p.y - top + .46 * max(x - .050, 0.) + 2.2 * sq(max(x - .115, 0.)) + .10 * abs(p.z)) * .90;
	return -melt(-round_, -slope, .090);
}
float ringAt(vec3 p, float r, float y, float thick) { return length(vec2(length(p.xz * vec2(1., .95)) - r, p.y - y - .22 * p.z)) - thick; }
float seam(float x) { return .0035 * exp(-sq(x * 260.)); }
vec2 trunkPart(vec3 p, int kind) {
	float body = melt(torso(p, .180, .148, .098, .034), rod(p, vec3(0., .12, .012), vec3(0., -.03, 0.), .050, .058), .06);
	vec2 d = vec2(body, 1.);
	if (kind == 1 || kind == 2) {
		// A vest with straps, or one knitted like a net.
		float loose = torso(p, .186, .172, .106, .038) - .4 * creases(p) * smoothstep(-.1, -.3, p.y), x = abs(p.x);
		float cut_ = melt(p.y + .100, max(abs(x - .086 - .10 * max(p.y + .02, -.10)) - .024, p.y - .2), .05);
		float hole = length(vec2(x - .212, (p.y + .095) * .62)) - .070;
		float cloth = max(max(loose, cut_), -hole);
		return nearest(d, vec2(cloth, 2.));
	}
	// Under it only the neck is to be seen.
	d.x = rod(p, vec3(0., .12, .012), vec3(0., -.09, 0.), .050, .053);
	float jacket = kind == 6 ? 1. : 0., wide = kind == 5 ? .200 : kind == 6 ? .198 : kind == 4 ? .194 : .188, waist = kind == 5 ? .196 : kind == 6 ? .180 : kind == 4 ? .198 : .186;
	float cloth = torso(p, wide, waist, .112 + .008 * jacket, .050 + (kind == 5 ? .006 : 0.)) - creases(p) * (kind == 6 ? .55 : kind == 5 ? .8 : 1.) + .008;
	// Open at the neck.
	float hole = length(p.xz * vec2(1., .92)) - (kind == 4 || kind == 6 ? .058 : .062);
	cloth = max(cloth, -max(hole, -p.y - .05));
	if (kind == 4 || kind == 6) {
		// The yoke is a piece of its own, and a pleat falls from its middle; a jacket is sewn from panels.
		cloth += seam(p.y + .118 - .10 * abs(p.x)) + (kind == 4 ? seam(abs(p.x) - .013) * step(p.y, -.118) : seam(abs(p.x) - .072 - .10 * (p.y + .118)) * step(p.y, -.118));
	}
	d = nearest(d, vec2(cloth * .82, 2.));
	if (kind == 0 || kind == 3 || kind == 7) d = nearest(d, vec2(ringAt(p, .0575, .026, .0085), 3.));
	if (kind == 4) {
		// A collar, folded over.
		float l = clamp((.068 - p.y) / .055, 0., 1.), flare = abs(length(p.xz * vec2(1., .95)) - mix(.058, .088, l * l)) - .0045;
		d = nearest(d, vec2(max(flare, max(p.y - .070, .012 - p.y)) * .8, 2.));
	}
	if (kind == 6) d = nearest(d, vec2(max(abs(length(p.xz * vec2(1., .95)) - mix(.066, .083, smoothstep(.058, .012, p.y))) - .006, max(p.y - .058, -p.y)) * .8, 3.));
	if (kind == 5) {
		// The hood lies on the back like a bag, its opening round the neck.
		vec3 q = p - vec3(0., -.045, .088); q.y += 1.6 * sq(p.x);
		float fall = noise(vec2(p.x * 7. + 4. * p.y, p.y * 11. + 6. * abs(p.x))); float bag = ball(q, vec3(.142, .100, .046)) - .010 * smoothstep(.2, .8, fall), rim = length(vec2(length((p.xz - vec2(0., .008)) * vec2(.84, .84)) - .068, (p.y - .030 - .22 * p.z) * .7)) - .0135;
		d = nearest(d, vec2(melt(bag, rim, .045) * .7, 2.));
	}
	if (kind == 7) {
		// A small rucksack.
		vec3 q = p - vec3(0., -.265, .148);
		float pack = block(q, vec3(.128, .172, .066), .055) + seam(q.y - .055) + seam(abs(length(max(abs(q.xy - vec2(0., -.07)) - vec2(.05, .03), 0.)) - .03)) - .003 * noise(p.xy * 24.);
		float band = max(torso(p, .188, .186, .112, .050) - .012, max(abs(abs(p.x) - .092 - .10 * max(-p.y - .02, 0.)) - .019, -p.y - .16));
		float loop_ = length(vec2(length((p.xy - vec2(0., -.088)) * vec2(1., 1.3)) - .024, p.z - .135)) - .005;
		d = nearest(d, vec2(min(min(pack, band * .85), loop_), 3.));
	}
	return d;
}
float fingers(vec3 p, vec4 len, float spread, float curl) {
	float d = 9.;
	for (int i = 0; i < 4; i++) {
		float n = float(i) - 1.5, l = len[i], a = n * spread;
		vec3 from = vec3(n * .0195, .045 - .004 * n * n, 0.), mid = from + vec3(sin(a), cos(a), curl) * l * .52, to = mid + vec3(sin(a * 1.1), cos(a), curl * 2.4) * l * .48;
		d = min(d, melt(rod(p, from, mid, .0098, .0088), rod(p, mid, to, .0088, .0072), .004));
	}
	return d;
}
vec2 armPart(vec3 p, int kind) {
	if (kind < 4) {
		float arm = melt(ball(p - vec3(0., .02, 0.), vec3(.050, .080, .050)), rod(p, vec3(0., .03, 0.), vec3(0., .285, 0.), .041, .0345), .04);
		if (kind == 1) return vec2(arm, 1.);
		float turn_ = atan(p.x, p.z), wrinkle = 1. - abs(2. * noise(vec2(p.x * 13. + 3., p.y * 26. + p.x * 22.)) - 1.);
		if (kind == 0) {
			// A short sleeve: wide, hanging open around the arm, with a hem that shows its edge.
			float end = .182 + .010 * sin(turn_ + 1.), r = length(p.xz - vec2(.002, 0.)), out_ = mix(.057, .067, smoothstep(.0, .18, p.y)) + .003 * sin(turn_ * 3. + p.y * 20.) + .006 * wrinkle * wrinkle;
			float sleeve = p.y < 0. ? length(p) - out_ : r - out_;
			sleeve = max(sleeve, -max(r - out_ + .006, .06 - p.y));
			float hem = max(abs(r - out_ - .0005) - .0028, abs(p.y - end + .009) - .009);
			return nearest(vec2(arm, 1.), nearest(vec2(max(sleeve, p.y - end) * .8, 2.), vec2(hem * .8, 3.)));
		}
		// A long one, that is pushed together at the elbow.
		float fold = 1. - abs(2. * noise(vec2(p.x * 9., p.y * 34. + p.x * 12.)) - 1.);
		float sleeve = rod(p, vec3(0.), vec3(0., .29, 0.), .057, .052) - .008 * wrinkle * wrinkle - .010 * fold * fold * smoothstep(.12, .26, p.y);
		return vec2(sleeve * .8, 2.);
	}
	if (kind == 12) {
		// Headphones round the neck: the band behind it, the cups at its sides.
		float band = length(vec2(length((p.xz - vec2(0., -.005)) * vec2(1., .95)) - .080, (p.y - .012 - .35 * p.z) * .55)) - .0075;
		vec3 q = vec3(abs(p.x) - .083, p.y + .012, p.z + .012); q.xy = rot(.35) * q.xy;
		return vec2(min(band, ball(q, vec3(.021, .040, .036))), 3.);
	}
	bool dressed = kind >= 8; int hold = dressed ? kind - 8 : kind - 4;
	float d = melt(rod(p, vec3(0.), vec3(0., .25, 0.), .0335, .0235), ball(p - vec3(.002, .078, 0.), vec3(.0375, .088, .036)), .03);
	vec3 h = p - vec3(0., .30, 0.);
	h.x = -h.x;
	float palm;
	if (hold == 0 || hold == 1) {
		palm = melt(ball(h - vec3(.002, -.012, 0.), vec3(.038, .056, .019)), block(h - vec3(0., .014, 0.), vec3(.038, .036, .0125), .0122), .02);
		if (hold == 0) {
			palm = melt(palm, fingers(h, vec4(.066, .082, .078, .060), .13, .10), .012);
			palm = melt(palm, melt(rod(h, vec3(.024, -.03, .004), vec3(.056, .008, .012), .015, .0112), rod(h, vec3(.056, .008, .012), vec3(.070, .040, .014), .0108, .008), .008), .018);
		} else {
			palm = melt(palm, fingers(h, vec4(.066, .080, .080, .064), .24, .22), .012);
			palm = melt(palm, melt(rod(h, vec3(.024, -.03, .004), vec3(.061, -.004, .012), .015, .0112), rod(h, vec3(.061, -.004, .012), vec3(.088, .018, .014), .0108, .008), .008), .018);
		}
	} else {
		// The back of a closed hand: round, narrower at the wrist, the knuckles in a slight arch.
		palm = melt(ball(h - vec3(.001, -.004, .002), vec3(.0385, .050, .027)), ball(h - vec3(0., .016, -.006), vec3(.037, .030, .026)), .02);
		for (int i = 0; i < 4; i++) {
			float n = float(i) - 1.5;
			if (hold == 3 && i > 1) continue;
			palm = melt(palm, rod(h, vec3(n * .0176, .034 - .0030 * n * n, .004), vec3(n * .0166, .022, -.024), .0098, .0096), .012);
		}
		if (hold == 3) {
			// Gun fingers: what a hand says to a good tune. Two fingers side by side, a little bent, the thumb away from them.
			palm = melt(palm, melt(rod(h, vec3(.0075, .028, 0.), vec3(.0095, .073, -.003), .0100, .0088), rod(h, vec3(.0095, .073, -.003), vec3(.0085, .116, -.010), .0088, .0072), .004), .011);
			palm = melt(palm, melt(rod(h, vec3(.0265, .024, 0.), vec3(.0290, .064, -.002), .0100, .0086), rod(h, vec3(.0290, .064, -.002), vec3(.0270, .103, -.008), .0086, .0070), .004), .011);
			palm = melt(palm, melt(rod(h, vec3(.026, -.022, .002), vec3(.052, .006, .006), .0135, .0108), rod(h, vec3(.052, .006, .006), vec3(.068, .034, .004), .0106, .0078), .008), .018);
		} else palm = melt(palm, rod(h, vec3(.034, -.020, -.004), vec3(.036, .014, -.018), .0118, .0100), .016);
	}
	d = melt(d, palm, .030);
	vec2 all = vec2(d, 1.);
	if (dressed) {
		// The sleeve, with a cuff before the hand.
		float fold = 1. - abs(2. * noise(vec2(p.x * 11. + 5., p.y * 30. + p.x * 14.)) - 1.);
		all = nearest(all, vec2(max(rod(p, vec3(0.), vec3(0., .24, 0.), .049, .037) - .009 * fold * fold, p.y - .225) * .8, 2.));
		return nearest(all, vec2(max(abs(length(p.xz) - .031) - .005, abs(p.y - .230) - .017), 3.));
	}
	// Some wear a band on the wrist.
	return nearest(all, vec2(hold == 1 || hold == 2 ? max(abs(length(p.xz * vec2(1., 1.1)) - .0275) - .0035, abs(p.y - .235) - (hold == 1 ? .004 : .010)) : 9., 3.));
}
int field;
vec2 part(vec3 p) { return field < 8 ? headPart(p, field) : field < 16 ? trunkPart(p, field - 8) : armPart(p, field - 16); }
void main() {
	vec2 g = gl_FragCoord.xy / Side4, i = floor(g), f = fract(g);
	// Rows from the bottom: two of heads, two of trunks, two of arms, which share a field between two.
	field = int(i.x + i.y * 4.);
	vec2 p = (f - vec2(.5, .6)) * .64;
	float px = .64 / Side4;
	if (i.y > 1.5) p = (f - vec2(.5, .76)) * .64;
	if (i.y > 3.5) { field = 16 + int((i.y - 4.) * 8. + i.x * 2. + floor(f.x * 2.)); p = (vec2(fract(f.x * 2.) * .5, f.y) - vec2(.25, .14)) * .64; }
	bool lost = true; float t = .24, close = 9.; vec3 q = vec3(p, t), at = q; vec2 d;
	for (int k = 0; k < 72; k++) {
		q = vec3(p, t); d = part(q);
		if (d.x < close) { close = d.x; at = q; }
		if (d.x < .0004 || t < -.26) { lost = false; break; }
		t -= max(d.x * .8, .0006);
	}
	// How much of the pixel is covered follows from how closely the ray passes. Hair frays.
	float what = part(at).y, cover = close < .0006 || lost && close < .008 ? 1. : clamp(1. - close / px, 0., 1.);
	if (what < .5) {
		float fray = field == 1 ? .016 : field == 5 ? .010 : .0035, n = field == 5 || field == 2 ? noise(vec2(p.x * 520., p.y * 40.)) : noise(p * 460.) * .6 + noise(p * 210.) * .4;
		cover = max(cover, smoothstep(1., .1, close / fray + n * 1.1) * .85);
	}
	vec2 e = vec2(1., -1.) * .0011;
	vec3 n = normalize(e.xyy * part(at + e.xyy).x + e.yyx * part(at + e.yyx).x + e.yxy * part(at + e.yxy).x + e.xxx * part(at + e.xxx).x);
	float on = part(at).x, air = clamp(.35 + .65 * (part(at + n * .03).x - on) / .03, 0., 1.) * clamp(.4 + .6 * (part(at + n * .012).x - on) / .012, 0., 1.);
	if (what < .5) n = normalize(n + vec3(noise(p * vec2(620., field == 1 ? 620. : 60.)) - .5, noise(p * 330.) - .5, 0.) * .5);
	else if (what > 1.5) n = normalize(n + (vec3(noise(p * 700.), noise(p * 700. + 40.), .5) - .5) * .14);
	// Kept: which way it looks, what it is and how open it lies and the cover.
	if (field == 10 && what > 1.5) {
		// The net: diamonds of string, skin behind.
		vec2 w = rot(.785) * p * 78., k = abs(fract(w) - .5);
		if (max(k.x, k.y) < .34 && p.y < -.03) { what = 1.; air *= .75; }
	}
	o = vec4((n.xy * .5 + .5), (what + .08 + .84 * air) / 4., 1.) * cover;
}`;

// What the crowd's first program hands to its second, for each part of a person.
const DANCE_BETWEEN = `
flat BETWEEN vec4 look;                  // field of the table, kind of part, the person's number, the way to it
flat BETWEEN vec3 tint, dye, spill, from, wash, back;
flat BETWEEN vec3 turn;                  // sine and cosine of its lean, and what the person wears
flat BETWEEN vec4 frame;                 // the field's place in the table
BETWEEN vec2 at;
BETWEEN float high;
`;

const DANCE_CROWD_VERTEX = `${SCENE_SHADER_LIB.replace("out vec4 o;", "")}${DANCE_LIB}${DANCE_PLACE}
uniform vec2 Rows;                       // the first row to draw, and 1 for the two on the stage
${DANCE_BETWEEN.replaceAll("BETWEEN", "out")}
float rnd(float n) { return hash1(n); }
void main() {
	int one = gl_InstanceID / ${DANCE_PARTS}, piece = gl_InstanceID - one * ${DANCE_PARTS};
	float row = Rows.x + float(one / ${DANCE_ROW}), k = float(one % ${DANCE_ROW});
	bool onStage = Rows.y > .5;
	gl_Position = vec4(9., 9., 9., 1.); look = vec4(0.); tint = dye = spill = from = wash = back = vec3(0.); turn = vec3(0., 1., 0.); frame = vec4(0.); at = vec2(0.); high = 0.;
	const float WIDE = .53;
	float z = 7.35 - row * .53, x, id, i_ = 0.;
	if (onStage) { id = 900. + k; x = k * 1.75 - .12; z = 9.5; if (k > .5) { x = 1.95; z = 8.9; } }
	else {
		// People stand where they stand in the hall, whichever of them the camera sees.
		float mid = Eye.x + Ahead.x / Ahead.z * (z - Eye.z), i = floor(mid / WIDE) + k - ${DANCE_ROW / 2}.; i_ = i;
		id = i + 40. + row * 97.;
		x = (i + .5 + .5 * mod(row, 2.) + .42 * (rnd(id + 3.) - .5)) * WIDE;
		z += .26 * (rnd(id + 7.) - .5);
	}
	float a = rnd(id), b = rnd(id + 11.5), c = rnd(id + 23.5), e = rnd(id + 37.5), far = z - Eye.z;
	vec2 to = vec2(x, z) - Eye.xz;
	float deep = dot(to, Ahead.xz), across = dot(to, Side.xz) / max(deep, .1) * Lens.x;
	if (deep < .62) return;
	// Close to the lens the middle stays free for the view to the stage.
	bool close = deep < 1.75;
	if (close && !onStage && abs(across + .25 * (e - .5)) < (deep < 1.2 ? 1.05 : .52) * min(R.x / R.y, 1.4) / 1.4) return;

	// The dance: some jump on the beat, some on every second, some sink into their knees, all a little apart.
	float late = .10 * (b - .5), f = fract(Bt + late), half_ = fract(Bt * .5 + late), move = Live * (.55 + .9 * c), hop = 4. * f * (1. - f), slow = 4. * half_ * (1. - half_);
	float lift = a < .45 ? .105 * hop * move : a < .70 ? .110 * slow * move : -.060 * exp(-f * 4.) * move;
	lift += .040 * K * Live;
	float sway = (.025 + .03 * b) * sin(PI * Bt * (c < .5 ? .5 : 1.) + a * 6.) * (.25 + .9 * Live);
	float size = .93 + .13 * b * b + .03 * e, lean = sway * 1.3;
	vec3 foot = vec3(x + sway, 0., z);
	if (onStage) { foot.y = 1.28; size = 1.; }
	float neck = 1.47 * size + lift;
	int figure = wears(id); if (close && (figure == 1 || figure == 2)) figure = 0;

	// Hands go up as the music fills: each person has a point where they can't keep them down.
	float eager = rnd(id + 53.), ready = smoothstep(eager - .05, eager + .07, Up);
	// Out of focus an arm would be nothing but a post.
	if (deep < 2.05 && !onStage) ready = 0.;
	float which = rnd(id + 59.), sideOf = piece == 1 || piece == 5 ? -1. : 1.;
	bool phone = which > .84 && !onStage && deep > 2.05, flag = !onStage && (row == 4. && i_ == -6. || row == 6. && i_ == 4. || row == 2. && i_ == 8.);
	if (phone) ready = max(ready, step(.35, b));
	if (flag) ready = 1.;
	float both = phone || flag ? 0. : step(which, .30);
	float up = ready * (sideOf > 0. ? 1. : both);
	bool mirrored = !phone && !flag && rnd(id + 67.) < .5;
	if (mirrored) sideOf = -sideOf;
	if (onStage) up = k < .5 ? (sideOf > 0. ? .60 : .32) : (sideOf < 0. ? .62 : .25 + .7 * smoothstep(.5, .8, Live));

	vec2 u = vec2(gl_VertexID & 1, gl_VertexID >> 1), hinge = vec2(0.), low, highs; float angle = lean * .6, kind = 0., fieldAt = 0.;
	bool long_ = figure == 5 || figure == 6; float shoulder = figure == 1 || figure == 2 ? .150 : long_ ? .164 : .156;
	vec2 joint = vec2(sideOf * shoulder * mix(.93, 1., up), mix(-.098, -.066, up));
	float pump = sin(PI * Bt + a * 5. + sideOf * .4) * .16 * Live + .10 * K * Live;
	float open_ = .22 + .55 * rnd(id + 5. + sideOf), first = sideOf * mix(2.95, open_, up), second = sideOf * mix(2.9, -.16 + .45 * rnd(id + 9. + sideOf), up) + pump * up;
	if (phone && up > 0.) { first = sideOf * .62; second = sideOf * -.30 + pump * .2; }
	if (onStage) {
		// One hand at the headphones and one on the record; the singer beside sings with both arms.
		first = k < .5 ? (sideOf > 0. ? 1.35 : -2.5) : (sideOf < 0. ? -2.0 : .45); second = k < .5 ? (sideOf > 0. ? -.62 : -3.0) : (sideOf < 0. ? -.75 : -.05);
		first += pump * .3; second += pump * .5; up = 1.;
	}
	// Arms are raised forward, to the stage: from behind they look shorter.
	float shorter = mix(1., .72 + .24 * rnd(id + 13. + sideOf), up);
	vec2 elbow = joint + vec2(sin(first), cos(first)) * .275 * shorter, hand = elbow + vec2(sin(second), cos(second)) * .30;
	vec2 body = vec2(foot.x, foot.y + neck);
	if (piece == 4) { kind = 1.; fieldAt = 8. + float(figure); low = vec2(-.32, onStage ? -1.4 : deep > 3.4 ? -.62 : -1.3); highs = vec2(.32, .153); }
	else if (piece == 7) {
		// One in ten has headphones round the neck.
		if (rnd(id + 97.) < .9 && id != 900. || figure == 5) return;
		kind = 1.5; fieldAt = 28.; hinge = vec2(0., .022); low = vec2(-.16, -.0896); highs = vec2(.16, .1);
	} else if (piece == 8) {
		kind = 2.; fieldAt = floor(rnd(id + 83.) * 7.99); if (fieldAt == 6. && b < .55) fieldAt = b < .3 ? 0. : 7.; if (close && (fieldAt == 5. || fieldAt == 2.)) fieldAt -= 1.; if (onStage) fieldAt = k < .5 ? 3. : 4.;
		hinge = vec2(0., .145 + .010 * hop * Live); low = vec2(-.32, -.384) ; highs = vec2(.32, .256);
		// The head nods with the beat, after the body.
		hinge.y -= .016 * exp(-fract(Bt + late - .08) * 3.5) * Live;
		angle += (.10 * sin(PI * Bt * .5 + c * 6.) * (.3 + Live) + .10 * (e - .5));
	} else if (piece == 5 || piece == 6) { kind = 3.; fieldAt = long_ ? 18. : figure == 1 || figure == 2 ? 17. : 16.; hinge = joint; angle = -first; low = vec2(-.16, -.0896); highs = vec2(.16, .5504); }
	else if (piece == 1 || piece == 2) {
		// A hanging arm is seen to the hand only where nobody stands behind it.
		if (up < .02 && deep > 3.4) return;
		float pose = rnd(id + 17. + (both > .5 ? 0. : sideOf));
		kind = 4.; fieldAt = (phone || flag || onStage || up < .3 ? 22. : pose < .32 ? 20. : pose < .56 ? 21. : pose < .76 ? 22. : 23.) + (long_ ? 4. : 0.);
		hinge = elbow; angle = -second; low = vec2(-.16, -.0896); highs = vec2(.16, .5504);
	} else if (piece == 3) {
		if (!phone) return;
		kind = 5.; hinge = hand + vec2(0., .055); angle = .10 * (e - .5) + (b < .4 ? 1.5708 : 0.); low = vec2(-.041, -.080); highs = -low;
	} else {
		if (!flag) return;
		kind = 6.; hinge = hand; angle = -.12 * sideOf * (1. + sin(PI * Bt * .5 + a * 6.) * (.3 + Live)); low = vec2(-.12, -.10); highs = vec2(.72, .96);
	}
	// Parts that are not alike on both sides are turned over.
	float flip = (kind > 2.5 && kind < 4.5 ? sideOf : kind < 2.5 && rnd(id + 91.) < .5 ? -1. : 1.);
	vec2 q = mix(low, highs, u);
	at = q;
	vec2 spin = vec2(sin(angle), cos(angle)), w = hinge + vec2(q.x * spin.y - q.y * spin.x, q.x * spin.x + q.y * spin.y);
	if (kind == 3.) w = hinge + vec2(q.x * spin.y - q.y * shorter * spin.x, q.x * spin.x + q.y * shorter * spin.y);
	w = body + (w + vec2(w.y * lean * .5, 0.)) * size;
	// They stand upright and face the camera, as painted boards do; nobody comes near their edge.
	vec2 flat_ = vec2(across + (w.x - x) / deep * Lens.x, (w.y - Eye.y) / deep * Lens.x + Lens.y);
	gl_Position = vec4(toPicture(flat_), 0., 1.);
	high = (w.y - foot.y) / size;
	at.x *= flip;
	turn = vec3(spin, float(figure) + .5);
	float cell = fieldAt < 16. ? fieldAt : 16. + floor((fieldAt - 16.) * .5);
	frame = vec4(mod(cell, 4.) * .25, floor(cell / 4.) / 6., fieldAt < 8. ? .6 : fieldAt < 16. ? .76 : .14, .25 + .5 * mod(fieldAt, 2.));
	// Black, white, the palette's tones worn pale, sand and gray: neighbors stand out from each other.
	float n = rnd(id + 31.); vec3 tone = pal(rnd(id + 29.)), sand = mix(vec3(.21), vec3(.27, .20, .13), Chroma); tone = mix(tone, vec3(luma(tone)), .30) * .30 / (.28 + luma(tone)) + .012;
	tint = n < .26 ? vec3(.020, .021, .024) : n < .46 ? vec3(.50, .48, .45) : n < .80 ? tone : n < .91 ? sand : vec3(.09, .095, .10);
	dye = n < .26 ? mix(tone, vec3(.45), step(.5, rnd(id + 27.))) : n < .46 ? tone * .8 : n < .80 ? mix(vec3(.46, .45, .42), vec3(.018), step(.6, rnd(id + 27.))) : vec3(.035);
	if (figure == 3) { tint = n < .3 ? vec3(.46) : tone * 1.1; dye = n < .3 ? tone * .7 : n < .7 ? vec3(.5) : vec3(.02); }
	if (figure == 6) { tint = n < .5 ? mix(vec3(.05), vec3(.040, .058, .092), Chroma) : n < .8 ? vec3(.022) : sand * .8; dye = tint * .7 + .01; }
	if (figure == 7) dye = n > .5 ? vec3(.028) : tone * .6;
	look = vec4(fieldAt, kind, id, flip * deep);

	// The light that reaches this person: the beams that pass here, and what the lamps spill. It comes from the lamps' side.
	vec3 head = vec3(x, 1.72 + foot.y, z);
	float sum = 1e-4;
	for (int i = 0; i < LAMPS; i++) {
		vec3 v = head - LampAt[i]; float far_ = length(v), along = dot(v, LampAim[i]), wide = .10 + .13 * max(along, 0.), off = length(v - LampAim[i] * along) / wide;
		float hit = along > 0. ? exp(-off * off * .8) / (.25 + wide * wide * 3.) : 0.;
		vec3 light = LampLight[i] * (hit * .55 + .55 / (1. + far_ * far_));
		spill += light; float l = luma(light) + 1e-4; from -= v / far_ * l; sum += l;
	}
	from = normalize(from / sum + vec3(0., .12, 0.));
	from = vec3(dot(from, Side), from.y, -dot(from, Ahead));
	// The stage behind them glows as a whole.
	vec3 glowAt = vec3(clamp(x * .4, -2., 2.), 3.2, 9.) - head;
	back = normalize(vec3(dot(glowAt, Side), glowAt.y, -dot(glowAt, Ahead)));
	// Each stands in the light of one side: both mixed would lay one pale tone over all.
	wash = mix(ca, cb, smoothstep(-.35, .35, x + 2.2 * (rnd(id + 45.) - .5))) * (.26 + .52 * E + .85 * K) * 2.7 / (1. + .10 * dot(glowAt, glowAt));
}`;

const DANCE_CROWD_FRAGMENT = `${SCENE_SHADER_LIB}${DANCE_LIB}
uniform sampler2D Parts, Air;
// The number on a football shirt, from the seven strokes of block letters.
float numeral(vec2 p, int n) {
	int on = n == 0 ? 63 : n == 1 ? 6 : n == 2 ? 91 : n == 3 ? 79 : n == 4 ? 102 : n == 5 ? 109 : n == 6 ? 125 : n == 7 ? 7 : n == 8 ? 127 : 111;
	float d = 9.; vec2 q;
	for (int k = 0; k < 7; k++) {
		if (((on >> k) & 1) == 0) continue;
		bool lying = k == 0 || k == 3 || k == 6;
		q = abs(p - (k == 0 ? vec2(0., .068) : k == 1 ? vec2(.030, .034) : k == 2 ? vec2(.030, -.034) : k == 3 ? vec2(0., -.068) : k == 4 ? vec2(-.030, -.034) : k == 5 ? vec2(-.030, .034) : vec2(0.))) - (lying ? vec2(.030, 0.) : vec2(0., .034));
		d = min(d, max(q.x, q.y));
	}
	return d - .0115;
}
// What is woven or printed: \`at\` on the piece, moved a little by the folds.
vec3 woven(vec2 at, int wears_, float id, bool back, float px, vec3 tint, vec3 dye) {
	float k = hash1(id + 17.), soft_ = px * 1.5, weave = .82 + .36 * noise(at * vec2(420., 380.));
	vec3 c = tint;
	if (wears_ == 0 || wears_ == 7) {
		if (k < .24) c = mix(tint, dye, smoothstep(.5 - soft_ * 13., .5 + soft_ * 13., abs(fract(at.y * 13.) - .5) * 2.));
		else if (k < .62 && back && wears_ == 0) {
			// A print: a disc with a bar through it, and a line of letters below.
			vec2 q = at - vec2(0., -.215); float disc = abs(length(q) - .056) - .012, bar = max(abs(q.y) - .011, abs(q.x) - .085), line = max(abs(q.y + .102) - .011, max(abs(q.x) - .092, .12 - fract(q.x * 42.)));
			c = mix(c, dye, smoothstep(soft_, -soft_, min(min(disc, bar), line)) * (.72 + .28 * noise(at * 160.)));
		}
	} else if (wears_ == 3) {
		if (k < .45) c = mix(tint, dye * .55, smoothstep(.5 - soft_ * 8., .5 + soft_ * 8., abs(fract(at.x * 8.) - .5) * 2.) * .8);
		if (back) {
			int number = 2 + int(k * 29.) ; vec2 q = at - vec2(0., -.25);
			float d = number > 9 ? min(numeral(q + vec2(.048, 0.), number / 10), numeral(q - vec2(.048, 0.), number % 10)) : numeral(q, number), name = max(abs(q.y - .125) - .013, max(abs(q.x) - .085, .16 - fract(q.x * 34.)));
			vec3 ink = luma(tint) > .25 ? min(dye, vec3(.06)) : vec3(.50);
			c = mix(c, tint, smoothstep(.016 + soft_, .016 - soft_, d)); c = mix(c, ink, smoothstep(soft_, -soft_, min(d, name)));
		}
	} else if (wears_ == 4) {
		if (k < .42) { vec2 w = abs(fract(at * vec2(13., 12.)) - .5) * 2., on = smoothstep(vec2(.45 - soft_ * 13.), vec2(.45 + soft_ * 13.), w); c = mix(tint, dye, (on.x + on.y) * .38 + .12 * smoothstep(.9, 1., max(w.x, w.y))); }
		else if (k < .80) { float leaf = noise(at * 17. + id) * .65 + noise(at * 37. + id) * .35; c = mix(tint, dye, smoothstep(.54, .57 + soft_ * 6., leaf)); c = mix(c, mix(tint, vec3(.4), .5), smoothstep(.66, .69 + soft_ * 6., noise(at * 23. + id + 50.))); }
	} else if (wears_ == 5) c *= .75 + .5 * noise(at * vec2(240., 90.));
	else if (wears_ == 6) c *= .7 + .6 * noise(at * vec2(310., 60.)) * (.7 + .6 * noise(at * 11.));
	return c * weave;
}
uniform float Veil;                      // how much of the smoke's light lies before the people
${DANCE_BETWEEN.replaceAll("BETWEEN", "in")}
void main() {
	float kind = look.y, deep = abs(look.w), flip = sign(look.w);
	// The desk stands before the one who plays.
	vec2 gx = dFdx(at), gy = dFdy(at); float wide = abs(gx.x) + abs(gy.x);
	float shown = look.z == 900. ? smoothstep(1.02, 1.035, high) : 1.;
	vec3 air = texture(Air, gl_FragCoord.xy / R).rgb, c = vec3(0.); float cover = 1.;
	float before = Veil * pow(clamp((deep - .8) / 8., 0., 1.), 1.4);
	if (kind > 5.5) {
		// A flag: its pole, and the cloth that waves from it. Light from the stage shines through.
		vec2 p = at; p.x = at.x;
		float px = wide, pole = smoothstep(px, -px, abs(p.x) - .008) * step(-.1, p.y) * step(p.y, .85);
		float l = clamp(p.x / .62, 0., 1.), t = T * 3.1 + look.z, wave_ = sin(l * 7. - t) * .040 + sin(l * 13. - t * 1.7) * .013;
		vec2 q = vec2(p.x, p.y - .62 - wave_ * l * 1.3 + .12 * l * l);
		float fall = .62 - .02 * sin(q.y * 12. - t), cloth = smoothstep(px, -px, max(abs(q.y) - .20, max(q.x - fall, .006 - q.x)));
		float slope = (cos(l * 7. - t) * .385 + cos(l * 13. - t * 1.7) * .234) * l + .1 * (noise(q * 14. + vec2(-t * .3, 0.)) - .5);
		float band = q.y / .20 * 1.5;
		vec3 dye = mix(mix(cc, cb, smoothstep(-.52 - px * 3., -.48 + px * 3., band)), ca, smoothstep(.48 - px * 3., .52 + px * 3., band));
		vec3 shine = dye * (air * .55 + wash * .10 + spill * .030) * (.55 + 1.1 * smoothstep(-.4, .5, slope)) * (.85 + .3 * noise(q * vec2(300., 340.)));
		c = shine + dye * .008; cover = max(pole, cloth * .93);
		c = mix(c, wash * .02 * smoothstep(.0, .008, p.x), pole * (1. - cloth * .6));
	} else if (kind > 4.5) {
		// A phone that films the stage: what it sees is what is there, smaller.
		vec2 b = vec2(.0385, .0775), p = at, q = abs(p) - b + .010; float px = wide + 1e-5, edge = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - .010;
		cover = smoothstep(px, -px, edge);
		vec2 seen = vec2(p.x * turn.y - p.y * turn.x, p.x * turn.x + p.y * turn.y);
		vec2 mid = vec2(.5 + (gl_FragCoord.x / R.x - .5) * .3, .60) + seen * vec2(R.y / R.x, 1.) * 4.2;
		vec3 film = texture(Air, clamp(mid, .02, .98)).rgb * 1.7 + mix(ca, cb, .5 + seen.x * 9.) * .05;
		film = mix(film, vec3(.004), smoothstep(-.026, -.031, seen.y + .007 * noise(vec2(seen.x * 110., look.z))));
		film = film / (1. + film * .5) * 1.5 + .02;
		c = mix(vec3(.004) + wash * .05 * smoothstep(-.004, 0., edge), film, smoothstep(px, -px, edge + .0045));
	} else {
		vec2 cell = at / .64 + vec2(.5, frame.z);
		if (look.x > 15.5) cell.x = at.x / .64 + frame.w;
		cell.y = max(cell.y, .012);
		const vec2 FIELD = vec2(.25, 1. / 6.);
		vec4 s = textureGrad(Parts, frame.xy + cell * FIELD, gx * FIELD / .64, gy * FIELD / .64);
		cover = s.a;
		s.rgb /= max(cover, .004);
		cover *= shown;
		// An arm grows out of its shoulder.
		if (kind == 3.) cover *= smoothstep(-.062, -.004, at.y);
		// Who stands on the stage is seen down to the legs.
		if (look.z == 901.) cover *= mix(1., smoothstep(.082, .070, abs(abs(at.x) - .085 - .03 * (.9 - high))), smoothstep(.90, .84, high));
		if (cover < .004) { o = vec4(0.); return; }
		vec3 n = vec3(s.rg * 2. - 1., 0.); n.x *= flip; n.xy = vec2(n.x * turn.y - n.y * turn.x, n.x * turn.x + n.y * turn.y);
		n.z = sqrt(max(1. - dot(n.xy, n.xy), .0)); n = normalize(n + vec3(0., 0., .02));
		float m = s.b * 4., what = min(floor(m), 3.), air_ = clamp((m - what - .08) / .84, 0., 1.);
		float a = hash1(look.z + 41.);
		vec3 skin = mix(vec3(.055, .028, .017), vec3(.34, .19, .125), a * a), hair = mix(vec3(.010, .007, .006), vec3(.10, .055, .03), pow(hash1(look.z + 43.), 5.));
		bool cloth = what > 1.5; int figure = int(turn.z);
		vec3 base = what < .5 ? hair : what < 1.5 ? skin : what > 2.5 ? dye * (kind == 1.5 ? .3 : 1.) : kind == 2. ? mix(dye, tint, step(.5, hash1(look.z + 63.))) * .8 : woven(vec2(at.x * flip, at.y) + n.xy * .010, figure, look.z, kind == 1., wide, tint, dye);
		if (look.z > 899. && high < .86) base = vec3(.02);
		// Below its hem a shirt gives way to trousers, in the shadow it throws.
		if (kind == 1. && look.z < 899.) {
			float end = -.60 + .012 * sin(at.x * 14. + look.z), below = smoothstep(end + wide, end - wide, at.y);
			base = mix(base, mix(vec3(.022), vec3(.030, .040, .062), Chroma * step(.4, a)) * (.8 + .4 * noise(at * vec2(300., 60.))) * mix(.35, 1., smoothstep(end, end - .07, at.y)), below);
			cover *= mix(1., smoothstep(.168 + wide, .168 - wide, abs(at.x)), below);
		}
		float rough = cloth ? .78 : what > .5 ? .46 : .38, rim = 1. - n.z;
		vec3 v = vec3(0., 0., 1.);
		// The others stand in the light's way below the shoulders.
		float free = smoothstep(.98, 1.5, high) * (.3 + .7 * air_);
		vec3 near_ = base * 1.5 + .04;
		// Lamps from behind are warm on an edge; what lies in shadow has the cool of the night.
		vec3 warm = mix(spill, luma(spill) * vec3(1.30, .92, .58), .30 * Chroma), glow = mix(wash, luma(wash) * vec3(1.30, .92, .58), .18 * Chroma);
		// Light from behind draws the edge that is turned to it, wide on cloth, thin and bright on skin.
		float edge = pow(rim, cloth ? 2.2 : 2.6), one = smoothstep(-.35, .75, dot(n.xy, normalize(from.xy + vec2(0., .15)))), two = smoothstep(-.35, .8, dot(n.xy, normalize(back.xy + vec2(0., .25))));
		// No edge where one part of an arm runs into the next.
		edge *= kind > 3.5 ? smoothstep(-.02, .07, at.y) : kind > 2.5 ? smoothstep(.29, .20, at.y) * smoothstep(.0, .10, at.y) : 1.;
		c = warm * (near_ * max(dot(n, from) + .1, 0.) * .8 + edge * one * (cloth ? .26 + .5 * luma(base) : .52) + ggx(n, v, from, rough) * (cloth ? .08 : .22)) * free * 1.6;
		c += glow * (near_ * max(dot(n, back) + .1, 0.) * .9 + edge * two * (cloth ? .18 + .4 * luma(base) : .34)) * free * (look.z > 899. && look.z < 902. ? .16 : 1.);
		// What little falls on the backs: the smoke overhead, and light thrown back from the hall.
		vec3 cool = mix(vec3(1.), vec3(.60, .86, 1.45), Chroma) * .8 + mix(ca, cb, .5 + .5 * n.x) * .18;
		float lies = .5 + .5 * dot(n, vec3(.36, .74, .57));
		c += base * cool * (.085 + .06 * E + .06 * K) * (.10 + 1.15 * lies * lies) * (.25 + .75 * air_) * smoothstep(.7, 1.5, high);
		// Thin hair at the edge lets the light through.
		if (what < .5) c += (wash * .10 + air * .25 + spill * .05) * pow(rim, 3.) * smoothstep(1., .35, cover) * .9;
		c += air * .10 * pow(rim, 4.) * free;
	}
	// Between the rows hangs lit smoke: who stands further away is paler.
	// Of a beam's bright beginning, far behind, nothing lies before them.
	c = mix(c, air / (1. + 2.5 * luma(air)) * 1.4, before);
	float stage_ = look.z > 899. && look.z < 902. ? .12 : 1., fog = stage_ * pow(clamp((deep - 1.) / 7., 0., 1.), 1.3);
	c += wash * fog * .048 * smoothstep(.6, 1.7, high) * (.6 + .8 * noise(vec3(gl_FragCoord.xy / R.y * 5. + vec2(T * .2, 0.), deep * .7)));
	o = vec4(c, 1.) * cover;
}`;

const SCENE_DANCEHALL = {
	id: "dance",
	name: "ダンスホール",
	note: "煙を切る光の束と、拍で跳ねる人だかり",
	steady: 0.8,
	light: 1.1,
	glow: 1.3,
	inputs: `${DANCE_LIB}
uniform sampler2D Air, Crowd, Near, Palm;
`,
	parts: {
		parts: DANCE_PARTS_SHADER,
		// A palm: a bent stem and leaves with a comb of blades. Its cover, and how far up a leaf it is.
		palm: `${SCENE_SHADER_LIB}
void main() {
	vec2 p = gl_FragCoord.xy / 1024. * 2.; p.x -= 1.;
	float px = 2. / 1024., c = 0., lit_ = 0.; vec2 top = vec2(.06, 1.30);
	float bend = p.x - .06 * smoothstep(0., 1.3, p.y) - .05 * sin(p.y * 2.4), wide = mix(.030, .017, p.y / 1.3) + .0025 * step(.75, fract(p.y * 34.));
	c = smoothstep(px, -px, max(abs(bend) - wide, p.y - 1.31)); lit_ = c * .4;
	for (int i = 0; i < 17; i++) {
		float n = float(i), a = (n + .5) / 17. * 4.1 - .48 + .16 * (hash1(n) - .5), l = .62 + .20 * hash1(n + 9.), drop_ = .30 + .42 * hash1(n + 5.) + .12 * abs(cos(a)), best = 9., at = 0., side = 0.;
		vec2 last = top;
		for (int k = 1; k <= 18; k++) {
			float t = float(k) / 18.; vec2 to = top + l * vec2(cos(a) * t * (1. - .18 * t), sin(a) * t * .72 - drop_ * t * t), e = to - last, w = p - last;
			float h = clamp(dot(w, e) / dot(e, e), 0., 1.), d = length(w - e * h);
			if (d < best) { best = d; at = t - (1. - h) / 18.; side = sign(e.x * w.y - e.y * w.x); }
			last = to;
		}
		// Blades hang from the rib, longest in its middle, and part from each other towards their ends.
		float reach = .20 * l * pow(sin(PI * clamp(at * .94 + .05, 0., 1.)), .7) * (side * cos(a) > 0. ? .62 : 1.), far = best / max(reach, .001), comb = abs(fract((at * l - best * .75) * 44.) - .5);
		float blade = smoothstep(px, -px, best - reach) * smoothstep(.10, -.10, comb - .46 * (1.02 - far)) * step(.02, at);
		float leaf = max(blade, smoothstep(px, -px, best - .006 * (1.1 - at)));
		if (leaf > .02) { lit_ = mix(lit_, .25 + .75 * hash1(n + 31.) * (.5 + .5 * far), leaf); c = max(c, leaf); }
	}
	o = vec4(vec3(lit_), 1.) * c;
}`,
		people: [DANCE_CROWD_FRAGMENT, DANCE_CROWD_VERTEX],
		// Smoke and the light in it. A beam is reckoned as a whole; where the ray crosses it the smoke is looked up.
		air: `${SCENE_SHADER_LIB}${DANCE_LIB}
float smoke(vec3 p) {
	vec3 q = p * vec3(.50, .74, .50) + vec3(T * .09, -T * .035, T * .05);
	vec3 bend = vec3(noise(q * 1.3 + 5.), noise(q * 1.3 + 19.), noise(q * 1.3 + 31.)) - .5;
	float n = fbm(q * 1.5 + bend * 1.3), fine = noise(q * 7.3 + bend * 4.);
	// Clouds with holes and rolled edges, not a fog of one thickness.
	return .30 + 1.8 * smoothstep(.36, .80, n + .16 * (fine - .5)) * (.72 + .56 * fine);
}
void main() {
	vec3 rd = rayOf(gl_FragCoord.xy + vec2(dither(gl_FragCoord.xy) - .5, 0.)), ro = Eye, light = vec3(0.), p;
	const float FAR = 11.;
	float first = dither(gl_FragCoord.xy);
	for (int i = 0; i < LAMPS; i++) {
		bool top = i < 8;
		float spread = top ? .060 : .085, on = beam(ro, rd, FAR, LampAt[i], LampAim[i], top ? .055 : .05, spread, p);
		if (on <= 0.) continue;
		vec3 w = p - LampAt[i]; float s = dot(w, LampAim[i]), wide = .055 + spread * s;
		// The lens throws streaks: they run along the beam and turn slowly.
		float off = dot(w, normalize(cross(LampAim[i], rd))) / wide, streak = .62 + .76 * noise(vec2(off * 3.2 + 40. + T * .5, float(i) * 9. + T * .13)) ;
		float core = .75 + .9 * exp(-off * off * 7.);
		// Smoke sends most of the light on in the way it came: a beam that comes towards us is the brightest.
		float ahead = -dot(LampAim[i], rd), phase = .55 + 1.5 * pow(max(.5 + .5 * ahead, 0.), 3.) * (1. - .5 * smoothstep(.8, 1., ahead));
		float thick = smoke(p) * .6 + smoke(p - rd * wide * .8) * .4;
		// Along the beam the smoke is seen through its whole length: its pattern evens out.
		float calm = smoothstep(.05, .45, 1. - ahead * ahead); streak = mix(1., streak, calm); thick = mix(.85, thick, .15 + .85 * calm);
		// One that points into the lens must not blind it: what lies close before it counts little.
		light += LampLight[i] * min(on, 4.) * streak * core * phase * thick * exp(-s * .11) * smoothstep(0., 3.4, dot(p - ro, rd));
	}
	light *= .050;
	// The smoke over the stage and the crowd, lit by the stage as a whole: heads stand out against it.
	vec3 haze = vec3(0.);
	for (int k = 0; k < 9; k++) {
		float t = (float(k) + first) / 9. * FAR; p = ro + rd * t;
		vec3 w = (p - vec3(0., 2.9, 8.6)) * vec3(.34, .52, .42);
		float lit_ = exp(-dot(w, w) * .9) + .045;
		haze += mix(ca, cb, smoothstep(-3.2, 3.2, p.x + 1.4 * sin(T * .07 + p.y))) * lit_ * smoke(p) * mix(1., .45, smoothstep(2., 5.5, p.y));
	}
	light += haze * .031 * (.30 + .75 * E + .45 * B + .35 * K);
	// Back light on the snare in every other part, soft enough to look into.
	light += mix(vec3(.8, .86, 1.), cc, .4) * .05 * S * S * step(.5, mod(floor(Bt / 16.), 2.)) * exp(-sq(rd.x * 1.6) - sq((rd.y - .12) * 3.));
	o = vec4(light / (1. + .28 * luma(light)), 1.);
}`,
		// The rows before the lens, out of focus: gathered over a disc.
		soft: `${SCENE_SHADER_LIB}
uniform sampler2D Sharp; uniform float Wide;
void main() {
	vec2 res = vec2(textureSize(Sharp, 0)), q = gl_FragCoord.xy / res;
	vec4 sum = vec4(0.); float turn_ = 0.;
	for (int i = 0; i < 40; i++) {
		float r = sqrt((float(i) + .5) / 40.) * Wide, a = float(i) * 2.3999632;
		sum += textureLod(Sharp, q + vec2(cos(a), sin(a)) * r / res, 0.);
	}
	o = sum / 40.;
}`,
		// Strings of lamps from the stage over the crowd to the back: sharp points there, discs of light here.
		bulbs: [
			`${SCENE_SHADER_LIB}
in vec2 at; flat in vec3 light; flat in float size;
void main() {
	float r = length(at), px = 1.5 / size, disc = mix(exp(-r * r * 4.), smoothstep(1., 1. - px * 1.6, r), smoothstep(3., 7., size));
	// A disc out of focus is a little brighter at its rim.
	o = vec4(light * disc * (.75 + .5 * smoothstep(.55, .95, r) * step(6., size)), 0.);
}`,
			`${SCENE_SHADER_LIB.replace("out vec4 o;", "")}${DANCE_LIB}${DANCE_PLACE}
out vec2 at; flat out vec3 light; flat out float size;
void main() {
	float n = float(gl_InstanceID % ${DANCE_BULBS / 2}), s = gl_InstanceID < ${DANCE_BULBS / 2} ? -1. : 1., l = (n + .5) / ${DANCE_BULBS / 2}.;
	vec3 p = mix(vec3(s * 5.6, 5.1, 7.7), vec3(-s * 1.8, 4.3, .8), l);
	p.y -= 1.15 * 4. * l * (1. - l) - .02 * sin(T * .8 + n);
	p.x += .02 * sin(T * .6 + n * .7);
	vec3 v = p - Eye; float deep = dot(v, Ahead);
	at = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; light = vec3(0.); size = 1.; gl_Position = vec4(9., 9., 9., 1.);
	if (deep < .5) return;
	float real = .030 / deep * Lens.x, blur = .085 * abs(1. / deep - 1. / 5.5), wide = max(sqrt(real * real + blur * blur), 2.8 * 2. / min(R.x, R.y));
	size = wide * min(R.x, R.y) * .5;
	vec2 u = vec2(dot(v, Side), v.y) / deep * Lens.x + vec2(0., Lens.y);
	gl_Position = vec4(toPicture(u + at * wide), 0., 1.);
	// Each hi-hat lets another few of them flare.
	float mine = step(.72, hash(vec2(n + s * 40., Hits.z)));
	light = mix(mix(vec3(1.), vec3(1., .60, .27), Chroma), ca, .3) * (real * real) / (wide * wide) * (1.1 + .6 * E + 6. * C * mine);
}`,
		],
	},
	simulate: (kit) => {
		const lamps = Object.fromEntries(
			["LampAt[0]", "LampAim[0]", "LampLight[0]"].map((name) => [name, new Float32Array(DANCE_LAMPS * 3)]),
		);
		const set = (i, at, aim, light) => {
			const length = Math.hypot(...aim);
			for (let k = 0; k < 3; k++) {
				lamps["LampAt[0]"][i * 3 + k] = at[k];
				lamps["LampAim[0]"][i * 3 + k] = aim[k] / length;
				lamps["LampLight[0]"][i * 3 + k] = light[k];
			}
		};
		const { gl } = kit;
		const targets = {};
		let partsSide = 0;
		let live = 0.2;
		let up = 0.1;
		let part = null;
		let cheer = 0;
		const values = { ...lamps };
		/** A target of this size, made anew when the picture's size has changed. */
		const sizedTarget = (name, width, height) => {
			if (targets[name]?.width !== width || targets[name].height !== height) {
				kit.drop(targets[name]);
				targets[name] = kit.target(width, height);
			}
			return targets[name];
		};
		/** The table of the parts, as fine as this picture needs it; drawn once. */
		const drawParts = (inputs) => {
			const small = Math.min(...inputs.R);
			const side = small < 200 ? 512 : small < 520 ? 1024 : small < 1300 ? 2048 : 4096;
			if (side <= partsSide) return;
			kit.drop(targets.parts);
			targets.parts = kit.target(side, side * 1.5, "bytes");
			partsSide = side;
			kit.pass("dance:parts", targets.parts, { ...inputs, Side4: side / 4 });
			gl.bindTexture(gl.TEXTURE_2D, targets.parts.texture);
			gl.generateMipmap(gl.TEXTURE_2D);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
			targets.palm ??= kit.target(1024, 1024, "bytes");
			kit.pass("dance:palm", targets.palm, inputs);
			gl.bindTexture(gl.TEXTURE_2D, targets.palm.texture);
			gl.generateMipmap(gl.TEXTURE_2D);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
		};
		/** People over people: what is drawn covers what is there, by its own share. */
		const drawOver = (key, target, inputs, strips) => {
			gl.enable(gl.BLEND);
			// `pass` sets adding up as the way to blend; the share of what lies below is set after it was asked for.
			const { blendFunc } = gl;
			gl.blendFunc = () => blendFunc.call(gl, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
			kit.pass(key, target, inputs, { strips, add: true });
			delete gl.blendFunc;
		};
		const placeCamera = ({ Bt: beat, T: time, Sec: section, K: kick, R: [width, height] }) => {
			const take = DANCE_TAKES[mod(Math.floor(beat / 32) + section, DANCE_TAKES.length)];
			const go = mod(beat / 32, 1);
			const between = (from, to) => from + (to - from) * go;
			const turn = between(...take.turn) + 0.012 * Math.sin(time * 0.13);
			values.Eye = take.from.map((from, k) => between(from, take.to[k]));
			// Held by hand: it drifts, and the kick is felt.
			values.Eye[0] += 0.03 * Math.sin(time * 0.31);
			values.Eye[1] += 0.018 * Math.sin(time * 0.43) + 0.006 * kick;
			values.Side = [Math.cos(turn), 0, -Math.sin(turn)];
			values.Ahead = [Math.sin(turn), 0, Math.cos(turn)];
			values.Lens = width < height ? [take.zoom * 0.92, -0.64] : [take.zoom, -0.4];
			return take;
		};
		return {
			get targets() {
				return Object.values(targets);
			},
			pictures: () => ({
				...values,
				Air: targets.air,
				Crowd: targets.crowd,
				Near: targets.softer,
				Palm: targets.palm,
			}),
			step(inputs, steps) {
				const { Bt: beat, Sec: section, Hits: hits, E: energy, K: kick } = inputs;
				const figure = (Math.floor(beat / 8) + section) % DANCE_FIGURES.length;
				const before = (figure + DANCE_FIGURES.length - 1) % DANCE_FIGURES.length;
				const go = clamp(mod(beat / 8, 1) / 0.14, 0, 1);
				const share = go * go * (3 - 2 * go);
				const way = (Math.floor(beat / 16) + section) % 3;
				const colors = [inputs.ca, inputs.cb, inputs.cc];
				const swing = (beat * Math.PI) / 2;
				for (let i = 0; i < 8; i++) {
					const x = i - 3.5;
					const from = DANCE_FIGURES[before](x / 4, i, swing);
					const to = DANCE_FIGURES[figure](x / 4, i, swing);
					// All on, every second with the kick, or a light that runs along the row.
					const on = [
						1,
						(i + hits[0]) % 2 ? 1 : 0.22,
						0.3 + 0.95 * Math.exp(-Math.abs(mod(i - Math.floor(beat * 2), 8)) * 0.9),
					][way];
					const power = on * (0.36 + 0.75 * energy + 1.7 * kick);
					set(
						i,
						[x * 1.2, 4.72, 7.75],
						from.map((value, k) => value + (to[k] - value) * share),
						colors[section % 2 && i % 4 === 0 ? 2 : i % 2].map((channel) => channel * power),
					);
				}
				// Five from the stage's floor, over the crowd: they open with the snare and the voice.
				for (let i = 0; i < 5; i++) {
					const x = i - 2;
					const power = 0.1 + 0.5 * inputs.M * inputs.M + 1.1 * inputs.S;
					set(
						8 + i,
						[x * 1.25, 1.5, 8.2],
						[x * 0.55 + 0.35 * Math.sin(swing * 0.5 + i), 1.25 + 0.35 * Math.sin(swing * 0.25 + i * 2), -1.4],
						colors[(i + 1) % 3].map((channel) => channel * power),
					);
				}
				// The people follow slowly, and cheer where a new part begins.
				if (part !== null && part !== section) cheer = 1;
				part = section;
				const seconds = steps * SCENE_STEP;
				cheer *= Math.exp(-seconds / 5);
				live = eased(live, clamp(energy * 1.5, 0.04, 1), seconds, 0.7, 1.4);
				up = eased(up, clamp(0.04 + 0.5 * live + 0.45 * cheer, 0, 0.95), seconds, 0.5, 1.6);
				Object.assign(values, { Live: live, Up: up, Chroma: chromaOf(inputs) });

				const [width, height] = inputs.R;
				drawParts(inputs);
				placeCamera(inputs);
				const all = { ...inputs, ...values };
				const half = [width >> 1, height >> 1];
				kit.pass("dance:air", sizedTarget("air", ...half), { ...all, R: half });
				Object.assign(all, { Parts: targets.parts, Air: targets.air, Veil: 0.3 });
				// Rows from the stage up to those out of focus, then these.
				const nearRow = clamp(Math.floor((7.35 - values.Eye[2] - 1.75) / 0.53) + 1, 1, DANCE_ROWS);
				const crowd = sizedTarget("crowd", width, height);
				kit.clear(crowd, [0, 0, 0, 0]);
				drawOver("dance:people", crowd, { ...all, Rows: [0, 1] }, 2 * DANCE_PARTS);
				drawOver("dance:people", crowd, { ...all, Rows: [0, 0] }, nearRow * DANCE_ROW * DANCE_PARTS);
				drawOver("dance:bulbs", crowd, all, DANCE_BULBS);
				const near = sizedTarget("near", ...half);
				kit.clear(near, [0, 0, 0, 0]);
				const rest = (DANCE_ROWS - nearRow) * DANCE_ROW * DANCE_PARTS;
				if (rest) drawOver("dance:people", near, { ...all, R: half, Rows: [nearRow, 0] }, rest);
				kit.pass("dance:soft", sizedTarget("soft", ...half), {
					...inputs,
					Sharp: near,
					Wide: Math.min(...half) * 0.016,
				});
				// Once more, narrowly: the first round's single looks melt together.
				kit.pass("dance:soft", sizedTarget("softer", ...half), {
					...inputs,
					Sharp: targets.soft,
					Wide: Math.min(...half) * 0.0042,
				});
			},
		};
	},
	paint: `
float px;                                // how wide a pixel is where the ray meets a thing
vec3 stageLight(vec3 p, vec3 n, vec3 rd, vec3 base, float rough) {
	// Three lamps of the stage: warm from the left, cool from the right, both from above and before it, and the floor's.
	vec3 v = -rd, sum = vec3(0.);
	for (int i = 0; i < 3; i++) {
		vec3 at = i == 0 ? vec3(-5.5, 6.2, 4.6) : i == 1 ? vec3(5.5, 6.2, 4.6) : vec3(p.x * .5, 1.2, 6.2);
		vec3 tone = i == 0 ? ca * (.6 + .9 * B) : i == 1 ? cb * (.6 + .9 * M) : cc * (.10 + .9 * S);
		vec3 l = at - p; float d2 = dot(l, l); l /= sqrt(d2);
		sum += tone / d2 * (base * max(dot(n, l), 0.) + (.04 + .96 * pow(1. - max(dot(normalize(l + v), v), 0.), 5.)) * ggx(n, v, l, rough) * .6);
	}
	return sum * 13.;
}
float cover(float d) { return clamp(.5 - d / px, 0., 1.); }
// Two rails with struts between: what everything hangs from. \`across\` is its half height.
vec3 rails(vec2 p, float across, float step_) {
	float rail = abs(abs(p.y) - across) - .026, x = mod(p.x, step_ * 2.) - step_, slant = (abs(abs(x) * across * 2. / step_ - (p.y + across))) / sqrt(1. + sq(across * 2. / step_)) - .013;
	float post = abs(mod(p.x + step_ * .5, step_) - step_ * .5) - .010;
	float inside = abs(p.y) - across, d = min(rail, max(min(slant, post), inside));
	float bulge = d == rail ? (abs(p.y) - across) / .026 * sign(p.y) : 0.;
	return vec3(d, bulge, d == rail ? 1. : .6);
}
float digits(vec2 p) {
	vec2 one = vec2(abs(p.x) - .27, p.y);
	return min(length(max(abs(one) - vec2(.018, .15), 0.)) - .028, abs(length(p * vec2(1.25, .82)) - .145) - .034);
}
// A speaker seen from its front: its frame, the rubber, the cone that runs back, the cap. The cone moves.
vec3 speaker(vec2 q, vec3 p, vec3 rd, float r, float push, vec3 base) {
	vec2 deep = rd.xy / rd.z;
	float l = length(q);
	if (l > r * 1.12) return vec3(-1.);
	vec3 n = vec3(0., 0., -1.); float rough = .4, shade = 1.;
	vec3 tone = vec3(.24);
	if (l < r * .93) {
		vec2 w = q + deep * (r * .34 * smoothstep(1., .2, l / r) - push); l = length(w);
		vec2 out_ = w / max(l, .001);
		if (l < r * .27) { n = normalize(vec3(out_ * l / r * 3.2, -1.)); tone = vec3(.05); rough = .25; }
		else if (l < r * .79) { n = normalize(vec3(-out_ * (.62 + .12 * sin(l / r * 90.)), -1.)); tone = vec3(.17, .15, .13) * (.8 + .4 * noise(w * 60.)); rough = .55; shade = mix(.45, 1., smoothstep(.2, .8, l / r)); }
		else { float k = (l / r - .86) / .07; n = normalize(vec3(out_ * clamp(k, -1., 1.) * 1.3, -1.)); tone = vec3(.018); rough = .3; shade = .8; }
		// The frame's shadow falls into it from above.
		shade *= mix(.35, 1., smoothstep(-.1, .5, 1. - (w.y / r + .55)));
	} else { tone = vec3(.075); rough = .36; float a = atan(q.y, q.x), bolt = length(vec2(fract(a / (PI / 4.)) - .5, (l / r - 1.02) * 1.27)) ; shade = 1. - .6 * smoothstep(.10, .06, bolt); }
	return stageLight(p, n, rd, tone, rough) * shade;
}
vec3 stacks(vec3 ro, vec3 rd, vec3 c) {
	for (int s = -1; s < 2; s += 2) {
		vec3 lo = vec3(s < 0 ? -5.25 : 2.85, 0., 7.95), hi = vec3(s < 0 ? -2.85 : 5.25, 4.18, 8.85), a = (lo - ro) / rd, b = (hi - ro) / rd, n1 = min(a, b), n2 = max(a, b);
		float t = max(n1.x, max(n1.y, n1.z)), end = min(n2.x, min(n2.y, n2.z));
		// The edge is smooth by how closely the ray passes it.
		if (t > end) continue;
		vec3 p = ro + rd * t, n = t == n1.z ? vec3(0., 0., -1.) : vec3(-sign(rd.x), 0., 0.); px = t / Lens.x * 2. / min(R.x, R.y);
		vec2 q = vec2(p.x - (s < 0 ? -4.05 : 4.05), p.y); float column = floor(q.x / 1.2) , wear;
		q.x -= (column + .5) * 1.2;
		if (t != n1.z) q.x = p.z - 8.4;
		// From the floor: two for the bass, one with an eighteen, one with two twelves, and horns.
		vec2 box = q.y < 1.12 ? vec2(0., 1.12) : q.y < 2.24 ? vec2(1.12, 2.24) : q.y < 3.22 ? vec2(2.24, 3.22) : q.y < 3.76 ? vec2(3.22, 3.76) : vec2(3.76, 4.18);
		vec2 m = vec2(q.x, q.y - (box.x + box.y) * .5), half_ = vec2(t == n1.z ? .6 : .45, (box.y - box.x) * .5);
		vec2 rim = half_ - abs(m); float gap = min(rim.x, rim.y);
		wear = smoothstep(.55, .85, fbm(p.xy * 5. + column * 9.) * .8 + .5 * smoothstep(.06, .0, gap));
		vec3 paint_ = mix(vec3(.040) * (.7 + .6 * noise(p.xy * 40.)), vec3(.16, .11, .07), wear * .7);
		if (gap < .03) n = normalize(n + vec3(rim.x < rim.y ? sign(m.x) * .9 : 0., rim.x < rim.y ? 0. : sign(m.y) * .9, 0.));
		vec3 k = stageLight(p, n, rd, paint_, mix(.42, .7, wear));
		if (t == n1.z) {
			vec3 d = vec3(-1.);
			float low = .11 * B + .05 * K;
			if (box.x < 2.2) {
				// A scoop: the mouth of a horn, dark inside, its driver far back in it.
				vec2 in_ = abs(m - vec2(0., -.08)) - vec2(.50, .36); float hole = max(in_.x, in_.y);
				vec2 back = m - vec2(0., -.08) + rd.xy / rd.z * .32;
				if (hole < 0.) { d = speaker(back - vec2(0., .02), p + vec3(0., 0., .3), rd, .33, low, vec3(0.)); d = d.x < 0. ? k * .15 : d * .45; d *= smoothstep(0., -.10, hole) * .8 + .2; }
				float letters = digits((m - vec2(0., .42)) * 3.4) / 3.4;
				k = mix(k, k * .3 + mix(ca, vec3(1.), .4) * .10 * (.4 + E), cover(letters) * (1. - wear * .7));
			} else if (box.x < 3.2) d = speaker(m, p, rd, .40, low, vec3(0.));
			else if (box.x < 3.7) d = speaker(vec2(abs(m.x) - .29, m.y), p, rd, .215, .05 * M + .03 * S, vec3(0.));
			else {
				vec2 g = vec2(mod(m.x + .57, .38) - .19, m.y), in_ = abs(g) - vec2(.165, .155); float hole = max(in_.x, in_.y);
				vec2 way_ = g + rd.xy / rd.z * .20 * smoothstep(0., -.12, hole); vec3 w = abs(way_.x) > abs(way_.y) ? vec3(-sign(way_.x), 0., -.55) : vec3(0., -sign(way_.y), -.55);
				if (hole < 0.) d = stageLight(p, normalize(w), rd, vec3(.05), .35) * smoothstep(-.155, -.02, hole);
			}
			if (d.x >= 0.) k = d;
		}
		k *= mix(.12, 1., clamp(gap / .022, 0., 1.));
		// The crowd's own darkness at their foot.
		k *= smoothstep(.9, 2.6, p.y);
		c = k;
	}
	return c;
}
vec3 stage(vec3 ro, vec3 rd) {
	// The night over the yard, and palms that take the stage's light from below.
	float t = (15. - ro.z) / rd.z; vec3 p = ro + rd * t, c = vec3(.0016, .002, .0045) + mix(ca, cb, smoothstep(-8., 8., p.x)) * .012 * exp(-max(p.y - 2., 0.) * .16), n;
	if (p.y > 4.) c += starField(rd, .05) * .16 * smoothstep(5., 12., p.y);
	// How fine a table is needed is told, not left to the chip: within a loop neighbors may not have looked at the same palm.
	float fine = max(log2(t / Lens.x * 2. / min(R.x, R.y) / 4.6 * 512.), 0.);
	for (int i = 0; i < 4; i++) {
		float k = float(i), tall = i == 0 ? 8.3 : i == 1 ? 9.2 : i == 2 ? 12.6 : 14.8, x = i == 0 ? -7.0 : i == 1 ? 7.5 : i == 2 ? 3.6 : -3.3;
		vec2 q = vec2(p.x - x, p.y - tall) / 4.6 + vec2(0., 1.3); q.x += (.010 * sin(T * .5 + k * 2.) + .006 * sin(T * 1.3 + k)) * smoothstep(.4, 1.6, q.y); if (i == 1 || i == 3) q.x = -q.x;
		if (abs(q.x) > .99 || q.y > 1.98) continue;
		q.y = max(q.y, .08);
		vec4 leaf = textureLod(Palm, vec2(q.x * .5 + .5, q.y * .5), fine);
		vec3 tone = mix(ca, cb, smoothstep(-5., 5., p.x + 3. * q.x)) * (.004 + .075 * sq(leaf.r / max(leaf.a, .01))) * (.35 + .6 * E + .5 * K) * exp(-p.y * .10) * 2.;
		c = mix(c, tone, leaf.a);
	}
	// A curtain in folds, lit from its foot.
	t = (11.4 - ro.z) / rd.z; p = ro + rd * t; vec3 night = c; c = vec3(0.);
	float fold = sin(p.x * 11. + 1.6 * sin(p.x * 2.3)) * .6 + .4 * sin(p.x * 23. + 2. * sin(p.x * 3.1)), drop_ = p.y - 1.2;
	for (int i = -3; i < 4; i++) {
		float x = float(i) * 1.75, w = (p.x - x) / (.42 + .34 * max(drop_, 0.));
		vec3 tone = i % 2 == 0 ? ca : cb;
		c += tone * exp(-w * w) * exp(-max(drop_, 0.) * .55) / (.55 + .4 * max(drop_, 0.)) * (.35 + .9 * B);
	}
	c *= .060 * (.42 + .58 * smoothstep(-1., 1., fold)) * smoothstep(7., 4., p.y);
	px = t / Lens.x * 2. / min(R.x, R.y);
	c = mix(night, c, cover(max(abs(p.x) - 5.9, p.y - 5.7 - .05 * sin(p.x * 2.))));
	// Tubes of light on both sides of the desk: each shows one tone of the music.
	t = (10.4 - ro.z) / rd.z; p = ro + rd * t; px = t / Lens.x * 2. / min(R.x, R.y);
	float side = abs(p.x), y = (p.y - 1.5) / 2.6;
	for (int k = 0; k < 6; k++) {
		float i = float(k), x = side - 1.0 - i * .36, loud = min(spec(.06 + .15 * i) * 1.05, 1.), bit = floor(y * 26.) / 26.;
		float on = smoothstep(loud + .02, loud - .04, bit), dot_ = smoothstep(0., .14, .5 - abs(fract(y * 26.) - .5)), tube = cover(abs(x) - .022) * step(0., y) * step(y, 1.);
		vec3 tone = pal(.10 + .11 * i);
		c = mix(c, tone * (.014 + 1.9 * on * dot_), tube);
		// Its light on the curtain behind it.
		float beyond = max(max(y - loud, -y), 0.) * 2.6;
		c += tone * loud * .020 / (.10 + 7. * (x * x + beyond * beyond));
	}
	// The desk, with the name on its front and a line of light along its edge.
	t = (9.05 - ro.z) / rd.z; p = ro + rd * t; px = t / Lens.x * 2. / min(R.x, R.y);
	vec2 d = abs(p.xy - vec2(0., 1.78)) - vec2(1.18, .52); float desk = max(d.x, d.y);
	vec2 gear = abs(vec2(abs(p.x) - .55, p.y - 2.36)) - vec2(.24, .07), mid = abs(p.xy - vec2(0., 2.38)) - vec2(.16, .09);
	float tools = min(max(gear.x, gear.y), max(mid.x, mid.y));
	c = mix(c, vec3(.004), cover(tools));
	vec3 k = stageLight(p, normalize(vec3(.16 * (noise(p.xy * vec2(6., 90.)) - .5), 0., -1.)), rd, vec3(.07, .055, .045) * (.7 + .6 * noise(p.xy * vec2(5., 70.))), .45);
	float name = digits(vec2(p.x, p.y - 1.93) * 1.05), strip = max(abs(p.y - 2.255) - .014, abs(p.x) - 1.12);
	k = mix(k, mix(cc, vec3(1.), .25) * (.35 + .5 * E + 1.2 * K), cover(name));
	k += cc * .05 * (.3 + K) * exp(-max(name, 0.) * 16.);
	float run = pow(max(texture(F, vec2(clamp(abs(p.x) / 1.12, .02, .98), .5 / 64.)).r, 0.), 2.);
	k = mix(k, mix(ca, cb, .5 + .4 * p.x) * (.15 + 3.2 * run), cover(strip));
	c = mix(c, k, cover(desk));
	c = stacks(ro, rd, c);
	// The truss before it all: two sets of rails, one behind the other, on a tower at each end.
	for (int j = 1; j >= 0; j--) {
		t = (7.75 + .34 * float(j) - ro.z) / rd.z; p = ro + rd * t; px = t / Lens.x * 2. / min(R.x, R.y);
		vec3 a = rails(vec2(p.x, p.y - 5.04), .17, .34), b = rails(vec2(p.y, abs(p.x) - 5.75), .17, .34);
		a.x = max(a.x, abs(p.x) - 5.92); b.x = max(b.x, p.y - 5.21);
		bool lying = a.x < b.x; vec3 r = lying ? a : b;
		n = normalize(lying ? vec3(0., r.y, -.5) : vec3(r.y * sign(p.x), 0., -.5));
		vec3 metal = stageLight(p, n, rd, vec3(.30), .34) * (j == 1 ? .35 : 1.) * r.z + mix(ca, cb, smoothstep(-3., 3., p.x)) * .010 * (.5 + E);
		c = mix(c, metal, cover(r.x));
	}
	return c;
}
vec4 paint(vec2 frag) {
	// Behind the crowd nothing needs to be drawn.
	vec4 people = texture(Crowd, frag / R), close = texture(Near, frag / R);
	if ((1. - people.a) * (1. - close.a) < .003) return vec4(mix(vec3(luma(people.rgb * (1. - close.a) + close.rgb)), people.rgb * (1. - close.a) + close.rgb, Chroma), 1.);
	vec3 ro = Eye, rd = rayOf(frag);
	vec2 e = vec2(1.1, .55) / R * 2., m = frag / R;
	vec3 air = (texture(Air, m + e.xy).rgb + texture(Air, m - e.xy).rgb + texture(Air, m + vec2(-e.y, e.x)).rgb + texture(Air, m + vec2(e.y, -e.x)).rgb) * .25, c = stage(ro, rd) * .80 + air;
	// The lamps themselves: a head in its yoke that turns with the beam, the lens, and a flare when it looks at us.
	for (int i = 0; i < LAMPS; i++) {
		vec3 l = LampAt[i] - ro; float t = l.z / rd.z; vec2 q = (ro + rd * t - LampAt[i]).xy; px = t / Lens.x * 2. / min(R.x, R.y);
		float r2 = dot(q, q);
		if (r2 < .16) {
			vec2 way = LampAim[i].xy; float lean = length(way) + .001; way /= lean;
			float back = dot(q, -way), side = abs(dot(q, vec2(-way.y, way.x)));
			float body = max(max(side - mix(.095, .060, clamp(back / (.20 * lean + .02), 0., 1.)), back - .24 * lean), -back - .03);
			vec2 y = vec2(abs(q.x), q.y); float up = i < 8 ? 1. : -1.;
			float yoke = max(abs(length(vec2(q.x, q.y - .02 * up)) - .135) - .016, -q.y * up), foot = max(abs(q.x) - .10, abs(q.y * up - .185) - .045);
			vec3 dark = vec3(.006) + LampLight[i] * .010 * smoothstep(.02, .0, abs(side - .08)) + mix(ca, cb, .5) * .008;
			c = mix(c, dark, cover(min(body, min(yoke, foot))));
		}
		float facing = max(dot(LampAim[i], -normalize(l)), 0.), lens = length(q * vec2(1., 1.)) ;
		c += LampLight[i] * (cover(lens - .068) * (.6 + 5. * facing * facing) + .0024 / (.0010 + r2) * (.10 + 5. * pow(facing, 14.)));
	}
	c = c * (1. - people.a) + people.rgb;
	c = c * (1. - close.a) + close.rgb;
	return vec4(mix(vec3(luma(c)), c, Chroma), 1.);
}`,
};
