// The desk, the voice page and the shelf without a browser (see jsdom.mjs): WEBAUDIO=<folder with node-web-audio-api>/ node --test studio/test/desk.test.mjs
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { page } from "./jsdom.mjs";

let p;
const files = new Map();
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a}, not ${b} ± ${by}`);
beforeEach(async () => {
	files.clear();
	p = page({
		files,
		music: {
			list: async (path) =>
				path === ""
					? { dirs: ["riddim"], files: [] }
					: {
							dirs: [],
							files: [
								{ name: "a.mp3", size: 10, type: "audio/mpeg" },
								{ name: "b.mp3", size: 11, type: "audio/mpeg" },
							],
						},
			read: async () => new Blob([new Uint8Array(10)]),
		},
	});
	await p.until('typeof booted!=="undefined"&&booted');
});
afterEach(() => {
	const { errors } = p;
	p.close();
	assert.deepEqual(errors, [], "the page met an error");
});
const between = (value, low, high, what) =>
	assert.ok(value > low && value < high, `${what}: ${value} is not between ${low} and ${high}`);
const set = (o) =>
	p.ev(
		`await pi.state.change(d=>{for(const k of Object.keys(d))if(/^(trk|clip):|^(dub|mst|dubrec|bpm)$/.test(k))delete d[k];Object.assign(d,${JSON.stringify(o)})})`,
	);
const beat = {
	t: "seq",
	bars: 1,
	swing: 0,
	pads: { 0: { name: "k", src: { t: "hit", k: "kick" }, vol: 0.8 } },
	steps: { 0: "x..............." },
};
const kick = (extra = {}) => ({
	bpm: 120,
	"trk:a": { name: "kick", ord: 0, vol: 0.8, ...extra },
	"clip:a": { trk: "a", at: 0, len: 8, off: 0, name: "kick", src: beat },
});
const level = (a, b) =>
	`(()=>{let e=0,x=M.getChannelData(0);for(let i=${a}*SAMPLE_RATE|0;i<${b}*SAMPLE_RATE;i++)e+=x[i]*x[i];return Math.sqrt(e/((${b}-${a})*SAMPLE_RATE))})()`;
it("prints a clip where it lies, to the sample", async () => {
	await set(kick());
	const at = await p.ev(
		`const M=await mixdown(),x=M.getChannelData(0),o=[];for(const b of [0,4]){let i=Math.round(b*.5*SAMPLE_RATE);const s=Math.max(0,i-300);let k=s;while(k<i+3000&&Math.abs(x[k])<.01)k++;o.push(k-i)}return [o,M.duration]`,
	);
	assert.ok(
		at[0].every((d) => d >= -8 && d < 60),
		`off by ${at[0]} samples`,
	);
	near(at[1], 8, 0.01, "length");
});
it("squeezes loud against quiet with the compressor", async () => {
	const ratio = async (cp) => {
		await set(kick({ cp }));
		return p.ev(`const M=await mixdown({raw:true});return ${level(0.0, 0.03)}/${level(0.16, 0.24)}`);
	};
	const open = await ratio(0);
	const tight = await ratio(1);
	assert.ok(tight < open * 0.82, `${open.toFixed(1)} -> ${tight.toFixed(1)}`);
});
it("answers in time with the echo", async () => {
	await set({ ...kick({ es: 0.8 }), dub: { time: 1, fb: 0.4, wow: 0, tone: 1, ret: 0.8, tank: 0, big: 0 } });
	const [dry, echo, twice] = await p.ev(
		`const M=await mixdown({raw:true});return [${level(0.42, 0.49)},${level(0.5, 0.62)},${level(1.0, 1.12)}]`,
	);
	assert.ok(echo > dry * 3, `the echo a beat later: ${echo} over ${dry}`);
	assert.ok(twice > 0.0008 && twice < echo, "and again, softer");
});
it("lets the echo of one note die away, as it is set at first and as long as it is said to", async () => {
	const note = { t: "notes", sound: "melodica", bars: 1, notes: [[0, 2, 69, 100]] };
	await set({
		bpm: 76,
		"trk:a": { name: "melody", ord: 0, vol: 0.8, es: 0.5 },
		"clip:a": { trk: "a", at: 0, len: 4, off: 0, name: "n", src: note },
		"clip:z": { trk: "a", at: 100, len: 4, off: 0, name: "n", src: note },
	});
	const [heard, later, latest] = await p.ev(
		`const M=await mixdown({raw:true});return [${level(0, 1)},${level(30, 31)},${level(70, 71)}]`,
	);
	assert.ok(later < heard / 100, `${later} of ${heard} after 30 s`);
	assert.ok(latest < 1e-4, `${latest} after 70 s`);
});
it("rings in the spring", async () => {
	await set({ ...kick({ rs: 1 }), dub: { tank: 1 } });
	const wet = await p.ev(`const M=await mixdown({raw:true});return ${level(0.7, 1.5)}`);
	await set(kick());
	const bare = await p.ev(`const M=await mixdown({raw:true});return ${level(0.7, 1.5)}`);
	assert.ok(wet > bare * 5 + 0.001, `${wet} over ${bare}`);
});
it("plays recorded dub moves back into the mix", async () => {
	await set({
		...kick(),
		"clip:a": { ...kick()["clip:a"], src: { ...beat, steps: { 0: "x...x...x...x..." } } },
		dubrec: {
			ev: [
				[4, "g:a", 0],
				[6, "g:a", 1],
			],
		},
	});
	const [on, off, back] = await p.ev(
		`const M=await mixdown({raw:true});return [${level(1.05, 1.9)},${level(2.05, 2.95)},${level(3.05, 3.9)}]`,
	);
	assert.ok(off < on * 0.02, `dropped: ${off}`);
	near(back / on, 1, 0.1, "back again");
	await set({
		...kick(),
		"clip:a": { ...kick()["clip:a"], src: { ...beat, steps: { 0: "x...x...x...x..." } } },
		dubrec: { ev: [[4, "big", 7]] },
	});
	const [full, thin] = await p.ev(`const M=await mixdown({raw:true});return [${level(0, 1.9)},${level(2.1, 3.9)}]`);
	assert.ok(thin < full * 0.35, `the big knob: ${thin} of ${full}`);
});
it("masters to the level it was asked for, under the ceiling", async () => {
	await p.ev(`unpackSong(BUILTIN_SONGS[0])`);
	await set({});
	await p.ev(`unpackSong(BUILTIN_SONGS[0])`);
	await p.until("clips().length>8");
	const r = await p.ev(
		`const r=await autoMaster(-11),M=await mixdown(),q=[M.getChannelData(0),M.getChannelData(1)];const m=truePeak(q);return {...r,lufs:measureLoudness(q,SAMPLE_RATE),peak:m}`,
	);
	console.log(
		`# mastered ${r.was.toFixed(1)} -> ${r.lufs.toFixed(1)} LUFS, peak ${r.peak.toFixed(3)}, low ${r.low} high ${r.high}`,
	);
	near(r.lufs, -11, 0.6, "loudness");
	assert.ok(r.peak <= 0.9);
});
it("loops the drawn range, then the picked clip, then all", async () => {
	await set(kick());
	assert.deepEqual(
		await p.ev(
			"daw.loop=true;daw.lr=[2,6];const a=playRange();daw.lr=null;daw.sel='a';const b=playRange();daw.sel=null;const c=playRange();daw.loop=false;return [a,b,c]",
		),
		[
			[2, 6],
			[0, 8],
			[0, 16],
		],
	);
});
it("draws the desk, the dub page and every other page without an error", async () => {
	await set(kick());
	await p.ev("showPage('daw')");
	for (const v of ["edit", "mix", "dub"]) await p.ev(`daw.view='${v}';daw.mixer='${v}'==='mix';renderDaw()`);
	assert.equal(await p.ev("return document.querySelectorAll('#dDub .drop').length"), 1);
	await p.ev("document.querySelector('#dDub .drop').click()");
	assert.equal(await p.ev("return document.querySelector('#dDub .drop').classList.contains('off')"), true);
	for (const t of ["voice", "pads", "gear", "dj"]) await p.ev(`showPage('${t}')`);
	for (const v of ["matrix", "devices", "rme", "mix"]) await p.ev(`openGearPage('${v}')`);
	assert.equal(await p.ev("return document.querySelectorAll('#gvMix .rstrip').length"), 8);
});
it("keeps a playlist in the order it is given", async () => {
	await p.ev("await commit({'dir:r':{path:'riddim',name:'riddim',ord:1}})");
	await p.until("folderSongs.length===2");
	await p.ev(
		"showPage('dj');await commit({'list:l':{name:'今夜',ids:['m:riddim/b.mp3','m:riddim/a.mp3'],ord:1}});currentShelf='list:l';renderShelves();renderSongList()",
	);
	assert.deepEqual(await p.ev("return shownSongs.map(t=>t.name)"), ["b", "a"]);
	await p.ev("await moveOnShelf('m:riddim/a.mp3',-1)");
	assert.deepEqual(await p.ev("renderSongList();return shownSongs.map(t=>t.name)"), ["a", "b"]);
});
it("keeps a voice memo as it was sung", async () => {
	await p.ev("showPage('voice');showVoicePage('memo');await startMemo()");
	assert.equal(p.hub.micOn, true);
	for (let i = 0; i < 40; i++)
		p.hub.mic(
			Float32Array.from({ length: 2048 }, (_, k) => 0.3 * Math.sin((2 * Math.PI * 220 * (i * 2048 + k)) / 48000)),
			48000,
		);
	await p.ev("await stopMemo()");
	assert.equal(p.hub.micOn, false);
	const [m] = await p.ev("return memos()");
	near(m.dur, (40 * 2048) / 48000, 0.02, "length");
	const f = files.get(m.id);
	assert.equal(f.use, "memo");
	assert.equal(f.blob.size, 44 + 40 * 2048 * 2);
});
it("hears how high a voice goes", async () => {
	await p.ev("showPage('voice');showVoicePage('train');ensureAudio()");
	await p.ev("trainingState.range={run:[]};microphone.users.add(scorePitch)");
	for (let i = 0; i < 12; i++)
		p.hub.mic(
			Float32Array.from({ length: 2048 }, (_, k) => 0.3 * Math.sin((2 * Math.PI * 220 * (i * 2048 + k)) / 48000)),
			48000,
		);
	assert.equal(await p.ev("return noteName(trainingState.range.lo)"), "A3");
	await p.ev("stopTraining()");
});
it("knows a song again from a noisy piece of it", async () => {
	const r = await p.ev(
		"const random=seededRandom(7);const b=new Map(),S2=[];for(const [n,t] of BUILTIN_SONGS.entries()){const r=await renderSong(t);S2.push(r.buffer.getChannelData(0));const q=fingerprint(S2[n],SAMPLE_RATE);q.h.forEach((h,i)=>{let e=b.get(h);if(!e)b.set(h,e=[]);e.push(n,q.t[i])})}const o=[];for(const [n,at,sp] of [[0,40,1],[1,52,1],[2,33,1.03]]){const x=new Float32Array(SAMPLE_RATE*8);for(let i=0;i<x.length;i++)x[i]=S2[n][Math.round((at*SAMPLE_RATE+i)*1/sp*sp+i*(sp-1))]*.4+(random()-.5)*.12;const g=recognizeSong(b,x,SAMPLE_RATE);o.push([g.song,g.sure])}const z=new Float32Array(SAMPLE_RATE*8).map(()=>random()-.5);o.push(recognizeSong(b,z,SAMPLE_RATE).sure);return o",
	);
	assert.deepEqual(
		r.slice(0, 3).map((x) => x[0]),
		[0, 1, 2],
	);
	assert.ok(r.slice(0, 3).every((x) => x[1]));
	assert.equal(r[3], false, "noise is no song");
});
// The studio's own graph on four outputs, each source a steady level, heard at the end of half a second.
const heard = (routing, phones = {}, more = "") =>
	p.ev(`
			const was = [audioCtx, window.AudioContext];
			await commit({ routing: ${JSON.stringify(routing)}, phones: ${JSON.stringify({ mode: "pair", ...phones })} }, false);
			const context = new OfflineAudioContext(4, 33075, 44100);
			context.createScriptProcessor = () => ({ connect() {}, disconnect() {} });
			window.AudioContext = function () { return context; };
			audioCtx = null;
			try {
				ensureAudio();
				const levels = { A: 0.1, B: 0.05, mic: 0.02 };
				for (const id in levels) {
					const source = context.createConstantSource();
					source.offset.value = levels[id];
					source.connect(sourceInput(id));
					source.start();
				}
				${more};
				applyRouting();
				const sound = await context.startRendering();
				return [0, 1, 2, 3].map((i) => sound.getChannelData(i)[30000]);
			} finally {
				// The next routing gets a sound of its own.
				[audioCtx, window.AudioContext] = [null, was[1]];
				liveDesk = samplerBus = mcBus = phonesBus = null;
				routing.sources = null;
				for (const deck of [deckA, deckB]) deck.n = null;
				await commit({ routing: null, phones: null }, false);
			}`);
