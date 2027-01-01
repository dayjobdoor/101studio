// A kaleidoscope as they are built: three mirrors in a tube, and at its end a tray of leaded and loose cut glass with a
// lamp behind it, that turns a step with the beat and tumbles with the drums. The tray is drawn once a frame, finely, and
// the mirrors only look it up: so there is time for thick glass that bends what lies behind it.

const KALEIDO_LIB = `
#define SIDE 1.46     // of the triangle between the mirrors, whose first corner is the picture's middle
#define EDGE .035     // the tray is drawn a little beyond them
const vec2 SPAN = vec2(SIDE + 2. * EDGE, SIDE * .8660254 + 2. * EDGE);
`;

const SCENE_KALEIDOSCOPE = {
	id: "kaleido",
	name: "万華鏡",
	note: "三枚の鏡に映る色ガラス。拍で回り、太鼓で転がる",
	steady: 0.6,
	light: 1.0,
	glow: 0.9,
	inputs: "uniform sampler2D Tray;",
	parts: {
		tray: `${SCENE_SHADER_LIB}${KALEIDO_LIB}
float Beat, Tumble;
// Nearest piece of a jittered grid: how far to its edge, and its number.
vec3 shard(vec2 p, float layer, out vec2 to) {
	vec2 i = floor(p), f = fract(p), id = vec2(0.), all[9];
	float d = 9.; to = vec2(0.);
	for (int k = 0; k < 9; k++) {
		vec2 g = vec2(k % 3 - 1, k / 3 - 1), h = cell2(i + g + layer * 37. + 64.);
		vec2 o = g + .5 + .36 * sin(T * (.10 + .16 * h.x) + TAU * h + Tumble * h.y) - f;
		all[k] = o;
		float l = dot(o, o);
		if (l < d) { d = l; to = o; id = i + g; }
	}
	float edge = 9.;
	for (int k = 0; k < 9; k++) { vec2 w = all[k] - to; float l = dot(w, w); if (l > 1e-4) edge = min(edge, dot(.5 * (all[k] + to), w) / sqrt(l)); }
	return vec3(edge, id);
}
// A petal from the middle outwards along \`way\`, between two circles: how far inside it p is.
float petal(vec2 p, vec2 way, float from, float to, float wide) {
	float half_ = (to - from) * .5; vec2 q = vec2(dot(p, way) - from - half_, abs(p.x * way.y - p.y * way.x));
	float bow = (half_ * half_ - wide * wide) / (2. * wide);
	return bow + wide - length(q + vec2(0., bow));
}
// Glass takes light away, so a color is as bright as it can be here and gets its depth from its thickness. No glass is
// quite pure, and in a gray palette it is smoke, darker or lighter.
float strong(vec3 c) { return 1. - min(c.r, min(c.g, c.b)) / max(max(c.r, max(c.g, c.b)), .02); }
float hue() { return smoothstep(.35, .8, max(strong(ca), max(strong(cb), strong(cc)))); }
vec3 glassColor(float t) {
	vec3 c = pal(t); float most = max(max(c.r, c.g), max(c.b, .05));
	return mix(vec3(.30 + .62 * sqrt(most)), mix(c / most, vec3(1.), .07), hue());
}
// The lamp behind the tray: an opal pane with a bulb that wanders, bars of its housing, and a sheen that crosses it.
vec3 lamp(vec2 p) {
	vec2 bulb = vec2(.42 + .40 * sin(T * .23), .34 + .26 * cos(T * .31));
	float d = length(p - bulb), way = dot(p, vec2(.8, .6));
	float light = .06 + 2.1 * exp(-d * d * 7.) + .75 * exp(-dot(p, p) * 5.);
	light *= .72 + .56 * noise(p * 3.1 + vec2(T * .06, 3.)) ;
	light += (.35 + .9 * K) * exp(-sq((way - fract(Bt * .5) * 2.5 + .6) * 5.));
	return light * mix(vec3(1., .95, .87), glassColor(T * .02 + Sec * .33), .16);
}
// Loose pieces between the lamp and the leaded pane: seen through it, bent.
vec3 behind(vec2 p) {
	vec2 to, q = p * rot(-Beat * .11 + .8) * 3.1 + vec2(.31 * sin(T * .11), .27 * cos(T * .09));
	vec3 s = shard(q, 2., to); float h = cell2(s.yz + 90.).x;
	vec3 c = mix(glassColor(h * 1.3 + Sec * .33), vec3(1.), .55 + .4 * step(.4, h));
	// Their ground edges are dark on one side and gather light on the other.
	float rim = smoothstep(.10, .0, s.x);
	return lamp(p + to * .05) * pow(c, vec3(1.1)) * (1. - .5 * smoothstep(.0, 1., rim) + .35 * smoothstep(.10, .0, abs(s.x - .16)) * h);
}
// A cut stone: flat faces around a table, each bending the light its own way. Answers the lean of the face at p.
vec2 cut(vec2 p, float size, float n, float turn, out float seam) {
	float r = length(p) / size, a = atan(p.y, p.x) + turn, step_ = TAU / n, b = mod(a, step_) - step_ * .5;
	float table = r * cos(b) / cos(step_ * .5), c = mod(a + step_ * .5, step_) - step_ * .5, star = r * cos(c) / cos(step_ * .5);
	float face = a - b, lean = .9;
	seam = min(abs(table - .46), abs(b) * r);
	if (table < .46) { seam = .46 - table; return vec2(0.); }
	if (star > .80) { face = a - c; lean = 1.5; seam = min(star - .80, abs(abs(c) - step_ * .5) * r); } else seam = min(min(table - .46, .80 - star), abs(abs(b) - step_ * .5) * r);
	return vec2(cos(face - turn), sin(face - turn)) * lean;
}
void main() {
	vec2 p = gl_FragCoord.xy / R * SPAN - EDGE; float px = SPAN.x / R.x;
	Beat = floor(Bt) + smoothstep(0., .45, fract(Bt));
	// A snare sets the pieces rolling; they come to rest as its light goes.
	Tumble = (Hits.y - min(S, 1.)) * .9;
	vec2 one = vec2(SIDE, 0.), two = vec2(SIDE * .5, SIDE * .8660254);
	float r0 = length(p), r1 = length(p - one), r2 = length(p - two), swell = .03 * B + .02 * K;

	// Which pane this is: how far it is to the lead around it, its color, and how the glass leans here.
	const float HEART = .165, SECOND = .150, THIRD = .120, ROUND = .054;
	float a0 = atan(p.y, p.x), rose = .585 + swell, band = rose + .115, rim = band + .085;
	float d, h = 0., kind = 0., seam = 1., came = .0100; vec2 lean = vec2(0.); vec3 tint = vec3(1.); float dense = 1.;
	// Twelve lancets stand around the heart, a small stone between the tips of each two.
	float axis = (floor(a0 / (TAU / 12.) + .5)) * TAU / 12., gap = (floor(a0 / (TAU / 12.)) + .5) * TAU / 12.;
	float even = step(.5, abs(mod(floor(a0 / (TAU / 12.) + .5), 2.)));
	float lancet = petal(p, vec2(cos(axis), sin(axis)), HEART - .035, rose - .05 * even, .084 + .2 * swell);
	vec2 pearl = p - vec2(cos(gap), sin(gap)) * (rose + .010); float round_ = ROUND - length(pearl);
	if (r0 < HEART) { d = HEART - r0; lean = cut(p, HEART, 12., Beat * .2618, seam); tint = mix(glassColor(.02 + Sec * .33), vec3(1.), .30); kind = 1.; came = .014; h = .15; dense = .75; }
	else if (r1 < SECOND) { d = SECOND - r1; lean = cut(p - one, SECOND, 6., -Beat * .2618, seam); tint = glassColor(.36 + Sec * .33); kind = 1.; came = .012; h = .45; dense = .8; }
	else if (r2 < THIRD) { d = THIRD - r2; lean = cut(p - two, THIRD, 9., Beat * .1745, seam); tint = glassColor(.70 + Sec * .33); kind = 1.; came = .012; h = .7; dense = .8; }
	else if (round_ > 0.) { d = round_; lean = pearl / ROUND * .9; tint = glassColor(.36 + Sec * .33); kind = 1.; h = .55; dense = .9; }
	else if (r0 < rose + .015 && lancet > 0.) {
		// Each lancet is of two halves, ground to a ridge, darker towards the heart.
		float ridge = abs(p.x * sin(axis) - p.y * cos(axis)); d = min(min(min(lancet, r0 - HEART), ridge + .0055), r0 * sin(TAU / 24. - abs(a0 - axis)));
		tint = glassColor((even > .5 ? .36 : .02) + Sec * .33); h = even > .5 ? .5 : .2; dense = .75 + 1.5 * smoothstep(.55, .18, r0); kind = 2.;
		lean = vec2(-sin(axis), cos(axis)) * sign(p.y * cos(axis) - p.x * sin(axis)) * .8;
	}
	else if (r0 < band) { d = min(min(-lancet, -round_), min(r0 - HEART, band - r0)); tint = mix(glassColor(.72 + Sec * .33), glassColor(.36 + Sec * .33), .35); h = .8; dense = 4.2; kind = 4.; }
	else if (r0 < rim) {
		// A band of square stones, every third one clear.
		float at = a0 / TAU * 48., i = floor(at); d = min(min(r0 - band, rim - r0), (.5 - abs(fract(at) - .5)) * TAU / 48. * r0);
		float which = mod(min(i, 7. - i) + 8., 4.); tint = which < 1. ? vec3(1., .97, .92) : glassColor((which < 2. ? .02 : .36) + Sec * .33); h = .25 + .2 * which; dense = which < 1. ? .4 : 1.2; kind = 3.;
		lean = vec2(cos(a0), sin(a0)) * (r0 - band - .042) * 12.;
	}
	else if (r1 < .29 || r2 < .24) {
		// Small stones set around the two others.
		bool first = r1 < .29; vec2 q = first ? p - one : p - two; float r = length(q), in_ = first ? SECOND : THIRD, out_ = first ? .29 : .24, n = first ? 12. : 9.;
		float a = atan(q.y, q.x) / TAU * n + .5, b = abs(fract(a) - .5);
		d = min(min(r - in_, out_ - r), (.5 - b) * TAU / n * r); h = .3 + .4 * mod(floor(a) + n * 2., 2.); tint = glassColor((first ? .70 : .05) + .33 * step(.5, h) + Sec * .33); kind = 3.; dense = 1.3;
	} else {
		vec2 to; vec3 s = shard(p * rot(Beat * .09) * 4.4 + vec2(.31 * sin(T * .07), .27 * cos(T * .06)), 0., to);
		d = min(min(s.x / 4.4, r0 - rim), min(r1 - .29, r2 - .24));
		vec2 k = cell2(s.yz + 9.); h = k.x;
		tint = k.y > .80 ? mix(glassColor(floor(h * 3.) / 3. + .33 + Sec * .33), vec3(1.), .42) : glassColor(floor(h * 3.) / 3. + .06 * k.y + Sec * .33);
		dense = k.y > .80 ? .7 : .55 + 1.7 * k.y; kind = 4. + floor(h * 3.99);
		lean = (k - .5) * .7;
	}
	vec2 slope = vec2(dFdx(d), dFdy(d)) / px; slope /= max(length(slope), 1.);

	// The surface: ground down towards the lead, and never quite flat between.
	float ground = 1. - smoothstep(came, came + (kind == 1. ? .012 : .026), d);
	vec2 w = p * 9. + h * 40.;
	vec2 rough = vec2(noise(w + vec2(.3, 0.)) - noise(w - vec2(.3, 0.)), noise(w + vec2(0., .3)) - noise(w - vec2(0., .3))) * .9;
	if (kind == 5.) {
		// Hammered: round dents side by side, each a lens.
		vec2 g = p * 44., i = floor(g), dent = vec2(0.); float near = 9.;
		for (int k = 0; k < 9; k++) { vec2 e = vec2(k % 3 - 1, k / 3 - 1), o = e + .2 + .6 * cell2(i + e + 77.) - fract(g); float l = dot(o, o); if (l < near) { near = l; dent = o; } }
		rough += dent * .85 * smoothstep(.75, .3, sqrt(near));
	}
	if (kind == 6.) rough += vec2(.8, .6) * sin(dot(p, vec2(.8, .6)) * 150.) * .13;   // drawn in ribs
	if (kind == 1.) rough *= .15;
	vec2 n = lean * (kind == 1. ? .55 : .35) + rough - slope * ground * 1.1;

	// Bubbles in the glass: each a small lens, dark at its edge.
	float bubble = 0., spark = 0.;
	if (kind != 1.) for (int k = 0; k < 2; k++) {
		vec2 g = p * (k == 0 ? 19. : 41.) + h * 17., i = floor(g), a = cell2(i + 150. + float(k) * 31.), o = fract(g) - .3 - .4 * cell2(i + 201.);
		float size = .05 + .15 * a.y * a.y, x = length(o * vec2(1., .82)) / size;
		if (a.x < .80 || x > 1.3) continue;
		n += o / size * .9 * smoothstep(1.05, .8, x); bubble = max(bubble, smoothstep(.55, .95, x) * smoothstep(1.2, 1.0, x));
		spark += smoothstep(.35, .0, length(o / size - vec2(-.35, .45)));
	}

	// Light on its way: bent by the front, through the loose pieces, from the lamp. Each color bends by its own measure.
	float loud = spec(.05 + h * .8); loud *= loud * loud;
	vec2 bend = n * (kind == 1. ? .42 : .10);
	vec3 far = behind(p + bend);
	if (kind == 1.) { float apart = .15 * hue(); far = vec3(behind(p + bend * (1. - apart)).r, far.g, behind(p + bend * (1. + apart)).b); }
	float deep = dense * (1. + .25 * ground) * (.60 + .95 * noise(p * vec2(4., 17.) * rot(h * 6.) + h * 9.));
	vec3 through = pow(max(tint * .97 + .02, .012), vec3(deep * 1.55));
	through *= exp(-.34 * deep);
	vec3 c = far * through * (1. + 2.2 * loud) * (1.5 + 1.2 * E);
	if (kind == 6.) c *= .82 + .36 * smoothstep(-.6, .8, cos(dot(p, vec2(.8, .6)) * 150.));
	c *= 1. - .75 * bubble; c += tint * spark * .5;
	// Light that runs inside the pane comes out at its ground edge.
	float side = dot(slope, normalize(vec2(.55 - p.x, .45 - p.y) + 1e-3));
	c *= mix(1., .30 + 1.5 * max(0., side), ground);
	c += tint * ground * smoothstep(.1, 1., side) * (.03 + .35 * loud + .12 * K);
	c *= .35 + .65 * smoothstep(came - .003, came + .014, d);
	// Of the faces of a cut stone some send the lamp's light to the eye, others the dark of the tube.
	if (kind == 1.) c *= (.22 + 1.3 * sq(.5 + .5 * dot(normalize(n + 1e-4), vec2(sin(T * .4 + h * 9.), cos(T * .4 + h * 9.))))) * (.7 + .3 * smoothstep(.0, .02, seam)) + .35 * smoothstep(.3, .0, length(n)) + .5 * K;

	// The front: a small light in the tube, seen in every face that leans the right way. A hi-hat lets it flash.
	vec3 v = normalize(vec3(n * .8, 1.)); vec2 at = vec2(sin(T * .37 + h * 5.), cos(T * .29 + h * 3.)) * .35;
	float glint = pow(max(dot(v, normalize(vec3(at + vec2(-.25, .35), 1.))), 0.), 220.);
	c += (vec3(.8) + tint * .3) * glint * (.10 + 1.5 * C * step(.4, h)) * (kind == 1. ? 1.6 : .5);

	// The lead: a rounded bar, dull and scratched, with a little light along its top; solder where bars meet.
	float t = clamp(d / came, 0., 1.), cover = smoothstep(came + px, came - px, d);
	vec3 m = normalize(vec3(-slope * (t * 1.5), 1.05 - t * .8));
	float worn = .6 + .8 * noise(p * 70.) * noise(p * 31. + 4.);
	vec3 lead = vec3(.008, .0085, .010) * (.5 + worn) + vec3(.40, .42, .46) * worn * pow(max(dot(m, normalize(vec3(-.45, .60, .75))), 0.), 10.) * .60;
	lead += far * tint * .10 * smoothstep(.35, 1., t) + mix(tint, vec3(1.), .5) * pow(max(dot(m, normalize(vec3(at, .8))), 0.), 40.) * (.10 + .5 * C);
	o = vec4(mix(c, lead, cover), 1.);
}`,
	},
	simulate() {
		const holder = {};
		return {
			get targets() {
				return [holder.tray];
			},
			/** The tray, half as fine again as the picture: then no edge in it is jagged. */
			step(inputs) {
				const fine = (inputs.R[0] < inputs.R[1] ? inputs.R[0] / 0.82 : inputs.R[1]) * 0.5 * 1.5;
				const width = clamp(Math.round(fine * 1.53), 64, 4096);
				const height = clamp(Math.round(fine * 1.3344), 64, 4096);
				const tray = sized(holder, "tray", width, height);
				visualState.kit.pass("kaleido:tray", tray, { ...inputs, R: [width, height] });
			},
			pictures: () => ({ Tray: holder.tray }),
		};
	},
	paint: `${KALEIDO_LIB}
// Folds the plane into the triangle between three mirrors; answers how often it was mirrored.
float fold(inout vec2 p) {
	const vec2 LEFT = vec2(-.8660254, .5), FAR = vec2(.8660254, .5);
	float n = 0.;
	for (int i = 0; i < 12; i++) {
		vec2 before = p; float d;
		if (p.y < 0.) { p.y = -p.y; n++; }
		d = dot(p, LEFT); if (d > 0.) { p -= 2. * d * LEFT; n++; }
		d = dot(p, FAR) - SIDE * .8660254; if (d > 0.) { p -= 2. * d * FAR; n++; }
		if (before == p) break;
	}
	return n;
}
vec4 paint(vec2 frag) {
	vec2 u = centered(frag);
	float r = length(u);
	// Seen down the tube: the farther mirrors lean back.
	vec2 p = u * (1.0 - .05 * B - .02 * K) * (1. + .09 * r * r);
	// It turns a step with each beat, as a hand would turn it.
	p *= rot(mod(T * .02, TAU) + (mod(floor(Bt), 96.) + smoothstep(0., .45, fract(Bt))) * TAU / 96.);
	float bounces = fold(p);
	vec3 c = texture(Tray, (p + EDGE) / SPAN).rgb;
	// Where two mirrors meet a hair of dark stays, with silver beside it.
	float seam = min(p.y, min(-dot(p, vec2(-.8660254, .5)), SIDE * .8660254 - dot(p, vec2(.8660254, .5)))), first = smoothstep(.35, .8, r);
	c *= 1. - .55 * first * smoothstep(.0045, .0, seam); c += vec3(.5) * c * first * smoothstep(.004, 0., abs(seam - .007)) * .4;
	// The light is in the middle, and each beat it runs outwards through the mirrors.
	float beat = exp(-sq((r - fract(Bt) * 2.6) * 3.)) * K;
	c = pow(c, vec3(1.18)) * (.035 + 1.15 * exp(-r * r * 1.35) + .8 * beat * exp(-r * .8));
	// Each mirror loses a little light, and silver tints it.
	c *= pow(vec3(.90, .92, .895), vec3(bounces));
	return vec4(c * 1.5, 1.);
}`,
};
