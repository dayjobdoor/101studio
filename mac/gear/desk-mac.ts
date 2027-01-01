// What a device's own driver lets any program set, on every Mac and for every maker: levels, mutes, preamps, direct
// monitoring, clocks. `gear.swift` reads it from CoreAudio; the device tells its changes, also those made on it by hand.
import type { Control, Desk, DeskNow, Strip } from "./desks.ts";
import { MOST_CONTROLS, MOST_STRIPS } from "./desks.ts";
import { type Gear, gear } from "./gear.ts";

/** A minute without a question, and the device is no longer listened to. */
const IDLE = 60_000;
const SIDES = ["device", "input", "playback", "output"];

type Row = Omit<Strip, "meter">;
type Told = {
	strips: Row[];
	values: Map<string, { value: number; version: number }>;
	version: number;
	changed: number;
};

const text = (value: unknown) => (typeof value === "string" ? value.slice(0, 80) : "");
/** The strips as the program says them; a control that would say nothing to a person is left out. */
function stripsOf(told: unknown): Row[] {
	return (Array.isArray(told) ? told : []).slice(0, MOST_STRIPS).flatMap((strip: Record<string, unknown>) => {
		const side = text(strip.side) as Strip["side"];
		const controls = (Array.isArray(strip.controls) ? strip.controls : [])
			.filter((one: Control) => one.what !== "other" || text(one.name).trim() !== "")
			.slice(0, MOST_CONTROLS)
			.map((one: Control) => ({
				id: text(one.id),
				what: one.what,
				name: text(one.name),
				kind: one.kind,
				low: Number(one.low),
				high: Number(one.high),
				choices: one.choices.map(text),
				locked: one.locked === true,
			}));
		return SIDES.includes(side) && controls.length > 0
			? [{ id: text(strip.id), side, name: text(strip.name), controls }]
			: [];
	});
}

export function macDesk(from: () => Gear = gear): Desk {
	let shown = "";
	let listened: Gear | undefined;
	let idle: NodeJS.Timeout | undefined;
	let told: Told = { strips: [], values: new Map(), version: 0, changed: 0 };
	let known = false;

	const hear = (said: Record<string, unknown>) => {
		if (said.id !== shown) return;
		told.version++;
		if (said.t === "mixer") {
			known = true;
			told.strips = stripsOf(said.strips);
			told.changed = told.version;
			told.values.clear();
		}
		for (const [id, value] of Object.entries((said.values ?? {}) as Record<string, unknown>))
			if (typeof value === "number" && told.values.size < MOST_STRIPS * MOST_CONTROLS)
				told.values.set(id, { value, version: told.version });
	};
	const close = () => {
		clearTimeout(idle);
		try {
			if (shown) listened?.order([{ do: "mixer", id: "" }]);
		} catch {}
		listened?.listen(undefined);
		[shown, listened, known] = ["", undefined, false];
		// Counting goes on: a page that asks again must not take new values for old ones.
		told = { strips: [], values: new Map(), version: told.version + 1, changed: told.version + 1 };
	};

	return {
		async sync({ device, sends, since }): Promise<DeskNow> {
			const line = from();
			const found = line.device(device);
			const answer = (status: DeskNow["status"], changes: Partial<DeskNow> = {}): DeskNow => ({
				status,
				words: "",
				name: found?.name ?? "",
				version: told.version,
				mixes: [],
				mix: "",
				values: [],
				...changes,
			});
			if (!line.runs) {
				if (shown) close();
				return answer("waiting");
			}
			if (found === undefined) return answer("missing");
			if (shown !== device || listened !== line) {
				close();
				[shown, listened] = [device, line];
				line.listen(hear);
				line.order([{ do: "mixer", id: device }]);
			}
			clearTimeout(idle);
			idle = setTimeout(close, IDLE);
			idle.unref();
			const free = new Map(
				told.strips.flatMap(({ controls }) => controls.filter(({ locked }) => !locked)).map((one) => [one.id, one]),
			);
			for (const { id, value } of sends) {
				const control = free.get(id);
				if (control !== undefined && told.values.has(id) && Number.isFinite(value))
					line.order([
						{ do: "set", id: device, control: id, value: Math.min(control.high, Math.max(control.low, value)) },
					]);
			}
			if (!known) return answer("waiting");
			return answer("on", {
				...(told.changed > since || since > told.version
					? { strips: told.strips.map((strip) => ({ ...strip, meter: "" })) }
					: {}),
				values: [...told.values].flatMap(([id, one]) =>
					one.version > since || since > told.version ? [{ id, value: one.value }] : [],
				),
			});
		},
		close,
	};
}