it("mixes each source into each output on its own, as a TotalMix does", async () => {
	const plain = await heard({});
	near(plain[0], plain[1], 0.001, "left as right");
	assert.ok(plain[0] > 0.08 && Math.abs(plain[2]) < 1e-4, `speakers only: ${plain}`);
	// Deck B to the headphones at -6 dB, and out of the speakers: two mixes that don't touch.
	const cued = await heard({ sends: { "B:main": [-65, 0], "B:phones": [-6, 0] } }, { level: 1 });
	near(cued[0] / plain[0], 0.1 / 0.15, 0.02, "the speakers lose deck B");
	near(cued[2], 0.05 * 10 ** (-6 / 20) * 1.5, 0.002, "the headphones get it");
	// Panned hard left, muted, soloed.
	const left = await heard({ sends: { "A:main": [0, -1], "B:main": [-65, 0] } });
	assert.ok(left[0] > 0.05 && Math.abs(left[1]) < 1e-3, `left: ${left}`);
	const muted = await heard({ mute: { A: 1 } });
	near(muted[0] / plain[0], 0.05 / 0.15, 0.02, "without deck A");
	const solo = await heard({ solo: { A: 1 } });
	near(solo[0] / plain[0], 0.1 / 0.15, 0.02, "deck A alone");
	// DIM turns down the speakers, and what the headphones take from the master stays.
	const dimmed = await heard({}, { mix: 1, level: 1 }, "routing.dim = true");
	await p.ev("routing.dim = false");
	near(dimmed[0] / plain[0], 0.1, 0.01, "20 dB down");
	assert.ok(dimmed[2] > 0.08, `headphones: ${dimmed}`);
	// The microphone goes nowhere by itself; talking sends it to the headphones only.
	const talking = await heard({}, { level: 1 }, "routing.talking = true");
	await p.ev("routing.talking = false");
	near(talking[2], 0.02 * 1.5, 0.002, "talkback");
	near(talking[0], plain[0], 0.002, "not on the speakers");
});
it("silences a muted input in the headphones too, and lets talkback pass the mute", async () => {
	const sent = { sends: { "mic:phones": [0, 0] } };
	const open = await heard(sent, { level: 1 });
	near(open[2], 0.02 * 1.5, 0.002, "the input in the headphones");
	const muted = await heard({ ...sent, mute: { mic: 1 } }, { level: 1 });
	near(muted[2], 0, 0.0005, "muted");
	const aside = await heard({ ...sent, solo: { A: 1 } }, { level: 1 });
	near(aside[2], 0, 0.0005, "while another source is heard alone");
	const talking = await heard({ ...sent, mute: { mic: 1 } }, { level: 1 }, "routing.talking = true");
	await p.ev("routing.talking = false");
	near(talking[2], 0.02 * 1.5, 0.002, "talkback past the mute");
});
it("has the travel of a TotalMix fader", async () => {
	const [zero, back, low, six] = await p.ev(
		"return [dbToFader(0), faderToDb(dbToFader(-20)), dbToFader(-65), faderToDb(1)]",
	);
	near(zero, 0.817, 0.002, "0 dB");
	near(back, -20, 0.01, "there and back");
	assert.ok(low < 0.002);
	near(six, 6, 0.05, "the top");
});
it("recalls a mix that was kept as a snapshot", async () => {
	await p.ev(
		"audioCtx ?? ensureAudio(); await setSend('A','main',-12); await saveRouteSnapshot(3,'静か'); await setSend('A','main',0)",
	);
	assert.equal(await p.ev("await recallRouteSnapshot(3); return sendOf('A','main')[0]"), -12);
	assert.equal(await p.ev("return recallRouteSnapshot(5)"), false);
});
it("shows and sounds a fader's level of before again when the move is undone", async () => {
	const back = await p.ev(`
		ensureAudio();
		openGearPage("mix");
		const level = routing.sources.A.sends.get("main").gain.gain;
		const [told, tell] = [[], level.setTargetAtTime.bind(level)];
		level.setTargetAtTime = (value, ...when) => (told.push(value), tell(value, ...when));
		await setSend("A", "main", -20);
		renderRouting();
		const shown = () => document.querySelector('#gvMix input[aria-label="デッキ A の音量"]').closest(".rstrip").querySelector(".db").textContent;
		const moved = shown();
		await undoChange();
		return [moved, shown(), told.at(-1), sendOf("A", "main")[0]]`);
	assert.deepEqual(back, ["−20", "0", 1, 0]);
});
it("starts the recording's own mix from the main one", async () => {
	await p.ev("ensureAudio(); await setSend('A','main',-12)");
	assert.deepEqual(
		await p.ev(
			"await setSend('mc','rec',-3); return [routeSettings().recSame, sendOf('A','rec')[0], sendOf('mc','rec')[0]]",
		),
		[false, -12, -3],
	);
});
/** What has the focus on the devices' page, once `stale` (kept as `window.stale`) was drawn anew. */
const focusAfterRedraw = async () => {
	await p.until("!stale.isConnected");
	return p.ev("const now = document.activeElement; return [now.tagName, now.ariaLabel || now.textContent]");
};
it("leaves a fader in hand when a step on the keys draws the mixer anew", async () => {
	const label = await p.ev(`
		openGearPage("mix");
		window.stale = document.querySelector("#gvMix input.f.v");
		stale.focus();
		stale.value = +stale.value - 0.01;
		stale.dispatchEvent(new Event("input", { bubbles: true }));
		stale.dispatchEvent(new Event("change", { bubbles: true }));
		return stale.ariaLabel`);
	assert.deepEqual(await focusAfterRedraw(), ["INPUT", label]);
});
it("keeps the level a held fader or dial tries out while the outputs are looked after", async () => {
	const held = await p.ev(`
		ensureAudio();
		await updatePhones({ mode: "split", level: 0.8 });
		/** What a level was told last, from now on. */
		const told = (level) => {
			const [all, tell] = [[], level.setTargetAtTime.bind(level)];
			level.setTargetAtTime = (value, ...when) => (all.push(+value.toFixed(2)), tell(value, ...when));
			return () => all.at(-1);
		};
		// The studio routes its outputs anew when an interface comes or goes, as it does every two seconds.
		const interfaceGoes = () => readControllers({ status: "on", inputs: [], outputs: [], devices: [], output: "" });
		const held = [];
		for (const [view, name, level, to] of [
			["mix", "デッキ A の音量", routing.sources.A.sends.get("main").gain.gain, dbToFader(-20)],
			["devices", "音量", phonesBus.out.gain, 0.2],
		]) {
			openGearPage(view);
			const control = document.querySelector(\`#v-gear input[aria-label="\${name}"]\`);
			const last = told(level);
			control.value = to;
			control.dispatchEvent(new Event("input", { bubbles: true }));
			interfaceGoes();
			held.push(last());
			control.dispatchEvent(new Event("change", { bubbles: true }));
		}
		return held`);
	assert.deepEqual(held, [0.1, 0.06]);
});
it("leaves a cell of the matrix in hand when it is switched with the keys", async () => {
	const place = `[...document.querySelectorAll("#gvMatrix td button")].indexOf(document.activeElement)`;
	const before = await p.ev(`
		openGearPage("matrix");
		window.stale = document.querySelectorAll("#gvMatrix td button")[7];
		stale.focus();
		const at = ${place};
		stale.click();
		return at`);
	await focusAfterRedraw();
	assert.equal(await p.ev(`return ${place}`), before);
});
it("takes −∞ typed into a cell of the matrix as it shows it for silence", async () => {
	const level = await p.ev(`
		openGearPage("matrix");
		// Deck A into the speakers, at 0 dB.
		document.querySelector("#gvMatrix td button").dispatchEvent(new Event("contextmenu", { cancelable: true }));
		const field = document.querySelector("input.typein");
		field.value = "−∞";
		field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
		for (let i = 0; i < 100 && sendOf("A", "main")[0] === 0; i++) await new Promise((resolve) => setTimeout(resolve, 5));
		return sendOf("A", "main")[0]`);
	assert.equal(level, -65);
});
it("leaves a choice of the devices in hand when it is made with the keys", async () => {
	await p.ev(`
		openGearPage("devices");
		window.stale = [...document.querySelectorAll("#gvDevices button")].find((button) => button.textContent === "分配ケーブル");
		stale.focus();
		stale.click()`);
	assert.deepEqual(await focusAfterRedraw(), ["BUTTON", "分配ケーブル"]);
});
it("ends the test of the input and the teaching of a control with the devices' view", async () => {
	const left = await p.ev(`
		openGearPage("devices");
		await setInputTest(true);
		gearLine.learning = { action: "play", deck: "A" };
		const before = [inputTest.on, microphone.users.size];
		document.querySelector('[data-gv="mix"]').click();
		for (let i = 0; i < 100 && microphone.users.size; i++) await new Promise((resolve) => setTimeout(resolve, 5));
		return [...before, inputTest.on, microphone.users.size, gearLine.learning]`);
	assert.deepEqual(left, [true, 1, false, 0, null]);
});
it("offers no fader for the recording, which has no level of its own", async () => {
	const parts = await p.ev(`
		openGearPage("mix");
		const strip = [...document.querySelectorAll("#gvMix .outs .rstrip")].find((one) => one.textContent.includes("録音と配信"));
		return [strip.querySelector("input.f.v").disabled, strip.querySelector(".db").tagName, strip.querySelector(".db").textContent]`);
	assert.deepEqual(parts, [true, "SPAN", "スピーカーと同じ"]);
});
/** The Mac tells of `devices` beside its own speakers, the first of them in use. */
const connected = (...devices) => `
	const line = gearLine.now;
	const built = { id: "spk", name: "Speakers", kind: "built-in", ins: 0, outs: 2 };
	const some = ${JSON.stringify(devices)};
	gearLine.now = {
		status: "on", words: "", inputs: [], outputs: [], output: some[0].id, input: "",
		devices: [built, ...some].map((one) => ({ kind: "usb", rate: 48000, rates: [48000], maker: "", inNames: [], outNames: [], ...one })),
	};`;
