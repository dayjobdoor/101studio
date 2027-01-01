// The studio's view and its sandboxed frame, and the frame's requests: the project, stored files, downloads, the microphone,
// the Mac's programs and requests for Pi. The frame lives in a page hold (`stage.ts`) and keeps playing while hidden.
import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { type Context, reportError } from "@earendil-works/pi-roam/v1";
import {
	type Held,
	plugin,
	type ThingViewProps,
	useAction,
	useErrorText,
	useLinks,
	useMessages,
	useThing,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { MUSIC_PIECE, StudioKind } from "../contract.ts";
import { messages } from "../messages.ts";
import { type Ask, CHANNEL, isPressed, parseAsk } from "./bridge.ts";
import { base64Of, getFile, listFiles, putFile, removeFile } from "./browser-files.ts";
import { SANDBOX, STUDIO_PATH, STUDIO_PATH_EN } from "./frame.ts";
import { microphoneSwitch } from "./microphone.ts";
import {
	claimPlace,
	connectFrame,
	handOverRequest,
	moveStudioTo,
	type StudioAt,
	setNowPlaying,
	useStage,
} from "./stage.ts";
import styles from "./studio.module.css";

const READ = ["project"] as const;
/** The app a new session starts in. */
const CodingApp = plugin("pi.coding").app("app");

/** The studio's view: the element the frame covers, or a button that moves the frame here from another pane. */
export function StudioScreen({ workspace, thing }: ThingViewProps<typeof StudioKind>) {
	const { t } = useMessages(messages);
	const place = useRef<HTMLDivElement>(null);
	const stage = useStage();
	useEffect(
		() => (place.current === null ? undefined : claimPlace(place.current, { workspace, thing })),
		[workspace, thing],
	);
	const mine = stage.place === undefined || stage.place === place.current;
	return (
		<div className={styles.place} data-dj-place="" ref={place}>
			{!mine && (
				<Stack gap="small">
					<Text>{t("elsewhere")}</Text>
					<Button onClick={() => place.current !== null && moveStudioTo(place.current)}>{t("showHere")}</Button>
				</Stack>
			)}
		</div>
	);
}

/** Holds the frame for the lifetime of the page once a studio has been opened (a page hold). */
export function StudioStage() {
	const { at } = useStage();
	return at === undefined ? null : <Standing at={at} key={at.thing} />;
}
function Standing({ at }: { readonly at: StudioAt }) {
	const hold = useThing(StudioKind, at.workspace, at.thing, READ);
	return hold.kind === "ready" ? <StudioFrame at={at} held={hold.held} /> : null;
}

/** Keeps `box` positioned over `place` as panes move; hides it without a place. */
function useOver(box: React.RefObject<HTMLElement | null>, place: HTMLElement | undefined): void {
	useEffect(() => {
		const element = box.current;
		if (element === null) return;
		if (place === undefined) {
			element.dataset.djSeen = "no";
			return;
		}
		let last = "";
		let frame = 0;
		const follow = () => {
			const { x, y, width, height } = place.getBoundingClientRect();
			const next = `${x} ${y} ${width} ${height}`;
			if (next !== last) {
				last = next;
				element.dataset.djSeen = width > 0 && height > 0 ? "yes" : "no";
				if (width > 0 && height > 0)
					Object.assign(element.style, {
						left: `${x}px`,
						top: `${y}px`,
						width: `${width}px`,
						height: `${height}px`,
					});
			}
			frame = requestAnimationFrame(follow);
		};
		follow();
		// While dragging outside the frame (a pane's edge, a tab), the frame must not swallow pointer events.
		const hold = () => element.toggleAttribute("data-dj-drag", true);
		const free = () => element.toggleAttribute("data-dj-drag", false);
		addEventListener("pointerdown", hold, true);
		addEventListener("pointerup", free, true);
		addEventListener("pointercancel", free, true);
		return () => {
			cancelAnimationFrame(frame);
			free();
			removeEventListener("pointerdown", hold, true);
			removeEventListener("pointerup", free, true);
			removeEventListener("pointercancel", free, true);
		};
	}, [box, place]);
}

function StudioFrame({
	at,
	held,
}: {
	readonly at: StudioAt;
	readonly held: Held<typeof StudioKind.contract, typeof READ>;
}) {
	const links = useLinks();
	const { place } = useStage();
	const box = useRef<HTMLDivElement>(null);
	useOver(box, place);
	const { project } = held.data;
	const write = held.can.write;
	const { t } = useMessages(messages);
	const errorText = useErrorText();
	const frame = useRef<HTMLIFrameElement>(null);
	const [ready, setReady] = useState(false);
	// Incremented to retry with a new frame.
	const [load, setLoad] = useState(0);
	const [late, setLate] = useState(false);
	const loads = useRef(0);
	const action = useAction(held);
	const post = (message: Record<string, unknown>) =>
		// The frame's origin is opaque, so no target origin can name it. Nothing secret is sent.
		frame.current?.contentWindow?.postMessage({ channel: CHANNEL, ...message }, "*");

	// Keeps the screen on while something plays. The lock ends when the page is hidden, so it is requested again.
	const awake = useRef(false);
	const lock = useRef<WakeLockSentinel | null>(null);
	const stayAwake = useEffectEvent(async () => {
		if (!awake.current) {
			await lock.current?.release().catch(() => {});
			lock.current = null;
		} else if (document.visibilityState === "visible" && (lock.current === null || lock.current.released)) {
			lock.current = (await navigator.wakeLock?.request("screen").catch(() => null)) ?? null;
		}
	});
	useEffect(() => {
		const seen = () => void stayAwake();
		document.addEventListener("visibilitychange", seen);
		return () => {
			document.removeEventListener("visibilitychange", seen);
			void lock.current?.release().catch(() => {});
		};
	}, []);

	const music = held.can.music;
	const desk = held.can.desk;
	const tags = held.can.tags;
	const [mic] = useState(microphoneSwitch);
	useEffect(() => () => mic.close(), [mic]);

	const answer = useEffectEvent(async (ask: Exclude<Ask, { kind: "ready" | "now" }>): Promise<unknown> => {
		switch (ask.kind) {
			case "change": {
				if (write === undefined) throw new Error(t("readOnly"));
				const done = await action.overlap((ctx) => write.change({ ops: ask.ops }, ctx));
				if (done.kind !== "done") throw new Error(done.kind === "failed" ? done.error : "stopped");
				return done.value;
			}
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
				const link = Object.assign(document.createElement("a"), { href: url, download: ask.name });
				link.click();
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
			case "music-list": {
				if (music === undefined) throw new Error(t("notInMusic"));
				const done = await action.overlap((ctx) => music.musicFolder({ path: ask.path }, ctx));
				if (done.kind !== "done") throw new Error(done.kind === "failed" ? done.error : "stopped");
				return done.value;
			}
			case "music-read": {
				if (music === undefined) throw new Error(t("notInMusic"));
				const pieces: Uint8Array<ArrayBuffer>[] = [];
				let type = "";
				for (let at = 0, size = 1; at < size; at += MUSIC_PIECE) {
					const done = await action.overlap((ctx) => music.musicPiece({ path: ask.path, at }, ctx));
					if (done.kind !== "done") throw new Error(done.kind === "failed" ? done.error : "stopped");
					size = done.value.size;
					type = done.value.type;
					pieces.push(Uint8Array.from(atob(done.value.base64), (char) => char.charCodeAt(0)));
				}
				return new Blob(pieces, { type });
			}
			case "folders": {
				// Who may not read Music has no folders beside it either.
				if (music === undefined) return [];
				const done = await action.overlap((ctx) => music.foldersGiven({}, ctx));
				if (done.kind !== "done") throw new Error(done.kind === "failed" ? done.error : "stopped");
				return done.value;
			}
			case "folder-choose": {
				if (music === undefined) throw new Error(t("notInMusic"));
				if (ask.ask === "open" && !isPressed()) throw new Error(t("notByPress"));
				const language = t("page") === "ja" ? "ja" : "en";
				const done = await action.overlap((ctx) => music.folderChoose({ ask: ask.ask, language }, ctx));
				if (done.kind !== "done") throw new Error(done.kind === "failed" ? done.error : "stopped");
				return done.value;
			}
			case "folder-back": {
				if (music === undefined) throw new Error(t("notInMusic"));
				const done = await action.overlap((ctx) => music.folderTakeBack({ id: ask.folder }, ctx));
				if (done.kind !== "done") throw new Error(done.kind === "failed" ? done.error : "stopped");
				return done.value;
			}
			case "desk": {
				// The frame's arguments are plain data; the method's own schema refuses what does not fit.
				const call = (
					ask.name === "songHead" || ask.name === "songHeadBack" ? tags?.[ask.name] : desk?.[ask.name]
				) as ((args: Record<string, unknown>, ctx: Context) => Promise<unknown>) | undefined;
				if (call === undefined) throw new Error(t("readOnly"));
				const done = await action.overlap((ctx) => call(ask.args, ctx));
				if (done.kind !== "done") throw new Error(done.kind === "failed" ? done.error : "stopped");
				return done.value;
			}
			case "desk-take": {
				// Either tick brings things to the Mac: a new tag comes this way as well.
				const take = (desk ?? tags)?.deskTake;
				if (take === undefined) throw new Error(t("readOnly"));
				for (let from = 0; from < ask.blob.size || from === 0; from += MUSIC_PIECE) {
					const at = ask.at + from;
					const base64 = await base64Of(ask.blob.slice(from, from + MUSIC_PIECE));
					const done = await action.overlap((ctx) => take({ id: ask.up, at, base64 }, ctx));
					if (done.kind !== "done") throw new Error(done.kind === "failed" ? done.error : "stopped");
				}
				return null;
			}
			case "cast": {
				if (desk === undefined) throw new Error(t("readOnly"));
				const base64 = await base64Of(ask.blob);
				const done = await action.overlap((ctx) => desk.castPiece({ base64 }, ctx));
				if (done.kind !== "done") throw new Error(done.kind === "failed" ? done.error : "stopped");
				return done.value;
			}
			case "awake":
				awake.current = ask.on;
				await stayAwake();
				return null;
			case "ask":
				if (!handOverRequest(ask.text, at))
					links.open({ kind: "workspace", workspace: at.workspace }, { kind: "app", app: CodingApp });
				return null;
		}
	});
	const heard = useEffectEvent((event: MessageEvent) => {
		if (event.source === null || event.source !== frame.current?.contentWindow) return;
		const ask = parseAsk(event.data);
		if (ask === undefined) {
			// The page waits for an answer to whatever it asked by number.
			const { channel, id } = (event.data ?? {}) as { channel?: unknown; id?: unknown };
			if (channel === CHANNEL && typeof id === "number")
				post({ kind: "answer", id, ok: false, error: "not a known request" });
			return;
		}
		if (ask.kind === "now") {
			setNowPlaying(ask.now, ask.recording);
			return;
		}
		if (ask.kind === "ready") {
			setReady(true);
			setLate(false);
			post({ kind: "project", ...project });
			return;
		}
		answer(ask).then(
			(value) => post({ kind: "answer", id: ask.id, ok: true, value: value ?? null }),
			(error: unknown) => post({ kind: "answer", id: ask.id, ok: false, error: errorText(error) }),
		);
	});
	useEffect(() => {
		const listen = (event: MessageEvent) => heard(event);
		window.addEventListener("message", listen);
		return () => window.removeEventListener("message", listen);
	}, []);
	useEffect(() => {
		const free = connectFrame((action) =>
			frame.current?.contentWindow?.postMessage({ channel: CHANNEL, kind: "do", action }, "*"),
		);
		return () => {
			free();
			setNowPlaying(undefined);
		};
	}, []);
	const push = useEffectEvent(() => post({ kind: "project", ...project }));
	// biome-ignore lint/correctness/useExhaustiveDependencies: each new project goes to the frame.
	useEffect(() => {
		if (ready) push();
	}, [ready, project]);

	// A page that never answers (its route refused, a browser too old) says so instead of staying blank.
	// biome-ignore lint/correctness/useExhaustiveDependencies: each load has its own wait.
	useEffect(() => {
		if (ready) return;
		const timer = setTimeout(() => {
			setLate(true);
			// Fetches the route itself, to tell a refused request from a broken page.
			fetch(STUDIO_PATH).then(
				async (answer) => {
					const body = await answer.text();
					reportError(
						"dj: the studio's frame did not start",
						new Error(
							`the route answers ${answer.status} with ${body.length} characters; frame loads: ${loads.current}`,
						),
					);
				},
				(error: unknown) => reportError("dj: the studio's route does not answer", error),
			);
		}, 25_000);
		return () => clearTimeout(timer);
	}, [ready, load]);

	// A busy Mac may load slowly: the frame keeps loading below the message.
	const path = t("page") === "ja" ? STUDIO_PATH : STUDIO_PATH_EN;
	return (
		<div className={styles.stage} data-dj-stage="" ref={box}>
			{late && !ready && (
				<Stack gap="small">
					<Text>{t("notStarted")}</Text>
					<Button
						onClick={() => {
							setLate(false);
							setLoad((n) => n + 1);
						}}
					>
						{t("retry")}
					</Button>
				</Stack>
			)}
			<iframe
				key={`${load} ${path}`}
				onLoad={() => {
					loads.current += 1;
				}}
				allow="autoplay *; fullscreen *"
				className={styles.frame}
				data-dj-studio=""
				ref={frame}
				referrerPolicy="no-referrer"
				// The page's own policy sandboxes it too (`frame.ts`).
				sandbox={SANDBOX}
				src={path}
				title={t("view")}
			/>
		</div>
	);
}
