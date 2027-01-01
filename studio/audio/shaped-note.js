// Renders one oscillator of a melody note with its own envelope and filter.

const SYNTH_DEFAULTS = { at: 7, de: 400, su: 1, re: 120, cut: 0, res: 0, env: 1, det: 1, vib: 0, vr: 5.5, lv: 0 };

function synthNoteShaped(dur, type, cut, det, frequency, shape) {
	const at = (shape.at / 1000) * SAMPLE_RATE;
	const decay = (shape.de / 1000) * SAMPLE_RATE;
	const held = Math.max(1, (dur * SAMPLE_RATE) | 0);
	const re = Math.max(32, ((shape.re / 1000) * SAMPLE_RATE) | 0);
	const total = held + re;
	const samples = new Float32Array(total);
	const detuned = frequency * 2 ** ((det * shape.det) / 1200);
	let phase = 0;
	let state1 = 0;
	let state2 = 0;
	let filterG = 0;
	let filterH = 0;
	let filterK = 0;
	let phaseStep = detuned / SAMPLE_RATE;
	let envelope = 0;
	const lvl = (i) => (i < at ? i / at : shape.su + (1 - shape.su) * Math.exp((-(i - at) / decay) * 3));
	const end = lvl(held);
	for (let i = 0; i < total; i++) {
		if (i % 32 === 0) {
			const cutoff = Math.min(
				SAMPLE_RATE * 0.45,
				Math.max(40, cut * 2 ** shape.cut * 0.35 ** (shape.env * (1 - Math.exp((-i / decay) * 2)))),
			);
			filterG = Math.tan((Math.PI * cutoff) / SAMPLE_RATE);
			filterK = 2 - 1.92 * shape.res;
			filterH = 1 / (1 + filterG * (filterG + filterK));
			phaseStep =
				(detuned *
					2 **
						((shape.vib *
							Math.sin((2 * Math.PI * shape.vr * i) / SAMPLE_RATE) *
							Math.min(1, (i / SAMPLE_RATE) * 4)) /
							1200)) /
				SAMPLE_RATE;
		}
		phase += phaseStep;
		if (phase >= 1) phase -= 1;
		let value;
		if (type === "saw") {
			value = 2 * phase - 1;
			if (phase < phaseStep) {
				const x = phase / phaseStep;
				value -= x + x - x * x - 1;
			} else if (phase > 1 - phaseStep) {
				const x = (phase - 1) / phaseStep;
				value -= x * x + x + x + 1;
			}
		} else value = type === "sine" ? Math.sin(2 * Math.PI * phase) : 4 * Math.abs(phase - 0.5) - 1;
		const y0 = value - state2;
		const y1 = filterH * state1 + filterG * filterH * y0;
		const low = state2 + filterG * y1;
		state1 = 2 * y1 - state1;
		state2 = 2 * low - state2;
		envelope = i < held ? lvl(i) : end * (1 - (i - held) / re) ** 2;
		samples[i] = low * envelope;
	}
	return samples;
}
