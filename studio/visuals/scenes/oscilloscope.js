// The sound itself on the tube of an oscilloscope, filmed close. The beam goes around a figure whose shape is the song's
// low levels (circles rolling on circles, as a mirrored wave draws them) and whose fringe is the wave that sounds now, the
// same piece in every lobe. It is brighter the slower the beam moves, and the phosphor glows on: first pale, then deep, as
// that of a radar tube.

const SCENE_OSCILLOSCOPE = {
	id: "scope",
	name: "オシロスコープ",
	note: "音の波そのものが描く、光の輪",
	light: 1.0,
	glow: 1.7,
	lens: 0.005,
	parts: {
		beam: [
			`${SCENE_SHADER_LIB}
in vec2 at; in float len; in vec4 power; in float wide;
// Energy a moving spot leaves at a point: a Gaussian along the way between two points.
float erf_(float x) { float s = sign(x); x = abs(x); x = 1. + (.278393 + (.230389 + .078108 * x * x) * x) * x; x *= x; return s - s / (x * x); }
void main() {
	float y = at.y / wide, a = erf_(at.x / wide * .7071) - erf_((at.x - len) / wide * .7071);
	o = power * exp(-y * y * .5) * a * .5;
}`,
			`${SCENE_SHADER_LIB.replace("out vec4 o;", "")}
out vec2 at; out float len; out vec4 power; out float wide;
uniform float Points, Trace, Turn, Tilt;
uniform vec4 Folds; uniform float Fold5; // how much there is of each of the five figures
uniform vec4 Shape;      // the figure's size, its two rolling circles, its wave
// The wave without its highest tones (reach: how many samples are averaged), and what that left out.
float low(float x, float reach) { float s = 0.; for (int k = -4; k <= 4; k++) s += texture(W, vec2(x + float(k) * reach / 1024., .5)).r * (5. - abs(float(k))); return s / 25.; }
// The numbers of lobes: none can be divided by three, so each figure closes after three times around and not before.
const float LOBES[5] = float[5](8., 7., 11., 5., 10.);
vec3 point(float i) {
	float a = 3. * TAU * i / Points; vec2 p = vec2(cos(a), sin(a)) * Shape.x; float swell = 0., fringe = 0., z = 0.;
	for (int k = 0; k < 5; k++) {
		float b = a * LOBES[k] / 3., part = k < 4 ? Folds[k] : Fold5;
		if (part < .002) continue;
		// Circles that roll on the first one, back and forwards: together they give it its lobes.
		p += part * Shape.y * vec2(cos(a - b + Turn), sin(a - b + Turn));
		float twist = Turn + 1.2 * sin(T * .11);
		p += part * Shape.z * vec2(cos(a + b - twist), sin(a + b - twist));
		// There and back again within a lobe: so the wave closes, and each lobe is its own mirror image.
		float along = .5 - .5 * cos(b - Turn), x = .06 + along * .42 + Trace * .012, deep = low(x, 9.), near = .08 + along * .19 + Trace * .012;
		swell += part * deep; fringe += part * (low(near, 2.4) - low(near, 9.));
		z += part * sin(b);
	}
	// The wave pulls the line in and out: most at the tips, not at all in the middle, where it would only tangle.
	p *= 1. + swell * Shape.w + fringe * (.22 + .34 * H + .25 * S);
	// Turned in space a little, so that it has a front and a back.
	vec3 q = vec3(p, z * .07);
	q.xy *= rot(Tilt); q.yz *= rot(.30 * sin(T * .13)); q.xz *= rot(.38 * sin(T * .09 + 1.));
	return vec3(q.xy * (2.8 / (2.8 + q.z)), q.z);
}
void main() {
	float i = float(gl_InstanceID);
	vec3 a3 = point(i), b3 = point(i + 1.); vec2 a = a3.xy, b = b3.xy, d = b - a; float l = length(d);
	vec2 along = l > 1e-5 ? d / l : vec2(1., 0.), side = vec2(-along.y, along.x);
	// The spot is a hair wider where it is bright.
	wide = max(.0036 + .0014 * K, 1.25 / R.y) * (Trace < .5 ? 1. : .85);
	float reach = wide * 3.2, x = float(gl_VertexID / 2), y = float(gl_VertexID % 2) * 2. - 1.;
	vec2 p = mix(a - along * reach, b + along * reach, x) + side * y * reach;
	at = vec2(mix(-reach, l + reach, x), y * reach); len = l;
	// As much light a moment, whatever way the beam goes in it: slow parts are bright.
	float light = min(.0042 / max(l, .0004), 2.6) * (.55 + .45 * smoothstep(.25, -.25, a3.z));
	float loud = .30 + .75 * E + .8 * K;
	power = Trace < .5 ? vec4(light * loud, light * .16, 0., 0.) : vec4(0., light * .05, light * loud * .42, 0.);
	gl_Position = vec4(R.x < R.y ? p * vec2(1., R.x / R.y) / .82 : p * vec2(R.y / R.x, 1.), 0., 1.);
}`,
		],
		// Four lights in one picture: the first trace, the slow glow behind it, the second trace, its own slow glow.
		phosphor: `${SCENE_SHADER_LIB}
uniform sampler2D Old; uniform vec4 Keep;
void main() {
	vec2 q = gl_FragCoord.xy / R, e = R.y / 1100. / R;
	// It spreads a little as it fades.
	vec4 c = texture(Old, q) * .76 + (texture(Old, q + e * vec2(1.3, 0.)) + texture(Old, q - e * vec2(1.3, 0.)) + texture(Old, q + e * vec2(0., 1.3)) + texture(Old, q - e * vec2(0., 1.3))) * .06;
	o = max(c * Keep - vec4(.0004, .00012, .0004, .0004), 0.);
}`,
		glass: `${SCENE_SHADER_LIB}
uniform sampler2D Old;
float box(vec2 p, vec2 half_, float round_) { vec2 d = abs(p) - half_ + round_; return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - round_; }
// The figure on the screen at p: every light with its color.
vec3 traces(vec2 q) {
	vec4 c = texture(Old, q);
	vec3 first = mix(cb, vec3(luma(cb) + .25), .30), slow = mix(ca, cb, .12), second = mix(cc, vec3(luma(cc) + .2), .25);
	// Strong light turns pale: the middle of the line is hotter than its edge.
	return first * c.r * (1. + c.r * .25) + vec3(.55) * c.r * c.r * .35 + slow * c.g + second * c.b * 1.1;
}
float line(float x, float wide) { return smoothstep(wide * 1.6, wide * .35, abs(x)); }
// A knob of turned metal seen from above, on its printed scale; \`turned\` is where its mark points. In a: how much it covers.
vec4 knob(vec2 p, float size, float turned, float falls, vec3 glowing, float px) {
	float r = length(p) / size, a = atan(p.x, p.y), soft = px / size * 1.5;
	const vec2 KEY = vec2(-.62, .78);
	vec2 way = p / max(length(p), 1e-4);
	float lit = dot(way, KEY), warm_ = max(0., -way.x);
	// The scale: eleven strokes over three quarters of the way round.
	float at = clamp(floor(a / .47 + .5), -5., 5.) * .47, stroke = smoothstep(.030, .012, abs(a - at) * r) * step(abs(r - 1.42), .09);
	vec4 c = vec4(vec3(.16) * falls * stroke + glowing * stroke * .3, stroke * .8);
	// Its shadow on the plate, long to the side the window is not on.
	float shade_ = smoothstep(1.25, .75, length(p / size + KEY * .34)) * .85;
	c = mix(c, vec4(0., 0., 0., shade_), shade_ * step(1., r));
	// The knurled side, then the bevel, then the cap, turned on a lathe: its light stands in two fans.
	float ribs = .55 + .45 * sin((a - turned) * 34.);
	vec3 side = vec3(.018) * (.3 + ribs) * (.4 + 1.6 * max(0., lit)) * falls * 2. + glowing * warm_ * (.05 + .25 * ribs);
	float fan = pow(abs(dot(way, normalize(vec2(.35, .94)))), 14.) + .5 * pow(abs(dot(way, normalize(vec2(-.9, .3)))), 22.);
	float rings = .75 + .5 * noise(vec2(r * 140., 7.)) * noise(vec2(r * 47., 1.));
	vec3 cap = vec3(.095, .098, .105) * (.18 + 1.1 * fan) * rings * falls * 1.7 + glowing * (.05 + .18 * fan);
	vec3 bevel = vec3(.20) * pow(max(0., lit), 3.) * falls + vec3(.012) + glowing * warm_ * .5;
	vec3 body = mix(cap, bevel, smoothstep(.70 - soft, .70 + soft, r)); body = mix(body, side, smoothstep(.76 - soft, .76 + soft, r));
	vec2 mark = p * rot(-turned) / size;
	body = mix(body, vec3(.42, .40, .36) * (.25 + falls * .8), smoothstep(.045 + soft, .045 - soft, abs(mark.x)) * smoothstep(.25, .28, mark.y) * smoothstep(.98, .95, mark.y));
	return mix(c, vec4(body, 1.), smoothstep(1. + soft, 1. - soft, r));
}
// The room, as the glass shows it: a tall window with bars on the left, a strip of light above, and little else.
float room(vec3 d) {
	vec2 w = d.xy / max(-d.z, .15) - vec2(-1.55, 1.05); w.x += w.y * .10;
	float soft = .035, pane = smoothstep(soft, -soft, box(w, vec2(.34, .62), .03));
	pane *= smoothstep(.012, .035, abs(w.x)) * smoothstep(.012, .035, abs(abs(w.y) - .20));
	pane *= .55 + .45 * smoothstep(-.7, .7, w.y + w.x * .3);
	vec2 s = d.xy / max(-d.z, .15) - vec2(1.5, 1.72);
	return pane + .45 * smoothstep(.10, -.05, box(s, vec2(.75, .05), .04));
}
void main() {
	// The camera stands a little to the side, close, and drifts: one edge of the tube is nearer than the other.
	vec2 seen = centered(gl_FragCoord.xy), lean = vec2(.085 + .035 * sin(T * .061), -.055 + .03 * sin(T * .047 + 2.));
	float away = 1. + dot(seen, lean);
	vec2 u = (seen * (.95 - .012 * K) + vec2(.075, -.035) + .02 * vec2(sin(T * .053), cos(T * .041))) / away, size = vec2(max(R.x / R.y, 1.), max(R.y / R.x, 1.)) * (R.x < R.y ? .82 : 1.);
	// Ten squares by eight, as the tubes were; beside it (below it, in a tall picture) there is room for the knobs.
	bool tall = R.x < R.y; vec2 tube = tall ? vec2(.84, 1.02) : vec2(1.24, .98), set = tall ? vec2(0., .22) : vec2(-.17, 0.);
	// The tube bulges: its picture and its grid with it.
	u -= set;
	vec2 e = u / tube;
	float bulge = .035 * dot(u, u);
	vec2 b = u * (1. + bulge), p = .5 + .5 * b / size;
	float face = box(b, tube, .26);
	float px = 1. / R.y;
	vec3 n = normalize(vec3(u * .34 + e * e * e * .30, 1.));
	vec3 c = vec3(0.);
	// The phosphor: a pale powder, uneven when seen close. It carries the light, and light that strays in the glass.
	float powder = .90 + .20 * noise(b * 210.) * noise(b * 97. + 9.);
	vec3 lines = traces(clamp(p, 0., 1.));
	c += lines * powder;
	// The beam shines through to the back of the glass and comes again, wider and fainter.
	vec3 stray = vec3(0.);
	for (int k = 0; k < 6; k++) { float a = float(k) * 1.0472 + .3; stray += traces(clamp(p + vec2(cos(a), sin(a)) * .022 / size, 0., 1.)); }
	c += stray / 6. * .10;
	vec3 body = mix(ca, cb, .35); body = mix(body, vec3(luma(body)), .35);
	c += body * (.016 + .020 * E + .016 * K) * exp(-dot(u, u) * .7) * powder + mix(cb, vec3(.3), .5) * .0030;
	// The graticule is cut into the front of the glass and lit from its edge.
	vec2 g = b / .2, to = (fract(g - .5) - .5) * .2, tick = (fract(g * 5. - .5) - .5) * .04;
	float wide = max(.0011, px * 1.15);
	float grid = max(line(to.x, wide), line(to.y, wide)) * .50;
	float axis = max(line(b.x, wide * 1.3), line(b.y, wide * 1.3));
	float ticks = max(line(tick.x, wide) * step(abs(b.y), .020 + .012 * step(abs(fract(g.x + .5) - .5), .1)), line(tick.y, wide) * step(abs(b.x), .020 + .012 * step(abs(fract(g.y + .5) - .5), .1)));
	float dots = max(line(tick.x, wide) * line(abs(b.y) - .6, wide), 0.);
	grid = max(grid, max(axis * .8, max(ticks, dots))) * smoothstep(.0, -.03, max(abs(b.x) - 1., abs(b.y) - .8 - (tall ? .2 : 0.)) - .012);
	float edgeLight = .35 + .9 * smoothstep(.2, 1.1, abs(e.y)) + .25 * smoothstep(.5, 1., abs(e.x));
	c += mix(cc, vec3(.55), .45) * grid * (.095 + .03 * E + .08 * S) * edgeLight + lines * grid * .25;
	// Dust and fine scratches on the glass, seen where light falls on them.
	vec2 cell = floor(b * 60.), h = cell2(cell + 64.); vec2 off = (fract(b * 60.) - .2 - .6 * cell2(cell + 97.)) / 60.;
	float speck = step(.90, h.x) * smoothstep(.0022 * (.4 + h.y), 0., length(off * rot(h.y * 6.) * vec2(1., .3 + .7 * h.x)));
	// What the glass throws back: more, the more it turns away.
	vec3 ray = normalize(vec3(u * .30, -1.)), back = reflect(ray, n);
	back = vec3(back.xy * 1.6 + vec2(.05 * sin(T * .05), .04 * cos(T * .07)), -abs(back.z));
	float fresnel = .04 + .5 * pow(1. - abs(dot(n, ray)), 3.), light = room(back);
	c += vec3(.92, .96, 1.) * light * (.40 * fresnel + .016 + speck * .05) + speck * (stray * .06 + .004);
	// Towards its edge the glass is thicker and darker, and beyond it is the frame: a rubber lip, then painted metal.
	c *= mix(1., .35, smoothstep(-.16, 0., face));
	c *= smoothstep(px, -px, face);
	vec2 dir = normalize(vec2(box(b + vec2(.002, 0.), tube, .26), box(b + vec2(0., .002), tube, .26)) - face + 1e-6);
	if (face > -px) {
		vec2 inside = clamp(.5 + .5 * (b - dir * (face + .05)) / size, 0., 1.);
		vec3 near = vec3(0.);
		for (int k = -3; k <= 3; k++) near += min(traces(clamp(inside - dir * (.04 + .05 * fract(float(k) * .618)) / size + vec2(-dir.y, dir.x) * float(k) * .035 / size, 0., 1.)), .4);
		float lip = sin(clamp(face / .035, 0., 1.) * PI), rim = smoothstep(.035, .055, face);
		float key = max(dot(dir, normalize(vec2(-.5, .8))), 0.);
		vec3 rubber = vec3(.010) * (.4 + lip * (.4 + key)) + near / 7. * .10 * exp(-face * 16.) * (.3 + 2. * lip);
		// Hammered paint: small dents that each catch the light on one side.
		vec2 dent = vec2(0.);
		for (int k = 0; k < 2; k++) { vec2 g = b * rot(.6 + float(k)) * (k == 0 ? 47. : 104.); dent += vec2(noise(g + vec2(.4, 0.)) - noise(g - vec2(.4, 0.)), noise(g + vec2(0., .4)) - noise(g - vec2(0., .4))) * rot(-.6 - float(k)) * (k == 0 ? .8 : .5); }
		// The window's light falls from the upper left, and the tube's own on what is near it.
		float falls = exp(-dot(e - vec2(-1.1, .9), e - vec2(-1.1, .9)) * .16), shine = max(0., .5 + dot(dent, vec2(-.9, 1.3)));
		vec3 paint_ = mix(vec3(.040), body * .07, .35), glowing = near / 7. * exp(-(face - .05) * 5.);
		vec3 metal = paint_ * (.15 + 1.5 * falls * shine) + vec3(.10) * falls * pow(shine, 7.) * .07 + glowing * (.10 + .22 * max(0., dot(dent, -dir) + .25));
		metal += vec3(.9, .95, 1.) * smoothstep(.011, .002, abs(face - .048)) * (.012 + .10 * key * falls) + glowing * smoothstep(.011, .002, abs(face - .048)) * .25;
		metal *= .45 + .55 * smoothstep(.05, .13, face);
		vec2 way = tall ? vec2(.52, 0.) : vec2(0., .62), first = tall ? vec2(-.52, -1.37) : vec2(1.62, .58);
		for (int k = 0; k < 3; k++) {
			// Each turns a little with its own part of the sound.
			float level = k == 0 ? B : k == 1 ? M : H;
			vec4 one = knob(b - first - way * (tall ? 1. : -1.) * float(k), k == 2 ? .115 : .145, -1.7 + float(k) * .9 + level * 1.1, falls, glowing, px);
			metal = metal * (1. - one.a) + one.rgb;
		}
		// A slotted screw in each corner.
		vec2 at = abs(b) - tube - .012; float far = length(at), turned = sign(b.x) * .7 + sign(b.y) * 1.9 + .4;
		vec2 slot = at * rot(turned);
		metal *= .25 + .75 * smoothstep(.040, .052, far);
		vec2 up = at * sign(b) / .040;
		vec3 head = vec3(.050) * (.35 + 2.2 * falls * smoothstep(-.9, 1., dot(up, vec2(-.6, .8)))) * (.8 + .4 * noise(vec2(far * 900., 3.))) + glowing * .2;
		head *= 1. - .85 * smoothstep(.0065, .0045, abs(slot.x));
		head += vec3(.10) * falls * smoothstep(.0025, .0, abs(slot.x + .0062)) + vec3(.08) * falls * smoothstep(.004, 0., abs(far - .036));
		metal = mix(metal, head, smoothstep(.040, .038, far));
		c += mix(rubber, metal, rim) * smoothstep(-px, px, face);
	}
	o = vec4(c, clamp(abs(away - 1.) * 4. - .15 + smoothstep(0., .1, face) * .35, 0., 1.));
}`,
	},
	simulate(kit) {
		const holder = {};
		const POINTS = 2700;
		/** How much of each figure there is; the size, the two rolling circles and the wave; how far the lobes have rolled. */
		const folds = [1, 0, 0, 0, 0];
		const shape = [0.38, 0.17, 0.03, 0.12];
		let turn = 0;
		return {
			get targets() {
				return [holder.glow];
			},
			step(inputs, steps) {
				const wanted = [
					0.5 - 0.03 * inputs.B,
					0.12 + 0.12 * inputs.B,
					0.02 + 0.1 * inputs.M,
					0.1 + 0.17 * inputs.E,
				];
				for (let i = 0; i < steps; i++) {
					folds.forEach((share, k) => {
						folds[k] = eased(share, k === inputs.Sec % folds.length ? 1 : 0, SCENE_STEP, 0.7, 0.7);
					});
					wanted.forEach((value, k) => {
						shape[k] = eased(shape[k], value, SCENE_STEP, 0.06, 0.34);
					});
					turn = (turn + SCENE_STEP * (0.1 + 0.5 * inputs.E + 1.6 * inputs.S)) % (Math.PI * 200);
				}
			},
			draw(target, inputs, settings, seconds) {
				const [width, height] = inputs.R;
				const glow = sized(holder, "glow", width, height, { pair: true });
				const frames = Math.min(4, seconds * 60);
				const narrow = width < height ? 0.76 : 1;
				const keep = (share) => clamp(share * settings.trail ** 0.06, 0, 0.985) ** frames;
				kit.pass("scope:phosphor", glow.next, {
					...inputs,
					Old: glow.old,
					Keep: [keep(0.62), keep(0.955), keep(0.7), 0],
				});
				glow.flip();
				for (let trace = 0; trace < 2; trace++)
					kit.pass(
						"scope:beam",
						glow.old,
						{
							...inputs,
							Points: POINTS,
							Trace: trace,
							Turn: trace ? -turn : turn,
							Tilt: (inputs.T * 0.06) % (Math.PI * 2),
							Shape: shape.map((value, k) => value * (trace && k < 3 ? 0.48 : 1) * (k < 3 ? narrow : 1)),
							Folds: folds.slice(0, 4),
							Fold5: folds[4],
						},
						{ strips: POINTS, add: true },
					);
				kit.pass("scope:glass", target, { ...inputs, Old: glow.old });
			},
		};
	},
};
