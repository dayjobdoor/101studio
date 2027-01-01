// What the channels of an audio interface are called: as printed on it when it is one of `known-interfaces.js` and has as
// many channels as that says, else as its driver calls them, else by their numbers.

// Scarlett of the 4th generation has no `desk`: Focusrite Control 2 speaks only to programs it was paired with, in a way
// the studio does not have.

/** The entry of the tables for `device` {name, maker}. */
const interfaceOf = (device) =>
	KNOWN_INTERFACES.find(
		({ match, by }) => match.test(device?.name?.trim() ?? "") && (!by || !device.maker || by.test(device.maker)),
	);

/** A driver's name that only counts ("1", "Channel 1", "Input 3", "Stream") says no more than the number. */
const saysNothing = (name) =>
	/^(usb|audio)?\s*(in|out|input|output|channel|ch|stream|element)?\.?\s*#?\d*$/i.test(name);
const driverNames = (names, count) =>
	Array.from({ length: count }, (_, i) => {
		const name = (names?.[i] ?? "").trim();
		return saysNothing(name) ? undefined : name;
	});
/** "Analog 1" and "Analog 2" are "Analog 1/2", "Main L" and "Main R" are "Main L/R". */
function pairOfNames(left, right) {
	if (!left || !right || left === right) return left ?? right;
	const [a, b] = [left, right].map((name) => /(\d+|\b(L|R|Left|Right))$/i.exec(name));
	const isPair = a && b && left.slice(0, a.index) === right.slice(0, b.index);
	return isPair ? `${left}/${b[0]}` : `${left} / ${right}`;
}
const SAYS_LOOPBACK = /loop ?-?back/i;
const SAYS_PHONES = /\b(head)?phones\b|\bHP\b|\b(PH|HP) ?\d/i;

/**
 * What an entry says for this device's channel counts, of its outputs and of its inputs: each side by its own count, but
 * for a name that several devices share, where only the two counts together tell which one it is.
 */
function tableSockets(entry, { outs, ins }) {
	const outputCounts = (shape) => shape.outs ?? (shape.outputs ? [shape.outputs.length * 2] : []);
	const inputCounts = (shape) => shape.ins ?? (shape.inputs ? [shape.inputs.length] : []);
	const hasOutputs = (shape) => outputCounts(shape).includes(outs);
	const hasInputs = (shape) => inputCounts(shape).includes(ins);
	if (entry?.modes) {
		const mode = entry.modes.find((one) => hasOutputs(one) && hasInputs(one));
		return { out: mode, in: mode };
	}
	return entry
		? { out: hasOutputs(entry) ? entry : undefined, in: hasInputs(entry) ? entry : undefined }
		: { out: undefined, in: undefined };
}

/** The names that are known, `undefined` where there is only the number, and where they are from. */
function namedSockets(device) {
	const { outs = 0, ins = 0 } = device;
	const entry = interfaceOf(device);
	const table = tableSockets(entry, { outs, ins });
	const fromDriver = { out: driverNames(device.outNames, outs), in: driverNames(device.inNames, ins) };
	const loops = fromDriver.in.flatMap((name, channel) => (SAYS_LOOPBACK.test(name ?? "") ? [channel] : []));
	const tableLoops = (table.in?.loopback ?? []).flatMap((first) => [first, first + 1]).filter((at) => at < ins);
	const pairs = Array.from({ length: Math.floor(outs / 2) }, (_, i) =>
		pairOfNames(fromDriver.out[i * 2], fromDriver.out[i * 2 + 1]),
	);
	const phonesPair = pairs.findIndex((name) => SAYS_PHONES.test(name ?? ""));
	const driverPhones = phonesPair > 0 ? phonesPair * 2 : undefined;
	// A device can be told to put these elsewhere: the driver knows, the table does not.
	if (loops.some((channel) => !tableLoops.includes(channel))) table.in = undefined;
	if (driverPhones && table.out?.phones && driverPhones !== table.out.phones) table.out = undefined;
	const isKnown = !!(table.out?.outputs || table.in?.inputs);
	return {
		entry,
		outputs: pairs.map((name, i) => table.out?.outputs?.[i] ?? name),
		inputs: fromDriver.in.map((name, i) => table.in?.inputs?.[i] ?? name),
		phones: table.out?.phones ?? (table.out?.phonesFollow ? undefined : driverPhones),
		phonesFollow: !!table.out?.phonesFollow,
		records: table.in?.records,
		loopback: table.in ? tableLoops : loops,
		sure: isKnown ? "table" : [...pairs, ...fromDriver.in].some(Boolean) ? "driver" : "numbers",
	};
}

const numberedPair = (first) => `${first + 1}/${first + 2}`;
const numberedInput = (channel) => `入力 ${channel + 1}`;

/**
 * The sockets of `device` {name, maker, ins, outs, inNames, outNames}: `outputs`, a name for each pair, `inputs`, one for
 * each channel; `phones`, the first channel of a headphone socket with sound of its own; `phonesFollow`, whether it only
 * repeats 1/2; `records`, the first channels of the two pairs for turntables; `loopback`, the channels that carry the
 * computer's own sound and are no microphone; `desk`, whose mixer program works it; `sure`, where the names are from.
 */
function socketsOf(device) {
	const { entry, ...named } = namedSockets(device ?? {});
	return {
		...named,
		maker: entry?.maker ?? device?.maker ?? "",
		// TotalMix FX works every interface of RME, also one that is newer than the tables.
		desk: entry?.desk ?? (/^RME\b/i.test(device?.maker ?? "") ? "rme" : null),
		outputs: named.outputs.map((name, i) => name ?? numberedPair(i * 2)),
		inputs: named.inputs.map((name, i) => name ?? numberedInput(i)),
	};
}

/** The sockets of the interface the studio plays on. */
const playingSockets = () => socketsOf(gearLine.now?.devices.find((device) => device.id === gearLine.now.output));
/** What the pair that starts at channel `first` is called on `device`, or on the one in use. */
const pairName = (first, device) =>
	(device ? socketsOf(device) : playingSockets()).outputs[first / 2] ?? numberedPair(first);
function inputPairName(device, first) {
	const [left, right] = namedSockets(device).inputs.slice(first, first + 2);
	return left && right ? `${left} と ${right}` : `入力 ${numberedPair(first)}`;
}
const inputName = (device, channel) => socketsOf(device).inputs[channel] ?? numberedInput(channel);
