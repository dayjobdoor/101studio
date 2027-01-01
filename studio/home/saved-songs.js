// The songs. Every one with something in it is kept by itself: a while after it was changed, and before another takes its
// place. Each is a file in this browser; `proj:<id>` {name, at, bpm, tracks, len, lyric, look, mark} is its entry in the
// list, which every browser sees: `mark` tells a browser whether its file is the one that was saved last.

const savedProjects = () => entriesOf("proj:").sort((a, b) => (b.at || 0) - (a.at || 0));
const currentSongKeys = () => Object.fromEntries(Object.entries(project).filter(([key]) => SONG_KEYS.test(key)));
/** The song in work as one text: the same song gives the same text, in whatever order its keys were written. */
const songAsText = () =>
	JSON.stringify(
		Object.fromEntries(Object.entries(currentSongKeys()).sort(([one], [other]) => (one < other ? -1 : 1))),
	);
/** Nothing of a song yet: tracks and sections are work too, also before the first clip. */
const isProjectEmpty = () =>
	!clips().length && !project.marks?.length && !Object.keys(project).some((key) => /^(pad:|seq:|trk:)/.test(key));
const projectName = () => project.proj?.name || "名前のない曲";
/** What the project says of the song in work; one it says nothing of yet gets an id and the usual name. */
const songInWork = () => project.proj || { id: createId(), name: projectName() };

const LOOK_ROWS = 6;
const LOOK_CELLS = 32;
const LOOK_PITCHES = 9;
/** The notes of the song's tune: of the clips that play one note at a time above the bass, the one with the most. */
function tuneOfSong() {
	const tunes = clips().filter(({ src }) => {
		if (src.t !== "notes" || !isList(src.notes) || src.notes.length < 5) return false;
		// A strummed chord's notes start hardly apart.
		const starts = new Set(src.notes.map(([start]) => Math.round(start)));
		const middle = src.notes.reduce((sum, note) => sum + note[2], 0) / src.notes.length;
		return starts.size > src.notes.length * 0.8 && middle > 55;
	});
	return tunes.reduce((best, clip) => (clip.src.notes.length > (best?.src.notes.length ?? 0) ? clip : best), null);
}

/**
 * The song's picture for its row in the list, as lines [color, cells]: the first two bars or more of its tune, a line for
 * each height; without one its arrangement, a line for each track; and of a beat alone its steps, a line for each pad.
 */
function songLook() {
	const tune = tuneOfSong();
	if (tune) {
		const pitches = tune.src.notes.map((note) => note[2]);
		const [low, high] = [Math.min(...pitches), Math.max(...pitches)];
		const steps = Math.min(64, (tune.src.bars || 1) * 16) / LOOK_CELLS;
		const lines = Array.from({ length: LOOK_PITCHES }, () => Array(LOOK_CELLS).fill(0));
		for (const [start, length, midi] of tune.src.notes) {
			const line = lines[Math.round(((high - midi) / Math.max(1, high - low)) * (LOOK_PITCHES - 1))];
			// A gap after each note, so that repeated ones are seen as several.
			const from = Math.floor(start / steps);
			for (let cell = from; cell < Math.max(from + 1, (start + length) / steps - 0.5); cell++)
				if (cell < LOOK_CELLS) line[cell] = 1;
		}
		const color = trackColor(
			project["trk:" + tune.trk] ?? {},
			tracks().findIndex((track) => track.id === tune.trk),
		);
		return lines.map((cells) => [color, cells.join("")]);
	}
	if (!clips().length)
		return Array.from({ length: 32 }, (_, i) => i)
			.filter((i) => padAt(i) && hasSteps(sequenceOf(i, 0)))
			.slice(0, LOOK_ROWS)
			.map((i) => [padColor(padAt(i)), [...sequenceOf(i, 0).slice(0, 16)].map((mark) => +hasSteps(mark)).join("")]);
	const length = projectLength();
	return tracks()
		.map((track, i) => {
			const own = clips().filter((clip) => clip.trk === track.id);
			const cells = Array.from({ length: LOOK_CELLS }, (_, cell) => {
				const [from, to] = [cell, cell + 1].map((edge) => (edge * length) / LOOK_CELLS);
				return own.some((clip) => clip.at < to - 0.01 && clip.at + clip.len > from + 0.01) ? 1 : 0;
			});
			return [trackColor(track, i), cells.join("")];
		})
		.filter(([, cells]) => cells.includes("1"))
		.slice(0, LOOK_ROWS);
}

/** What the list says of the song in work. */
const songEntry = () => ({
	name: projectName(),
	at: Date.now(),
	bpm: projectBpm(),
	tracks: tracks().length,
	len: Math.round(clips().length ? projectLength() * secondsPerBeat() : 0),
	lyric: project.proj?.lyric ?? null,
	look: songLook(),
});

/** Which texts this page knows to be in this browser's files, by the song: {text, mark}, digests of it and of its entry. */
const filedHere = new Map();
let filing = Promise.resolve();

/**
 * The id of the song in work, which gets one now when it has none yet: "" where that is refused. What takes a while, such as
 * a film, asks for it at its start: the song keeps itself meanwhile, and would seem another one at the end.
 */
