// The kind's methods that use the Mac's programs. Errors are passed on unchanged, as the person runs them on their own Mac.
import { readFile, rm } from "node:fs/promises";
import { invalid } from "@earendil-works/pi-roam/v1";
import { hub } from "../agents/hub.ts";
import { messages } from "../messages.ts";
import { broadcastStatus, sendBroadcastPiece, startBroadcast, stopBroadcast } from "./broadcast.ts";
import { chooseFolder, givenFolders, takeFolderBack } from "./chosen-folders.ts";
import type { DeskAsk, DeskName } from "./gear/desks.ts";
import { gear } from "./gear/gear.ts";
import { syncMixer } from "./gear/mixers.ts";
import { totalMix } from "./gear/totalmix.ts";
import { readJapanese } from "./japanese-readings.ts";
import {
	applyMp3LosslessGainFile,
	type Chapter,
	currentJob,
	type Format,
	type LosslessFormat,
	saveUploadPiece,
	showWrittenFile,
	startExport,
	startFetch,
	startFilm,
	startLosslessConvert,
	startMix,
	startVoices,
	stopJob,
	uploadedPath,
} from "./jobs.ts";
import { lookupKey, lookupKeys } from "./lookup-keys.ts";
import { musicFolder, musicPiece, musicSongPath, musicTargets, taggedSongPath } from "./music-folder.ts";
import { bundledTrack } from "./playable.ts";
import { outputs, player, webPlayable } from "./player.ts";
import { locate } from "./programs.ts";
import { stations } from "./radio-stations.ts";
import { fetchScore } from "./score-fetch.ts";
import { fetchSheet } from "./sheet-fetch.ts";
import { type SungNote, sing, singers } from "./singing.ts";
import { restoreSongHead, writeSongHead } from "./song-head.ts";
import { coverOf, lookUpDiscogs, lookUpLyrics, lookUpSong, recognizeAudio, searchYouTube } from "./song-lookup.ts";
import { allVoices, speak, speakMorae } from "./speech.ts";

async function told<T>(work: () => Promise<T> | T): Promise<T> {
	try {
		return await work();
	} catch (error) {
		const why = (error instanceof Error ? error.message : String(error)).slice(0, 400);
		throw invalid("args", `dj: ${why}`, { message: messages.message("deskFailed", why) });
	}
}
async function air() {
	const [mpv, ffmpeg, ytdl] = await Promise.all([locate("mpv"), locate("ffmpeg"), locate("yt-dlp")]);
	const job = currentJob();
	const { queue, ...rest } = player().now;
	return {
		mpv: mpv !== undefined,
		ffmpeg: ffmpeg !== undefined,
		ytdl: ytdl !== undefined,
		letters: hub().requestCount,
		player: { ...rest, queue: queue.map(({ name, current }) => ({ name, current })) },
		...(job === undefined ? {} : { job }),
	};
}
/** The same state in the shape of contract version 3. */
async function now() {
	const { letters: _, player: full, ...rest } = await air();
	const { queue: _queue, artist: _artist, station: _station, live: _live, ...known } = full;
	return { ...rest, player: known };
}

type Play = { from: "music" | "folder" | "upload" | "web"; what: string; name: string; at: number };
type Control = {
	action: "pause" | "resume" | "stop" | "next" | "back" | "seek" | "volume" | "output" | "stopJob";
	to?: number;
	output?: string;
};
type AirPlay = {
	from: "music" | "folder" | "upload" | "web" | "station" | "own";
	what: string;
	name: string;
	at: number;
	add: boolean;
};
type AirDo = {
	action: "toggle" | "pause" | "resume" | "stop" | "next" | "back" | "seek" | "by" | "volume" | "go" | "remove";
	to?: number;
};
type Film = { video: string; audio: string; name: string; fps: number; title: string; artist: string };
type Sync = {
	page: string;
	playing: boolean;
	shown: boolean;
	report: string;
	done: { id: number; ok: boolean; value: string }[];
	wait: boolean;
};
type Export = { id: string; name: string; format: Format; title: string; artist: string; album: string };

