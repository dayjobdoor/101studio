// The Fourier transform of a fixed size, in place on [re, im]. `direction` 1 forward, -1 back (not divided by the size).

const fourierTables = new Map();

function fourierOf(size) {
	const made = fourierTables.get(size);
	if (made) return made;
	const cos = new Float64Array(size / 2);
	const sin = new Float64Array(size / 2);
	const reversed = new Uint32Array(size);
	for (let i = 0; i < size / 2; i++) {
		cos[i] = Math.cos((2 * Math.PI * i) / size);
		sin[i] = Math.sin((2 * Math.PI * i) / size);
	}
	for (let i = 1, j = 0; i < size; i++) {
		let bit = size >> 1;
		for (; j & bit; bit >>= 1) j ^= bit;
		j ^= bit;
		reversed[i] = j;
	}
	const transform = (re, im, direction) => {
		for (let i = 1; i < size; i++) {
			const j = reversed[i];
			if (i >= j) continue;
			const [realPart, imaginaryPart] = [re[i], im[i]];
			re[i] = re[j];
			im[i] = im[j];
			re[j] = realPart;
			im[j] = imaginaryPart;
		}
		for (let span = 2; span <= size; span <<= 1) {
			const half = span >> 1;
			const stride = size / span;
			for (let block = 0; block < size; block += span)
				for (let k = 0; k < half; k++) {
					const c = cos[k * stride];
					const s = -direction * sin[k * stride];
					const a = block + k;
					const b = a + half;
					const u = re[b] * c - im[b] * s;
					const v = re[b] * s + im[b] * c;
					re[b] = re[a] - u;
					im[b] = im[a] - v;
					re[a] += u;
					im[a] += v;
				}
		}
	};
	fourierTables.set(size, transform);
	return transform;
}