const UCX = { id: "ucx", name: "Fireface UCX (1)", maker: "RME", ins: 18, outs: 18 };
const control = (id, what, kind, low, high, more = {}) => ({
	id,
	what,
	kind,
	low,
	high,
	name: "",
	choices: [],
	locked: false,
	...more,
});
/** Runs `steps` with an interface whose mixer has `strips` and `values`; `sent` is what the page asked of it. */
const withMixer = (device, strips, values, steps) =>
	p.ev(`${connected(device)}
	const desk = pi.desk;
	const sent = [];
	const values = ${JSON.stringify(values)};
	let version = 1;
	pi.desk = async (name, args) => {
		if (name === "gearDo") return void sent.push(...args.orders);
		if (name !== "mixerSync") return desk(name, args);
		sent.push(...args.sends);
		for (const { id, value } of args.sends) values[id] = value;
		if (args.sends.length) version++;
		return {
			status: "on", words: "", name: "", version, mixes: [], mix: "",
			...(args.since < 1 ? { strips: ${JSON.stringify(strips)} } : {}),
			values: args.since < version ? Object.entries(values).map(([id, value]) => ({ id, value })) : [],
		};
	};
	try {
		face.asked = "";
		openGearPage("rme");
		await syncFace();
		renderRouting();
		${steps}
	} finally {
		pi.desk = desk;
		gearLine.now = line;
		showPage("dj");
	}`);
