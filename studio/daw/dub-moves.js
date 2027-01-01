// Applies dub moves to the live or offline desk. Keys: "g:<track>" mute gate (1 open, 0 dropped), "e:<track>" and "r:<track>"
// echos and reverb throws, "h:<track>" low-cut step, and "big", "fb", "slap", "siren" for the whole desk.

// Above about 0.4 the echo can feed itself forever. That is fine during a song, but not after it has stopped.
const IDLE_FEEDBACK = 0.3;
let liveDesk = null;
const ensureDesk = () => liveDesk ?? (liveDesk = createDesk(audioCtx, sourceInput("daw")));

function applyDubMove(desk, strip, key, value, time) {
	const [kind, id] = key.split(":");
	const channel = id && strip(id);
	if (id && !channel) return;
	if (kind === "g") rampTo(channel.gate.gain, value ? 1 : 0, time, 0.003);
	else if (kind === "e") rampTo(channel.thr.gain, value * 1.1, time, 0.006);
	else if (kind === "r") rampTo(channel.spl.gain, value * 1.2, time, 0.006);
	else if (kind === "h") turnLowCut(channel.in, lowCutHz(value), time, 0.01);
	else if (kind === "big") desk.turn(value, time);
	else if (kind === "fb") rampTo(desk.fb.gain, value * 2.02, time, 0.02);
	else if (kind === "siren") {
		if (value && !desk.sirOn) {
			desk.sirOn = true;
			desk.sir.start(time);
			desk.sirL.start(time);
		}
		rampTo(desk.sirG.gain, value * desk.sirV, time, 0.01);
	} else if (kind === "slap" && value) desk.slap(time);
}

const dubRestValue = (key) =>
	key[0] === "g"
		? 1
		: key[0] === "h"
			? project["trk:" + key.slice(2)]?.hp || 0
			: key === "big"
				? dubSettings().big
				: key === "fb"
					? dubSettings().fb
					: 0;
