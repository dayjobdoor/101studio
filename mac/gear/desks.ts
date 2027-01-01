// The mixers inside audio interfaces, in one shape: what the Mac's sound system lets any device do (`mac`), and the mixer
// programs of makers that can be spoken to. RME's TotalMix FX has a line of its own (`totalmix.ts`).
//
// Every desk answers `sync`, which the page asks about ten times a second while it shows one. The desk opens its line at
// the first question and closes it when nobody asked for a while. It never writes on its own: only what `sends` say.

/** What a control does. The page has a name, a place and a colour for each; `other` shows `name` as the maker has it. */
export type ControlWhat =
	/** How loud: in dB, `low` is silence. On a strip of `mixes` it is the level into the mix that is chosen. */
	| "level"
	/** The preamp's gain, in dB. */
	| "gain"
	/** -1 left to 1 right. */
	| "pan"
	| "mute"
	| "solo"
	/** 48 V. Always `locked`: it is shown, and switched on the device. */
	| "phantom"
	| "pad"
	| "phase"
	| "lowcut"
	/** Instrument or line. */
	| "hiz"
	/** Focusrite's Air, SSL's 4K: the maker's `name` goes along. */
	| "colour"
	| "dim"
	| "mono"
	| "talkback"
	| "source"
	| "clock"
	| "rate"
	| "other";
export type Control = {
	/** Unlike any other of the desk, and the same as long as the device is there. */
	readonly id: string;
	readonly what: ControlWhat;
	readonly name: string;
	/** A slider between `low` and `high` (both included), a switch (0 or 1), or one of `choices` (its place in them). */
	readonly kind: "slider" | "switch" | "choice";
	readonly low: number;
	readonly high: number;
	readonly choices: readonly string[];
	/** Shown, not to be changed from here. */
	readonly locked: boolean;
};
export type Strip = {
	readonly id: string;
	readonly side: "input" | "playback" | "output" | "device";
	readonly name: string;
	readonly controls: readonly Control[];
	/** The value that carries its meter, in dB (0 is full), or "". */
	readonly meter: string;
};
export type DeskName = "mac" | "ua" | "motu" | "focusrite";
export type DeskAsk = {
	/** `mac`: the device's id. `motu`: the address of one in the network, or "" for one on this Mac. Others: "". */
	readonly device: string;
	/** Which of `mixes` the levels of inputs and playbacks are of; "" for the first. */
	readonly mix: string;
	readonly sends: readonly { readonly id: string; readonly value: number }[];
	/** The `version` of the last answer, 0 at first: only what is newer is told. */
	readonly since: number;
};
export type DeskNow = {
	/**
	 * `missing`: the maker's program does not run or the device is not there. `asking`: the person has to allow the studio in
	 * the maker's program. `failed`: `words` say why, as the system does.
	 */
	readonly status: "waiting" | "missing" | "asking" | "on" | "failed";
	readonly words: string;
	/** The device as its maker calls it. */
	readonly name: string;
	readonly version: number;
	/** All strips, when they changed since `since`: at the start, with another mix, when the device was changed. */
	readonly strips?: readonly Strip[];
	readonly mixes: readonly { readonly id: string; readonly name: string }[];
	readonly mix: string;
	/** Controls and meters that changed since `since`. */
	readonly values: readonly { readonly id: string; readonly value: number }[];
};
export interface Desk {
	sync(ask: DeskAsk): Promise<DeskNow>;
	close(): void;
}

/** The most a desk answers. */
export const MOST_STRIPS = 160;
export const MOST_CONTROLS = 24;