export const macMethods = {
	musicFolder: ({ path }: { path: string }) => musicFolder(path),
	musicPiece: ({ path, at }: { path: string; at: number }) => musicPiece(path, at),
	foldersGiven: () => givenFolders(),
	folderChoose: ({ ask, language }: { ask: "open" | "wait" | "stop"; language: "ja" | "en" }) =>
		chooseFolder(ask, language),
	folderTakeBack: ({ id }: { id: string }) => takeFolderBack(id),
	deskNow: () => now(),
	deskOutputs: () => told(outputs),
	deskPlay: ({ from, what, name, at }: Play) =>
		told(async () => {
			const targets =
				from === "folder"
					? await musicTargets(what)
					: from === "web"
						? [webPlayable(what)]
						: [{ at: from === "music" ? await musicSongPath(what) : await uploadedPath(what), name }];
			if (targets.length === 0) throw new Error("no songs there");
			await player().play(targets, { at });
			return now();
		}),
	deskControl: ({ action, to = 0, output = "auto" }: Control) =>
		told(async () => {
			if (action === "stopJob") stopJob();
			else if (action === "seek") await player().seek(to);
			else if (action === "volume") await player().volume(Math.min(100, to));
			else if (action === "output") {
				if (!(await outputs()).some(({ id }) => id === output)) throw new Error("that output is gone");
				await player().output(output);
			} else await player().control(action);
			return now();
		}),
	deskTake: ({ id, at, base64 }: { id: string; at: number; base64: string }) =>
		told(() => saveUploadPiece(id, at, base64)),
	deskExport: ({ id, name, format, title, artist, album }: Export) =>
		told(async () => startExport(await uploadedPath(id), name, format, { title, artist, album })),
	songConvert: ({
		from,
		what,
		name,
		format,
		title,
		artist,
		album,
	}: {
		from: "music" | "upload";
		what: string;
		name: string;
		format: LosslessFormat;
		title?: string;
		artist?: string;
		album?: string;
	}) =>
		told(async () => {
			const source = from === "music" ? await musicSongPath(what) : await uploadedPath(what);
			return startLosslessConvert(source, name, format, { title, artist, album }, from === "upload");
		}),
	mp3LosslessGain: ({
		from,
		what,
		name,
		steps,
	}: {
		from: "music" | "upload";
		what: string;
		name: string;
		steps: number;
	}) =>
		told(async () => {
			const source = from === "music" ? await musicSongPath(what) : await uploadedPath(what);
			return applyMp3LosslessGainFile(source, name, steps, from === "upload");
		}),
	deskShow: ({ job }: { job: number }) =>
		told(async () => {
			await showWrittenFile(job);
			return {};
		}),
	deskFetch: ({ address }: { address: string }) => told(() => startFetch(address.trim())),
	air: () => air(),
	airPlay: ({ from, what, name, at, add }: AirPlay) =>
		told(async () => {
			const targets =
				from === "own"
					? [bundledTrack()]
					: from === "folder"
						? await musicTargets(what)
						: from === "web"
							? [webPlayable(what)]
							: from === "station"
								? [{ at: stationAt(what), name }]
								: [{ at: from === "music" ? await musicSongPath(what) : await uploadedPath(what), name }];
			if (targets.length === 0) throw new Error("no songs there");
			await player().play(targets, { at, add });
			return air();
		}),
	airDo: ({ action, to = 0 }: AirDo) =>
		told(async () => {
			if (action === "seek" || action === "by") await player().seek(to, action === "by");
			else if (action === "volume") await player().volume(to);
			else if (action === "go" || action === "remove") await player().entry(to, action);
			else await player().control(action);
			return air();
		}),
	airStations: ({ query }: { query: string }) => told(() => stations(query)),
	airVoices: () => told(allVoices),
	airSay: ({ text, voice, rate, lang }: { text: string; voice: string; rate: number; lang?: "ja" | "en" }) =>
		told(() => speak(text, voice, rate, lang)),
	airSync: ({ page, ...now }: Sync) => hub().sync(page, now),
	filmWrite: ({ video, audio, name, fps, title, artist }: Film) =>
		told(async () =>
			startFilm({
				video: await uploadedPath(video),
				audio: await uploadedPath(audio),
				name,
				fps,
				tags: { title, artist, album: "" },
			}),
		),
	readings: ({ lines }: { lines: string[] }) => told(() => readJapanese(lines)),
	voicesGet: () => told(() => startVoices()),
	moraeSay: ({ morae }: { morae: string[] }) => told(() => speakMorae(morae)),
	mixWrite: ({
		id,
		...mix
	}: {
		id: string;
		name: string;
		format: Format;
		rate: number;
		artist: string;
		chapters: Chapter[];
	}) => told(async () => startMix(await uploadedPath(id), mix)),
	castStart: (how: { to: string; video: boolean; name: string }) =>
		told(async () => {
			await startBroadcast(how);
			return broadcastStatus();
		}),
	castPiece: async ({ base64 }: { base64: string }) => sendBroadcastPiece(base64),
	castStop: async () => {
		stopBroadcast();
		return broadcastStatus();
	},
	castNow: async () => broadcastStatus(),
	gearWait: async ({ page, looked, state }: { page: string; looked: number; state: number }) => {
		const { now, ...rest } = await gear().wait(page, { looked, state });
		return {
			...rest,
			...(now === undefined
				? {}
				: {
						now: {
							...now,
							devices: now.devices.map((one) => ({
								...one,
								rates: [...one.rates],
								inNames: [...one.inNames],
								outNames: [...one.outNames],
							})),
							inputs: [...now.inputs],
							outputs: [...now.outputs],
						},
					}),
		};
	},
	gearDo: ({
		orders,
	}: {
		orders: {
			do: "send" | "output" | "input" | "rate" | "records";
			id: string;
			bytes?: number[];
			rate?: number;
			decks?: { deck: "A" | "B"; first: number }[];
		}[];
	}) =>
		told(() => {
			gear().order(
				orders.map(({ do: what, id, bytes = [], rate = 48_000, decks = [] }) =>
					what === "send"
						? { do: what, id, bytes }
						: what === "records"
							? { do: what, id, decks }
							: what === "rate"
								? { do: what, id, rate }
								: { do: what, id },
				),
			);
			return {};
		}),
	songLookup: ({ title, artist }: { title: string; artist: string }) => told(() => lookUpSong(title, artist)),
	discogsLookup: ({ title, artist, token = "" }: { title: string; artist: string; token?: string }) =>
		told(async () => lookUpDiscogs(title, artist, token || (await lookupKey("discogs")))),
	lyricsLookup: ({ title, artist, album = "" }: { title: string; artist: string; album?: string }) =>
		told(() => lookUpLyrics(title, artist, album)),
	youtubeSearch: ({ query }: { query: string }) => told(() => searchYouTube(query)),
	// A `provider` that an older page asks for is not looked at: AudD is the only one that knows short clips.
	audioRecognize: ({ audioBase64, token = "" }: { audioBase64: string; token?: string }) =>
		told(async () => recognizeAudio(audioBase64, token || (await lookupKey("audd")))),
	lookupKeys: (changes: { discogs?: string; audd?: string }) => told(() => lookupKeys(changes)),
	songCover: ({ cover }: { cover: string }) => told(() => coverOf(cover)),
	songHead: ({ path, size, id }: { path: string; size: number; id: string }) =>
		told(async () => {
			const brought = await uploadedPath(id);
			try {
				return { size: await writeSongHead(await taggedSongPath(path), size, await readFile(brought)) };
			} finally {
				// Every tag is brought under a name of its own: nothing else would take it away before a day has passed.
				await rm(brought, { force: true });
			}
		}),
	songHeadBack: ({ path }: { path: string }) =>
		told(async () => {
			const size = await restoreSongHead(await taggedSongPath(path));
			if (size === undefined) throw new Error("no earlier tag is kept for this song");
			return { size };
		}),
	singers: () => told(singers),
	singPhrase: ({ singer, notes }: { singer: string; notes: SungNote[] }) => told(() => sing(singer, notes)),
	scoreFetch: ({ address }: { address: string }) => told(() => fetchScore(address)),
	sheetFetch: ({ address }: { address: string }) => told(() => fetchSheet(address)),
	mixerSync: ({ desk, ...ask }: DeskAsk & { desk: DeskName }) =>
		told(async () => {
			const { strips, ...now } = await syncMixer(desk, ask);
			return {
				...now,
				mixes: [...now.mixes],
				values: [...now.values],
				...(strips === undefined
					? {}
					: {
							strips: strips.map((strip) => ({
								...strip,
								controls: strip.controls.map((one) => ({ ...one, choices: [...one.choices] })),
							})),
						}),
			};
		}),
	rmeSync: async (ask: { to: number; from: number; sends: { at: string; value: number }[]; since: number }) => {
		const { values, ...now } = totalMix().sync(ask);
		return {
			...now,
			values: values.map(({ at, value }) =>
				typeof value === "string" ? { at, text: value } : { at, number: value },
			),
		};
	},
	airLeave: async ({ text }: { text: string }) => hub().leaveRequest(text),
};

/** Checks a station's address: http or https only, as mpv would open other schemes too. */
function stationAt(address: string): string {
	if (!/^https?:\/\//i.test(address)) throw new Error("not a station's address");
	return new URL(address).href;
}
