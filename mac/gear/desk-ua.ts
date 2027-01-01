// The mixer of Universal Audio's Apollo interfaces, through the "UA Mixer Engine" that runs on this Mac beside the UAD
// software (Console need not be open). It speaks JSON over TCP on 127.0.0.1:4710, each message ended by a zero byte.
//
// Universal Audio does not document it. What is known here is from uad-console-mcp (docs/PROTOCOL.md and a tree captured
// from an Apollo x8 Gen 2, UAD 11.7.1; MIT, Copyright (c) 2026 Phil Woolley). The engine obeys any `set`, even one
// on what it calls read-only: what may be written is decided here (`WRITABLE`), and 48 V is not among it.
//
// Nothing goes by its number: which strips, sends and outputs there are, and what each is, the engine's tree says.
import { Board, type Ended, type Line, LocalSocket, lineDesk, type Mix, named, reason } from "./desk-line.ts";
import type { Control, ControlWhat, Desk, DeskNow, Strip } from "./desks.ts";

const PORT = 4710;
/** The largest message: a strip lists all presets there are. */
const MESSAGE_MOST = 8 * 1024 * 1024;
const AT_ONCE = 16;
/** Without the answer to a question for this long, the engine is gone. */
const PATIENCE = 5_000;
const DEVICES_MOST = 8;
const CHILDREN_MOST = 128;

const WRITABLE =
	/^\/(?:SampleRate|ClockSource|devices\/\d+\/(?:inputs\/\d+\/(?:FaderLevel|Mute|Solo|Pan2?|preamps\/\d+\/(?:Gain|Pad|Phase|LowCut)|sends\/\d+\/(?:Gain|Pan|Bypass))|auxs\/\d+\/(?:FaderLevel|Mute|MixToMono)|outputs\/\d+\/(?:CRMonitorLevel|Mute|DimOn|MixToMono|MixInSource)))$/;

type Raw = string | number | boolean;
/** What the engine says of a property besides its value. */
type About = {
	readonly low: number;
	readonly high: number;
	readonly usual: number;
	readonly choices: readonly { readonly raw: Raw; readonly name: string }[];
	readonly isLocked: boolean;
};
type Node = { readonly at: string; readonly children: readonly string[] };

const WATCHED = {
	root: ["SampleRate", "ClockSource"],
	device: ["DeviceName", "DeviceTypeID", "DeviceOnline", "MultiUnitOrder", "CueBusCount"],
	inputs: [
		"Name",
		"StereoName",
		"Stereo",
		"IOType",
		"Active",
		"ChannelHidden",
		"EnabledByUser",
		"FaderLevel",
		"Mute",
		"Solo",
		"Pan",
		"Pan2",
	],
	auxs: ["Name", "Active", "EnabledByUser", "FaderLevel", "Mute", "MixToMono"],
	outputs: ["Name", "IOType", "Active", "Stereo", "CRMonitorLevel", "Mute", "DimOn", "MixToMono", "MixInSource"],
	preamp: ["Gain", "48V", "Pad", "Phase", "LowCut", "HiZ"],
	send: ["ID", "Name", "Gain", "Pan", "Bypass"],
	meter: ["MeterLevel"],
} as const;

const isRecord = (one: unknown): one is Record<string, unknown> =>
	typeof one === "object" && one !== null && !Array.isArray(one);
const isRaw = (one: unknown): one is Raw => ["string", "number", "boolean"].includes(typeof one);
const number = (one: unknown, otherwise: number): number =>
	typeof one === "number" && Number.isFinite(one) ? one : otherwise;
/** Children that are numbers, in their order: nothing else is asked for. */
const numbered = (node: Node | undefined): string[] =>
	(node?.children ?? [])
		.filter((name) => /^\d{1,4}$/.test(name))
		.sort((a, b) => Number(a) - Number(b))
		.slice(0, CHILDREN_MOST)
		.map((name) => `${node?.at}/${name}`);

