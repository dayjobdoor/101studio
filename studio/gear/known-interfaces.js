// The sockets of audio interfaces, channel by channel as the Mac counts them. Only what a source shows is here: where the
// order of a device's channels could not be proven, it is known by its maker alone, and shows its driver's own names or
// plain numbers. A wrong name is worse than a number: people plug headphones and microphones by it.
//
// Sources, by the letter in `from`:
//   M  the maker's own manual or help page, which lists the channels (addresses below)
//   A  alsa-ucm-conf, ucm2/USB-Audio (BSD-3-Clause, (c) the ALSA project): channel maps made on the devices themselves.
//      USB channel numbers are the Mac's too where macOS drives the device itself. Devices that need their maker's driver
//      on a Mac (Steinberg UR, Yamaha ZG, Roland BRIDGE CAST) are known by maker only, unless a manual lists them too
//   RME        rme-audio.de/downloads: fface_*_e.pdf, bface_*_e.pdf, dface_usb_e.pdf, "Channel Count under Core Audio"
//   Focusrite  downloads.focusrite.com: the user guides, "Channel Listing" and "Channel order"
//   MOTU       motu.com/techsupport/technotes/channellisting
//   UA         help.uaudio.com: the Volt hardware manuals, "Driver I/O Channels"
//   Audient    support.audient.com: the loop-back guides; Arturia: arturia.com, the manuals, "USB Audio mapping"
//   TASCAM     tascam.com: the reference manuals; Roland: static.roland.com/assets/media/pdf; PreSonus: support.presonus.com
//
// {match, by: only when the driver names this maker (or none), for names as short as "M4"
//  maker, desk: whose mixer program works it ("rme" | "ua" | "motu" | "focusrite"), from
//  outs, ins: channel counts the names hold for, the full one first (left out: as many as there are names). High sample
//    rates cut channels off the end; where they are cut elsewhere, that count is not listed, or is one of `modes`
//  outputs: names of pairs, inputs: names of channels; `null`, or a list shorter than the count: not known, a number
//  phones: first channel of a headphone socket that does not merely repeat 1/2; phonesFollow: the only one does
//  records: first channels of two pairs of line inputs for turntables
//  loopback: first channels of input pairs that carry the computer's own sound
//  modes: further shapes of the same name, told apart by their channel counts}

const socketPairs = (name, channels, from = 1) =>
	Array.from({ length: channels / 2 }, (_, i) => `${name} ${from + i * 2}/${from + i * 2 + 1}`);
const socketsOne = (name, channels, from = 1) => Array.from({ length: channels }, (_, i) => `${name} ${from + i}`);
const leftRight = (name) => [`${name} L`, `${name} R`];
const onFront = (name) => `${name}（前面）`;
const onRear = (name) => `${name}（背面）`;
/** An output that a headphone socket repeats. */
const alsoPhones = (name, socket) => `${name}（ヘッドホン ${socket}）`;

const ADAT_OUT = socketPairs("ADAT", 8);
const ADAT_IN = socketsOne("ADAT", 8);
const ADAT16_OUT = socketPairs("ADAT", 16);
const ADAT16_IN = socketsOne("ADAT", 16);
const SPDIF_IN = socketsOne("S/PDIF", 2);
const LOOPBACK_IN = socketsOne("Loopback", 2);

const RME_FRONT4_IN = [
	...socketsOne("MIC/LINE", 2).map(onFront),
	...socketsOne("LINE/INST", 2, 3).map(onFront),
	...socketsOne("LINE", 4, 5).map(onRear),
];
const RME_RACK_IN = [
	...socketsOne("LINE", 8).map(onRear),
	...socketsOne("MIC/LINE/INST", 4, 9).map(onFront),
	...leftRight("AES"),
	...ADAT16_IN,
];
const RME_RACK_OUT = [...socketPairs("AN", 8), "PH 9/10", "PH 11/12", "AES", ...ADAT16_OUT];

const SCARLETT_18I20_OUT = [
	...socketPairs("LINE OUT", 6),
	alsoPhones("LINE OUT 7/8", 1),
	alsoPhones("LINE OUT 9/10", 2),
	"S/PDIF",
	...ADAT_OUT,
];
/** The older 18-input Scarletts and Claretts: eight analogue inputs, S/PDIF, ADAT. */
const FOCUSRITE_18_IN = [...socketsOne("INPUT", 8), ...SPDIF_IN, ...ADAT_IN];
/** The newer ones have the loopback in between. */
const SCARLETT_MIC2_LOOPBACK_IN = [...socketsOne("INPUT", 2), ...LOOPBACK_IN];

const MOTU_MIC2_IN = socketsOne("MIC/INST", 2);
const MOTU_828_IN = [
	...MOTU_MIC2_IN,
	...socketsOne("ANALOG", 8),
	...leftRight("Reverb"),
	...leftRight("Return"),
	...SPDIF_IN,
	...socketsOne("OPTICAL A", 8),
	...socketsOne("OPTICAL B", 8),
];
const MOTU_828_OUT = [
	"MAIN OUT",
	...socketPairs("ANALOG", 8),
	"PHONES",
	"S/PDIF",
	...socketPairs("OPTICAL A", 8),
	...socketPairs("OPTICAL B", 8),
];
const MOTU_M_LOOPBACK_IN = [...LOOPBACK_IN, ...socketsOne("Loopback Mix", 2)];

