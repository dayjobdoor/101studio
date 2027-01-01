// The page around the studio's frame when it runs without Pi: what `view/studio-view.tsx` is within it. The frame is the same
// sandboxed one and says the same things; here they go to this Mac's own server.
import { MUSIC_PIECE } from "../contract.ts";
import { type Ask, CHANNEL, type Do, isPressed, type Now, parseAsk, type Told, tellFrame } from "../view/bridge.ts";
import { base64Of, getFile, listFiles, putFile, removeFile } from "../view/browser-files.ts";
import { SANDBOX, STUDIO_PATH, STUDIO_PATH_EN } from "../view/frame.ts";
import { microphoneSwitch } from "../view/microphone.ts";
import type { PiTalk } from "./pi.ts";
import { talkWithPi } from "./talk.ts";
import { wordsIn } from "./words.ts";

const words = document.querySelector("#words") as HTMLParagraphElement;
/** `?lang=en` or `?lang=ja` is kept; else the browser's own language. */
const asked = new URLSearchParams(location.search).get("lang");
if (asked === "en" || asked === "ja") localStorage.setItem("lang", asked);
const language = (localStorage.getItem("lang") ?? navigator.language).startsWith("ja") ? "ja" : "en";
document.documentElement.lang = language;
const t = wordsIn(language);

/** The key of this start comes after the `#` and is kept by this tab alone. */
const given = /^#key=([\w-]+)$/.exec(location.hash)?.[1];
if (given !== undefined) {
	sessionStorage.setItem("key", given);
	history.replaceState(null, "", "/");
}
const key = sessionStorage.getItem("key") ?? "";
// The app opens the studio of a new start in the same place: only what follows the `#` is new then.
addEventListener("hashchange", () => location.reload());
// Songs and recordings are kept in this browser: it is asked not to clear them when space runs out.
void navigator.storage?.persist?.();

const frame = Object.assign(document.createElement("iframe"), {
	title: "101 Studio",
	allow: "autoplay *; fullscreen *",
	referrerPolicy: "no-referrer",
});
// The page's own policy sandboxes it too (`view/frame.ts`).
frame.setAttribute("sandbox", SANDBOX);
const post = (told: Told) => tellFrame(frame, told);

/** Calls one of the server's methods; rejects with words for the person. */
async function call(name: string, args: unknown): Promise<unknown> {
	const answer = await fetch(`/call/${name}`, {
		method: "POST",
		headers: { "Content-Type": "application/json", "X-Language": language, "X-Studio-Key": key },
		body: JSON.stringify(args),
	}).catch(() => undefined);
	// No answer, or one that is no JSON: a studio that was started anew refuses this page's key in plain words.
	const said = (await answer?.json().catch(() => undefined)) as { value?: unknown; error?: string } | undefined;
	if (said === undefined) throw new Error(t("aloneStopped"));
	if (said.error !== undefined) throw new Error(said.error);
	return said.value;
}

// Keeps the screen on while something plays. The lock ends when the page is hidden, so it is asked for again.
let awake = false;
let lock: WakeLockSentinel | null = null;
async function stayAwake(): Promise<void> {
	if (!awake) {
		await lock?.release().catch(() => {});
		lock = null;
	} else if (document.visibilityState === "visible" && (lock === null || lock.released))
		lock = (await navigator.wakeLock?.request("screen").catch(() => null)) ?? null;
}
document.addEventListener("visibilitychange", () => void stayAwake());

/**
 * The title tells the app what a quit would cut off (`app/main.swift`): ▶ while something plays, named or not, and ● while
 * the page or the Mac records, or the Mac streams or writes a file.
 */
/** The frame, and what it last said of itself: one that is gone plays and records nothing. */
let studio:
	| { readonly status: "loading" }
	| { readonly status: "ready"; readonly now: Now | undefined; readonly recording: boolean } = { status: "loading" };
/** The Mac records, streams or writes a file. */
let macWorks = false;
function showState(): void {
	const { now, recording } = studio.status === "ready" ? studio : { now: undefined, recording: false };
	const working = macWorks || recording;
	document.title = `${now?.on ? "▶ " : ""}${working ? "● " : ""}${(now?.on && now.title) || "101 Studio"}`;
	macApp?.postMessage({ ready: studio.status === "ready", now: now ?? null, working });
}

