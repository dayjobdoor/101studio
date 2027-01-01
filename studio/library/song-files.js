// Writes tags into the songs' own files. The page makes a new head for a song (`audio/song-tags.js`); for a song of a linked
// folder the Mac puts it before the sound, which it only copies (`mac/song-head.ts`), and keeps the old one.

/** A folder outside Music was chosen to be read: the studio writes nothing there. */
const isReadOnly = (song) => song.id.startsWith("m:/");
const isTaggable = (song) =>
	!!song.file &&
	!isReadOnly(song) &&
	/\.(mp3|flac)$/i.test(song.file.name) &&
	(!!song.dir || (!!song.kept && !!pi.files));

/** Undoing what came before a file's length changed must find the song under its new name. */
function renameInHistory(from, to) {
	for (const stack of [undoStack, redoStack])
		for (const step of stack)
			for (const key of Object.keys(step)) {
				const colon = key.indexOf(":");
				if (colon < 1 || key.slice(colon + 1) !== from) continue;
				step[key.slice(0, colon + 1) + to] = step[key];
				delete step[key];
			}
}

/** A file is known by its name and length: what is kept of a song moves along when its length changes. */
function moveSongKeys(from, to) {
	if (from === to) return {};
	renameInHistory(from, to);
	if (pi.files) movePrint(from, to).catch(() => {});
	const changes = {};
	if (songFactsKept.analyses[from]) {
		if (!songFactsKept.analyses[to]) keepAnalysis(to, songFactsKept.analyses[from]);
		delete songFactsKept.analyses[from];
	}
	if (songFactsKept.loudness[from]) {
		keepLoudness(to, songFactsKept.loudness[from]);
		forgetLoudness(from);
	}
	for (const key of Object.keys(project)) {
		const colon = key.indexOf(":");
		if (colon > 0 && key.slice(colon + 1) === from) {
			changes[key.slice(0, colon + 1) + to] = deepCopy(project[key]);
			changes[key] = null;
		}
	}
	if (project.mc?.songs?.[from]) {
		const { [from]: words, ...songs } = project.mc.songs;
		changes.mc = { ...deepCopy(project.mc), songs: { ...songs, [to]: words } };
	}
	return changes;
}

async function adoptLength(song, size) {
	const from = songKey(song);
	forgetCover(from);
	const { name, type } = song.file;
	if (song.dir) song.file.size = size;
	else song.file = storedFile({ id: song.id, name, size, type });
	const changes = moveSongKeys(from, songKey(song));
	if (Object.keys(changes).length) await commit(changes, false);
}

/** Writes `changes` (fields as `changedSongHead` takes them) into a song's file. The sound stays as it is. */
async function writeSongTags(song, changes) {
	const bytes = new Uint8Array(await song.file.arrayBuffer());
	const { head } = changedSongHead(bytes, changes);
	if (song.dir) {
		const id = "tags-" + createId();
		await pi.deskTake(id, new Blob([head]));
		const { size } = await callMac("songHead", { path: song.id.slice(2), size: bytes.length, id });
		await adoptLength(song, size);
		return;
	}
	const { type } = song.file;
	const blob = new Blob([head, bytes.subarray(readSongTags(bytes).length)], { type });
	await pi.files.put({ id: song.id, name: song.file.name, type: type || "", use: "library" }, blob);
	await adoptLength(song, blob.size);
}

/** Takes back the last writing into a song of a linked folder. */
async function takeBackTags(song) {
	const { size } = await callMac("songHeadBack", { path: song.id.slice(2) });
	await adoptLength(song, size);
}

const writing = { on: false, stop: false };
/** Writes many songs one after another, telling how far it is; a song that fails does not stop the rest. */
async function writeManyTags(songs, changesOf) {
	if (writing.on) return showToast("前の書き込みが続いています。");
	const able = songs.filter(isTaggable);
	if (!able.length)
		return showToast(
			"タグを書き込める曲がありません。書き込めるのは、MP3 と FLAC で、ミュージックかスタジオの中にある曲です。",
		);
	const names = able.length === 1 ? `「${able[0].name}」` : `${able.length} 曲`;
	const left = songs.length - able.length;
	const sure = await confirmDialog(
		`${names}のファイルにタグを書き込みますか？ 変えるのは先頭のタグだけで、音は変わりません。フォルダの曲は、曲の詳細から元に戻せます。${left ? `（ほかの ${left} 曲は、書き込めない形式か、ミュージックの外にあるか、まだ保存されていません）` : ""}`,
		"書き込む",
	);
	if (!sure) return;
	writing.on = true;
	let done = 0;
	const failed = [];
	for (const song of able) {
		try {
			await writeSongTags(song, changesOf(song));
			done++;
		} catch (error) {
			failed.push([song, explainMacError(error.message)]);
		}
		if (able.length > 3) showToast(`タグを書き込んでいます… ${done + failed.length} / ${able.length}`);
	}
	writing.on = false;
	renderSongList();
	if (failed.length)
		showToast(
			`${done} 曲に書き込みました。${failed.length} 曲は書けませんでした。「${failed[0][0].name}」: ${failed[0][1]}`,
			true,
		);
	else
		showToast(
			able.length === 1
				? `${names}に書き込みました。音は変えていません。`
				: `${done} 曲に書き込みました。音は変えていません。`,
		);
}

