// The page of the MT-40, in jsdom: its panel, its rhythm, and its way into the DAW.
// WEBAUDIO=<folder with node-web-audio-api>/ node --test studio/test/mt40-page.test.mjs
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { page } from "./jsdom.mjs";

let studio;
beforeEach(async () => {
	studio = page();
	await studio.until('typeof booted!=="undefined"&&booted');
	await studio.run(() => openGearPage("mt40"));
});
afterEach(() => {
	const { errors } = studio;
	studio.close();
	assert.deepEqual(errors, [], "the page met an error");
});
const press = (selector) => studio.run((selector) => document.querySelector(`#gvMt40 ${selector}`).click(), selector);
const key = (code, type = "keydown") =>
	studio.run(
		([code, type]) => document.body.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true })),
		[code, type],
	);
const state = () =>
	studio.run(() => ({ state: mt40.state, auto: isMt40BassAuto(), root: mt40.root, bpm: mt40.bpm, tone: mt40Tone() }));
/** What each step of a beat's twelve ticks does, over `beats` beats from the start. */
const ticks = (beats) =>
	studio.run((beats) => Array.from({ length: beats * MT40_TICKS }, (_, tick) => mt40Tick(tick)), beats);

it("one press plays the dancehall riddim: rock, slowed down, with its bass on D", async () => {
	await press('[data-mt="dancehall"]');
	assert.deepEqual(await state(), { state: "running", auto: true, root: 38, bpm: 84, tone: 0 });
	assert.equal(await studio.run(() => document.querySelector('[data-rhythm="rock"]').ariaPressed), "true");
});
it("lays the rhythm on two tracks as notes, takes its tempo while there is no song, and undoes it in one step", async () => {
	await press('[data-mt="dancehall"]');
	await studio.run(() => layMt40Rhythm());
	const laid = await studio.run(() => ({
		clips: clips().map(({ name, at, len, src }) => [name, at, len, src.sound, src.bars, src.notes.length]),
		tracks: new Set(clips().map(({ trk }) => trk)).size,
		bpm: project.bpm,
		page: currentPage,
		state: mt40.state,
	}));
	assert.deepEqual(laid, {
		clips: [
			["キーボード ドラム", 0, 32, "mt40-drums", 2, 22],
			["キーボード ベース", 0, 32, "mt40-bass-short", 2, 28],
		],
		tracks: 2,
		bpm: 84,
		page: "daw",
		state: "stopped",
	});
	await studio.run(() => undoChange());
	assert.equal(await studio.run(() => clips().length), 0);
});
it("lays a waltz as whole bars of the loop: twice its two bars", async () => {
	await press('[data-rhythm="waltz"]');
	await studio.run(() => layMt40Rhythm());
	const [drums] = await studio.run(() => clips().map(({ len, src }) => ({ len, bars: src.bars, notes: src.notes })));
	assert.equal(drums.bars, 3);
	assert.equal(drums.len % 12, 0);
	assert.ok(drums.notes.some(([at]) => at >= 24) && drums.notes.every(([at]) => at < 48));
});
it("waits, once synchro is pressed, for a bass key, and plays the bass in it", async () => {
	await press('[data-mt="fill"]');
	assert.equal((await state()).state, "armed");
	await key("Digit6"); // F
	assert.deepEqual(await state(), { state: "running", auto: true, root: 41, bpm: 88, tone: 0 });
});
it("plays the second bar's answer only while no bass key is held", async () => {
	await press('[data-rhythm="pops"]');
	await studio.run(() => (mt40.auto = true));
	const second = async () =>
		(await ticks(8))
			.slice(48)
			.map(({ bass }) => bass)
			.filter((semis) => semis !== null);
	assert.deepEqual(await second(), [0, -5, -3, -1]);
	await key("Digit1");
	assert.deepEqual(await second(), [0, 0, 7, 7]);
	await key("Digit1", "keyup");
	assert.deepEqual(await second(), [0, -5, -3, -1]);
});
it("breaks the rhythm up until the bar ends, with the other drum at each press", async () => {
	await studio.run(() => startMt40Rhythm());
	const fill = () =>
		studio.run(() => {
			pressMt40Fill();
			releaseMt40Fill();
			const inBar = Array.from({ length: 24 }, (_, i) => mt40Tick(24 + i));
			const next = mt40Tick(48);
			return {
				drums: [...new Set(inBar.flatMap(({ drums }) => drums))],
				strokes: inBar.flatMap(({ drums }) => drums).length,
				next: next.drums,
			};
		});
	assert.deepEqual(await fill(), { drums: ["kick"], strokes: 4, next: ["kick", "hat"] });
	assert.deepEqual(await fill(), { drums: ["snare"], strokes: 8, next: ["kick", "hat"] });
});
it("chooses tones by the white keys while SET is on, for the memory in use", async () => {
	await press('[data-mt="setting"]');
	await key("KeyS"); // D, the ninth white key
	await key("KeyS", "keyup");
	await press('[data-mt="setting"]');
	assert.equal((await state()).tone, 8);
	await press('[data-slot="1"]');
	assert.equal((await state()).tone, 5, "the second memory still holds what it held");
});
it("chooses silence by a black key", async () => {
	await press('[data-mt="setting"]');
	await key("KeyW");
	await key("KeyW", "keyup");
	await press('[data-mt="setting"]');
	const sounds = await studio.run(() => {
		pressMt40(60);
		return mt40.voices.get(60);
	});
	assert.equal(sounds, null);
	assert.equal((await state()).tone, -1);
});
it("lets a chosen tone be heard only from a key held longer than a moment", async () => {
	const starts = await studio.run(async () => {
		let count = 0;
		const start = startMt40Voice;
		startMt40Voice = (...given) => {
			count++;
			return start(...given);
		};
		mt40.setting = true;
		pressMt40(60);
		releaseMt40(60);
		await new Promise((done) => setTimeout(done, MT40_HINT + 60));
		const short = count;
		pressMt40(62);
		await new Promise((done) => setTimeout(done, MT40_HINT + 60));
		releaseMt40(62);
		return [short, count];
	});
	assert.deepEqual(starts, [0, 1]);
});
it("is dead while it is switched off, and has forgotten its memories when it is on again", async () => {
	await studio.run(() => chooseMt40Tone(11));
	await press('[data-mt="dancehall"]');
	await press('[data-mt="power"]');
	await key("KeyA");
	await key("Digit1");
	await press('[data-mt="fill"]');
	await press('[data-mt="run"]');
	assert.deepEqual(await studio.run(() => [mt40.state, mt40.voices.size, mt40.bassKeys.size]), ["stopped", 0, 0]);
	await press('[data-mt="power"]');
	assert.equal((await state()).tone, 0);
	await key("KeyS");
	assert.equal(await studio.run(() => mt40.voices.size), 1);
	await press('[data-mt="power"]');
	await press('[data-tone="4"]');
	assert.deepEqual(await studio.run(() => [mt40.power, mt40Tone()]), [true, 4], "a tone of the list switches it on");
});
it("turns the bass down with the rhythm, not with the keys", async () => {
	const goes = await studio.run(() => {
		const { main, drums } = mt40Out();
		const to = [];
		const start = startMt40Voice;
		startMt40Voice = (context, destination, given) => {
			to.push([given.sound, destination === drums ? "rhythm" : destination === main ? "main" : "?"]);
			return start(context, destination, given);
		};
		pressMt40(60);
		pressMt40Bass(36);
		return to;
	});
	assert.deepEqual(goes, [
		["mt40-1", "main"],
		["mt40-bass", "rhythm"],
	]);
});
it("keeps notes while the added pedal is down, and lets them all go with it", async () => {
	const held = () => studio.run(() => [...mt40.voices.keys()]);
	await press('[data-mt="mod-pedal"]');
	await key("KeyA");
	await key("KeyA", "keyup");
	assert.deepEqual(await held(), [60]);
	await press('[data-mt="mod-pedal"]');
	assert.deepEqual(await held(), []);
});
it("plays a MIDI keyboard's low notes on the bass, the others on the keyboard", async () => {
	const held = () => studio.run(() => ({ bass: [...mt40.bassKeys.keys()], keys: [...mt40.voices.keys()] }));
	await studio.run(() => {
		playedNote({ on: true, note: 40, velocity: 1, at: 0 });
		playedNote({ on: true, note: 60, velocity: 1, at: 0 });
	});
	assert.deepEqual(await held(), { bass: [40], keys: [60] });
	await studio.run(() => {
		playedNote({ on: false, note: 40, velocity: 0, at: 0 });
		playedNote({ on: false, note: 60, velocity: 0, at: 0 });
	});
	assert.deepEqual(await held(), { bass: [], keys: [] });
});
it("falls silent when its page is left", async () => {
	await press('[data-mt="dancehall"]');
	await key("KeyA");
	await studio.run(() => showPage("dj"));
	assert.deepEqual(await studio.run(() => [mt40.state, mt40.voices.size]), ["stopped", 0]);
});
it("offers its sounds to melody clips, without settings they don't have", async () => {
	const choices = await studio.run(() =>
		[...document.querySelectorAll("#rSound [data-mt40] option")].map(({ value }) => value),
	);
	assert.equal(choices.length, 26);
	await studio.run(() => addClip({ t: "notes", sound: "mt40-8", bars: 1, notes: [[0, 4, 60, 100]] }, 4, "オルガン"));
	assert.deepEqual(
		await studio.run(() => {
			renderKeyboard();
			return [$("rSound").value, $("rTone").disabled];
		}),
		["mt40-8", true],
	);
});
it("starts drums alone with START, also after a start by a bass key", async () => {
	await press('[data-mt="fill"]');
	await key("Digit1");
	await key("Digit1", "keyup");
	await press('[data-mt="run"]');
	await press('[data-mt="run"]');
	assert.deepEqual(await state(), { state: "running", auto: false, root: 36, bpm: 88, tone: 0 });
});
it("keeps its place in the bar when another rhythm is chosen", async () => {
	await studio.run(() => {
		startMt40Rhythm();
		mt40.tick = 30;
	});
	await press('[data-rhythm="pops"]');
	assert.equal(await studio.run(() => mt40.tick), 30);
	await press('[data-rhythm="waltz"]');
	assert.equal(await studio.run(() => mt40.tick), 6);
});
it("lets no key or fill hang when the page is drawn anew under the hand", async () => {
	await studio.run(() => {
		startMt40Rhythm();
		pressMt40(60);
		pressMt40Fill();
		renderRouting();
	});
	assert.deepEqual(await studio.run(() => [mt40.voices.size, mt40.fillHeld]), [0, false]);
});
it("has eight voices: a ninth key takes that of the first", async () => {
	const held = await studio.run(() => {
		for (let i = 0; i < 9; i++) pressMt40(60 + i);
		return [...mt40.voices.keys()];
	});
	assert.deepEqual(held, [61, 62, 63, 64, 65, 66, 67, 68]);
});

