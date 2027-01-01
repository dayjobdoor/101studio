// The page around the studio's frame in the browser tests, in the place of the plugin's view, Pi and the Mac. It keeps the
// project, answers what the frame asks, and leaves on `window` what a test reads or sets (`calls`, `macNow`, `gear`, ...).
// It runs in the browser: `harness.mjs` serves it. The files are kept by the real `view/browser-files.ts`, and what the real
// `view/bridge.ts` refuses is refused here as well.
import { CHANNEL, isPressed, parseAsk } from "../../view/bridge.ts";
import { getFile, listFiles, putFile, removeFile } from "../../view/browser-files.ts";

const frame = document.querySelector("iframe");
const post = (message) => frame.contentWindow.postMessage({ channel: CHANNEL, ...message }, "*");
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* ---- what the frame handed out, for a test to read ---- */
Object.assign(window, {
	/** Downloads: [name, size, type]. */
	saved: [],
	/** Uploads for the Mac by their id: [size, their first four letters]. */
	taken: {},
	/** The sizes of a broadcast's pieces. */
	pieces: [],
	/** Every call of the Mac's programs but the ones that only look: [name, arguments]. */
	calls: [],
	/** What a test puts here is asked of the page over the hub; its answers come beside it. */
	asks: [],
	answers: [],
	/** Requests left for a terminal's agent, and those handed to Pi. */
	letters: [],
	handed: [],
	/** The page's last report to the hub. */
	page1: null,
});

/* ---- the project ---- */
let kept = JSON.parse(localStorage.p ?? '{"revision":0,"text":"{}"}');
/** Changes the project as an agent does, and tells the frame. */
window.agent = (ops) => {
	const project = JSON.parse(kept.text);
	for (const { key, json } of ops)
		if (json === undefined) delete project[key];
		else project[key] = JSON.parse(json);
	kept = { revision: kept.revision + 1, text: JSON.stringify(project) };
	localStorage.p = JSON.stringify(kept);
	post({ kind: "project", ...kept });
	return kept.revision;
};
window.project = () => JSON.parse(kept.text);

/* ---- the Mac ---- */
/** A WAV file of `seconds` of a tone, in base64. */
window.beep = (seconds) => {
	const count = Math.round(22_050 * seconds);
	const bytes = new Uint8Array(44 + count * 2);
	const view = new DataView(bytes.buffer);
	const write = (at, text) => {
		for (const [i, char] of [...text].entries()) view.setUint8(at + i, char.charCodeAt(0));
	};
	write(0, "RIFF");
	view.setUint32(4, 36 + count * 2, true);
	write(8, "WAVEfmt ");
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true);
	view.setUint16(22, 1, true);
	view.setUint32(24, 22_050, true);
	view.setUint32(28, 44_100, true);
	view.setUint16(32, 2, true);
	view.setUint16(34, 16, true);
	write(36, "data");
	view.setUint32(40, count * 2, true);
	for (let i = 0; i < count; i++) view.setInt16(44 + i * 2, Math.sin(i * 0.09) * 9000, true);
	let text = "";
	for (const byte of bytes) text += String.fromCharCode(byte);
	return btoa(text);
};
/** The Mac's programs, their player and their job, as `air` tells of them. */
window.macNow = {
	mpv: true,
	ffmpeg: true,
	ytdl: true,
	player: {
		status: "idle",
		title: "",
		position: 0,
		duration: 0,
		volume: 80,
		output: "auto",
		place: 0,
		count: 0,
		problem: "",
		artist: "",
		station: "",
		live: false,
		queue: [],
	},
	letters: 0,
};
/** The devices. `plug` connects a controller, `play` sends what is played on it, `sent` is what it was sent. */
window.gear = {
	state: 1,
	now: {
		status: "on",
		words: "",
		inputs: [],
		outputs: [],
		devices: [
			{ id: "spk", name: "Speakers", kind: "built-in", ins: 0, outs: 2, rate: 48000, rates: [44100, 48000] },
			{ id: "mic", name: "Built-in mic", kind: "built-in", ins: 1, outs: 0, rate: 48000, rates: [48000] },
			{ id: "ddj", name: "DDJ-FLX4 Audio", kind: "usb", ins: 2, outs: 4, rate: 44100, rates: [44100] },
		],
		output: "spk",
		input: "mic",
	},
	played: [],
	sent: [],
	/** Connects an audio interface with the controls `strips` ({id, side, name, controls, meter}) and their `values`. */
	attach(device, strips = [], values = {}) {
		this.now = {
			...this.now,
			devices: [...this.now.devices, { kind: "usb", rate: 48000, rates: [48000], ...device }],
		};
		this.mixer = { strips, values: { ...values }, version: 1 };
		this.state++;
	},
	plug(name) {
		this.now = { ...this.now, inputs: [{ id: "7", name }], outputs: [{ id: "8", name }] };
		this.state++;
	},
	play(...bytes) {
		this.played.push({ port: "7", bytes, at: Date.now() });
	},
};

