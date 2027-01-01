// The microKORG's front in jsdom, function by function of its owner's manual; the numbers are the manual's pages.
// WEBAUDIO=<folder with node-web-audio-api>/ node --test studio/test/microkorg-front.test.mjs
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { page } from "./jsdom.mjs";

let studio;
beforeEach(async () => {
	studio = page();
	await studio.until('typeof booted!=="undefined"&&booted');
	await studio.run(() => openGearPage("mk"));
});
afterEach(() => {
	const { errors } = studio;
	studio.close();
	assert.deepEqual(errors, [], "the page met an error");
});
/** Presses keys of the panel, one after the other: "shift", "n3" (PROGRAM NUMBER 4), "write" and so on. */
const press = (...names) =>
	studio.run(async (names) => {
		for (const name of names) {
			document.querySelector(`#gvMk [data-mkf="${name}"]`).click();
			await new Promise((done) => setTimeout(done));
		}
	}, names);
const turn = (knob, value) =>
	studio.run(
		([knob, value]) => {
			const input = document.querySelector(`#gvMk [data-mkknob="${knob}"]`);
			input.value = value;
			input.dispatchEvent(new Event("input"));
		},
		[knob, value],
	);
/** Turns EDIT SELECT 1 or 2 to the section of this name. */
const select = (dial, name) =>
	studio.run(
		([dial, name]) =>
			turnMkDial(
				dial - 1,
				MK_SECTIONS[mkKind()][dial - 1].findIndex(([words]) => words === name),
			),
		[dial, name],
	);
const sign = () => studio.run(() => mkDisplay().sign);
const lights = (state) =>
	studio.run((state) => [...document.querySelectorAll(`#gvMk .mkkey.${state}`)].map((key) => key.dataset.mkf), state);
const lamps = (state = "lit") =>
	studio.run(
		(state) =>
			[...document.querySelectorAll(`#gvMk .mkled.${state}`)]
				.map((led) => led.dataset.mkled)
				.filter((name) => name !== "tempo"),
		state,
	);
const choose = (from) => studio.run((from) => chooseMkProgram(from), from);

