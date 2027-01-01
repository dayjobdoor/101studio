// Northern lights over mountains and a still lake. The curtains fold with the voice and brighten from below with the bass.
//
// A curtain is what it is in the sky: thousands of upright rays that stand along a winding line, each a little beside it,
// with a height and a brightness of its own. Where the line turns they stand close, and the fold grows bright by itself,
// softly, as no two of its rays end alike. The mountains don't move, so they are worked out once, as large as the picture
// needs, and only their light is new in each frame.

const AURORA_LIB = `
uniform float Part;        // the song's part, gliding from one to the next
uniform sampler2D Rays, Body, Veil, Land, Shore;
const float ZOOM = .95;
// The land's picture lies on a plane in front of the eye: x and height for one step ahead.
const vec2 LAND = vec2(4.8, .36);
mat3 eye() {
	vec3 f = normalize(vec3(.12 * sin(T * .05), .46 + .03 * sin(T * .07), 1.)), r = normalize(cross(vec3(0., 1., 0.), f));
	return mat3(r, cross(f, r), f);
}
// The night is as blue as the palette has colors: gray where it has none.
vec3 night(vec3 c) { vec3 most = max(max(ca, cb), cc), least = min(min(ca, cb), cc); return mix(vec3(luma(c) * 1.15), c, clamp(dot(most - least, vec3(.6)), .2, 1.)); }
// Where in the picture a direction is seen, 0 to 1.
vec2 seenAt(vec3 d, mat3 e) {
	vec3 c = d * e;
	vec2 u = c.xy * ZOOM / max(c.z, .05);
	return .5 + .5 * (R.x < R.y ? u / .82 * vec2(1., R.x / R.y) : u * vec2(R.y / R.x, 1.));
}
`;

/**
 * The curtains as they hang over the ground, in units of 100 km: the point the line runs through, the way it heads there
 * (0: to the right, a quarter turn: away), how long it is, how far it winds, and how many rays it has of each size. The
 * first comes from behind the mountains and passes overhead; the last is the far, low arc.
 */
const AURORA_CURTAINS = [
	{ at: [0.35, 2.1], heading: -0.62, long: 15, winds: 1, seed: 1.7, counts: [700, 4200, 5200] },
	{ at: [-0.6, 4.4], heading: 0.22, long: 19, winds: 1.1, seed: 4.1, counts: [600, 3600, 4200] },
	{ at: [0.5, 7.6], heading: 0.05, long: 26, winds: 0.8, seed: 7.9, counts: [400, 2400, 2400] },
	{ at: [-0.5, 1.0], heading: 0.35, long: 8, winds: 0.9, seed: 11.3, counts: [300, 1700, 2200] },
];

/**
 * Lays a curtain's line into `points`. It winds as a river does: its heading swings to and fro, in great bends with small
 * ones on them, so that it has neither corners nor straight pieces.
 */
function hangCurtain(points, row, { at, heading, long, winds, seed }, { T: time, M: mid }, part) {
	const count = 1024;
	const step = long / (count - 1);
	const start = row * count * 4;
	let x = 0;
	let z = 0;
	for (let i = 0; i < count; i++) {
		const s = i * step;
		const swell = (rate, phase) => 0.5 + 0.5 * Math.sin(s * rate + phase + seed * 3);
		const turn =
			heading +
			winds *
				(0.85 * Math.sin(s * 0.62 + seed + time * 0.035 + part * 0.9) +
					(0.45 + 0.85 * swell(0.47, time * 0.017)) * Math.sin(s * 1.9 + seed * 5 - time * 0.08) +
					(0.25 + (0.75 + 0.3 * mid) * swell(0.9, 2 - time * 0.03)) * Math.sin(s * 5.3 + seed * 9 + time * 0.17) +
					0.3 * swell(1.7, time * 0.05) * Math.sin(s * 13.7 + seed * 7 - time * 0.3));
		x += Math.cos(turn) * step;
		z += Math.sin(turn) * step;
		points[start + i * 4] = x;
		points[start + i * 4 + 1] = z;
	}
	// The middle of the line stays where it belongs, however its ends swing.
	const middle = start + (count >> 1) * 4;
	const [dx, dz] = [at[0] - points[middle], at[1] - points[middle + 1]];
	for (let i = start; i < start + count * 4; i += 4) {
		points[i] += dx;
		points[i + 1] += dz;
	}
}

