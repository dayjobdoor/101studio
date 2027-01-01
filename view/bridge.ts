// The messages between the studio's sandboxed frame and the view around it. The frame is not trusted: every message is
// validated here before the view acts on it.
import { arr, checkValue, obj, type Static } from "@earendil-works/pi-roam/v1";
import { OPS_MAX, ProjectOp } from "../contract.ts";
import type { FileRow } from "./browser-files.ts";

/** Which input to capture: a device by its name on the Mac (`""`: the Mac's own choice), and one of its channels, some or all. */
export type MicrophoneFrom = { readonly device: string; readonly channel: number | "all" | readonly number[] };

export const CHANNEL = "hotmilk.dj";

/** The methods the frame may call directly; the server validates their arguments. */
const DESK = [
	"deskOutputs",
	"deskControl",
	"deskExport",
	"deskShow",
	"deskFetch",
	"air",
	"airPlay",
	"airDo",
	"airStations",
	"airVoices",
	"airSay",
	"airSync",
	"airLeave",
	"filmWrite",
	"readings",
	"voicesGet",
	"moraeSay",
	"mixWrite",
	"castStart",
	"castStop",
	"gearWait",
	"gearDo",
	"rmeSync",
	"mixerSync",
	"singers",
	"singPhrase",
	"scoreFetch",
	"sheetFetch",
	"songLookup",
	"discogsLookup",
	"lyricsLookup",
	"youtubeSearch",
	"audioRecognize",
	"songConvert",
	"lookupKeys",
	"mp3LosslessGain",
	"songCover",
	"songHead",
	"songHeadBack",
] as const;
export type DeskCall = (typeof DESK)[number];

/** What plays in the frame, for Pi's title bar; `on`: sounding now (else paused). */
export type Now = { readonly on: boolean; readonly title: string; readonly by: string; readonly next: boolean };
/** What Pi's own controls ask of the frame. */
export type Do = "toggle" | "next" | "stop" | "shelf";

/** Everything the page around the frame tells it (`studio/shell/host.js` hears it). */
export type Told =
	| { readonly kind: "project"; readonly revision: number; readonly text: string }
	| { readonly kind: "answer"; readonly id: number; readonly ok: true; readonly value: unknown }
	| { readonly kind: "answer"; readonly id: number; readonly ok: false; readonly error: string }
	| { readonly kind: "mic"; readonly data: Float32Array; readonly rate: number }
	| { readonly kind: "do"; readonly action: Do }
	| { readonly kind: "open"; readonly files: readonly File[] };
/** The frame's origin is opaque, so no target origin can name it. Nothing secret is sent. */
export const tellFrame = (frame: HTMLIFrameElement | null, told: Told): void =>
	frame?.contentWindow?.postMessage({ channel: CHANNEL, ...told }, "*");

function parseNowPlaying(data: unknown): Now | undefined {
	if (typeof data !== "object" || data === null) return undefined;
	const { on, title, by, next } = data as Record<string, unknown>;
	const words = (value: unknown) => (typeof value === "string" ? value.slice(0, 300) : "");
	return { on: on === true, title: words(title), by: words(by), next: next === true };
}

const isChannel = (value: unknown): value is number =>
	Number.isInteger(value) && Number(value) >= 0 && Number(value) < 64;

/** Requests from the frame to the view, answered with `{ kind: "answer", id, ok, value | error }`, except `ready` and `now`. */
export type Ask =
	| { readonly kind: "ready" }
	/** `recording`: the page itself records, or writes a mix or a film. It is nowhere else until that is done. */
	| { readonly kind: "now"; readonly now: Now | undefined; readonly recording: boolean }
	| { readonly kind: "change"; readonly id: number; readonly ops: Static<typeof ProjectOp>[] }
	| { readonly kind: "files"; readonly id: number }
	| {
			readonly kind: "put";
			readonly id: number;
			readonly file: Pick<FileRow, "id" | "name" | "type" | "use">;
			readonly blob: Blob;
	  }
	| { readonly kind: "get"; readonly id: number; readonly file: string }
	| { readonly kind: "remove"; readonly id: number; readonly file: string }
	| { readonly kind: "save"; readonly id: number; readonly name: string; readonly blob: Blob }
	| { readonly kind: "mic"; readonly id: number; readonly on: boolean; readonly from: MicrophoneFrom }
	| { readonly kind: "music-list"; readonly id: number; readonly path: string }
	| { readonly kind: "music-read"; readonly id: number; readonly path: string }
	| { readonly kind: "folders"; readonly id: number }
	| { readonly kind: "folder-choose"; readonly id: number; readonly ask: "open" | "wait" | "stop" }
	| { readonly kind: "folder-back"; readonly id: number; readonly folder: string }
	| { readonly kind: "desk"; readonly id: number; readonly name: DeskCall; readonly args: Record<string, unknown> }
	| { readonly kind: "desk-take"; readonly id: number; readonly up: string; readonly blob: Blob; readonly at: number }
	| { readonly kind: "cast"; readonly id: number; readonly blob: Blob }
	| { readonly kind: "awake"; readonly id: number; readonly on: boolean }
	| { readonly kind: "ask"; readonly id: number; readonly text: string };

