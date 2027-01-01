// Records played notes into a clip on the timeline. Nothing is saved until the take ends, so that a take is one step of undo
// and saving never interrupts what plays.

const noteTake = { on: false, notes: [], held: new Map(), clip: null, track: null, at: 0, ready: false };
const takeSettings = { countIn: 1, click: true, grid: 0 };
const EARLY_BEATS = 0.5; // A first note struck this much before the bar belongs to it.

const noteClipAt = (beat) => {
	const clip = selectedNoteClip();
	return clip && beat >= clip.at - 1e-6 && beat < clip.at + clip.len - 1e-6 ? daw.sel : null;
};

const holdsOnlyNotes = (trackId) => clips().every((clip) => clip.trk !== trackId || clip.src.t === "notes");

/** The beat a player heard at audio time `time`, or null while the count still runs. */
function takeBeat(time) {
	const heard = time - outputLag();
	let pass = daw.passes[0];
	if (!pass) return null;
	for (const candidate of daw.passes) if (candidate.t <= heard) pass = candidate;
	const beat = pass.from + (heard - pass.t) / pass.spb;
	if (beat < pass.from - EARLY_BEATS) return null;
	return { beat: clamp(beat, pass.from, pass.to), pass };
}

/** The whole beats left of the count-in, as the player hears it; 0 once the music runs. */
function countInBeats() {
	const pass = daw.passes[0];
	if (!noteTake.on || !pass || daw.passes.length > 1) return 0;
	const left = Math.ceil((pass.t - (now() - outputLag())) / pass.spb - 0.02);
	return clamp(left, 0, takeSettings.countIn * 4);
}

function takeNoteOn(midi, velocity, time) {
	if (!noteTake.ready) return;
	const heard = takeBeat(time);
	if (!heard) return;
	// A note the pedal still holds ends where it is struck again: otherwise it would never be let go.
	takeNoteOff(midi, time);
	const note = { beat: heard.beat, pass: heard.pass, midi, velocity, time, beats: null };
	noteTake.held.set(midi, note);
	noteTake.notes.push(note);
}

function takeNoteOff(midi, time) {
	const note = noteTake.held.get(midi);
	if (!note) return;
	noteTake.held.delete(midi);
	note.beats = Math.max(0.03, (time - note.time) / note.pass.spb);
}

async function startNoteTake() {
	if (memoRecording || dubState.rec) {
		showToast("ほかの録音を止めてから始めてください。", true);
		return;
	}
	daw.view = "edit";
	daw.keys = true;
	ensureAudio();
	const running = daw.playing;
	const position = dawPosition();
	const clip = noteClipAt(position);
	const track =
		clip === null
			? project["trk:" + daw.trk] && holdsOnlyNotes(daw.trk)
				? daw.trk
				: null
			: project["clip:" + clip].trk;
	const from = running || clip !== null ? position : Math.floor(position / 4 + 1e-6) * 4;
	Object.assign(noteTake, {
		on: true,
		ready: false,
		notes: [],
		clip,
		track,
		at: Math.floor(from / 4 + 1e-6) * 4,
		from,
		instrument: playedInstrument(),
		level: 10 ** ((project["clip:" + clip]?.g || 0) / 20),
	});
	noteTake.held.clear();
	renderDaw();
	if (!running) {
		await playDaw(from, takeSettings.countIn * 4 * secondsPerBeat());
		if (!noteTake.on) return;
		const pass = daw.passes[0];
		for (let i = takeSettings.countIn * 4; i > 0; i--) scheduleClick(pass.t - i * pass.spb, i % 4 ? 1000 : 1600, 0.4);
	} else if (!daw.loop) daw.passes.at(-1).to = playRange()[1];
	noteTake.ready = true;
}

/** Whole bars that hold `beats`, in lengths a loop is made of: 1, 2, 4, 8, 12, 16 ... */
const loopableBars = (beats) => {
	const bars = Math.max(1, Math.ceil(beats / 4 - 0.02));
	return bars < 3 ? bars : Math.ceil(bars / 4) * 4;
};

const mergedNotes = (notes, added) => [...notes, ...added].sort((one, other) => one[0] - other[0] || one[2] - other[2]);

/**
 * `clip` with the played notes in it. A clip played past its end, or before its start under a loop drawn wider than it, grows
 * that way by whole bars, its loop written out to its full length first.
 */
function clipWithTake(clip, played) {
	const loopBeats = (clip.src.bars || 1) * 4;
	const src = { ...deepCopy(clip.src) };
	const toNote = (note, beat) => [
		+(beat * 4).toFixed(3),
		+(note.beats * 4).toFixed(3),
		note.midi,
		Math.round(note.velocity),
	];
	if (played.every((note) => note.beat >= clip.at - 1e-6 && note.beat < clip.at + clip.len)) {
		src.notes = mergedNotes(
			src.notes || [],
			played.map((note) => {
				const added = toNote(note, mod(note.beat - clip.at + (clip.off || 0), loopBeats));
				added[1] = Math.min(added[1], loopBeats * 4);
				return added;
			}),
		);
		return { ...deepCopy(clip), src };
	}
	const written = [];
	const off = clip.off || 0;
	const at = Math.min(clip.at, ...played.map((note) => Math.floor(note.beat / 4 + 1e-6) * 4));
	const lead = clip.at - at;
	for (let repeat = Math.floor(off / loopBeats); repeat * loopBeats < off + clip.len; repeat++)
		for (const [start, length, ...rest] of src.notes || []) {
			const beat = repeat * loopBeats + start / 4 - off;
			if (beat >= -1e-6 && beat < clip.len) written.push([+((beat + lead) * 4).toFixed(3), length, ...rest]);
		}
	src.bars = loopableBars(Math.max(clip.len + lead, ...played.map((note) => note.beat + note.beats - at)));
	src.notes = mergedNotes(
		written,
		played.map((note) => toNote(note, note.beat - at)),
	);
	return { ...deepCopy(clip), at, off: 0, len: src.bars * 4, src };
}

