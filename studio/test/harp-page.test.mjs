// What the harmonica page works out, where neither its looks nor a real instrument matters: in jsdom, with a real Web Audio
// engine (see jsdom.mjs). WEBAUDIO=<folder with node-web-audio-api>/ node --test studio/test/harp-page.test.mjs
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { page } from "./jsdom.mjs";

let studio;
beforeEach(async () => {
	studio = page();
	await studio.until('typeof booted!=="undefined"&&booted');
	await studio.run(() => {
		showPage("voice");
		showVoicePage("harp");
	});
});
afterEach(() => {
	const { errors } = studio;
	studio.close();
	assert.deepEqual(errors, [], "the page met an error");
});
const text = (id) => studio.$(id).textContent;
/** Plays the run's notes by a clock turned by hand, `late` seconds after they are due. */
const playInTime = (late) =>
	studio.run(async (late) => {
		testClock.held = performance.now();
		await setHarp({ mode: "time", tempo: 100 });
		await startHarpRun();
		clearInterval(harpRun.timer);
		const pass = harpRun.passes[0];
		const from = testClock.held;
		const seconds = pass.end - now() + 0.5;
		for (let at = 0; at < seconds * 1000 && harpRun.on; at += 20) {
			testClock.held = from + at;
			const heard = now() - outputLag();
			const note = pass.notes.find((one) => {
				const since = heard - pass.start - one.start;
				return since >= late && since < one.end - one.start - 0.06;
			});
			takeHarpFrame(heard, note?.midi ?? null, note ? 0.3 : 0, note?.finger ?? null);
			runHarp();
		}
		testClock.held = null;
		return { ...harpView.result, results: undefined, notes: undefined, words: $("hpSay").textContent };
	}, late);

it("moves a tune to where the harmonica in hand needs no bends", async () => {
	await studio.run(() => openHarpPiece("tune:ode"));
	const tabs = await studio.run(() => Object.values(harpView.tabs).slice(0, 8).join(" "));
	assert.equal(tabs, "+5 +5 −5 +6 +6 −5 +5 −4");
	assert.match(text("hpSub"), /C メジャー（1st ポジション）/);
});
it("keeps a tune in its own key when that is asked for", async () => {
	const words = await studio.run(() => {
		openHarpPiece("tune:ode");
		harpView.shifts["tune:ode"] = 0;
		renderHarp();
		return $("hpSub").textContent;
	});
	assert.match(words, /G メジャー（2nd ポジション）/);
});
it("scores a run played in time", async () => {
	const result = await playInTime(0);
	assert.ok(result.score >= 95, JSON.stringify(result));
	assert.equal(result.good, result.count);
	assert.deepEqual(await studio.run(() => project.harplog.map(([, ...row]) => row)), [
		["tune:ode", "time", result.score, 100, "richter"],
	]);
});
it("hears that a whole run was late, and offers a slower tempo", async () => {
	const result = await playInTime(0.17);
	assert.ok(result.time < 40 && result.score < 80, JSON.stringify(result));
	assert.match(result.words, /遅れています/);
	assert.match(result.words, /85% で吹く/);
});
it("goes on in wait mode only after the right note", async () => {
	const seen = await studio.run(async () => {
		await setHarp({ mode: "wait" });
		await startHarpRun();
		let time = now();
		const hold = (midi) => {
			for (let i = 0; i < 12; i++) takeHarpFrame((time += 0.02), midi, 0.3, null);
			takeHarpFrame((time += 0.02), null, 0, null);
			return harpRun.waiter.at;
		};
		const { midi } = harpRun.notes[0];
		return [hold(midi + 2), hold(midi), harpView.marks[harpRun.notes[0].ids[0]]];
	});
	assert.deepEqual(seen, [0, 1, "rec1"]);
});
it("starts wait mode at the note that was pressed", async () => {
	const first = await studio.run(async () => {
		harpView.cursor = "2:0";
		await setHarp({ mode: "wait" });
		await startHarpRun();
		return harpRun.notes[0].ids[0];
	});
	assert.equal(first, "2:0");
});
it("plays only the chosen bars when it repeats", async () => {
	const bars = await studio.run(() => {
		harpView.loop = true;
		chooseHarpBars(2, 1);
		return [...new Set(harpPlan().notes.map((note) => note.bar))];
	});
	assert.deepEqual(bars, [1, 2]);
});
it("counts one, two, three before a tune that begins on four", async () => {
	const plan = await studio.run(() => {
		openHarpPiece("tune:auld");
		const { countIn, clicks } = harpPlan();
		return { strong: countIn.map((one) => one.strong), first: clicks.slice(0, 2).map((one) => one.strong) };
	});
	assert.deepEqual(plan, { strong: [true, false, false], first: [false, true] });
});
it("stops listening when another page is shown", async () => {
	const open = await studio.run(async () => {
		await setHarp({ mode: "wait" });
		await startHarpRun();
		const before = microphone.users.size;
		showPage("dj");
		return [before, microphone.users.size, harpRun.on];
	});
	assert.deepEqual(open, [1, 0, false]);
});