const VOLT_MIC2_IN = socketsOne("MIC/LINE/HI-Z", 2);
/** A Volt with ADAT: eight channels of it, four and two as the sample rate goes up, and what follows moves up. */
const voltModes = (analog, outputs, talkback) =>
	[8, 4, 2].map((adat) => {
		const sockets = [...analog, ...leftRight("S/PDIF"), ...socketsOne("ADAT", adat)];
		return {
			outputs,
			inputs: [
				...sockets,
				...leftRight("LOOPBACK"),
				...leftRight("MON"),
				...(talkback ? socketsOne("TALKBACK", 2) : []),
			],
			loopback: [sockets.length, sockets.length + 2],
		};
	});
const VOLT_4_OUT = ["MON 1/2", "LINE 3/4", "LOOPBACK", "CUE 1", "CUE 2"];
/** The first Volts with four inputs. */
const volt4First = (inputs) => ({
	outputs: ["LINE OUT 1/2", "LINE OUT 3/4"],
	inputs: [...socketsOne("MIC/LINE/INST", 2), ...inputs],
});

/** TASCAM's Model mixers: a channel of the computer is a channel of the mixer, the main mix comes last. */
const tascamModel = (match, channels) => ({
	match,
	maker: "TASCAM",
	from: "M (USB AUDIO: MULTI INPUT, as it is delivered)",
	outputs: socketPairs("CH", channels),
	inputs: [...socketsOne("CH", channels), ...leftRight("MAIN MIX")],
	loopback: [channels],
});