/** Notes a job that is done at once, and answers its number. */
const jobDone = (kind, file, lufs) => {
	macNow.job = { id: calls.length, kind, status: "done", share: 1, file, words: "", lufs, peak: -1 };
	return macNow.job.id;
};
const castStatus = (status) => ({ status, seconds: 0, kbps: 0, words: "", to: "x" });
/** How long the ID3 tag at the beginning of an MP3 is. */
const tagLength = (bytes) =>
	bytes[0] === 73 && bytes[1] === 68 ? 10 + ((bytes[6] << 21) | (bytes[7] << 14) | (bytes[8] << 7) | bytes[9]) : 0;
/** The song of the Music folder (`window.music`, set by a test: [name, blob]) at `path`. */
const songAt = (path) => window.music.find(([name]) => path.endsWith("/" + name));

/** Tags that were replaced, the latest last. */
const heads = [];
/** What was brought to the Mac, by its id. */
const brought = {};

/** What each method of the Mac does here. One that isn't named answers `macNow`, as those of the player do. */
const METHODS = {
	gearWait: async ({ state }) => {
		for (let i = 0; i < 400 && state === gear.state && !gear.played.length; i++) await pause(5);
		return {
			state: gear.state,
			...(state === gear.state ? {} : { now: gear.now }),
			played: gear.played.splice(0),
		};
	},
	gearDo: ({ orders }) => {
		for (const order of orders) {
			gear.sent.push(order);
			if (order.do === "output") {
				gear.now = { ...gear.now, output: order.id };
				gear.state++;
			}
		}
		return {};
	},
	mixerSync: ({ sends, since }) => {
		const { mixer } = gear;
		const nothing = { words: "", name: "", version: 0, mixes: [], mix: "", values: [] };
		if (!mixer) return { ...nothing, status: "missing" };
		for (const { id, value } of sends) mixer.values[id] = value;
		if (sends.length) mixer.version++;
		return {
			...nothing,
			status: "on",
			version: mixer.version,
			...(since < 1 ? { strips: mixer.strips } : {}),
			values: since < mixer.version ? Object.entries(mixer.values).map(([id, value]) => ({ id, value })) : [],
		};
	},
	deskOutputs: () => [
		{ id: "auto", name: "Autoselect" },
		{ id: "coreaudio/x", name: "イヤホン" },
	],
	deskControl: ({ action, output, to }) => {
		const { player } = macNow;
		if (action === "pause") player.status = "paused";
		if (action === "resume") player.status = "playing";
		if (action === "stop") player.status = "idle";
		if (action === "output") player.output = output;
		if (action === "volume") player.volume = to;
	},
	deskExport: ({ name, format }) => jobDone("export", `${name}.${format}`, -11.2),
	deskFetch: () => jobDone("fetch", "曲.m4a", -11.2),
	mixWrite: ({ name, format }) => jobDone("export", `${name}.${format}`, -12),
	filmWrite: ({ name }) => jobDone("export", `${name}.mp4`, -12),
	airSync: async (report) => {
		answers.push(...report.done);
		page1 = report;
		const asked = asks.splice(0);
		if (!asked.length && report.wait) await pause(300);
		return asked;
	},
	airVoices: () => [
		{ id: "Kyoko (日本語)", name: "Kyoko", lang: "ja-JP" },
		{ id: "Daniel", name: "Daniel", lang: "en-GB" },
	],
	airSay: ({ text }) => beep(Math.min(3, 0.4 + text.length * 0.05)),
	airStations: () => [
		{ name: "Irie <b>FM</b>", url: "https://a.b/1", country: "JM", codec: "MP3", kbps: "128", tags: "" },
		{ name: "Dub Lab", url: "https://a.b/2", country: "DE", codec: "AAC", kbps: "", tags: "" },
	],
	airLeave: ({ text }) => letters.push(text),
	airPlay: ({ add, from, name, what, at }) => {
		const { player } = macNow;
		if (add) {
			player.queue.push({ name: name || what, current: false });
			return;
		}
		const isStation = from === "station";
		Object.assign(player, {
			status: "playing",
			title: name || what || "テーマ",
			station: isStation ? name : "",
			live: isStation,
			position: at,
			duration: isStation ? 0 : 200,
			queue: [{ name: name || what, current: true }],
		});
	},
	airDo: ({ action, to }) => {
		const { player } = macNow;
		if (action === "toggle") player.status = player.status === "playing" ? "paused" : "playing";
		if (action === "pause") player.status = "paused";
		if (action === "resume") player.status = "playing";
		if (action === "stop") Object.assign(player, { status: "idle", queue: [] });
		if (action === "volume") player.volume = to;
		if (action === "remove") player.queue.splice(to, 1);
	},
	castStart: () => castStatus("starting"),
	castStop: () => castStatus("idle"),
	readings: ({ lines }) => lines.map(() => []),
	singers: () => [{ id: "vs:1:2:3", name: "Singer (normal)" }],
	singPhrase: ({ notes }) => {
		const last = notes.at(-1);
		return { base64: beep(last.at + last.dur + 0.256), lead: 0.256 };
	},
	songLookup: () => [
		{
			from: "itunes",
			title: "Hot Milk",
			artist: "Jackie Mittoo",
			album: "Evening Time",
			genre: "レゲエ",
			year: "1967",
			track: "3",
			seconds: 175,
			cover: "https://is1-ssl.mzstatic.com/a/600x600bb.jpg",
		},
		{
			from: "musicbrainz",
			title: "Hot Milk Dub",
			artist: "The Soul Vendors",
			album: "On Tour",
			genre: "ska",
			year: "1967",
			track: "1",
			seconds: 240,
			cover: "",
		},
	],
	songCover: () => ({
		type: "image/png",
		base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
	}),
	songHead: async ({ path, size, id }) => {
		const song = songAt(path);
		const bytes = new Uint8Array(await song[1].arrayBuffer());
		if (bytes.length !== size) throw new Error("the song has changed since it was read");
		const length = tagLength(bytes);
		heads.push(song[1].slice(0, length));
		song[1] = new Blob([brought[id], song[1].slice(length)]);
		return { size: song[1].size };
	},
	songHeadBack: async ({ path }) => {
		const song = songAt(path);
		if (!heads.length) throw new Error("no earlier tag is kept for this song");
		const length = tagLength(new Uint8Array(await song[1].arrayBuffer()));
		song[1] = new Blob([heads.pop(), song[1].slice(length)]);
		return { size: song[1].size };
	},
};
const ONLY_LOOKS = ["air", "airSync", "gearWait", "gearDo", "mixerSync"];
/** Calls a method of the Mac; a test may put its own in the place of this. */
window.mac = async (name, args) => {
	if (!ONLY_LOOKS.includes(name)) calls.push([name, args]);
	return (await METHODS[name]?.(args)) ?? structuredClone(macNow);
};