const snappedNotes = (src) =>
	shapeNotes(
		src.notes,
		{ grid: takeSettings.grid, strength: 100, swing: 0, loose: 0, dynamics: 0 },
		(src.bars || 1) * 16,
	);

function finishNoteTake() {
	if (!noteTake.on) return;
	for (const midi of [...noteTake.held.keys()]) takeNoteOff(midi, now());
	noteTake.on = noteTake.ready = false;
	daw.pos = noteTake.from;
	const played = noteTake.notes;
	noteTake.notes = [];
	if (!played.length) {
		showToast("音が入りませんでした。画面の鍵盤か、PC のキー（A S D F…）で弾けます。");
		renderDaw();
		return;
	}
	const changes = {};
	let id = noteTake.clip;
	let clip = id && project["clip:" + id];
	if (!clip) {
		const at = Math.min(noteTake.at, ...played.map((note) => Math.floor(note.beat / 4) * 4));
		const { name, ...source } = noteTake.instrument;
		const bars = loopableBars(Math.max(...played.map((note) => note.beat + note.beats)) - at);
		let trk = noteTake.track;
		if (!trk || clips().some((other) => other.trk === trk && other.at < at + bars * 4 && other.at + other.len > at)) {
			const [newId, newTrack] = createTrack(name);
			changes["trk:" + newId] = newTrack;
			trk = newId;
		}
		id = createId();
		daw.trk = trk;
		clip = { trk, at, len: bars * 4, off: 0, name, src: { t: "notes", ...source, bars, notes: [] } };
	}
	const taken = clipWithTake(clip, played);
	changes["clip:" + id] = taken;
	daw.sel = id;
	daw.oct = clamp(Math.floor(Math.min(...taken.src.notes.map((note) => note[2])) / 12) * 12, 24, 84);
	commit(changes);
	// A step of its own, so that one "undo" brings back the timing as it was played.
	if (takeSettings.grid)
		commit({ ["clip:" + id]: { ...taken, src: { ...taken.src, notes: snappedNotes(taken.src) } } });
	renderDaw();
	showToast(
		takeSettings.grid
			? `${played.length} 音を録って、そろえました。「戻す」を1回押すと、弾いたままのタイミングになります。`
			: `${played.length} 音を録りました。「ピアノロール」の「そろえる」で、タイミングを整えられます。`,
	);
}

const toggleNoteTake = () => {
	if (!noteTake.on) startNoteTake();
	else if (daw.playing) stopDaw();
	else {
		daw.job++; // Still preparing to play.
		finishNoteTake();
	}
};

$("dRec").onclick = toggleNoteTake;

// While a take loops, the rounds before are heard again.
setInterval(() => {
	if (!noteTake.on || !daw.playing || !noteTake.notes.length) return;
	for (const pass of daw.passes) {
		const until = Math.min(pass.to, pass.from + (now() + 0.2 - pass.t) / pass.spb);
		const since = pass.replayed ?? pass.from - 1e-6;
		if (until <= since) continue;
		pass.replayed = until;
		for (const note of noteTake.notes) {
			if (note.pass === pass || note.beats === null || note.beat < since || note.beat >= until) continue;
			const when = pass.t + (note.beat - pass.from) * pass.spb;
			if (when > now() - 0.02)
				startVoice(audioCtx, instrumentOutput(noteTake.track), {
					...noteTake.instrument,
					midi: note.midi,
					velocity: note.velocity,
					when: Math.max(when, now()),
					seconds: note.beats * pass.spb,
					level: noteTake.level,
				});
		}
	}
}, 60);

/** Draws the notes of the running take over its clip, or as a clip of its own that grows. */
function drawNoteTake(pen, x, pixelsPerBeat, trackList) {
	if (!noteTake.on) return;
	const found = trackList.findIndex((track) => track.id === noteTake.track);
	const row = found < 0 ? trackList.length : found;
	const top = RULER_HEIGHT + row * trackRowHeight + 2;
	const height = trackRowHeight - 5;
	const playhead = dawPosition(outputLag());
	if (!noteTake.clip) {
		pen.fillStyle = "#ff564833";
		roundedRect(pen, x(noteTake.at), top, Math.max(3, (playhead - noteTake.at) * pixelsPerBeat), height, 4);
		pen.fill();
	}
	const pitches = noteTake.notes.map((note) => note.midi);
	const lowest = Math.min(...pitches, 60);
	const highest = Math.max(...pitches, lowest + 7);
	pen.fillStyle = "#ff8a7f";
	for (const note of noteTake.notes) {
		const beats = note.beats ?? (now() - note.time) / note.pass.spb;
		roundedRect(
			pen,
			x(note.beat),
			top + 17 + ((highest - note.midi) / (highest - lowest)) * (height - 24),
			Math.max(3, beats * pixelsPerBeat),
			3.5,
			1,
		);
		pen.fill();
	}
}