const SCENE_AURORA = {
	id: "aurora",
	name: "オーロラ",
	note: "湖に映る光のカーテン。声でゆらぎ、低音で明るくなる",
	steady: 0.86,
	light: 1.15,
	glow: 1.1,
	points: true,
	inputs: AURORA_LIB,
	parts: {
		rays: [
			`${SCENE_SHADER_LIB}
in float across, up; in vec3 body, hem, crown; in vec2 shape;
void main() {
	// Cut off softly below, brightest just above, and fading out long before its end; \`shape\`: how sharp its foot is, and
	// how fast it fades.
	float side = sq(max(1. - across * across, 0.)), v = max(up, 0.);
	float light = smoothstep(0., shape.x, up) * (exp(-v * shape.y) + .8 * exp(-v * 13.)) * sq(1. - v);
	vec3 c = mix(body, crown, smoothstep(.04, .42, v));
	c += hem * exp(-sq((v - shape.x) / shape.x * .8));
	o = vec4(c * light * side, 1.);
}`,
			`${SCENE_SHADER_LIB.replace("out vec4 o;", "")}
${AURORA_LIB}
uniform float Count, Layer, Kind, Long;
uniform sampler2D Line;
out float across, up; out vec3 body, hem, crown; out vec2 shape;
// Exact, unlike the shared noise: the chip blends a table in 256 steps, which would bunch the rays.
float fine(vec2 p) {
	vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
	return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y);
}
vec2 line(float s) {
	float x = s * 1023., i = min(floor(x), 1022.); int row = int(Layer);
	return mix(texelFetch(Line, ivec2(int(i), row), 0).rg, texelFetch(Line, ivec2(int(i) + 1, row), 0).rg, x - i);
}
void main() {
	float i = float(gl_InstanceID), k = Layer, own = k * 13. + 5.;
	vec2 h = hash2(vec2(i, own + Kind * 31.)), g = hash2(vec2(i, own + Kind * 31. + 7.)), f = hash2(vec2(i, own + Kind * 31. + 13.));
	// The rays drift along the line, each at its own place beside it.
	float s = fract((i + h.x) / Count + T * .0011 * (mod(k, 2.) < .5 ? 1. : -1.)), x = s * Long;
	vec2 at = line(s);
	float away = length(at), loose = Kind < .5 ? .15 : Kind < 1.5 ? .075 : .050;
	at += (g + f - 1.) * loose * (.55 + .16 * away);
	// Bundles of rays, of three sizes, that come and go; between them the curtain is faint but never gone.
	float wide = fine(vec2(x * .55 + own - T * .02, T * .035 + own)), bundle = fine(vec2(x * 3.1 + own, own + T * .13)), thin = fine(vec2(x * 13., own + 9. + T * .34));
	float lit = (.10 + .90 * smoothstep(.22, .74, wide)) * smoothstep(0., .12, s) * smoothstep(1., .88, s);
	float glint = .45 + .55 * fine(vec2(i * 3.7, T * .5 + h.y * 40.));
	float ray = Kind < .5 ? .5 + .7 * bundle : (.18 + 1.3 * sq(bundle)) * (.18 + 1.8 * sq(thin)) * (.16 + 2.2 * h.y * h.y * h.y) * glint;
	if (Kind > 1.5) ray *= 1. + 1.4 * C;
	// The sound along it, from low in its middle to high at its ends; a kick runs outwards as it fades.
	float out_ = abs(s * 2. - 1.), voice = past(.05 + .8 * fract(out_ * 1.6 + k * .23), k * .10);
	float front = exp(-sq((out_ - (1. - K) * .9) * 4.5)) * K;
	float power = lit * ray * (.36 + 1.6 * voice * voice + .75 * B * exp(-out_ * 2.) + 2.2 * front);
	float tall = (.50 + .85 * bundle + .55 * thin * f.x + .75 * f.y * f.y * f.y + .30 * voice + .55 * S * thin) * (Kind < .5 ? 1.05 : Kind < 1.5 ? .95 : 1.15);
	// The hem hangs a little uneven, each ray's foot by itself and the cloth as a whole.
	float foot = 1. + .07 * (bundle - .5) + .05 * (thin - .5) + .030 * (g.x + g.y - 1.) - (Kind < .5 ? .07 : 0.);
	// The rays follow the lines of the earth's magnet, which run together high over the eye.
	vec3 low = vec3(at.x, foot, at.y), top = low + normalize(vec3(.04, 1., .0)) * tall;
	mat3 e = eye();
	float v = float(gl_VertexID / 2), y = float(gl_VertexID % 2) * 2. - 1.;
	vec3 a = low * e, b = top * e;
	if (min(a.z, b.z) < .05) { gl_Position = vec4(2., 2., 0., 1.); return; }
	vec2 p = a.xy * ZOOM / a.z, q = b.xy * ZOOM / b.z, d = normalize(q - p + vec2(0., 1e-5));
	away = length(low);
	float px = 2. / min(R.x, R.y), size = (Kind < .5 ? .15 : Kind < 1.5 ? .026 + .030 * h.x : .007 + .006 * h.x) * ZOOM / away;
	float thick = max(size, px * (Kind < .5 ? 8. : 1.8));
	vec2 here = mix(p, q, v) + vec2(d.y, -d.x) * y * thick;
	across = y; up = v;
	shape = vec2(clamp((Kind < .5 ? .26 : .024 + .030 * h.y) / tall, .02, .45), mix(4., 1.7, f.x));
	// What a ray gives is the piece of cloth it stands for, however wide it is drawn.
	power *= Long / Count / (away * thick) * exp(-away * .06) * smoothstep(.05, Kind < .5 ? 1.1 : .5, a.z) * (Kind < .5 ? .75 : 1.) * (k > 2.5 ? .55 : 1.);
	vec3 main_ = mix(ca, cb, k == 2. ? .45 : .0);
	// Pale palettes give more light with the same colors: held back, or the rays would drown in it.
	power /= 1. + 1.3 * max(luma(main_) - .30, 0.);
	body = main_ * power; crown = mix(cc, main_, .20) * power * .95;
	hem = mix(main_, mix(cb, vec3(1.), .30), .30 + .70 * thin) * power * (Kind < .5 ? .10 : .85);
	gl_Position = vec4(R.x < R.y ? here / .82 * vec2(1., R.x / R.y) : here * vec2(R.y / R.x, 1.), 0., 1.);
}`,
		],
		// The lights blurred wide: what the snow, the mist and the air receive of them.
		veil: `${SCENE_SHADER_LIB}
uniform sampler2D From, More; uniform float Wide;
void main() {
	vec2 q = gl_FragCoord.xy / vec2(64., 36.); vec3 c = vec3(0.); float all = 0.;
	for (int y = -4; y <= 4; y++) for (int x = -4; x <= 4; x++) {
		vec2 d = vec2(x, y); float w = exp(-dot(d, d) * .14);
		vec2 at = q + d * Wide / vec2(64., 36.);
		c += (texture(From, at).rgb + texture(More, at).rgb) * w; all += w;
	}
	o = vec4(c / all * (Wide > 1. ? .5 : 1.), 1.);
}`,
		// The mountains from above, by direction and distance: a ray to them stays in one column.
		rise: `${SCENE_SHADER_LIB}
uniform vec2 Size;
LAND_SHAPE
void main() {
	vec2 q = gl_FragCoord.xy / Size;
	float z = 6. * exp2(q.y * 2.6), x = (q.x - .5) * 4.8;
	o = vec4(height(vec2(x * z, z), 9), z, 0., 1.);
}`,
		land: `${SCENE_SHADER_LIB}
uniform sampler2D Rise; uniform vec2 Size;
LAND_SHAPE
void main() {
	vec2 q = gl_FragCoord.xy / Size;
	float x = (q.x - .5) * 4.8, y = q.y * .36, z = 0., last = 0., gap = 0.;
	for (int i = 0; i < 420; i++) {
		float v = (float(i) + .5) / 420., d = 6. * exp2(v * 2.6), over = texture(Rise, vec2(q.x, v)).r - y * d;
		if (over > 0.) { z = mix(last, d, gap / (gap + over)); break; }
		last = d; gap = -over;
	}
	if (z == 0.) { o = vec4(0.); return; }
	vec2 p = vec2(x * z, z), e = vec2(z * .0016, 0.);
	float h = height(p, 9);
	vec2 slope = vec2(height(p + e.xy, 9) - height(p - e.xy, 9), height(p + e.yx, 9) - height(p - e.yx, 9)) / (2. * e.x);
	// How much of the sky a point sees: less in the gullies.
	float open = 1.;
	for (int i = 0; i < 12; i++) { float a = float(i) * 2.4, r = z * .006 * (1. + float(i)); open -= clamp((height(p + vec2(cos(a), sin(a)) * r, 6) - h) / r - .25, 0., 1.) * .11; }
	o = vec4(slope, z, clamp(open, .08, 1.));
}`,
		// Firs along the far shore, nearer and taller on the left: how much covers the picture, and how far they are.
		shore: `${SCENE_SHADER_LIB}
uniform vec2 Size;
void main() {
	vec2 q = gl_FragCoord.xy / Size, p = vec2((q.x - .5) * 4.8, q.y * .36);
	float px = 4.8 / Size.x, all = 0., tone = 0.;
	for (int row = 0; row < 5; row++) {
		float r = float(row), near = smoothstep(.15 + r * .25, -1.9 + r * .12, p.x) + .75 * smoothstep(1.35 + r * .15, 2.5, p.x);
		// From the far rows to the near ones; each stands on a bank of its own.
		float size = mix(.010, .020, r / 4.) + near * mix(.016, .092, r / 4.), wide = size * .25;
		float bank = .0015 + size * .22 * noise(vec2(p.x * 3. + r * 9., 4.)) * (.4 + near);
		float cover = smoothstep(px, -px, p.y - bank);
		for (int k = -2; k <= 2; k++) {
			float i = floor(p.x / wide) + float(k); vec2 h = hash2(vec2(i, r * 7. + 3.));
			float tall = size * (.45 + .75 * h.x * h.x + .2 * noise(vec2(i * .13, r))), v = (p.y - bank * .6) / tall, side = (p.x - (i + .5 + (h.y - .5) * .8) * wide) / tall;
			if (v < 0. || v > 1.04) continue;
			// Branches hang in tiers, ragged at their ends.
			float tier = v * (9. + 5. * h.y) + (side > 0. ? .4 : 0.), ragged = .55 + .45 * (1. - fract(tier)) + .35 * (hash(vec2(floor(tier), i + (side > 0. ? 50. : 0.))) - .5);
			float half_ = pow(1. - min(v, 1.), .85) * .19 * ragged + .006;
			cover = max(cover, smoothstep(px / tall, -px / tall, abs(side) - half_) * step(h.x, .55 + near));
		}
		tone = mix(tone, r / 4., cover); all = max(all, cover);
	}
	o = vec4(all, tone, 0., 1.);
}`,
	},
	simulate(kit) {
		const veils = [kit.target(64, 36), kit.target(64, 36)];
		const line = kit.texture(1, 1, "bytes", { sharp: true });
		const points = new Float32Array(1024 * AURORA_CURTAINS.length * 4);
		const holder = { rays: null, body: null, land: null, shore: null, making: null };
		let part = null;
		/** Works the land out in `pieces`, one each time it is asked, and puts it in the place of the one before. */
		function* makeLand(inputs, wide, pieces) {
			const { gl } = kit;
			const tall = (wide * 3) / 32;
			const made = { rise: kit.target(wide / 2, wide / 8, "exact"), land: kit.target(wide, tall) };
			made.shore = kit.target(wide, tall, "bytes");
			holder.making = made;
			for (const [name, count, values] of [
				["rise", Math.ceil(pieces / 6), { Size: [wide / 2, wide / 8] }],
				["land", pieces, { Rise: made.rise, Size: [wide, tall] }],
				["shore", 1, { Size: [wide, tall] }],
			]) {
				const { width, height } = made[name];
				for (let i = 0; i < count; i++) {
					gl.enable(gl.SCISSOR_TEST);
					gl.scissor(Math.floor((width * i) / count), 0, Math.ceil(width / count) + 1, height);
					kit.pass("aurora:" + name, made[name], { ...inputs, ...values });
					gl.disable(gl.SCISSOR_TEST);
					yield;
				}
			}
			kit.drop(holder.land, holder.shore, made.rise);
			Object.assign(holder, { land: made.land, shore: made.shore, making: null });
		}
		let work = null;
		let known = 0;
		return {
			get targets() {
				return [
					...veils,
					holder.rays,
					holder.body,
					holder.land,
					holder.shore,
					...Object.values(holder.making ?? {}),
				];
			},
			forget: () => kit.gl.deleteTexture(line),
			pictures: () => ({
				Rays: holder.rays,
				Body: holder.body,
				Veil: veils[1],
				Land: holder.land,
				Shore: holder.shore,
				Part: part,
			}),
			step(inputs, steps) {
				const [width, height] = inputs.R;
				part = part === null ? inputs.Sec : part + (inputs.Sec - part) * (1 - Math.exp(-steps / 90));
				// By doubles, and only ever larger: a picture that grows less sharp and sharper again keeps its land.
				const wide = 512 * 2 ** clamp(Math.ceil(Math.log2((Math.min(width, height) * 2.6) / 512)), 0, 3);
				if (wide > known && !holder.making) {
					// A small one at once, and the large one in pieces, so that no frame waits for it. A film can wait.
					if (visualState.film) for (const _ of makeLand(inputs, wide, 1));
					else {
						if (!known) for (const _ of makeLand(inputs, 512, 1));
						if (wide > 512) work = makeLand(inputs, wide, wide / 128);
					}
					known = wide;
				}
				if (work?.next().done) work = null;
				AURORA_CURTAINS.forEach((curtain, row) => hangCurtain(points, row, curtain, inputs, part));
				const { gl } = kit;
				gl.bindTexture(gl.TEXTURE_2D, line);
				const rows = AURORA_CURTAINS.length;
				gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 1024, rows, 0, gl.RGBA, gl.FLOAT, points);
				const rays = sized(holder, "rays", width, height);
				const body = sized(holder, "body", width >> 2, height >> 2);
				kit.clear(rays);
				kit.clear(body);
				AURORA_CURTAINS.forEach(({ long, counts }, layer) =>
					counts.forEach((count, kind) =>
						kit.pass(
							"aurora:rays",
							kind ? rays : body,
							{ ...inputs, Line: line, Part: part, Count: count, Layer: layer, Kind: kind, Long: long },
							{ strips: count, add: true },
						),
					),
				);
				kit.pass("aurora:veil", veils[0], { ...inputs, From: body, More: rays, Wide: 0.8 });
				kit.pass("aurora:veil", veils[1], { ...inputs, From: veils[0], More: veils[0], Wide: 1.7 });
			},
		};
	},
	paint: `
mat3 E3;
vec3 air(vec2 at) { return texture(Veil, clamp(at, .01, .99)).rgb; }
vec3 moonColor() { return mix(vec3(luma(cc)), cc, .35) * .8 + .2; }
// Stars as they are: many faint, few bright, each as wide as the eye blurs a point; denser along the Milky Way.
vec3 stars(vec3 rd, float px) {
	vec3 d = vec3(rd.x, rd.y * .908 - rd.z * .418, rd.z * .908 + rd.y * .418);
	if (d.z < .1) return vec3(0.);
	vec2 u = d.xy / d.z, m = rot(-.95) * (u - vec2(.25, .35));
	float cloud = fbm(m * vec2(2.2, 5.) + 11.), band = exp(-sq((m.y + .12 * (cloud - .5)) * 3.4));
	float rift = smoothstep(.38, .68, fbm(m * vec2(3., 9.) + 31.)) * exp(-sq((m.y + .03) * 8.));
	float way = band * (.25 + 1.3 * cloud * cloud) * (1. - .85 * rift);
	vec3 c = mix(vec3(.55, .62, .85), mix(cc, vec3(1.), .5), .4) * way * .022;
	for (int k = 0; k < 3; k++) {
		float scale = k == 0 ? 9. : k == 1 ? 34. : 88.;
		vec2 g = u * scale, i = floor(g), h = hash2(i + float(k) * 71.), at = .2 + .6 * hash2(i + 19. + float(k) * 7.);
		float on = step(h.x, k == 0 ? .10 : k == 1 ? .05 + .35 * way : .01 + .28 * way), big = pow(h.y, k == 0 ? 3. : 5.);
		float size = px * (k == 0 ? 1.05 + .8 * big : .95), r = length(fract(g) - at) / scale;
		float strong = k == 0 ? .22 + 4.5 * big : k == 1 ? .06 + .8 * big : .03 + .16 * big;
		float blink = 1. - (k == 2 ? 0. : .35) * (.5 + .5 * sin(T * (1.3 + 3. * h.y) + h.x * 400.)) * (1. - .8 * C);
		c += on * mix(vec3(.66, .78, 1.), vec3(1., .83, .66), sq(hash1(h.x * 77.))) * strong * blink * (exp(-sq(r / size)) + (k == 0 ? .05 * big / (1. + sq(r / (size * 1.8))) * exp(-r / size * .22) : 0.));
	}
	return c;
}
vec3 view(vec3 rd, float px, bool still) {
	vec2 at = seenAt(rd, E3);
	vec3 veil = air(at), lights = texture(Rays, clamp(at, .001, .999)).rgb + texture(Body, clamp(at, .003, .997)).rgb;
	float up = max(rd.y, 0.), lum = luma(lights + veil);
	vec3 c = mix(mix(night(vec3(.010, .015, .030)), mix(ca, cb, .3), .035) * .6, night(vec3(.0016, .0026, .0075)), smoothstep(0., .5, up));
	if (still) c += stars(rd, px) * smoothstep(.02, .28, up) / (1. + lum * 9.);
	c += lights * smoothstep(.0, .12, up) + veil * .32;
	vec2 l = vec2(rd.x, rd.y) / max(rd.z, .05), q = vec2(l.x / LAND.x + .5, l.y / LAND.y);
	if (rd.z > .05 && q.y < 1. && q.x > 0. && q.x < 1.) {
		vec4 land = texture(Land, q);
		if (land.z > .5) {
			vec3 n = normalize(vec3(-land.x, 1., -land.y)), p = vec3(l, 1.) * land.z, v = -normalize(p);
			float cover = smoothstep(.5, 5., land.z);
			// Snow lies where it is not too steep, and blows off the ridges; the rock shows its layers.
			float grain = noise(p.xy * vec2(9., 22.)) * .6 + noise(p.xy * 47.) * .4;
			float snow = smoothstep(.52, .70, n.y + .22 * (grain - .5) + .035 * (p.y - 2.2));
			float layers = .7 + .5 * noise(vec2(p.y * 14. + 1.5 * noise(p.xz * .9), 3.));
			vec3 face = mix(vec3(.045, .046, .052) * layers, vec3(.60, .64, .72), snow);
			// Lit by the whole of the lights, each part from where it hangs, and by a moon that is out of the picture.
			vec3 sum = vec3(0.);
			for (int i = 0; i < 9; i++) {
				vec2 s = vec2(float(i % 3) * .34 + .16, .52 + .20 * float(i / 3));
				vec3 to = normalize(vec3((s.x - .5) * 3.4, .1 + 1.5 * (s.y - .4), .45 - .5 * float(i / 3)));
				sum += air(s) * sq(max(dot(n, to) * .7 + .3, 0.));
			}
			vec3 moon = normalize(vec3(-.80, .42, -.30));
			vec3 lit = face * (sum * .85 * land.w + moonColor() * (.085 * pow(max(dot(n, moon), 0.), 1.2) * land.w + .006 * (.5 + .5 * n.y) * land.w));
			lit += snow * sum * .03 * pow(1. - max(dot(n, v), 0.), 3.) * land.w;
			// The air between: more of it far away and low down.
			vec3 haze = mix(night(vec3(.007, .011, .021)), cb * .02, .3) * .8 + veil * .13 + sum * .012;
			float mist = (1. - exp(-land.z * .026)) + .75 * exp(-p.y * 1.3) * (.4 + .6 * noise(vec2(p.x * .5 + T * .02, p.y * 2.)));
			lit = mix(lit, haze, clamp(mist, 0., .92));
			c = mix(c, lit, cover);
		}
		// A bank of mist along the water, and the firs that stand in it.
		vec2 firs = texture(Shore, q).rg;
		float bank = exp(-l.y * 34.) * (.35 + .65 * noise(vec2(l.x * 5. - T * .03, l.y * 30. + T * .02)));
		vec3 fog = mix(night(vec3(.010, .015, .026)), veil * .30 + cb * .004, .6);
		c = mix(c, fog, bank * .75);
		c = mix(c, mix(fog * .75, vec3(.0016, .0022, .0035) + veil * .008, .25 + .75 * firs.y), firs.x);
	}
	return c;
}
// The lake's slopes at a place, without the waves that are smaller than \`foot\` (across, along); those are left in \`rest\`.
vec2 waves(vec2 p, vec2 foot, out float rest) {
	vec2 s = vec2(0.); rest = 0.;
	p += 1.6 * vec2(noise(p * .22 + T * .05), noise(p * .22 + 40. - T * .04)) + .30 * vec2(noise(p * 1.3 + 7.), noise(p * 1.3 + 90.));
	float breeze = .55 + .75 * smoothstep(.35, .7, noise(p * vec2(.05, .11) + T * .02)) + .4 * K + .5 * B;
	float k = .85, a = .030;
	for (int i = 0; i < 8; i++) {
		float turn = 1.35 + 1.25 * sin(float(i) * 2.4 + .6);
		vec2 d = vec2(cos(turn), sin(turn));
		float seen = exp(-sq(dot(abs(d) * foot, vec2(1.)) * k * .55)), phase = dot(d, p) * k + T * sqrt(k) * 1.15 + float(i) * 1.7;
		float w = a * breeze * (.55 + .9 * noise(p * k * .13 + float(i) * 5.));
		s += d * cos(phase) * w * seen; rest += w * w * (1. - seen * seen);
		k *= 1.72; a *= .93;
	}
	return s;
}
vec4 paint(vec2 frag) {
	E3 = eye();
	vec2 u = centered(frag);
	vec3 rd = normalize(E3 * vec3(u, ZOOM));
	float px = 2. / min(R.x, R.y) / ZOOM;
	if (rd.y > 0.) return vec4(view(rd, px, true), 1.);
	float d = 1. / max(-rd.y, .0015);
	vec2 at = rd.xz * d, foot = px * d * vec2(1., d);
	float rest;
	vec2 slope = waves(at, foot, rest);
	vec3 n = normalize(vec3(-slope.x, 1., -slope.y)), r = reflect(rd, n);
	// Waves too small to be seen draw what is mirrored out into upright strokes.
	float spread = sqrt(rest) * 1.5 + .004, first = dither(frag);
	vec3 c = vec3(0.);
	for (int i = 0; i < 5; i++) {
		float a = ((float(i) + first) / 5. * 2. - 1.) * spread;
		vec3 m = r + vec3(a * .12, a, 0.);
		m.y = abs(m.y) + .0008;
		c += min(view(normalize(m), px, false), vec3(6.));
	}
	c /= 5.;
	float bent = .035 + .965 * pow(1. - clamp(dot(n, -rd), 0., 1.), 3.6);
	vec3 deep = mix(night(vec3(.0012, .0026, .0045)), ca * .006, .4) + air(vec2(.5, .7)) * .004;
	return vec4(c * bent * vec3(.88, .95, 1.) + deep * (1. - bent), 1.);
}`,
};

