// What drives a design: how many watts it takes for how loud, which amplifiers have them, what a cable takes away, and the load
// a matrix connection makes.
//
// Cables: canare.co.jp/products/cables, "4心スピーカケーブル" (the 2S cables of older lists are no longer there). Its Ω/100 m are of
// one of the four wires. Two go there and two come back, side by side: half of it each way, so that there and back together
// have just the printed figure.
// Amplifiers, watts for each channel, from the makers' own pages: fostex.jp/products/ap05mk2, ap20d, ap25; denon.com/ja-jp,
// "詳細と仕様" of PMA-600NE, PMA-900HNE, PMA-1700NE; jp.yamaha.com, A-S1200 and the PX series (bursts of 20 ms); crownaudio.com,
// data sheet of the XLS DriveCore 2 series. `least` is the lowest load the maker names watts or a load for.

/** Name: {mm2 of copper each way, ohms of 100 m there and back}. Thinnest first. */
const SPEAKER_CABLES = {
	"4S6": { mm2: 1, ohms: 3.7, thick: 6.4 },
	"4S8": { mm2: 2.5, ohms: 1.5, thick: 8.3 },
	"4S10F": { mm2: 3.5, ohms: 1.1, thick: 9.6 },
	"4S11": { mm2: 4.3, ohms: 0.9, thick: 10.7 },
	"4S12F": { mm2: 5.6, ohms: 0.7, thick: 11.6 },
	"4S14F": { mm2: 8, ohms: 0.5, thick: 14 },
};
/** [name, "home" or "pa", watts at 8 Ω, at 4 Ω, lowest load, digital (class D), minus terminals not joined inside, as FOSTEX says
 * of its own and YAMAHA's balanced outputs have it] */
const AMPLIFIERS = [
	["FOSTEX AP05mk2", "home", 5, null, 8, true, true],
	["FOSTEX AP20d", "home", 12, 20, 4, true, true],
	["FOSTEX AP25", "home", 17, 25, 4, true, true],
	["DENON PMA-600NE", "home", 45, 70, 4, false, false],
	["DENON PMA-900HNE", "home", 50, 85, 4, false, false],
	["DENON PMA-1700NE", "home", 70, 140, 4, false, false],
	["YAMAHA A-S1200", "home", 90, 150, 4, false, false],
	["CROWN XLS 1002", "pa", 215, 350, 2, true, false],
	["YAMAHA PX3", "pa", 300, 500, 2, true, true],
	["CROWN XLS 1502", "pa", 300, 525, 2, true, false],
	["CROWN XLS 2002", "pa", 375, 650, 2, true, false],
	["CROWN XLS 2502", "pa", 440, 775, 2, true, false],
	["YAMAHA PX5", "pa", 500, 800, 2, true, true],
	["YAMAHA PX8", "pa", 800, 1050, 2, true, true],
	["YAMAHA PX10", "pa", 1000, 1200, 2, true, true],
].map(([name, use, w8, w4, least, digital, apart]) => ({ name, use, w8, w4, least, digital, apart }));

/** How far above its average music's peaks are allowed for, as an amplifier's rated watts count: 15 dB, 3 of which a sine has itself. */
const MUSIC_ROOM = 12;
/** A cable may take this much of the level, in dB, before a thicker one is advised. */
const CABLE_LIMIT = 0.2;
/** What an amplifier itself stands in the way with: a damping factor of 200 at 8 Ω, as the makers above name or better. */
const AMPLIFIER_OHMS = 0.04;

/** The watts an amplifier has for a loudspeaker named `ohms`: between its two figures by the current, or null below its lowest load. */
function wattsInto({ w8, w4, least }, ohms) {
	if (ohms < least * 0.95) return null;
	if (ohms >= 8 || !w4) return (w8 * 8) / Math.max(8, ohms);
	const share = Math.min(1, 8 / ohms - 1);
	return w8 + (w4 - w8) * share;
}

/** Ohms of a cable there and back. */
const cableOhms = ({ cable, cord }) => (SPEAKER_CABLES[cable].ohms * cord) / 100;
/** What `ohms` before a load take away of its volts, in dB. */
const lossBefore = (ohms, load) => -inDecibels(cAbs(cDiv(load, cAdd(load, [ohms, 0]))));

/**
 * What each amplifier of a design has to drive: one for all, or one for each way. {name, nominal and lowest Ω, sens: dB for 2.83 V
 * at 1 m, need: the watts for the wanted level, most: what the units bear, tooMany, can: the average level they reach at the
 * listener}.
 */
