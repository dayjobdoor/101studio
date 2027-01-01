// Looks a song up in public catalogs (iTunes, MusicBrainz + Cover Art Archive, Discogs), lyrics databases (LRCLIB,
// lyrics.ovh), and YouTube via yt-dlp. What they answer is untrusted text and is cleaned before use.
import { locate, plainText, run } from "./programs.ts";

export type Found = {
	readonly from: "itunes" | "musicbrainz";
	readonly title: string;
	readonly artist: string;
	readonly album: string;
	readonly genre: string;
	readonly year: string;
	readonly track: string;
	readonly seconds: number;
	/** What `coverOf` takes; empty without a picture. */
	readonly cover: string;
};
const AGENT = "101studio (https://github.com/dayjobdoor/101studio)";
const COVER_MOST = 6 * 1024 * 1024;

const words = (value: unknown, most = 300) => (typeof value === "string" ? plainText(value).slice(0, most) : "");
const list = (value: unknown): Record<string, unknown>[] =>
	Array.isArray(value) ? value.filter((row) => typeof row === "object" && row !== null) : [];
const yearOf = (value: unknown) => /^\d{4}/.exec(words(value))?.[0] ?? "";
const count = (value: unknown) => (typeof value === "number" && value > 0 ? value : 0);

async function answerOf(url: URL, name: string, fetcher: typeof fetch): Promise<Record<string, unknown>> {
	const answer = await fetcher(url, {
		headers: { "User-Agent": AGENT, Accept: "application/json" },
		signal: AbortSignal.timeout(15_000),
	});
	if (!answer.ok) throw new Error(`${name} answered ${answer.status}`);
	return (await answer.json()) as Record<string, unknown>;
}

async function fromItunes(query: string, fetcher: typeof fetch): Promise<Found[]> {
	const url = new URL("https://itunes.apple.com/search");
	url.search = new URLSearchParams({
		term: query,
		media: "music",
		entity: "song",
		limit: "15",
		country: "JP",
	}).toString();
	const { results } = await answerOf(url, "iTunes", fetcher);
	return list(results).map((row) => ({
		from: "itunes" as const,
		title: words(row.trackName),
		artist: words(row.artistName),
		album: words(row.collectionName),
		genre: words(row.primaryGenreName, 60),
		year: yearOf(row.releaseDate),
		track: count(row.trackNumber) ? String(row.trackNumber) : "",
		seconds: Math.round(count(row.trackTimeMillis) / 1000),
		// A larger picture lies beside the small one that is named.
		cover: words(row.artworkUrl100, 500).replace(/\/\d+x\d+bb\.(jpg|png)$/, "/600x600bb.$1"),
	}));
}

/** MusicBrainz asks for no more than one request a second. */
let next = 0;
async function politely(): Promise<void> {
	const wait = next - Date.now();
	next = Math.max(Date.now(), next) + 1_100;
	if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
}
const quoted = (text: string) => `"${text.replace(/["\\]/g, " ")}"`;

async function fromMusicBrainz(title: string, artist: string, fetcher: typeof fetch): Promise<Found[]> {
	const url = new URL("https://musicbrainz.org/ws/2/recording");
	url.search = new URLSearchParams({
		query: artist
			? `recording:${quoted(title)} AND artist:${quoted(artist)}`
			: title.replace(/[^\p{L}\p{N}\s]/gu, " "),
		fmt: "json",
		limit: "15",
	}).toString();
	await politely();
	const { recordings } = await answerOf(url, "MusicBrainz", fetcher);
	return list(recordings).map((row) => {
		const release = list(row.releases)[0] ?? {};
		const id = words(release.id, 36);
		return {
			from: "musicbrainz" as const,
			title: words(row.title),
			artist: list(row["artist-credit"])
				.map((credit) => words(credit.name) + (typeof credit.joinphrase === "string" ? credit.joinphrase : ""))
				.join("")
				.slice(0, 300),
			album: words(release.title),
			genre: words(list(row.tags).sort((a, b) => count(b.count) - count(a.count))[0]?.name, 60),
			year: yearOf(row["first-release-date"]),
			track: words(list(list(release.media)[0]?.track)[0]?.number, 6),
			seconds: Math.round(count(row.length) / 1000),
			cover: /^[0-9a-f-]{36}$/.test(id) ? `https://coverartarchive.org/release/${id}/front-500` : "",
		};
	});
}

