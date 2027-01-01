// The studio kind (`hotmilk.dj.studio`): one music studio in the Pi, seeded at Global so every session reaches the same
// one. It keeps the project (songs, tracks, clips, pads, beat grids) as flat keys, each a JSON value. Read follows the
// project; Write changes it and includes Read. The audio files people add stay in the browser they were added in; one
// reaches the server only as an upload (`deskTake`) for the Mac's programs. Data only: every facet imports it.
import {
	admin,
	arr,
	bool,
	int,
	method,
	num,
	obj,
	oneOf,
	opt,
	participant,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { djPlugin } from "./plugin.ts";

/** The studio's one view (`hotmilk.dj.studio`). */
export const StudioView = djPlugin.view("studio");

/** The most characters of JSON the whole project may hold. */
export const PROJECT_MAX = 1_000_000;

/** One key of the project set to a JSON text, or deleted when `json` is left out. */
export const ProjectOp = obj({ key: str({ min: 1, max: 400 }), json: opt(str({ max: PROJECT_MAX })) });

/** The project as one JSON object's text, and how many changes made it. */
export const Project = obj({ revision: int({ min: 0 }), text: str() });

/** The most bytes one read of a song answers. */
export const MUSIC_PIECE = 1024 * 1024;

/** The highest volume of the Mac's player; 100 is the song as it is. */
export const VOLUME_MAX = 130;

/** What lies right in a folder of the Mac's Music. */
export const MusicFolder = obj({
	dirs: arr(str()),
	files: arr(obj({ name: str(), size: int({ min: 0 }), type: str() })),
});

/**
 * A folder or a song below Music, by its names joined with `/`; empty for Music itself. In a folder that a person chose
 * outside Music (version 12) it begins with `/` and that folder's id.
 */
const MusicPath = str({ max: 2_000 });

/** Most keys one change may touch: more than a project of the largest size has, so that swapping songs is one change. */
export const OPS_MAX = 50_000;

/**
 * What the tick `desk` gives, version by version: each list is the one before and what came with that version. A published
 * one never changes; a new method that belongs to it goes into a list of its own.
 */
const DESK = [
	"read",
	"deskNow",
	"deskOutputs",
	"deskPlay",
	"deskControl",
	"deskTake",
	"deskExport",
	"deskFetch",
] as const;
const DESK_WITH_AIR = [
	...DESK,
	"air",
	"airPlay",
	"airDo",
	"airStations",
	"airVoices",
	"airSay",
	"airSync",
	"airLeave",
] as const;
const DESK_WITH_FILM = [...DESK_WITH_AIR, "filmWrite", "readings"] as const;
const DESK_WITH_CASTS = [
	...DESK_WITH_FILM,
	"voicesGet",
	"moraeSay",
	"mixWrite",
	"castStart",
	"castPiece",
	"castStop",
	"castNow",
] as const;
const DESK_WITH_GEAR = [...DESK_WITH_CASTS, "gearWait", "gearDo", "rmeSync", "singers", "singPhrase"] as const;
const DESK_WITH_LOOKUPS = [...DESK_WITH_GEAR, "scoreFetch", "songLookup", "songCover"] as const;
const DESK_WITH_SHEETS = [...DESK_WITH_LOOKUPS, "sheetFetch"] as const;
const DESK_WITH_MIXERS = [...DESK_WITH_SHEETS, "mixerSync"] as const;
const DESK_WITH_FINDER = [...DESK_WITH_MIXERS, "deskShow"] as const;
const DESK_WITH_DISCOGS = [...DESK_WITH_FINDER, "discogsLookup", "lyricsLookup", "youtubeSearch"] as const;
const DESK_WITH_RECOGNIZE = [...DESK_WITH_DISCOGS, "audioRecognize"] as const;
const DESK_WITH_LOSSLESS = [...DESK_WITH_RECOGNIZE, "songConvert", "mp3LosslessGain"] as const;
const DESK_WITH_KEYS = [...DESK_WITH_LOSSLESS, "lookupKeys"] as const;

/** Version 1: the project, and a method that changes several keys atomically. */
const StudioKindV1 = djPlugin.thing("studio", {
	version: 1,
	state: { project: Project },
	methods: {
		/** Applies `ops` in order, all or none; answers the revision that holds them. */
		change: method(obj({ ops: arr(ProjectOp, { min: 1, max: OPS_MAX }) }), int({ min: 0 })),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["project"], atLeast: viewer },
		write: { label: messages.message("tickWrite"), gives: ["read", "change"], atLeast: participant },
	},
	seed: { name: "101 Studio", input: {} },
});