const importAbc = (abc) =>
	studio.run(async (abc) => {
		$("hpAdd").click();
		$("hpAbc").value = abc;
		$("hpAbcB").click();
		while ($("hpAbcB").disabled) await new Promise((r) => setTimeout(r, 10));
		return { open: $("hpGet").open, said: $("hpGetS").textContent, sheets: ownSheets().map((sheet) => sheet.name) };
	}, abc);
it("keeps pasted ABC as the person's own and opens it", async () => {
	const { open, sheets } = await importAbc("T:My riddim\nM:4/4\nK:Dm\nD2F2A2d2|");
	assert.deepEqual([open, sheets], [false, ["My riddim"]]);
	assert.equal(text("hpTitle"), "My riddim");
});
it("keeps every tune of a book", async () => {
	const { sheets } = await importAbc("X:1\nT:One\nK:C\nCD|\nX:2\nT:Two\nK:G\nGA|");
	assert.deepEqual(sheets, ["One", "Two"]);
});
it("says why a text cannot be taken, and keeps the dialog open", async () => {
	const { open, said, sheets } = await importAbc("K:C\nz4|");
	assert.deepEqual([open, sheets], [true, []]);
	assert.match(said, /取り込めませんでした.*音符がありません/);
});
it("takes the melody of a MIDI file, not its bass or drums", async () => {
	const seen = await studio.run(async () => {
		const track = (name, channel, notes) => {
			const bytes = [0, 255, 3, name.length, ...[...name].map((char) => char.charCodeAt(0))];
			for (const midi of notes) bytes.push(0, 0x90 | channel, midi, 90, 96, 0x80 | channel, midi, 0);
			bytes.push(0, 255, 47, 0);
			return [77, 84, 114, 107, 0, 0, bytes.length >> 8, bytes.length & 255, ...bytes];
		};
		const head = [0, 255, 0x58, 4, 3, 2, 24, 8, 0, 255, 47, 0];
		const bytes = Uint8Array.from([
			...[77, 84, 104, 100, 0, 0, 0, 6, 0, 1, 0, 4, 0, 96],
			...[77, 84, 114, 107, 0, 0, 0, head.length, ...head],
			...track("Bass", 1, [36, 36, 43, 43, 36, 36]),
			...track("Kit", 9, [42, 42, 42, 42, 42, 42]),
			...track("Tune", 0, [72, 74, 76, 77, 79, 81]),
		]);
		const [score] = await readSheetFile(bytes, "My song.mid");
		return [score.title, score.meter, melodyOf(score)];
	});
	assert.deepEqual(seen, ["My song", [3, 4], [72, 74, 76, 77, 79, 81]]);
});
it("writes down a DAW clip as it sounds, its loop repeated", async () => {
	const melody = await studio.run(() =>
		clipMelody({
			off: 0,
			len: 6,
			src: {
				t: "notes",
				bars: 1,
				notes: [
					[0, 4, 60],
					[8, 4, 64],
				],
			},
		}).map((one) => [one.at, one.midi]),
	);
	assert.deepEqual(melody, [
		[0, 60],
		[2, 64],
		[4, 60],
	]);
});
const importAddress = (address) =>
	studio.run(async (address) => {
		const asked = [];
		pi.desk = async (name, args) => {
			if (name === "scoreFetch") asked.push(args.address);
			return { name: "far.abc", type: "abc", base64: btoa("T:Far\nK:C\nCDEF|") };
		};
		$("hpAdd").click();
		$("hpUrl").value = address;
		$("hpUrlB").click();
		while ($("hpUrlB").disabled) await new Promise((r) => setTimeout(r, 10));
		return { asked, said: $("hpGetS").textContent, from: ownSheets()[0]?.from };
	}, address);
