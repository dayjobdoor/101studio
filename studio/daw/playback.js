// DAW playback: the timeline's state, scheduling clips ahead of the playhead, and the metronome.

const daw = {
	playing: false,
	pos: 0, // Where the song stands while it does not play, in beats.
	passes: [], // The rounds that are scheduled: {t, from, to, spb}, `t` in audio time.
	live: [], // The clips' sources that sound or are scheduled.
	job: 0, // Counts the starts and stops, so that a start that waited for its sounds knows it was overtaken.
	loop: false,
	lr: null, // The loop's range drawn on the ruler: [from, to] in beats.
	metro: false,
	sel: null, // The chosen clip's id.
	trk: null, // The chosen track's id.
	held: null, // The copied clip.
	view: "edit", // "edit", "mix" or "dub".
	scroll: 0, // The timeline's left edge, in beats.
	zoom: 14, // Pixels a beat.
	vw: 0, // How many beats the timeline shows.
	d: null, // What the pointer drags on the timeline: a clip, the ruler or the view.
	auto: null, // The automation target whose lines are drawn.
	fading: false, // A fader is in hand: the strips are not drawn anew under it.
	mst: null, // The master's strip, made once.
	mastering: false,
	keys: false, // The keyboard is shown in the place of the piano roll.
	oct: 60, // The piano roll's lowest note.
	rg: 1, // The piano roll's grid, in steps.
	rollBar: 0, // The first bar the piano roll shows of a long clip.
	rollFollowed: null, // The bar it turned to by itself while the song played.
	scale: null, // The pitch classes of the scale that is lit, or null.
	vel: 100, // The force a drawn note gets: that of the one painted last.
};

const MARKER_HEIGHT = 18;
let RULER_HEIGHT = 28; // With a lane for the markers below the bar numbers, once there are any.
const TRACK_COLORS = ["#6ea8dc", "#e0876a", "#88c070", "#d4b84e", "#b98ad9", "#54bdb2", "#dc7a9c", "#98a2b0"];
let trackRowHeight = 54;
const channelStrips = new Map();
/**
 * A list made from the project and kept until the project changes: one drawn frame of the DAW asks for its tracks and clips
 * several times, and making either reads every key of the project. The list is everybody's, so it can't be changed in place.
 */
const listOfProject = (make) => {
	let madeFrom = null;
	let list = [];
	return () => {
		if (madeFrom !== project) {
			madeFrom = project;
			list = Object.freeze(make());
		}
		return list;
	};
};
const tracks = listOfProject(() => entriesOf("trk:").sort((a, b) => (a.ord || 0) - (b.ord || 0)));
const clips = listOfProject(() => entriesOf("clip:").filter((clip) => clip.src && clip.len > 0));
const projectLength = () => Math.max(16, ...clips().map((clip) => clip.at + clip.len));
const trackColor = (track, i) => track.color || TRACK_COLORS[i % TRACK_COLORS.length];
const trackGain = (track, trackList) =>
	track.mute ? 0 : trackList.some((other) => other.solo) && !track.solo ? 0 : (track.vol ?? 0.8) ** 2 * 1.4;

function scheduleClips(context, into, from, to, when, out) {
	const spb = secondsPerBeat();
	for (const clip of clips()) {
		const firstBeat = Math.max(clip.at, from);
		const lastBeat = Math.min(clip.at + clip.len, to);
		const built = builtSources.get(sourceKey(clip.src))?.r;
		const destination = into(clip.trk);
		if (lastBeat <= firstBeat || !built || !destination) continue;
		let offset = ((clip.off || 0) + firstBeat - clip.at) * spb;
		const time = when + (firstBeat - from) * spb;
		const dur = (lastBeat - firstBeat) * spb;
		const source = context.createBufferSource();
		const gain = context.createGain();
		source.buffer = built.buffer;
		// The track's panner plays a mono sound 3 dB softer than the same in stereo. The studio's own instruments are mono too,
		// but their levels are set beside the drums with that: only what was recorded goes in as two channels.
		if (isRecordedSource(clip.src)) {
			gain.channelCount = 2;
			gain.channelCountMode = "explicit";
		}
		if (built.loop) {
			source.loop = true;
			source.loopEnd = built.loop;
			offset = mod(offset, built.loop);
		} else if (offset >= built.buffer.duration) continue;
		{
			const level = 10 ** ((clip.g || 0) / 20);
			const fadeIn = Math.max(0, clip.fi || 0);
			const fadeOut = Math.max(0, clip.fo || 0);
			const levelAt = (beat) =>
				level *
				Math.min(1, fadeIn ? (beat - clip.at) / fadeIn : 1, fadeOut ? (clip.at + clip.len - beat) / fadeOut : 1);
			const at = (beat) => time + (beat - firstBeat) * spb;
			const gainParam = gain.gain;
			gainParam.setValueAtTime(0, time);
			gainParam.linearRampToValueAtTime(Math.max(0, levelAt(firstBeat)), time + 0.002);
			// Between these the level is straight: where the fade in ends, where the fade out begins, and, when the two are
			// longer than the clip together, where they cross.
			const corners = [clip.at + fadeIn, clip.at + clip.len - fadeOut];
			if (fadeIn + fadeOut > clip.len) corners.push(clip.at + (clip.len * fadeIn) / (fadeIn + fadeOut));
			corners.sort((one, other) => one - other);
			for (const corner of corners)
				if (corner > firstBeat + 0.01 && corner < lastBeat)
					gainParam.linearRampToValueAtTime(levelAt(corner), at(corner));
			const endTime = time + dur - 0.003;
			if (endTime > time + 0.002)
				gainParam.linearRampToValueAtTime(Math.max(0, levelAt(lastBeat - 0.003 / spb)), endTime);
			gainParam.linearRampToValueAtTime(0, time + dur);
		}
		source.connect(gain).connect(destination);
		source.start(time, offset);
		source.stop(time + dur + 0.002);
		out?.push({ s: source, end: time + dur });
	}
}