/**
 * The studio. Version 2 reads the Mac's Music folder: `musicFolder` says what lies in one of its folders, `musicPiece`
 * reads a piece of a song there. These are the owner's files, so people only, with the Admin role.
 */
const StudioKindV2 = StudioKindV1.evolve(
	(e) =>
		e
			.addMethod("musicFolder", obj({ path: MusicPath }), MusicFolder)
			.addMethod(
				"musicPiece",
				obj({ path: MusicPath, at: int({ min: 0 }) }),
				obj({ base64: str(), size: int({ min: 0 }), type: str() }),
			)
			.addTick("music", {
				label: messages.message("tickMusic"),
				gives: ["read", "musicFolder", "musicPiece"],
			}),
	{ for: { music: "people" }, atLeast: { music: admin } },
);

/** What the Mac's own programs are doing for the studio: which there are, the player beside the decks, the last job. */
export const Desk = obj({
	mpv: bool(),
	ffmpeg: bool(),
	ytdl: bool(),
	player: obj({
		status: oneOf("idle", "loading", "playing", "paused"),
		title: str(),
		position: num(),
		duration: num(),
		volume: num(),
		output: str(),
		place: int(),
		count: int(),
		problem: str(),
	}),
	job: opt(
		obj({
			id: int(),
			kind: oneOf("export", "fetch"),
			status: oneOf("running", "done", "failed"),
			share: num(),
			file: str(),
			words: str(),
			lufs: num(),
			peak: num(),
		}),
	),
});
const Nothing = obj({});
const Upload = str({ min: 1, max: 200 });

/**
 * Version 3 uses this Mac's mpv, ffmpeg and yt-dlp: a player on an output of its own, mixes written into
 * `Music/101 Studio`, a song fetched from an address. Programs run on the owner's machine: people only, with the Admin role.
 */
const StudioKindV3 = StudioKindV2.evolve(
	(e) =>
		e
			.addMethod("deskNow", Nothing, Desk)
			.addMethod("deskOutputs", Nothing, arr(obj({ id: str(), name: str() })))
			.addMethod(
				"deskPlay",
				obj({
					from: oneOf("music", "folder", "upload", "web"),
					what: str({ min: 0, max: 2_000 }),
					name: str({ max: 400 }),
					at: num({ min: 0, max: 100_000 }),
				}),
				Desk,
			)
			.addMethod(
				"deskControl",
				obj({
					action: oneOf("pause", "resume", "stop", "next", "back", "seek", "volume", "output", "stopJob"),
					to: opt(num({ min: 0, max: 100_000 })),
					output: opt(str({ max: 400 })),
				}),
				Desk,
			)
			.addMethod(
				"deskTake",
				obj({ id: Upload, at: int({ min: 0 }), base64: str({ max: 1_500_000 }) }),
				int({ min: 0 }),
			)
			.addMethod(
				"deskExport",
				obj({
					id: Upload,
					name: str({ max: 400 }),
					format: oneOf("mp3", "m4a", "flac", "opus", "wav"),
					title: str({ max: 400 }),
					artist: str({ max: 400 }),
					album: str({ max: 400 }),
				}),
				int(),
			)
			.addMethod("deskFetch", obj({ address: str({ min: 1, max: 2_000 }) }), int())
			.addTick("desk", {
				label: messages.message("tickDesk"),
				gives: DESK,
			}),
	{ for: { desk: "people" }, atLeast: { desk: admin } },
);