const ANY = { id: "any", name: "Some Interface", ins: 2, outs: 4 };
it("shows and moves what any interface lets the Mac set, 48 V only to look at", async () => {
	const strips = [
		{
			id: "input-1",
			side: "input",
			name: "Mic 1",
			meter: "",
			controls: [
				control("g", "gain", "slider", 0, 60),
				control("v", "phantom", "switch", 0, 1, { locked: true }),
				control("p", "phase", "switch", 0, 1),
			],
		},
	];
	const got = await withMixer(
		ANY,
		strips,
		{ g: 30, v: 1, p: 0 },
		`
		const strip = document.querySelector("#gvRme .rstrip");
		const [power, phase] = strip.querySelectorAll(".rbtn button");
		const shown = [strip.querySelector(".rname").textContent, strip.querySelector(".db").textContent, power.ariaPressed, power.disabled];
		phase.click();
		const fader = document.querySelector("#gvRme .rstrip input.f");
		fader.value = 0.25;
		fader.oninput();
		fader.onchange();
		await syncFace();
		return [shown, sent];`,
	);
	assert.deepEqual(got, [
		["Mic 1", "+30", "true", true],
		[
			{ id: "p", value: 1 },
			{ id: "g", value: 15 },
		],
	]);
});
it("moves left and right of an interface's output with one fader while both stand alike", async () => {
	const side = (n) => ({
		id: `output-${n}`,
		side: "output",
		name: "",
		meter: "",
		controls: [control(`o${n}`, "level", "slider", -60, 0)],
	});
	const got = await withMixer(
		ANY,
		[1, 2, 3, 4].map(side),
		{ o1: -20, o2: -20, o3: -6, o4: -9 },
		`
		const names = [...document.querySelectorAll("#gvRme .rname")].map((one) => one.textContent);
		document.querySelector("#gvRme .rstrip input.f").value = 0.65;
		document.querySelector("#gvRme .rstrip input.f").onchange();
		await syncFace();
		return [names, sent];`,
	);
	assert.deepEqual(got[0], ["1/2", "3/4 L", "3/4 R"]);
	assert.deepEqual(got[1], [
		{ id: "o1", value: -15 },
		{ id: "o2", value: -15 },
	]);
});
it("leaves the computer's own sound out when all inputs of an interface are recorded", async () => {
	const names = ["Mic 1", "Mic 2", "Loopback 1", "Loopback 2"];
	const wanted = await p.ev(`${connected({ id: "l", name: "Some Interface", ins: 4, outs: 2, inNames: names })}
		gearLine.now.input = "l";
		try {
			return [wholeInput("Some Interface"), wholeInput(""), wholeInput("another")];
		} finally {
			gearLine.now = line;
		}`);
	assert.deepEqual(wanted, [[0, 1], [0, 1], "all"]);
});
it("says of a maker's mixer that nobody has tried it on a device, and not of what the driver offers", async () => {
	const strips = [
		{ id: "output-0", side: "output", name: "Main", meter: "", controls: [control("o", "level", "slider", -60, 0)] },
	];
	const apollo = { id: "a", name: "Apollo Twin X", maker: "Universal Audio", ins: 2, outs: 2 };
	const shown = await withMixer(
		apollo,
		strips,
		{ o: -40 },
		`
		const isSaid = () => $("gvRme").textContent.includes("まだ実機で確かめていません");
		const maker = isSaid();
		face.desk = "mac";
		face.asked = "";
		await syncFace();
		renderRouting();
		const driver = isSaid();
		face.desk = "";
		return [maker, driver];`,
	);
	assert.deepEqual(shown, [true, false]);
});
it("does not turn an interface up when its fader is pressed twice", async () => {
	const strips = [
		{ id: "output-0", side: "output", name: "", meter: "", controls: [control("o", "level", "slider", -60, 0)] },
	];
	const sent = await withMixer(
		ANY,
		strips,
		{ o: -40 },
		`
		document.querySelector("#gvRme .rstrip input.f").ondblclick();
		await syncFace();
		return sent;`,
	);
	assert.deepEqual(sent, []);
});
it("moves an interface's level from where it stands, however far from it the hand comes down", async () => {
	const strips = [
		{ id: "output-0", side: "output", name: "", meter: "", controls: [control("o", "level", "slider", -60, 0)] },
	];
	const [pressed, dragged, key] = await withMixer(
		ANY,
		strips,
		{ o: -40 },
		`
		const fader = document.querySelector("#gvRme .rstrip input.f");
		Object.defineProperty(fader, "offsetHeight", { value: 100 });
		const hand = (type, clientY) => {
			const event = new MouseEvent(type, { clientY, bubbles: true, cancelable: true });
			fader.dispatchEvent(event);
			return event.defaultPrevented;
		};
		const at = +fader.value;
		const taken = hand("pointerdown", 5);
		hand("pointermove", 5);
		const pressed = taken && +fader.value === at;
		hand("pointermove", -5);
		const dragged = Math.round((fader.value - at) * 100);
		const end = new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true });
		fader.dispatchEvent(end);
		hand("pointerup", -5);
		return [pressed, dragged, end.defaultPrevented];`,
	);
	assert.deepEqual([pressed, dragged, key], [true, 10, true]);
});
it("takes an interface into use with one press: output, input and the headphones where it has them", async () => {
	const got = await withMixer(
		UCX,
		[],
		{},
		`
		gearLine.now = { ...gearLine.now, output: "spk" };
		renderRouting();
		[...document.querySelectorAll("#gvRme button")].find((one) => one.textContent === "このインターフェースを使う").click();
		while (project.phones?.mode !== "pair") await new Promise((resolve) => setTimeout(resolve, 5));
		const kept = [sent, project.phones.main, project.phones.cue, project.mic.device, project.mic.channel];
		await commit({ phones: null, mic: null }, false);
		return kept;`,
	);
	assert.deepEqual(got, [
		[
			{ do: "output", id: "ucx" },
			{ do: "input", id: "ucx" },
		],
		0,
		6,
		"Fireface UCX (1)",
		0,
	]);
});
it("offers an interface that was just connected, and not one that was there already", async () => {
	const said = await p.ev(`
		const usb = { id: "u", name: "Some Interface", kind: "usb", ins: 2, outs: 2 };
		const phone = { id: "p", name: "Phone", kind: "phone", ins: 1, outs: 2 };
		const at = (...devices) => ({ status: "on", output: "spk", devices: [{ id: "spk", kind: "built-in", outs: 2 }, ...devices] });
		const words = [];
		for (const [before, now] of [[null, at(usb)], [at(), at(phone)], [at(usb), at(usb, phone)], [at(), at(usb)]]) {
			$("msg").textContent = "";
			noteInterfaces(before, now);
			words.push($("msg").textContent);
		}
		return words`);
	assert.deepEqual(said, ["", "", "", "Some Interface をつなぎました。ここで鳴らす"]);
});
it("offers the sound of a controller whose keys are told after it, with the headphones on its second pair", async () => {
	const got = await p.ev(`
		const line = gearLine.now;
		const desk = pi.desk;
		const sound = { id: "d", name: "DDJ-FLX4 Audio", kind: "usb", ins: 2, outs: 4 };
		const now = (...inputs) => ({ status: "on", output: "spk", inputs, devices: [{ id: "spk", kind: "built-in", outs: 2 }, sound] });
		pi.desk = async () => {};
		try {
			gearLine.now = now({ id: "7", name: "DDJ-FLX4" });
			noteInterfaces(now(), gearLine.now);
			const offered = $("msg").textContent;
			$("msg").querySelector("button").click();
			while (project.phones?.mode !== "pair") await new Promise((resolve) => setTimeout(resolve, 5));
			const { main, cue } = project.phones;
			await commit({ phones: null, mic: null }, false);
			return [offered, main, cue];
		} finally {
			gearLine.now = line;
			pi.desk = desk;
		}`);
	assert.deepEqual(got, ["DDJ-FLX4 Audio をつなぎました。ここで鳴らす", 0, 2]);
});
it("works RME's TotalMix FX from the studio", async () => {
	const got = await p.ev(`
		${connected(UCX)}
		const [desk, sent] = [pi.desk, []];
		pi.desk = async (name, args) => {
			if (name !== "rmeSync") return desk(name, args);
			sent.push(...args.sends);
			return {
				status: "on", words: "", version: 5,
				values: args.since < 5 ? [
					{ at: "/1/trackname1", text: "AN 1/2" }, { at: "/1/volume1", number: 0.817 }, { at: "/1/mute/1/1", number: 1 },
					{ at: "/1/trackname2", text: "Phones" }, { at: "/1/volume2", number: 0.5 }, { at: "/1/trackname3", text: "n.a." },
					{ at: "/1/mastervolume", number: 0.7 }, { at: "/1/mainDim", number: 1 },
				] : [],
			};
		};
		try {
			openGearPage("rme");
			await syncRme();
			renderRouting();
			const strips = [...document.querySelectorAll("#gvRme .rstrip")].map((strip) => [
				strip.querySelector(".rname").textContent, strip.querySelector(".db").textContent,
			]);
			const dim = $("gvDim").ariaPressed;
			const fader = document.querySelector("#gvRme .rstrip input.f");
			fader.value = 0.25;
			fader.oninput();
			fader.onchange();
			document.querySelector("#gvSnaps button:nth-child(2)").click();
			const after = () => sent.slice(sent.findIndex(({ at }) => at === "/3/snapshots/7/1") + 1);
			while (after().length === sent.length || !after().length) await new Promise((resolve) => setTimeout(resolve, 10));
			return { strips, dim, sent };
		} finally {
			pi.desk = desk;
			showPage("dj");
		}`);
	assert.deepEqual(got.strips, [
		["AN 1/2", "0"],
		["Phones", "−12.1"],
		["Main", "−3.8"],
	]);
	assert.equal(got.dim, "true");
	assert.ok(got.sent.some(({ at, value }) => at === "/1/volume1" && value === 0.25));
	// Snapshot 2 is the seventh of its remote's list, and the mixer's page is asked for again.
	assert.deepEqual(
		got.sent.slice(-2).map(({ at }) => at),
		["/3/snapshots/7/1", "/1/busOutput"],
	);
});
it("chooses its row in TotalMix FX again when the line to it is back", async () => {
	const sent = await p.ev(`
		${connected(UCX)}
		const [desk, sent] = [pi.desk, []];
		let status = "on";
		pi.desk = async (name, args) => {
			if (name !== "rmeSync") return desk(name, args);
			sent.push(...args.sends.map(({ at }) => at));
			return { status, words: "", version: 1, values: [] };
		};
		try {
			openGearPage("rme");
			await syncRme();
			await chooseRmeBus("Input");
			// The line closes when nobody looks for a minute; opened again, the Mac's side chooses the outputs.
			status = "waiting";
			await syncRme();
			sent.length = 0;
			status = "on";
			await syncRme();
			return sent;
		} finally {
			pi.desk = desk;
			rmeState.bus = "Output";
			showPage("dj");
		}`);
	assert.deepEqual(sent, ["/1/busInput"]);
});
it("leaves a PAN dial of TotalMix in hand while TotalMix answers its turns", async () => {
	const inHand = await p.ev(`
		${connected(UCX)}
		// TotalMix sends back what it was told, with the text it shows for it.
		const values = new Map([["/1/trackname1", "AN 1/2"], ["/1/volume1", 0.8], ["/1/pan1", 0.5]]);
		const changed = new Map([...values.keys()].map((at) => [at, 1]));
		let [version, looks] = [1, 0];
		pi.desk = async (name, { sends = [], since }) => {
			if (!sends.length) looks++;
			for (const { at, value } of sends)
				for (const [to, now] of [[at, value], [at + "Val", String(value)]]) {
					values.set(to, now);
					changed.set(to, ++version);
				}
			const news = [...values].filter(([at]) => changed.get(at) > since);
			return {
				status: "on", words: "", version,
				values: news.map(([at, now]) => (typeof now === "string" ? { at, text: now } : { at, number: now })),
			};
		};
		try {
			openGearPage("rme");
			await syncRme();
			renderRouting();
			const dial = document.querySelector("#gvRme .knob input");
			dial.value = 0.4;
			dial.dispatchEvent(new Event("input"));
			// Until the studio has heard TotalMix's answer to the turn, and has looked twice since: the first look draws.
			while (rmeState.values.get("/1/pan1Val") !== "0.7") await new Promise((resolve) => setTimeout(resolve, 10));
			for (const from = looks; looks < from + 2; ) await new Promise((resolve) => setTimeout(resolve, 10));
			const inHand = dial.isConnected;
			dial.dispatchEvent(new Event("change"));
			return inHand;
		} finally {
			delete pi.desk;
			showPage("dj");
		}`);
	assert.equal(inHand, true);
});
it("knows the sockets of a Fireface UCX", async () => {
	const got = await p.ev(`
		const was = gearLine.now;
		ensureAudio();
		gearLine.now = {
			status: "on", inputs: [], outputs: [], output: "ucx", input: "mic",
			devices: [{ id: "ucx", name: "Fireface UCX (23590000)", kind: "usb", ins: 18, outs: 18, rate: 44100, rates: [44100] }],
		};
		const count = outputChannels;
		outputChannels = () => 18;
		try {
			await commit({ phones: { mode: "pair" } }, false);
			const cue = phonesSettings().cue;
			const names = routeOutputsNow().map(([, name]) => name);
			await updatePhones({ level: 0.5 });
			openGearPage("devices");
			const kept = project.phones.cue;
			return { cue, names, kept, input: inputName(gearLine.now.devices[0], 0) };
		} finally {
			gearLine.now = was;
			outputChannels = count;
			await commit({ phones: null }, false);
			showPage("dj");
		}`);
	assert.equal(got.cue, 6);
	assert.equal(got.kept, undefined, "found by the device until the person chooses");
	assert.deepEqual(got.names, [
		"スピーカー AN 1/2",
		"ヘッドホン PH 7/8",
		"AN 3/4",
		"AN 5/6",
		"SPDIF",
		"ADAT 1/2",
		"ADAT 3/4",
		"ADAT 5/6",
		"ADAT 7/8",
		"録音と配信",
	]);
	assert.equal(got.input, "MIC/LINE 1（前面）");
});
/** Turns a record under deck A on a clock turned by hand; its reports come every 5 ms, three at a time. */
const RECORD_KIT = `
	testClock.held = 1000;
	Date.now = () => testClock.held;
	ensureAudio();
	await deckA.load(BUILTIN_SONGS[0]);
	recordLine.decks.A = { ...STILL_RECORD, at: null, seen: null };
	const turn = (seconds, speed) => {
		for (let batch = 0; batch < Math.round(seconds / 0.015); batch++) {
			testClock.held += 15;
			for (const ago of [10, 5, 0]) {
				moveByRecord({ deck: "A", speed, over: 0.005, place: -1, level: 0.2, record: "", at: testClock.held - ago });
			}
		}
	};`;
