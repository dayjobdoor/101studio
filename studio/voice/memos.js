// Voice memos: `memo:<id>` {name, at, dur, a?, b?, text?, tags?, pin?, lyric?}, `a`-`b` the part kept. The audio stays in this
// browser. The page that lists them is `voice/notes.js`; a voice over the song is recorded by `voice/voice-take.js`.

const MEMO_MAX_SECONDS = 900;
let memoRecording = null;
let memoPlayback = null;
/** Counts what was asked of the memos' player: a memo that is still loading plays only when nothing was asked since. */
let memoAsks = 0;
const memos = () => entriesOf("memo:").sort((a, b) => (b.at || 0) - (a.at || 0));
/** Whether a voice is being recorded over the song (a memo by itself has nowhere to go afterwards). */
const isVoiceTake = () => !!memoRecording?.onKept;

function encodePcmWav(parts, rate) {
	let length = 0;
	for (const piece of parts) length += piece.length;
	const view = new DataView(new ArrayBuffer(44 + length * 2));
	const writeText = (offset, text) => [...text].forEach((char, i) => view.setUint8(offset + i, char.charCodeAt(0)));
	writeText(0, "RIFF");
	view.setUint32(4, 36 + length * 2, true);
	writeText(8, "WAVEfmt ");
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true);
	view.setUint16(22, 1, true);
	view.setUint32(24, rate, true);
	view.setUint32(28, rate * 2, true);
	view.setUint16(32, 2, true);
	view.setUint16(34, 16, true);
	writeText(36, "data");
	view.setUint32(40, length * 2, true);
	let offset = 44;
	for (const piece of parts) for (let i = 0; i < piece.length; i++, offset += 2) view.setInt16(offset, piece[i], true);
	return new Blob([view], { type: "audio/wav" });
}

/** Records until `stopMemo`. A voice take is told by `onKept` that its recording is kept, by `onLost` that it is not. */
async function startMemo(onKept, onLost) {
	if (memoRecording) return;
	const recorder = { parts: [], n: 0, peaks: [], rate: 48000, onKept, onLost };
	recorder.f = (samples, rate) => {
		recorder.rate = rate;
		recorder.t0 ??= now() - samples.length / rate;
		const pcm = new Int16Array(samples.length);
		let peak = 0;
		for (let i = 0; i < samples.length; i++) {
			const value = clamp(samples[i], -1, 1);
			peak = Math.max(peak, Math.abs(value));
			pcm[i] = value * 32767;
		}
		recorder.parts.push(pcm);
		recorder.n += samples.length;
		recorder.peaks.push(peak);
		needsRedraw = true;
		if (recorder.n / rate > MEMO_MAX_SECONDS) stopMemo();
	};
	memoRecording = recorder;
	renderMemos();
	try {
		await openMic(recorder.f);
	} catch (error) {
		memoRecording = null;
		renderMemos();
		showToast("録音できません。" + error.message, true);
		throw error;
	}
}

/** A recording that could not be kept is not lost: it leaves as a file. */
async function handOutMemo(id, name, wav) {
	try {
		await pi.save(`${name.replace(/[/\\:]/g, "-")}.wav`, wav);
	} catch {
		showToast("ボイスメモを保存できませんでした。空き容量を確認してください。", true);
		return;
	}
	showToast("ボイスメモを一覧に保存できなかったので、WAV ファイルとして書き出しました。", true);
	pi.files.remove(id).catch(() => {});
}

/** Ends the recording and keeps nothing of it. */
function dropMemo() {
	const recorder = memoRecording;
	if (!recorder) return;
	memoRecording = null;
	closeMic(recorder.f);
	renderMemos();
	return recorder;
}

/** The recording that is being kept, and laid down where it was made for that. */
let memoBeingKept = Promise.resolve();
function stopMemo() {
	const recorder = dropMemo();
	if (recorder) memoBeingKept = keepMemo(recorder);
	return memoBeingKept;
}
async function keepMemo(recorder) {
	if (recorder.n < recorder.rate * 0.3) {
		showToast("短すぎるので保存しませんでした。");
		recorder.onLost?.();
		return;
	}
	const id = "memo" + createId();
	const date = new Date();
	const name = `メモ ${date.getMonth() + 1}/${date.getDate()} ${date.getHours()}:${String(date.getMinutes()).padStart(2, "0")}`;
	const wav = encodePcmWav(recorder.parts, recorder.rate);
	const dur = +(recorder.n / recorder.rate).toFixed(2);
	try {
		await pi.files.put({ id, name: name + ".wav", type: "audio/wav", use: "memo" }, wav);
		await commitOrFail(
			{
				["memo:" + id]: {
					name: recorder.name || name,
					at: Date.now(),
					dur,
					...(recorder.lyric ? { lyric: recorder.lyric } : {}),
				},
			},
			false,
		);
	} catch {
		await handOutMemo(id, name, wav);
		recorder.onLost?.();
		return;
	}
	if (recorder.onKept) recorder.onKept(id, dur, recorder);
	else showToast("ボイスメモを保存しました。");
	return id;
}

/** The part of a memo that is kept: its trim, or all of it. */
const memoRange = (memo) => {
	const length = memo.dur || 0;
	const from = clamp(memo.a ?? 0, 0, length);
	return [from, clamp(memo.b ?? length, from, length)];
};

