// Turns a clip's or pad's `src` description into audio and caches it. Projects store descriptions, so they survive a reload.

const tempoOf = (song) => clamp(+song.bpm || 120, 60, 200);
const projectBpm = () => tempoOf(project);
const secondsPerBeat = () => 60 / projectBpm();

const audioFiles = new Map();
const builtSources = new Map();
const gcd = (a, b) => (b ? gcd(b, a % b) : a);
const lcm = (a, b) => (a * b) / gcd(a, b);

const tuningKey = (withReference = true) =>
	`|${withReference ? project.a4 || 440 : 440}|${project.just ? 1 + "r" + (project.root ?? "") : 0}`;

const dependsOnTuning = (src) => ["part", "notes", "seq", "sing"].includes(src.t) || !!src.beats || !!src.warp;
const isRecordedSource = (src) => ["file", "slice", "takes"].includes(src.t);
const songOfSound = (id) => localSongs.find((song) => song.id === id) ?? folderSongById?.(id);
/** Beats set by hand: what was laid out on others must be made anew. */
const beatsKey = (id) => {
	const song = songOfSound(id);
	return song?.file ? JSON.stringify(project[fixKey(song)] ?? "") : "";
};
const sourceKey = (src) =>
	JSON.stringify(src) +
	(dependsOnTuning(src) ? projectBpm() + tuningKey() : src.tn ? tuningKey() : "") +
	(src.warp ? beatsKey(src.id) : "");
let lastTuningKey = "";

function applyTuning() {
	TUNING = { a4: +project.a4 || 440, just: project.just ? 1 : 0, root: project.root ?? null };
	const key = tuningKey() + (project.fit ?? 1);
	if (key === lastTuningKey) return;
	const first = !lastTuningKey;
	lastTuningKey = key;
	$("tuneB").lastElementChild.textContent = project.a4 ? `A${project.a4}` : "調律";
	if (!first) for (const deck of [deckA, deckB]) deck.retune();
}

function createBuffer(chs) {
	const buffer = new AudioBuffer({
		length: Math.max(1, chs[0].length),
		numberOfChannels: chs.length,
		sampleRate: SAMPLE_RATE,
	});
	chs.forEach((channel, i) => buffer.copyToChannel(channel, i));
	return buffer;
}

function sliceBuffer(buffer, from, to) {
	const sampleRate = buffer.sampleRate;
	const start = clamp(Math.round(from * sampleRate), 0, buffer.length - 1);
	const end = clamp(Math.round(to * sampleRate), start + 1, buffer.length);
	const audio = new AudioBuffer({
		length: end - start,
		numberOfChannels: buffer.numberOfChannels,
		sampleRate: sampleRate,
	});
	for (let channel = 0; channel < buffer.numberOfChannels; channel++)
		audio.copyToChannel(buffer.getChannelData(channel).subarray(start, end), channel);
	return audio;
}

function partBarCount(song, part, duck) {
	const barsOf = (line) => (typeof line === "string" || Array.isArray(line) ? lcm(line.length || 16, 16) / 16 : 1);
	let bars = part === "chords" ? song.chords?.length || 1 : barsOf(song[part]);
	if (duck) bars = lcm(bars, barsOf(song.kick));
	return Math.min(16, bars);
}

const channelsOf = (buffer) =>
	Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i).slice());

async function audioFileById(id) {
	let buffer = audioFiles.get(id);
	if (buffer) return buffer;
	const song = songOfSound(id);
	if (song) buffer = (await prepareSong(song)).buffer;
	else if (pi.files) {
		const blob = await pi.files.get(id);
		if (blob) buffer = await decodeAudio(blob);
	}
	if (!buffer) throw new Error("この端末に音声がありません");
	while (pi.files && audioFiles.size > 5) audioFiles.delete(audioFiles.keys().next().value);
	audioFiles.set(id, buffer);
	return buffer;
}

// A file's beats, taken from the library's analysis when it is a song there.
const clipGrids = new Map();

function clipGrid(id, buffer) {
	const key = id + beatsKey(id);
	if (!clipGrids.has(key))
		clipGrids.set(
			key,
			(async () => {
				const song = songOfSound(id);
				let grid;
				if (song) grid = await prepareSong(song);
				else {
					const result = await runInWorker({
						kind: "file",
						ch: buffer.getChannelData(0).slice(),
						sr: buffer.sampleRate,
					});
					grid = {
						buffer: buffer,
						bpm: result.tempo.bpm,
						off: result.tempo.off,
						beats: result.tempo.beats,
						sure: result.tempo.sure,
						grid: result.bar.sure > 0.8 ? 4 : 1,
						downBeat: result.bar.down,
					};
				}
				const beats = beatTimes(grid);
				return { beats, sure: grid.sure !== false || !!grid.beats, down: firstBarBeat(grid, beats) };
			})().catch((error) => {
				clipGrids.delete(key);
				throw error;
			}),
		);
	return clipGrids.get(key);
}

