// The microKORG's page, in jsdom: programs chosen, changed and kept, and the talk with a real one over a made-up MIDI line.
// WEBAUDIO=<folder with node-web-audio-api>/ node --test studio/test/microkorg-page.test.mjs
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { page } from "./jsdom.mjs";

let studio;
beforeEach(async () => {
	studio = page();
	await studio.until('typeof booted!=="undefined"&&booted');
	await studio.run(() => {
		mk.view = "all";
		openGearPage("mk");
	});
});
afterEach(() => {
	const { errors } = studio;
	studio.close();
	assert.deepEqual(errors, [], "the page met an error");
});
/** Plugs in a MIDI interface; what is sent to it is kept in `window.sent`. */
const plugIn = (name = "microKORG MIDI") =>
	studio.run((name) => {
		window.sent = [];
		const port = { id: "7", name };
		readControllers({ status: "on", inputs: [port], outputs: [port], devices: [] });
		const call = pi.desk;
		pi.desk = async (name, given) => {
			if (name !== "gearDo") return call?.(name, given);
			for (const { bytes } of given.orders) window.sent.push(Array.from(bytes));
		};
	}, name);
/** Bytes that come from the instrument, in packets as long as `size`. */
const receive = (bytes, size = 256) =>
	studio.run(
		([bytes, size]) => {
			for (let i = 0; i < bytes.length; i += size)
				hearControllers([{ port: "7", bytes: bytes.slice(i, i + size), at: Date.now() }]);
		},
		[bytes, size],
	);
const dial = (key, value) =>
	studio.run(
		([key, value]) => {
			const input = document.querySelector(`#gvMk [data-mkkey="${key}"]`);
			input.value = value;
			input.dispatchEvent(new Event(input.tagName === "SELECT" ? "change" : "input"));
		},
		[key, value],
	);
const inHand = () => studio.run(() => ({ name: mk.program.name, from: mk.from, mode: mk.program.mode }));

it("steps through its programs, and a moved dial makes it none of them", async () => {
	await studio.run(() => stepMkProgram(1));
	assert.deepEqual(await inHand(), { name: "Sunrise Lead", from: "mk-2", mode: "single" });
	await dial("one.cutoff", 33);
	assert.equal(await studio.run(() => mk.program.one.cutoff), 33);
	assert.deepEqual(await studio.run(() => [mk.from, $("mkProgram").value]), ["", ""]);
});
it("keeps a sound under its name, takes it off again, and brings that back", async () => {
	await dial("one.reso", 77);
	await studio.run(() => {
		$("mkName").value = "My Yard Bass 2026";
		return keepMkProgram();
	});
	assert.deepEqual(await inHand(), { name: "My Yard Bass", from: "mine:1", mode: "layer" });
	await studio.run(() => chooseMkProgram("mk-3"));
	await studio.run(() => chooseMkProgram("mine:1"));
	assert.equal(await studio.run(() => mk.program.one.reso), 77);
	await studio.run(() => dropMkProgram());
	assert.equal(await studio.run(() => mkMine().length), 0);
	await studio.run(() => document.querySelector("#msg button").click());
	await studio.until("mkMine().length===1");
});
it("shows what a mode has: two timbres, or the vocoder's bands and the microphone", async () => {
	const seen = () =>
		studio.run(() => ({
			timbres: [...document.querySelectorAll("#gvMk .mktop button")].filter(({ textContent }) =>
				/Timbre/.test(textContent),
			).length,
			bands: document.querySelectorAll('#gvMk [data-mkkey^="one.band"]').length,
			voice: !!document.querySelector("#gvMk .mkvoice"),
		}));
	assert.deepEqual(await seen(), { timbres: 2, bands: 0, voice: false });
	await studio.run(() => chooseMkProgram("mk-22"));
	assert.deepEqual(await seen(), { timbres: 0, bands: 8, voice: true });
});
it("opens with the sound that was in hand", async () => {
	await dial("one.cutoff", 21);
	await studio.until("project.mk?.now?.length>0");
	const state = await studio.run(() => structuredClone(pi.state.value));
	studio.close();
	studio = page({ state });
	await studio.until('typeof booted!=="undefined"&&booted');
	await studio.run(() => openGearPage("mk"));
	assert.deepEqual(await studio.run(() => [mk.program.name, mk.program.one.cutoff]), ["Island Gate", 21]);
});
it("lays a clip that plays the changed sound, or the program by its number", async () => {
	await studio.run(() => playMkInDaw());
	await studio.run(() => openGearPage("mk"));
	await dial("one.cutoff", 50);
	await studio.run(() => playMkInDaw());
	const [plain, own] = await studio.run(() =>
		clips()
			.toSorted((one, other) => (one.src.p ? 1 : 0) - (other.src.p ? 1 : 0))
			.map(({ src }) => ({ sound: src.sound, cutoff: src.p?.one.cutoff })),
	);
	assert.deepEqual([plain, own], [{ sound: "mk-1" }, { sound: "microkorg", cutoff: 50 }]);
	assert.equal(await studio.run(() => $("rTone").disabled), true);
});