// The mountains' height over the plane (x to the right, y away from the eye).
const AURORA_LAND = `
vec3 slopes(vec2 p) {
	vec2 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6. - 15.) + 10.), g = 30. * f * f * (f * (f - 2.) + 1.);
	float a = hash(i), b = hash(i + vec2(1., 0.)), c = hash(i + vec2(0., 1.)), d = hash(i + 1.);
	return vec3(a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y, g * (vec2(b - a, c - a) + (a - b - c + d) * u.yx));
}
float height(vec2 p, int fine) {
	// A valley in the middle, a great peak on the right, a lower chain on the left; flat at the shore.
	float x = p.x / p.y, rise = smoothstep(6.5, 21., p.y);
	float crest = .38 + .95 * exp(-sq((x - .92) * 2.1)) + .62 * exp(-sq((x + 1.25) * 1.5)) + .30 * exp(-sq((x + .30) * 4.)) + .4 * smoothstep(1.5, 2.4, x);
	vec2 q = p * .17 + 7.3, d = vec2(0.); float a = 1., s = 0.;
	q += .35 * (vec2(slopes(q * 1.3).x, slopes(q * 1.3 + 40.).x) - .5);
	// Every finer layer is held back where the ground is steep already: ridges stay sharp and gullies run down.
	for (int i = 0; i < fine; i++) {
		vec3 n = slopes(q); float fold = 1. - abs(n.x * 2. - 1.);
		vec2 turn = n.yz * (n.x > .5 ? -2. : 2.);
		d += turn * a * .55;
		s += a * fold * fold / (1. + dot(d, d) * .55);
		q = mat2(1.6, -1.2, 1.2, 1.6) * q; a *= .46;
	}
	return max(s * 3.9 * crest * rise - .1 * (1. - rise), -.2);
}`;
for (const part of ["rise", "land"])
	SCENE_AURORA.parts[part] = SCENE_AURORA.parts[part].replace("LAND_SHAPE", AURORA_LAND).replace(/^\s*\n/gm, "");