let splitCache = null;

async function splitParts(id, buffer) {
	if (splitCache?.id === id) return splitCache.p;
	const promise = runInWorker({
		kind: "split",
		chs: [buffer.getChannelData(0).slice(), buffer.getChannelData(buffer.numberOfChannels - 1).slice()],
		sr: buffer.sampleRate,
	}).then((result) =>
		Object.fromEntries(Object.entries(result.parts).map(([key, value]) => [key, createBuffer(value)])),
	);
	splitCache = { id, p: promise };
	promise.catch(() => {
		splitCache = null;
	});
	return promise;
}

/** A loop of so many beats at the project's tempo. */
async function fitToBeats(buffer, beats) {
	const loop = beats * secondsPerBeat();
	const len = Math.round(loop * buffer.sampleRate);
	const { chs } = await runInWorker({ kind: "stretch", chs: channelsOf(buffer), sr: buffer.sampleRate, len });
	return { buffer: createBuffer(chs), loop };
}

const pitchShifted = async (built, semi) => ({
	...built,
	buffer: createBuffer(
		(await runInWorker({ kind: "pitch", chs: channelsOf(built.buffer), sr: built.buffer.sampleRate, semi })).chs,
	),
});

const voiceTreated = async (built, job) => ({
	...built,
	buffer: createBuffer(
		(await runInWorker({ ...job, chs: channelsOf(built.buffer), sr: built.buffer.sampleRate })).chs,
	),
});

async function buildSource(src) {
	if ((src.tn || src.cl) && isRecordedSource(src)) {
		const { tn: tuning, cl: cleaned, pit, ...plain } = src;
		let result = await ensureSource(cleaned && tuning ? { ...plain, cl: cleaned } : plain);
		if (tuning)
			result = await voiceTreated(result, {
				kind: "tune",
				o: { ...tuning, cents: project.a4 ? 1200 * Math.log2(project.a4 / 440) : 0 },
			});
		else result = await voiceTreated(result, { kind: "clean" });
		return pit ? pitchShifted(result, pit) : result;
	}
	if (src.pit && isRecordedSource(src)) {
		const { pit, ...plain } = src;
		return pitchShifted(await ensureSource(plain), pit);
	}
	if (src.ve && isRecordedSource(src)) return buildEditedVoice(src);
	if (src.t === "takes") return buildTakes(src);
	if (src.t === "sing") return buildSungMelody(src);
	if (src.t === "hit") return { buffer: createBuffer([synthDrum(src.k)]), loop: 0 };
	if (src.t === "file") {
		let buffer = await audioFileById(src.id);
		const grid = src.warp ? await clipGrid(src.id, buffer) : null;
		if (src.stem) buffer = (await splitParts(src.id, buffer))[src.stem];
		// A sound shorter than a beat has nothing to lay on a grid.
		if (grid?.beats.length > 1) {
			const result = await runInWorker({
				kind: "straighten",
				chs: channelsOf(buffer),
				sr: buffer.sampleRate,
				beats: grid.beats,
				beatOut: secondsPerBeat(),
				down: grid.down,
			});
			buffer = createBuffer(result.chs);
		} else if (src.beats) return fitToBeats(buffer, src.beats);
		return { buffer: buffer, loop: 0 };
	}
	if (src.t === "slice") {
		const found = allSongs().find((song) => song.id === src.track);
		if (!found) throw new Error("元の曲がありません");
		const buffer = sliceBuffer((await prepareSong(found)).buffer, src.a, src.b);
		return src.beats ? fitToBeats(buffer, src.beats) : { buffer, loop: 0 };
	} // A loop with a fixed number of beats follows the tempo.
	if (src.t === "part") {
		const song = allSongs().find((song) => song.id === src.track);
		if (!song || song.file || song.buffer) throw new Error("元の曲がありません");
		const bars = partBarCount(song, src.part, src.duck);
		const sec = bars * 4 * secondsPerBeat();
		const result = await renderSong(song, {
			bpm: projectBpm(),
			form: [[bars * 2, src.duck ? [src.part, "kick"] : [src.part]]],
			only: src.part,
			gain: 0.5,
		});
		return { buffer: sliceBuffer(result.buffer, sec, sec * 2), loop: sec };
	} // Uses the second pass, where the echoes of the first already sound.
	if (src.t === "notes") {
		const stepSeconds = secondsPerBeat() / 4;
		// In the worker: a clip as long as a song takes seconds, in which the page would stand still.
		const { sound, p, bars, notes } = src;
		const job = { kind: "notes", src: { sound, p, bars, notes }, stepSeconds, tune: TUNING };
		return { buffer: createBuffer((await runInWorker(job)).chs), loop: (bars || 1) * 16 * stepSeconds };
	}
	if (src.t === "seq") {
		const stepSeconds = secondsPerBeat() / 4;
		const stepCount = (src.bars || 1) * 16;
		const sec = stepCount * stepSeconds;
		const offline = new OfflineAudioContext(2, Math.ceil(sec * 2 * SAMPLE_RATE), SAMPLE_RATE);
		const last = {};
		const padSources = {};
		for (const i in src.pads) padSources[i] = await ensureSource(src.pads[i].src);
		for (let k = 0; k < stepCount * 2; k++)
			for (const i in src.steps) {
				const hitS = STEP_FORCE[src.steps[i][k % stepCount]];
				if (hitS && padSources[i] && !src.pads[i].mute) {
					const [late, force] = feltHit(src.feel, +i, k % stepCount);
					const time = (k + late + (k % 2 ? (src.swing || 0) / 100 : 0)) * stepSeconds;
					const mark = src.steps[i][k % stepCount];
					const repeats = STEP_REPEATS[mark] || 1;
					if (mark !== "?" || stepPlays(+i, k))
						for (let q = 0; q < repeats; q++) {
							const hitTime = time + (q * stepSeconds) / repeats;
							const { choke } = src.pads[i];
							const group = Object.keys(last).filter((j) => j !== i && choke && src.pads[j].choke === choke);
							const cutAt = chokeAt(
								group.map((j) => last[j]),
								hitTime,
							);
							last[i]?.stop(hitTime);
							last[i] = playBuffer(
								offline,
								src.pads[i],
								padSources[i],
								hitTime,
								offline.destination,
								hitS * force * (q ? 0.72 : 1),
							);
							if (cutAt < Infinity) last[i].stop(cutAt);
						}
				}
			}
		return { buffer: sliceBuffer(await offline.startRendering(), sec, sec * 2), loop: sec };
	}
	throw new Error("不明な音源です");
}

