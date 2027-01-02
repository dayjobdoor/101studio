// Renders the project offline, and auto mastering.

// A compressor's latency, measured because it differs per browser.
let compressorDelayPromise = null;

const compressorDelay = () =>
	(compressorDelayPromise ??= (async () => {
		const context = new OfflineAudioContext(1, 8192, SAMPLE_RATE);
		const compressor = context.createDynamicsCompressor();
		const buffer = context.createBuffer(1, 8192, SAMPLE_RATE);
		buffer.getChannelData(0)[1000] = 0.5;
		compressor.threshold.value = 0;
		compressor.ratio.value = 1;
		const source = context.createBufferSource();
		source.buffer = buffer;
		source.connect(compressor).connect(context.destination);
		source.start();
		const x = (await context.startRendering()).getChannelData(0);
		let peak = 0;
		for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > Math.abs(x[peak])) peak = i;
		return Math.max(0, peak - 1000);
	})());

// Renders the whole project. `raw` leaves out the master's level and limiter, for measuring.
/** How many are under way. */
let mixdowns = 0;
async function mixdown(how) {
	mixdowns++;
	try {
		return await renderMixdown(how);
	} finally {
		mixdowns--;
	}
}
async function renderMixdown({ raw = false, eq: withEq = true, tail = 0 } = {}) {
	const isSameSong = watchSongInWork();
	const res = await prepareClips();
	const miss = res.filter((result) => result.status === "rejected");
	if (miss.length) throw new Error(`読めない音が ${miss.length} 個あります。${miss[0].reason?.message || ""}`);
	const end = projectLength();
	const spb = secondsPerBeat();
	const roundTrip = 2 * (await compressorDelay());
	if (!isSameSong()) throw new Error(LEFT_MEANWHILE);
	const length = Math.ceil((end * spb + tail) * SAMPLE_RATE);
	const context = new OfflineAudioContext(2, length + roundTrip, SAMPLE_RATE);
	const trackList = tracks();
	const desk = createDesk(
		context,
		context.destination,
		trackList.some((track) => track.rs) ||
			(project.dubrec?.ev || []).some((move) => move[1][0] === "r" || move[1] === "slap"),
	);
	const strips = new Map(
		trackList.map((track) => {
			const channel = createChannelStrip(context, track, desk, roundTrip / 2 / SAMPLE_RATE);
			channel.set(track, trackList, 0, 0.0001);
			return [track.id, channel];
		}),
	);
	desk.set(0, 0.0001);
	if (!withEq) desk.master(MASTER_DEFAULTS, 0, 0.0001);
	scheduleClips(context, (id) => strips.get(id)?.in, 0, end, 0);
	scheduleDubMoves(desk, (id) => strips.get(id), 0, end, 0, true);
	const settings = masterSettings();
	const buffer = await context.startRendering();
	// Whoever asked names what it gets after the song in work.
	if (!isSameSong()) throw new Error(LEFT_MEANWHILE);
	const chs = [0, 1].map((i) => buffer.getChannelData(i).slice(roundTrip, roundTrip + length));
	if (raw) return createBuffer(chs);
	const result = await runInWorker({
		kind: "limit",
		chs,
		sr: SAMPLE_RATE,
		gain: settings.on ? 10 ** (settings.gain / 20) : 1,
		ceil: 10 ** (settings.on ? settings.ceil / 20 : -0.05),
	});
	return createBuffer(result.chs);
}

// Measures the whole mix, sets the tone and level, then checks the result.
async function autoMaster(targetLufs = masterSettings().target) {
	const isSameSong = watchSongInWork();
	const firstPass = await mixdown({ raw: true, eq: false });
	const two = (buffer) => [buffer.getChannelData(0).slice(), buffer.getChannelData(1).slice()];
	const plan = await runInWorker({ kind: "plan", chs: two(firstPass), sr: SAMPLE_RATE, target: targetLufs });
	// Silence measures as the least there is: lifted to the target, whatever is laid down later would be ten times too loud.
	if (plan.lufs <= -70) throw new Error("音がありません。");
	const master = masterWith({
		on: 1,
		target: targetLufs,
		low: plan.low,
		mid: plan.mid,
		high: plan.high,
		glue: 0.25,
		gain: 0,
	});
	// One undo takes the whole mastering back, whichever of its settings is the first to differ from what was.
	const together = undoneTogether();
	const save = async (changes) => {
		if (!isSameSong()) throw new Error(LEFT_MEANWHILE);
		if (!(await together(changes))) throw new Error("仕上がりを保存できませんでした。");
	};
	await save({ mst: master });
	// Lifted three times at the most. It ends on a measurement, so that the loudness kept is the one the song has.
	for (let lifts = 0; ; lifts++) {
		const measured = await runInWorker({
			kind: "plan",
			chs: two(lifts ? await mixdown() : await mixdown({ raw: true })),
			sr: SAMPLE_RATE,
			target: targetLufs,
		});
		const off = targetLufs - measured.lufs;
		master.lufs = measured.lufs;
		if (lifts === 3 || (lifts && Math.abs(off) < 0.35)) break;
		master.gain = +clamp(master.gain + off, -12, 20).toFixed(1);
		await save({ mst: { ...master } });
	}
	await save({ mst: { ...master } });
	return { was: plan.lufs, now: master.lufs, ...master };
}

/**
 * A change to the song takes away the loudness that was measured of it. One that speaks of the master itself decides that
 * there (`masterWith`), and the sections' names, the plan a song was composed from and its tags change no sound.
 */
function withoutOldLoudness(changes) {
	if (project.mst?.lufs == null || "mst" in changes) return changes;
	const changesTheSound = (key) =>
		SONG_KEYS.test(key) &&
		!/^(marks|made|out)$/.test(key) &&
		JSON.stringify(project[key] ?? null) !== JSON.stringify(changes[key] ?? null);
	if (!Object.keys(changes).some(changesTheSound)) return changes;
	const { lufs: _, ...mst } = project.mst;
	return { ...changes, mst };
}