async function idOfSongInWork() {
	if (!songInWorkId())
		await commit({ proj: { name: projectName(), ...project.proj, id: createId() } }, false).catch(() => {});
	return songInWorkId();
}

/**
 * Keeps the song in work as it is at this moment; answers its id. Two keepings of one song write one after the other, or an
 * older text could end up in the file with the newer one's mark. Only the song's own entry is written then, never what
 * song is in work: another may have been opened meanwhile.
 */
async function saveProject() {
	if (!pi.files) throw new Error("曲を残せるのは、Pi のプラグイン版だけです");
	if (!(await idOfSongInWork())) throw new Error("曲の一覧に書き込めませんでした。");
	const { id } = project.proj;
	const text = songAsText();
	const mark = shortDigest(text);
	const entry = { ...songEntry(), mark };
	const edits = songEdits;
	const listed = project["proj:" + id];
	const filed = filedHere.get(id);
	const isKept =
		!!listed &&
		filed?.text === mark &&
		filed.mark === listed.mark &&
		listed.name === entry.name &&
		(listed.lyric ?? null) === entry.lyric;
	if (!isKept) {
		const writing = filing.then(async () => {
			await pi.files.put(
				{ id: "proj:" + id, name: entry.name, type: "application/json", use: "project" },
				new Blob([text], { type: "application/json" }),
			);
			if (!(await commit({ ["proj:" + id]: entry }, false))) throw new Error("曲の一覧に書き込めませんでした。");
			filedHere.set(id, { text: mark, mark });
		});
		filing = writing.catch(() => {});
		await writing;
	}
	if (id === songInWorkId()) keeping.edits = edits;
	return id;
}

/** Ends what plays and records: a take becomes part of the song only then. One that can't be saved keeps the song open. */
async function finishTakes() {
	const before = lastSaving;
	if (isTakeRunning()) await stopVoiceTake();
	// One that was stopped a moment ago may not be laid down yet.
	await memoBeingKept;
	if (voiceTake) closeVoiceTake();
	if (daw.playing || noteTake.on) stopDaw();
	// What is about to play still waits for its sounds: it would begin in the next song.
	else daw.job++;
	if (samplerState.playing) stopSequence();
	if (lastSaving !== before && !(await lastSaving)) throw new Error("録音したものを保存できませんでした。");
}
/**
 * Keeps the song in work before another takes its place, and answers whether there was one. Whether it is empty is asked only
 * once the recording has ended: it may be all there is.
 */
async function saveBeforeLeaving() {
	await finishTakes();
	if (isProjectEmpty() || !pi.files) return false;
	await saveProject();
	return true;
}

/** How often another song, or another state of this one, was put in the song's place. */
let songSwaps = 0;
/**
 * Answers whether the song in work is still the one it is now: for work that takes a while and then writes into it. Another
 * page or an undo may change the song too, which only its id tells; a song that has none yet may get one meanwhile.
 */
function watchSongInWork() {
	const [swaps, id] = [songSwaps, songInWorkId()];
	return () => swaps === songSwaps && (!id || id === songInWorkId());
}
const LEFT_MEANWHILE = "途中で別の曲を開いたので、やめました。";

const KEEP_AFTER = 3000;
const KEEP_AT_LEAST_EVERY = 60_000;
/** `edits`: how many changes the kept song has; `seen` and `at`: how many there were when they were counted last, and when. */
const keeping = { edits: 0, seen: 0, at: 0, waits: 0, on: false, failed: false };

/** Whether the song in work is to be kept anew: this page changed it, or no list has it as it is called now. */
function isSongToKeep() {
	if (isProjectEmpty() || isOnlyHeardTake()) return false;
	if (songEdits !== keeping.edits) return true;
	const listed = project["proj:" + songInWorkId()];
	const isListed = listed && listed.name === projectName() && (listed.lyric ?? null) === (project.proj.lyric ?? null);
	return !isListed && !document.hidden;
}

/** Keeps the song once its changes have come to rest. That it could not is said once, until one is kept again. */
async function keepSongInWork(time = Date.now()) {
	if (!booted || !pi.files || recording || keeping.on) return;
	if (songEdits !== keeping.seen) Object.assign(keeping, { seen: songEdits, at: time });
	if (!isSongToKeep()) {
		keeping.waits = time;
		return;
	}
	if (time - keeping.at < KEEP_AFTER && time - keeping.waits < KEEP_AT_LEAST_EVERY) return;
	keeping.on = true;
	try {
		await saveProject();
		Object.assign(keeping, { waits: time, failed: false });
	} catch (error) {
		// Tried again when the next change has come to rest, or in a minute.
		Object.assign(keeping, { waits: time, at: time + KEEP_AT_LEAST_EVERY });
		if (!keeping.failed) showToast(`「${projectName()}」を曲の一覧に残せませんでした。` + error.message, true);
		keeping.failed = true;
	}
	keeping.on = false;
}
setInterval(keepSongInWork, 1000);

/**
 * Puts another song, or another state of this one, in the place of the song in work. The song before must have been kept.
 * Undo stays within a song, and takes only another state of the same one back.
 */