/** The Mac app's window (`app/main.swift`) hears what plays, for the Mac's media keys, its menus and the mark in the Dock. */
type MacApp = {
	postMessage(said: { readonly ready: boolean; readonly now: Now | null; readonly working: boolean }): void;
};
const macApp = (window as { webkit?: { messageHandlers?: { studio?: MacApp } } }).webkit?.messageHandlers?.studio;
if (macApp !== undefined)
	Object.assign(window, {
		studioDo: (action: Do) => post({ kind: "do", action }),
		/** Files the person opened with the app, each at an address the app answers once. */
		studioOpen: async (given: { url: string; name: string; type: string }[]) => {
			const files: File[] = [];
			for (const { url, name, type } of given)
				try {
					files.push(new File([await (await fetch(url)).blob()], name, { type }));
				} catch {
					// One that can't be read must not keep the others out; the page says which songs came.
				}
			post({ kind: "open", files });
		},
	});

const mic = microphoneSwitch();
const pi = talkWithPi(language, call);

async function answerTo(ask: Exclude<Ask, { kind: "ready" | "now" }>): Promise<unknown> {
	switch (ask.kind) {
		case "change":
			return call("change", { ops: ask.ops });
		case "files":
			return listFiles();
		case "put":
			return putFile(ask.file, ask.blob);
		case "get":
			return getFile(ask.file);
		case "remove":
			return removeFile(ask.file);
		case "save": {
			const url = URL.createObjectURL(ask.blob);
			Object.assign(document.createElement("a"), { href: url, download: ask.name }).click();
			setTimeout(() => URL.revokeObjectURL(url), 60_000);
			return null;
		}
		case "mic": {
			if (!ask.on) {
				mic.close();
				return null;
			}
			const opened = await mic.open(ask.from, (data, rate) => post({ kind: "mic", data, rate }));
			return opened === undefined ? null : { device: opened.device, channels: opened.channels };
		}
		case "music-list":
			return call("musicFolder", { path: ask.path });
		case "music-read": {
			const pieces: Uint8Array<ArrayBuffer>[] = [];
			let type = "";
			for (let at = 0, size = 1; at < size; at += MUSIC_PIECE) {
				const piece = (await call("musicPiece", { path: ask.path, at })) as {
					base64: string;
					size: number;
					type: string;
				};
				({ size, type } = piece);
				pieces.push(Uint8Array.from(atob(piece.base64), (char) => char.charCodeAt(0)));
			}
			return new Blob(pieces, { type });
		}
		case "folders":
			return call("foldersGiven", {});
		case "folder-choose":
			if (ask.ask === "open" && !isPressed()) throw new Error(t("notByPress"));
			return call("folderChoose", { ask: ask.ask, language });
		case "folder-back":
			return call("folderTakeBack", { id: ask.folder });
		case "desk":
			return call(ask.name, ask.args);
		case "desk-take":
			for (let from = 0; from < ask.blob.size || from === 0; from += MUSIC_PIECE)
				await call("deskTake", {
					id: ask.up,
					at: ask.at + from,
					base64: await base64Of(ask.blob.slice(from, from + MUSIC_PIECE)),
				});
			return null;
		case "cast":
			return call("castPiece", { base64: await base64Of(ask.blob) });
		case "awake":
			awake = ask.on;
			await stayAwake();
			return null;
		case "ask":
			pi.take(ask.text);
			return null;
	}
}

let project: { revision: number; text: string } | undefined;
const push = () => {
	if (studio.status === "ready" && project !== undefined) post({ kind: "project", ...project });
};
addEventListener("message", (event) => {
	if (event.source === null || event.source !== frame.contentWindow) return;
	const ask = parseAsk(event.data);
	if (ask === undefined) {
		// The page waits for an answer to whatever it asked by number.
		const { channel, id } = (event.data ?? {}) as { channel?: unknown; id?: unknown };
		if (channel === CHANNEL && typeof id === "number")
			post({ kind: "answer", id, ok: false, error: "not a known request" });
	} else if (ask.kind === "ready") {
		studio = { status: "ready", now: undefined, recording: false };
		push();
		showState();
	} else if (ask.kind === "now") {
		studio = { status: "ready", now: ask.now, recording: ask.recording };
		showState();
	} else
		answerTo(ask).then(
			(value) => post({ kind: "answer", id: ask.id, ok: true, value: value ?? null }),
			(error: Error) => post({ kind: "answer", id: ask.id, ok: false, error: error.message }),
		);
});