/* ---- a drive with songs, outside Music ---- */
/**
 * What the person chooses in the Mac's window: `at` as the server names it, and its songs by their paths ([path, blob]).
 * `here` false: the drive is out. A test sets it; nothing is chosen without.
 */
window.drive = null;
/** Whether it was allowed. */
window.given = JSON.parse(localStorage.given ?? "false");
const allow = (on) => {
	window.given = on;
	localStorage.given = JSON.stringify(on);
	return folders();
};
const folders = () =>
	given && drive
		? [{ id: drive.at.slice(1), name: drive.name, path: `/Volumes/${drive.name}`, here: drive.here !== false }]
		: [];
/** The songs of the drive below `path`, by what follows it. */
function onDrive(path) {
	if (!given || !drive || drive.here === false) throw new Error("そのフォルダや曲は、いま読めません。");
	const all = drive.songs.map(([at, blob]) => [`${drive.at}/${at}`, blob]);
	return all.filter(([at]) => at.startsWith(`${path}/`)).map(([at, blob]) => [at.slice(path.length + 1), blob]);
}

/* ---- the microphone: a tone of `window.voice` Hz ---- */
let microphone;
function listen(isOn) {
	clearInterval(microphone);
	if (!isOn) return;
	let n = 0;
	microphone = setInterval(() => {
		const data = new Float32Array(2048);
		for (let i = 0; i < 2048; i++, n++) data[i] = 0.3 * Math.sin((2 * Math.PI * (window.voice || 220) * n) / 48000);
		post({ kind: "mic", data, rate: 48000 });
	}, 2048 / 48);
}