class UaLine implements Line {
	status: DeskNow["status"] = "waiting";
	words = "";
	over = false;
	readonly board = new Board<Raw>();
	readonly #socket: LocalSocket;
	readonly #about = new Map<string, About>();
	readonly #tree = new Map<string, Node>();
	#pieces: Buffer[] = [];
	#size = 0;
	/** Questions sent, by path, with when. The engine answers with the path and nothing else to tell them by. */
	readonly #asked = new Map<string, { at: number; done: (node: Node | undefined) => void }>();
	readonly #waiting: { path: string; keep: readonly string[]; done: (node: Node | undefined) => void }[] = [];
	readonly #keep = new Map<string, readonly string[]>();
	readonly #timer: NodeJS.Timeout;

	constructor(port: number) {
		this.#socket = new LocalSocket(port, {
			open: () => void this.#walk(),
			data: (bytes) => this.#data(bytes),
			ended: (why) => this.#end(why),
		});
		this.#timer = setInterval(() => this.#watch(), 1_000);
		this.#timer.unref();
	}
	get name(): string {
		return this.#devices()
			.map((at) => named(this.board.peek(`${at}/DeviceName`)))
			.join(" + ");
	}

	#end({ status, words }: Ended): void {
		this.status = status;
		this.words = words;
		this.close();
	}
	close(): void {
		if (this.over) return;
		this.over = true;
		clearInterval(this.#timer);
		this.#socket.close();
		this.#pieces = [];
		const open = [...this.#asked.values(), ...this.#waiting.splice(0)];
		this.#asked.clear();
		for (const { done } of open) done(undefined);
	}

	// MARK: messages

	#data(bytes: Buffer): void {
		let from = 0;
		for (let end = bytes.indexOf(0); end >= 0; end = bytes.indexOf(0, from)) {
			const message = Buffer.concat([...this.#pieces, bytes.subarray(from, end)]);
			this.#pieces = [];
			this.#size = 0;
			from = end + 1;
			this.#hear(message);
			if (this.over) return;
		}
		const rest = bytes.subarray(from);
		if (rest.length === 0) return;
		this.#size += rest.length;
		if (this.#size > MESSAGE_MOST) throw new Error("the UA Mixer Engine sent a message without an end");
		this.#pieces.push(rest);
	}

	#hear(message: Buffer): void {
		let said: unknown;
		try {
			said = JSON.parse(message.toString("utf8"));
		} catch {
			return;
		}
		if (!isRecord(said) || typeof said.path !== "string") return;
		const { path, data } = said;
		if (path.endsWith("/value")) {
			const place = path.slice(0, -"/value".length);
			// Only what was asked for: other programs' questions are answered on their own lines.
			if (!this.#about.has(place) || !isRaw(data)) return;
			const was = this.board.peek(place);
			this.board.hear(place, data);
			// From microphone to line and back, what the preamp lets be set is another.
			if (place.endsWith("/IOType") && was !== data)
				for (const preamp of this.#below(place.replace(/IOType$/, "preamps")))
					void this.#get(preamp, WATCHED.preamp);
			return;
		}
		const asked = this.#asked.get(path);
		if (asked === undefined) return;
		this.#asked.delete(path);
		asked.done(isRecord(data) ? this.#read(path, data) : undefined);
		this.#ask();
	}

	#read(path: string, { properties, children }: Record<string, unknown>): Node {
		const at = path === "/" ? "" : path;
		for (const name of this.#keep.get(path) ?? []) {
			const one = isRecord(properties) ? properties[name] : undefined;
			if (!isRecord(one)) continue;
			const place = `${at}/${name}`;
			const was = this.#about.get(place);
			const now = about(one);
			this.#about.set(place, now);
			if (isRaw(one.value)) this.board.hear(place, one.value);
			if (was === undefined) this.#socket.send(`subscribe ${place}\0`);
			else if (was.isLocked !== now.isLocked) this.board.revision++;
		}
		const names = isRecord(children) ? Object.keys(children) : Array.isArray(children) ? children.map(String) : [];
		return { at, children: names };
	}

	/** Asks for a node, and follows its properties `keep` from then on. */
	#get(path: string, keep: readonly string[] = []): Promise<Node | undefined> {
		if (this.over) return Promise.resolve(undefined);
		return new Promise((done) => {
			this.#waiting.push({ path, keep, done });
			this.#ask();
		});
	}
	#ask(): void {
		while (this.#asked.size < AT_ONCE) {
			const next = this.#waiting.shift();
			if (next === undefined || this.over) return;
			const same = this.#asked.get(next.path);
			if (same !== undefined) {
				this.#asked.set(next.path, {
					at: same.at,
					done: (node) => {
						same.done(node);
						next.done(node);
					},
				});
				continue;
			}
			this.#keep.set(next.path, next.keep);
			this.#asked.set(next.path, { at: Date.now(), done: next.done });
			this.#socket.send(`get ${next.path}\0`);
		}
	}

	// MARK: the tree

	async #walk(): Promise<void> {
		try {
			await this.#get("/", WATCHED.root);
			const devices = numbered(await this.#get("/devices")).slice(0, DEVICES_MOST);
			this.#keepTree("/devices", devices);
			await Promise.all(devices.map((at) => this.#walkDevice(at)));
			if (this.over) return;
			if (this.#devices().length === 0) this.#end({ status: "missing", words: "" });
			else this.status = "on";
		} catch (error) {
			this.#end({ status: "failed", words: reason(error) });
		}
	}
	async #walkDevice(at: string): Promise<void> {
		await this.#get(at, WATCHED.device);
		for (const kind of ["inputs", "auxs", "outputs"] as const) {
			const strips = numbered(await this.#get(`${at}/${kind}`));
			this.#keepTree(`${at}/${kind}`, strips);
			await Promise.all(strips.map((strip) => this.#walkStrip(strip, kind)));
		}
	}
	async #walkStrip(at: string, kind: "inputs" | "auxs" | "outputs"): Promise<void> {
		const strip = await this.#get(at, WATCHED[kind]);
		const below = async (name: string, keep: readonly string[], most: number): Promise<void> => {
			if (!strip?.children.includes(name)) return;
			const all = numbered(await this.#get(`${at}/${name}`)).slice(0, most);
			this.#keepTree(`${at}/${name}`, all);
			await Promise.all(all.map((one) => this.#get(one, keep)));
		};
		await Promise.all([
			below("preamps", WATCHED.preamp, 1),
			below("sends", kind === "inputs" ? WATCHED.send : [], kind === "inputs" ? 16 : 0),
			// The left and the right side.
			below("meters", WATCHED.meter, 2),
		]);
	}
	#keepTree(at: string, children: readonly string[]): void {
		this.#tree.set(at, { at, children });
	}
	#below(at: string): readonly string[] {
		return this.#tree.get(at)?.children ?? [];
	}

	#looked = Date.now();
	/** Whether the engine still answers, and has the devices it had: another one means a walk from the start. */
	#watch(): void {
		const now = Date.now();
		if ([...this.#asked.values()].some(({ at }) => now - at > PATIENCE)) this.#end({ status: "waiting", words: "" });
		else if (this.status === "on" && now - this.#looked > PATIENCE) {
			this.#looked = now;
			void this.#get("/devices").then((node) => {
				if (node !== undefined && numbered(node).join() !== this.#below("/devices").join())
					this.#end({ status: "waiting", words: "" });
			});
		}
	}

	// MARK: the mixer

	/** The units that are there, in the order they are chained. */
	#devices(): string[] {
		const order = (at: string) => number(this.board.look(`${at}/MultiUnitOrder`), 0);
		return this.#below("/devices")
			.filter((at) => this.board.look(`${at}/DeviceOnline`) !== false)
			.sort((a, b) => order(a) - order(b));
	}
	/** Whether a cue mix is one this rig has: the sends to those it has not are in the tree too. */
	#hasMix(id: unknown): id is string {
		const cue = /^cue(\d)$/.exec(String(id));
		if (cue === null) return typeof id === "string" && /^aux\d$/.test(id);
		const counts = this.#devices().map((at) => number(this.board.look(`${at}/CueBusCount`), 0));
		return Number(cue[1]) <= Math.max(0, ...counts);
	}
	mixes(): Mix[] {
		const mixes = new Map<string, string>();
		for (const strip of this.#devices().flatMap((at) => this.#below(`${at}/inputs`)))
			for (const send of this.#below(`${strip}/sends`)) {
				const id = this.board.look(`${send}/ID`);
				if (this.#hasMix(id) && !mixes.has(id)) mixes.set(id, named(this.board.look(`${send}/Name`)) || id);
			}
		return [{ id: "", name: "MONITOR" }, ...[...mixes].map(([id, name]) => ({ id, name }))];
	}

	#one(
		at: string,
		property: string,
		what: ControlWhat,
		kind: Control["kind"],
		more: { name?: string; low?: number; isLocked?: boolean } = {},
	): Control[] {
		const place = `${at}/${property}`;
		const about = this.#about.get(place);
		if (about === undefined) return [];
		const choices = about.choices.filter(
			({ raw }) => property !== "MixInSource" || raw === "mon" || !/^cue\d$/.test(String(raw)) || this.#hasMix(raw),
		);
		const control = this.board.control({
			id: place,
			what,
			kind,
			name: more.name ?? "",
			low: kind === "slider" ? (more.low ?? about.low) : 0,
			high: kind === "slider" ? about.high : kind === "switch" ? 1 : choices.length - 1,
			choices: kind === "choice" ? choices.map(({ name }) => name) : [],
			locked: about.isLocked || more.isLocked === true || !WRITABLE.test(place),
			at: [place],
			read: (raw) => {
				if (kind === "switch") return typeof raw === "boolean" ? Number(raw) : undefined;
				if (kind === "slider") return typeof raw === "number" ? raw : undefined;
				const index = choices.findIndex((choice) => choice.raw === raw);
				return index < 0 ? undefined : index;
			},
			form: (value) => (kind === "switch" ? value === 1 : kind === "slider" ? value : (choices[value]?.raw ?? "")),
		});
		return control === undefined ? [] : [control];
	}
	#meter(at: string): string {
		const [left, right] = this.#below(`${at}/meters`).map((meter) => `${meter}/MeterLevel`);
		const isStereo = this.board.look(`${at}/Stereo`) !== false;
		const places = [left, isStereo ? right : undefined].filter((one) => one !== undefined);
		return this.board.meter(`${at}/meters`, places, (raw) => number(raw, -144));
	}

	strips(mix: string): Strip[] {
		const { board } = this;
		const devices = this.#devices();
		const is = (place: string, otherwise: boolean) => (board.look(place) ?? otherwise) === true;
		const strips: Strip[] = [
			{
				id: "device",
				side: "device",
				name: this.name,
				controls: [
					...this.#one("", "SampleRate", "rate", "choice"),
					...this.#one("", "ClockSource", "clock", "choice"),
				],
				meter: "",
			},
		];
		for (const at of devices.flatMap((device) => this.#below(`${device}/inputs`))) {
			// The right side of a linked pair is not active: its strip is the left one's.
			if (!is(`${at}/Active`, true) || !is(`${at}/EnabledByUser`, true) || is(`${at}/ChannelHidden`, false))
				continue;
			const isStereo = is(`${at}/Stereo`, false);
			const send =
				mix === "" ? undefined : this.#below(`${at}/sends`).find((one) => board.look(`${one}/ID`) === mix);
			if (mix !== "" && send === undefined) continue;
			const [preamp] = this.#below(`${at}/preamps`);
			strips.push({
				id: at,
				side: board.look(`${at}/IOType`) === "Virtual" ? "playback" : "input",
				name: (isStereo && named(board.look(`${at}/StereoName`))) || named(board.look(`${at}/Name`)),
				controls: [
					...(send === undefined
						? [
								...this.#one(at, "FaderLevel", "level", "slider"),
								...this.#one(at, "Pan", "pan", "slider", isStereo ? { name: "Pan L" } : {}),
								...(isStereo ? this.#one(at, "Pan2", "pan", "slider", { name: "Pan R" }) : []),
								...this.#one(at, "Mute", "mute", "switch"),
							]
						: [
								...this.#one(send, "Gain", "level", "slider"),
								...this.#one(send, "Pan", "pan", "slider"),
								...this.#one(send, "Bypass", "mute", "switch", { name: "Bypass" }),
							]),
					...this.#one(at, "Solo", "solo", "switch"),
					...(preamp === undefined ? [] : this.#preamp(preamp)),
				],
				meter: this.#meter(at),
			});
		}
		for (const at of devices.flatMap((device) => this.#below(`${device}/auxs`)))
			if (is(`${at}/Active`, true) && is(`${at}/EnabledByUser`, true))
				strips.push({
					id: at,
					side: "output",
					name: named(board.look(`${at}/Name`)),
					controls: [
						...this.#one(at, "FaderLevel", "level", "slider"),
						...this.#one(at, "Mute", "mute", "switch"),
						...this.#one(at, "MixToMono", "mono", "switch"),
					],
					meter: this.#meter(at),
				});
		for (const at of devices.flatMap((device) => this.#below(`${device}/outputs`))) {
			// The monitor and headphone outputs call themselves inactive, though they play.
			const isMonitor = this.#about.has(`${at}/CRMonitorLevel`);
			if (!isMonitor && board.look(`${at}/IOType`) !== "Headphone" && !is(`${at}/Active`, true)) continue;
			const controls = [
				...(isMonitor
					? [
							...this.#one(at, "CRMonitorLevel", "level", "slider"),
							...this.#one(at, "Mute", "mute", "switch"),
							...this.#one(at, "DimOn", "dim", "switch"),
						]
					: []),
				...this.#one(at, "MixToMono", "mono", "switch"),
				...this.#one(at, "MixInSource", "source", "choice"),
			];
			// The others only have a meter.
			if (controls.length > 0)
				strips.push({
					id: at,
					side: "output",
					name: named(board.look(`${at}/Name`)),
					controls,
					meter: this.#meter(at),
				});
		}
		return devices.length > 1 ? this.#told(strips) : strips;
	}
	#preamp(at: string): Control[] {
		// The tree has the gain go down to -144; an Apollo's own starts at what the tree calls its default.
		const gain = this.#about.get(`${at}/Gain`);
		const low = gain === undefined ? 0 : gain.low <= -100 && gain.usual > gain.low ? gain.usual : gain.low;
		return [
			...this.#one(at, "Gain", "gain", "slider", { low }),
			...this.#one(at, "48V", "phantom", "switch", { isLocked: true }),
			...this.#one(at, "Pad", "pad", "switch"),
			...this.#one(at, "Phase", "phase", "switch"),
			...this.#one(at, "LowCut", "lowcut", "switch"),
			// Follows what is plugged in: whether it may be set is not known.
			...this.#one(at, "HiZ", "hiz", "switch", { isLocked: true }),
		];
	}
	/** Several units have strips of the same name: the later ones say which unit they are of. */
	#told(strips: readonly Strip[]): Strip[] {
		const units = this.#devices();
		return strips.map((strip) => {
			const unit = units.findIndex((at) => strip.id.startsWith(`${at}/`));
			return unit > 0 ? { ...strip, name: `${strip.name} #${unit + 1}` } : strip;
		});
	}

	write(id: string, value: number): void {
		for (const { place, raw } of this.board.writes(id, value))
			if (WRITABLE.test(place)) this.#socket.send(`set ${place}/value ${JSON.stringify(raw)}\0`);
	}
}

function about(one: Record<string, unknown>): About {
	const low = number(one.min, 0);
	const choices = (Array.isArray(one.values) ? one.values.slice(0, 64) : []).flatMap((choice: unknown) => {
		if (isRaw(choice)) return [{ raw: choice, name: named(String(choice)) }];
		if (!isRecord(choice) || !isRaw(choice.value) || (choice.enabled === false && choice.value !== one.value))
			return [];
		return [{ raw: choice.value, name: named(String(isRaw(choice.string) ? choice.string : choice.value)) }];
	});
	return {
		low,
		high: Math.max(low, number(one.max, 0)),
		usual: number(one.default, low),
		choices,
		isLocked: one.readonly === true || one.enabled === false,
	};
}

export const uaDesk = ({ port = PORT, again, idle }: { port?: number; again?: number; idle?: number } = {}): Desk =>
	lineDesk(() => new UaLine(port), { again, idle });
