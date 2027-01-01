// A corridor of light frames that runs on for ever. Each frame shows the sound of a moment ago, the later the farther: a
// hit travels down the corridor as an echo does, over a wet floor.

const TUNNEL_GAP = 1.7;
/** How fast each bend of the corridor comes round, per step of the way: two for its bends, two for its twist. */
const TUNNEL_TURNS = [0.071, 0.049, 0.041, 0.097];

const TUNNEL_LIB = `
const float GAP = ${TUNNEL_GAP};
// The way so far: whole frames, and the rest. Counted apart, and the bends' angles with it, so that nothing trembles after
// hours; z is counted from the frame that was passed last.
uniform vec2 Way;
uniform vec4 Turns;
uniform float Part;        // the song's part, gliding from one to the next
`;

const SCENE_ECHO_TUNNEL = {
	id: "tunnel",
	name: "ダブ・トンネル",
	note: "音がエコーのように奥へ走る、光の回廊",
	steady: 0.8,
	light: 1.05,
	glow: 1.2,
	inputs: `${TUNNEL_LIB}uniform sampler2D Lamps;`,
	parts: {
		// The light of every frame in reach, once a picture: from four behind the eye on. In \`a\` how strong it is.
		lamps: `${SCENE_SHADER_LIB}
${TUNNEL_LIB}
void main() {
	float n = floor(gl_FragCoord.x) - 4., name = n + Way.x;
	float z = clamp((n * GAP - Way.y) / 30., 0., 1.), low = past(.07, z), high = past(.55, z);
	float on = .13 + low * low * low * 1.25 + high * high * high * .75;
	// Every fourth is a gate, and answers the snare.
	on *= mod(name, 4.) < .5 ? 1.15 + 1.4 * S * exp(-z * 3.) : 1.;
	o = vec4(pal(floor(name / 4.) * .345 + Part * .33 + .02 * mod(name, 4.)) * on, on);
}`,
	},
	simulate(kit) {
		const lamps = kit.target(32, 1, "exact", { sharp: true });
		let part = null;
		let own = {};
		return {
			targets: [lamps],
			pictures: () => ({ Lamps: lamps, ...own }),
			step(inputs, steps) {
				part = part === null ? inputs.Sec : part + (inputs.Sec - part) * (1 - Math.exp(-steps / 50));
				const far = inputs.T * 2.7;
				const frames = Math.floor(far / TUNNEL_GAP);
				own = {
					// The colors come round after 800 frames.
					Way: [frames % 800, far - frames * TUNNEL_GAP],
					Turns: TUNNEL_TURNS.map((turn) => (frames * TUNNEL_GAP * turn) % (2 * Math.PI)),
					Part: part,
				};
				kit.pass("tunnel:lamps", lamps, { ...inputs, ...own });
			},
		};
	},
	paint: `
const int FRAMES = 18;
float ring(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
// The corridor's cross-section goes from upright to wide and back as the parts of the song go by.
vec2 room;
vec2 bend(float z) { return vec2(1.1 * sin(z * .071 + Turns.x), .5 * sin(z * .049 + Turns.y + 1.)); }
float twist(float z) { return .30 * sin(z * .041 + Turns.z) + .12 * sin(z * .097 + Turns.w); }
// Asked for at every step of a ray: the turn's sine and cosine are short sums, which are exact enough below half a radian.
vec3 toLocal(vec3 p) {
	p.xy -= bend(p.z);
	float a = twist(p.z), b = a * a, si = a * (1. - b * (.1666667 - b * .0083333)), co = 1. - b * (.5 - b * .0416667);
	p.xy = vec2(p.x * co - p.y * si, p.y * co + p.x * si);
	return p;
}
vec4 lamp(float n) { return texelFetch(Lamps, ivec2(clamp(int(n) + 4, 0, 31), 0), 0); }
bool gate(float n) { return mod(n + Way.x, 4.) < .5; }
// How far a frame stands into the room; its tube lies a little inside of that.
float lip(float n) { return gate(n) ? .30 : .20; }
float floorAt() { return -room.y + .17; }
float pipes(vec2 q) { q.x = abs(q.x); return min(length(q - room + vec2(.17, .15)) - .085, length(q - room + vec2(.36, .085)) - .042); }
float walls(vec3 p) {
	vec3 q = toLocal(p);
	float n = floor(q.z / GAP), z = abs(q.z - (n + .5) * GAP) - (gate(n) ? .15 : .085);
	float shell = min(-ring(q.xy, room, .30), min(q.y - floorAt(), pipes(q.xy)));
	// A frame's inner edge is cut at a slant, where the light of its tube falls.
	float inside = -ring(q.xy, room - lip(n), .24), rib = max(max(inside, z), (inside + z + .055) * .7071);
	return min(shell, rib) * .93;
}
vec3 normalAt(vec3 p, float t) {
	vec2 e = vec2(1., -1.) * (.0012 + .0006 * t);
	return normalize(e.xyy * walls(p + e.xyy) + e.yyx * walls(p + e.yyx) + e.yxy * walls(p + e.yxy) + e.xxx * walls(p + e.xxx));
}
// The tubes a ray passes, each met where the ray crosses the plane of its frame: exact, however far away.
vec3 tubes(vec3 ro, vec3 rd, float from, float till, int most, float soft) {
	vec3 sum = vec3(0.);
	float way = sign(rd.z), n = floor(ro.z / GAP - .5) + (way > 0. ? 1. : 0.);
	for (int i = 0; i < most; i++) {
		float z = (n + .5) * GAP, t = (z - ro.z) / rd.z;
		if (t > till) break;
		if (t > from) {
			vec2 q = toLocal(ro + rd * t).xy, b = room - lip(n) - .030;
			float edge = ring(q, b, .22), off = abs(edge), px = t * 1.4 / R.y + soft * (1. + t * .3), core = soft > 0. ? .020 : .013;
			vec4 light = lamp(n);
			if (soft == 0. && t < 9.) {
				// Near by it is a glass tube: a white thread in a glowing sheath, held by clips, dark at its sockets.
				vec2 a = abs(q); float along = a.x - b.x > a.y - b.y ? q.y : q.x;
				float clip = smoothstep(.012 + px, .012 - px, abs(abs(fract(along / .62) - .5) * .62 - .02)) * step(length(max(a - b + .22, 0.)), .221);
				float sheath = smoothstep(.024 + px, .024 - px, off), thread = smoothstep(.010 + px, .010 - px * .5, off);
				vec3 glass = light.rgb * (2.4 + 3. * sheath) * (1. - .55 * sq(off / .024)) + mix(light.rgb, vec3(luma(light.rgb)), .55) * thread * 9.;
				sum += glass * sheath * (1. - clip * .93) * exp(-t * .035);
			} else {
				// A tube thinner than a pixel is drawn a pixel wide with less light.
				float body = smoothstep(core + px, core - px * .4, off) * min(1., core * 2.2 / px);
				sum += light.rgb * body * 8.5 * exp(-t * .035);
			}
			// A gate has a second, thin line around the first.
			if (gate(n)) sum += light.rgb * smoothstep(.005 + px, .005 - px * .4, abs(edge - .10)) * min(1., .011 / px) * 3. * exp(-t * .035) * step(soft, .1);
			sum += light.rgb * (.006 / (.010 + off * off * 9.)) * exp(-t * .035);
		}
		n += way;
	}
	return sum;
}
// The wall as it is worked: seams between plates, grooves that run along the way, bolts. Height, by place on the wall.
float worked(vec2 s, float foot, bool side) {
	float z = mod(s.y, GAP) - GAP * .5, plate = abs(z), h = 0.;
	h -= smoothstep(.011 + foot, .004, plate) * .012;
	if (side) {
		h -= smoothstep(.011 + foot, .004, abs(s.x - .22)) * .012;
		// Grooves below the seam, too fine to be seen far away.
		float g = abs(fract(s.x * 13.) - .5) * 2.;
		h -= smoothstep(.30, .62, g) * .010 * smoothstep(.19, .17, s.x) * smoothstep(.05, .015, foot);
	} else h -= smoothstep(.011 + foot, .004, abs(abs(s.x) - .42)) * .012;
	vec2 b = vec2(side ? abs(s.x - .30) : abs(abs(s.x) - .50), abs(abs(z) - .12));
	h += smoothstep(.020, .014, length(b)) * .010 * smoothstep(.04, .01, foot);
	return h;
}
// Fine dust, drawn out by the speed: lines on three pipes of air around the eye.
vec3 dust(vec3 ro, vec3 rd, float till) {
	vec3 c = vec3(0.); float thin = max(length(rd.xy), .02);
	for (int k = 0; k < 3; k++) {
		float r = .34 + .24 * float(k), t = r / thin; if (t > till || t > 7.) continue;
		float z = ro.z + rd.z * t, many = 70. + 50. * float(k), a = atan(rd.y, rd.x) / TAU * many, i = floor(a);
		float own = hash(vec2(i, float(k) * 9.)), row = (z + Way.x * GAP + own * 40.) / 3.4, h = hash(vec2(i + float(k) * 200., floor(row)));
		float line = smoothstep(.22, .0, abs(fract(a) - .5)) * smoothstep(0., .02, fract(row) * .9) * smoothstep(.10 + .16 * E, .0, fract(row));
		c += lamp(floor(z / GAP)).rgb * line * step(.94, h) * smoothstep(7., 2., t) * smoothstep(.15, .7, t);
	}
	return c * (.35 + .8 * H);
}
vec4 paint(vec2 frag) {
	vec2 u = centered(frag);
	room = mix(vec2(1.80, 1.15), vec2(1.40, 1.38), .5 + .5 * sin(T * .06 + Part * 1.7));
	float z0 = Way.y;
	vec3 ro = vec3(bend(z0) + vec2(.35 * sin(T * .31), -.08 + .16 * sin(T * .23)), z0), to = vec3(bend(z0 + 5.), z0 + 5.);
	vec3 rd = lookAt(ro, to, u, 1.0 - .08 * K, -.45 * twist(z0) + .14 * sin(T * .17));
	float t = .45, far = 30.;
	for (int i = 0; i < 56; i++) { float d = walls(ro + rd * t); if (d < .0016 * (1. + t) || t > far) break; t += d; }
	t = min(t, far);
	vec3 c = vec3(0.), deep = mix(lamp(9.).rgb, cc * lamp(14.).a, .3) * .10 + mix(ca, cc, .5) * .003;
	if (t < far) {
		vec3 p = ro + rd * t, n = normalAt(p, t), q = toLocal(p), v = -rd;
		vec3 local = n, look = v; local.xy *= rot(twist(p.z)); look.xy *= rot(twist(p.z));
		float cell = floor(q.z / GAP), across = q.z - (cell + .5) * GAP, foot = t * 1.6 / R.y / max(dot(local, look), .12);
		bool ground = q.y < floorAt() + .012, rib = abs(across) < (gate(cell) ? .15 : .085) + .004 + .003 * t, pipe = pipes(q.xy) < .008 && !rib;
		bool side = abs(local.x) > abs(local.y);
		float s = side ? q.y : q.x, zz = q.z + Way.x * GAP, own = hash(vec2(cell + Way.x, floor(s * 2.) + (side ? 9. : 0.) + sign(q.x) * 3.));
		vec2 at = vec2(s, zz);
		// Grains, stains that run down from the seams, and the dirt that gathers low.
		float grain = noise(at * vec2(31., 27.) + own * 60.), spots = noise(at * 7. + 3.), run = side ? noise(vec2(zz * 11., q.y * 1.3)) : spots;
		float wear = smoothstep(.45, .85, .55 * run + .45 * spots), rough = .34 + .22 * grain - .10 * own;
		vec3 base = mix(vec3(.060, .063, .070), vec3(.105, .103, .100), own) * (.72 + .38 * grain) * mix(1., .52, wear);
		float ao = smoothstep(0., .34, -ring(q.xy, room, .30) + .10) * (rib ? 1. : mix(.30, 1., smoothstep(.08, .55, abs(across))));
		float shine_ = .04, wet = 0.; vec2 ripple = vec2(0.);
		if (ground) {
			// Asphalt: stones, tracks worn smooth, and water standing in the hollows.
			float pool = fbm(vec2(q.x * 1.4, zz * .55)) + .10 * smoothstep(.5, 0., abs(abs(q.x) - .55)) - .05 * abs(q.x);
			wet = smoothstep(.40, .56, pool);
			float stones = noise(at * 46.) * .6 + noise(at * 83.) * .4, seen = exp(-foot * 45.);
			base = vec3(.030, .031, .034) * (.55 + .9 * mix(.5, stones, seen)) * mix(1., .45, wet);
			// Two painted lines beside the way, worn through.
			float paint_ = smoothstep(.022 + foot, .016 - foot, abs(abs(q.x) - (room.x - .52))) * smoothstep(.30, .55, stones * .5 + spots * .5 + .12);
			base = mix(base, vec3(.30) * (.6 + .5 * grain), paint_ * (1. - .5 * wet));
			local.xz += (vec2(noise(at * 46. + 9.), noise(at * 46. + 31.)) - .5) * .5 * (1. - wet) * seen;
			ripple = (vec2(noise(at * 3.4 + T * .7), noise(at * 3.4 + 50. - T * .6)) - .5) * (.010 + .030 * K);
			rough = mix(.42, .06, wet); shine_ = mix(.05, .10, wet);
		} else if (rib) {
			base = vec3(.035, .036, .040) * (.8 + .4 * grain); rough = .42 + .2 * spots; shine_ = .30;
			// Bolts around the face of the frame.
			float edge = ring(q.xy, room - lip(cell) + .075, .20), along = abs(q.x) - room.x > abs(q.y) - room.y ? q.y : q.x;
			vec2 b = vec2(edge, abs(fract(along / .34) - .5) * .34); float d = length(b);
			if (abs(local.z) > .7) { local.xy += normalize(b + 1e-5).yx * smoothstep(.020, .014, d) * smoothstep(.004, .012, d) * .5; base *= 1. - .6 * smoothstep(.026, .020, d) * smoothstep(.014, .020, d); }
		} else if (pipe) {
			float band = smoothstep(.030, .024, abs(abs(across) - .42));
			base = mix(vec3(.050, .052, .056), vec3(.12, .12, .125), band) * (.7 + .5 * grain); rough = .28 + .2 * grain; shine_ = .30; ao = .75;
		} else {
			float e = .003 + foot * .5, h = worked(at, foot, side);
			vec2 g = vec2(worked(at + vec2(e, 0.), foot, side) - h, worked(at + vec2(0., e), foot, side) - h) / e;
			local = normalize(local - (side ? vec3(0., g.x, g.y) : vec3(g.x, 0., g.y)) * .8);
			base *= 1. + h * 55.; base = max(base, vec3(.004));
			local += (vec3(noise(at * 31. + 7.), noise(at * 31. + 19.), .5) - .5) * .10 * exp(-foot * 40.);
		}
		local = normalize(local);
		// Lit by the frames around it, each from the nearest place on its tube, and a little by all of the tube.
		for (int i = 0; i < 3; i++) {
			float n2 = cell + float(i) - 1.;
			vec2 b = room - lip(n2) - .030, a = abs(q.xy) - b + .22, g = max(a.x, a.y) < 0. ? (a.x > a.y ? vec2(1., 0.) : vec2(0., 1.)) : normalize(max(a, 0.) + 1e-5);
			float d = ring(q.xy, b, .22);
			vec3 to2 = vec3(-g * sign(q.xy) * d, (n2 + .5) * GAP - q.z); float d2 = dot(to2, to2) + .002, l2 = sqrt(d2);
			vec3 l = to2 / l2, light = lamp(n2).rgb;
			vec3 in_ = normalize(vec3(-q.xy * .7, to2.z)); float all = 1. / (d2 + .9);
			float lit = max(dot(local, l), 0.) / (l2 + .10) * .42 + (max(dot(local, in_), 0.) * .85 + .15) * all * .30;
			c += light * base * lit * ao * 5.;
			if (i != (across < 0. ? 2 : 0)) c += light * ggx(local, look, l, rough) * shine_ / (l2 + .10) * .8 * ao;
		}
		// Small lamps in the side walls, that show the way and blink with the hats.
		if (side && !rib && !pipe) {
			vec2 b = abs(vec2(q.y - .315, abs(across) - .46)) - vec2(.008, .085);
			float d = max(b.x, b.y), on = .22 + .5 * lamp(cell).a + 1.8 * C * step(.5, fract((cell + Way.x + floor(Hits.z)) * .5));
			c = mix(c, mix(cb, vec3(1.), .35) * on * 1.9, smoothstep(.004 + foot, -.002, d));
			c += cb * on * base * .9 * exp(-max(length(max(b, 0.)), 0.) * 14.);
		}
		if (ground) {
			vec3 r = reflect(rd, normalize(n + vec3(ripple.x, 0., ripple.y)));
			float fresnel = mix(.05, 1., pow(1. - max(dot(v, n), 0.), 4.));
			c += tubes(p, r, .02, 10., 5, mix(.11, .006, wet)) * fresnel * mix(.30, 1.5, wet);
		}
	}
	c = mix(deep, c, exp(-t * .060));
	// Haze: a few steps through smoke that the frames light up around themselves.
	float first = dither(frag), reach = min(t, 13.);
	vec3 smoke = vec3(0.);
	for (int i = 0; i < 4; i++) {
		float f = (float(i) + first) / 4., at = reach * f * f; vec3 p = ro + rd * at, q = toLocal(p);
		float n2 = floor(q.z / GAP), away = q.z - (n2 + .5) * GAP, edge = ring(q.xy, room - .24, .22);
		float thick = .35 + 1.5 * sq(noise(vec3(p.xy * 1.5, p.z * .8 + Way.x * GAP * .8) + vec3(0., -T * .12, 0.)));
		vec3 light = lamp(n2).rgb / (away * away + edge * edge + .06) + lamp(n2 + (away > 0. ? 1. : -1.)).rgb / (sq(GAP - abs(away)) + edge * edge + .06);
		smoke += light * thick * f * exp(-at * .05);
	}
	c += smoke * reach * 2. / 4. * .0042;
	c += tubes(ro, rd, .1, t + .06, FRAMES, 0.) + dust(ro, rd, t) * .3;
	return vec4(c, 1.);
}`,
};