it("follows a control record at its speed", async () => {
	const got = await p.ev(`${RECORD_KIT} turn(2, 1.03);
		return { playing: deckA.playing, held: !!deckA.scr, pct: deckA.pct, apart: deckA.pos() - recordLine.decks.A.at }`);
	assert.equal(got.playing, true);
	assert.equal(got.held, false, "no hand on it");
	near(got.pct, 3, 0.5, "percent faster");
	near(got.apart, 0, 0.005, "seconds from the record");
});
it("scratches a deck with a control record", async () => {
	const [back, still] = await p.ev(`${RECORD_KIT} turn(1, 1);
		const from = deckA.pos();
		turn(0.21, -1.5);
		const back = { playing: deckA.playing, speed: deckA.scr?.speed, moved: deckA.scr?.to - from };
		turn(0.51, 0);
		return [back, { playing: deckA.playing, speed: deckA.scr?.speed, mode: recordLine.decks.A.mode }]`);
	assert.equal(back.playing, false);
	assert.equal(back.speed, -1.5);
	near(back.moved, -0.315, 0.02, "seconds back");
	assert.deepEqual(still, { playing: false, speed: 0, mode: "stop" });
});
it("reads control records anew when the interface's sample rate changes", async () => {
	const orders = await p.ev(`
		const [desk, was, orders] = [pi.desk, gearLine.now, []];
		pi.desk = async (name, args) => {
			if (name !== "gearDo") return desk(name, args);
			orders.push(...args.orders.filter((order) => order.do === "records"));
			return {};
		};
		const at = (rate) => ({
			status: "on", words: "", inputs: [], outputs: [], output: "", input: "",
			devices: [{ id: "sl3", name: "SL 3", kind: "usb", ins: 6, outs: 6, rate, rates: [44100, 48000] }],
		});
		try {
			gearLine.now = at(48000);
			await commit({ records: { on: true, device: "SL 3", A: 0, B: null } }, false);
			applyRecords();
			applyRecords();
			gearLine.now = at(44100);
			applyRecords();
			return orders;
		} finally {
			pi.desk = desk;
			gearLine.now = was;
			await commit({ records: null }, false);
			applyRecords();
		}`);
	const reads = { do: "records", id: "sl3", decks: [{ deck: "A", first: 0 }] };
	assert.deepEqual(orders, [reads, reads]);
});

