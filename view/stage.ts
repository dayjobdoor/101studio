// Tracks where the studio's single frame is shown. The frame lives in a page hold instead of the studio's view, so the music
// goes on when the view unmounts. A view only provides the place that the frame is laid over.
import type { IdOf, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useSyncExternalStore } from "react";
import type { StudioKind } from "../contract.ts";
import type { Do, Now } from "./bridge.ts";

export type StudioAt = { readonly workspace: WorkspaceId; readonly thing: IdOf<typeof StudioKind> };
export type Stage = {
	/** The studio shown in the frame; undefined before one is opened and after an idle one is closed. */
	readonly at: StudioAt | undefined;
	/** The element the frame covers: that of the view opened last. Undefined while no view is open. */
	readonly place: HTMLElement | undefined;
	readonly now: Now | undefined;
	/** The page records or makes something that is nowhere else until it is done. */
	readonly isBusy: boolean;
};
let stage: Stage = { at: undefined, place: undefined, now: undefined, isBusy: false };
const places: { readonly element: HTMLElement; readonly at: StudioAt }[] = [];
const watchers = new Set<() => void>();
let bored: ReturnType<typeof setTimeout> | undefined;
/** How long an invisible, silent studio is kept before it is closed. */
const PATIENCE = 120_000;

function set(next: Partial<Stage>): void {
	stage = { ...stage, ...next };
	const idle = stage.at !== undefined && stage.place === undefined && stage.now?.on !== true && !stage.isBusy;
	if (!idle) {
		clearTimeout(bored);
		bored = undefined;
	} else
		bored ??= setTimeout(() => {
			bored = undefined;
			set({ at: undefined, now: undefined, isBusy: false });
		}, PATIENCE);
	for (const watcher of watchers) watcher();
}
const watch = (watcher: () => void) => {
	watchers.add(watcher);
	return () => void watchers.delete(watcher);
};
export const currentStage = (): Stage => stage;
export const useStage = (): Stage => useSyncExternalStore(watch, currentStage);

const settle = () => {
	const last = places.at(-1);
	set({ place: last?.element, ...(last === undefined ? {} : { at: last.at }) });
};
/** Registers a view's element for the frame, which moves to the newest one. Returns the function to release it. */
export function claimPlace(element: HTMLElement, at: StudioAt): () => void {
	places.push({ element, at });
	settle();
	return () => {
		places.splice(
			places.findIndex((one) => one.element === element),
			1,
		);
		settle();
	};
}
/** Moves the frame to an element registered earlier. */
export function moveStudioTo(element: HTMLElement): void {
	const index = places.findIndex((one) => one.element === element);
	const [one] = index < 0 ? [] : places.splice(index, 1);
	if (one !== undefined) places.push(one);
	settle();
}
export const setNowPlaying = (now: Now | undefined, isBusy = false): void => set({ now, isBusy });

let hand: ((action: Do) => void) | undefined;
/** Registers how to send commands to the frame while it is mounted. */
export function connectFrame(next: (action: Do) => void): () => void {
	hand = next;
	return () => {
		if (hand === next) hand = undefined;
	};
}
export const sendToStudio = (action: Do): void => hand?.(action);

// A request written in the studio goes to the visible message box, or to the next one that opens.
type Request = { readonly text: string; readonly at: StudioAt; readonly until: number };
const boxes: ((request: Request) => void)[] = [];
let waiting: Request | undefined;
/** Passes `text` to the visible message box. Returns false when there is none; the next one to open takes it then. */
export function handOverRequest(text: string, at: StudioAt): boolean {
	const request = { text, at, until: Date.now() + 20_000 };
	const box = boxes.at(-1);
	if (box === undefined) waiting = request;
	else box(request);
	return box !== undefined;
}
export function registerMessageBox(take: (request: Request) => void): () => void {
	boxes.push(take);
	const due = waiting;
	waiting = undefined;
	if (due !== undefined && due.until > Date.now()) take(due);
	return () => void boxes.splice(boxes.indexOf(take), 1);
}