const writeLoudnessTags = (songs, { album = false } = {}) => {
	const known = songs.filter(songLoudness);
	if (!known.length) return showToast("まだ測った曲がありません。");
	// Optional Album Gain: groups songs by album tag so tracks on the same album keep relative dynamics.
	const albums = new Map();
	// Different artists have albums of one name ("Greatest Hits").
	const albumOf = (song) => {
		const tags = songTags(song);
		const name = tags.album.trim();
		// Without an album's artist its folder tells: many singers share a record. A song without a folder goes by its own.
		const by =
			tags.albumArtist.trim() ||
			(song.dir ? song.id.slice(0, song.id.lastIndexOf("/") + 1) : "") ||
			tags.artist.replace(/\s*[([]?\b(feat|ft|featuring)\b.*$/i, "").trim();
		return name && JSON.stringify([by, name]);
	};
	if (album) {
		for (const song of known) {
			const albumName = albumOf(song);
			if (!albumName) continue;
			const [lufs, peak] = songLoudness(song);
			const entry = albums.get(albumName) ?? { powers: [], peak: -99 };
			entry.powers.push(10 ** (lufs / 10));
			entry.peak = Math.max(entry.peak, peak);
			albums.set(albumName, entry);
		}
	}
	return writeManyTags(known, (song) => {
		const [lufs, peak] = songLoudness(song);
		const trackGain = REPLAYGAIN_AT - lufs;
		const trackPeak = 10 ** (peak / 20);
		const albumName = album ? albumOf(song) : "";
		const group = albumName ? albums.get(albumName) : null;
		const albumLufs = group ? 10 * Math.log10(group.powers.reduce((a, b) => a + b, 0) / group.powers.length) : null;
		const albumGain = albumLufs != null ? REPLAYGAIN_AT - albumLufs : null;
		const albumPeak = group ? 10 ** (group.peak / 20) : null;
		return {
			gain: trackGain,
			peak: trackPeak,
			...(albumGain != null ? { albumGain, albumPeak } : {}),
			soundCheck: { gain: albumGain ?? trackGain, peak: albumPeak ?? trackPeak },
		};
	});
};

/** Gives the Mac a song that it can't read by itself, and answers what `from` and `what` name: a song of Music is there. */
async function songForMac(song, prefix) {
	if (song.dir && !isReadOnly(song)) return { from: "music", what: song.id.slice(2) };
	const what = prefix + createId();
	// A kept song only looks like a file: what goes out of the frame has to be one.
	await pi.deskTake(what, new Blob([await song.file.arrayBuffer()]));
	return { from: "upload", what };
}

/** Applies bit-exact lossless MP3 global_gain (±1.5 dB steps, zero re-encode) and saves a copy in Music/101 Studio. */
async function makeLosslessMp3GainCopy(song) {
	if (!pi.desk) return showToast("Mac アプリまたは Pi プラグイン版で使えます。", true);
	if (!song?.file || !/\.mp3$/i.test(song.file.name)) {
		return showToast("MP3 無劣化ゲイン調整は MP3 ファイル専用です。", true);
	}
	const loud = songLoudness(song);
	if (!loud) return showToast("先に音量を測定してください（再生または音量パネルで自動測定されます）。", true);
	const { to } = levelSettings();
	const { change } = levelChange(loud, to);
	const steps = Math.round(change / 1.50515);
	if (steps === 0) return showToast(`すでに目標音量（${formatLufs(to)}）の 0.75 dB 以内です。`);
	try {
		showToast(
			`「${song.name}」の MP3 無劣化ゲイン調整（${steps > 0 ? "+" : ""}${(steps * 1.505).toFixed(1)} dB）を実行中…`,
		);
		const res = await callMac("mp3LosslessGain", {
			...(await songForMac(song, "gain-")),
			name: `${song.name} (gain)`,
			steps,
		});
		const lufsText = res.lufs > -70 ? ` · ${formatLufs(res.lufs)}` : "";
		showToast(
			`再エンコードなしで「${res.file}」を保存しました（${res.appliedDb > 0 ? "+" : ""}${res.appliedDb} dB${lufsText}）。`,
		);
	} catch (error) {
		showToast("無劣化ゲイン調整できませんでした。" + explainMacError(error.message), true);
	}
}

/** Losslessly converts a song to FLAC / ALAC / AIFF / WAV / 24-bit preserving sample rate, metadata, and artwork. */
async function convertSongLossless(song, format) {
	if (!pi.desk) return showToast("Mac アプリまたは Pi プラグイン版で使えます。", true);
	if (!song?.file) return showToast("変換できるファイルがありません。", true);
	const isLossySource = /\.(mp3|m4a|aac|ogg|oga|opus|wma)$/i.test(song.file.name);
	if (isLossySource) {
		const ok = await confirmDialog(
			`「${song.file.name}」は非可逆圧縮ファイルです。ロスレス形式に変換しても元の音質以上には戻りません（互換性やタグ管理のための変換になります）。続けますか？`,
			"変換する",
		);
		if (!ok) return;
	}
	try {
		showToast(`「${song.name}」を ${format.toUpperCase()} へロスレス変換しています…`);
		const tags = songTags(song);
		macState.mine = await callMac("songConvert", {
			...(await songForMac(song, "conv-")),
			name: song.name,
			format,
			title: tags.title || "",
			artist: tags.artist || "",
			album: tags.album || "",
		});
		watchMac();
		showToast(`変換を開始しました。完了するとミュージックの「101 Studio」に保存されます。`);
	} catch (error) {
		showToast("変換できませんでした。" + explainMacError(error.message), true);
	}
}
