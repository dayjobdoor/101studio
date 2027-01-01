// The loudspeaker designer's calculations against closed forms and published values: node --test studio/test/speaker.test.mjs
// Small, "Direct-Radiator Loudspeaker System Analysis" (closed and vented boxes); Linkwitz-Riley and Butterworth tables.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { CORE } from "../parts.mjs";

const core = [...CORE, "speaker/catalog.js", "speaker/words.js", "speaker/known-cabinets.js"]
	.map((f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8"))
	.join("\n");
const names =
	`bandpassAlignment baffleAt boardVolume bestPolarity cabinetBoards cabinetCurves cabinetSize cAbs cAdd cleanDesign
computeDesign deepestTuning designFigures edgesAt filterAt filterElements fitLadder frequencyGrid groupDelay idealWay inDecibels levelPads
loudest midbandLevel minimumPhase motorOf nearestValue nestBoards padElements parseDataSheet parseMeasured passiveTuning passiveWeight
peakElement portEnd portEnds portLength portTuning rectangleEnd airAlong airInBox airOfCut powerShares sealedFigures sealedVolume solveLadder solveUnit standingWaves stepAt stepElement stepResponse UNIT_CATALOG catalogUnit unitVolume ventedAlignment
zobelElement ductPieces ductThroat nagaokaHorn nagaokaPipe nagaokaThroat hornCross drivenLoads amplifiersFor wattsInto AMPLIFIERS
cableEffect cableFor cableOhms SPEAKER_CABLES matrixLoads KNOWN_CABINETS knownCabinetIds knownDesign`.split(/\s+/);
const studio = new Function("SPEAKER_FREQS", `${core}\nreturn {${names}}`)(
	Array.from({ length: 400 }, (_, i) => 8 * 3000 ** (i / 399)),
);
const { cAbs, inDecibels, frequencyGrid } = studio;

const near = (value, wanted, by, what = "") =>
	assert.ok(Math.abs(value - wanted) <= by, `${what} ${value} is not within ${by} of ${wanted}`);
const decibels = (curve) => curve.map((h) => inDecibels(cAbs(h) / 2e-5));
const db = (value) => inDecibels(cAbs(value));
/** Fs 40 Hz, Vas 200 L, 855 cm², 5.8 Ω, no coil inductance; the Q as asked. */
const motorWith = (qts, qms = 5) =>
	studio.motorOf(studio.solveUnit({ fs: 40, qts, qms, vas: 200, sd: 855, re: 5.8 }).si);
const GRID = frequencyGrid(5, 20_000, 1200);
const LOSSLESS = 1e7;

it("a sealed box raises resonance and Q by the root of 1 + Vas/Vb", () => {
	const { fc, qtc } = studio.sealedFigures(motorWith(0.4), 100);
	near(fc, 69.282, 0.001);
	near(qtc, 0.69282, 0.00001);
});
it("a sealed box plays its resonance at Qtc times the midband level, within 0.01 dB", () => {
	const motor = motorWith(0.4);
	const { h } = studio.cabinetCurves(motor, { type: "sealed", vb: 100 }, [69.282]);
	near(decibels(h)[0] - studio.midbandLevel(motor, 1), 20 * Math.log10(0.69282), 0.01);
});
it("suggests the sealed volume for a Butterworth response", () => {
	near(studio.sealedVolume(motorWith(0.4), Math.SQRT1_2), 94.12, 0.01);
});
it("offers no sealed volume for a Q the unit alone already exceeds", () => {
	assert.equal(studio.sealedVolume(motorWith(0.8), 0.7), null);
});
it("a unit of Qts 0.383 without leaks gets the B4 alignment: Vb = Vas/1.414 tuned to Fs", () => {
	const { name, vb, fb } = studio.ventedAlignment(motorWith(0.38268), LOSSLESS);
	assert.equal(name, "B4");
	near(vb, 141.42, 0.1);
	near(fb, 40, 0.02);
});
it("the B4 alignment is 3 dB down at Fs, within 0.2 %", () => {
	const motor = motorWith(0.38268);
	const { h } = studio.cabinetCurves(motor, { type: "vented", vb: 141.42, fb: 40, ql: LOSSLESS }, GRID);
	near(studio.edgesAt(GRID, decibels(h), studio.midbandLevel(motor, 1), 3.0103).low, 40, 0.08);
});
it("with leaks of QL 7, B4 belongs to Qts 0.405 and Vas/Vb 1.061, as in Small's table", () => {
	const { vb, fb } = studio.ventedAlignment(motorWith(0.4048), 7);
	near(200 / vb, 1.061, 0.005);
	near(fb, 40, 0.05);
});
it("a small Qts gets a QB3 box without a peak", () => {
	const motor = motorWith(0.28);
	const flat = studio.ventedAlignment(motor, 7);
	const { h } = studio.cabinetCurves(motor, { type: "vented", ...flat, ql: 7 }, GRID);
	assert.equal(flat.name, "QB3");
	assert.ok(Math.max(...decibels(h)) - studio.midbandLevel(motor, 1) < 0.02);
});
it("a large Qts gets a C4 box whose ripple stays below 1 dB", () => {
	const motor = motorWith(0.55);
	const flat = studio.ventedAlignment(motor, 7);
	const { h } = studio.cabinetCurves(motor, { type: "vented", ...flat, ql: 7 }, GRID);
	assert.equal(flat.name, "C4");
	assert.ok(Math.max(...decibels(h)) - studio.midbandLevel(motor, 1) < 1);
});
it("the midband level follows Small's efficiency, within 0.1 dB", () => {
	// 4π²/c³ · Fs³Vas/Qes for 40 Hz, 200 L, Qes 0.5 is 2.5 %: 96.2 dB for 1 W, which is 2.408 V on 5.8 Ω.
	const unit = studio.solveUnit({ fs: 40, qes: 0.5, qms: 5, vas: 200, sd: 855, re: 5.8 });
	near(unit.efficiency, 0.025, 0.0001);
	near(studio.midbandLevel(studio.motorOf(unit.si), 2.408), 112.2 + 10 * Math.log10(0.025), 0.1);
});
it("a bandpass for 0 dB of gain is as loud as the unit, even around its tuning", () => {
	const motor = motorWith(0.4);
	const box = { type: "bandpass", ...studio.bandpassAlignment(motor, Math.SQRT1_2, 0), ql: 0 };
	const { h } = studio.cabinetCurves(motor, box, GRID);
	const levels = decibels(h);
	const { low, high } = studio.edgesAt(GRID, levels, studio.midbandLevel(motor, 1), 3);
	near(Math.max(...levels), studio.midbandLevel(motor, 1), 0.02);
	near(Math.sqrt(low * high), box.fb, 0.2);
});
it("weights bring a passive radiator to the wanted tuning, where the cone rests", () => {
	const pr = { n: 1, sd: 855, vas: 250, fs: 22, qms: 8 };
	const add = studio.passiveWeight(pr, 120, 32);
	near(studio.passiveTuning({ ...pr, add }, 120), 32, 0.001);
	const { x } = studio.cabinetCurves(
		motorWith(0.35),
		{ type: "passive", vb: 120, fb: 32, ql: 50, pr: { ...pr, add } },
		frequencyGrid(25, 45, 400),
	);
	near(frequencyGrid(25, 45, 400)[x.indexOf(Math.min(...x))], 32, 0.7);
});
it("the port's length agrees with the usual formula for centimeters and liters, within 2 mm", () => {
	// Lv = 23562.5 D²/(Fb² Vb) - 0.732 D for 10 cm, 35 Hz and 100 L: 11.91 cm.
	near(studio.portLength({ shape: "round", d: 10, n: 1 }, 100, 35), 11.91, 0.2);
});
it("at the resonance of a sealed box the impedance is Re (1 + Qms/Qes)", () => {
	const motor = studio.motorOf(studio.solveUnit({ fs: 40, qes: 0.5, qms: 5, vas: 200, sd: 855, re: 5.8 }).si);
	const { z } = studio.cabinetCurves(motor, { type: "sealed", vb: 100 }, [40 * Math.sqrt(3)]);
	near(cAbs(z[0]), 5.8 * 11, 0.01);
});
it("a bare pipe a quarter wave long holds the cone still", () => {
	const line = { shape: "line", len: 2, s1: 855, s2: 855, vc: 0 };
	const freqs = frequencyGrid(25, 60, 600);
	const { x } = studio.cabinetCurves(motorWith(0.4), { type: "tl", fill: 0, line }, freqs);
	// 343.2 / 4 / (2 m + 0.85 radii of 16.5 cm)
	near(freqs[x.indexOf(Math.min(...x))], 40.1, 1);
});
it("below resonance the loudest level is what the cone can displace", () => {
	const design = studio.cleanDesign({
		units: [{ id: "a", ts: { fs: 40, qes: 0.4, qms: 6, vas: 170, sd: 855, re: 5.4, xmax: 8, pe: 5000 } }],
		ways: [{ unit: "a" }],
		box: { type: "sealed", vb: 200 },
	});
	const { levels, by } = studio.loudest(studio.computeDesign(design, [29.9, 30, 30.1]), false);
	// p = ρω²·Sd·Xmax / 2πr / √2 at 30 Hz: 3.29 Pa.
	near(levels[1], 104.33, 0.05);
	assert.equal(by[1], "x");
});
it("two units in parallel are 6 dB louder at half the ohms", () => {
	const { si } = studio.solveUnit({ fs: 40, qts: 0.4, qms: 5, vas: 200, sd: 855, re: 5.8 });
	const [one, two] = [studio.motorOf(si), studio.motorOf(si, 2)];
	near(studio.midbandLevel(two, 1) - studio.midbandLevel(one, 1), 6.02, 0.01);
	near(two.re, 2.9, 1e-9);
});
it("four units, two and two in series, keep the ohms of one", () => {
	near(
		studio.motorOf(studio.solveUnit({ fs: 40, qts: 0.4, qms: 5, vas: 200, sd: 855, re: 5.8, z: 8 }).si, 4, "mixed").z,
		8,
		1e-9,
	);
});

const values = (elements) =>
	elements.map(({ parts: [{ k, v }] }) => `${k} ${(v * (k === "L" ? 1e3 : 1e6)).toFixed(2)}`);
it("finds the published parts of a Linkwitz-Riley low pass of 24 dB: 8 Ω, 1 kHz", () => {
	// 0.3000 R/f, 0.2533/Rf, 0.1500 R/f, 0.0563/Rf
	assert.deepEqual(values(studio.filterElements("lr", 4, 1000, false, 8, "lp")), [
		"L 2.40",
		"C 31.65",
		"L 1.20",
		"C 7.03",
	]);
});
it("finds the published parts of a Linkwitz-Riley high pass of 24 dB: 8 Ω, 1 kHz", () => {
	// 0.0844/Rf, 0.1000 R/f, 0.1688/Rf, 0.4501 R/f
	assert.deepEqual(values(studio.filterElements("lr", 4, 1000, true, 8, "hp")), [
		"C 10.55",
		"L 0.80",
		"C 21.10",
		"L 3.60",
	]);
});
it("finds the published parts of a Butterworth low pass of 18 dB: 8 Ω, 1 kHz", () => {
	// 0.2387 R/f, 0.2122/Rf, 0.0796 R/f
	assert.deepEqual(values(studio.filterElements("bw", 3, 1000, false, 8, "lp")), ["L 1.91", "C 26.53", "L 0.64"]);
});
for (const [kind, order] of [
	["bw", 1],
	["bw", 2],
	["bw", 3],
	["bw", 4],
	["lr", 2],
	["lr", 4],
	["be", 2],
	["be", 3],
	["be", 4],
])
	it(`the parts of ${kind} ${order * 6} dB do into a resistor what the ideal filter does`, () => {
		for (const high of [false, true]) {
			const elements = studio.filterElements(kind, order, 1000, high, 6, "x");
			for (const f of [150, 700, 1000, 1500, 6000])
				near(
					db(studio.solveLadder(elements, f, [6, 0]).through),
					db(studio.filterAt(kind, order, 1000, high, f)),
					0.001,
					`${high} ${f} Hz`,
				);
		}
	});
const sum = (kind, order, f, turn) => {
	const [low, high] = [false, true].map((side) => studio.filterAt(kind, order, 1000, side, f));
	return db(
		studio.cAdd(
			low,
			high.map((value) => value * turn),
		),
	);
};
it("Linkwitz-Riley of 24 dB adds up flat", () => {
	for (const f of [200, 700, 1000, 1400, 5000]) near(sum("lr", 4, f, 1), 0, 1e-9, `${f} Hz`);
});
it("Linkwitz-Riley of 12 dB adds up flat with one way turned round", () => {
	for (const f of [200, 700, 1000, 1400, 5000]) near(sum("lr", 2, f, -1), 0, 1e-9, `${f} Hz`);
});
it("Butterworth of 18 dB adds up flat", () => {
	for (const f of [200, 700, 1000, 1400, 5000]) near(sum("bw", 3, f, 1), 0, 1e-9, `${f} Hz`);
});
it("Bessel filters are 3 dB down at their corner", () => {
	for (const order of [2, 3, 4]) near(db(studio.filterAt("be", order, 1000, false, 1000)), -3.0103, 0.0001);
});
it("a pad of 6 dB for 8 Ω is 4 Ω and 8 Ω, and still looks like 8 Ω", () => {
	const pad = studio.padElements(-6.0206, 8);
	near(pad[0].parts[0].v, 4, 0.001);
	near(pad[1].parts[0].v, 8, 0.001);
	near(cAbs(studio.solveLadder(pad, 1000, [8, 0]).z), 8, 1e-9);
});
it("the Zobel part leaves nothing but Re of a coil", () => {
	for (const f of [100, 1000, 15_000])
		near(
			cAbs(studio.solveLadder([studio.zobelElement(6, 0.6e-3)], f, [6, 2 * Math.PI * f * 0.6e-3]).z),
			6,
			1e-9,
			`${f} Hz`,
		);
});
it("the resonance part leaves nothing but Re of a unit without a coil's rise", () => {
	const unit = { fs: 60, qes: 0.5, qms: 4, vas: 30, sd: 220, re: 6 };
	const freqs = [20, 45, 60, 90, 500];
	const { z } = studio.cabinetCurves(studio.motorOf(studio.solveUnit(unit).si), { type: "open" }, freqs);
	for (const [i, f] of freqs.entries())
		near(cAbs(studio.solveLadder([studio.peakElement(unit)], f, z[i]).z), 6, 1e-6, `${f} Hz`);
});
it("fitted parts come closer to the ideal filter than the textbook's do with a real unit", () => {
	const load = (f) => [5.6, 2 * Math.PI * f * 0.5e-3];
	const way = { lp: { kind: "lr", order: 4, f: 1500 } };
	const off = (elements) =>
		frequencyGrid(300, 3000, 30).reduce(
			(worst, f) =>
				Math.max(
					worst,
					Math.abs(db(studio.solveLadder(elements, f, load(f)).through) - db(studio.idealWay(way, f))),
				),
			0,
		);
	const parts = () => studio.filterElements("lr", 4, 1500, false, 5.6, "lp");
	assert.ok(
		off(studio.fitLadder(parts(), way, load)) < off(parts()) * 0.8,
		`${off(studio.fitLadder(parts(), way, load))} of ${off(parts())} dB`,
	);
});
it("rounds parts to the nearest value of a series by ratio", () => {
	assert.deepEqual(
		[
			studio.nearestValue(4.4e-6, "E12"),
			studio.nearestValue(4.4e-6, "E24"),
			studio.nearestValue(9.7, "E12"),
			studio.nearestValue(4.4e-6, "exact"),
		],
		[4.7e-6, 4.3e-6, 10, 4.4e-6],
	);
});
it("the watts of all resistors and the unit are the watts the amplifier gives", () => {
	const elements = [
		...studio.filterElements("lr", 4, 1200, true, 6, "hp"),
		...studio.padElements(-5, 6),
		studio.zobelElement(5.8, 0.3e-3),
	];
	for (const element of elements) for (const part of element.parts) if (part.k === "L") part.r = 0.3;
	const load = [5.8, 4];
	const { through, z, watts } = studio.solveLadder(elements, 1700, load, true);
	const taken =
		Object.values(watts).reduce((all, one) => all + one, 0) + (cAbs(through) ** 2 * load[0]) / cAbs(load) ** 2;
	near(taken, z[0] / cAbs(z) ** 2, 1e-12);
});

it("finds the phase of a minimum-phase system from its level, within half a degree", () => {
	const freqs = frequencyGrid(10, 40_000, 400);
	const phase = studio.minimumPhase(
		freqs,
		freqs.map((f) => -10 * Math.log10(1 + (f / 1000) ** 2)),
	);
	for (const f of [100, 1000, 9000])
		near(
			(phase[freqs.findIndex((one) => one >= f)] * 180) / Math.PI,
			(-Math.atan(freqs.find((one) => one >= f) / 1000) * 180) / Math.PI,
			0.5,
			`${f} Hz`,
		);
});
it("a critically damped box answers a step with e^-wt (1 - wt), within 0.02", () => {
	const w = 2 * Math.PI * 60;
	const freqs = frequencyGrid(3, 24_000, 700);
	const curve = freqs.map((f) => {
		const s = (2 * Math.PI * f) / w;
		// s² / (s + 1)² at s = j·f/fc
		const [re, im] = [1 - s * s, 2 * s];
		const d = re * re + im * im;
		return [(-s * s * re) / d, (s * s * im) / d];
	});
	const step = studio.stepResponse(freqs, curve, 48_000, 16_384);
	for (const t of [0.001, 0.003, 0.006, 0.012])
		near(step[Math.round(t * 48_000)], Math.exp(-w * t) * (1 - w * t), 0.02, `${t} s`);
});
it("a pure delay has the same group delay everywhere", () => {
	const freqs = frequencyGrid(20, 2000, 300);
	const delays = studio.groupDelay(
		freqs,
		freqs.map((f) => [Math.cos(2 * Math.PI * f * 0.002), -Math.sin(2 * Math.PI * f * 0.002)]),
	);
	near(Math.max(...delays), 0.002, 1e-6);
	near(Math.min(...delays), 0.002, 1e-6);
});
it("a free-standing front loses 6 dB below its step, 3 dB at 115 m/s by its width", () => {
	near(db(studio.baffleAt(0.25, 460)), -3.01, 0.01);
	near(db(studio.baffleAt(0.25, 5)), -6.02, 0.01);
	near(db(studio.baffleAt(0.25, 30_000)), 0, 0.01);
});

it("the step's coil and resistor make a front that stands free flat again, 6 dB down, within 0.05 dB", () => {
	// (1/2 + jx)/(1 + jx) of the front times (1 + jx)/(1 + 2jx) of the parts is 1/2.
	for (const [width, ohms] of [
		[0.3, 8],
		[0.18, 4],
	]) {
		const step = [studio.stepElement(115 / width, 6, ohms)];
		for (const f of frequencyGrid(10, 20_000, 200))
			near(
				db(studio.solveLadder(step, f, [ohms, 0]).through) + db(studio.baffleAt(width, f)),
				-6.02,
				0.05,
				`${width} m, ${f} Hz`,
			);
	}
});
for (const wanted of [2, 4, 6, 9])
	it(`a step of ${wanted} dB takes half of it at the corner and all of it far above`, () => {
		const step = [studio.stepElement(400, wanted, 8)];
		const at = (f) => db(studio.solveLadder(step, f, [8, 0]).through);
		near(at(4), 0, 0.01);
		near(at(400), -wanted / 2, 0.001);
		near(at(40_000), -wanted, 0.01);
	});

it("computes the figures a data sheet leaves out", () => {
	const { values, complete } = studio.solveUnit({ fs: 40, qes: 0.4, qms: 6, mms: 120, sd: 855, re: 5.5 });
	assert.equal(complete, true);
	near(values.qts, 0.375, 0.001);
	near(values.cms, 0.13193, 0.0001);
	near(values.vas, 136.77, 0.1);
	near(values.bl, 20.364, 0.01);
});
it("names a coil's ohms by the nearest name, of which it measures about 0.8", () => {
	const named = (re) => studio.solveUnit({ re }).values.z;
	assert.deepEqual([3.2, 4.2, 5.2, 6.4, 7.6, 7.8, 8.8, 10, 12.8].map(named), [4, 4, 8, 8, 8, 8, 8, 16, 16]);
});
it("lists what a unit lacks for a cabinet", () => {
	assert.deepEqual(studio.solveUnit({ fs: 40, qes: 0.4, z: 8 }).missing, ["qms", "vas", "sd"]);
	assert.deepEqual(studio.solveUnit({ fs: 40, qes: 0.4, qms: 6, mms: 120, sd: 855, re: 5.5 }).missing, []);
});
it("points at figures that contradict each other", () => {
	const { problems } = studio.solveUnit({ fs: 40, qts: 0.5, qes: 0.4, qms: 6, vas: 170, sd: 855, re: 5.5, bl: 40 });
	assert.deepEqual(
		problems.map(({ key }) => key),
		["qts", "bl"],
	);
});
it("finds nothing to say about figures that agree", () => {
	assert.deepEqual(
		studio.solveUnit({
			fs: 40,
			qts: 0.375,
			qes: 0.4,
			qms: 6,
			vas: 137,
			mms: 120,
			cms: 0.132,
			bl: 20.4,
			sd: 855,
			re: 5.5,
		}).problems,
		[],
	);
});
it("leaves out a figure that can't be meant", () => {
	const { values, problems } = studio.solveUnit({ fs: 40, sd: 0.0855 });
	assert.equal(values.sd, undefined);
	assert.deepEqual(
		problems.map(({ key }) => key),
		["sd"],
	);
});

const SHEETS = {
	"one figure to a line, with notes in brackets": [
		"Nominal Diameter 380 mm (15 in)\nNominal Impedance 8 Ω\nPower Handling (AES) 1,000 W\nSensitivity (1W/1m) 97 dB\nFrequency Range 38 - 1500 Hz\nFs: 38.5 Hz\nXmax ± 8.5 mm\nVoice coil diameter 100 mm",
		{ size: 14.9606, z: 8, pe: 1000, spl: 97, fhi: 1500, fs: 38.5, xmax: 8.5 },
	],
	"names in one row, figures in another place of it": [
		"Qts / Qes / Qms 0.33 / 0.35 / 5.8",
		{ qts: 0.33, qes: 0.35, qms: 5.8 },
	],
	"values below their names, as a table is copied": ["Vas\n142 dm³\nSd\n855 cm²", { vas: 142, sd: 855 }],
	"decimal commas": ["Fs 38,5 Hz; Qts 0,33; Mms 118,4 g", { fs: 38.5, qts: 0.33, mms: 118.4 }],
	"American units": [
		"Vas 5.0 ft3\nSd 132.5 sq in\nXmax 0.33 in\nBL 21 N/A",
		{ vas: 141.584, sd: 854.837, xmax: 8.382, bl: 21 },
	],
	"compliance and mass in SI": ["Cms 1.45e-4 m/N, Mms 0.118 kg", { cms: 0.145, mms: 118 }],
	"Japanese names": [
		"最低共振周波数 45Hz\n等価容積 24 L\n口径 16 cm\n直流抵抗 5.8 Ω\n出力音圧レベル 88 dB",
		{ fs: 45, vas: 24, size: 6.29921, re: 5.8, spl: 88 },
	],
};
for (const [what, [text, figures]] of Object.entries(SHEETS))
	it(`reads a data sheet with ${what}`, () => assert.deepEqual(studio.parseDataSheet(text).figures, figures));
it("turns the level for 1 W on 4 Ω into the one for 2.83 V", () => {
	assert.equal(studio.parseDataSheet("Impedance 4 ohm\nSensitivity 90 dB 1W/1m").figures.spl, 93);
});
it("finds nothing in a text without figures", () => {
	assert.equal(studio.parseDataSheet("A 15 inch loudspeaker for 101 uses.\nCall 555 1234").read, 0);
});
it("reads a measured curve with comments, names and a phase", () => {
	const { f, v, p } = studio.parseMeasured(
		"* a comment\nFreq SPL Phase\n20 80 170\n40 86 -175\n80 90 -90\n160 90 0\n320 89 20\n",
	);
	assert.deepEqual([f.length, f[0], f.at(-1), v[0], p[1]], [5, 20, 320, 80, 185]);
});
it("reads a measured curve with decimal commas", () => {
	assert.deepEqual(
		studio.parseMeasured("20,0;6,1\n40,0;7,5\n80,0;30,2\n160,0;8\n320,0;6,3").v,
		[6.1, 7.5, 30.2, 8, 6.3],
	);
});
it("refuses a file that is no measurement", () => {
	assert.throws(() => studio.parseMeasured("Dear customer,\n1 unit\nthank you"));
});

const CAB = { shape: "third", t: 18, front: 1, brace: 0 };
it("the inside holds the wanted air besides units and ports", () => {
	const { inner, net } = studio.cabinetSize(
		{ liters: 120, taken: 8 },
		{ ...CAB, brace: 2 },
		{ h: 80, length: 250, w: 0 },
	);
	near(net, 120, 0.05);
	// 2 braces of 45 % wood and the slot with its board lie in the air too; 18 of its 250 mm are the front board.
	near((inner.w * inner.h * inner.d - 2 * 0.45 * inner.w * inner.d * 18 - inner.w * 98 * 232) / 1e6, 128, 0.05);
});
it("a slot narrower than the cabinet takes its air and its three boards, which close it", () => {
	const slot = { h: 80, length: 250, w: 200 };
	const cab = { ...CAB, front: 2 };
	const size = studio.cabinetSize({ liters: 120, taken: 8 }, cab, slot);
	const boards = Object.fromEntries(studio.cabinetBoards(size, cab, { slot }).map((board) => [board.name, board]));
	// The board above lies on both sides: 200 + 2 × 18 wide, and 250 - 2 × 18 long behind the front.
	assert.deepEqual([boards.slot.a, boards.slot.b, boards.slot.n], [236, 214, 1]);
	assert.deepEqual([boards.slotside.a, boards.slotside.b, boards.slotside.n], [214, 80, 2]);
	const wood = (236 * 18 + 2 * 18 * 80) * 214;
	near(size.gross - size.net - 8, (200 * 80 * 214 + wood) / 1e6, 0.001);
});
it("the sides of a slot too long for the cabinet end where its board does", () => {
	const slot = { h: 80, length: 900, w: 200 };
	const size = studio.cabinetSize({ liters: 120, taken: 8 }, CAB, slot);
	const boards = studio.cabinetBoards(size, CAB, { slot });
	near(boards.find(({ name }) => name === "slotside").a, size.inner.d - 40, 0.5);
});
it("the boards are just the wood between the outer and the inner measures", () => {
	const cab = { ...CAB, front: 2 };
	const size = studio.cabinetSize({ liters: 120, taken: 8 }, cab);
	const { inner, outer } = size;
	near(
		studio.boardVolume(studio.cabinetBoards(size, cab), 18),
		(outer.w * outer.h * outer.d - inner.w * inner.h * inner.d) / 1e6,
		0.1,
	);
});
it("a wall half a meter from the other rings at 343 Hz", () => {
	const [first] = studio.standingWaves({ w: 300, h: 500, d: 250 });
	near(first.f, 343.2, 0.01);
	assert.deepEqual(first.n, [0, 1, 0]);
});
it("marks the waves of two sides alike as falling together", () => {
	assert.equal(studio.standingWaves({ w: 400, h: 400, d: 250 })[0].near, true);
});
const PIECES = [
	{ name: "a", a: 700, b: 480, n: 6 },
	{ name: "b", a: 556, b: 495, n: 5 },
	{ name: "c", a: 556, b: 214, n: 4 },
];
const overlaps = (sheet, kerf) =>
	sheet.some((p, i) =>
		sheet.some(
			(q, j) =>
				i < j &&
				p.x < q.x + q.w + kerf - 0.01 &&
				q.x < p.x + p.w + kerf - 0.01 &&
				p.y < q.y + q.h + kerf - 0.01 &&
				q.y < p.y + p.h + kerf - 0.01,
		),
	);
it("lays every piece on a sheet, a saw's width from the others", () => {
	const { sheets, tooBig } = studio.nestBoards(PIECES, [1820, 910], 3);
	assert.equal(sheets.flat().length, 15);
	assert.deepEqual(tooBig, []);
	assert.ok(sheets.flat().every(({ x, y, w, h }) => x + w <= 1820 && y + h <= 910));
	assert.equal(
		sheets.some((sheet) => overlaps(sheet, 3)),
		false,
	);
});
it("keeps the grain where pieces may not turn", () => {
	const { sheets } = studio.nestBoards(PIECES, [1820, 910], 3, false);
	assert.ok(sheets.flat().every(({ w, h }) => w >= h));
});
it("names a board that no sheet can hold", () => {
	assert.deepEqual(studio.nestBoards([{ name: "side", a: 2000, b: 400, n: 2 }], [1820, 910]).tooBig, ["side"]);
});

const TWO_WAYS = {
	units: [
		{ id: "a", ts: { fs: 40, qes: 0.38, qms: 6, vas: 170, sd: 855, re: 5.4, le: 0.45, xmax: 8, pe: 500 } },
		{ id: "b", ts: { fs: 300, spl: 107, re: 5.8, pe: 60 } },
	],
	ways: [{ unit: "a", zobel: true }, { unit: "b" }],
	cross: [{ f: 1300, kind: "lr", order: 2 }],
	box: { type: "vented", vb: 120, fb: 40 },
};
const SPEAKER_GRID = frequencyGrid(8, 24_000, 300);
it("turns the high way round for a crossover of 12 dB", () => {
	assert.deepEqual(studio.bestPolarity(studio.computeDesign(studio.cleanDesign(TWO_WAYS), SPEAKER_GRID)), [
		false,
		true,
	]);
});
it("turns the louder way down to the other, within 1 dB", () => {
	const [low, high] = studio.levelPads(studio.computeDesign(studio.cleanDesign(TWO_WAYS), SPEAKER_GRID));
	assert.equal(low, 0);
	near(high, -9.3, 1);
});
it("a passive radiator moves by the cone's air, its own spring and the tuning", () => {
	const pr = { n: 2, sd: 530, vas: 120, fs: 18, qms: 50, xmax: 9 };
	const design = studio.cleanDesign({
		units: [TWO_WAYS.units[0]],
		ways: [{ unit: "a" }],
		box: { type: "passive", vb: 100, fb: 30, ql: 100, pr },
		net: { watts: 100 },
	});
	const result = studio.computeDesign(design, frequencyGrid(15, 60, 3));
	const { travel, passive } = studio.designFigures(result, false);
	// Without losses the air of radiators is the cone's by (1 + Vb/Vas) |1 - (f/fb)²|, Vas that of both together.
	for (const [i, square] of [
		[0, 1 / 4],
		[2, 4],
	]) {
		const air = 1 / ((1 + 100 / 240) * Math.abs(1 - square));
		near(passive.curve[i] / (travel.curve[i] * (855 / (2 * 530)) * air), 1, 0.01, `${i}`);
	}
});
it("one way alone has the same low end with and without its crossover", () => {
	const alone = { ...TWO_WAYS, ways: [TWO_WAYS.ways[0]] };
	const result = studio.computeDesign(studio.cleanDesign(alone), SPEAKER_GRID);
	near(studio.designFigures(result, true).f3, studio.designFigures(result, false).f3, 0.5);
});
it("a chamber holds its liters for each unit: two units in two chambers sound like one, 6 dB louder", () => {
	// 32 L of Vas in 10 L: Fc = 75 √4.2 = 153.7 Hz, whatever the count.
	const middle = (count) => {
		const { ways, freqs } = studio.computeDesign(
			studio.cleanDesign({
				units: [TWO_WAYS.units[0], { id: "m", ts: { fs: 75, qes: 0.33, qms: 4.5, vas: 32, sd: 346, re: 5.6 } }],
				ways: [{ unit: "a" }, { unit: "m", count, vol: 10 }],
			}),
			frequencyGrid(40, 1000, 400),
		);
		const sizes = ways[1].z.map(cAbs);
		return { h: decibels(ways[1].h), top: freqs[sizes.indexOf(Math.max(...sizes))] };
	};
	const [one, two] = [middle(1), middle(2)];
	near(one.top, 153.7, 1);
	near(two.top, 153.7, 1);
	for (const i of [0, 100, 200, 399]) near(two.h[i] - one.h[i], 6.02, 0.01);
});
for (const [what, port, given] of [
	["round ports", { shape: "round", n: 2, d: 10 }, {}],
	["a slot", { shape: "slot", h: 2 }, {}],
	["two measures given", { shape: "round", n: 1, d: 10 }, { shape: "free", w: 400, h: 0, d: 500 }],
])
	it(`a bandpass with ${what} has both its rooms' air on either side of a divider`, () => {
		const design = studio.cleanDesign({
			units: [TWO_WAYS.units[0]],
			ways: [{ unit: "a" }],
			box: { type: "bandpass", vr: 60, vb: 45, fb: 60, port },
			cab: { ...CAB, brace: 2, ...given },
		});
		const { size, boards, port: made } = studio.computeDesign(design, SPEAKER_GRID).cabinet;
		const { w, h, d } = size.inner;
		const { front, back } = size.rooms;
		near(front.d + 18 + back.d, d, 0.01);
		near(size.net, 105, 0.05);
		// Each room by hand: its walls, less the braces' wood in it, less what stands in it.
		const air = (depth) => (depth * w * h - 2 * 0.45 * w * depth * 18) / 1e6;
		const behind = made.length * 10 - 18;
		const tubes = port.shape === "round" ? made.area * behind * 1.1 : (w * (20 + 18) * behind) / 1e6;
		near(air(front.d) - tubes, 45, 0.05);
		near(air(back.d) - studio.unitVolume({ values: { sd: 855 } }), 60, 0.05);
		const cut = Object.fromEntries(boards.map((board) => [board.name, board]));
		assert.deepEqual([cut.divider.a, cut.divider.b, cut.divider.n], [Math.round(h), Math.round(w), 1]);
		// A brace can't go through the divider.
		assert.deepEqual(
			[cut.brace, cut.bracefront.b, cut.braceback.b],
			[undefined, Math.round(front.d), Math.round(back.d)],
		);
	});
const STEPPED = {
	units: [
		{ id: "a", ts: { fs: 42, qes: 0.42, qms: 3.5, vas: 24, sd: 136, re: 5.8, le: 0.35 } },
		{ id: "b", ts: { fs: 900, spl: 90, re: 5.6 } },
	],
	ways: [{ unit: "a", zobel: true, step: true }, { unit: "b" }],
	cross: [{ f: 2600, kind: "lr", order: 4 }],
	box: { type: "vented", vb: 14, fb: 44 },
	cab: { shape: "free", w: 178, d: 240, h: 0, place: "air" },
	net: { round: "exact", dcr: 0 },
};
for (const [kind, order] of [
	["lr", 4],
	["bw", 3],
	["lr", 2],
])
	it(`a step and a low pass of ${kind} ${order * 6} dB fitted together do what both should into a real unit, within 1 dB`, () => {
		const { ways, freqs } = studio.computeDesign(
			studio.cleanDesign({ ...STEPPED, cross: [{ f: 2600, kind, order }] }),
			SPEAKER_GRID,
		);
		// The outside is 178 + 2 × 18 mm wide: 537 Hz.
		const step = { f: 115 / 0.214, db: 6 };
		for (const [i, f] of freqs.entries())
			if (f > 250 && f < 5200)
				near(
					db(ways[0].through[i]),
					db(studio.filterAt(kind, order, 2600, false, f)) + db(studio.stepAt(step, f)),
					1,
					`${f} Hz`,
				);
	});
it("the high way follows the low one down by its step", () => {
	const pad = (step) =>
		studio.levelPads(
			studio.computeDesign(
				studio.cleanDesign({ ...STEPPED, ways: [{ ...STEPPED.ways[0], step }, { unit: "b" }] }),
				SPEAKER_GRID,
			),
		)[1];
	near(pad(true) - pad(false), -6, 0.01);
});
it("one way with its step in a free-standing cabinet is judged by the level it has then", () => {
	const alone = { ...STEPPED, ways: [STEPPED.ways[0]] };
	const result = studio.computeDesign(studio.cleanDesign(alone), SPEAKER_GRID);
	near(studio.designFigures(result, true).f3, studio.designFigures(result, false).f3, 5);
});
it("a filter for the bottom keeps the cone still below the tuning", () => {
	const travel = (sub) =>
		studio.designFigures(studio.computeDesign(studio.cleanDesign({ ...TWO_WAYS, net: { sub } }), SPEAKER_GRID), false)
			.travel.mm;
	assert.ok(travel(32) < travel(0) * 0.5, `${travel(32)} of ${travel(0)} mm`);
});
it("a measured curve takes the place of the computed one", () => {
	const f = frequencyGrid(100, 10_000, 40);
	const measured = {
		...TWO_WAYS,
		units: [
			TWO_WAYS.units[0],
			{ ...TWO_WAYS.units[1], frd: { f, v: f.map((one) => (one < 1000 ? 80 : 95)), p: null } },
		],
	};
	const { ways, freqs } = studio.computeDesign(studio.cleanDesign(measured), SPEAKER_GRID);
	const at = (hz) => decibels([ways[1].h[freqs.findIndex((one) => one >= hz)]])[0] + inDecibels(2.83);
	near(at(400), 80, 0.01);
	near(at(5000), 95, 0.01);
});
it("makes a whole design of whatever it is given", () => {
	const design = studio.cleanDesign({
		name: "<b>x</b>",
		units: "no",
		ways: [{ unit: "?", count: 99 }, null],
		cross: [{ f: -5, kind: "zz" }],
		box: { type: "??", vb: "abc", fb: 1e9 },
		cab: { t: null },
	});
	assert.deepEqual(
		[
			design.name,
			design.units,
			design.ways.length,
			design.ways[0].count,
			design.cross[0].f,
			design.cross[0].kind,
			design.box.type,
			design.box.vb,
			design.box.fb,
			design.cab.t,
		],
		["b x /b", [], 2, 8, 30, "lr", "vented", 100, 300, 18],
	);
});
const ONE_WAY = { units: [TWO_WAYS.units[0]], ways: [{ unit: "a" }] };
const cabinetOf = (design) => studio.computeDesign(studio.cleanDesign(design), SPEAKER_GRID).cabinet;
const slotted = (w, cab) => ({
	...ONE_WAY,
	box: { type: "vented", vb: 100, fb: 40, port: { shape: "slot", h: 6, w } },
	cab: { t: 18, brace: 0, ...cab },
});
const HALF_METER = { shape: "free", w: 450, h: 0, d: 400 };
for (const [what, wanted, made, board, sides] of [
	["wider than the cabinet is as wide as its inside", 100, 45, 450, undefined],
	["that leaves no room for its sides is narrower by them", 43, 41.4, 450, 2],
	["that fits with its sides is as wide as asked", 30, 30, 336, 2],
	["over the whole width has no sides", 0, 45, 450, undefined],
])
	it(`a slot ${what}`, () => {
		const { port, boards } = cabinetOf(slotted(wanted, HALF_METER));
		const cut = Object.fromEntries(boards.map((one) => [one.name, one]));
		near(port.w, made, 1e-9);
		near(studio.portTuning(port, 100, port.length, port.more.spread + port.more.wall + port.more.narrow), 40, 0.001);
		assert.deepEqual([cut.slot.a, cut.slotside?.n], [board, sides]);
	});
it("the opening between a slot's boards is the one its length was worked out for, whatever was asked", () => {
	for (const shape of ["third", "stack", "tall"])
		for (let wanted = 20; wanted < 80; wanted += 0.5) {
			const { port, boards } = cabinetOf(slotted(wanted, { shape }));
			// One longer than the box is deep is said, and gets no board.
			if (port.fault === "long") continue;
			const cut = Object.fromEntries(boards.map((one) => [one.name, one]));
			near(cut.slot.a - (cut.slotside ? 36 : 0), port.w * 10, 1.5, `${shape} ${wanted} cm`);
		}
});
it("lists no board for a slot that is longer than the box is deep", () => {
	const { port, boards } = cabinetOf({
		...ONE_WAY,
		box: { type: "vented", vb: 30, fb: 30, port: { shape: "slot", h: 6, w: 0 } },
	});
	assert.equal(port.fault, "long");
	assert.ok(!boards.some(({ name }) => name === "slot"));
});
it("a slot's length finds its rest in low and tall boxes alike, and tunes them as asked", () => {
	for (const h of [4, 12, 18, 25, 30])
		for (const [vb, fb] of [
			[40, 80],
			[80, 80],
			[150, 60],
		]) {
			const design = studio.cleanDesign({
				...ONE_WAY,
				box: { type: "vented", vb, fb, port: { shape: "slot", h, w: 0 } },
			});
			const result = studio.computeDesign(design, SPEAKER_GRID);
			const { port } = result;
			assert.notEqual(port.fault, "unsettled", `${h} cm, ${vb} L`);
			const { spread, wall, narrow } = studio.airOfCut(result, port.length);
			near(studio.portTuning(port, port.liters, port.length, spread + wall + narrow), fb, fb * 0.002);
		}
});
/** What moves along behind an opening flush in the front of a closed box: all its standing waves, in cm. */
function flushEnd(side, [w, h, d], y) {
	const share = (k, middle) => (k ? (Math.cos(k * middle) * Math.sin((k * side) / 2)) / ((k * side) / 2) : 1);
	let sum = 0;
	for (let m = 0; m < 300; m++)
		for (let n = 0; n < 300; n++) {
			const [kx, ky] = [(m * Math.PI) / w, (n * Math.PI) / h];
			const k = Math.hypot(kx, ky);
			const part = (share(kx, w / 2) * share(ky, y * h)) ** 2 * (m ? 2 : 1) * (n ? 2 : 1);
			sum += ((part * side * side) / (w * h)) * (k ? 1 / (k * Math.tanh(k * d)) : d / 3);
		}
	return sum;
}
for (const [side, box, y] of [
	[8, [30, 50, 30], 0.5],
	[15, [50, 70, 45], 0.5],
	[10, [30, 60, 35], 0.2],
])
	it(`a hole of ${side} cm in the front moves as much air as the box's standing waves say`, () => {
		const [w, h, d] = box.map((cm) => cm * 10);
		const port = { shape: "rect", w: side, h: side, n: 1 };
		const { spread, wall, narrow } = studio.airInBox(port, { w, h, d }, (w * h * d) / 1e6, { x: [0.5], y: [y] }, 0);
		near((studio.portEnd(port).inner + spread + wall + narrow) * 100, flushEnd(side, box, y), 0.55);
	});
it("a tweeter whose area is only a guess plays at the level its sheet gives", () => {
	const unit = {
		id: "b",
		name: "t",
		ts: { fs: 620, qts: 0.76, qes: 0.98, qms: 3.26, re: 6.9, bl: 4, mms: 0.6, spl: 90, z: 8 },
	};
	const design = studio.cleanDesign({ units: [TWO_WAYS.units[0], unit], ways: [{ unit: "a" }, { unit: "b" }] });
	const [, high] = studio.computeDesign(design, [100, 1000, 5000]).ways;
	near(db(high.h[2]) + inDecibels(2.83 / 2e-5), 90, 1);
});
it("tells how far the cone would go without the filter for the bottom", () => {
	const travel = (sub) =>
		studio.designFigures(studio.computeDesign(studio.cleanDesign({ ...TWO_WAYS, net: { sub } }), SPEAKER_GRID), true)
			.travel;
	near(travel(32).unfiltered, travel(0).mm, 1e-9);
	near(travel(0).unfiltered, travel(0).mm, 1e-9);
});
for (const [text, figures] of [
	["Mms 0,350 g", { mms: 0.35 }],
	["Le 0,025 mH", { le: 0.025 }],
	["Qts 0,385", { qts: 0.385 }],
	["Power 1,200 W", { pe: 1200 }],
])
	it(`reads "${text}"`, () => assert.deepEqual(studio.parseDataSheet(text).figures, figures));
it("the loudest level ends where a passive radiator can go no further", () => {
	const design = studio.cleanDesign({
		units: [TWO_WAYS.units[0]],
		ways: [{ unit: "a" }],
		box: { type: "passive", vb: 100, fb: 30, pr: { n: 1, sd: 530, vas: 120, fs: 18, xmax: 6 } },
		net: { watts: 100 },
	});
	const result = studio.computeDesign(design, [29.9, 30, 30.1]);
	const { passive } = studio.designFigures(result, false);
	const { levels, by } = studio.loudest(result, false);
	const played = db(result.alone.h[1]) + inDecibels(result.volts / 2e-5);
	near(levels[1], played + inDecibels(6 / passive.curve[1]), 0.01);
	assert.equal(by[1], "passive");
});
it("a port has to be longer than the front it goes through, and a slot needs a board besides", () => {
	const shortest = (port, front) =>
		cabinetOf({ ...ONE_WAY, box: { type: "vented", vb: 60, fb: 65, port }, cab: { t: 18, front } }).port.shortest;
	near(shortest({ shape: "round", d: 10 }, 2), 3.6, 1e-9);
	near(shortest({ shape: "round", d: 10 }, 1), 1.8, 1e-9);
	near(shortest({ shape: "slot", h: 4 }, 2), 6.6, 1e-9);
});
it("a high unit takes the air its data sheet says, and a guess takes none", () => {
	const taken = (vd) =>
		cabinetOf({
			...TWO_WAYS,
			units: [TWO_WAYS.units[0], { id: "b", ts: { ...TWO_WAYS.units[1].ts, size: 8, ...(vd && { vd }) } }],
		}).taken;
	near(taken(4) - taken(), 4, 1e-9);
	near(taken(), studio.unitVolume({ values: { sd: 855 } }), 1e-9);
});
it("the part for the resonance fits a unit in its chamber", () => {
	const design = studio.cleanDesign({
		units: [TWO_WAYS.units[0], { id: "m", ts: { fs: 75, qes: 0.33, qms: 4.5, vas: 32, sd: 346, re: 5.6 } }],
		ways: [{ unit: "a" }, { unit: "m", vol: 10, peak: true }],
		cross: [{ f: 400, kind: "lr", order: 4 }],
		net: { round: "exact", dcr: 0 },
	});
	const { ways, freqs } = studio.computeDesign(design, SPEAKER_GRID);
	const peak = ways[1].elements.filter(({ id }) => id === "peak");
	for (const [i, f] of freqs.entries())
		if (f > 30 && f < 1000) near(cAbs(studio.solveLadder(peak, f, ways[1].z[i]).z), 5.6, 0.001, `${f} Hz`);
});
it("takes neither the lowest impedance nor the coil's diameter for the unit's own", () => {
	assert.deepEqual(
		studio.parseDataSheet("Minimum impedance 6.4 Ω\nVoice coil diameter 100 mm\nImpedance 8 Ω\nDiameter 18 in")
			.figures,
		{ z: 8, size: 18 },
	);
	assert.deepEqual(studio.parseDataSheet("最低インピーダンス 6.4 Ω\nボイスコイル径 100 mm").figures, {});
});
it("reads a measured curve with decimal commas between spaces", () => {
	const { f, v } = studio.parseMeasured("20,5 86,1 0,0\n40,5 87,5 0,0\n80,5 90,2 0,0\n160,5 88,1 0,0\n320,5 86,3 0,0");
	assert.deepEqual([f[0], v[0]], [20.5, 86.1]);
});
it("does not hold an entered figure against one that rests on a guess", () => {
	// BL by hand for 136 cm²; by the size alone the cone would be 154 cm².
	const { problems, source } = studio.solveUnit({
		fs: 42,
		qes: 0.42,
		qms: 3.5,
		vas: 24,
		re: 5.8,
		size: 6.5,
		bl: 7.56,
	});
	assert.deepEqual(problems, []);
	assert.equal(source.mms, "guessed");
});
it("the waves in a bandpass run in its two rooms, not through the divider", () => {
	const { size, modes } = cabinetOf({
		...ONE_WAY,
		box: { type: "bandpass", vr: 130, vb: 90, fb: 60 },
		cab: { t: 18 },
	});
	const deep = modes.filter(({ axial, n }) => axial && n[2] === 1);
	assert.deepEqual(
		deep.map(({ room }) => room),
		["back", "front"],
	);
	for (const { room, f } of deep) near(f, 343_200 / 2 / size.rooms[room].d, 0.001);
	// The sides both rooms share ring once.
	assert.equal(modes.filter(({ n }) => n.join() === "0,1,0").length, 1);
});
it("the deepest tuning of passive radiators counts the wadding", () => {
	const motor = motorWith(0.35);
	const pr = { n: 1, sd: 855, vas: 200, fs: 20, qms: 8 };
	const deepest = (vb, fill) => studio.deepestTuning(motor, { type: "passive", vb, fb: 40, ql: 7, fill, pr });
	near(deepest(100, 1), deepest(120, 0), 1e-9);
});
it("makes a whole design of parts that are null", () => {
	const design = studio.cleanDesign({ box: null, cab: null, net: null });
	assert.deepEqual([design.box.type, design.cab.shape, design.net.kind], ["vented", "third", "passive"]);
});
it("three units can't be wired two and two", () => {
	const wire = (count) => studio.cleanDesign({ ...ONE_WAY, ways: [{ unit: "a", count, wire: "mixed" }] }).ways[0].wire;
	assert.deepEqual([wire(3), wire(4)], ["parallel", "mixed"]);
});

// MARK: ports by shape, and what the box's own measures do to them

it("a square opening drags along nearly as much air as a round one of its area, a slit much less", () => {
	const side = Math.sqrt(Math.PI);
	near(studio.rectangleEnd(1, 1), 0.4732, 0.0001); // Rayleigh's integral over a unit square, by 2π.
	near(studio.rectangleEnd(side, side) / (8 / (3 * Math.PI)), 0.988, 0.001);
	assert.ok(studio.rectangleEnd(side * 5, side / 5) < 0.75 * studio.rectangleEnd(side, side));
});
/**
 * The air that moves along beyond a duct's inner end, in cm: the flow solved in three dimensions on a grid of 1 cm, with what
 * the grid's fineness still does to it taken off. [box w, h, d; duct's left edges, bottom, w, h, length within the box; shape]
 */
const FLOWS = [
	["low in a box of the usual shape", [44, 72, 44], [[16], 4, 12, 8, 20], 3.57],
	["half way up the same box", [44, 72, 44], [[16], 32, 12, 8, 20], 2.86],
	["8 cm before the back", [44, 72, 44], [[16], 4, 12, 8, 36], 4.23],
	["4 cm before the back", [44, 72, 44], [[16], 4, 12, 8, 40], 5.02],
	["low in a tall narrow box", [24, 100, 32], [[8], 4, 8, 8, 12], 4.25],
	["in the middle of a cube", [44, 44, 44], [[16], 16, 12, 12, 16], 3.32],
	["in a shallow box", [60, 60, 20], [[24], 8, 12, 8, 8], 3.44],
	["two beside each other", [44, 72, 44], [[6, 30], 6, 8, 8, 16], 3.24],
	["a slot over the whole width", [44, 72, 44], [[0], 0, 44, 6, 24, "slot"], 7.74],
	["a slot with the back 8 cm away", [60, 44, 40], [[0], 0, 60, 8, 32, "slot"], 11.33],
];
for (const [name, [w, h, d], [lefts, bottom, wide, high, length, shape = "rect"], solved] of FLOWS)
	it(`the air beyond a duct's end is what the flow in three dimensions says, ${name}`, () => {
		const port = { shape, w: wide, h: high, n: lefts.length };
		const air = (w * h * d - wide * high * length * lefts.length) / 1000;
		const place = { x: lefts.map((left) => (left + wide / 2) / w), y: [(bottom + high / 2) / h] };
		const { spread, wall, narrow } = studio.airInBox(port, { w: w * 10, h: h * 10, d: d * 10 }, air, place, length);
		near((studio.portEnd(port).inner + spread + wall + narrow) * 100, solved, 0.51);
	});
/** JBL's own examples of a port in its data sheets: [liters, cm² of the opening, cm long, tuned to]. */
for (const [unit, liters, area, length, fb] of [
	["2118H", 14, 30, 8, 70],
	["2225H", 140, 160, 13, 40],
	["2241H", 280, 320, 20, 30],
	["LE8T-H", 85, 50, 10, 35],
	["2204H", 57, 160, 26, 50],
])
	it(`the port in JBL's sheet of the ${unit} tunes its box as the sheet says, within 5 %`, () => {
		const port = { shape: "round", d: Math.sqrt((4 * area) / Math.PI), n: 1 };
		near(studio.portTuning(port, liters, length) / fb, 1, 0.05);
	});
const PORTS = {
	round: { shape: "round", n: 1, d: 10 },
	"two ducts": { shape: "rect", n: 2, rw: 9, rh: 5 },
	slot: { shape: "slot", h: 4, w: 0 },
};
for (const [name, port] of Object.entries(PORTS))
	it(`the length given for ${name} tunes the box as asked`, () => {
		const { port: made } = cabinetOf({ ...ONE_WAY, box: { type: "vented", vb: 60, fb: 45, port }, cab: { t: 18 } });
		const { spread, wall, narrow } = made.more;
		near(studio.portTuning(made, 60, made.length, spread + wall + narrow), 45, 0.001);
	});
it("a deeper box of the same volume leaves another length for the same tuning", () => {
	const length = (d) =>
		cabinetOf({
			...ONE_WAY,
			box: { type: "vented", vb: 60, fb: 45, port: PORTS.round },
			cab: { t: 18, brace: 0, shape: "free", w: 340, d, h: 0 },
		}).port.length;
	assert.ok(Math.abs(length(200) - length(600)) > 0.5, `${length(200)} and ${length(600)}`);
});
it("the boards of a duct are cut to its inside and to what lies behind the front", () => {
	const { port, boards } = cabinetOf({
		...ONE_WAY,
		box: { type: "vented", vb: 60, fb: 40, port: PORTS["two ducts"] },
		cab: { t: 15, front: 2 },
	});
	const cut = Object.fromEntries(boards.map((one) => [one.name, one]));
	const behind = Math.round(port.length * 10 - 30);
	assert.deepEqual(
		[cut.duct, cut.ductside],
		[
			{ name: "duct", a: 120, b: behind, n: 4 },
			{ name: "ductside", a: 50, b: behind, n: 4 },
		],
	);
});
it("the cabinet makes room for a duct with its boards", () => {
	const { size, port, taken } = cabinetOf({
		...ONE_WAY,
		box: { type: "vented", vb: 60, fb: 40, port: PORTS["two ducts"] },
		cab: { t: 15, brace: 0 },
	});
	near(size.gross - size.net - taken, (2 * 12 * 8 * (port.length - 1.5)) / 1000, 0.001);
});

// MARK: wadding

it("wadding makes a closed box seem larger and lowers its Q by more than that alone", () => {
	const motor = motorWith(0.4);
	const bare = studio.sealedFigures(motor, 60);
	const full = studio.sealedFigures(motor, 60, 1);
	near(full.fc, studio.sealedFigures(motor, 72).fc, 1e-9);
	assert.ok(full.qtc < studio.sealedFigures(motor, 72).qtc && full.qtc < bare.qtc);
});
it("a closed box full of wadding plays its resonance at the Q that is named", () => {
	const motor = motorWith(0.4);
	const { fc, qtc } = studio.sealedFigures(motor, 60, 1);
	const { h } = studio.cabinetCurves(motor, { type: "sealed", vb: 60, fill: 1 }, [fc]);
	near(decibels(h)[0] - studio.midbandLevel(motor, 1), 20 * Math.log10(qtc), 0.15);
});
it("the volume suggested for a Q allows for the wadding in it", () => {
	const motor = motorWith(0.4);
	const vb = studio.sealedVolume(motor, 0.8, 0.6);
	near(studio.sealedFigures(motor, vb, 0.6).qtc, 0.8, 1e-6);
});

// MARK: units one can choose

const LOW_KINDS = ["full", "woofer", "coax"];
it("every unit for the bass in the catalog has what a cabinet needs", () => {
	const lacking = studio.UNIT_CATALOG.filter(
		({ kind, ts }) => LOW_KINDS.includes(kind) && !studio.solveUnit(ts).complete,
	);
	assert.deepEqual(
		lacking.map(({ name }) => name),
		[],
	);
});
it("no unit in the catalog contradicts itself, but for those whose makers' own tables do", () => {
	const odd = studio.UNIT_CATALOG.filter(({ ts }) => studio.solveUnit(ts).problems.length);
	assert.deepEqual(
		odd.map(({ name }) => name),
		["FE83A-VB", "T250A", "FE108NS", "2240H", "E140-8"],
	);
});
it("every unit in the catalog says where its figures are from", () => {
	for (const { name, source } of studio.UNIT_CATALOG) assert.match(source, /^https:\/\/[\w./-]+[\w/]$/, name);
});
it("a unit that names only its whole Q is worked out with a usual mechanical one, marked as a guess", () => {
	const { source, complete, values } = studio.solveUnit({ fs: 40, qts: 0.45, mms: 58, size: 15, z: 8 });
	assert.deepEqual([source.qms, source.qes, complete], ["guessed", "guessed", true]);
	near((values.qes * values.qms) / (values.qes + values.qms), 0.45, 1e-9);
});

// MARK: data sheets as makers write them

for (const [what, text, figures] of [
	[
		"a range written in words by its number alone",
		"再生周波数帯域\nfs to 22kHz\nVas 4.3 L\nSd 50 cm2 83 mm",
		{ vas: 4.3, sd: 50, fhi: 22000 },
	],
	["praise of a voice coil as no power", "高耐入力4層巻きボイスコイル\nQts 0.4", { qts: 0.4 }],
	["power for music only as none it could count on", "入力\n450 W(Mus.)\nfs 25 Hz", { fs: 25 }],
	["a rated power before the largest", "最大入力 240W\n定格入力 120W", { pe: 120 }],
	[
		"a level for one watt, named a row before, at 2.83 V",
		"出力音圧レベル\n85.5 dB/W(1m)\nインピーダンス 4 Ω",
		{ spl: 88.5, z: 4 },
	],
])
	it(`takes ${what}`, () => assert.deepEqual(studio.parseDataSheet(text).figures, figures));
it("is soon done with a text of nothing but numbers", () => {
	const start = performance.now();
	studio.parseDataSheet("1 ".repeat(30_000));
	studio.parseDataSheet("fs 1 qts 2 ".repeat(5_000));
	assert.ok(performance.now() - start < 1_000);
});

const FE103 = `10cmフルレンジ φ180mm の箱に
主な仕様
Nominal Impedance
8.0 ohm
Re
7.7 ohm
Le
0.2 mH
fs (F0)
91.8 Hz
Mms（M0)
2.5 g
Cms
1.2 mm/N
Bl
4.7 N/A
Qms
5.20
Qes
0.50
Qts (Q0)
0.46
SPL (1m/1W)
88.5 dB
Equivalent Diaphragm Radius (a)
40.0 mm
Rated Input
5 W
Max Input
15 W
Overall Diameter
□107 mm
Voice Coil Diameter
20 mm
Reproduction Frequency Response
fs to 22kHz
Vas
4.3 L
Baffle Hole Diameter
φ 93 mm`;
it("reads all of a FOSTEX page, the area from the radius and the mounting hole too", () => {
	const { figures, fit } = studio.parseDataSheet(FE103);
	assert.deepEqual(figures, {
		z: 8,
		re: 7.7,
		le: 0.2,
		fs: 91.8,
		mms: 2.5,
		cms: 1.2,
		bl: 4.7,
		qms: 5.2,
		qes: 0.5,
		qts: 0.46,
		spl: 88.5,
		pe: 5,
		vas: 4.3,
		fhi: 22_000,
		sd: 50.27,
	});
	assert.deepEqual(fit, { cut: 93, outer: 107 });
});
it("reads an older FOSTEX page, whose power is for music only and is left out", () => {
	const { figures } = studio.parseDataSheet(
		"インピーダンス\n8 Ω\n最低共振周波数\n50 Hz\n再生周波数帯域\nfo~21 kHz\n出力音圧レベル (1m/1W)\n92 dB\n入力\n90 W(Mus.)\nmo\n9.5 g\nQo\n0.34\n実効振動半径(a)\n6.5 cm\nマグネット質量\n848 g\nバッフル開口寸法\nΦ146 mm",
	);
	assert.deepEqual(figures, { z: 8, fs: 50, spl: 92, mms: 9.5, qts: 0.34, fhi: 21_000, sd: 132.7 });
});
it("reads a sheet whose values stand behind dots and whose Ω became a W", () => {
	const { figures } = studio.parseDataSheet(
		"Nominal impedance..................................8 W\nSensitivity (2.83V@1m) averaged from 100 to 500 Hz. . . . . 97 dB SPL\nFs...............................................35 Hz\nQts.............................................0.35\nXmax (max. excursion (peak) with 10% distortion) . . 3,75 (0.15) mm (in)\nRe..............................................6.4 W",
	);
	assert.deepEqual(figures, { z: 8, spl: 97, fs: 35, qts: 0.35, xmax: 3.75, re: 6.4 });
});
it("tells when a sheet gives several versions of a unit", () => {
	assert.equal(studio.parseDataSheet("Re: 2.5 ohms (G), 5.0 ohms (H), 10.0 ohms (J)").several, true);
	assert.equal(studio.parseDataSheet(FE103).several, false);
});

// MARK: back-loaded horns and pipes

const fromCatalog = (name) => studio.UNIT_CATALOG.find((unit) => unit.name === name);
/** The peaks of a curve on `freqs`. */
const peaksOf = (freqs, sizes) =>
	freqs.filter((_, i) => i > 0 && i < freqs.length - 1 && sizes[i] > sizes[i - 1] && sizes[i] >= sizes[i + 1]);
/**
 * Two cabinets of FOSTEX, their ducts read off the drawings in the units' manuals, from corner to corner, each as steps [length,
 * height between the boards] in mm, and the peaks of the impedance read off the curves measured beside them.
 */
for (const [name, wide, chamber, ducts, measured, most] of [
	[
		"FE108-Sol",
		150,
		2.4,
		[
			[[250, 27]],
			[[15, 55]],
			[[185, 35]],
			[[215, 50]],
			[[10, 55]],
			[[180, 65]],
			[[75, 75]],
			[[340, 85]],
			[[15, 95]],
			// biome-ignore format: one duct in two steps.
			[[100, 110], [330, 125]],
			[[270, 235]],
		],
		[28.3, 63.5, 113, 153.5, 208, 258],
		0.055,
	],
	[
		"FE103-Sol",
		136,
		2.5,
		// biome-ignore format: a line a duct; the last one ends in the base it stands on.
		[
			[[200, 32], [109, 44]],
			[[12, 47]],
			[[153, 57], [144, 64], [189, 80]],
			[[12, 105]],
			[[133, 111], [133, 127], [133, 142], [134, 158], [186, 239]],
		],
		[34.3, 86.4, 145, 206, 280],
		0.125,
	],
])
	it(`the impedance of FOSTEX's own back-loaded horn for the ${name} peaks where it was measured`, () => {
		const motor = studio.motorOf(studio.solveUnit(fromCatalog(name).ts).si);
		const straight = ([length, high]) => studio.ductPieces([{ length, high }], wide);
		const pieces = ducts.flatMap((steps, i) => {
			const next = ducts[i + 1]?.[0][1];
			const corner = next && [steps.at(-1)[1], next].map((high) => ({ length: 0, high }));
			return [...steps.flatMap(straight), ...(corner ? studio.ductPieces(corner, wide) : [])];
		});
		const freqs = frequencyGrid(18, 300, 1500);
		const { z } = studio.cabinetCurves(
			motor,
			{ type: "backload", fold: { pieces, chamber, stub: null, away: 0, weaker: 1 } },
			freqs,
		);
		const found = peaksOf(freqs, z.map(cAbs));
		for (const [i, f] of measured.entries()) near(found[i] / f, 1, most, `peak ${i + 1}, ${f} Hz`);
	});
it("many short straight ducts are the exponential horn of the textbook", () => {
	// Kinsler: Z = ρc/S1 · (S2 Zl cos(bl + θ) + jρc sin bl) / (jS2 Zl sin bl + ρc cos(bl - θ)), θ = atan(a/b), a = m/2, b² = k² - a².
	const [s1, m, length] = [0.005, 0.9, 2.2];
	const s2 = s1 * Math.exp(m * length);
	const count = 400;
	const pieces = Array.from({ length: count }, (_, i) => ({
		length: length / count,
		area: s1 * Math.exp((m * length * (i + 0.5)) / count),
		round: 0,
		top: 1e9,
	}));
	const rc = 1.204 * 343.2;
	for (const f of [40, 77, 120, 260]) {
		const load = [600, 900];
		const k = (2 * Math.PI * f) / 343.2;
		const b = Math.sqrt(k * k - (m * m) / 4);
		const turn = Math.atan(m / 2 / b);
		const seen = load.map((value) => value * s2);
		const top = [
			seen[0] * Math.cos(b * length + turn),
			seen[1] * Math.cos(b * length + turn) + rc * Math.sin(b * length),
		];
		const bottom = [
			rc * Math.cos(b * length - turn) - seen[1] * Math.sin(b * length),
			seen[0] * Math.sin(b * length),
		];
		const size = (rc / s1) * (cAbs(top) / cAbs(bottom));
		near(cAbs(studio.ductThroat(pieces, f, load).z) / size, 1, 0.005, `${f} Hz`);
	}
});
const ducted = (name, type, duct = {}, cab = {}) => {
	const unit = studio.catalogUnit(fromCatalog(name), "a");
	const { values } = studio.solveUnit(unit.ts);
	const rules = (type === "pipe" ? studio.nagaokaPipe : studio.nagaokaHorn)(values).duct;
	return studio.cleanDesign({
		units: [unit],
		ways: [{ unit: "a" }],
		box: { type, duct: { ...rules, ...duct } },
		cab: { t: 15, brace: 0, ...cab },
		net: { watts: 5 },
	});
};
it("the rules give the chamber FOSTEX has: 43 cm² and 2.5 L part at 170 Hz", () => {
	near(studio.hornCross(43, 2.5), 170, 3);
});
it("the throat follows the Q0: near the whole cone for the strongest magnets, about two thirds for a Q0 of 0.34", () => {
	near(studio.nagaokaThroat(0.17).share, 0.9, 0.02);
	near(studio.nagaokaThroat(0.34).share, 0.67, 0.01);
	const { low, high } = studio.nagaokaThroat(0.34);
	assert.deepEqual([low, high], [0.5, 0.8]);
});
it("the boards of every folded cabinet leave just the ducts and the chamber that the sound was worked out for", () => {
	for (const { name } of studio.UNIT_CATALOG.filter(({ kind }) => kind === "full"))
		for (const [type, duct] of [
			["backload", {}],
			["backload", { n: 5 }],
			["backload", { w: 320 }],
			["pipe", {}],
			["pipe", { n: 1 }],
		])
			for (const front of [1, 2]) {
				const design = ducted(name, type, duct, { front });
				const { cabinet, box } = studio.computeDesign(design, [100]);
				const { inner } = cabinet.size;
				const { fold } = box;
				const what = `${name} ${type} ${JSON.stringify(duct)} ${front}`;
				near(fold.length / 1000, design.box.duct.len, 0.008, `${what} long`);
				const walls = cabinet.boards.filter(({ name: board }) => !["top", "side", "front", "back"].includes(board));
				for (const { b } of walls) assert.equal(b, inner.w, what);
				const wood = walls.reduce((sum, { a, b, n }) => sum + (a * b * n * 15) / 1e6, 0);
				const left = (inner.w * inner.h * inner.d) / 1e6 - wood - fold.dead - cabinet.taken;
				const beyond = (fold.opening.side === "front" ? 15 * front : 15) * inner.w * fold.opening.h * 1e-6;
				const ducts = [...fold.pieces, ...(fold.stub ?? [])].reduce(
					(sum, one) => sum + one.length * one.area * 1000,
					0,
				);
				const air = fold.stub ? ducts - cabinet.taken : ducts + fold.chamber;
				near(left / (air - beyond), 1, 0.002, `${what} air`);
				// No wall stands in another, and the unit goes in with its frame and its magnet.
				for (const [i, one] of fold.walls.entries())
					for (const other of fold.walls.slice(i + 1))
						assert.ok(
							one.x + one.w <= other.x ||
								other.x + other.w <= one.x ||
								one.y + one.h <= other.y ||
								other.y + other.h <= one.y,
							`${what}: ${one.name} and ${other.name}`,
						);
				if (duct.w) continue;
				assert.ok(cabinet.layout.fits, `${what} frame`);
				const { deep = 0 } = design.units[0].fit;
				assert.ok(fold.behind >= deep - 15 * front + (type === "pipe" ? 0 : 20), `${what} deep`);
			}
});
it("a horn's ducts begin with the throat and widen to the mouth the rule asks for", () => {
	const { cabinet, box } = studio.computeDesign(ducted("FE126NV2", "backload"), [100]);
	const { s0, k, len } = box.duct;
	const wide = cabinet.size.inner.w;
	near((box.fold.depths[0] * wide) / 100, s0, wide / 200);
	near((box.fold.opening.h * wide) / 100, s0 * k ** (len * 10), wide / 100);
});
it("a pipe with its unit a third of the way in no longer sounds at three times its tone", () => {
	const freqs = frequencyGrid(90, 180, 300);
	const mouth = (at) => {
		const { ways } = studio.computeDesign(ducted("FF105WK", "pipe", { n: 1, len: 1.9, at }), freqs);
		return Math.max(...ways[0].air.map(cAbs));
	};
	assert.ok(mouth(650) < mouth(0) * 0.5, `${mouth(650)} of ${mouth(0)}`);
});
it("a design saved before there were ducts, amplifiers and cables opens with the usual ones", () => {
	const { box, net } = studio.cleanDesign({ units: [], box: { type: "vented", vb: 80 }, net: { watts: 50 } });
	assert.deepEqual([box.type, box.vb, net.watts], ["vented", 80, 50]);
	assert.deepEqual([net.cable, net.cord, net.matrix, net.loud], ["4S8", 3, false, 85]);
	assert.equal(studio.cleanDesign({ net: { cable: "toString" } }).net.cable, "4S8");
});

// MARK: amplifier and cable

/** One bass unit of 8 Ω that is plain to reckon with: `spl` is what its sheet names. */
const driven = (net = {}, cab = {}) => {
	const result = studio.computeDesign(
		studio.cleanDesign({
			units: [TWO_WAYS.units[0]],
			ways: [{ unit: "a" }],
			box: { type: "sealed", vb: 100 },
			net,
			cab,
		}),
		SPEAKER_GRID,
	);
	return { result, figures: { whole: studio.designFigures(result, true) } };
};
it("the watts needed follow the level, the distance and the sensitivity", () => {
	const { result, figures } = driven({ loud: 90, far: 4 }, { made: 1 });
	const [{ need, tooMany, most }] = studio.drivenLoads(result, figures);
	// 90 dB and 12 for the peaks at 4 m are 114.04 at 1 m.
	near(10 * Math.log10(need * (result.nominal / 8)), 90 + 12 + 20 * Math.log10(4) - figures.whole.sensitivity, 1e-9);
	assert.deepEqual([most, tooMany], [500, 1000]);
	const pair = studio.drivenLoads(driven({ loud: 90, far: 4 }, { made: 2 }).result, figures)[0];
	near(pair.need / need, 0.5, 1e-9);
});
it("an amplifier has its named watts at 8 and 4 Ω, and none below its lowest load", () => {
	const amp = studio.AMPLIFIERS.find(({ name }) => name === "DENON PMA-600NE");
	assert.deepEqual(
		[16, 8, 4, 2].map((ohms) => studio.wattsInto(amp, ohms)),
		[22.5, 45, 70, null],
	);
});
it("never offers an amplifier for a load below its maker's lowest", () => {
	for (const nominal of [2, 2.67, 4, 8])
		for (const { least } of studio.amplifiersFor({ nominal, need: 20, tooMany: 200 }))
			assert.ok(nominal >= least * 0.95, `${least} Ω for ${nominal} Ω`);
});
it("three meters of 4S8 are 0.045 Ω, there and back", () => {
	// 1.5 Ω for 100 m of one wire; two beside each other go there, two come back.
	near(studio.cableOhms({ cable: "4S8", cord: 3 }), 0.045, 1e-12);
	// Copper of 0.0172 Ω·mm²/m agrees with the figures for all sizes.
	for (const { mm2, ohms } of Object.values(studio.SPEAKER_CABLES)) near(ohms / ((2 * 1.72) / mm2), 1, 0.17);
});
it("a longer way or a lower load asks for a thicker cable, until none is thick enough", () => {
	assert.deepEqual(
		[
			[8, 3],
			[8, 12],
			[4, 12],
			[4, 60],
		].map(([ohms, cord]) => studio.cableFor(ohms, cord)),
		["4S6", "4S8", "4S12F", null],
	);
});
it("a cable takes what its ohms do before the load, and lifts the unit's Q as much as Re grows", () => {
	const { result } = driven({ cable: "4S6", cord: 20 });
	const { ohms, loss, q, tilt } = studio.cableEffect(result);
	near(ohms, 0.74, 1e-9);
	near(loss, 20 * Math.log10((result.nominal + 0.74) / result.nominal), 1e-9);
	const electric = 0.38 * (1 + 0.78 / 5.4);
	near(q[1], (electric * 6) / (electric + 6), 1e-9);
	assert.ok(tilt > 0.5 && tilt < 1.2, String(tilt));
});
it("two units between the red terminals look like one of them when left and right are opposite", () => {
	assert.deepEqual(studio.matrixLoads(8, 8), { alone: 8, beside: 4 });
});

it("folds a horn into any number of ducts one may choose, or says that it took another", () => {
	const wanted = studio.UNIT_CATALOG.filter(({ kind }) => kind === "full").filter((_, i) => i % 4 === 0);
	let changed = 0;
	for (const unit of wanted)
		for (const n of [5, 7])
			for (const t of [12, 21])
				for (const w of [0, 150, 300]) {
					const design = studio.cleanDesign({
						units: [{ ...unit, id: "a" }],
						ways: [{ unit: "a" }],
						box: {
							type: "backload",
							duct: { ...studio.nagaokaHorn(studio.solveUnit(unit.ts).values).duct, n, w },
						},
						cab: { t },
					});
					const { cabinet, box } = studio.computeDesign(design, [50, 500]);
					const what = `${unit.name}, ${n} ducts, ${t} mm, ${w} wide`;
					for (const { name, a, b } of cabinet.boards) assert.ok(a > 0 && b > 0, `${what}: ${name} ${a} × ${b}`);
					assert.ok(
						box.fold.runs.every(({ length }) => length > 0),
						what,
					);
					if (box.fold.changed) changed++;
					else assert.equal(box.fold.columns, n, what);
				}
	assert.ok(changed > 0, "some of these can't be folded as asked");
});

// MARK: known cabinets, against what their makers published of them

const knownIds = studio.knownCabinetIds();
it("knows each cabinet once, with units that it can work out", () => {
	assert.equal(new Set(knownIds).size, Object.keys(studio.KNOWN_CABINETS).length);
	for (const id of knownIds) {
		const { ways } = studio.computeDesign(studio.knownDesign(id), [100]);
		assert.ok(ways[0].solved.complete, id);
	}
});
for (const id of knownIds.filter((one) => !studio.KNOWN_CABINETS[one].line))
	it(`makes a cabinet of the ${studio.KNOWN_CABINETS[id].name}'s volume within its outer measures`, () => {
		const { outer, vb } = studio.KNOWN_CABINETS[id];
		const { cabinet, port } = studio.computeDesign(studio.knownDesign(id), [100]);
		const { w, h, d } = cabinet.size.outer;
		assert.deepEqual([Math.round(w), Math.round(h)], outer.slice(0, 2));
		// The published depth is with the grille, and in the big ones with the lens; its boards and braces are not known.
		assert.ok(d < outer[2] * 1.02 && d > outer[2] * 0.72, `${d} mm deep, published ${outer[2]}`);
		near(cabinet.size.net, vb, vb * 0.01);
		assert.ok(cabinet.layout.fits, "all units go on the front");
		assert.equal(port.fault, "");
	});
/** Levels at `freqs` beside the mean of 100 to 200 Hz, of a woofer alone in a cabinet tuned to `fb`. */
function lowEnd(name, count, vb, fb, freqs) {
	const unit = studio.UNIT_CATALOG.find((one) => one.name === name);
	const design = studio.cleanDesign({
		units: [studio.catalogUnit(unit, "a")],
		ways: [{ unit: "a", count }],
		box: { type: "vented", vb, fb, port: { shape: "round", n: 2, d: 10.2 } },
	});
	const usual = [100, 125, 160, 200];
	const levels = studio.computeDesign(design, [...freqs, ...usual]).sum.map(db);
	const middle = levels.slice(freqs.length).reduce((sum, one) => sum + one, 0) / usual.length;
	return levels.slice(0, freqs.length).map((one) => one - middle);
}
it("ends in the bass where JBL says its monitors do", () => {
	// 4430: 143 L, 34 Hz, ±3 dB from 35 Hz. 4343 and 4331: −4 dB at 31.5 Hz. 4345: 250 L, 32 Hz, ±3 dB from 32 Hz.
	near(lowEnd("2235H", 1, 143, 34, [35])[0], -3, 0.5);
	near(lowEnd("2235H", 1, 156, 30, [31.5])[0], -4, 0.5);
	near(lowEnd("2245H", 1, 250, 32, [32])[0], -3, 2);
});
for (const [id, curve, off] of [
	[
		"4530",
		[
			[32, -20.4],
			[40, -11],
			[50, -4],
			[64, -0.2],
			[97, 1.7],
			[134, -0.4],
			[158, -2.9],
			[200, -0.6],
			[258, 0.8],
		],
		2.6,
	],
	[
		"4520",
		[
			[30, -15],
			[40, -8],
			[50, -3],
			[64, 0],
			[90, 1.5],
			[140, -1],
			[170, -3],
			[220, 0],
		],
		3.6,
	],
])
	it(`plays the ${id} as JBL measured it, ${off} dB off on average`, () => {
		const levels = studio
			.computeDesign(
				studio.knownDesign(id),
				curve.map(([f]) => f),
			)
			.sum.map(db);
		const apart = levels.map((level, i) => level - curve[i][1]);
		const middle = apart.reduce((sum, one) => sum + one, 0) / apart.length;
		const error = Math.sqrt(apart.reduce((sum, one) => sum + (one - middle) ** 2, 0) / apart.length);
		assert.ok(error < off, `${error.toFixed(2)} dB`);
	});
it("puts a small unit beside another one when they would not go on the front above each other", () => {
	const { cabinet } = studio.computeDesign(studio.knownDesign("4311"), [100]);
	const { holes } = cabinet.layout;
	for (const [i, one] of holes.entries())
		for (const other of holes.slice(i + 1))
			assert.ok(Math.hypot(one.x - other.x, one.y - other.y) >= one.r + other.r, "no two holes meet");
	const { w, h } = cabinet.size.inner;
	for (const { x, y, r } of holes) assert.ok(Math.abs(x) + r <= w / 2 && Math.abs(y) + r <= h / 2, "within the front");
});
for (const id of ["4333", "4341", "4343", "4344", "4345"])
	it(`divides the ways of the ${id} so that they add up within JBL's own ±3 dB`, () => {
		const freqs = Array.from({ length: 200 }, (_, i) => 60 * (16_000 / 60) ** (i / 199));
		const levels = studio.computeDesign(studio.knownDesign(id), freqs).sum.map(db);
		assert.ok(Math.max(...levels) - Math.min(...levels) < 6, `${Math.max(...levels) - Math.min(...levels)} dB`);
	});
it("lays out a front with far more small units than it can hold within a moment", () => {
	const unit = studio.UNIT_CATALOG.find((one) => one.name === "FE103NV2");
	const ids = ["a", "b", "c"];
	const design = studio.cleanDesign({
		units: ids.map((id) => studio.catalogUnit(unit, id)),
		ways: ids.map((id) => ({ unit: id, count: 8 })),
		cross: [{ f: 500 }, { f: 3000 }],
		box: { type: "vented", vb: 30, fb: 60, port: { shape: "round", n: 4, d: 10 } },
		cab: { shape: "free", w: 252, h: 500, d: 0 },
	});
	const start = process.cpuUsage();
	const { cabinet } = studio.computeDesign(design, [100]);
	// Tried in every order, this ran out of memory. The processor's own time: the clock's also counts what else a busy Mac does.
	const { user } = process.cpuUsage(start);
	assert.ok(user < 1_000_000, `${user} µs`);
	assert.equal(cabinet.layout.fits, false);
});
it("plays folded cabinets for units of every size up to the highest note", () => {
	for (const size of [5, 8, 10, 12, 16, 20, 25, 30, 38])
		for (const type of ["backload", "pipe"]) {
			const sd = Math.PI * (size * 0.4) ** 2;
			const ts = { fs: 45, qts: 0.3, qes: 0.33, qms: 3.5, vas: 60, sd, re: 6.5, xmax: 3 };
			const { duct } = (type === "pipe" ? studio.nagaokaPipe : studio.nagaokaHorn)(studio.solveUnit(ts).values);
			const pieces = Array.from({ length: 6 }, () => ({
				length: duct.len / 6,
				area: sd * 1e-4 * 0.8,
				round: 20,
				top: 200 / size,
			}));
			for (const f of [20, 200, 2000, 20_000, 40_000])
				for (const value of Object.values(studio.ductThroat(pieces, f)).flat())
					assert.ok(Number.isFinite(value), `${size} cm ${type} at ${f} Hz`);
		}
	for (const { name } of studio.UNIT_CATALOG.filter(({ kind }) => kind === "full"))
		for (const type of ["backload", "pipe"]) {
			const { sum, z, ways } = studio.computeDesign(ducted(name, type), [20, 1000, 20_000, 40_000]);
			assert.ok(sum.length && z.length);
			const isBroken = (value) => typeof value === "number" && !Number.isFinite(value);
			const text = JSON.stringify([sum, z, ways], (_, value) => (isBroken(value) ? "broken" : value));
			assert.ok(!text.includes("broken"), `${name} ${type}`);
		}
});
