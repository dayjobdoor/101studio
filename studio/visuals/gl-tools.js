// WebGL in few words for the visuals: programs that compile while the page goes on, pictures to draw into, and passes.

const SHADER_FAILED = "映像の準備に失敗しました: ";

class PictureKit {
	constructor(gl) {
		this.gl = gl;
		// Half floats can be drawn into with either; whole floats, for what must be exact, only with the first.
		this.exact = !!gl.getExtension("EXT_color_buffer_float");
		this.hdr = this.exact || !!gl.getExtension("EXT_color_buffer_half_float");
		this.smoothExact = !!gl.getExtension("OES_texture_float_linear");
		this.parallel = gl.getExtension("KHR_parallel_shader_compile");
		this.sources = new Map();
		this.programs = new Map();
		this.empty = gl.createVertexArray();
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
	}
	/** Makes a program known by `key`; it is compiled when asked for. */
	define(key, fragment, vertex = SCREEN_VERTEX_SHADER) {
		if (!this.sources.has(key)) this.sources.set(key, [vertex, fragment]);
	}
	begin(key) {
		const known = this.programs.get(key);
		if (known) return known;
		const { gl } = this;
		const program = gl.createProgram();
		const shaders = this.sources.get(key).map((source, i) => {
			const shader = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER);
			gl.shaderSource(shader, source);
			gl.compileShader(shader);
			gl.attachShader(program, shader);
			return shader;
		});
		gl.linkProgram(program);
		const entry = { program, shaders, inputs: null };
		this.programs.set(key, entry);
		return entry;
	}
	/** Whether a program can be used without the page waiting for it. Asking begins its compiling. */
	ready(key) {
		const entry = this.begin(key);
		if (entry.inputs) return true;
		if (this.parallel && !this.gl.getProgramParameter(entry.program, this.parallel.COMPLETION_STATUS_KHR))
			return false;
		this.need(key);
		return true;
	}
	need(key) {
		const entry = this.begin(key);
		if (entry.inputs) return entry;
		const { gl } = this;
		const { program, shaders } = entry;
		if (!gl.getProgramParameter(program, gl.LINK_STATUS))
			throw new Error(
				SHADER_FAILED +
					[...shaders.map((shader) => gl.getShaderInfoLog(shader)), gl.getProgramInfoLog(program)]
						.filter(Boolean)
						.join("\n")
						.slice(0, 600),
			);
		for (const shader of shaders) gl.deleteShader(shader);
		entry.shaders = null;
		entry.inputs = new Map();
		const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
		for (let i = 0; i < count; i++) {
			const { name, type } = gl.getActiveUniform(program, i);
			entry.inputs.set(name, { type, place: gl.getUniformLocation(program, name) });
		}
		return entry;
	}
	/** An empty texture. `kind`: "hdr" (half floats), "exact" (whole floats where the chip can draw them) or "bytes". */
	texture(width, height, kind = "hdr", { repeat = false, sharp = false } = {}) {
		const { gl } = this;
		const [inner, format, type] =
			kind === "bytes" || !this.hdr
				? [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE]
				: kind === "exact" && this.exact && (sharp || this.smoothExact)
					? [gl.RGBA32F, gl.RGBA, gl.FLOAT]
					: [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT];
		const texture = gl.createTexture();
		gl.bindTexture(gl.TEXTURE_2D, texture);
		const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
		const filter = sharp ? gl.NEAREST : gl.LINEAR;
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
		gl.texImage2D(gl.TEXTURE_2D, 0, inner, width, height, 0, format, type, null);
		return texture;
	}
	/** A table of even noise with `size` cells to a side, in 2 or 3 dimensions; the same one every time. */
	noise(size, dimensions) {
		const { gl } = this;
		const kind = dimensions === 3 ? gl.TEXTURE_3D : gl.TEXTURE_2D;
		const cells = new Uint8Array(size ** dimensions);
		let seed = 20011 + dimensions;
		for (let i = 0; i < cells.length; i++) {
			seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9;
			cells[i] = (seed ^ (seed >>> 13)) >>> 11;
		}
		const texture = gl.createTexture();
		gl.bindTexture(kind, texture);
		gl.texParameteri(kind, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
		gl.texParameteri(kind, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		if (dimensions === 3) gl.texImage3D(kind, 0, gl.R8, size, size, size, 0, gl.RED, gl.UNSIGNED_BYTE, cells);
		else gl.texImage2D(kind, 0, gl.R8, size, size, 0, gl.RED, gl.UNSIGNED_BYTE, cells);
		return texture;
	}
	/** A texture that can be drawn into, black at first. */
	target(width, height, kind, options) {
		const { gl } = this;
		const texture = this.texture(width, height, kind, options);
		const frame = gl.createFramebuffer();
		gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
		gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
		const target = { texture, frame, width, height };
		this.clear(target);
		return target;
	}
	/** Two targets, one to read while the other is drawn; `flip()` after each pass. */
	pair(width, height, kind, options) {
		const made = [this.target(width, height, kind, options), this.target(width, height, kind, options)];
		return {
			made,
			get old() {
				return made[0];
			},
			get next() {
				return made[1];
			},
			flip: () => made.reverse(),
		};
	}
	clear(target, color = [0, 0, 0, 1]) {
		const { gl } = this;
		gl.bindFramebuffer(gl.FRAMEBUFFER, target.frame);
		gl.clearColor(...color);
		gl.clear(gl.COLOR_BUFFER_BIT);
	}
	drop(...targets) {
		for (const target of targets.flatMap((one) => one?.made ?? one ?? [])) {
			this.gl.deleteTexture(target.texture);
			this.gl.deleteFramebuffer(target.frame);
		}
	}
	/**
	 * Draws with program `key` into `target` (null: the canvas, `size` its size). `values` are the program's inputs by name:
	 * a number, a list, a target or a texture. `points` draws so many points and `strips` so many ribbons of four corners
	 * instead of filling the picture; `add` adds their light to what is there.
	 */
	pass(key, target, values, { size, points = 0, strips = 0, add = false } = {}) {
		const { gl } = this;
		const { program, inputs } = this.need(key);
		gl.useProgram(program);
		let unit = 0;
		for (const [name, { type, place }] of inputs) {
			const value = values[name];
			if (type === gl.SAMPLER_2D) {
				gl.activeTexture(gl.TEXTURE0 + unit);
				gl.bindTexture(gl.TEXTURE_2D, value?.texture ?? value ?? null);
				gl.uniform1i(place, unit++);
			} else if (type === gl.SAMPLER_3D) {
				gl.activeTexture(gl.TEXTURE0 + unit);
				gl.bindTexture(gl.TEXTURE_3D, value);
				gl.uniform1i(place, unit++);
			} else if (value === undefined) continue;
			else if (type === gl.FLOAT) gl.uniform1f(place, value);
			else if (type === gl.FLOAT_VEC2) gl.uniform2fv(place, value);
			else if (type === gl.FLOAT_VEC3) gl.uniform3fv(place, value);
			else gl.uniform4fv(place, value);
		}
		gl.bindVertexArray(this.empty);
		gl.bindFramebuffer(gl.FRAMEBUFFER, target?.frame ?? null);
		gl.viewport(0, 0, target?.width ?? size[0], target?.height ?? size[1]);
		if (add) {
			gl.enable(gl.BLEND);
			gl.blendFunc(gl.ONE, gl.ONE);
		} else gl.disable(gl.BLEND);
		if (points) gl.drawArrays(gl.POINTS, 0, points);
		else if (strips) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, strips);
		else gl.drawArrays(gl.TRIANGLES, 0, 3);
	}
}
