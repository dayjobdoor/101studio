// Reads the collection that rekordbox writes as an XML file: its playlists, cues and beat grids. The format is AlphaTheta's
// own list, https://cdn.rekordbox.com/files/20200410160904/xml_format_list.pdf (linked from rekordbox.com/en/support/developer);
// the name of the command that writes the file is in the manual of rekordbox 7.3.0.

const XML_WORDS = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const plainXml = (text) =>
	text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (whole, hex, decimal, name) => {
		if (name) return XML_WORDS[name] ?? whole;
		const code = hex ? Number.parseInt(hex, 16) : +decimal;
		return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
	});
const XML_TAG = /<!--[\s\S]*?-->|<(\/?)([A-Za-z_][\w.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
const XML_ATTRIBUTE = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const attributesOf = (text) =>
	Object.fromEntries([...text.matchAll(XML_ATTRIBUTE)].map(([, name, a, b]) => [name, plainXml(a ?? b)]));

/** Where a file is, from its address: "file://localhost/Volumes/USB/a%20b.mp3" is "/Volumes/USB/a b.mp3". */
function placeOfFile(address = "") {
	const path = /^file:\/\/(?:localhost)?(\/.*)$/i.exec(address)?.[1];
	if (!path) return "";
	try {
		return decodeURIComponent(path).normalize("NFC");
	} catch {
		return path.normalize("NFC");
	}
}

/** So long the page may stand still while a file of many megabytes is read: a deck lays its sound out four times a second. */
const READ_SLICE_MS = 8;

/**
 * The collection in `text`: {tracks: Map of TrackID, lists: [{name, keys, byPlace}]}. A track is {place, file, size, stars,
 * plays, hot, cue, tempos}; the lists' names have the folders they lie in.
 */
async function readRekordbox(text) {
	const tracks = new Map();
	const lists = [];
	const folders = [];
	let [track, list, isIn] = [null, null, ""];
	let isRekordbox = false;
	let since = performance.now();
	for (const [, closes, name, words = "", isWhole] of text.matchAll(XML_TAG)) {
		if (!name) continue;
		if (performance.now() - since > READ_SLICE_MS) {
			await new Promise((resolve) => setTimeout(resolve));
			since = performance.now();
		}
		if (name === "DJ_PLAYLISTS") isRekordbox = true;
		if (closes) {
			if (name === "NODE") {
				if (list) list = null;
				else folders.pop();
			}
			if (name === "TRACK") track = null;
			if (name === isIn) isIn = "";
			continue;
		}
		if (name === "COLLECTION" || name === "PLAYLISTS") {
			if (!isWhole) isIn = name;
			continue;
		}
		const has = attributesOf(words);
		if (isIn === "COLLECTION" && name === "TRACK") {
			const place = placeOfFile(has.Location);
			track = {
				place,
				file: place.split("/").at(-1),
				size: +has.Size || 0,
				stars: Math.round((+has.Rating || 0) / 51),
				plays: +has.PlayCount || 0,
				cue: null,
				hot: Array(8).fill(null),
				tempos: [],
			};
			if (place) tracks.set(has.TrackID, track);
			if (isWhole) track = null;
		} else if (track && name === "TEMPO") {
			const [at, bpm, beat] = [+has.Inizio, +has.Bpm, +has.Battito || 1];
			if (at >= 0 && bpm > 0) track.tempos.push({ at, bpm, beat, isInFour: (has.Metro || "4/4") === "4/4" });
		} else if (track && name === "POSITION_MARK") {
			// A saved loop is kept as the cue where it begins: this studio's loops are set as they are played.
			const [at, slot] = [+has.Start, +has.Num];
			if (!(at >= 0) || !["0", "4"].includes(has.Type)) continue;
			if (slot >= 0 && slot < 8) track.hot[slot] = at;
			else if (slot === -1 && has.Type === "0") track.cue = Math.min(track.cue ?? at, at);
		} else if (isIn === "PLAYLISTS" && name === "NODE") {
			if (has.Type === "1") {
				const names = [...folders.slice(1), has.Name || ""];
				const made = { name: names.join(" / "), keys: [], byPlace: has.KeyType === "1" };
				lists.push(made);
				if (!isWhole) list = made;
			} else if (!isWhole) folders.push(has.Name || "");
		} else if (list && name === "TRACK") list.keys.push(has.Key);
	}
	if (!isRekordbox) throw new Error("no rekordbox collection");
	const byPlace = new Map([...tracks.values()].map((one) => [one.place, one]));
	return {
		tracks,
		lists: lists.map(({ name, keys, byPlace: isPlace }) => ({
			name,
			tracks: keys.map((key) => (isPlace ? byPlace.get(placeOfFile(key)) : tracks.get(key))).filter(Boolean),
		})),
	};
}

/** The beat grid of a track, as `fix:` keeps one; nothing when it has none that fits. */
function gridOfTrack({ tempos }) {
	const [first] = tempos;
	if (!first || !(first.bpm >= 40 && first.bpm <= 220)) return null;
	const beat = 60 / first.bpm;
	const bar = 4 * beat;
	const barAt = first.at - (first.beat - 1) * beat;
	const bpm = +first.bpm.toFixed(3);
	// One tempo from beginning to end: the grid as it is.
	if (tempos.every((one) => Math.abs(one.bpm - first.bpm) < 0.005)) {
		const grid = first.isInFour ? 4 : 1;
		return { bpm, off: +mod(grid === 4 ? barAt : first.at, grid === 4 ? bar : beat).toFixed(4), grid, sure: true };
	}
	// The tempo wanders: the studio follows the beats itself, beginning with this one.
	return { hint: bpm, near: +first.at.toFixed(3), down: +(barAt < 0 ? barAt + bar : barAt).toFixed(3), sure: true };
}
