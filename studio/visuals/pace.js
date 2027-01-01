// How sharp the live picture may be on this machine, and when the auto mode goes on to another scene. Numbers only: the
// live view and the film both ask here.

/** Shares of the full size, from the sharpest down. Few steps, as each change makes new pictures. */
const SHARPNESS_STEPS = [1, 0.87, 0.75, 0.65, 0.56, 0.48, 0.41, 0.35];

/**
 * `trial` {from, typical, mean}: the step it went down from, and the frame times there, until fewer pixels have helped. `own`:
 * the frame time (ms) of a screen or a page that is no faster, however few pixels are drawn; 0 when there is none.
 */
const createPace = () => ({
	step: 0,
	gaps: [],
	good: 0,
	patience: 5000,
	raisedAt: -1e9,
	at: 0,
	trial: null,
	own: 0,
});

/** With half the pixels every chip is faster, also where a screen only shows whole frames of its own time. */
const TRIAL_SHARE = 0.71;

/**
 * Whether the steps down were for nothing, by the frame times now: then the screen is what is slow, and the picture is as sharp
 * again as it was.
 */
function isScreenSlow(pace, typical, mean) {
	const { trial } = pace;
	if (!trial) return false;
	if (typical < trial.typical * 0.9 || mean < trial.mean * 0.9) {
		pace.trial = null;
		return false;
	}
	const last = pace.step === SHARPNESS_STEPS.length - 1;
	if (!last && SHARPNESS_STEPS[pace.step] / SHARPNESS_STEPS[trial.from] > TRIAL_SHARE) return false;
	Object.assign(pace, { step: trial.from, own: typical, trial: null, good: 0 });
	return true;
}

/**
 * One frame took `gap` ms where `allowed` is what it may take. Answers the share of the full size to draw the next at: a
 * step down when most frames of the last half second were late, a step up after a while without a late one. A step up
 * that does not hold makes the next try wait twice as long, so that the picture doesn't pump. Steps down that shorten
 * nothing are taken back.
 */
function pacePicture(pace, gap, allowed) {
	const wanted = Math.max(allowed, pace.own);
	pace.at += gap;
	// A gap this long is a page that was away, not a slow picture.
	if (gap > 400) {
		pace.gaps = [];
		return SHARPNESS_STEPS[pace.step];
	}
	pace.gaps.push(gap);
	pace.good = gap > wanted * 1.35 ? pace.good * 0.5 : pace.good + gap;
	if (pace.gaps.length < 30) return SHARPNESS_STEPS[pace.step];
	const typical = pace.gaps.toSorted((a, b) => a - b)[pace.gaps.length >> 1];
	const mean = pace.gaps.reduce((sum, one) => sum + one, 0) / pace.gaps.length;
	pace.gaps = [];
	// Another screen, or the page is let run faster again.
	if (typical < pace.own * 0.75) pace.own = 0;
	if (isScreenSlow(pace, typical, mean)) return SHARPNESS_STEPS[pace.step];
	if (typical > wanted * 1.35 && pace.step < SHARPNESS_STEPS.length - 1) {
		pace.trial ??= { from: pace.step, typical, mean };
		// Far too slow goes down faster.
		pace.step = Math.min(SHARPNESS_STEPS.length - 1, pace.step + (typical > wanted * 2.2 ? 2 : 1));
		if (pace.at - pace.raisedAt < 6000) pace.patience = Math.min(120_000, pace.patience * 2);
		pace.good = 0;
	} else if (pace.step > 0 && pace.good > pace.patience) {
		pace.step--;
		pace.raisedAt = pace.at;
		pace.good = 0;
	}
	return SHARPNESS_STEPS[pace.step];
}

/** The scene after `scene` among those chosen (all of `count` when none are), in their order. */
function sceneAfter(scene, among, count) {
	const chosen = [...new Set(among)].filter((i) => Number.isInteger(i) && i >= 0 && i < count).sort((a, b) => a - b);
	const from = chosen.length ? chosen : Array.from({ length: count }, (_, i) => i);
	return from.find((i) => i > scene) ?? from[0];
}

/**
 * Whether the auto mode changes the scene at this `beat`: every `every` beats, on the bar, and with `parts` also where the
 * song's next part begins, but no scene leaves before four bars. `turn` remembers where it was.
 */
function isSceneOver(turn, { beat, every, section, parts }) {
	const block = Math.floor(beat / every);
	const known = turn.block != null;
	const jumped = known && (beat < turn.beat - 0.5 || beat > turn.beat + 8);
	const over = known && !jumped && (block !== turn.block || (parts && section !== turn.section));
	const due = over && beat - turn.since >= Math.min(every, 16) - 0.5;
	if (!known || jumped || due) turn.since = beat;
	Object.assign(turn, { block, beat, section });
	return due;
}