it("composes near chords, a leading bass and a tune of phrases", async () => {
	const got = await p.ev(`
		const mean = (list) => list.reduce((sum, x) => sum + x, 0) / list.length;
		const moves = [], leads = [], returns = [], answered = [];
		for (const genre of Object.keys(SONG_GENRES))
			for (let seed = 1; seed <= 12; seed++) {
				const { tr } = composeParts({ genre, form: "mid", seed });
				const inBar = (src, bar) => src.notes.filter(([start]) => Math.floor(start / 16) === bar);
				const chords = tr.c[0].src;
				for (let bar = 1; bar < chords.bars; bar++) {
					const [last, next] = [bar - 1, bar].map((i) => [...new Set(inBar(chords, i).map((n) => n[2]))].sort((a, b) => a - b));
					moves.push(mean(next.map((midi, i) => Math.abs(midi - (last[i] ?? midi)))));
				}
				const bass = tr.b[0]?.src;
				for (let bar = 1; bass && bar < bass.bars - 1; bar += 2)
					leads.push(+(Math.abs(inBar(bass, bar).at(-1)[2] - inBar(bass, bar + 1)[0][2]) <= 2));
				const tune = tr.m[0].src;
				const rhythm = (bar) => String(inBar(tune, bar).map(([start]) => Math.round(start % 16)));
				returns.push(+(rhythm(0) === rhythm(2)));
				const midi = tune.notes.map((note) => note[2]);
				for (let i = 2; i < midi.length; i++) {
					const [leap, after] = [midi[i - 1] - midi[i - 2], midi[i] - midi[i - 1]];
					if (Math.abs(leap) >= 7) answered.push(+(leap * after <= 0));
				}
			}
		return { moves: mean(moves), leads: mean(leads), returns: mean(returns), answered: mean(answered) }`);
	assert.ok(got.moves < 1.4, `semitones a chord's voices move: ${got.moves}`);
	assert.ok(got.leads > 0.6, `bars whose bass leads into the next: ${got.leads}`);
	assert.equal(got.returns, 1, "tunes whose idea comes back in the third bar");
	assert.ok(got.answered > 0.95, `leaps answered by a step back: ${got.answered}`);
});
it("plays a composed beat with a hand: late, uneven, and in place on the one", async () => {
	const played = await p.ev(`
		const src = composeParts({ genre: "lofi", form: "mid", seed: 3 }).tr.d.find((clip) => clip.src.bars === 4).src;
		const hits = Array.from({ length: 64 }, (_, step) => feltHit(src.feel, 3, step));
		const samplesOf = async (src) => (await buildSource(src)).buffer.getChannelData(0);
		const data = await samplesOf(src);
		const plain = await samplesOf({ ...src, feel: undefined });
		let apart = 0;
		let bad = 0;
		for (let i = 0; i < data.length; i++) {
			apart = Math.max(apart, Math.abs(data[i] - plain[i]));
			if (!Number.isFinite(data[i])) bad++;
		}
		return { kick: feltHit(src.feel, 0, 16)[0], late: hits.map(([late]) => late), force: hits.map(([, force]) => force), apart, bad, same: data.length === plain.length }`);
	assert.equal(played.kick, 0);
	assert.ok(Math.min(...played.late) >= 0, "none early");
	assert.ok(Math.max(...played.late) < 0.35, "none later than a third of a step");
	assert.ok(new Set(played.force).size > 30, "hardly two alike");
	assert.ok(Math.min(...played.force) > 0.5, "none lost");
	assert.ok(Math.max(...played.force) < 1.3, "none sticks out");
	assert.ok(played.apart > 0.05, `heard: ${played.apart} from the plain beat`);
	assert.equal(played.bad, 0, "samples that are no number");
	assert.equal(played.same, true, "as long as the plain beat");
});
/** Bytes of a MIDI file: `smf(format, ticks a beat, ...tracks)`, `long(n)` a length as the format writes it. */
const MIDI_KIT = `const long=(n)=>{const g=[n&127];while((n>>=7))g.unshift((n&127)|128);return g};
	const big=(n,k)=>Array.from({length:k},(_,i)=>(n>>>(8*(k-1-i)))&255);
	const smf=(format,division,...tracks)=>Uint8Array.from([77,84,104,100,...big(6,4),...big(format,2),...big(tracks.length,2),...big(division,2),...tracks.flatMap((t)=>[77,84,114,107,...big(t.length,4),...t])]);
	const END=[0,255,47,0];const notesOf=(bytes)=>parseMidi(bytes).tracks.flatMap((t)=>t.notes);`;