/** The Mac's player in full, with its queue, and the last job (version 4). */
export const Air = obj({
	mpv: bool(),
	ffmpeg: bool(),
	ytdl: bool(),
	letters: int(),
	player: obj({
		status: oneOf("idle", "loading", "playing", "paused"),
		title: str(),
		artist: str(),
		station: str(),
		live: bool(),
		position: num(),
		duration: num(),
		volume: num(),
		output: str(),
		place: int(),
		count: int(),
		problem: str(),
		queue: arr(obj({ name: str(), current: bool() })),
	}),
	job: opt(
		obj({
			id: int(),
			kind: oneOf("export", "fetch"),
			status: oneOf("running", "done", "failed"),
			share: num(),
			file: str(),
			words: str(),
			lufs: num(),
			peak: num(),
		}),
	),
});
const StationRow = obj({ name: str(), url: str(), country: str(), codec: str(), kbps: str(), tags: str() });
/** What someone outside the page asks of it, and how it went; `args` and `value` are JSON texts. */
const PageAsk = obj({ id: int(), action: str(), args: str() });
const PageDone = obj({ id: int(), ok: bool(), value: str({ max: 2_000_000 }) });

/**
 * Version 4: internet radio and a queue in the Mac's player, the MC's voice (the Mac's own speech), and the page's side
 * of the `101` program (`agents/socket.ts`): it fetches what a terminal or an agent asks of the decks and answers it.
 */
const StudioKindV4 = StudioKindV3.evolve(
	(e) =>
		e
			.addMethod("air", Nothing, Air)
			.addMethod(
				"airPlay",
				obj({
					from: oneOf("music", "folder", "upload", "web", "station", "own"),
					what: str({ min: 0, max: 2_000 }),
					name: str({ max: 400 }),
					at: num({ min: 0, max: 100_000 }),
					add: bool(),
				}),
				Air,
			)
			.addMethod(
				"airDo",
				obj({
					action: oneOf(
						"toggle",
						"pause",
						"resume",
						"stop",
						"next",
						"back",
						"seek",
						"by",
						"volume",
						"go",
						"remove",
					),
					to: opt(num({ min: -100_000, max: 100_000 })),
				}),
				Air,
			)
			.addMethod("airStations", obj({ query: str({ min: 1, max: 200 }) }), arr(StationRow))
			.addMethod("airVoices", Nothing, arr(obj({ id: str(), name: str(), lang: str() })))
			.addMethod(
				"airSay",
				obj({
					text: str({ min: 1, max: 1_000 }),
					voice: str({ max: 200 }),
					rate: num({ min: 60, max: 400 }),
					lang: opt(oneOf("ja", "en")),
				}),
				str(),
			)
			.addMethod(
				"airSync",
				obj({
					page: str({ min: 1, max: 100 }),
					playing: bool(),
					shown: bool(),
					report: str({ max: 100_000 }),
					done: arr(PageDone, { max: 50 }),
					wait: bool(),
				}),
				arr(PageAsk),
			)
			.addMethod("airLeave", obj({ text: str({ min: 1, max: 20_000 }) }), int())
			.changeTick("desk", {
				gives: DESK_WITH_AIR,
			}),
	{ for: { desk: "people" }, atLeast: { desk: admin } },
);

/** Version 5: music video export and readings of Japanese lyrics. */
const StudioKindV5 = StudioKindV4.evolve(
	(e) =>
		e
			.addMethod(
				"filmWrite",
				obj({
					video: Upload,
					audio: Upload,
					name: str({ max: 400 }),
					fps: int({ min: 10, max: 60 }),
					title: str({ max: 400 }),
					artist: str({ max: 400 }),
				}),
				int(),
			)
			.addMethod(
				"readings",
				obj({ lines: arr(str({ max: 1_000 }), { max: 400 }) }),
				arr(arr(obj({ word: str(), kana: str() }))),
			)
			.changeTick("desk", {
				gives: DESK_WITH_FILM,
			}),
	{ for: { desk: "people" }, atLeast: { desk: admin } },
);