/** Songs like the one named, from both catalogs. One that does not answer is left out while the other does. */
export async function lookUpSong(title: string, artist: string, fetcher: typeof fetch = fetch): Promise<Found[]> {
	const [name, by] = [plainText(title).slice(0, 200), plainText(artist).slice(0, 200)];
	if (name === "" && by === "") throw new Error("a title or an artist is needed");
	const answers = await Promise.allSettled([
		fromItunes(`${by} ${name}`.trim(), fetcher),
		fromMusicBrainz(name || by, name ? by : "", fetcher),
	]);
	if (answers.every(({ status }) => status === "rejected")) throw (answers[0] as PromiseRejectedResult).reason;
	return answers.flatMap((answer) => (answer.status === "fulfilled" ? answer.value : [])).filter((song) => song.title);
}

export type FoundDiscogs = {
	readonly from: "discogs";
	readonly title: string;
	readonly artist: string;
	readonly album: string;
	readonly genre: string;
	readonly year: string;
	readonly label: string;
	readonly catno: string;
	readonly cover: string;
	readonly url: string;
};

export type FoundLyrics = {
	readonly from: "lrclib" | "lyricsovh";
	readonly title: string;
	readonly artist: string;
	readonly album: string;
	readonly seconds: number;
	readonly synced: string;
	readonly plain: string;
};

export type YouTubeMatch = {
	readonly id: string;
	readonly title: string;
	readonly channel: string;
	readonly seconds: number;
	readonly url: string;
	readonly thumbnail: string;
};

export type RecognizedSong = {
	readonly provider: "audd";
	readonly found: boolean;
	readonly usedTestToken: boolean;
	readonly note: string;
	readonly title: string;
	readonly artist: string;
	readonly album: string;
	readonly year: string;
	readonly label: string;
	readonly timecode: string;
	readonly cover: string;
	readonly link: string;
};

const multiline = (value: unknown, most = 25_000) =>
	typeof value === "string"
		? value
				.replace(/\r\n?/g, "\n")
				.split("\n")
				.map((line) => plainText(line))
				.join("\n")
				.trim()
				.slice(0, most)
		: "";

/** Splits Discogs "Artist - Release Title" into { artist, album }. */
function splitDiscogsTitle(raw: string): { artist: string; album: string } {
	const cleaned = words(raw, 320);
	const parts = cleaned.split(/\s+[-–—]\s+/);
	if (parts.length >= 2) {
		return {
			artist: parts[0].replace(/\s*\(\d+\)\s*$/, "").trim(),
			album: parts.slice(1).join(" - ").trim(),
		};
	}
	return { artist: "", album: cleaned };
}

/**
 * Searches Discogs releases using a personal access token (`lookup-keys.ts`).
 * Without a token, answers `{ needsToken: true, results: [] }` without calling the API.
 */
export async function lookUpDiscogs(
	title: string,
	artist: string,
	token = "",
	fetcher: typeof fetch = fetch,
): Promise<{ readonly needsToken: boolean; readonly results: FoundDiscogs[] }> {
	const [name, by] = [plainText(title).slice(0, 200), plainText(artist).slice(0, 200)];
	if (name === "" && by === "") throw new Error("a title or an artist is needed");
	const key = plainText(token).slice(0, 200);
	if (key === "") return { needsToken: true, results: [] };
	const url = new URL("https://api.discogs.com/database/search");
	const params = new URLSearchParams({ type: "release", per_page: "12" });
	if (by && name) {
		params.set("artist", by);
		params.set("q", name);
	} else {
		params.set("q", `${by} ${name}`.trim());
	}
	url.search = params.toString();
	const answer = await fetcher(url, {
		headers: {
			"User-Agent": AGENT,
			Accept: "application/json",
			Authorization: `Discogs token=${key}`,
		},
		signal: AbortSignal.timeout(15_000),
	});
	if (answer.status === 401 || answer.status === 403) throw new Error("Discogs token was refused");
	if (!answer.ok) throw new Error(`Discogs answered ${answer.status}`);
	const body = (await answer.json()) as Record<string, unknown>;
	const results: FoundDiscogs[] = list(body.results)
		.map((row) => {
			const split = splitDiscogsTitle(typeof row.title === "string" ? row.title : "");
			const genres = Array.isArray(row.style) && row.style.length > 0 ? row.style : row.genre;
			const labels = Array.isArray(row.label) ? row.label : [];
			const cover = words(row.cover_image, 500);
			const uri = words(row.uri, 300);
			return {
				from: "discogs" as const,
				title: name || split.album,
				artist: split.artist || by,
				album: split.album,
				genre: Array.isArray(genres) ? words(genres[0], 60) : "",
				year: yearOf(row.year),
				label: labels.length > 0 ? words(labels[0], 120) : "",
				catno: words(row.catno, 60),
				cover: /^https:\/\/(?:i|img)\.discogs\.com\//.test(cover) ? cover : "",
				url: uri.startsWith("/") ? `https://www.discogs.com${uri}` : "",
			};
		})
		.filter((row) => row.album || row.title);
	return { needsToken: false, results };
}

