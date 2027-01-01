// Automation playback: straight between points as the line is drawn (by octaves for a frequency), constant before the first
// and after the last.

const AUTOMATION_TARGETS = {
	vol: {
		l: "音量",
		min: 0,
		max: 1.5,
		def: 1,
		f: (value) => (value <= 0.001 ? "−∞" : signed((20 * Math.log10(value)).toFixed(1)) + " dB"),
		p: (channel) => channel.au.gain,
	},
	pan: {
		l: "パン",
		min: -1,
		max: 1,
		def: 0,
		f: (value) => (value ? (value < 0 ? "L" : "R") + Math.round(Math.abs(value) * 100) : "中央"),
		p: (channel) => channel.p.pan,
	},
	lp: {
		l: "明るさ",
		min: 150,
		max: 20000,
		def: 20000,
		log: true,
		f: (value) =>
			value >= 19900 ? "全開" : value >= 1000 ? (value / 1000).toFixed(1) + " kHz" : Math.round(value) + " Hz",
		p: (channel) => channel.lp.frequency,
	},
	es: {
		l: "エコー",
		min: 0,
		max: 1,
		def: 0,
		f: (value) => Math.round(value * 100) + "%",
		p: (channel) => channel.es.gain,
	},
};

/** The line's value at a beat. Where a target is drawn by octaves (`log`), the line is straight by octaves too. */
const automationAt = (pts, beat, log = false) => {
	if (beat <= pts[0][0]) return pts[0][1];
	for (let i = 1; i < pts.length; i++)
		if (beat <= pts[i][0]) {
			const [fromBeat, fromValue] = pts[i - 1];
			const [toBeat, toValue] = pts[i];
			if (toBeat - fromBeat < 1e-6) return toValue;
			const share = (beat - fromBeat) / (toBeat - fromBeat);
			return log ? fromValue * (toValue / fromValue) ** share : fromValue + (toValue - fromValue) * share;
		}
	return pts.at(-1)[1];
};

function scheduleAutomation(strip, from, till, when) {
	const spb = secondsPerBeat();
	for (const track of tracks())
		for (const target in AUTOMATION_TARGETS) {
			const pts = track.auto?.[target];
			const channel = pts?.length && strip(track.id);
			if (!channel) continue;
			const { log, min, p: paramOf } = AUTOMATION_TARGETS[target];
			const param = paramOf(channel);
			// By octaves there is no way to nothing: a value below the target's lowest counts as that.
			const lineTo = (value, time) =>
				log
					? param.exponentialRampToValueAtTime(Math.max(value, min), time)
					: param.linearRampToValueAtTime(value, time);
			param.cancelScheduledValues(when);
			param.setValueAtTime(automationAt(pts, from, log), when);
			for (const [beat, value] of pts) if (beat > from && beat < till) lineTo(value, when + (beat - from) * spb);
			lineTo(automationAt(pts, till, log), when + (till - from) * spb);
		}
}

function resetAutomation() {
	for (const track of tracks()) {
		const channel = channelStrips.get(track.id);
		if (!channel || !track.auto) continue;
		for (const target in AUTOMATION_TARGETS)
			if (track.auto[target]?.length) {
				const param = AUTOMATION_TARGETS[target].p(channel);
				param.cancelScheduledValues(now());
				if (target === "vol") rampTo(param, automationAt(track.auto.vol, daw.pos), now());
			}
	}
}
