// The line to the controllers: fetches what is played on them, runs the actions they are mapped to, and lights their lamps.
//
// `gearmap:<port name>` {"status:number": [action, deck]} what a person taught for a controller, before its built-in map

const gearLine = {
	state: 0,
	now: null,
	looked: Date.now(),
	fails: 0,
	learning: null,
	turning: null, // While a platter's turn is measured: { steps }
	last: null, // The last message, for the panel: { name, key, value, at }
};
const controllers = new Map();
const MIDI_LAG_LIMIT = 0.25;

addEventListener("pointerdown", () => (gearLine.looked = Date.now()), true);
addEventListener("keydown", () => (gearLine.looked = Date.now()), true);

const taughtMap = (name) => project["gearmap:" + name] || {};

function readControllers(now) {
	const before = gearLine.now;
	gearLine.now = now;
	const here = new Map(now.inputs.map((port) => [port.id, port.name]));
	for (const [id, controller] of controllers)
		if (here.get(id) !== controller.name) {
			controllers.delete(id);
			showToast(`${controller.name} が外れました。`);
		}
	for (const { id, name } of now.inputs) {
		if (controllers.has(id)) continue;
		const model = ddjModel(name);
		const out = now.outputs.find((port) => port.name === name)?.id;
		controllers.set(id, {
			id,
			name,
			out,
			model,
			map: model ? ddjMap(model, project["gearjog:" + name]) : new Map(),
			coarse: new Map(),
			lit: new Map(),
		});
		if (model?.hello && out) sendMidi([{ do: "send", id: out, bytes: model.hello }]);
		showToast(model ? `${name} をつなぎました。そのまま使えます。` : `${name} をつなぎました。`);
	}
	noteInterfaces(before, now);
	applyKeptRouting();
	applyRecords();
	drawGearPanel();
}

const sendMidi = (orders) => callMac("gearDo", { orders }).catch(() => {});

// Splits a packet into messages.
function* midiMessages(bytes) {
	for (let i = 0; i < bytes.length; ) {
		const status = bytes[i];
		if (status === 0xf0) {
			const end = bytes.indexOf(0xf7, i);
			i = end < 0 ? bytes.length : end + 1;
		} else if (status < 0x80 || status > 0xef) i++;
		else {
			const length = status >= 0xc0 && status < 0xe0 ? 2 : 3;
			if (i + length <= bytes.length) yield [status, bytes[i + 1], bytes[i + 2] ?? 0];
			i += length;
		}
	}
}

// Steps of an endless knob or a platter: counted from 64, or as a small number below zero.
const turnedSteps = (value) => (value > 40 && value < 88 ? value - 64 : value < 64 ? value : value - 128);

function runGearAction([action, deckId, options], value) {
	const { kind, deck, run } = GEAR_ACTIONS[action] ?? {};
	if (!run) return;
	run(kind === "turn" ? turnedSteps(value) : value, deck ? deckById(deckId) : null, options);
}

// Models differ in how many steps a turn of the platter has: one turn by hand tells.
function measureTurn(controller, action, value) {
	const { turning } = gearLine;
	if (action === "jog" || action === "rim") turning.steps += Math.abs(turnedSteps(value));
	else if (action === "touch" && !value && turning.steps > 60) {
		gearLine.turning = null;
		commit({ ["gearjog:" + controller.name]: turning.steps }, false);
		controller.map = ddjMap(controller.model, turning.steps);
		showToast(`1回転を ${turning.steps} 目盛りとして合わせました。`);
		drawGearPanel();
	}
}

function playedMidi(controller, status, number, value, at) {
	let type = status & 0xf0;
	if (type === 0x80 || (type === 0x90 && !value)) {
		type = 0x90;
		value = 0;
	}
	const channel = status & 15;
	const key = `${type + channel}:${number}`;
	if (!controller.model && type !== 0x90)
		tellMidi({ port: controller.id, name: controller.name, status: type, channel, number, value });
	if (type === 0x90 || type === 0xb0) {
		gearLine.last = { name: controller.name, key, value, at: performance.now() };
		if (gearLine.learning && (value || type === 0xb0)) {
			teachControl(controller, key, type);
			return;
		}
	}
	const mapped = taughtMap(controller.name)[key] ?? controller.map.get(key);
	if (gearLine.turning && mapped && controller.model) {
		measureTurn(controller, mapped[0], value);
		return;
	}
	if (type === 0xb0) {
		// Fine controls send seven bits more on the number 32 above.
		const coarse = controller.coarse.get(`${channel}:${number - 32}`);
		if (!mapped && number >= 32 && coarse) {
			coarse.fine = value;
			runGearAction(coarse.mapped, (coarse.value * 128 + value) / 16383);
			return;
		}
		if (!mapped) return;
		if (GEAR_ACTIONS[mapped[0]]?.kind === "level") {
			const known = mapped[2]?.fine && {
				mapped,
				value,
				fine: controller.coarse.get(`${channel}:${number}`)?.fine ?? 0,
			};
			if (known) controller.coarse.set(`${channel}:${number}`, known);
			runGearAction(mapped, known ? (value * 128 + known.fine) / 16383 : value / 127);
		} else runGearAction(mapped, GEAR_ACTIONS[mapped[0]]?.kind === "turn" ? value : value > 63 ? 1 : 0);
	} else if (type === 0x90) {
		if (mapped) runGearAction(mapped, value ? 1 : 0);
		else if (!controller.model) {
			const lag = clamp((Date.now() - at) / 1000, 0, MIDI_LAG_LIMIT);
			playedNote({ on: value > 0, note: number, velocity: value / 127, at: now() - lag, channel });
		}
	}
}