it("has the Mac fetch a sheet from its address, and says where it is from", async () => {
	const { asked, from } = await importAddress("https://a.example.org/far.abc");
	assert.deepEqual(asked, ["https://a.example.org/far.abc"]);
	assert.equal(from, "https://a.example.org/far.abc");
	assert.match(text("hpSub"), /出典: https:\/\/a\.example\.org\/far\.abc/);
});
it("does not fetch from The Session, and says why", async () => {
	const { asked, said } = await importAddress("https://thesession.org/tunes/1?format=json");
	assert.deepEqual(asked, []);
	assert.match(said, /The Session の規約/);
});
it("saves the sheet with its tabs as MusicXML", async () => {
	await studio.run(() => saveSheet("musicxml"));
	const [name, blob] = studio.saved.at(-1);
	assert.equal(name, "歓喜の歌.musicxml");
	assert.match(await blob.text(), /<step>E<\/step><octave>5<\/octave>.*<text>\+5<\/text>/);
});
it("puts the melody on a DAW track", async () => {
	const src = await studio.run(() => {
		openHarpPiece("tune:twinkle");
		placeSheetInDaw();
		return clips()[0].src;
	});
	assert.deepEqual([src.t, src.bars, src.notes.length, src.notes[1]], ["notes", 12, 42, [4, 4, 72, 100]]);
});
it("shows another exercise when the kind of harmonica has no such one", async () => {
	const title = await studio.run(async () => {
		openHarpPiece("drill:bend3");
		await setHarp({ kind: "tremolo" });
		renderHarp();
		return $("hpTitle").textContent;
	});
	assert.equal(title, "上下の穴をいっしょに鳴らす");
});
it("keeps working when the saved settings are broken", async () => {
	const kind = await studio.run(async () => {
		await commit({ harp: { kind: "tuba", key: 9, tab: {}, tempo: "x" }, harplog: 5 }, false);
		renderHarp();
		return [harpSettings().kind, harpSettings().key, harpSettings().tempo];
	});
	assert.deepEqual(kind, ["richter", "C", 100]);
});
it("forgets what it heard when another kind of harmonica is chosen", async () => {
	const place = await studio.run(async () => {
		await setHarp({ kind: "tremolo" });
		renderHarp();
		harpEar.on = true;
		takeHarpFrame(now(), 85.75, 0.3, null); // A little below hole 17, which only a tremolo harmonica has.
		await setHarp({ kind: "richter" });
		renderHarp();
		drawHarp();
		harpEar.on = false;
		return harpLive.place;
	});
	assert.equal(place, null);
});
/** The clicks of a sheet in quarter notes, "!" after the strong ones, for all of it or for the bars from `from` to `to`. */
const clicksOf = (abc, from, to) =>
	importAbc(abc).then(() =>
		studio.run(
			([from, to]) => {
				harpView.loop = from != null;
				if (harpView.loop) chooseHarpBars(from, to);
				const { clicks, countIn } = harpPlan();
				const written = (list) =>
					list
						.map(({ at, strong }) => +((at * harpView.score.bpm) / 60).toFixed(2) + (strong ? "!" : ""))
						.join(" ");
				return [written(countIn), written(clicks)];
			},
			[from, to],
		),
	);
