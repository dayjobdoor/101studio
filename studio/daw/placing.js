// Creates tracks and places songs, files and sounds on the timeline.

let lastDawSignature = "";

/** Brings the DAW to what the project says now: its strips, the sounds of its clips, what plays, the page. */
function followDaw() {
	updateStrips();
	const sig = JSON.stringify([clips(), projectBpm(), project.dubrec?.ev?.length || 0]);
	if (sig !== lastDawSignature) {
		lastDawSignature = sig;
		for (const clip of clips()) ensureSource(clip.src).catch(() => {});
		if (daw.playing) playDaw(null);
	}
	if (daw.sel && !project["clip:" + daw.sel]) daw.sel = null;
	renderDaw();
}

const snapToGrid = (beat, gridStep = +$("dGrid").value) => (gridStep ? Math.round(beat / gridStep) * gridStep : beat);

const createTrack = (name, i = tracks().length) => [
	createId(),
	{ name, ord: (tracks().at(-1)?.ord ?? -1) + 1, vol: 0.8, pan: 0, color: TRACK_COLORS[i % TRACK_COLORS.length] },
];

// Places a recorded song, whole or as three stems, fitted to the project's tempo (or the project takes the song's).
async function placeSong(song, three = false) {
	try {
		showToast(
			three
				? `「${song.name}」をドラム、ベース、上ものに分けています。1〜2分かかることがあります…`
				: `「${song.name}」のテンポを合わせています…`,
		);
		const isSameSong = watchSongInWork();
		const grid = await prepareSong(song);
		if (!isSameSong()) throw new Error(LEFT_MEANWHILE);
		const empty = !clips().length;
		const ok = grid.sure !== false || grid.beats;
		const bpm =
			empty && ok
				? clamp(
						+(grid.bpm < 60 ? grid.bpm * 2 : grid.bpm > 170 ? grid.bpm / 2 : grid.bpm).toFixed(
							grid.beats ? 0 : 2,
						),
						60,
						200,
					)
				: projectBpm();
		if (empty && ok && bpm !== projectBpm()) await commitOrFail({ bpm });
		const at = empty ? 0 : Math.round(daw.pos / 4) * 4;
		const changes = {};
		const trackCount = tracks().length;
		let ord = (tracks().at(-1)?.ord ?? -1) + 1;
		let first = null;
		const parts = three
			? [
					["drums", "ドラム"],
					["bass", "ベース"],
					["music", "上もの"],
				]
			: [[null, song.name]];
		const srcs = parts.map(([part]) => ({
			t: "file",
			id: song.id,
			...(part ? { stem: part } : {}),
			...(ok ? { warp: 1 } : {}),
		}));
		let len = 0;
		for (const src of srcs) len = Math.max(len, (await ensureSource(src)).buffer.duration / secondsPerBeat());
		parts.forEach(([_part, name], i) => {
			const id = createId();
			const clipId = createId();
			first ??= clipId;
			changes["trk:" + id] = {
				name: name.slice(0, 40),
				ord: ord++,
				vol: 0.8,
				pan: 0,
				color: TRACK_COLORS[(trackCount + i) % TRACK_COLORS.length],
			};
			changes["clip:" + clipId] = { trk: id, at, len: +len.toFixed(4), off: 0, name, src: srcs[i] };
		});
		if (!isSameSong()) throw new Error(LEFT_MEANWHILE);
		await commitOrFail(changes);
		daw.sel = first;
		showToast(
			three
				? "3つのトラックに分けました。DUB画面で抜き差しできます。"
				: ok
					? `テンポを ${Math.round(bpm)} に合わせて置きました。`
					: "テンポがはっきりしない曲なので、そのまま置きました。",
			!ok,
		);
		return true;
	} catch (error) {
		showToast(`「${song.name}」を置けませんでした。${error.message}`, true);
		return false;
	}
}