const Cast = obj({
	status: oneOf("idle", "starting", "live", "failed"),
	seconds: num(),
	kbps: num(),
	words: str(),
	to: str(),
});
/** Version 6: natural voices, spoken morae for guide vocals, long mixes with a track list, and live streaming. */
const StudioKindV6 = StudioKindV5.evolve(
	(e) =>
		e
			.addMethod("voicesGet", Nothing, int())
			.addMethod("moraeSay", obj({ morae: arr(str({ max: 4 }), { max: 200 }) }), str())
			.addMethod(
				"mixWrite",
				obj({
					id: Upload,
					name: str({ max: 400 }),
					format: oneOf("mp3", "m4a", "flac", "opus", "wav"),
					rate: int({ min: 8_000, max: 96_000 }),
					artist: str({ max: 400 }),
					chapters: arr(obj({ at: num({ min: 0 }), title: str({ max: 400 }), artist: str({ max: 400 }) }), {
						max: 500,
					}),
				}),
				int(),
			)
			.addMethod("castStart", obj({ to: str({ max: 2_000 }), video: bool(), name: str({ max: 200 }) }), Cast)
			.addMethod("castPiece", obj({ base64: str({ max: 6_000_000 }) }), Cast)
			.addMethod("castStop", Nothing, Cast)
			.addMethod("castNow", Nothing, Cast)
			.changeTick("desk", {
				gives: DESK_WITH_CASTS,
			}),
	{ for: { desk: "people" }, atLeast: { desk: admin } },
);

/** How a tool's call stands: `value` is its answer as JSON, or why it failed. */
const ToolRun = obj({ run: int(), done: bool(), ok: bool(), value: str() });
/**
 * Version 7: the studio's tools for the agents of Pi's own sessions (`worker.ts`), as the `101` program gives them to a
 * terminal. Needs the Participant role, the most agents get on things from above; only files in Music can be played.
 */
const StudioKindV7 = StudioKindV6.evolve(
	(e) =>
		e
			.addMethod("toolRun", obj({ name: str({ min: 1, max: 100 }), args: str({ max: PROJECT_MAX }) }), ToolRun)
			.addMethod("toolWait", obj({ run: int({ min: 1 }) }), ToolRun)
			.addTick("use", { label: messages.message("tickUse"), gives: ["read", "toolRun", "toolWait"] }),
	{ for: { use: "agents" }, atLeast: { use: participant } },
);

const GearPort = obj({ id: str(), name: str() });
const GearNow = obj({
	status: oneOf("off", "building", "on", "missing", "failed"),
	words: str(),
	inputs: arr(GearPort),
	outputs: arr(GearPort),
	devices: arr(
		obj({
			id: str(),
			name: str(),
			kind: str(),
			ins: int(),
			outs: int(),
			rate: num(),
			rates: arr(num()),
		}),
	),
	output: str(),
	input: str(),
});
/**
 * Version 8: MIDI controllers and audio devices. `gearWait` answers what changed and what was played since the page asked
 * last, waiting for it; `gearDo` sends MIDI (a controller's lamps) and sets the Mac's output, input and sample rate;
 * `rmeSync` works RME's TotalMix FX; `singers` and `singPhrase` have VOICEVOX sing, when it runs.
 */