const tell = (text: string, press?: { name: string; do: () => void }) => {
	words.replaceChildren(text);
	if (press !== undefined) {
		const button = document.createElement("button");
		button.textContent = press.name;
		button.onclick = press.do;
		words.append(button);
	}
	words.hidden = text === "";
};

let trouble: "earlier" | "empty" | undefined;
/** Says once what happened to the project, until the person has read it; else clears the words. */
function tellTrouble(): void {
	if (trouble === undefined) {
		tell("");
		return;
	}
	tell(t(trouble === "earlier" ? "aloneEarlier" : "aloneEmpty"), {
		name: "OK",
		do: () => {
			trouble = undefined;
			// The server says it to every page that connects, for as long as it runs: this tab has read it.
			sessionStorage.setItem("troubleRead", key);
			tell("");
		},
	});
}

/** What the server tells over one connection: the project as it is now, and after every change, whoever made it. */
async function follow(take: boolean): Promise<"lost" | "elsewhere" | "refused"> {
	const gone = new AbortController();
	// It says something every ten seconds: a Mac that slept leaves a connection that only looks open.
	let timer = setTimeout(() => gone.abort(), 30_000);
	try {
		const answer = await fetch("/events", {
			headers: { "X-Studio-Key": key, ...(take ? { "X-Take": "1" } : {}) },
			signal: gone.signal,
		});
		if (answer.status === 403) return "refused";
		if (answer.status === 409) return "elsewhere";
		if (!answer.ok || answer.body === null) return "lost";
		const reader = answer.body.pipeThrough(new TextDecoderStream()).getReader();
		for (let rest = ""; ; ) {
			const { value, done } = await reader.read();
			if (done) return "lost";
			clearTimeout(timer);
			timer = setTimeout(() => gone.abort(), 30_000);
			const lines = (rest + value).split("\n");
			rest = lines.pop() ?? "";
			for (const line of lines) {
				if (line === "") continue;
				const said = JSON.parse(line) as
					| { revision: number; text: string }
					| { elsewhere: true }
					| { trouble: "earlier" | "empty" }
					| { working: boolean }
					| { talk: PiTalk };
				if ("elsewhere" in said) return "elsewhere";
				if ("working" in said) {
					macWorks = said.working;
					showState();
					continue;
				}
				if ("talk" in said) {
					pi.show(said.talk);
					continue;
				}
				if ("trouble" in said) {
					if (sessionStorage.getItem("troubleRead") !== key) trouble = said.trouble;
					continue;
				}
				project = said;
				tellTrouble();
				push();
			}
		}
	} catch {
		return "lost";
	} finally {
		clearTimeout(timer);
	}
}

async function run(take = false): Promise<void> {
	frame.src = language === "ja" ? STUDIO_PATH : STUDIO_PATH_EN;
	document.body.prepend(frame);
	const opened = Date.now();
	for (;;) {
		const why = await follow(take);
		// A page that is loaded anew may be here before the server has heard that the old one went.
		if (why === "elsewhere" && project === undefined && Date.now() - opened < 1_500) {
			await new Promise((resolve) => setTimeout(resolve, 200));
			continue;
		}
		if (why === "lost") {
			tell(t("aloneLost"));
			await new Promise((resolve) => setTimeout(resolve, 1_000));
			continue;
		}
		// Taken out, the frame falls silent.
		pi.leave();
		mic.close();
		awake = false;
		void stayAwake();
		frame.remove();
		studio = { status: "loading" };
		macWorks = false;
		showState();
		if (why === "refused") tell(t("aloneRefused"));
		else
			tell(t("elsewhere"), {
				name: t("showHere"),
				do: () => {
					tell("");
					void run(true);
				},
			});
		return;
	}
}
void run();
