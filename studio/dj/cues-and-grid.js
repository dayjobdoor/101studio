// Saves cues and hand-set beat grids per file, so that they are back when the same file is added again.

const fileKey = (song) => `${song.file.name}|${song.file.size}`;
/** What is kept of a song goes by this: its file, or its id when it has none. */
const songKey = (song) => (song.file ? fileKey(song) : song.id);
const cuesKey = (song) => "cue:" + songKey(song);

const saveCues = (deck) => {
	if (deck.track)
		commit(
			{
				[cuesKey(deck.track)]:
					deck.cue || deck.hot.some((cue) => cue != null)
						? { cue: +deck.cue.toFixed(3), hot: deck.hot.map((cue) => (cue == null ? null : +cue.toFixed(3))) }
						: null,
			},
			false,
		);
};

const fixKey = (song) => `fix:${fileKey(song)}`;

/**
 * Which of a song's beats (`beatTimes`) begins its first whole bar: `down` is a time set by hand, `downBeat` the beat that was
 * heard, and a steady song's `off` is where a bar begins. 0 where the bars are not known.
 */
function firstBarBeat({ grid, down, downBeat, beats: played, off }, beats) {
	if (grid !== 4) return 0;
	if (down == null && downBeat != null) return mod(downBeat, 4);
	const barAt = down ?? (played ? null : off);
	if (barAt == null) return 0;
	let nearest = 0;
	beats.forEach((beat, i) => {
		if (Math.abs(beat - barAt) < Math.abs(beats[nearest] - barAt)) nearest = i;
	});
	return nearest % 4;
}

// Sets a deck's beat grid by hand and saves it for the file.
async function saveGrid(deck, bpm, at, grid = deck.grid) {
	if (!deck.track?.file || !(bpm >= 40 && bpm <= 220)) return;
	const song = deck.track;
	const before = gridOf(deck);
	let fix;
	if (deck.beats && Math.abs(bpm / deck.bpm - 1) < 0.002 && grid === 4)
		fix = { hint: deck.bpm, near: project[fixKey(song)]?.near ?? null, down: +at.toFixed(3), sure: true };
	else if (deck.beats || project[fixKey(song)]?.hint) {
		const buffer = deck.buffer;
		const result = (
			await runInWorker({
				kind: "grid",
				ch: buffer.getChannelData(0).slice(),
				sr: buffer.sampleRate,
				hint: bpm,
				near: at,
			})
		).tempo;
		if (deck.track !== song) return;
		fix = result.beats
			? { hint: bpm, near: +at.toFixed(3), sure: true }
			: { bpm: result.bpm, off: +mod(at, 60 / result.bpm).toFixed(4), grid, sure: true };
		if (result.beats) {
			deck.anchor();
			deck.beats = result.beats;
			deck.down = 0;
			deck.bpm = result.bpm;
		}
	} else fix = { bpm: +bpm.toFixed(2), off: +mod(at, (60 / bpm) * (grid === 4 ? 4 : 1)).toFixed(4), grid, sure: true };
	deck.anchor();
	deck.loop = deck.slip = null;
	if (deck.src?.s) deck.src.s.loop = false;
	deck.sure = true;
	if (fix.hint) {
		deck.grid = grid;
		if (fix.down != null) {
			deck.down = 0;
			deck.down = Math.round(deck.bn(fix.down));
		}
	} else {
		deck.beats = null;
		deck.down = 0;
		deck.bpm = fix.bpm;
		deck.off = fix.off;
		deck.grid = fix.grid;
	}
	const cached = songCache.get(song);
	if (cached)
		Object.assign(cached, {
			bpm: deck.bpm,
			off: deck.off,
			grid: deck.grid,
			beats: deck.beats,
			down: fix.down ?? null,
			downBeat: null,
			sure: true,
		});
	song.bpm = deck.bpm;
	const after = { ...gridOf(deck), fix };
	if (await commit({ [fixKey(song)]: fix }, false))
		noteDjStep({ words: "BPM と拍の位置", undo: () => putGrid(song, before), redo: () => putGrid(song, after) });
	followGrid(deck);
	showGridStep();
}