/** What a tone of `hertz` at `level` comes out as, by `set` of the way out: its level, and that of its third partial. */
const through = (set, level = 0.5, hertz = 1000) =>
	studio.run(
		async ([set, level, hertz]) => {
			ensureAudio();
			const real = [audioCtx, routing.sources.daw.in];
			const context = new OfflineAudioContext(1, 44100, 44100);
			audioCtx = context;
			routing.sources.daw.in = context.destination;
			Object.assign(mt40, { out: null, volume: 1, dubEcho: 0, dubSpring: 0, drive: false, output: "line" }, set);
			const { main } = mt40Out();
			// Given back at once: the page's timers go on while this is rendered.
			[audioCtx, routing.sources.daw.in] = real;
			mt40.out = null;
			const tone = context.createOscillator();
			tone.frequency.value = hertz;
			const gain = context.createGain();
			gain.gain.value = level;
			tone.connect(gain).connect(main);
			tone.start();
			const samples = (await context.startRendering()).getChannelData(0).slice(22050);
			const part = (n) => {
				let [re, im] = [0, 0];
				for (let i = 0; i < samples.length; i++) {
					const turn = (2 * Math.PI * hertz * n * i) / 44100;
					re += samples[i] * Math.cos(turn);
					im += samples[i] * Math.sin(turn);
				}
				return (2 * Math.hypot(re, im)) / samples.length;
			};
			return [part(1), part(3)];
		},
		[set, level, hertz],
	);
