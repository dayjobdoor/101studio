// The studio elsewhere in Pi: the title bar's player, commands in Cmd+K, requests passed to Pi's message box, a viewer for
// audio files, mentions, and the wording of tool calls.
import { Button, IconButton, Stack, Text } from "@earendil-works/elanor-react";
import { agentTool, collect, type FacetSelf, type JsonValue } from "@earendil-works/pi-roam/v1";
import {
	type Command,
	command,
	pageHold,
	plugin,
	useAction,
	useCommand,
	useComponent,
	useLinks,
	useMessages,
	useThings,
} from "@earendil-works/pi-roam/v1/web";
import type * as Chrome from "@earendil-works/pi-roam/v1/web/chrome";
import type { FileViewerProps } from "@earendil-works/pi-roam/v1/web/files";
import type { SourceProps } from "@earendil-works/pi-roam/v1/web/mentions";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { SPECS } from "../agents/tool-list.ts";
import { DID } from "../agents/tool-words.ts";
import { StudioKind } from "../contract.ts";
import { messages } from "../messages.ts";
import { ComposerParts, FileViewers, MentionTypes, StudioMention, ToolCards } from "../pi-names.ts";
import { djPlugin } from "../plugin.ts";
import { putFile } from "./browser-files.ts";
import { songFileId } from "./file-ids.ts";
import { NextIcon, PauseIcon, PlayIcon, StudioIcon } from "./icons.tsx";
import { registerMessageBox, sendToStudio, useStage } from "./stage.ts";
import styles from "./studio.module.css";
import { StudioStage } from "./studio-view.tsx";

const TitleBarItem: typeof Chrome.TitleBarItem = plugin("pi.chrome").component("title-bar-item");

const Toggle: Command = { id: djPlugin.id("toggle"), title: messages.message("cmdToggle"), icon: PlayIcon };
const Next: Command = { id: djPlugin.id("next"), title: messages.message("cmdNext"), icon: NextIcon };
const Stop: Command = { id: djPlugin.id("stop"), title: messages.message("cmdStop"), icon: PauseIcon };

/** The title bar's player, shown while the studio itself is not visible. */
function NowPlaying() {
	const { t } = useMessages(messages);
	const { at, now, place } = useStage();
	const links = useLinks();
	const Item = useComponent(TitleBarItem);
	useCommand(Toggle, at === undefined ? undefined : () => sendToStudio("toggle"));
	useCommand(Next, now?.next === true ? () => sendToStudio("next") : undefined);
	useCommand(Stop, now === undefined ? undefined : () => sendToStudio("stop"));
	if (Item === undefined || at === undefined || now === undefined || place !== undefined) return null;
	const title = now.by === "" ? now.title : `${now.title} · ${now.by}`;
	return (
		<Item id={djPlugin.id("now")}>
			<div className={styles.now} data-dj-now={now.on ? "on" : "paused"}>
				<IconButton
					aria-label={t(now.on ? "pause" : "play")}
					hierarchy="tertiary"
					onClick={() => sendToStudio("toggle")}
				>
					{now.on ? <PauseIcon /> : <PlayIcon />}
				</IconButton>
				{now.next && (
					<IconButton aria-label={t("next")} hierarchy="tertiary" onClick={() => sendToStudio("next")}>
						<NextIcon />
					</IconButton>
				)}
				<Button
					aria-label={t("nowPlaying", title)}
					hierarchy="tertiary"
					onClick={() => links.open({ kind: "thing", workspace: at.workspace, thing: at.thing })}
				>
					<span className={styles.title}>{title}</span>
				</Button>
			</div>
		</Item>
	);
}

/** An invisible part of every message box that inserts requests from the studio, prefixed with its mention. */
function Requests({ insert, focus }: ComposerButtonProps) {
	const take = useEffectEvent((text: string, at: { workspace: string; thing: string }) => {
		insert([
			{
				kind: "mention",
				id: crypto.randomUUID(),
				type: StudioMention.name,
				subject: { ...at },
				label: "101 Studio",
			},
			` ${text}`,
		]);
		focus();
	});
	useEffect(() => registerMessageBox(({ text, at }) => take(text, at)), []);
	return null;
}

