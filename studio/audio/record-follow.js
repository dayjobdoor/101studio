// What a hand does to a record, from how it moves: it plays steadily, is being scratched, or lies still.

/** Below this level the needle is off the record. */
const NEEDLE_LEVEL = 0.0015;

/** The state after `moved` {speed, over: seconds, level}. A state: {mode: "stop"|"play"|"scratch", speed, steady, still, off}. */
function followRecord(state, { speed, over, level }) {
	const now = level > NEEDLE_LEVEL ? speed : 0;
	const mean = state.speed + (now - state.speed) * Math.min(1, over / 0.12);
	const isSteady = Math.abs(now - mean) < 0.05 && now > 0.6 && now < 1.6;
	const next = {
		mode: state.mode,
		speed: mean,
		steady: isSteady ? state.steady + over : 0,
		still: Math.abs(now) < 0.03 ? state.still + over : 0,
		off: Math.abs(now - mean) > 0.1 || now < 0.5 ? state.off + over : 0,
	};
	if (state.mode === "play") {
		// One odd reading is dust; two are a hand.
		if (next.off >= 0.009) next.mode = "scratch";
	} else if (next.steady > 0.2) next.mode = "play";
	else if (next.still > 0.25) next.mode = "stop";
	else if (Math.abs(now) >= 0.03) next.mode = "scratch";
	return next;
}