/**
 * What an instrument sends besides notes, for the pages that know one: listeners are told {port, status, number, value} of
 * control changes, program changes and the bend, {port, dump: bytes} of a whole system exclusive
 * message, and {port, clock: its time in ms} of every tick.
 */
const midiListeners = new Set();
const tellMidi = (message) => {
	for (const listener of midiListeners) listener(message);
};
/** Longer than this no instrument here speaks: all 128 programs of a microKORG are 37 kB. */
const LONGEST_DUMP = 200_000;

/** Joins the pieces of a system exclusive message, which comes in many packets. Answers whether these bytes were of one. */
function gatherDump(controller, bytes) {
	if (bytes[0] === 0xf0) controller.dump = [];
	if (!controller.dump) return false;
	for (const byte of bytes) {
		// Anything else that begins says that the rest was lost, as when a cable is pulled: this is no longer of it.
		if (byte >= 0x80 && byte < 0xf0) {
			controller.dump = null;
			return false;
		}
		// A clock may tick in the middle of it.
		if (byte > 0xf7) continue;
		controller.dump.push(byte);
		if (byte !== 0xf7) continue;
		const { dump } = controller;
		controller.dump = null;
		tellMidi({ port: controller.id, name: controller.name, dump });
		return true;
	}
	if (controller.dump.length > LONGEST_DUMP) controller.dump = null;
	return true;
}

function hearControllers(played) {
	for (const { port, bytes, at } of played) {
		const controller = controllers.get(port);
		if (controller) for (const byte of bytes) if (byte === 0xf8) tellMidi({ port, clock: at });
		if (!controller || gatherDump(controller, bytes)) continue;
		for (const [status, number, value] of midiMessages(bytes))
			try {
				playedMidi(controller, status, number, value, at);
			} catch (error) {
				showToast("操作できませんでした。" + error.message, true);
			}
	}
}

async function runGearLine() {
	if (!pi.desk) return;
	for (;;) {
		try {
			const {
				state,
				now,
				played,
				turned = [],
			} = await pi.desk("gearWait", {
				page: PAGE_ID,
				looked: gearLine.looked,
				state: gearLine.state,
			});
			gearLine.state = state;
			gearLine.fails = 0;
			if (now) readControllers(now);
			hearControllers(played);
			for (const moved of turned) moveByRecord(moved);
		} catch {
			gearLine.fails++;
			gearLine.state = 0;
			await new Promise((resolve) => setTimeout(resolve, Math.min(30_000, 1000 * 2 ** gearLine.fails)));
		}
	}
}

// Lamps: compared with what was sent last, so that only changes go out.
function litLamps(controller) {
	const lit = new Map();
	const maps = [...controller.map, ...Object.entries(taughtMap(controller.name))];
	for (const [key, [action, deckId, options]] of maps) {
		const lamp = GEAR_ACTIONS[action]?.lamp;
		if (lamp && Number.parseInt(key, 10) < 160)
			lit.set(
				key,
				lamp(deckId ? deckById(deckId) : null, options) ? (controller.model?.colors?.[options?.mode] ?? 127) : 0,
			);
	}
	return lit;
}

setInterval(() => {
	const orders = [];
	for (const controller of controllers.values()) {
		if (!controller.out) continue;
		const bytes = [];
		for (const [key, on] of litLamps(controller))
			if (controller.lit.get(key) !== on) {
				// A lamp that never lit is not turned off: some controllers show their own lights there.
				if (on || controller.lit.has(key)) bytes.push(...key.split(":").map(Number), on);
				controller.lit.set(key, on);
			}
		if (controller.model?.pads === "new")
			for (const [side, deck] of [deckA, deckB].entries()) {
				const level = deck.playing && deck.n ? analyserPeak(deck.n.an) : 0;
				const shown = level > 0.001 ? Math.round(clamp(1 + (20 * Math.log10(level)) / 42, 0, 1) * 127) : 0;
				const meter = `meter${side}`;
				if (Math.abs((controller.lit.get(meter) ?? 0) - shown) > 3 || (!shown && controller.lit.get(meter))) {
					bytes.push(0xb0 + side, 2, shown);
					controller.lit.set(meter, shown);
				}
			}
		for (let i = 0; i < bytes.length; i += 600)
			orders.push({ do: "send", id: controller.out, bytes: bytes.slice(i, i + 600) });
	}
	if (orders.length) sendMidi(orders);
}, 60);

function teachControl(controller, key, type) {
	const { action, deck } = gearLine.learning;
	const { kind } = GEAR_ACTIONS[action];
	if (kind !== "press" && type === 0x90) return; // A fader is taught by moving, not by pressing.
	gearLine.learning = null;
	const map = Object.fromEntries(
		Object.entries(taughtMap(controller.name)).filter(([, [had, hadDeck]]) => had !== action || hadDeck !== deck),
	);
	commit({ ["gearmap:" + controller.name]: { ...map, [key]: [action, deck] } }, false).then(drawGearPanel);
	showToast(`「${GEAR_ACTIONS[action].name}」を割り当てました。`);
}