async function swapProject(next, name = "") {
	if (daw.playing) stopDaw();
	if (samplerState.playing) stopSequence();
	const changes = {};
	for (const key of Object.keys(project)) if (SONG_KEYS.test(key)) changes[key] = null;
	Object.assign(changes, next);
	const isOther = !!next.proj && next.proj.id !== songInWorkId();
	// Without files the song before is nowhere else.
	if (!(await commit(changes, !isOther || !pi.files, name || "曲を入れ替える")))
		throw new Error("曲を入れ替えられませんでした。");
	songSwaps++;
	if (isOther && project["proj:" + songInWorkId()]) keeping.edits = songEdits;
	tellUndo();
	watchVersionsFromHere();
	daw.sel = null;
	daw.pos = 0;
	daw.scroll = 0;
	daw.unseen = true;
	renderDaw();
	renderSampler();
	renderHome();
}

/** A listed song's keys from its file here, as it was kept last; null when this browser has no file of it. */
async function listedSongKeys(id) {
	const listed = project["proj:" + id];
	const blob = listed && (await pi.files?.get("proj:" + id));
	if (!blob) return null;
	return { ...JSON.parse(await blob.text()), proj: { id, name: listed.name, lyric: listed.lyric ?? null } };
}

/** Opens a song in the DAW, or plays it where one is (`listen`). */
async function openProject(saved, { listen = false } = {}) {
	try {
		if (songInWorkId() !== saved.id) {
			const blob = await pi.files.get("proj:" + saved.id);
			if (!blob) throw new Error("この曲は、別のブラウザか端末にあります");
			const text = await blob.text();
			// The list is everybody's, the file this browser's: another browser may have saved the song again since.
			if (saved.mark && saved.mark !== shortDigest(text)) {
				const when = new Date(saved.at).toLocaleString(LOCALE, { dateStyle: "medium", timeStyle: "short" });
				const question = `この端末にある「${saved.name}」は、最後に直したとき（${when}）の内容と違います。別のブラウザで直したあとの、古い写しかもしれません。この写しを開きますか？`;
				if (!(await confirmDialog(question, "開く"))) return;
			}
			const kept = await saveBeforeLeaving();
			await swapProject({
				...JSON.parse(text),
				proj: { id: saved.id, name: saved.name, lyric: saved.lyric ?? null },
			});
			filedHere.set(saved.id, { text: shortDigest(songAsText()), mark: project["proj:" + saved.id]?.mark });
			if (!listen)
				showToast(
					kept ? `「${saved.name}」を開きました。前の曲も残してあります。` : `「${saved.name}」を開きました。`,
				);
		}
		if (listen) await hearSong(0);
		else showSongInDaw();
	} catch (error) {
		showToast("開けませんでした。" + error.message, true);
	}
}

/** Shows the song in work in the DAW: all of it, when it has not been seen there yet. */
function showSongInDaw() {
	daw.view = "edit";
	showPage("daw");
	if (daw.unseen) editClip("fit");
	daw.unseen = false;
}

async function startNewProject() {
	try {
		// A recording goes on behind the question, which may be called off.
		if (!isProjectEmpty()) await saveProject();
		const newName = await confirmDialog(
			"新しい曲の名前",
			"作る",
			`新しい曲 ${new Date().getMonth() + 1}-${new Date().getDate()}`,
		);
		if (newName === false) return;
		// What was done while the question was open is kept too.
		const kept = await saveBeforeLeaving();
		await swapProject({ proj: { id: createId(), name: newName.trim().slice(0, 60) || "名前のない曲" } });
		showToast(kept ? "今までの曲を残して、新しい曲を始めました。" : "新しい曲を始めました。");
	} catch (error) {
		showToast("新しい曲を始められませんでした。" + error.message, true);
	}
}

/** The list is everybody's, a song's file one browser's: deleting from a browser without the file takes it from the one that has it. */
async function deleteProject(saved) {
	const isHere = !!(await pi.files.get("proj:" + saved.id).catch(() => null));
	const versions = songVersions(saved.id).length;
	const question = [
		`「${saved.name}」を削除しますか？ 書き出したファイルは残ります。`,
		versions ? `残した版 ${versions} 個も消えます。` : "",
		isHere
			? ""
			: "この曲は、この端末にはありません。削除すると、作ったブラウザや端末でも一覧から消え、開けなくなります。",
	].join("");
	if (!(await confirmDialog(question, "削除する"))) return;
	// The song in work goes from the studio as well: an empty one takes its place.
	if (saved.id === songInWorkId())
		await swapProject({ proj: { id: createId(), name: "名前のない曲" } }).catch(() => {});
	if (saved.id === songInWorkId()) return showToast("削除できませんでした。", true);
	await pi.files.remove("proj:" + saved.id).catch(() => {});
	filedHere.delete(saved.id);
	for (const version of songVersions(saved.id)) await pi.files.remove("ver:" + version.id).catch(() => {});
	await commit({ ["proj:" + saved.id]: null, ["ver:" + saved.id]: null }, false);
	renderHome();
}
