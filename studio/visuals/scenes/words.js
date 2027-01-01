// The words themselves as the picture: the sung line, or the song's name, cut from metal and standing on a wet floor in
// smoke. Letters come one after another out of the depth; the kick pushes them towards the eye, the beat runs through them
// from the first to the last, and echoes of their outline, bent from light, lead away behind them.
//
// The letters are drawn once on a sheet; from it the chip works out how far every place is from the nearest edge. With
// that they are true solids: their edges are cut at an angle, they are mirrored in the floor and stand in each other's way.

const SCENE_WORDS = {
	id: "words",
	name: "歌詞",
	note: "歌詞や曲名が、立体の文字になる",
	steady: 0.6,
	light: 1.05,
	ownWords: true,
	parts: {
		// Where an edge runs through a point of the sheet, finer than its points: z is the letter it belongs to, w the way
		// the edge faces, as an angle from 1 up.
		edges: postShader(`uniform sampler2D Words;
// Softened over a point's width: the edge's slope is then even, and slanted edges come out straight.
float ink(vec2 d) {
	vec2 e = .5 / vec2(textureSize(Words, 0)) * 1.35, at = vec2(q.x, 1. - q.y) + d;
	return (textureLod(Words, at + e, 0.).r + textureLod(Words, at - e, 0.).r + textureLod(Words, at + vec2(e.x, -e.y), 0.).r + textureLod(Words, at + vec2(-e.x, e.y), 0.).r) * .25;
}
void main() {
	vec2 e = fwidth(q);
	float a = ink(vec2(-e.x, -e.y)), b = ink(vec2(e.x, -e.y)), c = ink(vec2(-e.x, e.y)), d = ink(e);
	// The way it faces from the wide neighborhood, how steep it is from right here.
	vec2 g = vec2(b + d - a - c + 2. * (ink(vec2(e.x, 0.)) - ink(vec2(-e.x, 0.))), a + b - c - d + 2. * (ink(vec2(0., -e.y)) - ink(vec2(0., e.y))));
	float wide = length(g);
	g /= max(wide, 1e-4);
	vec2 half_ = vec2(g.x, -g.y) * e * .5;
	float steep = ink(half_) - ink(-half_);
	float here = ink(vec2(0.));
	vec2 off = g * clamp((.5 - here) / max(steep, .05), -.9, .9);
	// The edge lies here when ink and paper meet between this point and the next one along its slope.
	bool near = wide > .3 && (here - .5) * (ink(half_ * (here > .5 ? -2. : 2.)) - .5) <= 0.;
	vec4 w = textureLod(Words, vec2(q.x, 1. - q.y), 0.);
	if (w.r < .1) w = textureLod(Words, vec2(q.x, 1. - q.y) + half_ * 2., 0.);
	o = near ? vec4(gl_FragCoord.xy + off, w.g / max(w.r, .02), 5. + atan(g.y, g.x)) : vec4(-9999., -9999., 0., 0.);
}`),
		// Each point asks others ever nearer which edge they know, and keeps the nearest.
		jump: postShader(`uniform sampler2D S; uniform float stride;
void main() {
	ivec2 p = ivec2(gl_FragCoord.xy), last = textureSize(S, 0) - 1;
	vec4 best = vec4(-9999., -9999., 0., 0.); float least = 1e12;
	for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
		vec4 c = texelFetch(S, clamp(p + ivec2(x, y) * int(stride), ivec2(0), last), 0);
		vec2 d = c.xy - gl_FragCoord.xy; float l = dot(d, d);
		if (c.w > .5 && l < least) { least = l; best = c; }
	}
	o = best;
}`),
		// The distance in the scene's own measure, less than nothing inside a letter; and the nearest letter.
		field: postShader(`uniform sampler2D S, Words; uniform float unit;
void main() {
	vec4 c = texelFetch(S, ivec2(gl_FragCoord.xy), 0);
	// Measured to the edge's own line, not to a point of it: else a round edge would be a row of facets.
	vec2 to = c.xy - gl_FragCoord.xy, face = vec2(cos(c.w - 5.), sin(c.w - 5.));
	float d = c.w > .5 ? length(vec2(dot(to, face), max(abs(to.x * face.y - to.y * face.x) - .8, 0.))) : 4000.;
	o = vec4(min(d * unit, 4.) * (textureLod(Words, vec2(q.x, 1. - q.y), 0.).r > .5 ? -1. : 1.), c.z, 0., 1.);
}`),
	},
	// Metal: how large the letters are, those of the second line, the share of the first and the height of the floor.
	inputs: "uniform sampler2D Words, Field; uniform float Since, Count; uniform vec4 Cut;",
	paint: `
vec2 sheet(vec2 p) { return (R.x < R.y ? p * vec2(.5, .5 * R.x / R.y) / .82 : p * vec2(.5 * R.y / R.x, .5)) + .5; }
// Distance to the letters' outline at a place of their sheet, and which letter it is (0 to 1).
vec2 outline(vec2 p) {
	vec2 q = sheet(p), c = clamp(q, .002, .998), over = abs(q - c) * (R.x < R.y ? vec2(1.64, 1.64 * R.y / R.x) : vec2(2. * R.x / R.y, 2.));
	vec2 f = textureLod(Field, c, 0.).rg;
	return vec2(f.x + length(over), f.y);
}
float ink(vec2 p, float blur) {
	vec2 q = sheet(p);
	return textureLod(Words, vec2(q.x, 1. - q.y), blur).r;
}
float sizeOf(float n) { return n < Cut.z ? Cut.x : Cut.y; }
// How far a letter has come: 0 before its turn, 1 when it stands.
float come(float n) { return smoothstep(0., .26, Since - n * min(Count * .030, .55)); }
// The beat runs through the letters from the first to the last.
float wavefront(float n) { return exp(-sq((n * 1.15 - fract(Bt) * 1.7 + .12) * 6.)); }
float forth(float n) { float c = 1. - come(n); return c * c * .9 - (.10 * K + .055 * wavefront(n) * (.25 + B)) * min(Cut.x * 3., 1.); }
float deep, front;
// The edges of the large letters are cut at an angle; the small ones are plain.
float bevelOf(float size) { return size < Cut.x - .001 ? 0. : size * .036; }
float solid(vec3 p) {
	vec2 f = outline(p.xy);
	float size = sizeOf(f.y), c = come(f.y), thick = deep * size / Cut.x, cut = bevelOf(size);
	// A letter grows from its bones outward while it comes.
	float d = f.x + (1. - c) * size * .16, z = p.z - forth(f.y);
	float w = abs(z - thick * .5) - thick * .5;
	float body = max(max(d, w), (d + w + cut) * .7071);
	// Beside it may stand a letter that is farther forth: no step goes past the border between them.
	float other = max(abs(f.x), max(front - p.z, p.z - deep - .9));
	return min(body, other + .012);
}
// The way a place of the letters faces: front, cut edge or side, with a hair's breadth of roundness between them.
vec3 normalAt(vec3 p, vec2 f) {
	float size = sizeOf(f.y), thick = deep * size / Cut.x, cut = bevelOf(size), z = p.z - forth(f.y) - thick * .5, w = abs(z) - thick * .5;
	vec2 e = vec2(max(size * .017, .0024), 0.);
	vec2 g = vec2(outline(p.xy + e.xy).x - outline(p.xy - e.xy).x, outline(p.xy + e.yx).x - outline(p.xy - e.yx).x);
	g /= max(length(g), 1e-5);
	vec3 way = vec3(f.x, w, (f.x + w + cut) * .7071), share = exp((way - max(way.x, max(way.y, way.z))) / (size * .0035));
	float s = sign(z);
	return normalize(share.x * vec3(g, 0.) + share.y * vec3(0., 0., s) + share.z * step(1e-5, cut) * vec3(g, s) * .7071);
}
float strip(float x, float wide, float soft) { return smoothstep(wide + soft, wide - soft, abs(x)); }
// What stands around the letters to be mirrored: a wide soft light over the eye, a bright one above, a colored one on
// either side, and darkness below.
vec3 stageAt(vec3 r, vec3 a, vec3 b) {
	vec3 c = mix(a, b, smoothstep(-.8, .8, r.x)) * (.05 + .10 * smoothstep(-.6, .1, r.y));
	c += vec3(1., .97, .93) * smoothstep(-.42, .42, r.y + .3 * r.x) * smoothstep(.0, -.7, r.z) * .62;
	c += vec3(1., .98, .95) * strip(r.y - .66 - .1 * r.x, .13, .05) * 3.6;
	c += (a + .06) * strip(r.x + .72 + .15 * r.y, .11, .04) * (4. + 5. * K) + (b + .06) * strip(r.x - .74 + .12 * r.y, .11, .04) * (4. + 5. * S);
	return c;
}
// The light of one place of the letters.
vec3 metal(vec3 p, vec3 rd, vec3 a, vec3 b, bool fine) {
	vec2 f = outline(p.xy);
	vec3 n = normalAt(p, f), at = n;
	float size = sizeOf(f.y), z = (p.z - forth(f.y)) / (deep * size / Cut.x), face = smoothstep(.93, .99, -n.z), side = smoothstep(.35, .1, abs(n.z));
	vec3 tint = mix(vec3(1.), mix(a, b, smoothstep(-1., 1., p.x)) / (max(luma(mix(a, b, smoothstep(-1., 1., p.x))), .12) * 2.) , .24);
	if (fine) {
		// Brushed across: fine lines, some deeper, that bend the light up and down.
		float lines = noise(vec2(p.x * 5. + f.y * 97., p.y * 210.)) + .6 * noise(vec2(p.x * 13., p.y * 470. + 31.)) - .8;
		float worn = noise(p.xy * 9.) * .5 + noise(p.xy * 31.) * .5;
		at = normalize(n + face * vec3((worn - .5) * .05, lines * .17, 0.) + (1. - face) * (worn - .5) * .10);
	}
	vec3 r = reflect(rd, at), v = -rd;
	float edge = pow(1. - max(dot(n, v), 0.), 5.);
	vec3 c = stageAt(r, a, b) * mix(vec3(.80), vec3(1.), edge) * tint;
	// The face keeps a light of its own, so that it can be read whatever it mirrors.
	float lit = .25 + .16 * smoothstep(-.7, .7, p.y);
	c = mix(c, c * .95 + tint * lit, face);
	// A band of light passes over the faces with each bar, and each letter answers when the beat reaches it.
	float band = p.x * .8 + p.y * .5 + 1.9 - fract(Bt / 4.) * 4.6;
	c += tint * (face * .5 + .9) * exp(-sq(band * (face > .5 ? 3.4 : 2.2))) * .55 * (.3 + E);
	c += tint * (.30 * K + .55 * wavefront(f.y) * (.2 + B)) * (.35 + .65 * face);
	c += mix(a, vec3(1.), .5) * 1.8 * exp(-max(Since - f.y * min(Count * .030, .55) - .15, 0.) * 6.) * step(.001, come(f.y));
	// The sides are lacquer: dark, with the colored lamps on them, and a line of light set in near their back.
	vec3 lacquer = stageAt(reflect(rd, n), a, b) * (.10 + .75 * edge) + mix(a, b, .5 - .5 * n.x) * .05 * (1. + n.y);
	float groove = exp(-sq((z - .80) * 13.)), spill = exp(-abs(z - .80) * 4.5);
	vec3 neon = mix(a, b, smoothstep(-1.1, 1.1, p.x));
	lacquer += neon * (groove * 5. + spill * .45) * (.35 + .55 * E + 1.3 * K);
	c = mix(c, lacquer, side);
	// Letters that stand close take the light from each other.
	float room = clamp(outline(p.xy + n.xy * size * .10).x / (size * .10), 0., 1.);
	return c * mix(1., .35 + .65 * room, 1. - face);
}
float march(vec3 ro, vec3 rd, int steps) {
	// Only the slice of space the letters stand in.
	float near = max((front - ro.z) / rd.z, 0.), far = (deep + .9 - ro.z) / rd.z, t = near;
	if (far < 0.) return -1.;
	for (int i = 0; i < steps; i++) {
		float d = solid(ro + rd * t);
		if (d < .0006) return t;
		t += d;
		if (t > far) break;
	}
	return -1.;
}
// The smoke behind, two lamps in it, and the echoes of the outline.
vec3 behind(vec3 ro, vec3 rd, vec3 a, vec3 b, float eyes) {
	vec2 far = (ro + rd * ((2.6 - ro.z) / rd.z)).xy * .5;
	float s = fbm(vec3(far * 1.3 + vec2(T * .035, 0.), mod(T * .05, 64.))), s2 = fbm(vec3(far * 3.1 - vec2(T * .05, s * 1.4), mod(T * .07, 64.) + 5.));
	float thick = .05 + 1.9 * smoothstep(.12, .62, s * (.35 + s2));
	vec2 la = far - vec2(-.95, .42), lb = far - vec2(1.05, .1);
	vec3 c = (a * (.17 * exp(-dot(la, la) * 1.7) + .30 / (1. + 45. * dot(la, la))) * (.35 + .9 * B) + b * (.15 * exp(-dot(lb, lb) * 1.6) + .28 / (1. + 45. * dot(lb, lb))) * (.35 + .9 * M)) * thick;
	c += vec3(.0015, .002, .004) + mix(a, b, .5 + .3 * far.x) * .012 * thick;
	// The wave of the sound as a thread through the smoke.
	float line = abs(far.y - .05 - .26 * wave(far.x * .22 + .5) * smoothstep(1.9, .2, abs(far.x)));
	c += mix(a, b, .5 + .3 * far.x) * (.0014 / (.0014 + line * line * 1.6)) * .06 * (.2 + 1.6 * E) * eyes;
	// Each echo a beat's share later and farther: bent tubes of light, softer the farther they are.
	for (int k = eyes > .9 ? 3 : 0; k > 0; k--) {
		float f = float(k), z = deep + 1.05 * f + 1.05 * fract(Bt) - .65, t = (z - ro.z) / rd.z, loud = past(.10, clamp(f * .12, 0., 1.));
		vec2 e = outline((ro + rd * t).xy);
		float x = abs(e.x) / (Cut.x * .012 * (1. + .35 * f)), tube = exp(-x * x) * come(e.y) + .07 / (1. + x * x * .06);
		c += pal(Sec * .33 + f * .11) * tube * (.05 + .85 * loud * loud) * exp(-f * .50) * smoothstep(.1, 1., z - deep) * .6 * smoothstep(.10, .34, Cut.x);
	}
	return c;
}
vec4 paint(vec2 frag) {
	vec2 u = centered(frag);
	float yaw = .32 * sin(T * .23), pitch = .10 + .07 * sin(T * .31 + 1.), first = dither(frag);
	// The eye turns around the words, always a little above their floor: the ray in their own space.
	vec3 ro = vec3(0., 0., -2.75 + .13 * K), rd = normalize(vec3(u, 2.5));
	ro.yz *= rot(-pitch); rd.yz *= rot(-pitch); ro.xz *= rot(yaw); rd.xz *= rot(yaw);
	deep = Cut.x * (.30 + .10 * B + .16 * K); front = -.17 * min(Cut.x * 3., 1.) - .01;
	vec3 a = pal(Sec * .33 + .02), b = pal(Sec * .33 + .36), c;
	float t = march(ro, rd, 56), ground = rd.y < -.001 ? (Cut.w - ro.y) / rd.y : 1e4, end;
	if (t > 0. && t < ground) { c = metal(ro + rd * t, rd, a, b, true); end = t; }
	else {
		c = behind(ro, rd, a, b, 1.);
		end = 4.;
		if (ground < 40.) {
			// Wet stone: pools that mirror and dry places that only shine.
			vec3 p = ro + rd * ground;
			float wet = smoothstep(.35, .62, fbm(p.xz * 1.7 + 7.)), grit = noise(p.xz * 60.) * .6 + noise(p.xz * 150.) * .4;
			vec2 swell = vec2(noise(p.xz * vec2(5., 9.) + T * .3) - .5, noise(p.xz * vec2(5., 9.) - T * .25 + 40.) - .5) * (.012 + .016 * K) + (grit - .5) * mix(.022, .0004, wet);
			vec3 m = normalize(vec3(swell.x, 1., swell.y)), r = reflect(rd, m);
			float shine = (.05 + .95 * pow(1. - max(-dot(rd, m), 0.), 5.)) * mix(.55, 1., wet), t2 = march(p, r, 34);
			vec3 seen = t2 > 0. ? metal(p + r * t2, r, a, b, false) : behind(p, r, a, b, .4);
			// Light of the letters on the stone in front of them and behind.
			vec2 e = outline(vec2(p.x, Cut.w + .03));
			float off = length(vec2(max(e.x, 0.), max(abs(p.z - deep * .5) - deep * .5, 0.)));
			vec3 pool = mix(a, b, smoothstep(-1.1, 1.1, p.x)) * exp(-off * 5.) * (.10 + .16 * E + .5 * K) * (p.z > 0. ? 1. : .55);
			vec3 stone = seen * (shine * .85 + .04 * wet) * (t2 > 0. ? exp(-t2 * .3) : 1.) + pool * (.35 + .65 * grit) * mix(1., .4, wet);
			// The letters keep the light from the stone they stand on.
			stone *= mix(1., .25, exp(-off * 34.));
			c = mix(c, stone, exp(-max(ground - 2.2, 0.) * .32));
			end = ground;
		}
	}
	// A lamp behind the letters: they cut its light into shafts that reach towards the eye.
	vec3 lamp = vec3(.5 * sin(T * .17), .62, 2.2);
	float shafts = 0.;
	for (int i = 0; i < 9; i++) {
		float s = mix(1.35, 3.1, (float(i) + first) / 9.);
		if (s > end) break;
		vec3 p = ro + rd * s, l = lamp - p;
		vec2 x = p.xy + l.xy * ((deep - p.z) / l.z);
		shafts += (p.z < deep ? 1. - ink(x, 1.5) : 1.) / (.35 + 3. * dot(x - lamp.xy, x - lamp.xy));
	}
	float haze = .35 + .9 * noise(vec3(u * 1.6 + yaw * 2., mod(T * .16, 64.)));
	c += mix(mix(a, b, .5 + .5 * sin(T * .17)), vec3(1.), .18) * shafts / 9. * haze * (.05 + .06 * E + .10 * K);
	return vec4(c, 1.);
}`,
	simulate(kit) {
		const { gl } = kit;
		const canvas = document.createElement("canvas");
		const sheet = kit.texture(8, 8, "bytes");
		gl.bindTexture(gl.TEXTURE_2D, sheet);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
		const targets = [];
		let drawn = null;
		let since = 0;
		let last = null;
		let cut = { count: 1, big: 0.5, small: 0.1, share: 1, floor: -0.5 };
		/** Works out the distances to the letters' edges, once for each words. */
		const measure = () => {
			const width = canvas.width * FIELD_SHARE;
			const height = Math.round(canvas.height * FIELD_SHARE);
			const known = kit.pair(width, height, "exact", { sharp: true });
			kit.pass("words:edges", known.next, { Words: sheet });
			known.flip();
			for (let stride = 512; stride >= 1; stride /= 2) {
				kit.pass("words:jump", known.next, { S: known.old, stride });
				known.flip();
			}
			kit.drop(...targets.splice(0));
			targets.push(kit.target(width, height));
			const unit = canvas.width > canvas.height ? 2 / height : 1.64 / width;
			kit.pass("words:field", targets[0], { S: known.old, Words: sheet, unit });
			kit.drop(known);
		};
		return {
			targets,
			forget: () => gl.deleteTexture(sheet),
			pictures: () => ({
				Words: sheet,
				Field: targets[0],
				Since: since,
				Count: cut.count,
				Cut: [cut.big, cut.small, cut.share, cut.floor],
			}),
			step({ words, screen, T: time }) {
				since += last == null ? 0 : Math.max(0, time - last);
				last = time;
				const key = `${words}|${(screen[0] / screen[1]).toFixed(2)}`;
				if (drawn === key) return;
				drawn = key;
				since = 0;
				cut = drawLetterSheet(canvas, words, screen[0] / screen[1]);
				gl.bindTexture(gl.TEXTURE_2D, sheet);
				gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
				gl.generateMipmap(gl.TEXTURE_2D);
				measure();
			},
		};
	},
};
/** The distances are smooth: they need fewer points than the sheet they come from. */
const FIELD_SHARE = 0.75;