function drivenLoads(result, figures) {
	const { design, ways, freqs, z, nominal } = result;
	const { net, cab } = design;
	const two = cab.made > 1 ? 10 * Math.log10(2) : 0;
	const lose = 20 * Math.log10(net.far);
	const judge = (load) => {
		const wanted = net.loud + MUSIC_ROOM + lose - two;
		const watts = (level) => (8 / load.nominal) * 10 ** ((level - load.sens) / 10);
		const need = watts(wanted);
		const can = load.most ? net.loud + 10 * Math.log10(load.most / need) : null;
		return { ...load, need, tooMany: load.most ? load.most * 2 : null, can };
	};
	const lowestOf = (curve) => Math.min(...curve.filter((_, i) => freqs[i] >= 20 && freqs[i] <= 20_000).map(cAbs));
	const bears = ({ solved, way }) => (solved.values.pe ? solved.values.pe * way.count : null);
	if (z || ways.length === 1)
		return [
			judge({
				way: null,
				nominal,
				lowest: lowestOf(z ?? ways[0].z),
				sens: figures.whole.sensitivity,
				// Music has its watts below: the lowest way's units bear most of them.
				most: bears(ways[0]),
			}),
		];
	return ways.map((one, i) => {
		const { filters, way, solved } = one;
		const inLine = seriesCount(way.count, way.wire);
		const low = Math.max(filters.hp ? filters.hp.f * 1.2 : 0, solved.values.fs ?? 40, 40);
		const high = Math.min(filters.lp ? filters.lp.f / 1.2 : 8000, 8000);
		const some = one.h.filter(
			(_, k) => freqs[k] >= Math.min(low, high) * 0.98 && freqs[k] <= Math.max(low, high) * 1.02,
		);
		const sens =
			some.reduce((sum, h) => sum + inDecibels((cAbs(h) * 2.83) / HEARING_THRESHOLD), 0) / Math.max(1, some.length);
		return judge({
			way: i,
			nominal: ((solved.values.z ?? 8) * inLine * inLine) / way.count,
			lowest: lowestOf(one.seen),
			sens,
			most: bears(one),
		});
	});
}

/** Amplifiers for a load, nearest first: {…amplifier, watts, fits: "good", "few" or "many"}; those it is too low for are left out. */
function amplifiersFor({ nominal, need, tooMany }, count = 5) {
	const use = (tooMany ?? 0) >= 200 ? "pa" : "home";
	const low = Math.min(need, tooMany ?? Infinity);
	const high = Math.max(tooMany ?? need * 8, low);
	const aim = Math.log(Math.sqrt(low * high));
	return AMPLIFIERS.flatMap((one) => {
		const watts = wattsInto(one, nominal);
		if (watts === null) return [];
		const fits = watts < low * 0.8 ? "few" : watts > high * 1.05 ? "many" : "good";
		return [
			{
				...one,
				watts,
				fits,
				away: Math.abs(Math.log(watts) - aim) + (fits === "few" ? 1 : 0) + (one.use === use ? 0 : 0.7),
			},
		];
	})
		.sort((a, b) => a.away - b.away)
		.slice(0, count)
		.sort((a, b) => a.watts - b.watts);
}

/**
 * What a cable does before a design: {ohms, loss: dB at the nominal impedance, tilt: by how many dB the level comes to differ
 * between tones, damping: the factor at the loudspeaker, q: the bass unit's Qts without and with it}.
 */
function cableEffect(result, net = result.design.net) {
	const { freqs, z, ways, nominal, motor } = result;
	const ohms = cableOhms(net);
	const seen = z ?? ways[0].z;
	const losses = seen.filter((_, i) => freqs[i] >= 20 && freqs[i] <= 20_000).map((load) => lossBefore(ohms, load));
	const { qes, qms, re } = motor ?? {};
	const whole = (more) => {
		const electric = qes * (1 + more / re);
		return (electric * qms) / (electric + qms);
	};
	return {
		ohms,
		loss: lossBefore(ohms, [nominal, 0]),
		tilt: Math.max(...losses) - Math.min(...losses),
		damping: nominal / (ohms + AMPLIFIER_OHMS),
		q: motor ? [whole(AMPLIFIER_OHMS), whole(AMPLIFIER_OHMS + ohms)] : null,
	};
}
/** The thinnest cable that stays within the limit over this length before `nominal` ohms, or null when none does. */
const cableFor = (nominal, cord) =>
	Object.keys(SPEAKER_CABLES).find((cable) => lossBefore(cableOhms({ cable, cord }), [nominal, 0]) <= CABLE_LIMIT) ??
	null;
/** How long this cable may be before `nominal` ohms, in m. */
const cableReach = (cable, nominal) => ((10 ** (CABLE_LIMIT / 20) - 1) * nominal * 100) / SPEAKER_CABLES[cable].ohms;

/**
 * Two units in a row between the two red terminals, the second turned round: each gets half of what left and right differ by.
 * What a channel sees at worst, when the two are opposite: its volts drive one unit's ohms; beside the usual loudspeaker's both.
 */
const matrixLoads = (ohms, front) => ({ alone: ohms, beside: (ohms * front) / (ohms + front) });