async function hummingToMidi(memo) {
	try {
		showToast("鼻歌を音符にしています…");
		const buffer = await audioFileById(memo.id);
		const [from, to] = memoRange(memo);
		const { notes } = await runInWorker({
			kind: "hum",
			ch: buffer.getChannelData(0).slice(from * buffer.sampleRate, to * buffer.sampleRate),
			sr: buffer.sampleRate,
			bpm: projectBpm(),
		});
		if (!notes.length) {
			showToast("音の高さを聴き取れませんでした。伴奏なしで、はっきり歌った録音で試してください。", true);
			return;
		}
		const bars = loopableBars((notes.at(-1)[0] + notes.at(-1)[1]) / 4);
		daw.trk = null;
		daw.oct = clamp(Math.floor((Math.min(...notes.map((x) => x[2])) - 2) / 12) * 12, 24, 84);
		addClip({ t: "notes", sound: "lead", bars, notes }, bars * 4, memo.name);
		daw.view = "edit";
		showPage("daw");
		showToast(`${notes.length} 個の音符にしました（${projectBpm()} BPM として）。ピアノロールで直せます。`);
	} catch (error) {
		showToast("音符にできませんでした。" + error.message, true);
	}
}

// Memos at another speed, in their own pitch: the last few, by id and speed.
const slowedMemos = new Map();
const MEMO_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5];
let memoSpeed = 1;

async function memoAtSpeed(id, speed) {
	const buffer = await audioFileById(id);
	if (speed === 1) return buffer;
	const key = id + speed;
	if (!slowedMemos.has(key)) {
		const { chs } = await runInWorker({
			kind: "warp",
			chs: channelsOf(buffer),
			sr: buffer.sampleRate,
			inT: [0, buffer.duration],
			outT: [0, buffer.duration / speed],
		});
		slowedMemos.set(key, createBuffer(chs));
		if (slowedMemos.size > 3) slowedMemos.delete(slowedMemos.keys().next().value);
	}
	return slowedMemos.get(key);
}

const memoPosition = () =>
	memoPlayback ? memoPlayback.from + Math.max(0, now() - memoPlayback.startedAt) * memoPlayback.speed : 0;

function stopMemoPlayback() {
	const playing = memoPlayback;
	memoAsks++;
	memoPlayback = null;
	try {
		playing?.s.stop();
	} catch {}
	renderMemos();
}

async function playMemo(id, from = null) {
	if (memoPlayback?.id === id && from == null) {
		stopMemoPlayback();
		return;
	}
	stopMemoPlayback();
	const ask = memoAsks;
	const place = [currentPage, voicePage].join();
	ensureAudio();
	try {
		const [start, end] = memoRange(project["memo:" + id] || {});
		const speed = memoSpeed;
		const buffer = await memoAtSpeed(id, speed);
		if (ask !== memoAsks || place !== [currentPage, voicePage].join()) return;
		const first = from != null && from < (end || Infinity) - 0.05 ? from : start;
		const source = audioCtx.createBufferSource();
		source.buffer = buffer;
		source.connect(masterGain);
		source.onended = () => {
			if (memoPlayback?.s === source) {
				stopMemoPlayback();
				renderVoice();
			}
		};
		source.start(0, first / speed, end > first ? (end - first) / speed : undefined);
		memoPlayback = { id, s: source, from: first, startedAt: now() + outputLag(), speed };
		renderMemos();
	} catch (error) {
		if (ask === memoAsks) showToast("再生できません。" + error.message, true);
	}
}

// Puts a memo in the project where the DAW's playhead is. Answers the clip's id, or null when it was not saved.
async function placeMemo(memo) {
	const [from, to] = memoRange(memo);
	const spb = secondsPerBeat();
	const len = +(Math.max(0.1, to - from) / spb).toFixed(4);
	const at = Math.max(0, snapToGrid(daw.pos, 4));
	const changes = {};
	daw.trk = null;
	const trk = trackForClip(changes, memo.name, at, len);
	const id = createId();
	const src = { t: "file", id: memo.id };
	changes["clip:" + id] = { trk, at, len, off: +(from / spb).toFixed(4), name: memo.name, src };
	if (!(await commit(changes))) return null;
	daw.sel = id;
	return id;
}

async function tuneMemo(memo) {
	const placed = clips().find((clip) => clip.src.id === memo.id && vocalEditorLabel(clip));
	const id = placed?.id ?? (await placeMemo(memo));
	if (!id) return;
	daw.view = "edit";
	showPage("daw");
	openVocalEditor(id);
}

function memoToPad(memo) {
	const [from, to] = memoRange(memo);
	const length = memo.dur || 1;
	commit({
		["pad:" + samplerState.sel]: {
			name: memo.name.slice(0, 12),
			src: { t: "file", id: memo.id },
			vol: 0.9,
			mode: "one",
			...(from > 0 ? { start: +(from / length).toFixed(4) } : {}),
			...(to < length ? { end: +(to / length).toFixed(4) } : {}),
		},
	});
	showToast(`パッド ${(samplerState.sel % 16) + 1} に入れました。`);
}

$("meR").onclick = () => (memoRecording ? stopMemo() : startMemo().catch(() => {}));