const prepareClips = () => Promise.allSettled(clips().map((clip) => ensureSource(clip.src)));

const TAKE_ROOM_BEATS = 2048; // A take, of notes or of a voice, goes on past the last clip until it is stopped.

// The loop range: the one drawn on the ruler, else the selected clip, else everything.
function playRange() {
	if (!daw.loop) return [0, projectLength() + (noteTake.on || isVoiceTake() ? TAKE_ROOM_BEATS : 0)];
	if (daw.lr && daw.lr[1] - daw.lr[0] > 0.2) return daw.lr;
	const clip = project["clip:" + daw.sel];
	return clip ? [clip.at, clip.at + clip.len] : [0, projectLength()];
}

function dawPosition(late = 0) {
	if (!daw.playing) return daw.pos;
	const time = now() - late;
	let pass = daw.passes[0];
	for (const candidate of daw.passes) if (candidate.t <= time) pass = candidate;
	return pass ? Math.min(pass.to, pass.from + Math.max(0, time - pass.t) / pass.spb) : daw.pos;
}

// Metronome clicks, scheduled a little ahead and never exported.
setInterval(() => {
	if (!daw.playing || !(daw.metro || (noteTake.on && takeSettings.click))) return;
	for (const pass of daw.passes) {
		pass.m ??= Math.ceil(Math.max(pass.from, dawPosition()) - 1e-6);
		for (; pass.m < pass.to; pass.m++) {
			const time = pass.t + (pass.m - pass.from) * pass.spb;
			if (time > now() + 0.3) break;
			if (time > now() - 0.02) scheduleClick(time, pass.m % 4 ? 1000 : 1600, 0.35);
		}
	}
}, 60);

/** Plays from a beat; from `null`, on from where the song is once its sounds are ready, without a step back. */
async function playDaw(from = daw.pos, wait = 0) {
	ensureAudio();
	const job = ++daw.job;
	await prepareClips();
	if (job !== daw.job) return;
	from ??= dawPosition();
	updateStrips();
	const [loopStart, loopEnd] = playRange();
	if (from >= loopEnd - 0.001 || (daw.loop && from < loopStart)) from = loopStart;
	stopClips();
	const time = now() + 0.04 + wait;
	daw.playing = true;
	daw.passes = [{ t: time, from, to: loopEnd, spb: secondsPerBeat() }];
	ensureDesk().set();
	scheduleClips(audioCtx, (id) => channelStrips.get(id)?.in, from, loopEnd, time, daw.live);
	scheduleDubMoves(ensureDesk(), (id) => channelStrips.get(id), from, loopEnd, time, true);
	renderDaw();
}

function stopClips() {
	for (const playing of daw.live)
		try {
			playing.s.stop();
		} catch {}
	daw.live = [];
}

const finishDawPlayback = () => {
	finishNoteTake();
	if (dubState.rec) {
		dubState.rec = false;
		saveDubMoves();
	}
	resetDesk();
};

function stopDaw() {
	// A take that is only listened to moves the song nowhere: the next one begins where it did.
	daw.pos = heardTakeStart() ?? dawPosition();
	daw.job++;
	daw.playing = false;
	stopClips();
	finishDawPlayback();
	renderDaw();
}

setInterval(() => {
	if (!daw.playing) return;
	const pass = daw.passes.at(-1);
	const time = now();
	const end = pass.t + (pass.to - pass.from) * pass.spb;
	daw.live = daw.live.filter((playing) => playing.end > time - 0.1);
	if (daw.loop && time > end - 0.35) {
		const [loopStart, loopEnd] = playRange();
		daw.passes = [...daw.passes.slice(-1), { t: end, from: loopStart, to: loopEnd, spb: secondsPerBeat() }];
		scheduleClips(audioCtx, (id) => channelStrips.get(id)?.in, loopStart, loopEnd, end, daw.live);
		scheduleDubMoves(ensureDesk(), (id) => channelStrips.get(id), loopStart, loopEnd, end, true);
	} else if (!daw.loop && time >= end) {
		daw.playing = false;
		daw.pos = heardTakeStart() ?? 0;
		stopClips();
		finishDawPlayback();
		renderDaw();
	}
}, 60);