const SOURCES_KEPT = 160;
let trimsSources = false;
/** Lets go of the oldest sounds beyond that many, but never of one that the song or a pad uses: it would fall silent. */
function trimSources() {
	if (trimsSources) return;
	trimsSources = true;
	// Once for many that are made in a row.
	setTimeout(() => {
		trimsSources = false;
		const pads = Object.keys(project).filter((key) => key.startsWith("pad:"));
		const used = new Set([...clips(), ...pads.map((key) => project[key])].map(({ src }) => src && sourceKey(src)));
		for (const key of builtSources.keys()) {
			if (builtSources.size <= SOURCES_KEPT) return;
			if (!used.has(key)) builtSources.delete(key);
		}
	}, 0);
}

function ensureSource(src) {
	const key = sourceKey(src);
	let entry = builtSources.get(key);
	if (!entry) {
		entry = {};
		entry.p = buildSource(src)
			.then((result) => {
				result.wave = computePeaks(result.buffer);
				result.max = result.wave.full.reduce((a, b) => Math.max(a, b), 0.02);
				entry.r = result;
				needsRedraw = true;
				return result;
			})
			.catch((x) => {
				entry.err = x.message;
				setTimeout(() => builtSources.delete(key), 1500);
				throw x;
			});
		entry.p.catch(() => {});
		builtSources.set(key, entry);
		if (builtSources.size > SOURCES_KEPT) trimSources();
	}
	return entry.p;
}

const builtSource = (src) => {
	const entry = builtSources.get(sourceKey(src));
	if (!entry) ensureSource(src);
	return entry?.r || null;
};

// Plays one pad hit into any context: live, or the offline one that renders a pattern.
// Levels of a step: soft, normal, accented.
const STEP_FORCE = { o: 0.5, x: 1, X: 1.4, 2: 1, 3: 1, 4: 1, "?": 1 };
const STEP_REPEATS = { 2: 2, 3: 3, 4: 4 };
const PAD_FADE_OUT = 0.004;
const stepPlays = (i, stepIndex) => (Math.imul(i * 31 + stepIndex * 17 + 7, 2654435761) >>> 0) / 4294967296 < 0.5;

