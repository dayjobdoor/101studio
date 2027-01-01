// A turntable one could touch, filmed from near: grooves that catch two lamps, the arm riding them, the label with the
// song's cover or its name, the platter's dots standing in the strobe's light, and a room far out of focus behind. The
// record turns at 33 1/3, and the needle moves inward with the song. One unit is ten centimeters.

const SCENE_RECORD = {
	id: "record",
	name: "レコード",
	note: "針と溝を間近から。ラベルにはジャケットが入る",
	steady: 0.72,
	lens: 0.02,
	light: 1.15,
	inputs: "uniform sampler2D Label; uniform float Turn;",
	paint: `
float box(vec3 p, vec3 b, float r) { vec3 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, max(q.y, q.z)), 0.) - r; }
float rod(vec3 p, vec3 a, vec3 b, float r) { vec3 d = b - a; return length(p - a - d * clamp(dot(p - a, d) / dot(d, d), 0., 1.)) - r; }
// A cylinder that stands (y is its axis), with a rounded rim.
float drum(vec3 p, float r, float h, float e) { vec2 d = vec2(length(p.xz) - r, abs(p.y) - h) + e; return min(max(d.x, d.y), 0.) + length(max(d, 0.)) - e; }
float drumZ(vec3 p, float r, float h, float e) { return drum(p.xzy, r, h, e); }
const float OUTER = 1.5, LABEL = .5, RIM = 1.66, DECK = -.27, TABLE = -.80;
const vec3 PIVOT = vec3(1.72, 0., 1.30);
const float ARM = 2.30;
// Set once a picture: where the needle stands, the way from it to the arm's pivot, and the lamps.
vec3 tip, lampOne, lampTwo; vec2 way, bent;
void setArm() {
	// In from the edge with the beats, over 512 of them, on the arc the arm's length allows.
	float r = 1.37 - .72 * fract(Bt / 512.), d = length(PIVOT.xz), c = (d * d + ARM * ARM - r * r) / (2. * d * ARM);
	vec2 home = -PIVOT.xz / d; float s = sqrt(max(1. - c * c, 0.));
	way = -vec2(home.x * c - home.y * s, home.x * s + home.y * c);
	tip = PIVOT - vec3(way.x, 0., way.y) * ARM;
	// The head stands across the arm by this angle, so that it follows the groove.
	bent = vec2(cos(.385), sin(.385));
}
// The arm's own space: z runs from the needle to the pivot.
vec3 armSpace(vec3 p) {
	p -= tip;
	p.y -= .003 * wave(.3) * (1. + B) * smoothstep(1.2, 0., length(p));
	return vec3(dot(p.xz, vec2(way.y, -way.x)), p.y, dot(p.xz, way));
}
// The space of the head: z along the groove.
vec3 headSpace(vec3 q) { return vec3(q.x * bent.x - q.z * bent.y, q.y, q.x * bent.y + q.z * bent.x); }
vec2 nearer(vec2 a, float d, float what) { return d < a.x ? vec2(d, what) : a; }
// 1 the cartridge, 2 bright metal, 3 the cantilever, 4 the diamond, 5 the needle's holder in the palette's color, 6 dark
// metal, 7 wires.
vec2 head(vec3 h) {
	vec2 d = vec2(rod(h, vec3(0., .002, 0.), vec3(0., .018, .003), .0016 + max(h.y, 0.) * .16), 4.);
	d = nearer(d, rod(h, vec3(0., .019, .0), vec3(0., .046, .105), .0042), 3.);
	vec3 b = h - vec3(0., .064, .150);
	// The holder: a wedge that opens towards the front, over it the body with a step.
	float wedge = max(box(b, vec3(.040, .024, .070), .006), dot(b, normalize(vec3(0., -.8, -1.))) - .046);
	d = nearer(d, max(wedge, -box(b - vec3(0., -.018, -.062), vec3(.013, .016, .03), .003)), 5.);
	float body = min(box(b - vec3(0., .044, .012), vec3(.055, .024, .082), .006), box(b - vec3(0., .030, .066), vec3(.050, .030, .034), .005));
	d = nearer(d, body, 1.);
	// The shell: a plate with two slots and their screws, a lift for the finger, the collar.
	vec3 s = h - vec3(0., .152, .22);
	float plate = box(s, vec3(.072 - .02 * smoothstep(.02, .22, s.z), .009, .20), .006);
	vec3 v = vec3(abs(s.x) - .036, s.y, s.z + .055);
	plate = max(plate, .008 - length(vec2(v.x, max(abs(v.z) - .035, 0.))));
	d = nearer(d, plate, 6.);
	d = nearer(d, max(length(v.xz) - .013, abs(v.y - .010) - .009), 2.);
	float lift = rod(h, vec3(.066, .152, .10), vec3(.135, .160, .075), .0055);
	d = nearer(d, min(lift, rod(h, vec3(.135, .160, .075), vec3(.175, .185, .06), .0055)), 2.);
	d = nearer(d, drumZ(h - vec3(0., .158, .455), .037, .045, .008), 2.);
	// Four thin wires from the cartridge to the shell.
	vec3 w = vec3(abs(abs(h.x) - .021) - .0105, h.y - .108, h.z - .232);
	float bow = .036 * sin(clamp(w.z / .075, 0., 1.) * PI);
	w.y -= .034 * smoothstep(0., .075, w.z) - .4 * bow; w.z -= clamp(w.z, 0., .075);
	d = nearer(d, length(w) * .7 - .0030, 7.);
	return d;
}
vec2 arm(vec3 p) {
	vec3 q = armSpace(p);
	vec2 d = vec2(9., 0.);
	float at = box(q - vec3(.05, .13, .24), vec3(.30, .15, .36), 0.);
	if (at > .10) d.x = at; else d = head(headSpace(q));
	// The tube: out along the head's line, then back in a bend to the line of the pivot, and a little beyond it: an S.
	float s = clamp(q.z - .50, 0., ARM - .5), k = exp(-2.9 * s);
	vec2 mid = vec2((.203 + (.405 + .589) * s) * k - .13 * s * exp(-sq((s - .72) * 2.3)), mix(.158, .205, s / (ARM - .5)));
	float lean = s > 0. ? .85 : 1., thick = mix(.027, .034, s / ARM);
	float z = q.z - .50 - s;
	d = nearer(d, (length(vec3(q.xy - mid, z)) - thick) * lean, 2.);
	return d;
}
// The arm's base: its foot, the bearing, the weight behind it.
vec2 base(vec3 p) {
	vec2 d = vec2(9., 0.);
	vec3 q = armSpace(p), b = p - vec3(PIVOT.x, 0., PIVOT.z);
	q.z -= ARM; q.y -= .205;
	d = nearer(d, drum(b - vec3(0., -.22, 0.), .33, .06, .014), 6.);
	d = nearer(d, drum(b - vec3(0., -.10, 0.), .245 + .004 * step(.5, fract(atan(b.z, b.x) * 12.)), .055, .006), 2.);
	d = nearer(d, drum(b, .17, .06, .01), 6.);
	// The bearing: a ring the tube goes through, on two posts.
	d = nearer(d, max(abs(length(q.xy) - .115) - .016, abs(q.z) - .042), 2.);
	d = nearer(d, drumZ(q, .062, .075, .01), 6.);
	d = nearer(d, rod(vec3(abs(q.x), q.yz), vec3(.06, 0., 0.), vec3(.15, 0., 0.), .018), 2.);
	d = nearer(d, box(vec3(abs(q.x) - .150, q.y + .07, q.z), vec3(.020, .13, .05), .008), 6.);
	d = nearer(d, rod(q, vec3(0.), vec3(0., 0., .5), .024), 2.);
	d = nearer(d, drumZ(q - vec3(0., 0., .34), .132, .105, .012), 2.);
	return nearer(d, drumZ(q - vec3(0., 0., .215), .120, .022, .004), 6.);
}
const vec3 REST = vec3(1.96, -.10, .30), HOUSE = vec3(-1.62, -.17, -1.42), START = vec3(-1.66, DECK + .018, -1.86), SLIDE = vec3(2.14, DECK + .035, -1.02);
// The arm's rest, the strobe's lamp house, the start button and the pitch slider.
vec2 fittings(vec3 p) {
	vec3 r = p - REST;
	vec2 d = vec2(drum(r + vec3(0., .02, 0.), .026, .15, .006), 2.);
	d = nearer(d, box(r - vec3(0., .14, 0.), vec3(.055, .022, .03), .01), 6.);
	vec3 l = p - HOUSE;
	d = nearer(d, drum(l, .115 - .10 * max(l.y, 0.), .10, .012), 2.);
	d = nearer(d, box(p - START, vec3(.17, .018, .10), .008), 2.);
	return nearer(d, box(p - SLIDE, vec3(.085, .035, .045), .010), 1.);
}
// A ray is first asked which of the three groups it can meet at all, and between where and where: most meet none.
bool onArm, onBase, onSmall; float from_, until_;
bool passes(vec3 o, vec3 d, vec3 lo, vec3 hi) {
	vec3 i = 1. / (d + 1e-6), a = (lo - o) * i, b = (hi - o) * i, n = min(a, b), f = max(a, b);
	float s = max(max(n.x, n.y), max(n.z, 0.)), e = min(f.x, min(f.y, f.z));
	if (s > e) return false;
	from_ = min(from_, s); until_ = max(until_, e);
	return true;
}
void aim(vec3 o, vec3 d) {
	from_ = 1e3; until_ = 0.;
	vec3 c = o - tip;
	vec3 q = vec3(dot(c.xz, vec2(way.y, -way.x)), c.y, dot(c.xz, way)), e = vec3(dot(d.xz, vec2(way.y, -way.x)), d.y, dot(d.xz, way));
	onArm = passes(q, e, vec3(-.12, -.006, -.05), vec3(.30, .26, ARM));
	onBase = passes(q, e, vec3(-.34, DECK, ARM - .34), vec3(.34, .345, ARM + .52));
	onSmall = passes(o - REST, d, vec3(-.06, -.17, -.04), vec3(.06, .17, .04));
	onSmall = passes(o - HOUSE, d, vec3(-.13, -.1, -.13), vec3(.13, .11, .13)) || onSmall;
	onSmall = passes(o - START, d, vec3(-.18, -.02, -.11), vec3(.18, .03, .11)) || onSmall;
	onSmall = passes(o - SLIDE, d, vec3(-.09, -.04, -.05), vec3(.09, .04, .05)) || onSmall;
}
vec2 things(vec3 p) {
	vec2 d = vec2(9., 0.);
	if (onArm) d = arm(p);
	if (onBase) { vec2 b = base(p); if (b.x < d.x) d = b; }
	if (onSmall) { vec2 b = fittings(p); if (b.x < d.x) d = b; }
	return d;
}
vec3 thingNormal(vec3 p, float e_) {
	vec2 e = vec2(e_, -e_);
	return normalize(e.xyy * things(p + e.xyy).x + e.yyx * things(p + e.yyx).x + e.yxy * things(p + e.yxy).x + e.xxx * things(p + e.xxx).x);
}
// How much of a lamp's light passes the things that stand on the deck; the farther they are the softer their shadow.
float shadow(vec3 p, vec3 to) {
	vec3 l = normalize(to - p);
	aim(p, l);
	float s = max(from_ * .92, .02), open_ = 1.;
	if (until_ <= 0.) return 1.;
	for (int i = 0; i < 13; i++) {
		float d = things(p + l * s).x;
		open_ = min(open_, .5 + .5 * d / (.075 * s + .002));
		s += clamp(d, .02, .4);
		if (open_ < 0. || s > until_) break;
	}
	open_ = clamp(open_, 0., 1.);
	return open_ * open_ * (3. - 2. * open_);
}
// The room, far out of focus: a shelf of records in the light of a lamp, and an amplifier whose meters move with the song.
float disc(vec2 p, vec2 at, float r) { return smoothstep(r, r * .72, length(p - at)); }
vec3 room(vec3 r) {
	float down = smoothstep(.02, -.30, r.y);
	vec2 u = vec2(atan(r.x, max(r.z, .02)), r.y / max(length(r.xz), .05));
	vec3 warm = mix(ca, vec3(1., .94, .86), .22), cold = mix(cb, vec3(.9, .95, 1.), .10);
	float fall = exp(-dot(u - vec2(-.62, .34), u - vec2(-.62, .34)) * 5.), fall2 = exp(-dot(u - vec2(.72, .22), u - vec2(.72, .22)) * 5.);
	vec3 c = warm * .10 * fall + cold * .075 * fall2 + mix(ca, cb, .5 + .5 * u.x) * .008;
	// Spines on their boards.
	float board = u.y * 4.6 - .15, row = floor(board), in_ = smoothstep(0., .14, fract(board)) * smoothstep(1., .80, fract(board));
	float spine = noise(vec2(u.x * 46., row * 17.3)), tall = smoothstep(.95, .70, fract(board) + .30 * noise(vec2(u.x * 30., row * 5.1 + 40.)));
	vec3 sleeve = pal(floor(spine * 6.) * .21 + row * .13) * .8 + .25;
	c *= .35 + in_ * tall * sleeve * (.6 + 2.2 * spine * spine);
	// The lamp itself.
	c += warm * (1.9 * disc(u, vec2(-.62, .37), .085) + .30 * exp(-length(u - vec2(-.62, .36)) * 9.)) * (.8 + .35 * B);
	// Points of light: the meter of an amplifier, a column to a band, as high as that is loud.
	vec2 g = (u - vec2(.20, .085)) / vec2(.056, .054), cell = floor(g);
	if (cell.x >= 0. && cell.x < 8. && cell.y >= 0. && cell.y < 3.) {
		float loud = spec(.06 + cell.x * .11), on = smoothstep(cell.y * .24 + .14, cell.y * .24 + .30, loud);
		c += (cell.y > 1.5 ? cold : warm) * disc(g - cell - .5, vec2(0.), .36) * (.03 + 1.1 * on);
	}
	return c * (1. - down) * smoothstep(.02, .30, r.z);
}
// What bright metal and polished vinyl see: the room, and the two lamps as soft boxes overhead.
vec3 mirrored(vec3 r) {
	vec3 a = normalize(lampOne), b = normalize(lampTwo);
	vec3 c = room(r) + mix(vec3(.004), mix(cb, vec3(.4), .4) * .03, smoothstep(-.2, .9, r.y));
	c += mix(ca, vec3(1.), .30) * 5. * smoothstep(.955, .985, dot(r, a)) + mix(cb, vec3(1.), .20) * 4. * smoothstep(.95, .985, dot(r, b));
	return c + vec3(1., .96, .9) * smoothstep(.10, .02, abs(r.x * .6 + r.z * .2 - .1)) * smoothstep(.55, .9, r.y) * 1.2;
}
vec3 tintOf(int i) { return i == 0 ? mix(ca, vec3(1., .95, .88), .45) * (2.7 + 2.8 * K) : mix(cb, vec3(.9, .95, 1.), .25) * (2.1 + 2.4 * M); }
vec3 thing(vec3 p, vec3 rd, float what, float near) {
	vec3 n = thingNormal(p, .0005 + .0004 * near), q = armSpace(p), h = headSpace(q), v = -rd, base = vec3(.02);
	float rough = .3, metal = 1.;
	if (what < 1.5) { base = vec3(.030, .030, .034); rough = .30; metal = 0.; }
	else if (what < 2.5) { base = vec3(.74, .75, .77); rough = .17; }
	else if (what < 3.5) { base = vec3(.72, .70, .66); rough = .22; }
	else if (what < 4.5) { base = vec3(.9); rough = .08; metal = 0.; }
	else if (what < 5.5) { base = mix(ca, vec3(luma(ca)), .15) * .50 + .01; rough = .30; metal = 0.; }
	else if (what < 6.5) { base = vec3(.060, .062, .070); rough = .36; }
	else { float w = floor((h.x + .042) / .021); base = w < 1. ? vec3(.7) : w < 2. ? ca * .7 : w < 3. ? cb * .7 : cc * .5; rough = .4; metal = 0.; }
	// Letters and lines printed on the cartridge, marks on the weight's ring.
	if (what < 1.5 && h.z < .3) base += vec3(.55) * smoothstep(.0026, .0012, abs(h.y - .121)) * step(abs(h.z - .16), .05) * step(.03, abs(h.x));
	if (what < 1.5 && h.z < .10) base += vec3(.6) * smoothstep(.0022, .0010, min(abs(h.y - .118), abs(h.y - .098))) * step(abs(h.x), .034) + cb * .9 * smoothstep(.0055, .0045, length(h.xy - vec2(-.024, .108)));
	if (what > 5.5 && what < 6.5) base += vec3(.5) * step(abs(q.z - ARM - .215), .02) * smoothstep(.16, .10, abs(fract(atan(q.x, q.y - .205) * 9.549) - .5)) * step(.10, length(q.xy - vec2(0., .205)));
	// A soft light from the side of the eye, so that what faces it is not a black shape.
	vec3 fill = normalize(v + vec3(-.55, .75, 0.));
	// Fine wear bends the light a little.
	n = normalize(n + (vec3(noise(p * 90.), noise(p * 90. + 20.), noise(p * 90. + 40.)) - .5) * (metal > .5 ? .035 : .06));
	float edge = pow(1. - max(dot(n, v), 0.), 5.);
	vec3 f0 = mix(vec3(.045), base, metal), shine = f0 + (1. - f0) * edge;
	vec3 r = reflect(rd, n), seen = r.y > 0. ? mirrored(r) : mix(ca, cb, .5 + .5 * r.x) * .02 * (1. + r.y);
	float open_ = clamp(things(p + n * .035).x / .035, 0., 1.);
	vec3 c = seen * shine * (.25 + .75 * open_) + base * (1. - metal) * .05 * open_;
	for (int i = 0; i < 2; i++) {
		vec3 to = i == 0 ? lampOne : lampTwo, l = normalize(to - p);
		float lit = max(dot(n, l), 0.);
		if (lit > 0. && i == 0) lit *= shadow(p + n * .006, to);
		c += tintOf(i) * lit * (base * (1. - metal) * .55 + shine * min(ggx(n, v, l, rough) / max(dot(n, l), .05), 30.));
	}
	c += mix(vec3(1., .96, .9), mix(ca, cb, .5 + .5 * n.x), .5) * open_ * (base * (1. - metal) * .55 * max(dot(n, fill), 0.) + shine * ggx(n, v, fill, max(rough, .28)) * .30);
	return c * mix(.35, 1., smoothstep(DECK, .10, p.y));
}
// How a picture's point spreads over the flat it falls on, seen along \`rd\`: across the line of sight and along it.
vec2 spread(vec3 rd, float t, float zoom) { float px = 2. * t / (zoom * min(R.x, R.y)); return vec2(px, px / max(abs(rd.y), .02)); }
vec3 vinyl(vec3 p, vec3 rd, float t, float zoom) {
	float d = length(p.xz);
	vec3 out3 = vec3(p.x, 0., p.z) / max(d, 1e-4), along = vec3(-out3.z, 0., out3.x), view = -rd;
	float a = atan(p.z, p.x), turned = a + Turn;
	vec2 px = spread(rd, t, zoom), look = normalize(rd.xz + 1e-5);
	float across = length(vec2(dot(out3.xz, look) * px.y, dot(out3.xz, vec2(-look.y, look.x)) * px.x));
	vec3 l0 = normalize(lampOne - p), l1 = normalize(lampTwo - p);
	float open0 = shadow(p + vec3(0., .004, 0.), lampOne), open1 = mix(.6, 1., open0);
	// What stands over it is mirrored in it, as in black water.
	vec3 m = reflect(rd, vec3(0., 1., 0.)), over = vec3(0.);
	aim(p, m);
	float seen = 0., s = max(from_, .02);
	for (int i = 0; i < 30; i++) {
		if (s > until_) break;
		vec2 e = things(p + m * s);
		if (e.x < .003 + .004 * s) {
			vec3 at = p + m * s, n = thingNormal(at, .003);
			float metal = e.y > 1.5 && e.y < 3.5 ? 1. : 0.;
			vec3 tone = e.y > 4.5 && e.y < 5.5 ? ca * .5 : mix(vec3(.03), vec3(.65), metal);
			over = tone * (tintOf(0) * .5 * max(dot(n, l0), 0.) + tintOf(1) * .4 * max(dot(n, l1), 0.) + mix(ca, cb, .5) * .03) + metal * mirrored(reflect(m, n)) * .5;
			seen = 1.; break;
		}
		s += e.x;
	}
	float edge = .04 + .96 * pow(1. - max(-rd.y, 0.), 5.);
	if (d < LABEL) {
		vec2 q = p.xz * rot(Turn);
		float ink = Art > .5 ? 0. : texture(Label, vec2(.5, -.5) * q / LABEL + .5).r;
		vec3 base = mix(ca * mix(.62, .95, smoothstep(.27, .30, luma(ca))) + .012, mix(vec3(.88, .85, .78), vec3(.02), smoothstep(.27, .30, luma(ca))), ink);
		if (Art > .5) base = mix(pow(texture(A, vec2(.5, -.5) * q / LABEL + .5).rgb, vec3(2.2)), vec3(.03), .25 * smoothstep(.985, 1., d / LABEL));
		float fiber = noise(q * 220.) * .5 + noise(q * vec2(420., 90.)) * .5;
		base *= .90 + .20 * fiber;
		// The pressed ring, and the edge where the paper goes under.
		float ring = smoothstep(.012, .0, abs(d - .33)) * .10 + smoothstep(LABEL - .012, LABEL, d) * .5;
		vec3 n = normalize(vec3(0., 1., 0.) + out3 * ((d < .33 ? .5 : -.5) * smoothstep(.012, .0, abs(d - .33)) + .4 * smoothstep(LABEL - .012, LABEL, d)));
		vec3 c = base * (tintOf(0) * max(dot(n, l0), 0.) * open0 + tintOf(1) * max(dot(n, l1), 0.) * open1) * .30 + base * .06;
		c += (tintOf(0) * ggx(n, view, l0, .42) * open0 + tintOf(1) * ggx(n, view, l1, .42)) * .035 * (1. - .7 * ink);
		c = mix(c * (1. - .5 * ring), over, seen * edge * .7);
		// The spindle: a polished pin with a round head, in a hole that is a little too large.
		if (d < .040) {
			vec3 pin = normalize(vec3(p.x * 26., 1., p.z * 26.));
			c = mix(c * .12, vec3(.8) * mirrored(reflect(rd, pin)) + .02, smoothstep(.032, .030, d));
		}
		return c;
	}
	// The groove: a fine V whose sides face in and out. Where grooves are finer than a point only their gloss remains.
	float pitch = 230., fine = smoothstep(.55, .16, across * pitch);
	float swing = wave(turned / TAU * 3.) * .5 + .35 * noise(vec2(turned * 60., floor(d * pitch)));
	float g = d * pitch + swing * .30 * fine, v = abs(fract(g) - .5) * 2.;
	float slope = (fract(g) < .5 ? 1. : -1.) * .62 * fine;
	// Between songs the groove runs wide and flat; so do its lead-in and the space before the label.
	float song = d * 4.3 + .22 + .16 * sin(d * 5.), gap = smoothstep(.487, .495, abs(fract(song) - .5));
	gap = max(gap, max(smoothstep(LABEL + .13, LABEL + .115, d), smoothstep(OUTER - .05, OUTER - .042, d)));
	float bead = smoothstep(OUTER - .030, OUTER - .008, d);
	slope *= 1. - gap;
	// Loud passages cut wider: rings of another gloss, coarse and fine, each octave only where it can be seen.
	float rings = .55 * noise(vec2(d * 26., floor(song) * 3.)) + .30 * mix(.5, noise(vec2(d * 90., 7.)), smoothstep(1.2, .5, across * 90.)) + .22 * mix(.5, noise(vec2(d * 240., 9.)), smoothstep(1.2, .5, across * 240.));
	float loud = (.35 + 1.25 * rings) * (floor(song) == floor(length(tip.xz) * 4.3 + .22 + .16 * sin(length(tip.xz) * 5.)) ? 1.15 : .92);
	vec3 n = normalize(vec3(0., 1., 0.) + out3 * (slope + 1.4 * bead)), c = vec3(0.);
	for (int i = 0; i < 2; i++) {
		vec3 l = i == 0 ? l0 : l1, h = normalize(l + view), tint = tintOf(i) * (i == 0 ? open0 : open1);
		// Each groove bends the streak a little its own way, which frays its edges as on a real record.
		float th = dot(h, along) + (rings - .53) * .035, tilt = dot(h, out3) / max(h.y, .05);
		float core = exp(-th * th * 1500.), wide = exp(-th * th * 130.), fan = exp(-sq(tilt - slope * .5) * mix(1.6, 5., fine));
		// Fine grooves part the light into its colors, just seen beside the streak.
		vec3 part = .84 + .32 * vec3(exp(-sq(th + .022) * 1500.), exp(-sq(th) * 1500.), exp(-sq(th - .022) * 1500.));
		c += tint * (core * 1.15 * part + wide * .075) * fan * loud * mix(.8, .42 + .58 * v, fine) * (1. - gap * .82);
		c += tint * exp(-th * th * 14.) * .007 * loud;
		c += tint * (gap * (1. - bead) * pow(max(h.y, 0.), 900.) * 2.5 + bead * core * pow(max(dot(n, h), 0.), 60.) * 1.5);
	}
	c += mix(room(reflect(rd, n)) * .8, over, seen) * edge * mix(1.6, .9, fine) + vec3(.0022, .0024, .0028);
	// Dust, turning with it: specks and a few threads, seen where the light is low along the vinyl.
	vec2 q = p.xz * rot(Turn);
	for (int k = 0; k < 2; k++) {
		float many = k == 0 ? 26. : 74.;
		vec2 at = q * many, cell = floor(at), o2 = hash2(cell + float(k) * 31.), w = fract(at) - .25 - .5 * o2;
		float on = step(k == 0 ? .968 : .984, hash(cell + 7. + float(k) * 50.)), size = (k == 0 ? .035 : .07) * (.5 + o2.x);
		w *= rot(o2.y * PI); w.x *= o2.x > .72 ? .16 : .8; w.y += o2.x > .72 ? .6 * w.x * w.x * 20. * size : 0.;
		c += on * smoothstep(size + across * many, size * .3, length(w)) * (tintOf(0) * open0 + tintOf(1) * .6) * .045;
	}
	return c;
}
// Brushed or hammered metal lying flat under the lamps.
vec3 deckTop(vec3 p, vec3 rd, float open_) {
	vec3 n = vec3(0., 1., 0.), v = -rd;
	float fine = noise(p.xz * vec2(9., 420.)) * .6 + noise(p.xz * vec2(30., 900.)) * .4;
	n = normalize(n + vec3((noise(p.xz * 40.) - .5) * .012, 0., (fine - .5) * .10));
	vec3 base = vec3(.040, .042, .048), c = base * .06;
	// Printed: the slider's scale and a line around the buttons.
	vec2 s = p.xz - vec2(2.14, -.88);
	float slot = smoothstep(.018, .012, max(abs(s.x), abs(s.y) - .56)), marks = step(abs(abs(s.x) - .15), .035) * smoothstep(.10, .06, abs(fract(s.y * 10.) - .5)) * step(abs(s.y), .56);
	base = mix(base, vec3(.6), marks * .8);
	for (int i = 0; i < 2; i++) {
		vec3 l = normalize((i == 0 ? lampOne : lampTwo) - p);
		c += tintOf(i) * (i == 0 ? open_ : .8) * (base * max(l.y, 0.) * .30 + (.08 + base) * min(ggx(n, v, l, .34), 6.) * .22);
	}
	vec3 r = reflect(rd, n);
	c += mirrored(r) * (.05 + .6 * pow(1. - max(dot(n, v), 0.), 5.));
	return mix(c, vec3(.0015), slot);
}
vec4 paint(vec2 frag) {
	vec2 u = centered(frag);
	setArm();
	vec3 ro, to; float zoom, take = mod(floor(Bt / 32.) + Sec, 4.), q = fract(Bt / 32.), focus, keen = 1.;
	vec3 along = vec3(way.x, 0., way.y);
	if (take < .5) { ro = tip + vec3(-.50 + .16 * q, .17 + .02 * sin(T * .2), -.52 + .06 * q); to = tip + vec3(.035, .062, .06); zoom = 1.9; focus = length(tip + vec3(0., .03, .02) - ro); }
	else if (take < 1.5) { ro = vec3(-1.35 + .7 * q, 1.62 - .12 * q, -3.05 + .1 * q); to = vec3(.26, -.02, .06); zoom = 1.75; focus = length(tip * .7 - ro); keen = .45; }
	else if (take < 2.5) { ro = vec3(-1.10 + .35 * q, .26 + .04 * q, -2.75); to = vec3(.22, -.02, -.55); zoom = 1.95; focus = length(vec3(-.25, -.1, -1.62) - ro); }
	else { ro = vec3(-.62 + .22 * q, .98 - .1 * q, -1.55); to = vec3(.14, .0, .06); zoom = 1.75; focus = length(vec3(0., 0., -.1) - ro); }
	vec3 on = to - ro; on.y = 0.; on = normalize(on);
	// Two lamps, placed for each shot so that their light runs along the grooves towards the eye.
	lampOne = to + on * 2.1 + vec3(on.z, 0., -on.x) * (-.75 + .25 * sin(T * .13)) + vec3(0., 1.25, 0.);
	lampTwo = to + on * 1.5 + vec3(on.z, 0., -on.x) * (1.9 + .3 * sin(T * .11)) + vec3(0., 1.35, 0.);
	ro.y += .003 * K;
	vec3 rd = lookAt(ro, to, u, zoom, .02 * sin(T * .15));
	// The flats and the platter's edge are met by reckoning, only what stands on them is searched for.
	float far = 1e4, t, kind = 0.; vec3 p;
	t = -ro.y / rd.y; p = ro + rd * t;
	if (t > 0. && dot(p.xz, p.xz) < OUTER * OUTER) { far = t; kind = 1.; }
	t = (-.035 - ro.y) / rd.y; p = ro + rd * t;
	if (kind < .5 && t > 0. && dot(p.xz, p.xz) < sq(RIM)) { far = t; kind = 2.; }
	// The rim leans outward: a cone, r = RIM + lean * (depth under its upper edge).
	const float LEAN = .34;
	vec3 o3 = vec3(ro.x, RIM - LEAN * (ro.y + .035), ro.z), d3 = vec3(rd.x, -LEAN * rd.y, rd.z);
	float qa = dot(d3.xz, d3.xz) - d3.y * d3.y, qb = dot(o3.xz, d3.xz) - o3.y * d3.y, qc = dot(o3.xz, o3.xz) - o3.y * o3.y, root = qb * qb - qa * qc;
	if (kind < .5 && root > 0.) {
		t = (-qb - sqrt(root)) / qa; p = ro + rd * t;
		if (t > 0. && p.y < -.035 && p.y > -.235) { far = t; kind = 3.; }
	}
	t = (DECK - ro.y) / rd.y; p = ro + rd * t;
	vec2 half_ = vec2(2.27, 2.06), side = abs(p.xz - vec2(.28, 0.)) - half_ + .03;
	if (kind < .5 && t > 0. && length(max(side, 0.)) < .03) { far = t; kind = 4.; }
	if (kind < .5) {
		// The front and the left side of the plinth, then the table.
		t = (-2.06 - ro.z) / rd.z; p = ro + rd * t;
		if (t > 0. && p.y < DECK && p.y > TABLE + .1 && abs(p.x - .28) < 2.27) { far = t; kind = 5.; }
		t = (-1.99 - ro.x) / rd.x; p = ro + rd * t;
		if (kind < .5 && t > 0. && p.y < DECK && p.y > TABLE + .1 && abs(p.z) < 2.06) { far = t; kind = 6.; }
		t = (TABLE - ro.y) / rd.y; p = ro + rd * t;
		if (kind < .5 && t > 0. && t < 14.) { far = t; kind = 7.; }
	}
	aim(ro, rd);
	float hit = -1., s = max(from_, .02), last = min(far, until_);
	for (int i = 0; i < 64; i++) {
		if (s > last) break;
		vec2 d = things(ro + rd * s);
		if (d.x < .0005 * (.4 + s)) { hit = d.y; break; }
		s += d.x * .92;
	}
	vec3 c;
	if (hit > 0.) { far = s; c = thing(ro + rd * s, rd, hit, s); }
	else if (kind < .5) { c = room(rd); far = 9.; }
	else {
		p = ro + rd * far;
		float d = length(p.xz);
		vec3 strobe = vec3(-1.50, -.10, -1.36);
		if (kind < 1.5) c = vinyl(p, rd, far, zoom);
		else if (kind < 2.5) {
			// The platter's own edge: turned metal, darker right beside the record.
			vec3 out3 = vec3(p.x, 0., p.z) / d, al = vec3(-out3.z, 0., out3.x);
			c = vec3(.004);
			for (int i = 0; i < 2; i++) {
				vec3 h = normalize(normalize((i == 0 ? lampOne : lampTwo) - p) - rd);
				c += tintOf(i) * (exp(-sq(dot(h, al)) * 260.) * .34 + .012) * (.7 + .6 * noise(vec2(d * 330., 3.)));
			}
			c *= smoothstep(OUTER - .01, OUTER + .06, d) * mix(1., 2., smoothstep(RIM - .012, RIM, d));
		} else if (kind < 3.5) {
			// Its leaning rim with four rows of dots, which the strobe lets stand still.
			float a = atan(p.z, p.x) + .02 * sin(T * .23), down = (-.035 - p.y) / .20;
			vec3 out3 = vec3(p.x, 0., p.z) / d, n = normalize(out3 + vec3(0., LEAN, 0.)), v = -rd;
			float row = floor(down * 4. - .001), many = row < .5 ? 180. : row < 1.5 ? 198. : row < 2.5 ? 210. : 168.;
			vec2 w = vec2((fract(a * many / TAU) - .5) * TAU * d / many, (fract(down * 4.) - .5) * .053);
			float r = row < .5 ? .0190 : .0140, px = 2. * far / (zoom * min(R.x, R.y));
			float dot_ = smoothstep(r + px, r - px, length(w)), clear_ = smoothstep(.42, .20, px * many / (TAU * d));
			dot_ = mix(.30, dot_, clear_);
			// Each dot is a small dome, polished; between them the metal is dark and dull.
			vec3 side3 = vec3(-out3.z, 0., out3.x), dome = normalize(n + (side3 * w.x + vec3(0., -w.y, 0.)) / r * .55 * clear_);
			vec3 m = normalize(mix(n, dome, dot_));
			vec3 base = mix(vec3(.022), vec3(.74), dot_), to_ = strobe - p;
			c = mirrored(reflect(rd, m)) * base * .7 + base * mix(ca, cb, .5) * .02;
			for (int i = 0; i < 2; i++) { vec3 l = normalize((i == 0 ? lampOne : lampTwo) - p); c += tintOf(i) * base * (max(dot(m, l), 0.) * .25 + ggx(m, v, l, .35) * .5); }
			c += base * mix(ca, vec3(1.), .15) * (1.1 + 1.6 * S) * .16 / (.03 + dot(to_, to_)) * max(dot(m, normalize(to_)), 0.);
			c += base * mix(ca, cb, smoothstep(-1.3, 1.3, p.x)) * (.10 + .10 * K);
			c *= smoothstep(1.02, .75, down) * .7 + .3;
		} else if (kind < 4.5) {
			float open_ = shadow(p + vec3(0., .004, 0.), lampOne);
			c = deckTop(p, rd, open_);
			// The platter stands over it and keeps the light away close by; the lamp house throws a red pool.
			vec3 l = normalize(lampOne - p); vec2 fallen = p.xz + l.xz / l.y * .16;
			c *= mix(.12, 1., smoothstep(0., .34, d - RIM - .05)) * mix(.45, 1., smoothstep(-.06, .10, length(fallen) - RIM));
			vec3 to_ = strobe - p;
			c += mix(ca, vec3(1.), .15) * .010 * (1.1 + 1.6 * S) / (.02 + dot(to_, to_));
			// Its rounded edge catches the light.
			c += (tintOf(0) + tintOf(1)) * .05 * smoothstep(.010, .027, length(max(side, 0.)));
			onBase = onSmall = true; onArm = false;
			c *= smoothstep(.0, .05, things(p + vec3(0., .05, 0.)).x) * .6 + .4;
		} else if (kind < 6.5) {
			vec3 n = kind < 5.5 ? vec3(0., 0., -1.) : vec3(-1., 0., 0.);
			float grain = noise(vec2(p.x + p.z, p.y * 1.) * vec2(3., 60.)) * .6 + noise(vec2(p.x + p.z, p.y) * vec2(12., 190.)) * .4;
			c = mix(vec3(.018), vec3(.075), grain) * (.10 + .5 * smoothstep(TABLE, DECK, p.y)) * (kind < 5.5 ? mix(ca, vec3(1.), .5) : mix(cb, vec3(1.), .5));
			c += mirrored(reflect(rd, n)) * .05 + (tintOf(0) + tintOf(1)) * .06 * smoothstep(DECK - .018, DECK - .004, p.y);
		} else {
			float grain = noise(vec2(p.x * 1.2 + noise(p.xz * .8) * 1.5, p.z * 14.)) * .6 + noise(p.xz * vec2(5., 60.)) * .4;
			vec2 off = max(abs(p.xz - vec2(.28, 0.)) - half_, 0.);
			vec3 wood = mix(vec3(.010), vec3(.055), grain) * (.5 + mix(ca, cb, .5));
			c = wood * (mix(ca, vec3(1.), .5) * exp(-sq(p.x + 2.2) * .12) + mix(cb, vec3(1.), .5) * exp(-sq(p.x - 3.) * .12)) * .55 * smoothstep(0., 1.1, length(off));
			c += room(reflect(rd, normalize(vec3((grain - .5) * .02, 1., 0.)))) * (.04 + .8 * pow(1. - max(-rd.y, 0.), 5.));
			c = mix(room(vec3(rd.x, .03, rd.z)), c, exp(-max(far - 5., 0.) * .25));
		}
	}
	// Dust in the lamps' light, some of it near the eye.
	for (int k = 0; k < 3; k++) {
		float deep = .55 + float(k) * .75, wide = 3.2 + float(k) * 1.8;
		vec2 at = (u + vec2(sin(T * .05 + float(k)), T * .012 + float(k))) * wide, cell = floor(at), h = hash2(cell + float(k) * 17.);
		float size = .10 * (.4 + h.y), on = step(.86, h.x) * step(deep, far);
		c += on * smoothstep(size, size * .6, length(fract(at) - .5 - .3 * (hash2(cell + 5.) - .5))) * mix(ca, cb, h.y) * .035 * (.4 + E) * (.5 + .5 * sin(T * .6 + h.y * 40.));
	}
	// Sparks on what is far out of focus would be spread as single grains: they are held down before the lens.
	float blurred = clamp((abs(far - focus) / far * 1.5 - .02) * keen, 0., 1.);
	if (hit > 0.) c /= 1. + max(luma(c) - .6, 0.) * smoothstep(.10, .45, blurred);
	return vec4(c, blurred);
}`,
	/** Prints the label, whenever another song comes on, and turns the record. */
	simulate(kit) {
		const { gl } = kit;
		const label = kit.texture(8, 8, "bytes");
		gl.bindTexture(gl.TEXTURE_2D, label);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
		const finer = gl.getExtension("EXT_texture_filter_anisotropic");
		if (finer) gl.texParameteri(gl.TEXTURE_2D, finer.TEXTURE_MAX_ANISOTROPY_EXT, 8);
		let printed = null;
		let turn = 0;
		return {
			targets: [],
			forget: () => gl.deleteTexture(label),
			pictures: () => ({ Label: label, Turn: turn }),
			step({ song, T: time }) {
				// 33 1/3 turns a minute, kept small however long the evening is.
				turn = ((time / 1.8) % 1) * 2 * Math.PI;
				if (printed === song) return;
				printed = song;
				gl.bindTexture(gl.TEXTURE_2D, label);
				gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, drawRecordLabel(song));
				gl.generateMipmap(gl.TEXTURE_2D);
			},
		};
	},
};