function unpackSong(song) {
	const empty = !clips().length;
	const changes = {};
	let ord = (tracks().at(-1)?.ord ?? -1) + 1;
	let trackCount = tracks().length;
	const at = empty ? 0 : Math.round(daw.pos / 4) * 4;
	if (song.file || song.buffer) {
		placeSong(song);
		return;
	}
	if (empty) changes.bpm = clamp(+song.bpm || 120, 60, 200);
	const form =
		Array.isArray(song.sections) && song.sections.length
			? song.sections.map((section) => [
					clamp(section?.bars | 0, 1, 64),
					Array.isArray(section?.parts) ? section.parts : SONG_PARTS,
				])
			: DEFAULT_ARRANGEMENT;
	for (const part of SONG_PARTS) {
		if (!song[part]?.length) continue;
		const id = createId();
		const drum = ["kick", "snare", "clap", "hat", "open"].includes(part);
		let bar = 0;
		let open = null;
		let any = false;
		const flush = () => {
			if (open) {
				changes["clip:" + createId()] = {
					trk: id,
					at: at + open.bar * 4,
					len: open.n * 4,
					off: (open.bar % partBarCount(song, part, open.duck)) * 4,
					name: part,
					src: { t: "part", track: song.id, part, duck: open.duck },
				};
				any = true;
			}
			open = null;
		};
		for (const [bars, parts] of form) {
			const duck = !drum && parts.includes("kick") && song.kick ? 1 : 0;
			if (!parts.includes(part)) flush();
			else if (open && open.duck === duck) open.n += bars;
			else {
				flush();
				open = { bar, n: bars, duck };
			}
			bar += bars;
		}
		flush();
		if (any) {
			changes["trk:" + id] = {
				name: part,
				ord: ord++,
				vol: 0.8,
				pan: 0,
				color: TRACK_COLORS[trackCount++ % TRACK_COLORS.length],
			};
		}
	}
	commit(changes);
	showToast(`「${song.name}」をパートごとのトラックに展開しました。`);
}

async function placeFile(file, then) {
	const isSameSong = watchSongInWork();
	let buffer;
	try {
		buffer = await decodeAudio(file);
	} catch {
		showToast(`「${file.name}」を読み込めませんでした。対応していない形式か、壊れている可能性があります。`, true);
		return;
	}
	if (!isSameSong()) {
		showToast(LEFT_MEANWHILE, true);
		return;
	}
	const id = createId();
	audioFiles.set(id, buffer);
	if (pi.files)
		pi.files
			.put({ id, name: file.name, type: file.type || "", use: "clip" }, file)
			.catch(() => showToast(`「${file.name}」をこの端末に保存できませんでした。画面を閉じると消えます。`, true));
	then(id, buffer, file.name.replace(/\.[^.]+$/, ""));
}

function trackForClip(changes, name, at, len) {
	let id =
		daw.trk &&
		project["trk:" + daw.trk] &&
		!clips().some((clip) => clip.trk === daw.trk && clip.at < at + len && clip.at + clip.len > at)
			? daw.trk
			: null;
	if (!id) {
		const [newId, newTrack] = createTrack(name);
		changes["trk:" + newId] = newTrack;
		id = newId;
		daw.trk = newId;
	}
	return id;
}

// Places a dropped sound. One long enough to have a tempo is fitted to the grid.
async function placeAudioClip(id, buffer, name) {
	const isSameSong = watchSongInWork();
	let src = { t: "file", id };
	if (buffer.duration > 12)
		try {
			const grid = await clipGrid(id, buffer);
			if (grid.sure) src = { ...src, warp: 1 };
		} catch {}
	try {
		const built = await ensureSource(src);
		if (!isSameSong()) throw new Error(LEFT_MEANWHILE);
		addClip(src, built.buffer.duration / secondsPerBeat(), name);
		showToast(
			src.warp ? `「${name}」のテンポを ${Math.round(projectBpm())} に合わせました。` : `「${name}」を置きました。`,
		);
	} catch (error) {
		showToast("置けませんでした。" + error.message, true);
	}
}

function addClip(src, len, name) {
	const changes = {};
	const at = Math.max(0, snapToGrid(daw.pos, 4));
	const trk = trackForClip(changes, name, at, len);
	const id = createId();
	changes["clip:" + id] = { trk, at, len, off: 0, name, src };
	daw.sel = id;
	commit(changes);
	return id;
}