it("lets an echo die away by itself, then rests", async () => {
	const seconds = await studio.run(() => {
		const node = { connect() {}, disconnect() {} };
		const { synth } = createMkPlayer({ sampleRate: 48000, createScriptProcessor: () => node }, null);
		synth.setProgram(cleanMkProgram({ one: { a2: 0, d2: 5, s2: 0, r2: 0 }, all: { deldepth: 115, deltime: 90 } }));
		synth.noteOn(60, 127);
		const out = [];
		for (let second = 0; second < 90; second++) {
			let peak = 0;
			for (let i = 0; i < 48000; i += 512) {
				const [left, right] = [new Float32Array(512), new Float32Array(512)];
				node.onaudioprocess({
					inputBuffer: { getChannelData: () => new Float32Array(512) },
					outputBuffer: { getChannelData: (side) => (side ? right : left) },
				});
				for (const x of left) peak = Math.max(peak, Math.abs(x));
			}
			if (!second) synth.noteOff(60);
			out.push(peak);
		}
		return out;
	});
	// What is heard last before it rests is too soft to miss.
	const last = seconds.findLastIndex((peak) => peak > 0);
	assert.ok(last > 6 && last < 80, `rests after ${last} s`);
	assert.ok(seconds[last] < 1e-3, `${seconds[last]}`);
});

// MARK: a real one

