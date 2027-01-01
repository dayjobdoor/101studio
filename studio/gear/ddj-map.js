// Which control of a DDJ sends what. The series shares its messages: a deck's buttons and knobs are on MIDI channels 1 and
// 2 (3 and 4 for the second layer), the mixer and the browser on 7, the effects on 5 and 6, the pads on 8 and up. Models
// differ in how the pads are numbered.
//
// A map goes from a message, "status:number" in decimal, to [action, deck or null, options].

/** What a DDJ's pads do, by the group of eight their number is in. */
const DDJ_PADS = {
	// DDJ-400, FLX4, 200 and later: decks 8 channels 2 apart, Shift on the channel after.
	new: { groups: { 0: "CUE", 1: "FX", 2: "JUMP", 3: "PAD", 4: "STEM", 5: "ROLL", 6: "LOOP", 7: "KEY" } },
	// DDJ-SX, SX2, SZ, RX: a channel for each deck, Shift is eight numbers up.
	sx: { groups: { 0: "CUE", 1: "ROLL", 2: "JUMP", 3: "PAD", 5: "LOOP", 6: "LOOP" } },
	sb3: { groups: { 0: "CUE", 1: "FX", 2: "FX", 3: "PAD", 4: "JUMP", 5: "ROLL", 6: "LOOP" } },
	// DDJ-SB and SB2 have four pads: the second four are 64 numbers up.
	sb: { groups: { 0: "CUE", 1: "ROLL", 3: "PAD", 5: "ROLL" } },
};
const DDJ_MODES = {
	new: { 27: "CUE", 30: "FX", 32: "JUMP", 34: "PAD", 105: "STEM", 107: "ROLL", 109: "LOOP", 111: "KEY" },
	sx: { 27: "CUE", 30: "ROLL", 32: "JUMP", 34: "PAD", 107: "LOOP" },
	sb3: { 27: "CUE", 30: "FX", 34: "PAD", 105: "JUMP", 107: "ROLL", 109: "LOOP" },
	sb: {},
};

/** The model a port's name tells: its pads, the steps of one turn of its platter, and what wakes its lamps. */
function ddjModel(name) {
	if (!/ddj/i.test(name)) return null;
	const is = (pattern) => pattern.test(name);
	if (is(/SB3/i)) return { pads: "sb3", ticks: 720, hello: [0x9b, 0x09, 0x7f] };
	if (is(/SB/i)) return { pads: "sb", ticks: 720, hello: [0x9b, 0x09, 0x7f] };
	if (is(/DDJ-?SX2/i))
		return {
			pads: "sx",
			ticks: 2048,
			hello: [0xf0, 0, 0x20, 0x7f, 3, 1, 0xf7],
			// Its pads light in the color of the number sent.
			colors: { CUE: 0x1a, ROLL: 0x2e, LOOP: 0x08, JUMP: 0x27, PAD: 0x28 },
		};
	if (is(/DDJ-?(SX|SZ|SR|RX|RZ|RR|S1|T1)/i)) return { pads: "sx", ticks: 2048, hello: [0x9b, 0x08, 0x7f] };
	if (is(/DDJ-?200/i)) return { pads: "new", ticks: 128, hello: [0xf0, 0, 0x40, 5, 0, 0, 2, 0x0a, 0, 3, 1, 0xf7] };
	if (is(/FLX/i)) return { pads: "new", ticks: 720, hello: [0xf0, 0, 0x40, 5, 0, 0, 4, 5, 0, 0x50, 2, 0xf7] };
	return { pads: "new", ticks: 720, hello: null };
}

function ddjMap({ pads, ticks: usual }, ticks = usual) {
	const map = new Map();
	const note = (channel, number, ...to) => map.set(`${0x90 + channel}:${number}`, to);
	const control = (channel, number, ...to) => map.set(`${0xb0 + channel}:${number}`, to);
	const buttons = {
		11: "play",
		12: "cue",
		16: "loopIn",
		17: "loopOut",
		18: "loopHalf",
		19: "loopDouble",
		20: "loop",
		26: "lock",
		53: "touch",
		54: "touch",
		64: "slip",
		72: "start",
		77: "loop",
		78: "slip",
		80: "loop",
		81: "loopHalf",
		83: "loopDouble",
		84: "ear",
		88: "sync",
		92: "quantize",
		96: "keySync",
		103: "touch",
	};
	for (const channel of [0, 1, 2, 3]) {
		const deck = channel % 2 ? "B" : "A";
		for (const number in buttons) note(channel, number, buttons[number], deck);
		for (const number in DDJ_MODES[pads]) note(channel, number, `mode${DDJ_MODES[pads][number]}`, deck);
		for (const [number, action] of [
			[0, "tempo"],
			[4, "trim"],
			[7, "hi"],
			[11, "mid"],
			[15, "low"],
			[19, "vol"],
		])
			control(channel, number, action, deck, { fine: true });
		for (const number of [34, 35]) control(channel, number, "jog", deck, { ticks });
		for (const number of [33, 38]) control(channel, number, "rim", deck, { ticks });
		for (const number of [31, 41]) control(channel, number, "search", deck);
		if (pads === "sx") control(channel, 3, "needle", deck);
		note(6, 70 + channel, "load", deck);
		control(6, 23 + channel, "flt", deck, { fine: true });
	}
	control(6, 31, "xf", null, { fine: true });
	control(6, 8, "master", null, { fine: true });
	control(6, pads === "sb" ? 5 : 12, "phonesMix", null, { fine: true });
	control(6, 13, "phonesLevel", null, { fine: true });
	control(6, 64, "browse", null);
	note(6, 65, "browsePress", null);
	for (const channel of [4, 5]) {
		note(channel, 71, "fx", null);
		for (const number of [72, 75, 99]) note(channel, number, "fxNext", null);
		for (const number of [2, 6]) control(channel, number, "fxLevel", null, { fine: true });
	}
	const { groups } = DDJ_PADS[pads];
	for (const [side, deck] of ["A", "B"].entries())
		for (const group in groups)
			for (let i = 0; i < 8; i++) {
				const mode = groups[group];
				if (pads === "new") {
					note(7 + side * 2, group * 16 + i, `pad${i + 1}`, deck, { mode });
					note(8 + side * 2, group * 16 + i, `pad${i + 1}`, deck, { mode, shift: true });
				} else if (pads === "sb") {
					const number = group * 16 + (i % 4) + (i > 3 ? 64 : 0);
					note(7 + side, number, `pad${i + 1}`, deck, { mode });
					note(7 + side, number + 8, `pad${i + 1}`, deck, { mode, shift: true });
				} else {
					note(7 + side, group * 16 + i, `pad${i + 1}`, deck, { mode });
					note(7 + side, group * 16 + i + 8, `pad${i + 1}`, deck, { mode, shift: true });
				}
			}
	return map;
}