/** Suggests the studio when a person types `@`. */
function Studios({ query, scope, report }: SourceProps<JsonValue>) {
	const list = useThings(scope.workspace);
	const rows = list.kind === "ready" ? list.rows : undefined;
	useEffect(() => {
		if (rows === undefined) {
			if (list.kind !== "loading") report({ query, items: [], done: true });
			return;
		}
		const words = query.toLowerCase();
		const items = rows
			.filter((row) => row.kind === StudioKind.name && row.name.toLowerCase().includes(words))
			.map((row) => ({
				key: row.thing,
				subject: { workspace: scope.workspace, thing: row.thing },
				label: row.name,
				score: row.name.toLowerCase().startsWith(words) ? 2 : 1,
			}));
		report({ query, items, done: true });
	}, [query, rows, list.kind, scope.workspace, report]);
	return null;
}

const SOUNDS = ["mp3", "m4a", "aac", "wav", "flac", "ogg", "oga", "opus"];

/** Shows an audio file with its waveform and a button that adds it to the studio's song list. */
function Sound({ file, onStatus }: FileViewerProps) {
	const { t } = useMessages(messages);
	const action = useAction();
	const [url, setUrl] = useState<string>();
	const [bytes, setBytes] = useState<Blob>();
	const [wave, setWave] = useState<{ readonly tops: Float32Array; readonly peak: number }>();
	const [added, setAdded] = useState(false);
	const player = useRef<HTMLAudioElement>(null);
	const canvas = useRef<HTMLCanvasElement>(null);
	const status = useEffectEvent(onStatus);
	const load = useEffectEvent(async (gone: () => boolean) => {
		const done = await action.overlap(
			async (ctx) => [await file.url("day", ctx), await file.url("once", ctx)] as const,
		);
		if (gone()) return;
		if (done.kind === "failed") return onStatus({ kind: "failed", text: done.error });
		setUrl(done.value[0]);
		onStatus({ kind: "shown" });
		// Decoding a very large file for its waveform would use too much memory.
		if (file.size > 120_000_000) return;
		const answer = await fetch(done.value[1]).catch(() => undefined);
		if (answer?.ok !== true || gone()) return;
		const blob = await answer.blob();
		if (gone()) return;
		setBytes(blob);
		const sound = await new OfflineAudioContext(1, 1, 22_050)
			.decodeAudioData(await blob.arrayBuffer())
			.catch(() => undefined);
		if (sound !== undefined && !gone()) setWave(waveformOf(sound));
	});
	useEffect(() => {
		let left = false;
		void load(() => left);
		return () => {
			left = true;
		};
	}, []);
	useEffect(() => {
		const [element, audio] = [canvas.current, player.current];
		if (element === null || audio === null || wave === undefined) return;
		let frame = 0;
		const draw = () => {
			const pen = element.getContext("2d");
			const { clientWidth: width, clientHeight: height } = element;
			const scale = devicePixelRatio;
			if (pen !== null && width > 0) {
				if (element.width !== width * scale)
					Object.assign(element, { width: width * scale, height: height * scale });
				pen.setTransform(scale, 0, 0, scale, 0, 0);
				pen.clearRect(0, 0, width, height);
				const at = audio.duration > 0 ? audio.currentTime / audio.duration : 0;
				pen.fillStyle = getComputedStyle(element).color;
				for (let x = 0; x < width; x += 3) {
					const top = Math.max(1, (wave.tops[Math.floor((x / width) * wave.tops.length)] ?? 0) * (height / 2 - 2));
					pen.globalAlpha = x / width < at ? 1 : 0.35;
					pen.fillRect(x, height / 2 - top, 2, top * 2);
				}
			}
			frame = requestAnimationFrame(draw);
		};
		draw();
		return () => cancelAnimationFrame(frame);
	}, [wave]);
	if (url === undefined) return null;
	const db = wave === undefined || wave.peak <= 0 ? undefined : (20 * Math.log10(wave.peak)).toFixed(1);
	return (
		<div className={styles.sound} data-dj-sound="">
			{wave !== undefined && (
				<canvas
					className={styles.wave}
					onPointerDown={(event) => {
						const audio = player.current;
						const { left, width } = event.currentTarget.getBoundingClientRect();
						if (audio !== null && audio.duration > 0)
							audio.currentTime = ((event.clientX - left) / width) * audio.duration;
					}}
					ref={canvas}
				/>
			)}
			{/* biome-ignore lint/a11y/useMediaCaption: a file on a machine has no captions to give. */}
			<audio
				aria-label={file.name}
				controls
				onError={() => status({ kind: "failed", text: t("mediaFailed") })}
				preload="metadata"
				ref={player}
				src={url}
			/>
			<Stack gap="small">
				<Button
					disabled={bytes === undefined || added}
					onClick={async () => {
						if (bytes === undefined) return;
						const type = bytes.type.startsWith("audio/") ? bytes.type : "audio/mpeg";
						// The id the page gives the same file: a song that is there already is not there twice.
						await putFile(
							{ id: songFileId(file.name, bytes.size), name: file.name, type, use: "library" },
							bytes,
						);
						sendToStudio("shelf");
						setAdded(true);
					}}
				>
					{t("toShelf")}
				</Button>
				{(added || wave !== undefined) && (
					<Text>{added ? t("inShelf") : db === undefined ? t("silent") : t("peak", db)}</Text>
				)}
			</Stack>
		</div>
	);
}

