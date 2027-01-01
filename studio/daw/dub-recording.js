// Plays, records and resets dub moves, and keeps the live channel strips in step with the project.

function scheduleDubMoves(desk, strip, from, till, when, fresh) {
	scheduleAutomation(strip, from, till, when);
	const moves = project.dubrec?.ev;
	if (!Array.isArray(moves)) return;
	const spb = secondsPerBeat();
	if (desk.in.context === audioCtx) for (const move of moves) dubState.ran.add(move[1]);
	if (fresh) {
		const at = new Map();
		for (const [beat, key, value] of moves)
			if (key !== "slap") {
				if (beat < from) at.set(key, value);
				else if (!at.has(key)) at.set(key, dubRestValue(key));
			}
		for (const [key, value] of at) applyDubMove(desk, strip, key, value, when);
	}
	for (const [beat, key, value] of moves)
		if (beat >= from && beat < till) applyDubMove(desk, strip, key, value, when + (beat - from) * spb);
}

const dubState = { rec: false, got: [], held: new Set(), ran: new Set() }; // `ran`: the keys the recording has moved since the start. They are reset even if the recording is deleted meanwhile.

function playDubMove(key, value) {
	ensureAudio();
	updateStrips();
	applyDubMove(ensureDesk(), (id) => channelStrips.get(id), key, value, now());
	if (dubState.rec && daw.playing) dubState.got.push([+dawPosition().toFixed(4), key, value]);
	if (value === dubRestValue(key)) dubState.held.delete(key);
	else dubState.held.add(key);
	if (key === "fb" && !dubState.held.has("fb") && !daw.playing) liveDesk.set();
}

function saveDubMoves() {
	if (!dubState.got.length) return;
	const keys = new Set(dubState.got.map((move) => move[1]));
	const beats = dubState.got.map((move) => move[0]);
	const firstBeat = Math.min(...beats);
	const lastBeat = Math.max(...beats);
	const old = (project.dubrec?.ev || []).filter(
		(move) => !(keys.has(move[1]) && move[0] >= firstBeat && move[0] <= lastBeat),
	);
	const moves = [...old, ...dubState.got].sort((x, y) => x[0] - y[0]).slice(0, 6000);
	dubState.got = [];
	commit({ dubrec: { ev: moves } });
	showToast(`操作を ${moves.length} 個記録しました。再生すると同じミックスになります。`);
}

function resetDesk() {
	if (!audioCtx || !liveDesk) return;
	resetAutomation();
	const time = now();
	const keys = new Set([...dubState.held, ...dubState.ran, ...(project.dubrec?.ev || []).map((move) => move[1])]);
	for (const key of keys)
		if (key !== "slap") applyDubMove(liveDesk, (id) => channelStrips.get(id), key, dubRestValue(key), time);
	dubState.held.clear();
	dubState.ran.clear();
	liveDesk.set();
}

function updateStrips() {
	if (!audioCtx) return;
	const trackList = tracks();
	const desk = ensureDesk();
	for (const track of trackList) {
		let channel = channelStrips.get(track.id);
		if (!channel) {
			channel = createChannelStrip(audioCtx, track, desk);
			channel.an = audioCtx.createAnalyser();
			channel.an.fftSize = 512;
			channel.p.connect(channel.an);
			channelStrips.set(track.id, channel);
		}
		channel.set(track, trackList);
	}
	for (const [id, channel] of channelStrips)
		if (!trackList.some((track) => track.id === id)) {
			channel.p.disconnect();
			channel.v.disconnect();
			channelStrips.delete(id);
		}
	desk.set();
	const settings = masterSettings();
	rampTo(desk.out.gain, settings.on ? 10 ** (settings.gain / 20) : 1, now(), 0.03);
}
