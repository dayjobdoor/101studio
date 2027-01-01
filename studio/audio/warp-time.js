// Bends a song to new beat times: the sound at `inT[k]` seconds moves to `outT[k]`.

function warpTime(chs, sampleRate, inT, outT) {
	const last = inT.length - 1;
	const movedTime = (time) => {
		let low = 0;
		let high = last;
		if (time <= inT[0]) return outT[0] + (time - inT[0]);
		if (time >= inT[last]) return outT[last] + (time - inT[last]);
		while (high - low > 1) {
			const middle = (low + high) >> 1;
			inT[middle] <= time ? (low = middle) : (high = middle);
		}
		return outT[low] + ((time - inT[low]) / (inT[high] - inT[low])) * (outT[high] - outT[low]);
	};
	return timeStretch(
		chs,
		sampleRate,
		Math.max(1, Math.round(movedTime(chs[0].length / sampleRate) * sampleRate)),
		(time) => movedTime(time / sampleRate) * sampleRate,
	);
}