it("clicks on through a pickup that completes the bar before a repeat", async () => {
	const [, clicks] = await clicksOf("M:6/8\nL:1/8\nK:G\nD|G3 G3|G3 G2:|A|B3 B3|]");
	assert.equal(clicks, "0.5! 2 3.5! 5 6.5! 8 9.5! 11 12.5! 14");
});
it("clicks in the meter of each bar, also after going back", async () => {
	const [, clicks] = await clicksOf("M:4/4\nL:1/4\nK:C\nCDEF|[M:6/8]C3/2D3/2:|");
	assert.equal(clicks, "0! 1 2 3 4! 5.5 7! 8 9 10 11! 12.5");
});
it("counts in and clicks in the meter of the bars that repeat", async () => {
	const [countIn, clicks] = await clicksOf("M:4/4\nL:1/4\nK:C\nCDEF|[M:6/8]C3/2D3/2|E3/2F3/2|]", 2, 2);
	assert.deepEqual([countIn, clicks], ["-3! -1.5", "0! 1.5"]);
});
it("says that a kept sheet cannot be read, and stays usable", async () => {
	const seen = await studio.run(async () => {
		await commit({ "sheet:bad": { name: "Too long", by: "", from: "ABC", added: 1, abc: "K:C\nC19999998 D2|" } });
		openHarpPiece("sheet:bad");
		const said = $("msg").textContent;
		drawHarp();
		openHarpPiece("tune:ode");
		return [said, harpView.score.bars.length];
	});
	assert.match(seen[0], /楽譜を読めませんでした。長すぎる音符/);
	assert.equal(seen[1], 16);
});
it("says how much of a long sheet it took", async () => {
	await importAbc(`T:Long\nL:1/4\nK:C\n${"CDEF|".repeat(700)}`);
	assert.equal(await studio.run(() => harpView.score.bars.length), 600);
	assert.match(text("msg"), /はじめの 600小節だけ/);
});
it("says how many tunes of a book it left out", async () => {
	const book = Array.from({ length: 52 }, (_, i) => `X:${i}\nT:${i}\nK:C\n${i === 3 ? "z" : "C"}|`).join("\n");
	const { sheets } = await importAbc(book);
	assert.equal(sheets.length, 49);
	assert.match(text("msg"), /49曲.*3曲は取り込めませんでした/);
});
/** Plays the open tune in wait mode from this note on, every note right, until it ends. */
const playFrom = (cursor) =>
	studio.run(async (cursor) => {
		await setHarp({ mode: "wait" });
		harpView.cursor = cursor;
		await startHarpRun();
		let time = now();
		for (let i = 0; harpRun.on && i < 5000; i++) {
			const { midi } = harpRun.notes[harpRun.waiter.at];
			takeHarpFrame((time += 0.05), i % 5 ? midi : null, i % 5 ? 0.3 : 0, null);
		}
		return [harpView.result.score, (project.harplog ?? []).length, $("hpSay").textContent];
	}, cursor);
it("keeps no score for a tune that was not played from its beginning", async () => {
	const [score, kept, words] = await playFrom("14:0");
	assert.deepEqual([score, kept], [100, 0]);
	assert.match(words, /曲の一部だけの点数です/);
});
it("keeps the score of a tune that was played from its first note", async () => {
	const [score, kept, words] = await playFrom("0:0");
	assert.deepEqual([score, kept], [100, 1]);
	assert.doesNotMatch(words, /一部/);
});
/** What the list of exercises says beside its first one, for this kind of harmonica. */
const firstDrill = (kind) =>
	studio.run(async (kind) => {
		await setHarp({ kind });
		harpView.list = "drill";
		renderHarpList();
		return document.querySelector(".hpr i")?.textContent ?? "";
	}, kind);