/** Searches LRCLIB (plain & synced LRC lyrics) and falls back to lyrics.ovh. Lyrics from `album` come first. */
export async function lookUpLyrics(
	title: string,
	artist: string,
	album = "",
	fetcher: typeof fetch = fetch,
): Promise<FoundLyrics[]> {
	const [name, by, disc] = [
		plainText(title).slice(0, 200),
		plainText(artist).slice(0, 200),
		plainText(album).slice(0, 200),
	];
	if (name === "" && by === "") throw new Error("a title or an artist is needed");
	const out: FoundLyrics[] = [];
	let failure: unknown;
	try {
		const url = new URL("https://lrclib.net/api/search");
		const params = new URLSearchParams();
		if (name && by) {
			params.set("track_name", name);
			params.set("artist_name", by);
		} else {
			params.set("q", `${by} ${name}`.trim());
		}
		url.search = params.toString();
		const answer = await fetcher(url, {
			headers: { "User-Agent": AGENT, Accept: "application/json" },
			signal: AbortSignal.timeout(15_000),
		});
		if (!answer.ok) throw new Error(`LRCLIB answered ${answer.status}`);
		const isFromAlbum = (row: Record<string, unknown>) =>
			disc !== "" && words(row.albumName).toLowerCase() === disc.toLowerCase();
		const rows = list(await answer.json()).sort((a, b) => Number(isFromAlbum(b)) - Number(isFromAlbum(a)));
		for (const row of rows.slice(0, 10)) {
			const plain = multiline(row.plainLyrics);
			const synced = multiline(row.syncedLyrics);
			if (!plain && !synced) continue;
			out.push({
				from: "lrclib",
				title: words(row.trackName || row.name),
				artist: words(row.artistName),
				album: words(row.albumName),
				seconds: Math.round(count(row.duration)),
				synced,
				plain: plain || synced.replace(/^\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]\s*/gm, "").trim(),
			});
		}
	} catch (error) {
		failure = error;
	}
	if (out.length === 0 && name && by) {
		try {
			const url = new URL(`https://api.lyrics.ovh/v1/${encodeURIComponent(by)}/${encodeURIComponent(name)}`);
			const answer = await fetcher(url, {
				headers: { "User-Agent": AGENT, Accept: "application/json" },
				signal: AbortSignal.timeout(12_000),
			});
			if (answer.ok) {
				const body = (await answer.json()) as Record<string, unknown>;
				const plain = multiline(body.lyrics);
				if (plain) {
					out.push({
						from: "lyricsovh",
						title: name,
						artist: by,
						album: disc,
						seconds: 0,
						synced: "",
						plain,
					});
				}
			}
		} catch {}
	}
	// A catalog that did not answer has not said that there are no lyrics.
	if (out.length === 0 && failure !== undefined) throw failure;
	return out;
}

const RECOGNIZE_AUDIO_MAX = 3 * 1024 * 1024;