it("DTM: reads the MIDI files other programs write", async () => {
	const read = (code) => p.ev(`${MIDI_KIT} return ${code}`);
	assert.deepEqual(
		await read("notesOf(smf(0,480,[0,0x90,60,100,...long(480),60,0,0,64,90,...long(480),64,0,...END]))"),
		[
			[0, 4, 60, 100, 0],
			[4, 4, 64, 90, 0],
		],
		"running status, and a note ended by force 0",
	);
	assert.deepEqual(
		await read("notesOf(smf(0,96,[0,0xF0,3,1,2,0xF7,0,0xE0,0,64,0,0xD0,9,0,0x91,60,100,96,0x81,60,64,...END]))"),
		[[0, 4, 60, 100, 1]],
		"a maker's own message, bend and aftertouch before the first note",
	);
	assert.deepEqual(
		await read("notesOf(smf(0,480,[0,0x90,60,100,...long(480),0x90,60,80,...long(480),0x80,60,0,...END]))"),
		[
			[0, 4, 60, 100, 0],
			[4, 4, 60, 80, 0],
		],
		"a note struck again before its end",
	);
	assert.deepEqual(
		await read("notesOf(smf(0,480,[0,0x90,60,100,...long(960),255,47,0]))"),
		[[0, 8, 60, 100, 0]],
		"a note nothing ends",
	);
});
it("DTM: reads a track's name written in Shift_JIS, as older Japanese programs wrote it", async () => {
	// 「ピアノ」 in Shift_JIS, then in UTF-8.
	const names = await p.ev(`${MIDI_KIT}
		const named = (bytes) => parseMidi(smf(0, 480, [0, 255, 3, bytes.length, ...bytes, 0, 0x90, 60, 100, ...long(480), 60, 0, ...END])).tracks[0].name;
		return [named([0x83, 0x73, 0x83, 0x41, 0x83, 0x6d]), named([...new TextEncoder().encode("ピアノ")])]`);
	assert.deepEqual(names, ["ピアノ", "ピアノ"]);
});
it("DTM: gets over a broken MIDI file", async () => {
	const read = (code) => p.ev(`${MIDI_KIT} return ${code}`);
	const broken = await read(`(() => {
		const good = smf(1, 96, [0, 0x90, 60, 100, 96, 0x80, 60, 0, ...END]);
		for (let n = 14; n < good.length; n++) parseMidi(good.slice(0, n));
		let bad = 0;
		for (let seed = 1; seed <= 300; seed++) {
			const random = seededRandom(seed);
			const noise = Array.from({ length: 200 }, () => Math.floor(random() * 256));
			for (const note of notesOf(smf(1, 480, noise)))
				if (!note.every(Number.isFinite) || note[0] < 0 || note[1] <= 0 || note[2] > 127 || note[3] > 127) bad++;
		}
		return bad;
	})()`);
	assert.equal(broken, 0);
});
it("DTM: refuses what is no MIDI file", async () => {
	await assert.rejects(p.ev("parseMidi(new Uint8Array(20))"), /MIDI ファイルではありません/);
});
it("composer: the same wish with the same seed is the same song, another seed another", async () => {
	const song = (seed) => p.ev(`return JSON.stringify(composeParts({genre:"onedrop",form:"mid",key:2,seed:${seed}}))`);
	assert.equal(await song(42), await song(42));
	assert.notEqual(await song(42), await song(43));
});
it("DTM: gets back from its own MIDI file what it wrote", async () => {
	const notes = Array.from({ length: 40 }, (_, i) => [i * 1.5, 1.25, 40 + ((i * 7) % 50), 20 + i * 2]);
	await set({
		bpm: 93,
		"trk:a": { name: "鍵盤", ord: 0, vol: 1 },
		"clip:a": { trk: "a", at: 0, len: 16, off: 0, name: "n", src: { t: "notes", sound: "bass", bars: 4, notes } },
	});
	const back = await p.ev("return parseMidi(exportMidi())");
	assert.ok(Math.abs(back.bpm - 93) < 0.01);
	assert.equal(back.tracks[0].name, "鍵盤");
	assert.equal(back.tracks[0].notes.length, 40);
	back.tracks[0].notes.forEach((note, i) => {
		for (const k of [0, 1, 2, 3]) near(note[k], notes[i][k], 0.01, `note ${i}`);
	});
	const feel = { grid: 1, strength: 100, swing: 0, loose: 0, dynamics: 0 };
	const [none, once, twice, half] =
		await p.ev(`const f=${JSON.stringify(feel)};const n=[[0.2,1,60,90],[3.7,1,62,90],[15.8,2,64,40]];
		const a=shapeNotes(n,f,16);return [JSON.stringify(shapeNotes(n,{...f,strength:0},16))===JSON.stringify(n),a.map((x)=>x[0]),shapeNotes(a,f,16).map((x)=>x[0]),shapeNotes(n,{...f,strength:50},16).map((x)=>x[0])]`);
	assert.equal(none, true, "no strength, no change");
	assert.deepEqual(once, [0, 4, 0]);
	assert.deepEqual(twice, once, "on the grid already");
	assert.deepEqual(half, [0.1, 3.85, 15.9]);
});
it("DTM: writes a pattern into its MIDI file as it sounds: swung, a doubled step as two notes, a step of chance when it plays", async () => {
	const hat = { name: "hat", src: { t: "hit", k: "hat" }, vol: 0.8 };
	await set({
		bpm: 120,
		"trk:a": { name: "drums", ord: 0, vol: 1 },
		"clip:a": {
			trk: "a",
			at: 0,
			len: 4,
			off: 0,
			name: "d",
			src: { t: "seq", bars: 1, swing: 50, pads: { 3: hat, 5: { ...hat, mute: true } }, steps: { 3: "xx..2...?.......", 5: "x..............." } }, // biome-ignore format: a pattern
		},
	});
	const [written, chanceSounds] = await p.ev(
		"return [parseMidi(exportMidi()).tracks[0].notes.map((note) => [note[0], note[3]]), stepPlays(3, 16 + 8)]",
	);
	assert.deepEqual(written, [[0, 90], [1.5, 90], [4, 90], [4.5, 65], ...(chanceSounds ? [[8, 90]] : [])]); // biome-ignore format: a table
});
it("notes: finds what was written in any kana, width, case or accent", async () => {
	await p.ev(
		`await commit({"idea:q1":{text:"Ｈｅｌｌｏ　カタカナのメモ #夜",at:2},"idea:q2":{text:"ひらがなのめも",at:3},"idea:q3":{text:"カフェ Café で",at:1}});showPage("voice")`,
	);
	const find = (words) =>
		p.ev(
			`$("idF").value=${JSON.stringify(words)};return foundNotes().map((note)=>note.item.id).filter((id)=>/^q/.test(id)).sort().join()`,
		);
	assert.equal(await find("hello"), "q1");
	assert.equal(await find("かたかな"), "q1");
	assert.equal(await find("メモ"), "q1,q2");
	assert.equal(await find("cafe"), "q3");
	assert.equal(await find("か\u3099く"), "", "a loose dakuten is part of its letter");
	assert.equal(await find("ひらか\u3099な"), "q2", "as a Mac writes file names");
	assert.equal(await find("夜 メモ"), "q1");
	assert.equal(await find("夜 ひらがな"), "");
	await p.ev(`$("idF").value="";await commit({"idea:q1":null,"idea:q2":null,"idea:q3":null})`);
});
it("sung voices: takes a lyric apart as a singer counts it", async () => {
	const morae = (text) => p.ev(`return toMorae(${JSON.stringify(text)}).join(" ")`);
	assert.equal(await morae("きょうは、ガッコウ！"), "きょ う は が っ こ う");
	assert.equal(await morae("ファイト"), "ふぁ い と");
	assert.equal(await morae("ヴァイオリン"), "ゔぁ い お り ん");
	assert.equal(await morae("ティッシュ"), "てぃ っ しゅ");
	assert.equal(await morae("ﾊﾝｶｸ コーヒー"), "は ん か く こ ー ひ ー");
	assert.equal(await morae("♪…!"), "");
});
it("composer: 648 different songs of every genre, mood, form and voice can be played", async () => {
	const got = await p.ev(`
		const bad = {};
		const tunes = new Set();
		let seed = 0;
		const say = (what) => (bad[what] = (bad[what] || 0) + 1);
		for (const genre of Object.keys(SONG_GENRES))
			for (const mood of ["", ...Object.keys(SONG_MOODS)])
				for (const form of Object.keys(SONG_FORMS))
					for (const voice of ["", "female", "male"]) {
						const song = composeParts({ genre, mood, form, voice, seed: ++seed });
						const scale = SCALE_DEGREES[song.mode].map((step) => (step + song.key) % 12);
						const [slow, fast] = SONG_GENRES[genre][1];
						if (song.bpm < slow || song.bpm > fast) say("tempo");
						for (const [part, clips] of Object.entries(song.tr)) {
							let end = 0;
							for (const clip of [...clips].sort((a, b) => a.at - b.at)) {
								if (clip.at < end - 1e-6) say(part + ": clips overlap");
								end = clip.at + clip.len;
								if (end > song.len + 1e-6) say(part + ": past the end");
								for (const [start, length, midi, force] of clip.src.notes || []) {
									if (!(start >= 0 && start < clip.src.bars * 16 && length > 0)) say(part + ": out of its bars");
									if (!scale.includes(midi % 12)) say(part + ": out of the key");
									if (midi < 24 || midi > 96) say(part + ": out of range");
									if (!(force >= 1 && force <= 127)) say(part + ": force");
								}
							}
						}
						const [low, high] = VOICE_RANGES[voice] || [0, 127];
						for (const { src } of song.tr.m)
							src.notes.forEach(([start, , midi], i, all) => {
								if (midi < low || midi > high) say("tune: beyond the voice");
								if (i && Math.abs(midi - all[i - 1][2]) > 12) say("tune: leaps over an octave");
								if (i && start < all[i - 1][0] + all[i - 1][1] - 0.2) say("tune: two notes at once");
							});
						tunes.add(JSON.stringify(song.tr.m[0]?.src.notes));
					}
		return { bad, songs: seed, tunes: tunes.size }`);
	assert.deepEqual(got.bad, {});
	assert.equal(got.tunes, got.songs);
});
it("lets a deck's drums out alone", async () => {
	const result = await p.run(async () => {
		showPage("dj");
		await deckA.load(BUILTIN_SONGS[0]);
		ensureAudio();
		deckA.seek(20);
		await splitDeckStems(deckA);
		const on = deckA.stems;
		toggleStem(deckA, 4);
		const stems = [...deckA.sg];
		const buffer = deckA.buffer;
		const energy = (k) => {
			const x = buffer.getChannelData(k);
			let sum = 0;
			for (let i = SAMPLE_RATE * 40; i < SAMPLE_RATE * 44; i++) sum += x[i] * x[i];
			return sum;
		};
		toggleStem(deckA, 7);
		return {
			on,
			g: stems,
			ch: buffer.numberOfChannels,
			drums: energy(2),
			bass: energy(4),
			all: energy(0),
			back: deckA.sg,
		};
	});
	assert.equal(result.on, true);
	assert.equal(result.ch, 5);
	assert.deepEqual(result.g, [1, 0, 0]);
	assert.deepEqual(result.back, [1, 1, 1]);
	between(result.drums, 0, result.all, "the drums' energy");
	between(result.bass, 0, result.all, "the bass' energy");
});
it("shapes a track by its gain, tone and compressor", async () => {
	const result = await p.run(async () => {
		// A loud note and a soft one.
		const notes = [
			[0, 4, 60],
			[4, 4, 60, 40],
		];
		await commit({
			bpm: 120,
			"trk:t": { name: "声", vol: 0.8, ord: 1 },
			"clip:c": { trk: "t", at: 0, len: 16, off: 0, name: "n", src: { t: "notes", sound: "lead", bars: 1, notes } },
		});
		const energy = (x, from, to) => {
			let sum = 0;
			for (let i = (from * SAMPLE_RATE) | 0; i < to * SAMPLE_RATE; i++) sum += x[i] * x[i];
			return Math.sqrt(sum);
		};
		const mix = async (p) => {
			await commit({ "trk:t": { name: "声", vol: 0.8, ord: 1, ...p } });
			return (await mixdown({ raw: true })).getChannelData(0);
		};
		const plain = await mix({});
		const up = await mix({ tr: 6 });
		const cut = await mix({ lp: 300 });
		const sq = await mix({ c: { ...COMPRESSOR_DEFAULTS, th: -40, ra: 12, mk: 0 } });
		return {
			loud: 20 * Math.log10(energy(up, 0, 0.4) / energy(plain, 0, 0.4)),
			dull: energy(cut, 0, 0.4) / energy(plain, 0, 0.4),
			soft: energy(plain, 0.52, 0.9) / energy(plain, 0.02, 0.4),
			even: energy(sq, 0.55, 0.9) / energy(sq, 0.05, 0.4),
		};
	});
	near(result.loud, 6, 0.1, "six decibels up");
	assert.ok(result.dull < 0.9, `duller under a low cutoff: ${result.dull}`);
	near(result.soft, 0.4 ** 1.6, 0.05, "the soft note");
	assert.ok(result.even > result.soft * 1.3, `compressed, the soft note comes nearer: ${result.even}`);
});
/**
 * Mixes two click tracks, the first heard on the left and the second on the right, their loud clicks at the start of a bar;
 * the times each is heard.
 */
