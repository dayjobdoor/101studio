// The entry point of the audio worker: runs one analysis or rendering job by its `kind`.

async function runAudioJob(job) {
	if (job.tune) TUNING = job.tune;
	if (job.kind === "split") return { parts: splitStems(job.chs, job.sr) };
	if (job.kind === "straighten") return straightenTempo(job.chs, job.sr, job.beats, job.beatOut, job.down);
	if (job.kind === "plan") return masterPlan(job.chs, job.sr, job.target);
	if (job.kind === "loud")
		return { lufs: measureLoudness(job.chs, job.sr), peak: 20 * Math.log10(Math.max(1e-6, truePeak(job.chs))) };
	if (job.kind === "stretch") return { chs: timeStretch(job.chs, job.sr, job.len) };
	if (job.kind === "notes")
		return {
			chs: isMkSound(job.src.sound) ? synthMkClip(job.src, job.stepSeconds) : [synthNotes(job.src, job.stepSeconds)],
		};
	if (job.kind === "warp") return { chs: warpTime(job.chs, job.sr, job.inT, job.outT) };
	if (job.kind === "sing") return { out: singSyllables(job.parts, job.events, job.sr, job.len, job.voice) };
	if (job.kind === "voice-notes") return findVoiceNotes(job.ch, job.sr);
	if (job.kind === "voice-render") return { chs: renderVoiceNotes(job.chs, job.sr, job.track, job.notes) };
	if (job.kind === "tune") return { chs: tuneVoice(job.chs, job.sr, job.o) };
	if (job.kind === "enliven") return { chs: [enlivenVoice(job.ch, job.sr, job.range, job.lift)] };
	if (job.kind === "clean") return { chs: cleanVoice(job.chs, job.sr) };
	if (job.kind === "pitch") return { chs: shiftPitch(job.chs, job.sr, job.semi) };
	if (job.kind === "hum") return { notes: hummingToNotes(job.ch, job.sr, job.bpm) };
	if (job.kind === "prints") return fingerprint(job.ch, job.sr);
	if (job.kind === "limit") return { chs: limitPeaks(job.chs, job.sr, job.gain, job.ceil) };
	if (job.kind === "mine") return { mine: findSamples(asMonoBuffer(job.ch, job.sr), job.beats, job.cents) };
	if (job.kind === "grid") return { tempo: detectTempo(asMonoBuffer(job.ch, job.sr), job.hint, job.near) };
	if (job.kind === "render") {
		const rendered = await renderSong(job.item);
		return {
			...scanSilence(rendered.buffer),
			bpm: rendered.bpm,
			chs: [rendered.buffer.getChannelData(0), rendered.buffer.getChannelData(1)],
		};
	}
	const buffer = asMonoBuffer(job.ch, job.sr);
	if (job.kind !== "file") return scanSilence(buffer);
	const tempo = detectTempo(buffer, job.hint, job.near);
	const beats =
		tempo.beats ??
		Float32Array.from(
			{ length: Math.max(2, Math.floor(((buffer.length / buffer.sampleRate - tempo.off) * tempo.bpm) / 60)) },
			(_, i) => tempo.off + (i * 60) / tempo.bpm,
		);
	return { ...scanSilence(buffer), tempo: tempo, bar: findBarStart(buffer, beats), ...detectKey(buffer) };
}
