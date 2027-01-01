// What this browser worked out about the songs' files (their analysis, their loudness), and where it last saw each file of a
// linked folder. It can be worked out again, so it stays out of the project, which everybody shares and which has a limit:
// thousands of songs would fill it.

const FACTS_FILE = "facts";
const songFactsKept = { analyses: {}, loudness: {}, places: {}, covers: {}, timer: 0 };

/** The form of an analysis: one of another form is made again. */
const ANALYSIS_VERSION = 6;

/** What is known of a file by its key: {v, bpm, key, dur, title, ...}. Projects kept these themselves until 0.15. */
const analysisFor = (key) => songFactsKept.analyses[key] ?? project["ana:" + key];
const analysisOf = (song) => analysisFor(fileKey(song));

function keepAnalysis(key, analysis) {
	if (JSON.stringify(songFactsKept.analyses[key]) === JSON.stringify(analysis)) return;
	songFactsKept.analyses[key] = analysis;
	slowShelfCache = null;
	saveFactsSoon();
}

/** A file's loudness by its key: [LUFS, true peak in dB]. Projects kept these themselves up to 0.15. */
const loudnessFor = (key) => songFactsKept.loudness[key] ?? project["loud:" + key];

function keepLoudness(key, loudness) {
	songFactsKept.loudness[key] = loudness;
	saveFactsSoon();
}

function forgetLoudness(key) {
	delete songFactsKept.loudness[key];
	saveFactsSoon();
}

const saveFacts = () => {
	const { analyses, loudness, places, covers } = songFactsKept;
	const blob = new Blob([JSON.stringify({ analyses, loudness, places, covers })], { type: "application/json" });
	return pi.files.put({ id: FACTS_FILE, name: "facts.json", type: "application/json", use: "print" }, blob);
};
/** A shelf of new songs changes them one after another: they are written together. */
function saveFactsSoon() {
	if (!pi.files || songFactsKept.timer) return;
	songFactsKept.timer = setTimeout(() => {
		songFactsKept.timer = 0;
		saveFacts().catch(() => {});
	}, 5000);
}

async function loadFacts() {
	const blob = await pi.files?.get(FACTS_FILE).catch(() => null);
	if (!blob) return;
	try {
		const { analyses, loudness, places, covers } = JSON.parse(await blob.text());
		if (isRecord(analyses)) songFactsKept.analyses = analyses;
		if (isRecord(loudness)) songFactsKept.loudness = loudness;
		if (isRecord(places)) songFactsKept.places = places;
		if (isRecord(covers)) songFactsKept.covers = covers;
	} catch {
		// Cut short while it was written: everything in it is worked out again.
	}
}

/** Beyond this many characters of them the project must be relieved; until then other browsers may still take theirs. */
const FACTS_IN_PROJECT_MAX = 300_000;

/** Takes over what the project still holds of these, and clears it there once it is safely here and in the way there. */
async function takeFactsFromProject() {
	const old = Object.keys(project).filter((key) => /^(ana|loud):/.test(key));
	if (!pi.files || !old.length) return;
	for (const key of old) {
		const kept = key.startsWith("ana:") ? songFactsKept.analyses : songFactsKept.loudness;
		kept[key.slice(key.indexOf(":") + 1)] ??= deepCopy(project[key]);
	}
	try {
		await saveFacts();
	} catch {
		return;
	}
	const size = old.reduce((sum, key) => sum + key.length + JSON.stringify(project[key]).length, 0);
	if (size > FACTS_IN_PROJECT_MAX) await commit(Object.fromEntries(old.map((key) => [key, null])), false);
}

/**
 * A file is known by its name and length. When another app has written its tags, the length is another: what is kept of the
 * song moves along, as the file is still where it was. Another recording may have taken that place: the songs must last
 * equally long, which is known once the new file was analysed. Where this browser never analysed the file before (each
 * analyses for itself), nothing moves: a browser that did will move it.
 */
async function followChangedFiles(songs) {
	const there = new Map([...localSongs, ...folderSongs, ...songs].map((song) => [song.id, song]));
	const present = new Set([...there.values()].filter((song) => song.file).map(fileKey));
	const changes = {};
	for (const song of songs) {
		const before = songFactsKept.places[song.id];
		const now = fileKey(song);
		if (before === now) continue;
		const isGone = before && !present.has(before);
		const [old, found] = [isGone && analysisFor(before), analysisFor(now)];
		if (old?.dur && !found?.dur) continue;
		songFactsKept.places[song.id] = now;
		saveFactsSoon();
		if (isGone && old?.dur && Math.abs(old.dur - found.dur) <= 1) Object.assign(changes, moveSongKeys(before, now));
	}
	if (Object.keys(changes).length) await commit(changes, false);
}