/** Does what the frame asks, as the view does. */
async function answerTo(ask) {
	switch (ask.kind) {
		case "change":
			if (window.refuse) throw new Error("テスト拒否");
			await pause(20);
			return agent(ask.ops);
		case "files":
			return listFiles();
		case "put":
			await putFile(ask.file, ask.blob);
			return null;
		case "get":
			return getFile(ask.file);
		case "remove":
			await removeFile(ask.file);
			return null;
		case "save":
			saved.push([ask.name, ask.blob.size, ask.blob.type]);
			return null;
		case "desk":
			return window.mac(ask.name, ask.args);
		case "desk-take":
			brought[ask.up] = ask.blob;
			taken[ask.up] = [ask.blob.size, await ask.blob.slice(0, 4).text()];
			return null;
		case "cast":
			pieces.push(ask.blob.size);
			return { status: "live", seconds: pieces.length, kbps: 190, words: "", to: "x" };
		case "mic":
			listen(ask.on);
			return null;
		case "folders":
			return folders();
		case "folder-choose":
			if (ask.ask === "open" && !isPressed()) throw new Error("not by a press");
			if (window.isChoosing) return pause(200).then(() => ({ state: ask.ask === "stop" ? "none" : "open" }));
			if (ask.ask === "stop" || !drive) return { state: "none" };
			allow(true);
			return { state: "done", folder: { at: drive.at, name: drive.name } };
		case "folder-back":
			return allow(false);
		case "music-list":
			if (ask.path.startsWith("/")) {
				const below = onDrive(ask.path);
				return {
					dirs: [...new Set(below.filter(([at]) => at.includes("/")).map(([at]) => at.split("/")[0]))],
					files: below
						.filter(([at]) => !at.includes("/"))
						.map(([name, { size }]) => ({ name, size, type: "audio/wav" })),
				};
			}
			return ask.path === ""
				? { dirs: ["riddim"], files: [] }
				: {
						dirs: [],
						files: (window.music ?? []).map(([name, { size }]) => ({ name, size, type: "audio/wav" })),
					};
		case "music-read":
			if (ask.path.startsWith("/")) return onDrive(drive.at).find(([at]) => ask.path === `${drive.at}/${at}`)[1];
			return songAt(ask.path)[1];
		case "awake":
			window.awake = ask.on;
			return null;
		case "ask":
			handed.push(ask.text);
			return null;
		default:
			throw new Error(`nothing here for ${ask.kind}`);
	}
}
addEventListener("message", async ({ data }) => {
	if (data?.channel !== CHANNEL) return;
	const ask = parseAsk(data);
	if (ask?.kind === "ready") return post({ kind: "project", ...kept });
	if (ask?.kind === "now") {
		window.now = data.now;
		return;
	}
	const { id } = data;
	try {
		if (ask === undefined) throw new Error("not a known request");
		post({ kind: "answer", id, ok: true, value: await answerTo(ask) });
	} catch (error) {
		post({ kind: "answer", id, ok: false, error: error.message });
	}
});
frame.src = "/studio";