const Ops = obj({ ops: arr(ProjectOp, { min: 1, max: OPS_MAX }) });
const USES = ["library", "clip", "memo", "print", "project"] as const;
const text = (value: unknown, max: number): value is string =>
	typeof value === "string" && value.length > 0 && value.length <= max;

/** Validates a message from the frame; `undefined` when it is not a known request. */
export function parseAsk(data: unknown): Ask | undefined {
	if (typeof data !== "object" || data === null) return undefined;
	const message = data as Record<string, unknown>;
	if (message.channel !== CHANNEL) return undefined;
	if (message.kind === "ready") return { kind: "ready" };
	if (message.kind === "now") {
		return { kind: "now", now: parseNowPlaying(message.now), recording: message.recording === true };
	}
	const id = message.id;
	if (typeof id !== "number") return undefined;
	switch (message.kind) {
		case "change":
			if (checkValue(Ops, { ops: message.ops }) !== undefined) return undefined;
			return { kind: "change", id, ops: message.ops as Static<typeof ProjectOp>[] };
		case "files":
			return { kind: "files", id };
		case "put": {
			const file = message.file as Record<string, unknown> | undefined;
			if (!(message.blob instanceof Blob) || !text(file?.id, 200) || !text(file?.name, 400)) return undefined;
			const type = typeof file.type === "string" ? file.type.slice(0, 100) : "";
			return {
				kind: "put",
				id,
				file: { id: file.id, name: file.name, type, use: USES.find((use) => use === file.use) ?? "library" },
				blob: message.blob,
			};
		}
		case "get":
		case "remove":
			return text(message.file, 200) ? { kind: message.kind, id, file: message.file } : undefined;
		case "save":
			return message.blob instanceof Blob && text(message.name, 200)
				? { kind: "save", id, name: message.name, blob: message.blob }
				: undefined;
		case "awake":
			return typeof message.on === "boolean" ? { kind: "awake", id, on: message.on } : undefined;
		case "mic": {
			const { on, device, input } = message;
			if (typeof on !== "boolean") return undefined;
			return {
				kind: "mic",
				id,
				on,
				from: {
					device: typeof device === "string" ? device.slice(0, 400) : "",
					channel: isChannel(input)
						? input
						: Array.isArray(input) && input.length > 0 && input.length <= 64 && input.every(isChannel)
							? [...input]
							: "all",
				},
			};
		}
		case "music-list":
		case "music-read":
			return typeof message.path === "string" && message.path.length <= 2_000
				? { kind: message.kind, id, path: message.path }
				: undefined;
		case "folders":
			return { kind: "folders", id };
		case "folder-choose": {
			const ask = (["open", "wait", "stop"] as const).find((known) => known === message.ask);
			return ask === undefined ? undefined : { kind: "folder-choose", id, ask };
		}
		case "folder-back":
			return text(message.folder, 100) ? { kind: "folder-back", id, folder: message.folder } : undefined;
		case "desk": {
			const name = DESK.find((known) => known === message.name);
			if (name === undefined || typeof message.args !== "object" || message.args === null) return undefined;
			return { kind: "desk", id, name, args: { ...message.args } };
		}
		case "desk-take":
			return message.blob instanceof Blob && text(message.up, 200)
				? {
						kind: "desk-take",
						id,
						up: message.up,
						blob: message.blob,
						at: typeof message.at === "number" && message.at > 0 ? Math.floor(message.at) : 0,
					}
				: undefined;
		case "cast":
			return message.blob instanceof Blob && message.blob.size < 4_000_000
				? { kind: "cast", id, blob: message.blob }
				: undefined;
		case "ask":
			return text(message.text, 20_000) ? { kind: "ask", id, text: message.text } : undefined;
		default:
			return undefined;
	}
}

/**
 * Whether a person has just pressed something: a press in the frame counts for the page around it. The Mac's window for
 * choosing a folder opens for that alone, not for an agent that works the frame, nor for the frame by itself.
 */
export const isPressed = (): boolean => navigator.userActivation?.isActive !== false;