/**
 * Draws words as large as they fit: how much ink there is in red, which letter it belongs to in green. Answers
 * how many letters there are, and in the scene's measure how large they are and where the floor under them is.
 */
function drawLetterSheet(canvas, words, aspect) {
	canvas.width = aspect > 1 ? 2048 : Math.round(2048 * aspect);
	canvas.height = Math.round(canvas.width / aspect);
	const pen = canvas.getContext("2d");
	pen.fillStyle = "#000";
	pen.fillRect(0, 0, canvas.width, canvas.height);
	const [big, small = ""] = words.split("\n");
	const font = (size, weight = 800) =>
		`${weight} ${size}px "Hiragino Sans","Hiragino Kaku Gothic ProN","SF Pro Display",-apple-system,"Noto Sans JP",sans-serif`;
	const [roomX, roomY] = [canvas.width * 0.84, canvas.height * (small ? 0.62 : 0.74)];
	let size = Math.min(canvas.height * 0.46, canvas.width * 0.34);
	let lines = [];
	for (; size > 24; size *= 0.94) {
		pen.font = font(size);
		lines = wrapWords(big, roomX, (part) => pen.measureText(part).width);
		// A line of one or two characters left over reads badly: smaller letters are better.
		const lone = lines.length > 1 && lines.at(-1).length < 3 && big.length > 4;
		if (lines.length * size * 1.16 <= roomY && !lone && lines.every((line) => pen.measureText(line).width <= roomX))
			break;
	}
	const letters = [...lines.join(""), ...small];
	let n = 0;
	const write = (line, y) => {
		const wide = pen.measureText(line).width;
		let before = "";
		pen.textAlign = "left";
		for (const letter of line) {
			pen.fillStyle = `rgb(255 ${Math.round((n++ / Math.max(1, letters.length)) * 250)} 0)`;
			pen.fillText(letter, (canvas.width - wide) / 2 + pen.measureText(before).width, y);
			before += letter;
		}
	};
	pen.textBaseline = "alphabetic";
	const step = size * 1.16;
	const smallSize = small ? Math.max(26, Math.min(size * 0.26, roomX / Math.max(8, small.length))) : size;
	const under = small ? size * 0.3 : 0;
	const top = canvas.height / 2 - ((lines.length - 1) * step + under) / 2 + size * 0.36;
	lines.forEach((line, i) => write(line, top + i * step));
	if (small) {
		pen.font = font(smallSize, 600);
		write(small, top + (lines.length - 1) * step + size * 0.26 + under);
	}
	const unit = aspect > 1 ? 2 / canvas.height : 1.64 / canvas.width;
	const bottom = top + (lines.length - 1) * step + (small ? size * 0.26 + under + smallSize * 0.3 : size * 0.26);
	return {
		count: Math.max(1, letters.length),
		big: size * unit,
		small: smallSize * unit,
		// As the sheet has it: 250 of 255 at most.
		share: small ? ((n - [...small].length - 0.5) / letters.length) * (250 / 255) : 2,
		floor: (canvas.height / 2 - bottom) * unit,
	};
}
