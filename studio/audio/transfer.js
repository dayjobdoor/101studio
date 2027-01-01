// Lists the buffers of a job's result, so that the worker can hand them over without copying.

const transferablesOf = (result) =>
	[
		...(result.dec
			? [result.dec, result.hits, result.wave.full, result.wave.low, result.wave.mid, result.wave.high]
			: []),
		...(result.chs || []),
		...Object.values(result.parts || {}).flat(),
		...(result.t && result.h ? [result.h, result.t] : []),
	].map((array) => array.buffer);