it("p. 8: chooses any of 128 programs by side, bank and number, at the moment one of them changes", async () => {
	assert.equal(await sign(), "A.11");
	await press("side");
	assert.equal(await sign(), "b.11");
	await studio.run(() => turnMkBank(1));
	await press("n5");
	assert.equal(await sign(), "b.26");
	assert.deepEqual(
		(await lights("lit")).filter((name) => /^(n|side)/.test(name)),
		["side", "n5"],
	);
	const all = await studio.run(() => Array.from({ length: 128 }, (_, place) => mkStored(place).program));
	assert.equal(new Set(all.map(({ name }) => name)).size, 128);
	assert.ok(
		all.every(({ mode }, place) => (mode === "vocoder") === place % 64 >= 56),
		"the last bank speaks",
	);
	const names = await studio.run(() => [mk.program.name, mkStored(77).program.name]);
	assert.equal(names[0], names[1]);
});
it("p. 9: turns cutoff, resonance, attack, release and tempo until a dial chooses a section", async () => {
	await choose("mk-2");
	assert.deepEqual(await lamps(), ["synth1", "synth2"]);
	await turn(0, 31);
	await turn(2, 44);
	await turn(3, 55);
	await turn(4, 99);
	const { one, tempo } = await studio.run(() => mk.program);
	assert.deepEqual([one.cutoff, one.a1, one.a2, one.r1, one.r2, tempo], [31, 44, 44, 55, 55, 99]);
	await select(1, "OSC 2");
	assert.deepEqual(await lamps(), ["synth1"]);
	await turn(1, 2);
	assert.equal(await sign(), "SYc");
	assert.equal(await studio.run(() => mk.program.one.oscmod), 2);
	// The key that is lit brings the first state back, with the stored program.
	await press("n1");
	assert.deepEqual(await lamps(), ["synth1", "synth2"]);
});
it("has a knob for every parameter of its data, synth and vocoder", async () => {
	const missing = await studio.run(() => {
		const has = (kind) =>
			MK_SECTIONS[kind]
				.flat()
				.flatMap(([, knobs]) => knobs.filter(Boolean).map(([, key]) => key))
				.flatMap(
					(key) =>
						({ ctrl2: ["ctrl2", "dwgs"], "all.deltime": ["all.deltime", "all.delnote"] })[key] ??
						(/^lfo\dfreq$/.test(key) ? [key, key.replace("freq", "note")] : [key]),
				);
		const common = Object.keys(MK_COMMON).map((key) => `all.${key}`);
		// These have keys of their own.
		const keyed = ["all.arp", "all.steps", "all.octave"];
		return ["synth", "vocoder"].flatMap((kind) =>
			[...Object.keys(kind === "synth" ? MK_TIMBRE : MK_VOCODER), ...common].filter(
				(key) => !has(kind).includes(key) && !keyed.includes(key),
			),
		);
	});
	assert.deepEqual(missing, []);
});
it("p. 13: lights ORIGINAL VALUE where a knob stands at the stored value", async () => {
	await choose("mk-2");
	const stored = await studio.run(() => mk.program.one.cutoff);
	await select(1, "FILTER");
	await turn(1, stored - 9);
	assert.ok(!(await lamps()).includes("original"));
	await turn(1, stored);
	assert.ok((await lamps()).includes("original"));
});
it("p. 12: with SHIFT and an octave key, UP and DOWN move a value by one; SHIFT ends it", async () => {
	await choose("mk-2");
	await select(1, "FILTER");
	await turn(1, 60);
	await press("shift", "up", "up", "up");
	// Later than both at once would be.
	await studio.run(() => (mkFront.fine.at -= 300));
	await press("down");
	assert.equal(await studio.run(() => mk.program.one.cutoff), 61);
	await press("shift", "up");
	assert.deepEqual(await studio.run(() => [mk.program.one.cutoff, mk.octave]), [61, 1]);
});
it("p. 12, 64: brings a value back by both keys at once, and waits for a knob to be chosen first", async () => {
	await press("shift", "up");
	assert.equal(await sign(), "---");
	assert.deepEqual(await studio.run(() => [mk.octave, mkFront.isShift]), [0, false]);
	await choose("mk-2");
	await select(1, "FILTER");
	const first = await studio.run(() => mk.program.one.cutoff);
	await turn(1, 20);
	await turn(1, 30);
	await press("shift", "up", "up");
	await studio.run(() => new Promise((done) => setTimeout(done, 300)));
	await press("up", "down");
	assert.equal(await studio.run(() => mk.program.one.cutoff), first);
});
it("p. 9: colours the octave keys by how far they shift", async () => {
	const seen = [];
	for (let i = 0; i < 4; i++) {
		await press("up");
		seen.push(await studio.run(() => document.querySelector('#gvMk [data-mkf="up"]').dataset.reach));
	}
	assert.deepEqual(seen, ["1", "2", "3", "3"]);
	assert.ok((await lights("lit")).includes("up"));
});
it("p. 61: chooses the timbre by a control change, and lets its number be another", async () => {
	await studio.run(() => {
		const port = { id: "7", name: "microKORG MIDI" };
		readControllers({ status: "on", inputs: [port], outputs: [port], devices: [] });
		openGearPage("mk");
	});
	const receive = (bytes) => studio.run((bytes) => hearControllers([{ port: "7", bytes, at: Date.now() }]), bytes);
	const part = () => studio.run(() => [mk.part, mkFront.isSynced]);
	await receive([0xb0, 95, 127]);
	assert.deepEqual(await part(), ["two", false]);
	await receive([0xb0, 95, 1]);
	assert.deepEqual(await part(), ["one", true]);
	await select(2, "MIDI");
	await press("shift", "n4");
	await turn(0, 30);
	assert.equal(await sign(), "C.30");
	await press("n4");
	await receive([0xb0, 30, 127]);
	assert.deepEqual(await part(), ["two", false]);
});
it("p. 62: writes all programs, the whole instrument's settings, or both into files of KORG's lengths", async () => {
	const files = await studio.run(async () => {
		const out = [];
		pi.save = async (name, blob) => out.push([name, Array.from(new Uint8Array(await blob.arrayBuffer()))]);
		setMkGlobal({ tune: 4350, transpose: -3, curve: 90, filter: [1, 0, 1, 1] });
		for (const choice of [1, 2, 3]) dumpMk(choice);
		await new Promise((done) => setTimeout(done, 50));
		return out;
	});
	// The table of the manual counts 37157, 229 and 37386 bytes of data; five more begin a message and one ends it.
	assert.deepEqual(
		files.map(([name, bytes]) => [name, bytes[4], bytes.length - 6]),
		[
			["synth 128.syx", 0x4c, 37157],
			["synth global.syx", 0x51, 229],
			["synth all.syx", 0x50, 37386],
		],
	);
	const settings = await studio.run((bytes) => Array.from(mkFromMidi(bytes.slice(5, -1))), files[1][1]);
	assert.deepEqual(settings.slice(0, 6), [256 - 50, 256 - 3, 1, 90, 8, 4]);
	assert.deepEqual([settings[10], settings[11], settings[17]], [90, 95, 0b1000001]);
	assert.deepEqual([settings[18], settings[18 + 12], settings[18 + 40]], [5, 74, 94]);
	assert.equal(await studio.run((bytes) => mkProgramsIn(bytes).length, files[2][1]), 128);
});
it("p. 14: edits one timbre, the other, or both, and lets one alone be heard", async () => {
	await choose("mk-1");
	await select(1, "AMP");
	await press("timbre");
	await turn(0, 50);
	assert.deepEqual(await studio.run(() => [mk.program.one.level, mk.program.two.level]), [127, 50]);
	await studio.run(() => {
		mkFront.isSynced = true;
		mk.part = "one";
		renderMk();
	});
	assert.deepEqual(
		(await lamps()).filter((name) => /timbre/.test(name)),
		["timbre1", "timbre2"],
	);
	await turn(0, 70);
	assert.deepEqual(await studio.run(() => [mk.program.one.level, mk.program.two.level]), [70, 70]);
	await press("timbre");
	assert.equal(await studio.run(() => mkFront.isSynced), false);
	const sounds = () =>
		studio.run(() => {
			setMkValue("all", "arp", 0);
			const { synth } = mkPlayer();
			synth.allOff();
			for (const voice of synth.voices) voice.eg2.stage = "off";
			synth.noteOn(60, 100);
			return [...new Set(synth.voices.filter(({ sounds }) => sounds).map(({ part }) => part))];
		});
	await press("shift", "timbre");
	assert.deepEqual(await lamps("blinks"), ["timbre1"]);
	assert.deepEqual(await sounds(), [0]);
	await press("shift", "timbre");
	assert.deepEqual(await sounds(), [1]);
	await press("timbre");
	assert.deepEqual(await sounds(), [0, 1]);
});
it("p. 11: the numbers are the arpeggio's steps while ARPEG. A or B is chosen", async () => {
	await choose("mk-2");
	await select(2, "ARPEG. B");
	await turn(3, 5); // six steps
	await press("n1", "n4");
	assert.equal(await studio.run(() => mk.program.all.steps), 255 ^ 0b10010);
	assert.deepEqual(
		(await lights("lit")).filter((name) => /^n/.test(name)),
		["n0", "n2", "n3", "n5"],
	);
	assert.deepEqual(
		(await lights("blinks")).filter((name) => /^n/.test(name)),
		["n1", "n4"],
	);
});
it("p. 58: writes a program to a chosen place, and SHIFT cancels", async () => {
	await choose("mk-2");
	await turn(0, 17);
	await press("write");
	assert.deepEqual(await lights("blinks"), ["write"]);
	await press("n6", "shift");
	assert.equal(await studio.run(() => mkUnitPrograms().length), 0, "nothing was written");
	await press("write", "side", "n6", "write");
	assert.equal(await sign(), "wrt");
	assert.deepEqual(
		await studio.run(() => [mkUnitPrograms().length, mkStored(70).program.one.cutoff, mk.from, mkFront.place]),
		[128, 17, "unit:71", 70],
	);
	assert.equal(
		await studio.run(() => mkStored(0).program.name),
		await studio.run(() => MK_PROGRAMS[0].name),
		"the others stay",
	);
});
it("p. 63: writes nothing while it is protected", async () => {
	await press("shift", "n7");
	assert.equal(await sign(), "wtP");
	await turn(0, 1);
	await press("n7", "write");
	assert.equal(await sign(), "Pct");
	assert.equal(await studio.run(() => mkFront.write), null);
});
it("p. 59: copies a timbre from another program, swaps the two, and begins anew", async () => {
	await choose("mk-1");
	await press("shift", "n0");
	assert.equal(await sign(), "CPt");
	await press("n0");
	assert.equal(await sign(), "---", "no program was chosen yet");
	await turn(0, 8);
	assert.ok((await lights("blinks")).includes("n0"));
	await press("n0");
	assert.ok(await studio.run(() => JSON.stringify(mk.program.one) === JSON.stringify(mkStored(8).program.one)));
	const before = await studio.run(() => mk.program);
	await press("shift", "n1", "n1");
	const after = await studio.run(() => mk.program);
	assert.deepEqual([after.one, after.two], [before.two, before.one]);
	await press("shift", "n2", "n2");
	assert.deepEqual(await studio.run(() => [mk.program.name, mk.program.mode]), ["INIT", "single"]);
	await press("shift", "n1", "n1");
	assert.equal(await sign(), "Err", "a single program has nothing to swap");
});
it("p. 60: puts the bands' levels and places back", async () => {
	await choose("mk-22");
	await studio.run(() => {
		setMkValue("one", "band3", 5);
		setMkValue("one", "pan3", -20);
	});
	await press("shift", "n0", "n0", "shift", "n1", "n1");
	assert.deepEqual(await studio.run(() => [mk.program.one.band3, mk.program.one.pan3]), [127, 0]);
});
it("p. 60, 61: shuts out what the MIDI filter names, and gives a knob another number", async () => {
	const sent = [];
	await studio.run(() => {
		const port = { id: "7", name: "microKORG MIDI" };
		readControllers({ status: "on", inputs: [port], outputs: [port], devices: [] });
		openGearPage("mk");
	});
	const receive = (bytes) => studio.run((bytes) => hearControllers([{ port: "7", bytes, at: Date.now() }]), bytes);
	await choose("mk-2");
	await select(1, "FILTER");
	await press("shift", "n4");
	await turn(1, 20);
	assert.equal(await sign(), "C.20");
	await press("n4");
	await receive([0xb0, 20, 33]);
	assert.equal(await studio.run(() => mk.program.one.cutoff), 33);
	await press("shift", "n3");
	await turn(1, 0);
	assert.equal(await sign(), "diS");
	await press("n3");
	await receive([0xb0, 20, 99]);
	assert.equal(await studio.run(() => mk.program.one.cutoff), 33);
	await receive([0xc0, 2]);
	assert.equal(await sign(), "A.13");
	assert.deepEqual(sent, []);
});
it("p. 63: brings back one program or all of those it came with", async () => {
	const names = () => studio.run(() => [mkStored(3).program.name, mkStored(4).program.name]);
	const first = await names();
	await studio.run(() => storeMk({ 3: cleanMkProgram({ name: "Mine" }), 4: cleanMkProgram({ name: "Mine too" }) }));
	await press("shift", "n6");
	await turn(0, 0);
	await turn(1, 3);
	await press("n6");
	await studio.until("mkStored(3).program.name!=='Mine'");
	assert.deepEqual(await names(), [first[0], "Mine too"]);
	await press("shift", "n6");
	await turn(0, 1);
	await press("n6");
	await studio.until("mkUnitPrograms().length===0");
	assert.deepEqual(await names(), first);
	await studio.run(() => document.querySelector("#msg button").click());
	await studio.until("mkUnitPrograms().length===128");
	assert.deepEqual(await names(), [first[0], "Mine too"]);
});
it("p. 47: tunes and transposes the whole instrument, and plays with one strength", async () => {
	await select(2, "GLOBAL");
	await turn(0, 4420);
	assert.equal(await sign(), "42.0");
	await turn(1, -12);
	await turn(2, 77);
	const [tune, velocity] = await studio.run(() => {
		pressMk(60, 0.2);
		const { synth } = mkPlayer();
		return [synth.tune, synth.keys[0].velocity];
	});
	assert.ok(Math.abs(tune - (12 * Math.log2(442 / 440) - 12)) < 1e-9);
	assert.equal(velocity, 77);
});
it("p. 47, 51: past the arpeggiator for MIDI, and no sound of its own from the keys with LOCAL off", async () => {
	await choose("mk-4");
	const held = () =>
		studio.run(() => {
			const { synth } = mkPlayer();
			return { arp: synth.keys.length, direct: synth.direct.size };
		});
	const midi = (on) => studio.run((on) => playedNote({ on, note: 50, velocity: 1, at: 0 }), on);
	await midi(true);
	assert.deepEqual(await held(), { arp: 1, direct: 0 });
	await midi(false);
	await select(2, "GLOBAL");
	await turn(3, 0);
	assert.equal(await sign(), "PoS");
	await midi(true);
	assert.deepEqual(await held(), { arp: 0, direct: 1 });
	await midi(false);
	assert.deepEqual(await held(), { arp: 0, direct: 0 });
	await select(2, "MIDI");
	await turn(1, 0);
	await studio.run(() => pressMk(60));
	assert.deepEqual(await held(), { arp: 0, direct: 0 });
});
it("p. 50, 51: runs with a MIDI clock that comes in, unless its own is wanted", async () => {
	await choose("mk-4");
	const tempo = () =>
		studio.run(() => {
			mkPlayer();
			mkClock.ticks.length = 0;
			for (let i = 0; i < 60; i++) hearMkClock(1000 + (i * 60_000) / (24 * 90));
			return Math.round(mk.player.synth.program.tempo);
		});
	assert.equal(await tempo(), 90);
	await studio.run(() => setMkValue("one", "cutoff", 40));
	assert.equal(await studio.run(() => Math.round(mk.player.synth.program.tempo)), 90, "also after a knob was turned");
	await select(2, "MIDI");
	await turn(2, 0);
	await studio.run(() => setMkProgram({ ...mk.program, tempo: 140 }, ""));
	assert.equal(await sign(), "int");
	assert.equal(await tempo(), 140);
});
it("p. 7: plays its demo songs, and gives the program back", async () => {
	await choose("mk-2");
	await press("shift", "arp");
	assert.equal(await sign(), "d. 1");
	await studio.until("mk.player.synth.keys.length>0||mk.player.synth.voices.some(({sounds})=>sounds)");
	await press("n2");
	assert.equal(await sign(), "d. 3");
	await press("shift");
	assert.deepEqual(await studio.run(() => [mkFront.demo, mk.player.synth.program.name]), [null, "Sunrise Lead"]);
	assert.equal(await studio.run(() => mk.player.synth.keys.length), 0);
});
it("shows every value in three signs it can draw", async () => {
	const wrong = await studio.run(() => {
		const out = [];
		for (const place of [1, 0, 56])
			for (const own of [{}, { wave1: 5, lfo1tempo: 1, lfo2tempo: 1 }]) {
				const { program } = mkStored(place);
				mk.program = cleanMkProgram({
					...program,
					one: { ...program.one, ...own },
					all: { ...program.all, delsync: own.wave1 ? 1 : 0 },
				});
				for (const [dial, sections] of MK_SECTIONS[mkKind()].entries())
					for (const [i, [name, knobs]] of sections.entries())
						for (const entry of knobs) {
							const knob = entry && mkKnob(entry[1]);
							if (!knob) continue;
							for (let value = knob.min; value <= knob.max; value++) {
								const sign = knob.sign(value) ?? "?";
								const signs = sign.replaceAll(".", "");
								if (signs.length > 3 || [...signs].some((char) => char !== " " && !MK_BARS[char]))
									out.push([dial, i, name, entry[0], value, sign].join(" "));
							}
						}
			}
		return out;
	});
	assert.deepEqual(wrong.slice(0, 10), []);
});