/** The peaks of a sound along its length (scaled to 0-1), and its overall peak. */
function waveformOf(sound: Pick<AudioBuffer, "length" | "getChannelData">): {
	tops: Float32Array;
	peak: number;
} {
	const samples = sound.getChannelData(0);
	const tops = new Float32Array(Math.min(800, samples.length));
	let peak = 0;
	for (let i = 0; i < tops.length; i++) {
		const end = Math.floor(((i + 1) * samples.length) / tops.length);
		let top = 0;
		for (let j = Math.floor((i * samples.length) / tops.length); j < end; j++)
			top = Math.max(top, Math.abs(samples[j] ?? 0));
		tops[i] = top;
		peak = Math.max(peak, top);
	}
	if (peak > 0) for (let i = 0; i < tops.length; i++) tops[i] = (tops[i] ?? 0) / peak;
	return { tops, peak };
}

export function contributeToPi(self: FacetSelf): void {
	pageHold(self, StudioStage);
	pageHold(self, NowPlaying);
	for (const one of [Toggle, Next, Stop]) command(self, one);
	collect(self, ComposerParts, [{ slot: "controls", part: djPlugin.id("requests"), component: Requests }]);
	collect(self, FileViewers, [
		{
			viewer: djPlugin.id("sound"),
			title: messages.message("viewerSound"),
			extensions: SOUNDS,
			holds: "bytes",
			component: Sound,
		},
	]);
	collect(self, MentionTypes, [
		{
			type: StudioMention,
			page: {
				title: messages.message("kindTitle"),
				icon: StudioIcon,
				source: Studios,
				open: (subject) => ({ kind: "target", target: { kind: "thing", ...(subject as Named) } }),
			},
			group: "things",
		},
	]);
	collect(
		self,
		ToolCards,
		SPECS.filter(({ name }) => name !== "requests").map(({ name: tool }) => ({
			tool: agentTool(StudioKind.name, tool.replaceAll("_", "-")),
			card: {
				describe: () => ({ kind: "tool", verb: DID[tool] ?? messages.message("didStudio") }),
				summary: (count, place) => ({ message: messages.message("didStudioTimes", count, place), count }),
			},
		})),
	);
}
type Named = Pick<
	Extract<Parameters<ReturnType<typeof useLinks>["open"]>[0], { kind: "thing" }>,
	"workspace" | "thing"
>;