it("loads the instrument's current sound: asks, and takes the answer from many packets", async () => {
	await plugIn();
	await studio.run(() => askMk("current"));
	assert.deepEqual(await studio.run(() => window.sent), [[0xf0, 0x42, 0x30, 0x58, 0x10, 0xf7]]);
	const dump = await studio.run(() => mkDumpOf(cleanMkProgram({ name: "From Kingston", one: { cutoff: 12 } })));
	await receive(dump, 100);
	assert.deepEqual(await studio.run(() => [mk.program.name, mk.program.one.cutoff, mk.asked]), [
		"From Kingsto",
		12,
		null,
	]);
});
it("loads all 128 and numbers them as the instrument does", async () => {
	await plugIn();
	await studio.run(() => askMk("all"));
	const dump = await studio.run(() => {
		const all = new Uint8Array(254 * 128);
		for (let i = 0; i < 128; i++) all.set(mkBytesOf(cleanMkProgram({ name: `N${i}` })), i * 254);
		return [0xf0, 0x42, 0x30, 0x58, 0x4c, ...mkToMidi(all), 0xf7];
	});
	await receive(dump);
	await studio.until("mkUnitPrograms().length===128");
	assert.deepEqual(await studio.run(() => [mk.from, mkNumber(0), mkNumber(63), mkNumber(64), mkNumber(127)]), [
		"unit:1",
		"A11",
		"A88",
		"b11",
		"b88",
	]);
	// A program chosen on the instrument is chosen here.
	await receive([0xc0, 9, 0]);
	assert.equal((await inHand()).name, "N9");
});
it("moves the dials with the real knobs, without sending them back, and the real ones with the dials", async () => {
	await plugIn();
	await studio.run(() => saveMk({ live: true }));
	await receive([0xb0, 74, 99]);
	assert.deepEqual(
		await studio.run(() => [
			mk.program.one.cutoff,
			+document.querySelector('[data-mkkey="one.cutoff"]').value,
			window.sent.length,
		]),
		[99, 99, 0],
	);
	await dial("one.cutoff", 40);
	assert.deepEqual(await studio.run(() => window.sent.splice(0)), [[0xb0, 74, 40]]);
	// The arpeggiator has no control change of its own: it goes by numbers KORG calls NRPN.
	await studio.run(() => document.querySelector('[data-mkkey="all.arp"]').click());
	assert.deepEqual(await studio.run(() => window.sent.splice(0)), [[0xb0, 99, 0, 0xb0, 98, 2, 0xb0, 6, 0]]);
	await receive([0xb0, 99, 0, 0xb0, 98, 2, 0xb0, 6, 127]);
	assert.equal(await studio.run(() => mk.program.all.arp), 1);
	await studio.run(() => saveMk({ live: false }));
	await dial("one.cutoff", 60);
	assert.deepEqual(await studio.run(() => window.sent), []);
});
it("sends nothing to an instrument before it is told to, and never to one of another name", async () => {
	await plugIn();
	await dial("one.cutoff", 40);
	await studio.run(() => chooseMkProgram("mk-2"));
	assert.deepEqual(await studio.run(() => window.sent), [], "not switched on");
	await plugIn("Roland JUNO-DS");
	await studio.run(() => saveMk({ live: true }));
	await dial("one.cutoff", 50);
	await studio.run(() => chooseMkProgram("mk-3"));
	assert.deepEqual(await studio.run(() => window.sent), [], "another instrument");
	await studio.run(() => saveMk({ out: "Roland JUNO-DS" }));
	await dial("one.cutoff", 60);
	assert.deepEqual(await studio.run(() => window.sent), [[0xb0, 74, 60]], "chosen by hand");
});
it("hears the keys again after a dump that never ended", async () => {
	await plugIn();
	await receive([0xf0, 0x42, 0x30, 0x58, 0x4c, ...new Array(900).fill(1)]);
	await receive([0x90, 60, 100]);
	assert.deepEqual(await studio.run(() => mkPlayer().synth.keys.map(({ note }) => note)), [60]);
});
it("keeps the instrument's programs when a bank comes in half, and gives them back after a file", async () => {
	await plugIn();
	const bank = (count, letter) =>
		studio.run(
			([count, letter]) => {
				const all = new Uint8Array(254 * count);
				for (let i = 0; i < count; i++) all.set(mkBytesOf(cleanMkProgram({ name: letter + i })), i * 254);
				return [0xf0, 0x42, 0x30, 0x58, 0x4c, ...mkToMidi(all), 0xf7];
			},
			[count, letter],
		);
	const names = () => studio.run(() => [mkUnitPrograms().length, mkUnitPrograms()[1]?.name]);
	await receive(await bank(128, "A"));
	await studio.until("mkUnitPrograms().length===128");
	await receive(await bank(60, "B"));
	assert.match(await studio.run(() => $("msg").textContent), /途中で切れました/);
	assert.deepEqual(await names(), [128, "A1"]);
	await studio.run((bytes) => openMkFile(new File([Uint8Array.from(bytes)], "x.syx")), await bank(3, "C"));
	assert.deepEqual(await names(), [3, "C1"]);
	await studio.run(() =>
		[...$("msg").querySelectorAll("button")].find((one) => one.textContent === "前の音に戻す").click(),
	);
	await studio.until("mkUnitPrograms().length===128");
	assert.deepEqual(await names(), [128, "A1"]);
});
it("keeps its programs from a bank that comes in while they are protected", async () => {
	await plugIn();
	const first = await studio.run(() => mkStored(0).program.name);
	const bank = await studio.run(() => [
		0xf0,
		0x42,
		0x30,
		0x58,
		0x4c,
		...mkToMidi(mkBankBytes({ 0: cleanMkProgram({ name: "New" }) })),
		0xf7,
	]);
	await studio.run(() => setMkGlobal({ protect: 1 }));
	await receive(bank);
	assert.equal(await studio.run(() => mkStored(0).program.name), first);
	await studio.run(() => setMkGlobal({ protect: 0 }));
	await receive(bank);
	await studio.until("mkStored(0).program.name==='New'");
});
it("sends no program while the MIDI filter shuts system exclusive out, and tells why when asked to", async () => {
	await plugIn();
	await studio.run(() => {
		saveMk({ live: true });
		setMkGlobal({ filter: [1, 1, 1, 0] });
		chooseMkProgram("mk-3");
		askMk("current");
	});
	assert.deepEqual(await studio.run(() => window.sent), []);
	assert.match(await studio.run(() => $("msg").textContent), /Disable/);
});
it("offers the DAW only what sounds without a voice", async () => {
	const offered = await studio.run(() =>
		[...$("rSound").querySelectorAll("[data-mk] option")].filter(({ hidden }) => !hidden).map(({ value }) => value),
	);
	const mute = await studio.run((offered) => offered.filter((sound) => isMkMute(mkProgramFor(sound))), offered);
	assert.ok(offered.length > 15);
	assert.deepEqual(mute, []);
	await studio.run(() => {
		setMkProgram({ mode: "vocoder" }, "");
		playMkInDaw();
	});
	assert.match(await studio.run(() => $("msg").textContent), /そのまま鳴りません/);
	assert.equal(await studio.run(() => clips().length), 0);
});
it("sends and hears the patches and the vocoder's bands by the numbers of KORG's MIDI implementation", async () => {
	await plugIn();
	await studio.run(() => {
		saveMk({ live: true });
		chooseMkProgram("mk-2");
		window.sent.length = 0;
	});
	await dial("one.src1", 7); // the wheel for modulation
	await dial("one.dst2", 4); // the cutoff
	const numbers = () =>
		studio.run(() => window.sent.splice(0).map((bytes) => [bytes[2], bytes[5], bytes[8]].join(" ")));
	assert.deepEqual(await numbers(), ["4 0 126", "4 9 72"]);
	await receive([0xb0, 99, 4, 0xb0, 98, 0, 0xb0, 6, 0x65]);
	assert.equal(await studio.run(() => mk.program.one.src1), 6, "the wheel for pitch");
	await studio.run(() => {
		chooseMkProgram("mk-22");
		window.sent.length = 0;
	});
	await dial("one.pan3", -63);
	assert.deepEqual(await numbers(), ["4 36 1"]);
});
it("plays with the real keys and wheels", async () => {
	await plugIn();
	await receive([0x90, 60, 100, 0xe0, 0, 96, 0xb0, 1, 127]);
	const heard = () =>
		studio.run(() => ({
			keys: mk.player.synth.keys.map(({ note }) => note),
			bend: +mk.player.synth.bend.toFixed(2),
			wheel: mk.player.synth.wheel,
		}));
	assert.deepEqual(await heard(), { keys: [60], bend: 0.5, wheel: 1 });
	await receive([0x80, 60, 64]);
	assert.deepEqual((await heard()).keys, []);
});
it("says so when a file holds none of its sounds, and reads one it wrote", async () => {
	const said = await studio.run(async () => {
		await openMkFile(new File([Uint8Array.of(1, 2, 3)], "x.syx"));
		return $("msg").textContent;
	});
	assert.match(said, /見つかりませんでした/);
	await studio.run(() =>
		openMkFile(new File([Uint8Array.from(mkDumpOf(cleanMkProgram({ name: "Written" })))], "y.syx")),
	);
	assert.equal((await inHand()).name, "Written");
});
it("leaves no key sounding when its page is left, drawn anew, or shifted by an octave", async () => {
	const held = (then) =>
		studio.run((then) => {
			openGearPage("mk");
			pressMk(60);
			const before = mk.held.size;
			if (then === "page") showPage("dj");
			else if (then === "drawn") renderRouting();
			else document.body.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyX", bubbles: true }));
			return [before, mk.held.size, mk.player.synth.keys.length];
		}, then);
	for (const then of ["page", "drawn", "octave"]) assert.deepEqual(await held(then), [1, 0, 0], then);
});
it("learns how high a real MT-40's MIDI counts", async () => {
	await plugIn();
	await studio.run(() => {
		openGearPage("mt40");
		mt40.view = "real";
		mt40.learns = true;
		renderMt40();
	});
	await receive([0x90, 36, 100]);
	await studio.until("mt40Shift()===12");
	await receive([0x90, 36, 100]);
	assert.deepEqual(await studio.run(() => [...mt40.voices.keys()]), [48]);
	await receive([0x80, 36, 0]);
});