it("passes its measured sound on untouched, and colors it only when asked to", async () => {
	const [level, third] = await through({});
	assert.ok(Math.abs(level - 0.5) < 0.001, `${level}`);
	assert.ok(third < 1e-4, `${third}`);
	const [low] = await through({}, 0.5, 40);
	assert.ok(Math.abs(low - 0.5) < 0.001, `the low of it: ${low}`);
	const [soft] = await through({ drive: true }, 0.02);
	assert.ok(Math.abs(soft - 0.02) < 0.0005, `what is soft is as loud with the drive: ${soft}`);
	const [, rounded] = await through({ drive: true }, 0.9);
	assert.ok(rounded > 0.01, `${rounded}`);
	const [small] = await through({ output: "speaker" }, 0.5, 60);
	assert.ok(small < 0.08, `the small speaker has no bass: ${small}`);
});
it("tunes what sounds along with the trimmer, and the tone of the list with it", async () => {
	const cents = await studio.run(() => {
		const given = [];
		const start = startMt40Voice;
		startMt40Voice = (context, destination, how) => {
			const voice = start(context, destination, how);
			const tune = (to) => {
				given.push(to);
				voice.tune(to);
			};
			return { ...voice, tune };
		};
		pressMt40(60);
		pressMt40Bass(36);
		setMt40Pitch(-30);
		startMt40Voice = (context, destination, how) => {
			given.push(how.cents);
			return start(context, destination, how);
		};
		document.querySelector('#gvMt40 [data-tone="3"]').click();
		startMt40Voice = start;
		return given;
	});
	assert.deepEqual(cents, [-30, -30, -30]);
});
it("leaves no echo of another riddim behind when dancehall is chosen", async () => {
	await studio.run(() => playMt40Preset({ rhythm: "rock", bpm: 74, root: 38, echo: 0.45, spring: 0.3, pitch: -15 }));
	await press('[data-mt="dancehall"]');
	assert.deepEqual(await studio.run(() => [mt40.dubEcho, mt40.dubSpring, mt40.pitch, mt40.bpm]), [0, 0, 0, 84]);
});