function playBuffer(context, pad, built, when, dest, force = 1) {
	const source = context.createBufferSource();
	const gain = context.createGain();
	let buffer = built.buffer;
	if (pad.rev) {
		if (!built.back) {
			built.back = new AudioBuffer({
				length: buffer.length,
				numberOfChannels: buffer.numberOfChannels,
				sampleRate: buffer.sampleRate,
			});
			for (let i = 0; i < buffer.numberOfChannels; i++)
				built.back.copyToChannel(Float32Array.from(buffer.getChannelData(i)).reverse(), i);
		}
		buffer = built.back;
	}
	const startAt = clamp(pad.start ?? 0, 0, 0.99) * buffer.duration;
	const until = clamp(pad.end ?? 1, 0.01, 1) * buffer.duration;
	const from = pad.rev ? buffer.duration - until : startAt;
	const len = Math.max(0.005, until - startAt);
	const vol = (pad.vol ?? 0.8) ** 2 * 1.3 * force;
	source.buffer = buffer;
	source.playbackRate.value =
		2 ** ((pad.pitch || 0) / 12) * (pad.src.t === "slice" || pad.src.t === "file" ? (+project.a4 || 440) / 440 : 1);
	const seconds = len / source.playbackRate.value;
	const atk = Math.min((pad.atk || 0) / 1000, seconds * 0.95, seconds - PAD_FADE_OUT);
	if (atk > 0.0004) {
		gain.gain.setValueAtTime(0, when);
		gain.gain.linearRampToValueAtTime(vol, when + atk);
	} else gain.gain.setValueAtTime(vol, when);
	{
		let tail = source.connect(gain);
		if ((pad.cut ?? 1) < 0.995 || pad.res) {
			const brightness = context.createBiquadFilter();
			brightness.type = "lowpass";
			brightness.frequency.value = 120 * 150 ** (pad.cut ?? 1);
			brightness.Q.value = pad.res || 1;
			tail = tail.connect(brightness);
		}
		if (pad.lowc > 10) {
			const lowCut = context.createBiquadFilter();
			lowCut.type = "highpass";
			lowCut.frequency.value = pad.lowc;
			tail = tail.connect(lowCut);
		}
		if (pad.pan) {
			const panner = context.createStereoPanner();
			// Else a mono sound would fall by 3 dB as soon as it leaves the middle.
			panner.channelCount = 2;
			panner.channelCountMode = "explicit";
			panner.pan.value = pad.pan;
			tail = tail.connect(panner);
		}
		if ((pad.dec ?? 1) < 0.995 && pad.mode !== "loop") {
			const gain = context.createGain();
			gain.gain.setValueAtTime(1, when);
			gain.gain.setTargetAtTime(0, when + 0.004, Math.max(0.008, len * pad.dec ** 2 * 0.45));
			tail = tail.connect(gain);
		}
		tail.connect(dest);
	}
	if (pad.mode === "loop") {
		source.loop = true;
		source.loopStart = from;
		source.loopEnd = from + len;
		source.start(when, from);
	} else {
		source.start(when, from, len);
		gain.gain.setValueAtTime(vol, when + Math.max(0, seconds - PAD_FADE_OUT));
		gain.gain.linearRampToValueAtTime(0, when + seconds);
	}
	let endsAt = Infinity;
	return {
		s: source,
		at: when,
		stop: (time = context.currentTime) => {
			// Of several stops the source heeds the last: a later one would let a sound ring again that was stopped before.
			if (time >= endsAt) return;
			endsAt = time;
			try {
				gain.gain.cancelScheduledValues(time);
				gain.gain.setValueAtTime(atk > 0.0004 ? vol * clamp((time - when) / atk, 0, 1) : vol, time);
				gain.gain.linearRampToValueAtTime(0, time + 0.006);
				source.stop(time + 0.01);
			} catch {}
		},
	};
}

/**
 * What a hit at `when` does to the other voices of its choke group: those that sound end there. One that was queued for
 * later is left to start; the answer is when the first of those starts, where the new hit ends in its turn (else Infinity).
 */
function chokeAt(voices, when) {
	let cutAt = Infinity;
	for (const voice of voices)
		if (voice.at > when) cutAt = Math.min(cutAt, voice.at);
		else voice.stop(when);
	return cutAt;
}