const StudioKindV8 = StudioKindV7.evolve(
	(e) =>
		e
			.addMethod(
				"gearWait",
				obj({ page: str({ min: 1, max: 100 }), looked: num({ min: 0 }), state: int({ min: 0 }) }),
				obj({
					state: int(),
					now: opt(GearNow),
					played: arr(obj({ port: str(), bytes: arr(int()), at: num() })),
					turned: arr(
						obj({
							deck: str(),
							speed: num(),
							over: num(),
							place: num(),
							level: num(),
							record: str(),
							at: num(),
						}),
					),
				}),
			)
			.addMethod(
				"gearDo",
				obj({
					orders: arr(
						obj({
							do: oneOf("send", "output", "input", "rate", "records"),
							id: str({ max: 400 }),
							bytes: opt(arr(int({ min: 0, max: 255 }), { max: 600 })),
							rate: opt(num({ min: 8_000, max: 400_000 })),
							decks: opt(arr(obj({ deck: oneOf("A", "B"), first: int({ min: 0, max: 62 }) }), { max: 2 })),
						}),
						{ min: 1, max: 100 },
					),
				}),
				Nothing,
			)
			.addMethod(
				"rmeSync",
				obj({
					to: int({ min: 1_024, max: 65_535 }),
					from: int({ min: 1_024, max: 65_535 }),
					sends: arr(obj({ at: str({ max: 60 }), value: num({ min: 0, max: 1_000 }) }), { max: 200 }),
					since: int({ min: 0 }),
				}),
				obj({
					status: oneOf("off", "waiting", "on", "failed"),
					words: str(),
					version: int(),
					values: arr(obj({ at: str(), number: opt(num()), text: opt(str()) })),
				}),
			)
			.addMethod("singers", Nothing, arr(obj({ id: str(), name: str() })))
			.addMethod(
				"singPhrase",
				obj({
					singer: str({ max: 60 }),
					notes: arr(
						obj({
							at: num({ min: 0, max: 600 }),
							dur: num({ min: 0.01, max: 600 }),
							midi: int({ min: 0, max: 127 }),
							word: str({ min: 1, max: 4 }),
							force: opt(num({ min: 0, max: 4 })),
							depth: opt(num({ min: 0, max: 400 })),
							rate: opt(num({ min: 0.1, max: 20 })),
							after: opt(num({ min: 0, max: 60 })),
						}),
						{ min: 1, max: 400 },
					),
				}),
				obj({ base64: str(), lead: num() }),
			)
			.changeTick("desk", {
				gives: DESK_WITH_GEAR,
			}),
	{ for: { desk: "people" }, atLeast: { desk: admin } },
);

/** What a song's tags may say; `cover` is what `songCover` takes. */
export const FoundSong = obj({
	from: oneOf("itunes", "musicbrainz"),
	title: str(),
	artist: str(),
	album: str(),
	genre: str(),
	year: str(),
	track: str(),
	seconds: int(),
	cover: str(),
});
const SongPath = obj({ path: str({ min: 1, max: 2_000 }) });
/**
 * Version 9: `scoreFetch` fetches a file of sheet music from a public https address a person entered. And tags: `songLookup` and `songCover` ask public catalogs. `songHead` puts a new head, brought with `deskTake`,
 * before the sound of a song in Music, and `songHeadBack` the one it replaced; the sound itself is never changed. As it
 * writes the owner's own files it has a tick of its own: people only, with the Admin role.
 */
const StudioKindV9 = StudioKindV8.evolve(
	(e) =>
		e
			.addMethod(
				"scoreFetch",
				obj({ address: str({ min: 1, max: 2_000 }) }),
				obj({ name: str(), type: oneOf("abc", "xml", "mxl", "midi"), base64: str() }),
			)
			.addMethod("songLookup", obj({ title: str({ max: 300 }), artist: str({ max: 300 }) }), arr(FoundSong))
			.addMethod("songCover", obj({ cover: str({ min: 1, max: 500 }) }), obj({ type: str(), base64: str() }))
			.addMethod(
				"songHead",
				obj({ path: str({ min: 1, max: 2_000 }), size: int({ min: 1 }), id: Upload }),
				obj({ size: int() }),
			)
			.addMethod("songHeadBack", SongPath, obj({ size: int() }))
			.changeTick("desk", {
				gives: DESK_WITH_LOOKUPS,
			})
			.addTick("tags", {
				label: messages.message("tickTags"),
				gives: ["read", "deskTake", "songHead", "songHeadBack"],
			}),
	{ for: { desk: "people", tags: "people" }, atLeast: { desk: admin, tags: admin } },
);
/** Version 10: `sheetFetch` reads the words of a loudspeaker unit's data sheet, a page or a PDF, from a public https address. */
const StudioKindV10 = StudioKindV9.evolve(
	(e) =>
		e
			.addMethod("sheetFetch", obj({ address: str({ min: 1, max: 2_000 }) }), obj({ title: str(), text: str() }))
			.changeTick("desk", {
				gives: DESK_WITH_SHEETS,
			}),
	{ for: { desk: "people" }, atLeast: { desk: admin } },
);

