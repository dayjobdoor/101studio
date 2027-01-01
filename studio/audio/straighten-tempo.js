// Moves a played song onto a steady grid: beats land on the grid and the sound between them is stretched to fit.

function straightenTempo(chs, sampleRate, beats, beatOut, down = 0) {
	const length = chs[0].length;
	const firstBeat = beats[0];
	const firstLength = beats[1] - beats[0];
	const lead = Math.ceil(firstBeat / firstLength - 1e-6);
	const first = lead + mod(-(lead + down), 4);
	const last = beats.length - 1;
	const outTime = (time) => {
		let k;
		if (time <= firstBeat) k = (time - firstBeat) / firstLength;
		else if (time >= beats[last]) k = last + (time - beats[last]) / (beats[last] - beats[last - 1]);
		else {
			let low = 0;
			let high = last;
			while (high - low > 1) {
				const middle = (low + high) >> 1;
				beats[middle] <= time ? (low = middle) : (high = middle);
			}
			k = low + (time - beats[low]) / (beats[high] - beats[low]);
		}
		return (first + k) * beatOut;
	};
	const len = Math.round(outTime(length / sampleRate) * sampleRate);
	return {
		chs: timeStretch(chs, sampleRate, Math.max(1, len), (sample) => outTime(sample / sampleRate) * sampleRate),
		first,
	};
}