it("keeps the scores of each kind of harmonica apart", async () => {
	await studio.run(() => commit({ harplog: [[1, "drill:single", "wait", 90, 100, "chromatic"]] }, false));
	assert.deepEqual([await firstDrill("richter"), await firstDrill("chromatic")], ["", "90点"]);
});
it("reads a score kept without its kind as one of the ten-hole harmonica", async () => {
	await studio.run(() => commit({ harplog: [[1, "drill:single", "wait", 90, 100]] }, false));
	assert.deepEqual([await firstDrill("richter"), await firstDrill("chromatic")], ["90点", ""]);
});
it("stops playing a sheet that is deleted", async () => {
	await importAbc("T:Gone\nK:C\nCDEF|");
	await studio.run(async () => {
		await setHarp({ mode: "listen" });
		await startHarpRun();
		deleteSheet();
	});
	await studio.until('$("sure").open');
	const seen = await studio.run(async () => {
		const before = harpRun.on;
		$("sureY").click();
		return before;
	});
	await studio.until("!ownSheets().length");
	assert.deepEqual([seen, await studio.run(() => harpRun.on)], [true, false]);
});
it("asks for a note that was tied over the bar line where the repeated bars begin", async () => {
	await importAbc("T:Tied\nM:4/4\nL:1/4\nK:C\nCDE2-|E2FG|");
	const tabs = await studio.run(() => {
		harpView.loop = true;
		chooseHarpBars(1, 1);
		return harpPlan().notes.map((note) => note.finger?.tab ?? null);
	});
	assert.equal(tabs.length, 3);
	assert.ok(tabs.every(Boolean), String(tabs));
});
it("stops playing a sheet whose import is undone", async () => {
	await importAbc("T:Gone\nK:C\nCDEF|");
	const [before, after, title] = await studio.run(async () => {
		await setHarp({ mode: "listen" });
		await startHarpRun();
		const before = harpRun.on;
		await undoChange();
		return [before, harpRun.on, $("hpTitle").textContent];
	});
	assert.deepEqual([before, after, title], [true, false, "歓喜の歌"]);
});
it("leaves the exercise of weak holes when a harmonica without those holes is chosen", async () => {
	const [title, notes] = await studio.run(async () => {
		openHarpDrill(["-4'"]);
		await setHarp({ kind: "tremolo" });
		renderHarp();
		return [$("hpTitle").textContent, Object.keys(harpView.fingers).length];
	});
	assert.equal(title, "上下の穴をいっしょに鳴らす");
	assert.ok(notes > 0);
});
it("says that the points of a few repeated bars are not those of the tune", async () => {
	const words = await studio.run(async () => {
		openHarpPiece("tune:ode");
		await setHarp({ mode: "wait" });
		harpView.loop = true;
		chooseHarpBars(0, 0);
		await startHarpRun();
		let time = now();
		for (let i = 0; !harpView.result && i < 500; i++) {
			const { midi } = harpRun.notes[harpRun.waiter.at];
			takeHarpFrame((time += 0.05), i % 5 ? midi : null, i % 5 ? 0.3 : 0, null);
		}
		stopHarpRun();
		return $("hpSay").textContent;
	});
	assert.match(words, /曲の一部だけの点数です/);
});
it("goes back to the key that is still held when another is let go", async () => {
	const holes = await studio.run(() => {
		const holes = [];
		const key = (type, code) => {
			document.body.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
			holes.push(harpHand.note?.hole ?? null);
		};
		key("keydown", "KeyQ");
		key("keydown", "KeyW");
		key("keyup", "KeyW");
		key("keyup", "KeyQ");
		return holes;
	});
	assert.deepEqual(holes, [1, 2, 1, null]);
});
it("takes the sheets it can read, and names the file it can't", async () => {
	const [names, said] = await studio.run(async () => {
		openSheetDialog();
		const file = (name, text) => new File([text], name);
		await takeSheets(() =>
			takeSheetFiles([
				file("letter.txt", "hello"),
				file("a.abc", "T:A\nK:C\nCDEF|"),
				file("b.abc", "T:B\nK:C\nCDEF|"),
			]),
		);
		return [ownSheets().map((sheet) => sheet.name), $("msg").textContent];
	});
	assert.deepEqual(names, ["A", "B"]);
	assert.match(said, /2曲.*「letter\.txt」は読めませんでした/);
});
it("keeps the keyboard's place in the list when a piece is chosen", async () => {
	const at = await studio.run(() => {
		harpView.list = "tune";
		renderHarpList();
		const row = document.querySelectorAll(".hpr")[3];
		row.focus();
		row.click();
		return [...document.querySelectorAll(".hpr")].indexOf(document.activeElement);
	});
	assert.equal(at, 3);
});