/** Identifies a short WAV clip through AudD: 300 free requests with a token from dashboard.audd.io, or its "test" trial token. */
export async function recognizeAudio(
	audioBase64: string,
	token = "",
	fetcher: typeof fetch = fetch,
): Promise<RecognizedSong> {
	const empty = (note: string, usedTestToken = false): RecognizedSong => ({
		provider: "audd",
		found: false,
		usedTestToken,
		note,
		title: "",
		artist: "",
		album: "",
		year: "",
		label: "",
		timecode: "",
		cover: "",
		link: "",
	});
	const wav = Buffer.from(audioBase64, "base64");
	if (wav.length < 44 || wav.length > RECOGNIZE_AUDIO_MAX) throw new Error("audio clip size is out of range");

	const userKey = plainText(token).slice(0, 200);
	const usedTestToken = userKey === "";
	const form = new FormData();
	form.set("api_token", usedTestToken ? "test" : userKey);
	form.set("return", "apple_music");
	form.set("file", new Blob([wav], { type: "audio/wav" }), "clip.wav");
	const answer = await fetcher("https://api.audd.io/", {
		method: "POST",
		headers: { "User-Agent": AGENT },
		body: form,
		signal: AbortSignal.timeout(25_000),
	});
	if (!answer.ok) throw new Error(`AudD answered ${answer.status}`);
	const json = (await answer.json()) as Record<string, unknown>;
	if (json.status === "error") {
		const err = (json.error as Record<string, unknown> | undefined) ?? {};
		const msg = words(err.error_message, 240);
		if (usedTestToken) return empty(msg || "AudD trial limit reached; set a free token from dashboard.audd.io", true);
		throw new Error(msg || "AudD recognition failed");
	}
	const result =
		typeof json.result === "object" && json.result !== null ? (json.result as Record<string, unknown>) : null;
	if (!result) return empty("no match found", usedTestToken);
	const apple =
		typeof result.apple_music === "object" && result.apple_music !== null
			? (result.apple_music as Record<string, unknown>)
			: null;
	const artwork =
		apple && typeof apple.artwork === "object" && apple.artwork !== null
			? words((apple.artwork as Record<string, unknown>).url, 500)
					.replace("{w}", "600")
					.replace("{h}", "600")
			: "";
	return {
		provider: "audd",
		found: true,
		usedTestToken,
		note: "",
		title: words(result.title),
		artist: words(result.artist),
		album: words(result.album),
		year: yearOf(result.release_date),
		label: words(result.label, 120),
		timecode: words(result.timecode, 20),
		cover: /^https:\/\/is\d-ssl\.mzstatic\.com\//.test(artwork) ? artwork : "",
		link: words(result.song_link, 500),
	};
}

/** Searches YouTube via yt-dlp without downloading, returning playable entries. */
export async function searchYouTube(query: string): Promise<YouTubeMatch[]> {
	const text = plainText(query).slice(0, 200);
	if (text === "") throw new Error("a search query is needed");
	const ytdl = await locate("yt-dlp");
	if (ytdl === undefined) throw new Error("yt-dlp is not installed");
	const { stdout } = await run(
		ytdl,
		["--flat-playlist", "--dump-single-json", "--no-warnings", "--skip-download", `ytsearch8:${text}`],
		{ timeoutMs: 25_000 },
	).done;
	const parsed = JSON.parse(stdout || "{}") as Record<string, unknown>;
	return list(parsed.entries)
		.map((entry) => {
			const id = words(entry.id, 40);
			const url = words(entry.url || entry.webpage_url, 500);
			const thumbs = list(entry.thumbnails);
			const thumb = words(thumbs[thumbs.length - 1]?.url || thumbs[0]?.url, 500);
			return {
				id,
				title: words(entry.title, 240),
				channel: words(entry.channel || entry.uploader, 120),
				seconds: Math.round(count(entry.duration)),
				url: /^https?:\/\//i.test(url) ? url : id ? `https://www.youtube.com/watch?v=${id}` : "",
				thumbnail: /^https:\/\/i\.ytimg\.com\//.test(thumb) ? thumb : "",
			};
		})
		.filter((item) => item.title && item.url);
}

const COVERS = [
	/^https:\/\/is\d-ssl\.mzstatic\.com\//,
	/^https:\/\/coverartarchive\.org\/release\/[0-9a-f-]{36}\/front-500$/,
	/^https:\/\/(?:i|img)\.discogs\.com\//,
	/^https:\/\/i\.ytimg\.com\//,
];
/** The picture of a found song, as base64; nothing where there is none. */
export async function coverOf(cover: string, fetcher: typeof fetch = fetch): Promise<{ type: string; base64: string }> {
	if (!COVERS.some((known) => known.test(cover))) throw new Error("no such picture");
	const answer = await fetcher(cover, { headers: { "User-Agent": AGENT }, signal: AbortSignal.timeout(20_000) });
	if (answer.status === 404) return { type: "", base64: "" };
	if (!answer.ok) throw new Error(`the picture's server answered ${answer.status}`);
	const bytes = Buffer.from(await answer.arrayBuffer());
	const isPng = bytes.length >= 4 && bytes.readUInt32BE(0) === 0x89504e47;
	const type = bytes[0] === 0xff && bytes[1] === 0xd8 ? "image/jpeg" : isPng ? "image/png" : "";
	if (type === "" || bytes.length > COVER_MOST) throw new Error("that is no picture for a tag");
	return { type, base64: bytes.toString("base64") };
}