/** A record's label, 1024 points wide: its ink in red. The paper takes the palette's color. */
function drawRecordLabel(text) {
	const size = 1024;
	const middle = size / 2;
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = size;
	const pen = canvas.getContext("2d");
	const font = (weight, height) =>
		`${weight} ${height}px "Hiragino Sans","SF Pro Display",-apple-system,"Noto Sans JP",sans-serif`;
	pen.fillStyle = "#000";
	pen.fillRect(0, 0, size, size);
	const [title, artist] = text.split("\n");
	pen.textAlign = "center";
	pen.fillStyle = "#f00";
	pen.strokeStyle = "#f00";
	const fitted = (words, weight, height, room, y) => {
		let now = height;
		for (; now > 18; now *= 0.94) {
			pen.font = font(weight, now);
			if (pen.measureText(words).width <= room) break;
		}
		pen.fillText(words, middle, y, room);
	};
	pen.lineWidth = 5;
	pen.beginPath();
	pen.arc(middle, middle, 486, 0, 7);
	pen.stroke();
	pen.lineWidth = 2;
	pen.beginPath();
	pen.arc(middle, middle, 474, 0, 7);
	pen.stroke();
	fitted("101", 900, 210, 520, 330);
	fitted("S T U D I O", 700, 44, 480, 392);
	pen.fillRect(120, 424, 250, 4);
	pen.fillRect(654, 424, 250, 4);
	pen.textAlign = "center";
	pen.font = font(700, 40);
	pen.fillText("SIDE A", 236, 500);
	pen.fillText("33⅓", 788, 500);
	pen.font = font(500, 27);
	pen.fillText("STEREO", 236, 540);
	pen.fillText("RPM", 788, 540);
	fitted(title || "Dub Plate", 800, 92, 780, 708);
	if (artist) fitted(artist, 500, 50, 640, 780);
	pen.fillRect(312, 822, 400, 3);
	fitted("LONG PLAYING", 600, 26, 360, 866);
	return canvas;
}