const GearDevice = obj({
	id: str(),
	name: str(),
	kind: str(),
	ins: int(),
	outs: int(),
	rate: num(),
	rates: arr(num()),
	/** What the driver calls the channels, "" where it says nothing. */
	inNames: arr(str()),
	outNames: arr(str()),
	maker: str(),
});
const MixerControl = obj({
	id: str(),
	what: str(),
	name: str(),
	kind: oneOf("slider", "switch", "choice"),
	low: num(),
	high: num(),
	choices: arr(str()),
	locked: bool(),
});
/** Version 11: `mixerSync` works the mixers inside audio interfaces (`mac/gear/desks.ts` says how), and devices tell their channels' names. */
const StudioKindV11 = StudioKindV10.evolve(
	(e) =>
		e
			.addMethod(
				"mixerSync",
				obj({
					desk: oneOf("mac", "ua", "motu", "focusrite"),
					device: str({ max: 400 }),
					mix: str({ max: 200 }),
					sends: arr(obj({ id: str({ max: 200 }), value: num({ min: -200, max: 400_000 }) }), { max: 200 }),
					since: int({ min: 0 }),
				}),
				obj({
					status: oneOf("waiting", "missing", "asking", "on", "failed"),
					words: str(),
					name: str(),
					version: int(),
					strips: opt(
						arr(
							obj({
								id: str(),
								side: oneOf("input", "playback", "output", "device"),
								name: str(),
								controls: arr(MixerControl),
								meter: str(),
							}),
						),
					),
					mixes: arr(obj({ id: str(), name: str() })),
					mix: str(),
					values: arr(obj({ id: str(), value: num() })),
				}),
			)
			.result(
				"gearWait",
				obj({
					state: int(),
					now: opt(
						obj({
							status: oneOf("off", "building", "on", "missing", "failed"),
							words: str(),
							inputs: arr(GearPort),
							outputs: arr(GearPort),
							devices: arr(GearDevice),
							output: str(),
							input: str(),
						}),
					),
					played: arr(obj({ port: str(), bytes: arr(int()), at: num() })),
					turned: arr(
						obj({
							deck: str(),
							speed: num(),
							over: num(),
							place: num(),
							level: num(),
							record: str(),
							at: num(),
						}),
					),
				}),
			)
			.changeTick("desk", {
				gives: DESK_WITH_MIXERS,
			}),
	{ for: { desk: "people" }, atLeast: { desk: admin } },
);

/** A folder outside Music that a person let the studio read. `here`: its drive is in. */
export const GivenFolder = obj({ id: str(), name: str(), path: str(), here: bool() });
/**
 * Version 12: songs in folders outside Music, on a USB drive say. `folderChoose` opens the Mac's own window for choosing
 * one ("open"), says how that stands ("wait") or closes it ("stop"); no method takes a path. `foldersGiven` tells what was
 * chosen, `folderTakeBack` takes one back. They are read as Music is, by the same tick.
 */
const StudioKindV12 = StudioKindV11.evolve(
	(e) =>
		e
			.addMethod("foldersGiven", Nothing, arr(GivenFolder))
			.addMethod(
				"folderChoose",
				obj({ ask: oneOf("open", "wait", "stop"), language: oneOf("ja", "en") }),
				obj({ state: oneOf("open", "none", "done"), folder: opt(obj({ at: str(), name: str() })) }),
			)
			.addMethod("folderTakeBack", obj({ id: str({ min: 1, max: 100 }) }), arr(GivenFolder))
			.changeTick("music", {
				label: messages.message("tickMusicMore"),
				gives: ["read", "musicFolder", "musicPiece", "foldersGiven", "folderChoose", "folderTakeBack"],
			}),
	{ for: { music: "people" }, atLeast: { music: admin } },
);
/** Version 13: `deskShow` shows in Finder the file that job `job` wrote. The page names the job, never a path. */
const StudioKindV13 = StudioKindV12.evolve(
	(e) =>
		e.addMethod("deskShow", obj({ job: int({ min: 1 }) }), Nothing).changeTick("desk", {
			gives: DESK_WITH_FINDER,
		}),
	{ for: { desk: "people" }, atLeast: { desk: admin } },
);

export const FoundDiscogsSong = obj({
	from: oneOf("discogs"),
	title: str(),
	artist: str(),
	album: str(),
	genre: str(),
	year: str(),
	label: str(),
	catno: str(),
	cover: str(),
	url: str(),
});

