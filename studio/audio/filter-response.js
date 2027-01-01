// A filter's gain in dB at one frequency, computed as the audio engine does. Used for drawing curves.

function filterResponseDb(type, f0, Q, G, f, sampleRate) {
	if (f0 >= sampleRate / 2 && type === "lowpass") return 0;
	const w = (2 * Math.PI * Math.min(f0, sampleRate / 2 - 1)) / sampleRate;
	const c = Math.cos(w);
	const s = Math.sin(w);
	const A = 10 ** (G / 40);
	const q = s / (2 * Q);
	const qd = s / (2 * 10 ** (Q / 20));
	const h = (s / 2) * Math.SQRT2;
	const k = 2 * h * Math.sqrt(A);
	let numerator;
	let denominator;
	if (type === "lowpass") {
		numerator = [(1 - c) / 2, 1 - c, (1 - c) / 2];
		denominator = [1 + qd, -2 * c, 1 - qd];
	} else if (type === "highpass") {
		numerator = [(1 + c) / 2, -1 - c, (1 + c) / 2];
		denominator = [1 + qd, -2 * c, 1 - qd];
	} else if (type === "peaking") {
		numerator = [1 + q * A, -2 * c, 1 - q * A];
		denominator = [1 + q / A, -2 * c, 1 - q / A];
	} else if (type === "lowshelf") {
		numerator = [A * (A + 1 - (A - 1) * c + k), 2 * A * (A - 1 - (A + 1) * c), A * (A + 1 - (A - 1) * c - k)];
		denominator = [A + 1 + (A - 1) * c + k, -2 * (A - 1 + (A + 1) * c), A + 1 + (A - 1) * c - k];
	} else {
		numerator = [A * (A + 1 + (A - 1) * c + k), -2 * A * (A - 1 + (A + 1) * c), A * (A + 1 + (A - 1) * c - k)];
		denominator = [A + 1 - (A - 1) * c + k, 2 * (A - 1 - (A + 1) * c), A + 1 - (A - 1) * c - k];
	}
	const z = (2 * Math.PI * Math.min(f, sampleRate / 2)) / sampleRate;
	const squaredMagnitude = ([x, y, v]) => {
		const re = x + y * Math.cos(z) + v * Math.cos(2 * z);
		const im = y * Math.sin(z) + v * Math.sin(2 * z);
		return re * re + im * im;
	};
	return (
		10 * Math.log10(Math.max(1e-12, squaredMagnitude(numerator)) / Math.max(1e-12, squaredMagnitude(denominator)))
	);
}