const KNOWN_INTERFACES = [
	// MARK: RME. Its drivers keep every channel at high sample rates; the ADAT channels that carry nothing stay.
	{
		match: /Fireface UCX(?!\s*II)/i,
		maker: "RME",
		desk: "rme",
		from: "M, A",
		outputs: [...socketPairs("AN", 6), "PH 7/8", "SPDIF", ...ADAT_OUT],
		inputs: [...RME_FRONT4_IN, ...leftRight("SPDIF"), ...ADAT_IN],
		phones: 6,
		records: [4, 6],
	},
	{
		match: /Fireface UCX\s*II/i,
		maker: "RME",
		desk: "rme",
		from: "M, A",
		outputs: [...socketPairs("AN", 6), "PH 7/8", "SPDIF", "AES", ...ADAT_OUT],
		inputs: [...RME_FRONT4_IN, ...leftRight("SPDIF"), ...leftRight("AES"), ...ADAT_IN],
		phones: 6,
		records: [4, 6],
	},
	{
		match: /Fireface UC\b/i,
		maker: "RME",
		desk: "rme",
		from: "M",
		outputs: [...socketPairs("AN", 6), "PH 7/8", "SPDIF", ...ADAT_OUT],
		inputs: [...RME_FRONT4_IN, ...leftRight("SPDIF"), ...ADAT_IN],
		phones: 6,
		records: [4, 6],
	},
	{
		match: /Fireface (UFX(\s*II)?(?![\s\w]*[I+])|802)/i,
		maker: "RME",
		desk: "rme",
		from: "M",
		outputs: RME_RACK_OUT,
		inputs: RME_RACK_IN,
		phones: 8,
		records: [0, 2],
	},
	{
		match: /Fireface UFX\s*(\+|III)/i,
		maker: "RME",
		desk: "rme",
		from: "M",
		outs: [94, 30], // Without MADI on USB 2.
		outputs: [...RME_RACK_OUT, ...socketPairs("MADI", 64)],
		ins: [94, 30],
		inputs: [...RME_RACK_IN, ...socketsOne("MADI", 64)],
		phones: 8,
		records: [0, 2],
	},
	{
		match: /Babyface(?! Pro)/i,
		maker: "RME",
		desk: "rme",
		from: "M",
		outputs: ["AN 1/2", "PH 3/4", ...ADAT_OUT],
		inputs: [...socketsOne("AN", 2), ...ADAT_IN],
		phones: 2,
	},
	{
		match: /Babyface Pro/i,
		maker: "RME",
		desk: "rme",
		from: "M",
		outputs: ["AN 1/2", "PH 3/4", ...ADAT_OUT],
		inputs: [...socketsOne("AN", 4), ...ADAT_IN],
		phones: 2,
	},
	{
		// The manual lists its headphones apart from the ADAT channels, without their number.
		match: /Digiface USB/i,
		maker: "RME",
		desk: "rme",
		from: "M",
		outs: [34, 32],
		outputs: socketPairs("ADAT", 32),
		inputs: socketsOne("ADAT", 32),
	},
	{ match: /Fireface (400|800)|Digiface (?!USB)|MADIface|HDSP|\bADI-2/i, maker: "RME", desk: "rme" },

	// MARK: Focusrite. As it routes them when delivered ("Direct Routing"). The first three generations say "USB" and no
	// generation in their names: the channel counts tell them apart.
	{
		match: /Scarlett Solo(?! 4th)/i,
		maker: "Focusrite",
		from: "A",
		outputs: ["LINE OUT 1/2"],
		inputs: ["MIC 1", "LINE/INST 2"],
		phonesFollow: true,
	},
	{
		match: /Scarlett Solo 4th/i,
		maker: "Focusrite",
		from: "M, A",
		outputs: ["LINE OUT 1/2"],
		inputs: ["LINE/INST 1", "MIC 2", ...LOOPBACK_IN],
		phonesFollow: true,
		loopback: [2],
	},
	{
		match: /Scarlett 2i2(?! (4th|Anniversary))/i,
		maker: "Focusrite",
		from: "A",
		outputs: ["LINE OUT 1/2"],
		inputs: socketsOne("INPUT", 2),
		phonesFollow: true,
	},
	{
		match: /Scarlett 2i2 (4th|Anniversary)/i,
		maker: "Focusrite",
		from: "M, A",
		outputs: ["LINE OUT 1/2"],
		inputs: SCARLETT_MIC2_LOOPBACK_IN,
		phonesFollow: true,
		loopback: [2],
	},
	{
		// A switch gives the headphones 1/2 or 3/4.
		match: /Scarlett 2i4/i,
		maker: "Focusrite",
		from: "M, A",
		outputs: socketPairs("LINE OUT", 4),
		inputs: socketsOne("INPUT", 2),
	},
	{
		match: /Scarlett 4i4(?! 4th)/i,
		maker: "Focusrite",
		desk: "focusrite",
		from: "M",
		outputs: ["LINE OUT 1/2", alsoPhones("LINE OUT 3/4", 1)],
		ins: [6, 4],
		inputs: [...socketsOne("INPUT", 4), ...LOOPBACK_IN],
		phones: 2,
		loopback: [4],
	},
	{
		match: /Scarlett 4i4 4th/i,
		maker: "Focusrite",
		from: "M",
		outputs: ["LINE OUT 1/2", "LINE OUT 3/4", "ヘッドホン"],
		inputs: [...socketsOne("INPUT", 4), ...LOOPBACK_IN],
		phones: 4,
		loopback: [4],
	},
	{
		match: /Scarlett 6i6/i,
		maker: "Focusrite",
		desk: "focusrite",
		from: "M (2nd generation)",
		outputs: [alsoPhones("LINE OUT 1/2", 1), alsoPhones("LINE OUT 3/4", 2), "S/PDIF"],
		inputs: [...socketsOne("INPUT", 4), ...SPDIF_IN],
		phones: 2,
	},
	{
		// The 1st generation, with twelve outputs, has no list of its channels.
		match: /Scarlett 8i6/i,
		maker: "Focusrite",
		desk: "focusrite",
		from: "M (3rd generation)",
		outputs: [alsoPhones("LINE OUT 1/2", 1), alsoPhones("LINE OUT 3/4", 2), "S/PDIF"],
		inputs: [...socketsOne("INPUT", 6), ...SPDIF_IN, ...LOOPBACK_IN],
		phones: 2,
		loopback: [8],
	},
	{
		match: /Scarlett 18i8/i,
		maker: "Focusrite",
		desk: "focusrite",
		from: "M",
		modes: [
			{
				// 3rd generation. 1/2 goes to S/PDIF too.
				outputs: ["LINE OUT 1/2", "LINE OUT 3/4", ...["1", "2"].map((n) => `ヘッドホン ${n}`)],
				ins: [20, 16],
				inputs: [...socketsOne("INPUT", 8), ...SPDIF_IN, ...LOOPBACK_IN, ...ADAT_IN],
				phones: 4,
				loopback: [10],
			},
			{
				// 1st and 2nd: the table is the 2nd's, the headphones are where the 1st's guide has them too.
				outputs: ["LINE OUT 1/2", alsoPhones("LINE OUT 3/4", 1), alsoPhones("LINE OUT 5/6", 2), "S/PDIF"],
				ins: [18, 14, 10],
				inputs: FOCUSRITE_18_IN,
				phones: 2,
			},
		],
	},
	{
		match: /Scarlett 18i20(?! 4th)/i,
		maker: "Focusrite",
		from: "M, A",
		modes: [
			{
				// 1st and 2nd generation.
				outs: [20, 16, 10],
				outputs: SCARLETT_18I20_OUT,
				ins: [18, 14, 10],
				inputs: FOCUSRITE_18_IN,
				phones: 6,
			},
			{
				// 3rd. With two ADAT ports at 96 kHz (18 inputs) S/PDIF is gone, which the counts of the outputs tell.
				outs: [20, 16],
				outputs: SCARLETT_18I20_OUT,
				ins: [20, 16],
				inputs: [...socketsOne("INPUT", 8), ...LOOPBACK_IN, ...SPDIF_IN, ...ADAT_IN],
				phones: 6,
				loopback: [8],
			},
		],
	},
	{
		// Its guide lists the inputs only.
		match: /Scarlett 18i20 4th/i,
		maker: "Focusrite",
		desk: "focusrite",
		from: "M",
		ins: [20, 16, 10],
		inputs: [...socketsOne("INPUT", 8), ...LOOPBACK_IN, ...SPDIF_IN, ...ADAT_IN],
		loopback: [8],
	},
	{
		match: /Scarlett 16i16/i,
		maker: "Focusrite",
		from: "M",
		ins: [18, 14, 10],
		inputs: [...socketsOne("INPUT", 6), ...LOOPBACK_IN, ...SPDIF_IN, ...ADAT_IN],
		loopback: [6],
	},
	{
		match: /Clarett ?\+ 8Pre/i,
		maker: "Focusrite",
		desk: "focusrite",
		from: "A",
		outputs: SCARLETT_18I20_OUT,
		inputs: FOCUSRITE_18_IN,
		phones: 6,
	},
	{
		// The guide numbers these; the digital ones that follow, it does not.
		match: /Clarett 8Pre USB/i,
		maker: "Focusrite",
		desk: "focusrite",
		from: "M",
		outs: [20, 16, 10],
		outputs: SCARLETT_18I20_OUT.slice(0, 5),
		ins: [18, 14, 10],
		inputs: socketsOne("INPUT", 8),
		phones: 6,
	},
	{
		match: /Clarett ?(\+ 4Pre|4Pre USB)/i,
		maker: "Focusrite",
		desk: "focusrite",
		from: "M",
		outputs: ["LINE OUT 1/2", alsoPhones("LINE OUT 3/4", 1), "ヘッドホン 2", "S/PDIF"],
		ins: [18, 14, 10],
		inputs: FOCUSRITE_18_IN,
		phones: 2,
	},
	{
		match: /Clarett ?(\+ 2Pre|2Pre USB)/i,
		maker: "Focusrite",
		desk: "focusrite",
		from: "M",
		outputs: ["LINE OUT 1/2", alsoPhones("LINE OUT 3/4", 1)],
		ins: [10, 6, 2],
		inputs: [...socketsOne("INPUT", 2), ...ADAT_IN],
		phones: 2,
	},
	{
		match: /Vocaster One/i,
		maker: "Focusrite",
		from: "M, A",
		outputs: socketPairs("Playback", 4),
		inputs: [
			...leftRight("Video Call"),
			...leftRight("Show Mix"),
			"Host Mic",
			"Aux",
			...leftRight("Loopback 1"),
			...leftRight("Loopback 2"),
		],
		loopback: [2, 6, 8],
	},
	{
		match: /Vocaster Two/i,
		maker: "Focusrite",
		from: "M, A",
		outputs: socketPairs("Playback", 4),
		inputs: [
			...leftRight("Video Call"),
			...leftRight("Show Mix"),
			"Host Mic",
			"Guest Mic",
			...leftRight("Aux"),
			...leftRight("Bluetooth"),
			...leftRight("Loopback 1"),
			...leftRight("Loopback 2"),
		],
		loopback: [2, 10, 12],
	},
	{
		// The first, Thunderbolt Claretts have no list of their channels; the 18i6 and 18i16 none that could be read.
		match: /Scarlett 18i(6|16)\b|Clarett (2Pre|4Pre|8Pre)(?! USB)|Clarett 8PreX/i,
		maker: "Focusrite",
		desk: "focusrite",
	},
	{ match: /\bSaffire\b|\bRedNet\b|\bFocusrite Red\b/i, maker: "Focusrite" },

	// MARK: Universal Audio. An Apollo's channels are put in order by hand in its Console, which gives them names too.
	{ match: /\bApollo\b|Universal Audio Thunderbolt|\bUA Arrow\b/i, maker: "Universal Audio", desk: "ua" },
	{
		match: /\bVolt (1|176)\b/i,
		maker: "Universal Audio",
		from: "M",
		modes: [
			{ outputs: ["OUT 1/2"], ins: [2, 1], inputs: ["MIC/LINE/INST 1"], phonesFollow: true },
			{
				outputs: ["MON 1/2", "LOOPBACK"],
				inputs: ["HI-Z 1", "MIC/LINE 2", ...leftRight("LOOPBACK"), ...leftRight("MON")],
				loopback: [2, 4],
			},
		],
	},
	{
		// The first Volt 2, its second generation and the Max say themselves by their channel counts.
		match: /\bVolt (2|276)\b/i,
		maker: "Universal Audio",
		from: "M, A",
		modes: [
			{ outputs: ["OUT 1/2"], inputs: socketsOne("MIC/LINE/INST", 2), phonesFollow: true },
			{
				outputs: ["MON 1/2", "LOOPBACK", "CUE 1", "CUE 2"],
				inputs: [...VOLT_MIC2_IN, ...leftRight("LOOPBACK"), ...leftRight("MON")],
				loopback: [2, 4],
			},
			...voltModes(VOLT_MIC2_IN, ["MON 1/2", null, "LOOPBACK", "CUE 1", "CUE 2"], true),
		],
	},
	{
		match: /\bVolt (4|476)\b/i,
		maker: "Universal Audio",
		from: "M",
		modes: [
			{ ...volt4First(socketsOne("LINE", 2, 3)), phonesFollow: true },
			...[false, true].flatMap((isMax) =>
				voltModes([...VOLT_MIC2_IN, ...socketsOne("LINE", 2, 3)], VOLT_4_OUT, isMax),
			),
		],
	},
	{
		match: /\bVolt (4P|476P)\b/i,
		maker: "Universal Audio",
		from: "M",
		modes: [
			{ ...volt4First(socketsOne("MIC/LINE/INST", 2, 3)), phonesFollow: true },
			...voltModes([...VOLT_MIC2_IN, ...socketsOne("MIC/LINE", 2, 3)], VOLT_4_OUT, true),
		],
	},
	{
		match: /\bVolt 876\b/i,
		maker: "Universal Audio",
		from: "M",
		modes: [16, 8, 4].map((adat) => ({
			outputs: [
				"MON 1/2",
				...socketPairs("LINE", 6, 3),
				"S/PDIF",
				...socketPairs("ADAT", adat),
				"LOOPBACK",
				"CUE 1",
				"CUE 2",
			],
			inputs: [
				...VOLT_MIC2_IN,
				...socketsOne("MIC/LINE", 6, 3),
				...leftRight("S/PDIF"),
				...socketsOne("ADAT", adat),
				...leftRight("LOOPBACK"),
				...leftRight("MONITOR"),
				...socketsOne("TALKBACK", 2),
			],
			phonesFollow: true,
			loopback: [10 + adat, 12 + adat],
		})),
	},

	// MARK: MOTU
	{
		// The loopback is there with MOTU's driver only.
		match: /^(MOTU )?M2$/i,
		by: /MOTU/i,
		maker: "MOTU",
		from: "M, A",
		outputs: ["MONITOR OUT 1/2"],
		ins: [6, 2],
		inputs: [...socketsOne("IN", 2), ...MOTU_M_LOOPBACK_IN],
		phonesFollow: true,
		loopback: [2, 4],
	},
	{
		match: /^(MOTU )?M4$/i,
		by: /MOTU/i,
		maker: "MOTU",
		from: "M, A",
		outputs: ["MONITOR OUT 1/2", "LINE OUT 3/4"],
		ins: [8, 4],
		inputs: [...socketsOne("IN", 2), ...socketsOne("LINE IN", 2, 3), ...MOTU_M_LOOPBACK_IN],
		phonesFollow: true,
		loopback: [4, 6],
	},
	{
		match: /^(MOTU )?M6$/i,
		by: /MOTU/i,
		maker: "MOTU",
		from: "M, A",
		outputs: ["MONITOR OUT 1/2", "LINE OUT 3/4"],
		ins: [10, 6],
		inputs: [...socketsOne("IN", 4), ...socketsOne("LINE IN", 2, 5), ...MOTU_M_LOOPBACK_IN],
		phonesFollow: true,
		loopback: [6, 8],
	},
	{
		// CueMix can move the loopback to the front ("Loopback Location"): the driver's names are heard on that.
		match: /UltraLite[- ]?mk ?5/i,
		maker: "MOTU",
		desk: "motu",
		from: "M, A",
		outs: [22, 18, 16, 14],
		outputs: ["MAIN OUT 1/2", ...socketPairs("LINE OUT", 8, 3), "PHONES", "S/PDIF", ...socketPairs("OPTICAL", 8)],
		ins: [20, 16, 14, 12],
		inputs: [
			...socketsOne("MIC/LINE/INST", 2),
			...socketsOne("LINE IN", 6, 3),
			...LOOPBACK_IN,
			...SPDIF_IN,
			...socketsOne("OPTICAL", 8),
		],
		phones: 10,
		records: [2, 4],
		loopback: [8],
	},
	{
		// The one of 2024, with the same loopback. At 96 kHz each optical port keeps four channels: not in these names.
		match: /^(MOTU )?828$/i,
		by: /MOTU/i,
		maker: "MOTU",
		desk: "motu",
		from: "M, A",
		outs: [32, 16],
		outputs: [
			"MAIN OUT 1/2",
			...socketPairs("LINE OUT", 8, 3),
			"PHONES 1",
			"PHONES 2",
			"S/PDIF",
			...socketPairs("OPTICAL A", 8),
			...socketPairs("OPTICAL B", 8),
		],
		ins: [30, 14],
		inputs: [
			...socketsOne("MIC/LINE/INST", 2),
			...socketsOne("LINE IN", 8, 3),
			...LOOPBACK_IN,
			...SPDIF_IN,
			...socketsOne("OPTICAL A", 8),
			...socketsOne("OPTICAL B", 8),
		],
		phones: 10,
		records: [2, 4],
		loopback: [10],
	},
	{
		// Return and Reverb are the mixer's, with the computer's sound in it.
		match: /\b828(mk ?3|x)\b/i,
		maker: "MOTU",
		from: "M",
		outs: [30, 14],
		outputs: MOTU_828_OUT,
		ins: [32, 16],
		inputs: MOTU_828_IN,
		phones: 10,
		records: [2, 4],
		loopback: [10, 12],
	},
	{
		match: /UltraLite[- ]?mk ?3/i,
		maker: "MOTU",
		from: "M",
		outputs: ["MAIN OUT", ...socketPairs("ANALOG", 8), "S/PDIF", "PHONES"],
		inputs: [
			...MOTU_MIC2_IN,
			...socketsOne("ANALOG", 6, 3),
			...SPDIF_IN,
			...leftRight("Return"),
			...leftRight("Reverb"),
		],
		phones: 12,
		records: [2, 4],
		loopback: [10, 12],
	},
	{
		match: /^(MOTU )?Audio Express$/i,
		maker: "MOTU",
		from: "M",
		outputs: ["MAIN OUT", "ANALOG 1/2", "S/PDIF", "PHONES"],
		inputs: [...MOTU_MIC2_IN, ...socketsOne("ANALOG", 2), ...SPDIF_IN, ...leftRight("Mix 1 Return")],
		phones: 6,
		loopback: [6],
	},
	{
		match: /^(MOTU )?4pre$/i,
		maker: "MOTU",
		from: "M",
		outputs: ["MAIN OUT", "LINE OUT 1/2", "S/PDIF", "PHONES"],
		inputs: [...socketsOne("MIC/LINE", 2), ...socketsOne("MIC/GUITAR", 2), ...SPDIF_IN, ...leftRight("Mix 1 Return")],
		phones: 6,
		loopback: [6],
	},
	{
		match: /\bTrack ?16\b/i,
		maker: "MOTU",
		from: "M",
		outs: [14, 10, 6],
		outputs: ["MAIN OUT", "PHONES", "LINE 1/2", ...ADAT_OUT],
		ins: [20, 16, 12],
		inputs: [
			...socketsOne("MIC", 2),
			...socketsOne("GUITAR", 2),
			...socketsOne("LINE", 4),
			...leftRight("Return"),
			...leftRight("Reverb"),
			...ADAT_IN,
		],
		phones: 2,
		records: [4, 6],
		loopback: [8, 10],
	},
	{
		match: /MicroBook II/i,
		maker: "MOTU",
		from: "M",
		outputs: ["Aux", "MAIN OUT", "LINE OUT 1/2", "PHONES"],
		inputs: ["MIC", "GUITAR", ...socketsOne("LINE IN", 2), ...leftRight("Return")],
		phones: 6,
		loopback: [4],
	},
	{
		// Which channel goes to which socket is set by hand in their routing grid.
		match: /UltraLite[- ]?(mk ?4|AVB)|\b828es\b|^(MOTU )?(624|1248|16A|8A|8M|8D|LP32|M64|24Ai|24Ao|Monitor 8|Stage-B16)$/i,
		by: /MOTU/i,
		maker: "MOTU",
		desk: "motu",
	},
	{ match: /\b(828mk ?II|896\w*|Traveler\S*)( |$)|^(MOTU )?8pre/i, by: /MOTU/i, maker: "MOTU" },

	// MARK: Audient. Its mixer decides what the headphones get; where they go when delivered is said for the EVOs only.
	{
		match: /\biD4(?![\d+])/i,
		maker: "Audient",
		from: "M, A",
		modes: [
			{ outputs: ["OUTPUT 1/2"], inputs: ["MIC 1", "D.I. 2"], phonesFollow: true },
			{
				outputs: ["OUTPUT 1/2", "Loopback"],
				inputs: ["MIC 1", "D.I. 2", ...LOOPBACK_IN],
				phonesFollow: true,
				loopback: [2],
			},
		],
	},
	{
		match: /\biD14\b/i,
		maker: "Audient",
		from: "M, A",
		modes: [
			{ outs: [4], ins: [10], inputs: socketsOne("MIC/LINE", 2) },
			{
				outs: [6],
				ins: [12],
				inputs: [...socketsOne("MIC/LINE", 2), ...Array(8).fill(null), ...LOOPBACK_IN],
				loopback: [10],
			},
		],
	},
	{
		match: /\biD44\b/i,
		maker: "Audient",
		from: "M (MKII)",
		ins: [22],
		inputs: [...Array(20).fill(null), ...LOOPBACK_IN],
		loopback: [20],
	},
	{
		match: /\bEVO ?16\b/i,
		maker: "Audient",
		from: "M",
		ins: [24],
		inputs: [...Array(22).fill(null), ...LOOPBACK_IN],
		loopback: [22],
	},
	{
		// Loopback or ADAT 15/16, as its mixer is set.
		match: /\biD48\b/i,
		maker: "Audient",
		from: "M",
		ins: [24],
		inputs: [...Array(22).fill(null), ...socketsOne("Loopback / ADAT", 2, 15)],
		loopback: [22],
	},
	{
		match: /\bEVO ?4\b/i,
		maker: "Audient",
		from: "A",
		outputs: ["OUTPUT 1/2", "Loopback"],
		inputs: [...socketsOne("MIC/LINE", 2), ...LOOPBACK_IN],
		phonesFollow: true,
		loopback: [2],
	},
	{
		match: /\bEVO ?8\b/i,
		maker: "Audient",
		from: "M, A",
		outputs: [alsoPhones("OUTPUT 1/2", 1), alsoPhones("OUTPUT 3/4", 2), "Loopback"],
		inputs: [...socketsOne("MIC/LINE", 4), ...LOOPBACK_IN],
		phones: 2,
		loopback: [4],
	},
	{ match: /\biD(2\+?|4\+|22|24)(?!\d)/i, maker: "Audient" },

	// MARK: SSL
	{
		match: /\bSSL 2(?!\d|\+| ?MK)/i,
		maker: "SSL",
		from: "A",
		outputs: ["1/L 2/R"],
		ins: [4, 2],
		inputs: socketsOne("INPUT", 2),
	},
	{
		match: /\bSSL 2\+(?! ?MK)/i,
		maker: "SSL",
		from: "A",
		outputs: ["1/L 2/R", "3/4"],
		ins: [4, 2],
		inputs: socketsOne("INPUT", 2),
	},
	{
		match: /\bSSL 2\+ ?MK ?II/i,
		maker: "SSL",
		from: "A",
		outs: [6],
		outputs: ["1/L 2/R", "3/4"],
		ins: [8],
		inputs: socketsOne("INPUT", 2),
	},
	{ match: /\bSSL (12|18|2 ?MK ?II)\b/i, maker: "SSL" },

	// MARK: Steinberg and Yamaha. On a Mac their own driver stands between, and nobody has shown its order.
	{
		match: /\bUR22 ?mk ?II\b/i,
		maker: "Steinberg",
		from: "A",
		outputs: ["LINE OUT 1/2"],
		inputs: socketsOne("INPUT", 2),
	},
	{ match: /\bUR(12|22|28M|242|824|22C|24C|44C?|816C|-RT\d)(?! ?mk)\b|\bIXO\d*\b|\bAXR4/i, maker: "Steinberg" },
	{ match: /\bAG0?[368](MK2)?\b|\bZG0[12]\b/i, maker: "Yamaha" },

	// MARK: PreSonus and Apogee
	{
		match: /AudioBox 1818/i,
		maker: "PreSonus",
		from: "M",
		outs: [18],
		outputs: [null, null, null, alsoPhones("OUTPUT 7/8", 1)],
		phones: 6,
	},
	{
		// In its single mode; in the other the Mac sees three devices of two channels.
		match: /Revelator io ?44/i,
		maker: "PreSonus",
		from: "A",
		outputs: ["Playback", "Virtual A", "Virtual B"],
		inputs: [
			"MIC",
			"HEADSET MIC",
			...leftRight("LINE IN"),
			...leftRight("Stream Mix A"),
			...leftRight("Stream Mix B"),
		],
		loopback: [4, 6],
	},
	{
		match: /AudioBox (?!1818)|\bRevelator (?!io ?44)|PreSonus Studio|\bStudio (24c|26c?|68c?|1810c?|1824c?|192)\b|\bQuantum\b/i,
		maker: "PreSonus",
	},
	{ match: /\bDuet( \d| USB|$)|Symphony|^(Apogee )?(BOOM|ONE|Quartet|Element \d+)$/i, by: /Apogee/i, maker: "Apogee" },

	// MARK: Arturia and Native Instruments
	{
		match: /MiniFuse 1\b/i,
		maker: "Arturia",
		from: "M, A",
		outputs: ["OUTPUT 1/2", "Loopback"],
		inputs: ["INPUT 1", null, ...LOOPBACK_IN],
		phonesFollow: true,
		loopback: [2],
	},
	{
		match: /MiniFuse 2\b/i,
		maker: "Arturia",
		from: "M, A",
		outputs: ["OUTPUT 1/2", "Loopback"],
		inputs: [...socketsOne("INPUT", 2), ...LOOPBACK_IN],
		phonesFollow: true,
		loopback: [2],
	},
	{
		match: /MiniFuse 4\b/i,
		maker: "Arturia",
		from: "M, A",
		outputs: [alsoPhones("OUTPUT 1/2", 1), alsoPhones("OUTPUT 3/4", 2), "Loopback"],
		inputs: [...socketsOne("INPUT", 4), ...LOOPBACK_IN],
		phones: 2,
		loopback: [4],
	},
	{
		// Cue 1 and 2 are mixes for its two headphone sockets, which buttons on it choose from.
		match: /AudioFuse Studio/i,
		maker: "Arturia",
		from: "M",
		outs: [18, 10],
		outputs: ["Main", "Cue 1", "Cue 2", "AUX OUT", "S/PDIF", ...ADAT_OUT],
		ins: [20, 18, 10],
		inputs: [
			...socketsOne("INPUT", 4),
			...socketsOne("LINE/PHONO", 2, 5),
			...socketsOne("LINE", 2, 7),
			...leftRight("S/PDIF"),
			...ADAT_IN,
			...leftRight("Loopback"),
		],
		loopback: [18],
	},
	{ match: /AudioFuse(?! Studio)/i, maker: "Arturia" },
	{
		match: /Traktor Kontrol Z1/i,
		maker: "Native Instruments",
		from: "A",
		outputs: ["MAIN", "PHONES"],
		phones: 2,
	},
	{ match: /Komplete Audio|Traktor (Audio|Kontrol (?!Z1))|Audio \d+ DJ/i, maker: "Native Instruments" },

	// MARK: Behringer
	{
		match: /UMC202HD/i,
		maker: "Behringer",
		from: "A",
		outputs: ["OUT 1/2"],
		inputs: socketsOne("INPUT", 2),
	},
	{
		match: /UMC204HD/i,
		maker: "Behringer",
		from: "A",
		outputs: ["OUT 1/2 (A)", "OUT 3/4 (B)"],
		inputs: socketsOne("INPUT", 2),
	},
	{
		match: /UMC404HD/i,
		maker: "Behringer",
		from: "A",
		outputs: ["OUT 1/2 (A)", "OUT 3/4 (B)"],
		inputs: socketsOne("INPUT", 4),
	},
	{
		match: /FLOW ?8/i,
		maker: "Behringer",
		from: "A",
		modes: [
			{
				outputs: ["USB 1/2", "USB 3/4"],
				inputs: [...socketsOne("MIC", 4), ...socketsOne("LINE/INST", 4, 5), ...leftRight("MAIN / MON")],
				loopback: [8],
			},
			{ outputs: ["USB 1/2", "USB 3/4"], inputs: leftRight("MAIN / MON"), loopback: [0] },
		],
	},
	{ match: /UMC(?!20[24]HD|404HD)\d+|\bX32\b|\bX-?(LIVE|USB)\b|\bXR ?(12|16|18)\b|\bX18\b/i, maker: "Behringer" },

	// MARK: TASCAM, Roland, M-Audio, Zoom, Antelope, Allen & Heath
	{
		match: /US-2x2HR/i,
		maker: "TASCAM",
		from: "M, A",
		outputs: ["LINE OUT 1/2"],
		inputs: socketsOne("IN", 2),
	},
	{
		match: /US-4x4HR/i,
		maker: "TASCAM",
		from: "M",
		outputs: socketPairs("LINE OUT", 4),
	},
	{
		match: /US-16x08/i,
		maker: "TASCAM",
		from: "M",
		outputs: socketPairs("LINE OUT", 8),
		phonesFollow: true,
	},
	tascamModel(/\bModel ?12\b/i, 10),
	tascamModel(/\bModel ?16\b/i, 14),
	tascamModel(/\bModel ?24\b/i, 22),
	{ match: /\bUS-(?!2x2HR|4x4HR|16x08)\d|\bSERIES (102|208)i\b|\bModel ?2400\b|\bTASCAM\b/i, maker: "TASCAM" },
	{
		match: /\bRubix ?22\b/i,
		maker: "Roland",
		from: "M",
		outputs: ["OUTPUT 1/2"],
		inputs: ["INPUT 1L", "INPUT 2R"],
		phonesFollow: true,
	},
	{
		// A switch gives the headphones 1/2 or 3/4, on the Rubix44 too.
		match: /\bRubix ?24\b/i,
		maker: "Roland",
		from: "M",
		outputs: socketPairs("OUTPUT", 4),
		inputs: ["INPUT 1L", "INPUT 2R"],
	},
	{
		match: /\bRubix ?44\b/i,
		maker: "Roland",
		from: "M",
		outputs: socketPairs("OUTPUT", 4),
		inputs: ["INPUT 1L", "INPUT 2R", "INPUT 3L", "INPUT 4R"],
	},
	{
		// The last input pair is what the device itself plays.
		match: /QUAD-CAPTURE/i,
		maker: "Roland",
		from: "M, A",
		outs: [4, 2],
		outputs: ["OUTPUT 1/2", "COAXIAL 3/4"],
		ins: [6, 2],
		inputs: ["INPUT 1L", "INPUT 2R", ...socketsOne("COAXIAL", 2, 3), ...leftRight("MAIN")],
		loopback: [4],
	},
	{ match: /BRIDGE ?CAST|OCTA-CAPTURE|DUO-CAPTURE|STUDIO-CAPTURE|\bUA-\d+\b/i, maker: "Roland" },
	{ match: /\bAIR 192|\bM-Track\b|Fast Track|\bM-Audio\b/i, maker: "M-Audio" },
	{ match: /\bUAC-(2|8|232)\b|\bAMS-(22|24|44)\b|LiveTrak|\bL-(8|12|20R?)\b|\bZOOM\b/i, maker: "Zoom" },
	{ match: /\bZen ?(Go|Tour|Quadro)\b|\bDiscrete \d|\bOrion\b/i, maker: "Antelope Audio" },
	{
		// It says "USB" to all its outputs; its first four inputs are the microphones'.
		match: /\bZEDi-?10/i,
		maker: "Allen & Heath",
		from: "A",
		ins: [4],
		inputs: socketsOne("M", 4),
	},
	{ match: /\bZEDi-?8\b|\bZED-?\d|\bXone\b|\bQu-?\d+\b|\bSQ-?\d\b|\bCQ-?\d+/i, maker: "Allen & Heath" },
	{
		match: /R[OØ]DE ?Caster Pro II/i,
		maker: "RØDE",
		from: "A",
		modes: [
			{
				outputs: ["System", "Game", "Music", "Virtual A", "Virtual B"],
				inputs: [
					...leftRight("Main"),
					...socketsOne("Combo", 4),
					...leftRight("Bluetooth"),
					...leftRight("SMART Pads"),
					...leftRight("System"),
					...leftRight("Chat"),
					...leftRight("USB 2"),
				],
				loopback: [0, 10, 12, 14],
			},
			{
				outputs: ["System", "Game", "Music", "Virtual A", "Virtual B"],
				ins: [20],
				inputs: leftRight("Main"),
				loopback: [0],
			},
		],
	},

	// MARK: DJ mixers and controllers. What a mixer sends over USB is chosen on it or in its settings program.
	{ match: /\bDJM-|\bDDJ-|\bXDJ-|\bOPUS-QUAD\b|\bOMNIS-DUO\b|\bINTERFACE 2\b/i, maker: "Pioneer DJ / AlphaTheta" },
	{ match: /\bRane\b|\bSL ?[1234]\b|\bSEVENTY|\bSIXTY-|\bTTM ?\d/i, maker: "Rane" },
	{ match: /\bDenon DJ\b|\bDN-|\bMC[67]000|\bMCX8000|\bX18[05]0 ?PRIME\b|\bPRIME (2|4|GO)\b/i, maker: "Denon DJ" },
];