export const FoundSongLyrics = obj({
	from: oneOf("lrclib", "lyricsovh"),
	title: str(),
	artist: str(),
	album: str(),
	seconds: int(),
	synced: str(),
	plain: str(),
});

export const YouTubeResult = obj({
	id: str(),
	title: str(),
	channel: str(),
	seconds: int(),
	url: str(),
	thumbnail: str(),
});

/** Version 14: Discogs release lookup, LRCLIB/lyrics.ovh lyrics lookup, and YouTube search via yt-dlp. */
const StudioKindV14 = StudioKindV13.evolve(
	(e) =>
		e
			.addMethod(
				"discogsLookup",
				obj({ title: str({ max: 300 }), artist: str({ max: 300 }), token: opt(str({ max: 200 })) }),
				obj({ needsToken: bool(), results: arr(FoundDiscogsSong) }),
			)
			.addMethod(
				"lyricsLookup",
				obj({ title: str({ max: 300 }), artist: str({ max: 300 }), album: opt(str({ max: 300 })) }),
				arr(FoundSongLyrics),
			)
			.addMethod("youtubeSearch", obj({ query: str({ min: 1, max: 300 }) }), arr(YouTubeResult))
			.changeTick("desk", {
				gives: DESK_WITH_DISCOGS,
			}),
	{ for: { desk: "people" }, atLeast: { desk: admin } },
);

export const ExternalRecognizedSong = obj({
	provider: oneOf("audd", "acoustid"),
	found: bool(),
	usedTestToken: bool(),
	note: str(),
	title: str(),
	artist: str(),
	album: str(),
	year: str(),
	label: str(),
	timecode: str(),
	cover: str(),
	link: str(),
});

/** Version 15: External free-tier audio song recognition via AudD or AcoustID (fpcalc). */
const StudioKindV15 = StudioKindV14.evolve(
	(e) =>
		e
			.addMethod(
				"audioRecognize",
				obj({
					audioBase64: str({ min: 60, max: 4_200_000 }),
					provider: opt(oneOf("audd", "acoustid")),
					token: opt(str({ max: 200 })),
				}),
				ExternalRecognizedSong,
			)
			.changeTick("desk", {
				gives: DESK_WITH_RECOGNIZE,
			}),
	{ for: { desk: "people" }, atLeast: { desk: admin } },
);

/** Version 16: Lossless format conversion (FLAC/ALAC/AIFF/WAV/24-bit) and bit-exact MP3 global_gain adjustment. */
const StudioKindV16 = StudioKindV15.evolve(
	(e) =>
		e
			.addMethod(
				"songConvert",
				obj({
					from: oneOf("music", "upload"),
					what: str({ min: 1, max: 2_000 }),
					name: str({ max: 400 }),
					format: oneOf("flac", "alac", "aiff", "wav", "flac24", "wav24", "aiff24"),
					title: opt(str({ max: 400 })),
					artist: opt(str({ max: 400 })),
					album: opt(str({ max: 400 })),
				}),
				int(),
			)
			.addMethod(
				"mp3LosslessGain",
				obj({
					from: oneOf("music", "upload"),
					what: str({ min: 1, max: 2_000 }),
					name: str({ max: 400 }),
					steps: int({ min: -40, max: 40 }),
				}),
				obj({
					file: str(),
					steps: int(),
					appliedDb: num(),
					frames: int(),
					lufs: num(),
					peak: num(),
				}),
			)
			.changeTick("desk", {
				gives: DESK_WITH_LOSSLESS,
			}),
	{ for: { desk: "people" }, atLeast: { desk: admin } },
);

const KeyPlace = oneOf("file", "env", "none");
/** Version 17: the tokens for looking songs up lie on the Mac. It answers where each is, never the token itself. */
export const StudioKind = StudioKindV16.evolve(
	(e) =>
		e
			.addMethod(
				"lookupKeys",
				obj({ discogs: opt(str({ max: 200 })), audd: opt(str({ max: 200 })) }),
				obj({ discogs: KeyPlace, audd: KeyPlace }),
			)
			.changeTick("desk", {
				gives: DESK_WITH_KEYS,
			}),
	{ for: { desk: "people" }, atLeast: { desk: admin } },
);