const mixOfClicks = (songs, beats) =>
	p.run(
		async ({ songs, beats }) => {
			const got = [];
			pi.deskTake = async (_id, blob) => {
				got.push(new Int16Array(await blob.arrayBuffer()));
			};
			pi.desk = async (name) => (name === "mixWrite" ? 1 : { job: { id: 1, status: "done", file: "x" } });
			window.prepareSong = async ({ side, bpm, count, bar }) => {
				const samples = new Float32Array(((count * 60) / bpm) * SAMPLE_RATE);
				for (let i = 0; i < count; i++)
					for (let k = 0; k < 300; k++)
						samples[Math.round(((i * 60) / bpm) * SAMPLE_RATE) + k] =
							(i % 4 === bar ? 0.9 : 0.5) * Math.sin(k * 1.3) * Math.exp(-k / 60);
				const none = new Float32Array(samples.length);
				const buffer = createBuffer(side ? [none, samples] : [samples, none]);
				return { buffer, bpm, off: (bar * 60) / bpm, grid: 4, beats: null, gain: 1 };
			};
			const named = songs.map((song, i) => ({ ...song, id: "c" + i, name: "c" + i, side: i % 2 }));
			await makeMix(named, { beats });
			const hits = [[], []];
			let at = 0;
			for (const pcm of got)
				for (let i = 0; i < pcm.length; i += 2, at++)
					for (const side of [0, 1]) {
						const level = Math.abs(pcm[i + side]) / 32767;
						const last = hits[side].at(-1);
						if (level > 0.02 && !(at / 44100 - last?.time < 0.2)) hits[side].push({ time: at / 44100, level });
						else if (last && at / 44100 - last.time < 0.01) last.level = Math.max(last.level, level);
					}
			return hits;
		},
		{ songs, beats },
	);
it("begins a mixed song at the start of a bar, wherever in the song that lies", async () => {
	const [heard] = await mixOfClicks([{ bpm: 100, count: 32, bar: 2 }], 16);
	assert.ok(heard[4].level > heard[5].level * 1.3 && heard[4].level > heard[6].level * 1.3, JSON.stringify(heard));
});
it("keeps the beats of a short song together with those of the song before", async () => {
	const [first, second] = await mixOfClicks([{ bpm: 90, count: 40, bar: 0 }, { bpm: 100, count: 27, bar: 0 }], 16); // biome-ignore format: two songs
	const together = second.filter(({ time }) => time < first.at(-1).time + 0.1);
	assert.ok(together.length >= 5, `${together.length} beats overlap`);
	for (const { time } of together) {
		const apart = Math.min(...first.map((hit) => Math.abs(hit.time - time)));
		assert.ok(apart < 0.02, `${(apart * 1000).toFixed(0)} ms apart at ${time}`);
	}
});
it("keeps a song's tempo through a join when BPM is counted slow", async () => {
	await set({ count: "slow" });
	const sides = await mixOfClicks([{ bpm: 126, count: 64, bar: 0 }, { bpm: 130, count: 64, bar: 0 }], 16); // biome-ignore format: two songs
	for (const [i, hits] of sides.entries())
		for (let k = 1; k < hits.length; k++) {
			const apart = hits[k].time - hits[k - 1].time;
			assert.ok(
				apart < 0.55,
				`song ${i + 1} slows to a beat every ${apart.toFixed(2)} s at ${hits[k].time.toFixed(1)} s`,
			);
		}
});
it("makes one file of three songs, on the beat through the joins", async () => {
	const result = await p.run(async () => {
		const got = [];
		pi.deskTake = async (_id, blob, at = 0) => {
			got.push([at, new Int16Array(await blob.arrayBuffer())]);
		};
		pi.desk = async (name, args) =>
			name === "mixWrite" ? 1 : { job: { id: 1, status: "done", file: `${args?.name ?? "試し"}.mp3` } };
		const mix = await makeMix([BUILTIN_SONGS[0], BUILTIN_SONGS[1], BUILTIN_SONGS[0]], {
			beats: 16,
			format: "mp3",
			name: "試し",
		});
		let total = 0;
		let whole = true;
		for (const [at, x] of got) {
			if (at !== total) whole = false;
			total += x.byteLength;
		}
		const left = new Float32Array(total / 4);
		let phase = 0;
		for (const [, x] of got) for (let i = 0; i < x.length; i += 2) left[phase++] = x[i] / 23000;
		const sec = left.length / 44100;
		const j = mix.marks[1].at;
		const quiet = [];
		for (let t = 1; t < sec - 6; t += 0.5) {
			let sum = 0;
			for (let i = (t * 44100) | 0; i < (t + 0.5) * 44100; i++) sum += left[i] * left[i];
			if (Math.sqrt(sum / 22050) < 0.004) quiet.push(t);
		}
		const part = (time) =>
			detectTempo({
				length: 20 * 44100,
				sampleRate: 44100,
				getChannelData: () => left.slice(time * 44100, (time + 20) * 44100),
			}).bpm;
		return {
			file: mix.file,
			whole,
			sec,
			marks: mix.marks,
			quiet,
			a: part(20),
			b: part(j + 25),
		};
	});
	assert.equal(result.file, "試し.mp3");
	assert.ok(result.whole && result.quiet.length === 0, JSON.stringify(result));
	assert.ok(Math.abs(result.a - 122) < 0.6 && Math.abs(result.b - 128) < 0.6, JSON.stringify(result));
	assert.equal(result.marks.length, 3);
	assert.ok(result.sec > 330 && result.sec < 372, String(result.sec));
});
it("composer: a song of any genre has its tune beside its bass, and is not pressed against full scale", async () => {
	for (const genre of ["onedrop", "house", "lofi"]) {
		const [all, tune, bass] = await p.run(async (genre) => {
			const keys = songKeys(composeParts({ ...PLAN_DEFAULTS, genre, form: "short", seed: 3 }));
			const heard = async (part) => {
				const id = keys.made.trk[part];
				const kept = Object.entries(keys).filter(
					([key, value]) => !part || !/^(trk|clip):/.test(key) || key === "trk:" + id || value.trk === id,
				);
				await swapProject(Object.fromEntries(kept));
				const mix = await mixdown({ raw: true });
				const chs = [0, 1].map((side) => mix.getChannelData(side).slice());
				return runInWorker({ kind: "loud", chs, sr: SAMPLE_RATE });
			};
			return [await heard(""), await heard("m"), await heard("b")];
		}, genre);
		assert.ok(all.peak < 2.5, `${genre}: ${all.peak} dB over full scale`);
		assert.ok(Math.abs(tune.lufs - bass.lufs) < 8, `${genre}: tune ${tune.lufs}, bass ${bass.lufs} LUFS`);
	}
});
