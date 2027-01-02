// Recognizes a song by pairs of spectral peaks, which survive noise and room sound.

function fingerprint(x, sampleRate, speed = 1) {
	const rate = 11025;
	const length = Math.floor(((x.length / sampleRate) * rate) / speed);
	const y = new Float32Array(length);
	const stepSize = (sampleRate / rate) * speed;
	const width = Math.max(1, Math.round(stepSize));
	for (let i = 0; i < length; i++) {
		const position = (i * stepSize) | 0;
		let sum = 0;
		for (let k = 0; k < width; k++) sum += x[position + k] || 0;
		y[i] = sum / width;
	}
	const fftSize = 1024;
	const hop = 512;
	const fft = createFft(fftSize);
	const pts = [];
	const bandEdges = [4, 12, 24, 44, 80, 150, 280];
	let prev = null;
	for (let f = 0; f * hop + fftSize <= length; f++) {
		const spectrum = Float32Array.from(fft(y, f * hop));
		for (let b = 0; b + 1 < bandEdges.length; b++) {
			let bin = bandEdges[b];
			for (let i = bandEdges[b]; i < bandEdges[b + 1]; i++) if (spectrum[i] > spectrum[bin]) bin = i;
			if (
				spectrum[bin] > 0.02 &&
				spectrum[bin] >= spectrum[bin - 1] &&
				spectrum[bin] >= spectrum[bin + 1] &&
				(!prev || spectrum[bin] > prev[bin] * 1.05)
			)
				pts.push([f, bin]);
		}
		prev = spectrum;
	}
	const hashes = [];
	const times = [];
	for (let i = 0; i < pts.length; i++) {
		let fan = 0;
		for (let j = i + 1; j < pts.length && fan < 6; j++) {
			const gap = pts[j][0] - pts[i][0];
			if (gap < 2) continue;
			if (gap > 40) break;
			hashes.push(pts[i][1] * 2 ** 15 + pts[j][1] * 2 ** 6 + gap);
			times.push(pts[i][0]);
			fan++;
		}
	}
	return { h: Uint32Array.from(hashes), t: Uint16Array.from(times) };
}

/**
 * The times of a print, in order. They are kept in 16 bits, which begin anew after 50 minutes: each time that is smaller than
 * the one before it has gone round once more.
 */
function printTimes(print) {
	let round = 0;
	return Array.from(print.t, (time, i) => {
		if (i && time < print.t[i - 1]) round += 65536;
		return time + round;
	});
}

/** More than any time in a song, so that a vote can hold the song and the time in one number. */
const VOTE_SONG = 2 ** 24;
// `book`: Map of hash -> [song, time, song, time, ...]. Votes for one song only pile up at one time offset when it is that song.
function recognizeSong(book, x, sampleRate) {
	let best = { n: 0 };
	let second = 0;
	const seen = new Map();
	for (const speed of [1, 0.98, 1.02, 0.96, 1.04, 0.94, 1.06, 0.99, 1.01]) {
		const print = fingerprint(x, sampleRate, speed);
		const votes = new Map();
		for (let i = 0; i < print.h.length; i++) {
			const entries = book.get(print.h[i]);
			if (entries)
				for (let k = 0; k < entries.length; k += 2) {
					const key = entries[k] * VOTE_SONG + ((entries[k + 1] - print.t[i] + 32768) >> 1);
					votes.set(key, (votes.get(key) || 0) + 1);
				}
		}
		for (const [vote, count] of votes) {
			const song = Math.floor(vote / VOTE_SONG);
			if (count > (seen.get(song) || 0)) seen.set(song, count);
			if (count > best.n)
				best = {
					n: count,
					song,
					speed: speed,
					at: (((vote % VOTE_SONG) * 2 - 32768) * 512) / 11025,
					of: print.h.length,
				};
		}
	}
	for (const [songIndex, count] of seen) if (songIndex !== best.song) second = Math.max(second, count);
	return { ...best, second, sure: best.n >= 12 && best.n > second * 1.8 };
}
