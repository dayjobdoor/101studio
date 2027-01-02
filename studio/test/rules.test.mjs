// What the page works out, where neither its looks nor a hand on it matters: in jsdom, with a real Web Audio engine for the
// sound (see jsdom.mjs). WEBAUDIO=<folder with node-web-audio-api>/ node --test studio/test/rules.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, it } from "node:test";
import { songFileId } from "../../view/file-ids.ts";
import { page } from "./jsdom.mjs";

let studio;
beforeEach(async () => {
	studio = page();
	await studio.until('typeof booted!=="undefined"&&booted');
});
afterEach(() => {
	const { errors } = studio;
	studio.close();
	assert.deepEqual(errors, [], "the page met an error");
});
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} is not within ${by} of ${b}`);
const between = (value, low, high, what) =>
	assert.ok(value > low && value < high, `${what}: ${value} is not between ${low} and ${high}`);

it("brings songs to one loudness", async () => {
	const gains = await studio.run(async () => {
		const x = new Float32Array(SAMPLE_RATE * 6).map((_, i) => Math.sin(i * 0.05) * 0.05);
		const y = x.map((v) => v * 12);
		return [scanSilence(asMonoBuffer(x, SAMPLE_RATE)).gain, scanSilence(asMonoBuffer(y, SAMPLE_RATE)).gain];
	});
	assert.ok(gains[0] > 2 && gains[1] < 0.6, String(gains));
});
it("draws the curve the engine plays", async () => {
	const worst = await studio.run(() => {
		const context = new OfflineAudioContext(1, 128, SAMPLE_RATE);
		const fs = Float32Array.from([30, 80, 200, 700, 1500, 4000, 9000, 15000]);
		const magnitudes = new Float32Array(8);
		const phases = new Float32Array(8);
		let worst = 0;
		for (const [t, f, q, g] of [
			["lowshelf", 160, 1, 6],
			["highshelf", 4200, 1, -9],
			["peaking", 900, 2.4, 7],
			["highpass", 150, 1, 0],
			["lowpass", 5000, 1, 0],
		]) {
			const filter = context.createBiquadFilter();
			filter.type = t;
			filter.frequency.value = f;
			filter.Q.value = q;
			filter.gain.value = g;
			filter.getFrequencyResponse(fs, magnitudes, phases);
			fs.forEach((x, i) => {
				worst = Math.max(
					worst,
					Math.abs(20 * Math.log10(magnitudes[i]) - filterResponseDb(t, f, q, g, x, SAMPLE_RATE)),
				);
			});
		}
		return worst;
	});
	assert.ok(worst < 0.1, `${worst} dB off`);
});
it("tunes a voice to its key, whole, half way or in harmony", async () => {
	const result = await studio.run(() => {
		const sr = 44100;
		const sing = (hz, cents) => {
			let phase = 0;
			return Float32Array.from({ length: sr * 1.2 }, (_, i) => {
				phase += (2 * Math.PI * hz * 2 ** ((cents + 12 * Math.sin((2 * Math.PI * 5.5 * i) / sr)) / 1200)) / sr;
				return 0.25 * (Math.sin(phase) + 0.5 * Math.sin(2 * phase) + 0.25 * Math.sin(3 * phase));
			});
		};
		const hz = (x) => {
			const pitches = [];
			for (let k = 0.3; k < 1; k += 0.05)
				pitches.push(detectPitch(x.slice(k * sr, (k + 0.05) * sr), sr, 70, 1000).hz);
			return pitches.sort((a, b) => a - b)[pitches.length >> 1];
		};
		const off = (x, m) => 1200 * Math.log2(hz(x) / (440 * 2 ** ((m - 69) / 12)));
		const scale = [0, 2, 4, 5, 7, 9, 11];
		const x = sing(220, 38);
		const go = (o) => tuneVoice([x], sr, { scale: scale, ms: 15, ...o })[0];
		const y = go({});
		let e0 = 0;
		let e1 = 0;
		for (let i = sr * 0.3; i < sr; i++) {
			e0 += x[i] ** 2;
			e1 += y[i] ** 2;
		}
		return {
			was: off(x, 57),
			full: off(y, 57),
			half: off(go({ amt: 0.5 }), 57),
			third: off(go({ step: 2 }), 60),
			low: off(go({ oct: -1 }), 45),
			power: e1 / e0,
			none: tuneVoice([new Float32Array(9000)], sr, {})[0].every((v) => v === 0),
		};
	});
	near(result.was, 38, 6, "cents sharp as it was sung");
	near(result.full, 0, 7, "cents off when tuned");
	near(result.half, 19, 9, "cents off when tuned half way");
	near(result.third, 0, 9, "cents off a third above");
	near(result.low, 0, 12, "cents off an octave below");
	between(result.power, 0.5, 1.6, "the energy it keeps");
	assert.equal(result.none, true, "silence stays silent");
});
it("quiets the room between words", async () => {
	const [gap, word] = await studio.run(() => {
		const random = seededRandom(7);
		const sr = 44100;
		const x = Float32Array.from(
			{ length: sr * 2 },
			(_, i) => (random() - 0.5) * 0.02 + (i % sr < sr / 2 ? 0.2 * Math.sin(i * 0.03) : 0),
		);
		const y = cleanVoice([x], sr)[0];
		const energy = (z, from, to) => {
			let sum = 0;
			for (let i = from * sr; i < to * sr; i++) sum += z[i | 0] ** 2;
			return Math.sqrt(sum);
		};
		return [
			energy(y, 0.72, 0.95) / energy(y, 0.1, 0.4) / (energy(x, 0.72, 0.95) / energy(x, 0.1, 0.4)),
			energy(y, 0.1, 0.4) / energy(x, 0.1, 0.4),
		];
	});
	assert.ok(gap < 0.35 && word > 1, `${gap} ${word}`);
});
it("plans a run of songs: every one once, near in tempo, rising as asked", async () => {
	const result = await studio.run(() => {
		const keep = folderSongs;
		const changes = {};
		const mk = (i) => {
			const name = `p${i}.mp3`;
			const size = 9000 + i;
			project["ana:" + name + "|" + size] = {
				v: 6,
				bpm: 74 + ((i * 7) % 24),
				key: NOTE_NAMES[(i * 7) % 12] + (i % 3 ? "m" : ""),
				dur: 200,
				en: (i % 10) / 10,
				sure: true,
			};
			return withSongName({
				id: "m:" + name,
				name,
				dir: "t",
				file: { name: name, size, type: "" },
				kept: true,
			});
		};
		folderSongs = Array.from({ length: 40 }, (_, i) => mk(i));
		currentShelf = "all";
		const out = [
			["rise", 60],
			["calm", 60],
		].map(([curve, minutes]) => {
			const plan = planSet({ curve, minutes, seed: 7 });
			const order = plan.map((x) => x.t);
			const costs = order.slice(1).map((song, i) => transitionCost(order[i], song));
			const half = order.length >> 1;
			const avg = (x) => x.reduce((a, song) => a + songEnergy(song), 0) / x.length;
			return {
				n: order.length,
				once: new Set(order.map((song) => song.id)).size === order.length,
				far: costs.filter((x) => x.d > 0.14).length,
				near: costs.reduce((a, x) => a + x.d, 0) / costs.length,
				up: avg(order.slice(half)) - avg(order.slice(0, half)),
			};
		});
		for (const key of Object.keys(project)) if (/^ana:p\d+\.mp3/.test(key)) delete project[key];
		folderSongs = keep;
		return out;
	});
	for (const [i, curve] of ["rise", "calm"].entries()) {
		assert.equal(result[i].once, true, `${curve}: every song once`);
		assert.equal(result[i].far, 0, `${curve}: joins with tempos far apart`);
		between(result[i].near, 0, 0.05, `${curve}: tempos apart on average`);
		between(result[i].n, 14, 26, `${curve}: songs in an hour`);
	}
	between(result[0].up, 0.2, 1, "more energy in the second half");
	between(result[1].up, -1, -0.2, "less energy in the second half");
});
it("ends the MC's words where the song lifts", async () => {
	const result = await studio.run(() => {
		const fakeDeck = {
			playing: true,
			loop: null,
			rate: 1,
			grid: 4,
			pace: 120,
			pos: () => 10,
			bn: (p) => p * 2,
			bt: (beat) => beat / 2,
			turns: [{ t: 20, up: true }],
		};
		const time = now();
		return [talkStartTime(fakeDeck, 3) - time, talkStartTime({ ...fakeDeck, turns: [] }, 3) - time];
	});
	near(result[0], 6.95, 0.1, "seconds until words that end as the song lifts");
	near(result[1], 0.25, 0.05, "seconds until words with no lift ahead");
});
it("calls the DAW by one name on the English page", () => {
	const english = readFileSync(new URL("../../dist/studio.en.html", import.meta.url), "utf8");
	// Without the pictures, whose letters are no words.
	const said = english.replace(/[A-Za-z0-9+/=]{200,}/g, "").match(/.{0,40}\bDTM\b.{0,20}/g);
	assert.deepEqual(said, null);
});
it("has one name for the lyrics' page, the memos and a blend in every text", () => {
	const catalog = JSON.parse(readFileSync(new URL("../i18n/en.json", import.meta.url), "utf8"));
	const others = Object.entries(catalog)
		.filter(
			([japanese, english]) =>
				/歌詞帳|ボイスメモ[」か]/.test(japanese) || /lyric book|[Mm]ix(es|ing)? into|[“”]/.test(english ?? ""),
		)
		.map(([japanese]) => japanese);
	assert.deepEqual(others, []);
});
it("lets the MC say the BPM of a song as the list shows it, also when BPM is counted slow", async () => {
	studio.close();
	studio = page({ state: { count: "slow" } });
	await studio.until('typeof booted!=="undefined"&&booted');
	const said = await studio.run(() => [slotsOf({ song: BUILTIN_SONGS[1] }).bpm, bpmOfSong(BUILTIN_SONGS[1])]);
	assert.deepEqual(said, ["128", 128]);
});
it("lists in the help the keys the DJ page, the DAW and the radio take", async () => {
	const keys = await studio.run(() =>
		Object.fromEntries(
			["dj", "daw", "air"].map((page) => [
				page,
				[...document.querySelectorAll(`[data-help="${page}"] kbd`)].map((key) => key.textContent).join(" "),
			]),
		),
	);
	assert.match(keys.dj, /Enter V/);
	assert.match(keys.daw, /R.*Z X.*C V/);
	assert.match(keys.air, /M/);
});
it("reads titles and times as words", async () => {
	const said = await studio.run(() => [
		speakableTitle("01 - (COME HOME) RIDDIM INSTR [Official Audio].mp3"),
		speakableTitle("Stop That Train Riddim -  "),
		speakableTime(new Date(2026, 0, 1, 14, 5)),
	]);
	assert.deepEqual(said, ["COME HOME RIDDIM", "Stop That Train Riddim", "午後2時5分"]);
});
it("names the key a song is in after a shift", async () => {
	assert.equal(await studio.run(() => shiftedKey("Bbm", 3)), "C#m");
});
it("sings the words at the notes", async () => {
	const result = await studio.run(() => {
		const sr = 44100;
		const syllable = (hz) => {
			let phase = 0;
			return Float32Array.from({ length: sr * 0.32 }, (_, i) => {
				if (i < sr * 0.05) return Math.sin(i * 1.7) * Math.cos(i * 2.3) * 0.04;
				phase += (2 * Math.PI * hz) / sr;
				return (
					0.3 *
					Math.min(1, (sr * 0.32 - i) / 900) *
					(Math.sin(phase) + 0.5 * Math.sin(2 * phase) + 0.3 * Math.sin(3 * phase))
				);
			});
		};
		const x = singSyllables(
			{ か: syllable(210), き: syllable(230) },
			[
				{ m: "か", at: 0.2, dur: 0.6, hz: 261.63 },
				{ m: "き", at: 1, dur: 0.25, hz: 329.63 },
				{ m: "か", at: 1.5, dur: 1.2, hz: 196 },
			],
			sr,
			3,
		);
		const hz1 = (time) => detectPitch(x.slice(time * sr, (time + 0.06) * sr), sr, 90, 900).hz;
		const energy = (from, to) => {
			let sum = 0;
			for (let i = from * sr; i < to * sr; i++) sum += x[i | 0] ** 2;
			return Math.sqrt(sum / ((to - from) * sr));
		};
		const cents = (heard, wanted) => Math.abs(1200 * Math.log2(heard / wanted));
		const y = new Float32Array(sr * 2);
		y.set(syllable(200), sr * 0.1);
		y.set(syllable(200), sr * 0.9);
		return {
			a: cents(hz1(0.36), 261.63),
			b: cents(hz1(1.12), 329.63),
			long: cents(hz1(1.62), 196),
			gap: energy(0.9, 0.93) / energy(0.3, 0.6),
			held: energy(2.3, 2.5) / energy(1.7, 1.9),
			words: splitSyllables(y, sr).length,
		};
	});
	between(result.a, -1, 25, "cents off the first note");
	between(result.b, -1, 25, "cents off the second note");
	between(result.long, -1, 25, "cents off the long note");
	between(result.gap, -1, 0.2, "the sound left between notes");
	between(result.held, 0.6, 1.6, "a long note's end against its start");
	assert.equal(result.words, 2);
});
/** Has the Mac read kanji from a small book, as its own dictionary would. */
const withReadings = () =>
	studio.run(() => {
		const book = {
			夜明け: "よあけ",
			夢: "ゆめ",
			止まらない: "とまらない",
			終わらない: "おわらない",
			変わらない: "かわらない",
		};
		const wordsIn = (line) =>
			Object.keys(book)
				.filter((word) => line.includes(word))
				.sort((x, y) => line.indexOf(x) - line.indexOf(y));
		pi.desk = async (_name, { lines }) =>
			lines.map((line) => wordsIn(line).map((word) => ({ word, kana: book[word] })));
	});
it("counts the sounds of kanji by how they are read", async () => {
	await withReadings();
	const counted = await studio.run(async () => {
		await readLyricLines(["夜明けの夢"]);
		return countMorae(readingOf("夜明けの夢"));
	});
	assert.deepEqual(counted, { n: 6, guess: false });
});
it("offers words that rhyme with a word in kanji", async () => {
	await withReadings();
	const words = await studio.run(async () => (await rhymes("止まらない")).slice(0, 6).map(({ w }) => w));
	assert.ok(words.includes("変わらない"), words.join());
	assert.ok(words.includes("終わらない"), words.join());
});
it("knows when each line of a lyric is sung", async () => {
	const { early, late, lrc } = await studio.run(async () => {
		await commit({
			bpm: 120,
			"lyric:z": { title: "歌", body: "[A]\nいちぎょう\nにぎょう", at: 1, tm: [0, 8] },
			proj: { id: "p", name: "歌", lyric: "z" },
		});
		return { early: lyricLineAt(1), late: lyricLineAt(9), lrc: encodeLrc(project["lyric:z"]) };
	});
	assert.equal(early, "いちぎょう");
	assert.equal(late, "にぎょう");
	assert.match(lrc, /\[00:04\.00\]にぎょう/);
});
it("lights each line at its own time after a line was written above them", async () => {
	const { sung, lrc, said } = await studio.run(async () => {
		await commit(
			{
				"lyric:z": { title: "歌", body: "いち\nに\nさん", at: 1, tm: [0, 8, 16] },
				proj: { id: "p", name: "曲", lyric: "z" },
			},
			false,
		);
		showPage("voice");
		$("lyB").value = "あたらしい\nいち\nに\nさん";
		$("lyB").oninput();
		saveLyric();
		openSingView();
		return { sung: [1, 9, 17].map(lyricLineAt), lrc: encodeLrc(project["lyric:z"]), said: $("singN").textContent };
	});
	assert.deepEqual(sung, ["いち", "に", "さん"]);
	assert.match(said, /タイミングのない行が 1 行あります/);
	assert.equal(lrc, "[ti:歌]\n[00:00.00]いち\n[00:04.00]に\n[00:08.00]さん\n", "a line without a time is in no LRC");
});
it("carries the time of a line to where the line is after an edit", async () => {
	const carried = await studio.run(() => ({
		reworded: carriedLineTimes([0, 8, 16], ["a", "b", "c"], ["a", "B", "c"]),
		removed: carriedLineTimes([0, 8, 16], ["a", "b", "c"], ["a", "c"]),
		cutInTwo: carriedLineTimes([0, 8, 16], ["a", "b", "c"], ["a", "b1", "b2", "c"]),
		addedLast: carriedLineTimes([0, 8, 16], ["a", "b", "c"], ["a", "b", "c", "d"]),
		amongRepeats: carriedLineTimes([0, 4, 8, 12], ["x", "h", "x", "h"], ["x", "h", "new", "x", "h"]),
		fewerTimesThanLines: carriedLineTimes([0, 8], ["a", "b", "c"], ["new", "a", "b", "c"]),
		emptied: carriedLineTimes([0], ["a"], []),
	}));
	assert.deepEqual(carried, {
		reworded: [0, 8, 16],
		removed: [0, 16],
		cutInTwo: [0, 8, null, 16],
		addedLast: [0, 8, 16],
		amongRepeats: [0, 4, null, 8, 12],
		fewerTimesThanLines: [null, 0, 8],
		emptied: [],
	});
});
it("leaves a lyric the times a person set, where a composed tune had set them first", async () => {
	const [byHand, afterAnotherTake] = await studio.run(async () => {
		await commit({ "lyric:z": { title: "歌", body: "らららら\nららら", at: 1 } }, false);
		showPage("daw");
		openComposePanel();
		composeState.plan.lyric = "z";
		await makeTakes();
		currentLyricId = "z";
		openSingView();
		for (let press = 0; press < 3; press++) await markLineStart();
		const byHand = project["lyric:z"].tm;
		await openTake(1);
		stopDaw();
		return [byHand, project["lyric:z"].tm];
	});
	assert.equal(byHand.length, 2);
	assert.deepEqual(afterAnotherTake, byHand);
});
it("saves one of the three composed songs that was worked on, before another takes its place", async () => {
	const saved = await studio.run(async () => {
		showPage("daw");
		openComposePanel();
		await makeTakes();
		const [first, second] = composeState.takes.map((take) => take.id);
		const mine = { trk: tracks()[0].id, at: 0, len: 4, off: 0, name: "mine", src: { t: "hit", k: "kick" } };
		await commit({ "clip:mine": mine });
		await openTake(1);
		const kept = await pi.files.get("proj:" + first);
		await openTake(2);
		stopDaw();
		return {
			workedOn: !!project["proj:" + first] && Object.keys(JSON.parse(await kept.text())).includes("clip:mine"),
			onlyHeard: !!project["proj:" + second],
		};
	});
	assert.deepEqual(saved, { workedOn: true, onlyHeard: false });
});
it("keeps of three composed songs only one that was worked on, when three more are made", async () => {
	const [afterOnlyHearing, saved, workedOn] = await studio.run(async () => {
		showPage("daw");
		openComposePanel();
		await makeTakes();
		await makeTakes();
		const afterOnlyHearing = savedProjects().length;
		const mine = { trk: tracks()[0].id, at: 0, len: 4, off: 0, name: "mine", src: { t: "hit", k: "kick" } };
		await commit({ "clip:mine": mine });
		const workedOn = project.proj.id;
		await makeTakes();
		stopDaw();
		return [afterOnlyHearing, savedProjects().map((song) => song.id), workedOn];
	});
	assert.equal(afterOnlyHearing, 0);
	assert.deepEqual(saved, [workedOn]);
});
it("keeps none of three composed songs that are only heard, however long and whichever is chosen", async () => {
	const kept = await studio.run(async () => {
		showPage("home");
		await makeTakes();
		await keepSongInWork(0);
		await keepSongInWork(KEEP_AT_LEAST_EVERY * 2);
		const { change } = pi.state;
		// While the next one is being opened the one before is still the song in work.
		pi.state.change = async (edit) => {
			pi.state.change = change;
			await keepSongInWork(KEEP_AT_LEAST_EVERY * 4);
			return change(edit);
		};
		await openTake(1);
		stopDaw();
		return savedProjects().length;
	});
	assert.equal(kept, 0);
});
it("saves a composed song that was worked on once, not every time it is left", async () => {
	const saves = await studio.run(async () => {
		showPage("daw");
		openComposePanel();
		await makeTakes();
		const mine = { trk: tracks()[0].id, at: 0, len: 4, off: 0, name: "mine", src: { t: "hit", k: "kick" } };
		await commit({ "clip:mine": mine });
		let saves = 0;
		const put = pi.files.put;
		pi.files.put = (file, blob) => {
			if (file.use === "project") saves++;
			return put(file, blob);
		};
		for (const take of [1, 0, 1, 0, 2]) await openTake(take);
		stopDaw();
		return saves;
	});
	assert.equal(saves, 1);
});
it("makes any part of a composed song anew and adds any section, with no clip over another and no gap between sections", async () => {
	const faults = await studio.run(async () => {
		const faults = [];
		const check = (what) => {
			const byTrack = Object.groupBy(clips(), (clip) => clip.trk);
			for (const list of Object.values(byTrack)) {
				const inOrder = list.toSorted((one, other) => one.at - other.at);
				for (let i = 1; i < inOrder.length; i++)
					if (inOrder[i].at < inOrder[i - 1].at + inOrder[i - 1].len - 0.01) faults.push(`${what}: clips overlap`);
			}
			const sections = composedSections();
			for (let i = 1; i < sections.length; i++)
				if (Math.abs(sections[i].at - sections[i - 1].at - sections[i - 1].bars * 4) > 0.01)
					faults.push(`${what}: a gap`);
			if (clips().some((clip) => !project["trk:" + clip.trk])) faults.push(`${what}: a clip without its track`);
		};
		const noSuchPart = (error) => {
			if (!/パートがありません/.test(error.message)) throw error;
		};
		for (const [genre, mood, seed] of [
			["onedrop", "", 3],
			["house", "dark", 4],
			["ambient", "calm", 5],
		]) {
			// biome-ignore format: a table
			await swapProject(songKeys(composeParts({ ...PLAN_DEFAULTS, genre, mood, seed })));
			const before = songAsText();
			for (const part of ["c", "b", "d", "m"])
				for (const where of [-1, 0, 2]) {
					await remakePart(part, where, seed + where).catch(noSuchPart);
					check(`${genre}: ${part} anew at ${where}`);
				}
			for (const kind of ["verse", "hook", "bridge", "end"]) {
				const sections = composedSections().length;
				await extendSong(kind);
				if (composedSections().length !== sections + 1) faults.push(`${genre}: no ${kind} added`);
				check(`${genre}: ${kind} added`);
			}
			await remakePart("d", -1, seed);
			check(`${genre}: drums anew after the additions`);
			for (let steps = 0; steps < 40 && songAsText() !== before; steps++) await undoChange();
			if (songAsText() !== before) faults.push(`${genre}: undo does not lead back`);
		}
		return faults;
	});
	assert.deepEqual(faults, []);
});
it("moves no clip that lies across the place where a section is added, and says how many", async () => {
	const [across, recording, ending] = await studio.run(async () => {
		await swapProject(songKeys(composeParts({ ...PLAN_DEFAULTS, form: "short", seed: 5 })));
		const end = composedSections().at(-1);
		const whole = {
			trk: tracks()[0].id,
			at: 0,
			len: projectLength(),
			off: 0,
			name: "voice",
			src: { t: "hit", k: "horn" },
		};
		await commit({ "clip:voice": whole });
		const { across } = await extendSong("hook");
		return [across, project["clip:voice"].at, composedSections().at(-1).at - end.at];
	});
	assert.equal(across, 1);
	assert.equal(recording, 0, "the recording stays");
	assert.equal(ending, 32, "the ending moves by the chorus");
});
it("keeps the lines timed so far when the song ends before the last line", async () => {
	const [times, goesOn] = await studio.run(async () => {
		await commit({
			bpm: 200,
			"trk:t": { name: "t", ord: 1 },
			"clip:c": { trk: "t", at: 0, len: 4, src: { t: "hit", k: "kick" } },
			"lyric:z": { title: "歌", body: "いち\nに\nさん", at: 1 },
		});
		currentLyricId = "z";
		openSingView();
		await markLineStart();
		await markLineStart();
		testClock.held = testClock.now() + 60_000;
		while (daw.playing) await new Promise((resolve) => setTimeout(resolve, 10));
		testClock.held = null;
		await markLineStart();
		return [project["lyric:z"].tm, lyricSync.on];
	});
	assert.equal(times?.length, 1);
	assert.equal(goesOn, false);
});
it("lays a composed song out in the DAW, every sound of it ready", async () => {
	const result = await studio.run(async () => {
		await composeSong({ genre: "dancehall", form: "short", key: 0, seed: 9 });
		const built = await prepareClips();
		return {
			failed: built.filter((one) => one.status === "rejected").length,
			tracks: tracks().map((track) => track.name),
			name: project.proj.name,
		};
	});
	assert.equal(result.failed, 0);
	assert.deepEqual(result.tracks.slice(0, 4), ["ドラム", "ベース", "コード", "メロディ"]);
	assert.match(result.name, /ダンスホール/);
});
it("reads a number typed on a dial in the dial's own unit", async () => {
	const typed = (range, label, text) =>
		studio.ev(`const dial=Object.assign(el("input",{type:"range",min:${range[0]},max:${range[1]},step:${range[2]}}),{log:${range[3] ?? 0},raw:${range[4] ?? 0}});
			return parseKnobInput(dial,${label},${JSON.stringify(text)})`);
	const pan = '(v)=>v?(v<0?"L ":"R ")+Math.round(Math.abs(v)*100):"C"';
	assert.equal(await typed([-15, 12, 0.1, 0, 1], "String", "−3.2"), -3.2, "a real minus sign");
	assert.equal(await typed([20, 20000, 1, 1, 1], "String", "1.25k"), 1250, "thousands");
	near(await typed([-1, 1, 0.01], pan, "L 30"), -0.3, 0.005, "to the left");
	near(
		await typed([0, 1, 0.005], '(v)=>Math.round(v*100)+"%"', "45"),
		0.45,
		0.006,
		"percent, to the step the dial has",
	);
	assert.match(
		await studio.ev(
			'return volumeLabel(parseKnobInput(Object.assign(el("input",{type:"range",min:0,max:1,step:0.001}),{}),volumeLabel,"-6"))',
		),
		/^−6(\.0)? dB/,
		"decibels",
	);
	assert.equal(await typed([0, 1, 0.1], "String", "abc"), null, "no number");
});
it("says that it can't record where the record button is hidden, when something else presses it", async () => {
	const said = await studio.run(() => {
		const hidden = $("rec").hidden;
		$("rec").click();
		return [hidden, $("msg").textContent];
	});
	assert.deepEqual(said, [true, "この画面では録音できません。"]);
});
it("says of a menu that another one closed that it is closed", async () => {
	const told = await studio.run(() => {
		const [first, second] = document.querySelectorAll("[data-menu] > .mnb");
		first.click();
		second.click();
		return [first.ariaExpanded, second.ariaExpanded];
	});
	assert.deepEqual(told, ["false", "true"]);
});
it("names the question for the dialog that asks it, and for its field", async () => {
	const named = await studio.run(() => {
		confirmDialog("スナップショットの名前", "残す", "ミックス 1");
		const names = [$("sure"), $("sureF")].map((part) => $(part.getAttribute("aria-labelledby"))?.textContent);
		$("sure").close();
		return names;
	});
	assert.deepEqual(named, ["スナップショットの名前", "スナップショットの名前"]);
});
it("tells where the Mac's player is in its song", async () => {
	const told = await studio.run(async () => {
		openPreviewPanel();
		macState.now = { mpv: true, player: { status: "paused", position: 30, duration: 100, volume: 80, count: 1 } };
		const slider = $("fineC").querySelector('[role="slider"]');
		for (let frames = 0; frames < 30 && slider.ariaValueNow !== "30"; frames++)
			await new Promise((resolve) => requestAnimationFrame(resolve));
		closeFinePanel();
		return [slider.ariaValueMin, slider.ariaValueMax, slider.ariaValueText];
	});
	assert.deepEqual(told, ["0", "100", "0:30 / 1:40"]);
});
it("shows the Mac player's volume on its dial as it changes", async () => {
	const shown = await studio.run(async () => {
		const playing = (volume) => ({ mpv: true, player: { status: "paused", position: 0, duration: 100, volume } });
		// Opened before the Mac has answered, then told of a volume set elsewhere.
		openPreviewPanel();
		const dial = $("fineC").querySelector('input[aria-label="音量"]');
		const shown = [];
		for (const volume of [30, 95]) {
			macState.now = playing(volume);
			for (let frames = 0; frames < 30 && dial.value !== String(volume); frames++)
				await new Promise((resolve) => requestAnimationFrame(resolve));
			shown.push(dial.value);
		}
		closeFinePanel();
		return shown;
	});
	assert.deepEqual(shown, ["30", "95"]);
});
it("puts the Mac player's volume back to the same level from the radio page as from its panel", async () => {
	const asked = await studio.run(async () => {
		const asked = [];
		pi.desk = async (_name, args) => {
			if (args?.action === "volume") asked.push(args.to);
			return { mpv: true, player: { status: "paused", position: 0, duration: 100, volume: 30, queue: [] } };
		};
		showPage("air");
		$("airV").dispatchEvent(new Event("dblclick"));
		openPreviewPanel();
		$("fineC").querySelector('input[aria-label="音量"]').dispatchEvent(new Event("dblclick"));
		for (let i = 0; i < 100 && asked.length < 2; i++) await new Promise((resolve) => setTimeout(resolve, 5));
		closeFinePanel();
		showPage("home");
		clearInterval(macState.timer);
		delete pi.desk;
		return asked;
	});
	assert.deepEqual(asked, [80, 80]);
});
it("begins a new measurement of the delay by a tap after the clicks have ended", async () => {
	const said = await studio.run(() => {
		const tap = () => $("pTap").onpointerdown({ type: "pointerdown", preventDefault() {} });
		const said = [];
		ensureAudio();
		testClock.held = testClock.now();
		tap();
		// Three taps on the clicks, then nothing until long after the last of the 24 clicks.
		testClock.held += 600 + 3 * 700;
		for (let taps = 0; taps < 3; taps++) {
			tap();
			testClock.held += 700;
		}
		said.push($("pTap").textContent);
		testClock.held += 60_000;
		tap();
		said.push($("pTap").textContent);
		stopLatencyRun();
		testClock.held = null;
		return said;
	});
	assert.deepEqual(said, ["あと 5 回", "聞こえた音に合わせて叩く"]);
});
it("offers the title typed for an export again at the next one, and the time as long as none was typed", async () => {
	const titles = await studio.run(async () => {
		await commit({
			"trk:t": { name: "T", ord: 0 },
			"clip:c": { trk: "t", at: 0, len: 1, src: { t: "hit", k: "kick" } },
		});
		showPage("daw");
		// The Mac takes no mix here: what the panel keeps is kept before the mix is made.
		const exported = async (typed) => {
			openExportPanel();
			const title = $("fineC").querySelector('input[aria-label="曲名"]');
			const offered = title.value;
			if (typed) {
				title.value = typed;
				title.oninput();
			}
			$("fineC").querySelector("button.hot").click();
			for (let i = 0; i < 200 && !project.out; i++) await new Promise((resolve) => setTimeout(resolve, 5));
			const kept = project.out.title ?? null;
			closeFinePanel();
			return [offered.slice(0, 4), kept];
		};
		const first = await exported("");
		await commit({ out: null }, false);
		const typed = await exported("夜の歌");
		openExportPanel();
		const again = $("fineC").querySelector('input[aria-label="曲名"]').value;
		closeFinePanel();
		return [first, typed, again];
	});
	assert.deepEqual(titles, [["DTM ", null], ["DTM ", "夜の歌"], "夜の歌"]);
});
it("takes only keys for a tip's keys, not words in brackets", async () => {
	const keys = await studio.run(() =>
		[
			"再生 / 停止 (Space)",
			"やり直す (⌘⇧Z)",
			"Record what you play into a clip (Shift Enter)",
			"One octave up (Shift →)",
			"Sounds on another output than the decks (V plays the picked song)",
			"レコードで操作（DVS）",
		].map((title) => tipParts(title).keys),
	);
	assert.deepEqual(keys, ["Space", "⌘⇧Z", "Shift Enter", "Shift →", "", ""]);
});
it("refreshes the fine settings once a frame, however often they were opened", async () => {
	const ticks = await studio.run(async () => {
		let ticks = 0;
		const open = () => openFinePanel("test", "Test", () => [], { tick: () => ticks++ });
		for (let i = 0; i < 4; i++) open();
		closeFinePanel();
		open();
		ticks = 0;
		let frames = 0;
		await new Promise((done) => {
			const frame = () => (++frames < 10 ? requestAnimationFrame(frame) : done());
			requestAnimationFrame(frame);
		});
		closeFinePanel();
		return ticks;
	});
	between(ticks, 8, 12, "refreshes in ten frames");
});
it("reads a wish for a song word by word, in Japanese and in English, and leaves out what is denied", async () => {
	const plans = await studio.run(
		(wishes) => wishes.map((wish) => planFromWords(wish).plan),
		[
			"切ない夜のワンドロップ、女性ボーカル向け、BPM 75、短め",
			"Happy dancehall with brass, fast and busy",
			"暗くて重いダブ、ゆっくり、音数少なめ、メロディなし",
			"lofi, not sad, no drums, tempo 80, 3 min",
			"明るくないハウス、ベース抜き",
			"なにか良い曲",
		],
	);
	assert.deepEqual(plans, [
		{ genre: "onedrop", mood: "sad", voice: "female", form: "short", deep: 1, bpm: 75 },
		{ genre: "dancehall", mood: "bright", lead: "brass", notes: "many", bpm: 104 },
		{ genre: "steppers", mood: "dark", notes: "few", without: ["m"], bpm: 72 },
		{ genre: "lofi", form: "full", without: ["d"], bpm: 80 },
		{ genre: "house", without: ["b"] },
		{},
	]);
});
it("takes a key from a wish only where a note is named, not from the words a, am and in", async () => {
	const keys = await studio.run(
		(wishes) =>
			wishes.map((wish) => {
				const { plan, found, text } = planFromWords(wish);
				const key = plan.key == null ? "" : NOTE_NAMES[plan.key];
				return [
					key + (plan.mode ? " " + plan.mode : ""),
					found.map(([from, to]) => text.slice(from, to)).join("|"),
				];
			}),
		[
			"I want a calm song in a lofi style",
			"I am looking for a bright pop song",
			"reggae in a minor key",
			"FM synth house at 9 AM",
			"A sad one drop, BPM 75, Am, short",
			"dark dub in G minor",
			"a pop song in A",
			"pop, key of a",
			"切ない曲、キーはam",
			"F#m のダンスホール",
		],
	);
	assert.deepEqual(keys, [
		["", "calm|lofi"],
		["", "bright|pop"],
		[" minor", "reggae|minor"],
		["", "house"],
		["A minor", "sad|one drop|BPM 75|Am|short"],
		["G minor", "dark|dub|G minor"],
		["A", "pop|in A"],
		["A", "pop|key of a"],
		["A minor", "切な|am"],
		["F# minor", "F#m|ダンスホール"],
	]);
});
it("names the chords of a progression in its key", async () => {
	const names = (key, mode, prog) => studio.run((a) => chordNames(a), { key, mode, prog });
	assert.deepEqual(await names(0, "major", "王道進行"), ["F", "G", "Em", "Am"]);
	assert.deepEqual(await names(9, "minor", "アンダルシア"), ["Am", "G", "F", "Em"]);
	// With sevenths, as they sound: C E G B is no C7.
	assert.deepEqual(await names(7, "major", "丸の内"), ["CM7", "Bm7", "Em7", "GM7"]);
	assert.deepEqual(await names(0, "major", "ツーファイブ"), ["Dm7", "G7", "CM7", "CM7"]);
});
it("counts the sounds of a line, its last vowels apart", async () => {
	assert.deepEqual(
		await studio.ev(
			"return [countMorae('きょうのよるは').n,countMorae('トーキョー').n,countMorae('ずっとlove you').n,countMorae('夜の海').guess,vowelEnding('とまらない'),vowelEnding('かえらない'),vowelEnding('つづくビート'),vowelEnding('ひかるきん')]",
		),
		[6, 4, 5, true, "ai", "ai", "io", "in"],
	);
});
/** Holds a pad at a sixteenth of 120 BPM while the clock goes on by `ticks`, in seconds; answers when its hits are due. */
const heldThrough = (ticks) =>
	studio.run(async (ticks) => {
		await commit({ bpm: 120 });
		const clock = { currentTime: 10 };
		audioCtx = clock;
		window.ensureAudio = () => {};
		window.releasePad = () => {};
		const hits = [];
		window.triggerPad = (_i, when) => hits.push([when, clock.currentTime]);
		setRepeatRate(1 / 4);
		strikePad(3);
		for (const tick of ticks) {
			clock.currentTime += tick;
			repeatHeldPads();
		}
		liftPad(3);
		const count = hits.length;
		clock.currentTime += 1;
		repeatHeldPads();
		return {
			due: hits.map(([when]) => when - 10),
			late: hits.filter(([when, at]) => when < at).length,
			after: hits.length - count,
		};
	}, ticks);
it("repeats a held pad exactly on its grid", async () => {
	const { due, late, after } = await heldThrough(Array(50).fill(0.02));
	due.forEach((when, i) => near(when, i * 0.125, 1e-9, `hit ${i}`));
	assert.equal(due.length, 9);
	assert.equal(late, 0);
	assert.equal(after, 0, "none after the finger");
});
it("keeps the grid of a repeated pad while the page stalls for a tenth of a second", async () => {
	const { due } = await heldThrough([0.02, 0.1, 0.02, 0.1, 0.1, 0.02, 0.1, 0.1, 0.1]);
	assert.equal(due.length, 7, "none is missed");
	due.forEach((when, i) => near(when, i * 0.125, 1e-9, `hit ${i}`));
});
it("leaves out what a longer stall missed instead of playing it late", async () => {
	const { due } = await heldThrough([0.02, 0.4, 0.02, 0.02, 0.02, 0.02, 0.02]);
	assert.deepEqual(
		due.map((when) => +(when / 0.125).toFixed(6)),
		[0, 1, 4, 5],
		"the second and third came too late",
	);
});
it("lets go of a pad held for repeating when its page or the window is left", async () => {
	const held = await studio.run(async () => {
		showPage("pads");
		await ensureSource(padAt(0).src);
		const key = (type) => document.body.dispatchEvent(new KeyboardEvent(type, { code: PAD_KEYS[0], bubbles: true }));
		setRepeatRate(1 / 4);
		key("keydown");
		const down = perform.held.size;
		showPage("daw");
		// The key comes up on a page that does not listen for it.
		key("keyup");
		const afterLeavingThePage = perform.held.size;
		showPage("pads");
		key("keydown");
		window.dispatchEvent(new Event("blur"));
		return [down, afterLeavingThePage, perform.held.size, padButtons[0].classList.contains("held")];
	});
	assert.deepEqual(held, [1, 0, 0, false]);
});
it("keeps the edge of a pad's sound in hand while the pad is struck to hear it, and lets go of it with the pointer", async () => {
	const [saved, hovering] = await studio.run(async () => {
		showPage("pads");
		await ensureSource(padAt(0).src);
		const wave = $("lWave");
		wave.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 40 });
		const pointer = (type, x) => wave.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: 5, pointerId: 1 }));
		const key = (type) => document.body.dispatchEvent(new KeyboardEvent(type, { code: PAD_KEYS[0], bubbles: true }));
		pointer("pointerdown", 2);
		pointer("pointermove", 20);
		key("keydown");
		key("keyup");
		pointer("pointerup", 20);
		const saved = padAt(0).start;
		pointer("pointermove", 60);
		return [saved, samplerState.cut?.start ?? null];
	});
	assert.equal(saved, 0.2);
	assert.equal(hovering, null, "no edge follows a pointer that only passes");
});
it("takes a whole recording into the pattern back with one undo", async () => {
	const [recorded, takenBack] = await studio.run(async () => {
		showPage("pads");
		for (const pad of [0, 1]) await ensureSource(padAt(pad).src);
		const inPattern = () => [0, 1].map((pad) => hasSteps(sequenceOf(pad)));
		$("sRec").click();
		while (!samplerState.q.length) await new Promise((resolve) => setTimeout(resolve, 5));
		playPad(0);
		playPad(1);
		$("sRec").click();
		stopSequence();
		const recorded = inPattern();
		await undoChange();
		return [recorded, inPattern()];
	});
	assert.deepEqual(recorded, [true, true]);
	assert.deepEqual(takenBack, [false, false]);
});
it("spreads a pad over all sixteen by pitch and by force", async () => {
	const struck = await studio.run(() => {
		const hits = [];
		window.ensureAudio = () => {};
		window.releasePad = () => {};
		window.triggerPad = (i, _when, force, change) => hits.push([i, force, change?.pitch]);
		samplerState.sel = 3;
		const strike = (kind, slot) => {
			setLevels(kind);
			strikePad(slot);
			liftPad(slot);
		};
		strike("pitch", 4);
		strike("pitch", 11);
		strike("force", 0);
		strike("force", 15);
		return hits;
	});
	assert.deepEqual(struck.slice(0, 2).map(([i, , pitch]) => [i, pitch]), [[3, 0], [3, 7]]); // biome-ignore format: a row
	near(struck[2][1], 0.18, 0.01, "the softest");
	near(struck[3][1], 1.4, 0.01, "the hardest");
});
it("strikes a pad from a controller as hard as it is hit", async () => {
	const struck = await studio.run(() => {
		const hits = [];
		window.ensureAudio = () => {};
		window.triggerPad = (i, _when, force) => hits.push([i, force]);
		showPage("pads");
		playedNote({ on: true, note: 38, velocity: 1, at: 0 });
		playedNote({ on: true, note: 40, velocity: 0.2, at: 0 });
		return hits;
	});
	assert.deepEqual(struck.map(([i]) => i), [2, 4]); // biome-ignore format: a row
	near(struck[0][1], 1.25, 0.03, "hard");
	near(struck[1][1], 0.35, 0.03, "soft");
});
it("arranges a dub that brings every track back, whatever the seed", async () => {
	const bad = await studio.run(async () => {
		unpackSong(BUILTIN_SONGS[0]);
		await new Promise((resolve) => setTimeout(resolve, 0));
		const bad = [];
		for (let seed = 1; seed < 60; seed++) {
			const moves = autoDub(tracks(), clips(), projectLength(), seed);
			const last = Object.fromEntries(moves.map(([, target, value]) => [target, value]));
			if (moves.length < 6) bad.push(`${seed}: few`);
			if (moves.some(([beat]) => beat < 0 || beat >= projectLength())) bad.push(`${seed}: outside the song`);
			for (const [target, value] of Object.entries(last))
				if ((target[0] === "g" && !value) || (/^[er]:|siren|big/.test(target) && value))
					bad.push(`${seed}: ${target}`);
		}
		return bad;
	});
	assert.deepEqual(bad, []);
});
it("lets a synth note ring for its release at the pitch written", async () => {
	const [seconds, hz] = await studio.run(() => {
		const note = synthSound("lead", 69, 0.5, 0, { re: 300, at: 20 });
		const middle = note.slice(SAMPLE_RATE * 0.2, SAMPLE_RATE * 0.3);
		return [note.length / SAMPLE_RATE, detectPitch(middle, SAMPLE_RATE, 70, 1000).hz];
	});
	near(seconds, 0.8, 0.01, "half a second and its release");
	near(hz, 440, 2, "hertz");
});
/** The first built-in song laid out in the DAW. */
const songInDaw = () =>
	studio.run(async () => {
		unpackSong(BUILTIN_SONGS[0]);
		while (clips().length < 9) await new Promise((resolve) => setTimeout(resolve, 10));
	});
/** The energy of a struck open hat over a second. */
const wholeHit = (shape, force) =>
	studio.run(
		async ([shape, force]) => {
			const context = new OfflineAudioContext(1, SAMPLE_RATE, SAMPLE_RATE);
			const pad = { src: { t: "hit", k: "open" }, ...shape };
			playBuffer(context, pad, await ensureSource(pad.src), 0, context.destination, force ?? STEP_FORCE.X);
			return (await context.startRendering()).getChannelData(0).reduce((sum, v) => sum + v * v, 0);
		},
		[shape, force],
	);
/** The energy of a struck open hat's first moment, on the left and on the right. */
const firstMoment = (shape) =>
	studio.run(async (shape) => {
		const context = new OfflineAudioContext(2, SAMPLE_RATE / 2, SAMPLE_RATE);
		const pad = { src: { t: "hit", k: "open" }, ...shape };
		playBuffer(context, pad, await ensureSource(pad.src), 0, context.destination);
		const heard = await context.startRendering();
		const energy = (x) => x.slice(0, 400).reduce((sum, v) => sum + v * v, 0);
		return [energy(heard.getChannelData(0)), energy(heard.getChannelData(1))];
	}, shape);
it("plays a pad shorter with less decay", async () => {
	between((await wholeHit({ dec: 0.2 }, 1)) / (await wholeHit({}, 1)), 0, 0.8, "its energy against a whole one");
});
it("strikes a pad harder on a hard step", async () => {
	between((await wholeHit({}, null)) / (await wholeHit({}, 1)), 1.7, 2.3, "its energy against a plain step");
});
it("forgets the pattern that was to come next when it is stopped, or another is chosen", async () => {
	const slots = await studio.run(async () => {
		showPage("pads");
		const press = (slot) => $("sSlots").children[slot].click();
		playSequence();
		press(1);
		press(0);
		const tookBack = samplerState.want;
		press(1);
		stopSequence();
		press(0);
		playSequence();
		const { slot, want } = samplerState;
		stopSequence();
		return { tookBack, slot, want };
	});
	assert.deepEqual(slots, { tookBack: null, slot: 0, want: null });
});
it("keeps a pad's start before its end on the fine dials too", async () => {
	const pad = await studio.run(async () => {
		showPage("pads");
		await commit({ "pad:0": { ...padAt(0), start: 0, end: 0.5 } });
		samplerState.sel = 0;
		openPadSettings();
		const dial = $("fine").querySelector('input[aria-label^="開始"]');
		dial.value = dial.max;
		dial.dispatchEvent(new Event("change"));
		return padAt(0);
	});
	near(pad.start, 0.49, 1e-9, "the start");
	assert.equal(pad.end, 0.5);
});
it("shows tonight's songs on a shelf of their own", async () => {
	await studio.run(() => {
		showPage("dj");
		notePlayedSong(BUILTIN_SONGS[0]);
		notePlayedSong(BUILTIN_SONGS[1]);
	});
	await studio.until("project[tonightKey()]?.songs?.length >= 2");
	await studio.run(() => {
		currentShelf = tonightKey();
		renderShelves();
		renderSongList();
	});
	assert.deepEqual(await studio.run(() => shownSongs.map((song) => song.name).sort()), ["Nagare", "Sumi"]);
});
it("starts a pad softly with an attack", async () => {
	const [plain] = await firstMoment({});
	const [soft] = await firstMoment({ atk: 100 });
	between(soft / plain, 0, 0.1, "the start's energy against a plain one");
});
it("lets a pad sound whose attack is longer than it lasts", async () => {
	const [plain, higher] = await studio.run(async () => {
		const built = { buffer: createBuffer([new Float32Array(SAMPLE_RATE * 0.3).fill(0.5)]) };
		const energy = async (pitch) => {
			const context = new OfflineAudioContext(1, SAMPLE_RATE / 2, SAMPLE_RATE);
			playBuffer(context, { src: { t: "hit" }, atk: 200, pitch }, built, 0, context.destination);
			return (await context.startRendering()).getChannelData(0).reduce((sum, v) => sum + v * v, 0);
		};
		return [await energy(0), await energy(12)];
	});
	between(higher / plain, 0.2, 0.6, "the energy an octave up, half as long");
});
it("pans a pad to one side", async () => {
	const [left, right] = await firstMoment({ pan: -1 });
	between(right / left, -1, 0.01, "what is still heard on the other side");
});
it("sends the headphones to the third and fourth outputs, or to one side of a splitter", async () => {
	const levels = await studio.run(async () => {
		const hear = async (mode, channels) => {
			const context = new OfflineAudioContext(channels, 4096, 44100);
			const tone = (value) => {
				const source = context.createConstantSource();
				source.offset.value = value;
				source.start();
				return source;
			};
			routeOutputs(context, tone(0.5), tone(0.25), { ...PHONES_DEFAULTS, cue: 2, mode }, channels);
			const heard = await context.startRendering();
			return Array.from({ length: channels }, (_, i) => +heard.getChannelData(i)[4000].toFixed(3));
		};
		return [await hear("pair", 4), await hear("split", 2), await hear("off", 2), await hear("pair", 2)];
	});
	assert.deepEqual(levels, [
		[0.5, 0.5, 0.25, 0.25],
		[0.5, 0.25],
		[0.5, 0.5],
		[0.5, 0.5],
	]);
});
it("follows a track's volume line in the mix", async () => {
	const [rising, full, falling] = await studio.run(async () => {
		const changes = { bpm: 120, mst: null };
		for (const key of Object.keys(project)) if (/^(trk|clip):/.test(key)) changes[key] = null;
		await commit(changes);
		await commit({
			"trk:t": {
				name: "音",
				vol: 0.8,
				ord: 1,
				auto: {
					vol: [
						[0, 0],
						[8, 1],
						[12, 1],
						[16, 0],
					],
				},
			},
			"clip:c": {
				trk: "t",
				at: 0,
				len: 16,
				off: 0,
				name: "n",
				src: { t: "notes", sound: "organ", bars: 4, notes: [[0, 64, 60]] },
			},
		});
		const x = (await mixdown({ raw: true })).getChannelData(0);
		const energy = (p) => {
			let sum = 0;
			for (let i = (p * secondsPerBeat() * SAMPLE_RATE) | 0, n = i + 6000; i < n; i++) sum += x[i] * x[i];
			return Math.sqrt(sum);
		};
		return [energy(2), energy(10), energy(15.5)];
	});
	assert.ok(Math.abs(rising / full - 0.27) < 0.09 && falling / full < 0.2, `${rising / full} ${falling / full}`);
});
it("plays a track at its own level again once its volume line is taken away", async () => {
	const [underTheLine, without] = await studio.run(async () => {
		await commit({ bpm: 120, "trk:t": { name: "音", vol: 0.8, ord: 1, auto: { vol: [[0, 0]] } } });
		const context = new OfflineAudioContext(2, SAMPLE_RATE, SAMPLE_RATE);
		const strip = createChannelStrip(context, tracks()[0], createDesk(context, context.destination, false));
		const tone = context.createOscillator();
		tone.connect(strip.in);
		tone.start();
		scheduleAutomation(() => strip, 0, 1, 0);
		await updateTrack({ id: "t" }, { auto: undefined });
		// What every change of the project does to the strips that play.
		strip.set(tracks()[0], tracks(), 0.5, 0.001);
		const heard = (await context.startRendering()).getChannelData(0);
		const level = (from, to) =>
			Math.sqrt(heard.slice(from * SAMPLE_RATE, to * SAMPLE_RATE).reduce((sum, x) => sum + x * x, 0));
		return [level(0.2, 0.4), level(0.7, 0.9)];
	});
	assert.ok(underTheLine < 0.001, `under a line at nothing: ${underTheLine}`);
	assert.ok(without > 1, `without the line: ${without}`);
});
it("closes a track's brightness along the line as it is drawn, evenly by octaves", async () => {
	const [half, open] = await studio.run(async () => {
		const line = [[0, 150], [8, 20000]]; // biome-ignore format: two points
		await commit({ bpm: 120, "trk:t": { name: "音", vol: 0.8, ord: 1, auto: { lp: line } } });
		const context = new OfflineAudioContext(2, SAMPLE_RATE * 4, SAMPLE_RATE);
		const strip = createChannelStrip(context, tracks()[0], createDesk(context, context.destination, false));
		const tone = context.createOscillator();
		tone.frequency.value = 5000;
		tone.connect(strip.in);
		tone.start();
		scheduleAutomation(() => strip, 0, 8, 0);
		const heard = (await context.startRendering()).getChannelData(0);
		const level = (at) =>
			Math.sqrt(heard.slice(at * SAMPLE_RATE, (at + 0.05) * SAMPLE_RATE).reduce((sum, x) => sum + x * x, 0));
		return [level(2) / level(3.9), automationAt(line, 4, true)];
	});
	// Half way along the line the filter stands at 1.7 kHz, as drawn, and lets little of 5 kHz through.
	near(open, Math.sqrt(150 * 20000), 1, "the middle of the line in Hz");
	assert.ok(half < 0.25, `5 kHz half way: ${half} of what it is at the end`);
});
it("draws a track's volume line with the pointer: a press adds a point, a drag moves it, two presses take it away", async () => {
	const lines = await studio.run(async (song) => {
		await commit({ ...song, bpm: 120 });
		showPage("daw");
		lanesCanvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 300 });
		Object.assign(daw, { zoom: 20, scroll: 0 });
		$("dAuto").value = "vol";
		$("dAuto").onchange({ target: $("dAuto") });
		const row = RULER_HEIGHT;
		const pointer = (type, beat, share, detail = 1) =>
			lanesCanvas.dispatchEvent(
				new PointerEvent(type, {
					clientX: beat * 20,
					clientY: row + 5 + (1 - share) * (trackRowHeight - 10),
					detail,
				}),
			);
		const line = () => (project["trk:t"].auto?.vol ?? []).map(([beat, value]) => [beat, +(value / 1.5).toFixed(2)]);
		pointer("pointerdown", 4, 0.5);
		pointer("pointerup", 4, 0.5);
		const added = line();
		pointer("pointerdown", 4, 0.5);
		pointer("pointermove", 8, 1);
		pointer("pointerup", 8, 1);
		const moved = line();
		pointer("pointerdown", 8, 1);
		pointer("pointerup", 8, 1);
		pointer("pointerdown", 8, 1, 2);
		pointer("pointerup", 8, 1, 2);
		return [added, moved, line(), project["trk:t"].auto ?? null];
	}, shortSong());
	assert.deepEqual(lines, [[[4, 0.5]], [[8, 1]], [], null]);
});
it("names the bar where the song stands, goes there at a press on the name, and takes the name away when it is emptied", async () => {
	const marks = await studio.run(async (song) => {
		await commit({ ...song, bpm: 120 });
		showPage("daw");
		const marks = () => (project.marks ?? []).map((mark) => [mark.at, mark.name]);
		/** Answers the question that is open, and waits for the marks to be other than they were. */
		const answer = async (text) => {
			const before = JSON.stringify(marks());
			$("sureF").value = text;
			$("sureY").click();
			while (JSON.stringify(marks()) === before) await new Promise((resolve) => setTimeout(resolve));
			return marks();
		};
		daw.pos = 9;
		$("dMark").click();
		const named = await answer("サビ");
		daw.pos = 0;
		pressArrangementMark({ b: 10, Y: RULER_HEIGHT - 2 }, { timeStamp: 0 });
		const wentTo = daw.pos;
		$("dMark").click();
		return [named, wentTo, await answer("  ")];
	}, shortSong());
	assert.deepEqual(marks, [[[8, "サビ"]], 8, []]);
});
it("takes the tempo from taps by the middle one of their gaps, an octave of tempo up or down into the range", async () => {
	const tempos = await studio.run(() => {
		const taps = (gaps) => {
			const times = [0];
			for (const gap of gaps) times.push(times.at(-1) + gap);
			return times;
		};
		return [
			tappedTempo(taps([500, 500, 500])),
			tappedTempo(taps([500, 510, 900, 490, 500])),
			tappedTempo(taps([1500, 1500, 1500])),
			tappedTempo(taps([200, 200, 200])),
		];
	});
	assert.deepEqual(tempos, [120, 120, 80, 150]);
});
it("fades a clip in and out", async () => {
	const [start, middle, end] = await studio.run(async () => {
		const changes = { bpm: 120, dubrec: null, master: null };
		for (const key of Object.keys(project)) if (/^(trk|clip):/.test(key)) changes[key] = null;
		await commit(changes);
		await commit({
			"trk:t": { name: "音", vol: 0.8, ord: 1 },
			"clip:c": {
				trk: "t",
				at: 0,
				len: 16,
				off: 0,
				name: "n",
				src: { t: "notes", sound: "organ", bars: 4, notes: [[0, 64, 60]] },
				fi: 4,
				fo: 4,
				g: -6,
			},
		});
		const x = (await mixdown({ raw: true })).getChannelData(0);
		const energy = (from, to) => {
			let sum = 0;
			for (let i = (from * secondsPerBeat() * SAMPLE_RATE) | 0; i < to * secondsPerBeat() * SAMPLE_RATE; i++)
				sum += x[i] * x[i];
			return Math.sqrt(sum / (to - from));
		};
		return [energy(0.2, 0.7), energy(7, 9), energy(15.3, 15.8)];
	});
	assert.ok(start < middle * 0.3 && end < middle * 0.3, `${start} ${middle} ${end}`);
});
it("lets a clip rise and fall whose fades are longer than the clip together", async () => {
	const shares = await studio.run(async () => {
		const heard = async (fades) => {
			await commit({
				bpm: 120,
				"trk:t": { name: "音", vol: 0.8, ord: 1 },
				"clip:c": {
					trk: "t",
					at: 0,
					len: 6,
					off: 0,
					name: "n",
					src: { t: "notes", sound: "organ", bars: 4, notes: [[0, 64, 60]] },
					...fades,
				},
			});
			const x = (await mixdown({ raw: true })).getChannelData(0);
			return [1, 3, 5].map((beat) => {
				const from = beat * secondsPerBeat() * SAMPLE_RATE;
				return Math.sqrt(x.slice(from - 1000, from + 1000).reduce((sum, v) => sum + v * v, 0));
			});
		};
		const whole = await heard({});
		return (await heard({ fi: 4, fo: 4 })).map((level, i) => level / whole[i]);
	});
	near(shares[0], 0.25, 0.05, "a beat into the fade in");
	near(shares[1], 0.75, 0.05, "where the two fades cross");
	near(shares[2], 0.25, 0.05, "a beat before the end");
});
it("keeps a loud mix under the ceiling that is set", async () => {
	await songInDaw();
	const top = await studio.run(async () => {
		await commit({ mst: { ...MASTER_DEFAULTS, on: 1, gain: 14, ceil: -3 } });
		const mix = await mixdown();
		return 20 * Math.log10(truePeak([mix.getChannelData(0), mix.getChannelData(1)]));
	});
	assert.ok(top <= -2.95 && top > -4, `${top} dB`);
});
it("prints the mix as the song sounds", async () => {
	await songInDaw();
	const correlation = await studio.run(async () => {
		const mix = await mixdown();
		const mixed = mix.getChannelData(0);
		const original = (await renderSong(BUILTIN_SONGS[0])).buffer.getChannelData(0);
		let ab = 0;
		let aa = 0;
		let bb = 0;
		for (let i = 40 * SAMPLE_RATE; i < 44 * SAMPLE_RATE; i++) {
			ab += mixed[i] * original[i];
			aa += mixed[i] ** 2;
			bb += original[i] ** 2;
		}
		return ab / Math.sqrt(aa * bb);
	});
	assert.ok(correlation > 0.9, `correlation ${correlation}`);
});

const A_MINOR = { key: 9, scale: "minor" };
it("puts only the notes of the key on the computer's keys", async () => {
	const midis = await studio.run(
		(place) =>
			["KeyZ", "KeyX", "KeyC", "KeyV", "KeyB", "KeyN", "KeyM", "Comma", "KeyA"].map(
				(code) => typedNotes(code, "scale", place, 48).midis[0],
			),
		A_MINOR,
	);
	assert.deepEqual(midis, [57, 59, 60, 62, 64, 65, 67, 69, 69]);
});
it("lays two manuals of a piano on the computer's keys", async () => {
	const midis = await studio.run(() =>
		["KeyZ", "KeyS", "KeyM", "KeyQ", "Digit2", "KeyP"].map((code) => typedNotes(code, "piano", null, 48).midis[0]),
	);
	assert.deepEqual(midis, [48, 49, 59, 60, 61, 76]);
});
it("names the chord that is held", async () => {
	const names = await studio.run(
		(held) => held.map((midis) => nameOfChord(midis)),
		[[57, 60, 64], [60, 64, 67, 70], [64, 67, 72], [62, 65, 69, 72], [59, 62, 65], [60, 65, 67], [60], [60, 61, 62]],
	);
	assert.deepEqual(names, ["Am", "C7", "C/E", "Dm7", "Bdim", "Csus4", "", ""]);
});
it("moves from chord to chord by the nearest notes", async () => {
	const chords = await studio.run((place) => [0, 3, 4].map((degree) => playedChord(degree, place, 3, 62)), A_MINOR);
	assert.deepEqual(chords, [
		[57, 60, 64],
		[57, 62, 65],
		[59, 64, 67],
	]);
});
it("runs an arpeggio up and down without sounding its ends twice", async () => {
	const rounds = await studio.run(() =>
		["up", "down", "updown", "played"].map((way) => arpeggioOf([64, 60, 67], way, 1)),
	);
	assert.deepEqual(rounds, [
		[60, 64, 67],
		[67, 64, 60],
		[60, 64, 67, 64],
		[64, 60, 67],
	]);
});
it("turns a song up only as far as its peaks allow", async () => {
	const [quiet, spiky] = await studio.run(() => [levelChange([-20, -9], -14), levelChange([-20, -3], -14)]);
	assert.deepEqual(quiet, { change: 6, short: 0 });
	assert.deepEqual(spiky, { change: 2, short: 4 });
});

it("turns a song of one channel down by what two loudspeakers add to it", async () => {
	const [mono, stereo] = await studio.run(async () => {
		await commit({ "loud:m": [-20, -20], "loud:s": [-20, -20], level: { on: 1, to: -14 } });
		const real = prepareSong;
		window.prepareSong = async (song) => ({ ...(await real(BUILTIN_SONGS[0])), buffer: song.sound });
		const channel = new Float32Array(SAMPLE_RATE);
		await deckA.load({ id: "m", name: "m", sound: createBuffer([channel]) });
		await deckB.load({ id: "s", name: "s", sound: createBuffer([channel, channel]) });
		const loaded = [deckA.gain, deckB.gain];
		applyLevel();
		window.prepareSong = real;
		return [loaded, [deckA.gain, deckB.gain]].flatMap((gains) => gains.map((gain) => 20 * Math.log10(gain)));
	}).then(([m, s, mAgain, sAgain]) => [[m, mAgain], [s, sAgain]]); // biome-ignore format: pairs
	for (const change of stereo) near(change, 6, 0.01, "in stereo");
	for (const change of mono) near(change, 6 - 3.01, 0.01, "in mono");
});
it("unrolls a looping clip into the notes of the song", async () => {
	const notes = await studio.run((clip) => notesInSong(clip, 0, 99).map((note) => [note.beat, note.midi]), {
		at: 8,
		len: 6,
		off: 1,
		src: {
			bars: 1,
			notes: [
				[0, 2, 60],
				[8, 2, 64],
			],
		},
	});
	assert.deepEqual(notes, [
		[9, 64],
		[11, 60],
		[13, 64],
	]);
});
it("lists the notes of other tracks on the open clip's steps", async () => {
	const steps = await studio.run(async () => {
		const src = (notes) => ({ t: "notes", sound: "bubble", bars: 1, notes });
		await commit({
			"clip:open": { trk: "a", at: 4, len: 4, off: 0, src: src([[0, 2, 60]]) },
			"clip:bass": { trk: "b", at: 0, len: 8, off: 0, src: src([[4, 2, 36]]) },
		});
		daw.sel = "open";
		return notesOfOthers(project["clip:open"], 0, 16);
	});
	assert.deepEqual(steps, [[4, 2, 36]]);
});

it("forgets that a field was emptied once it is filled again", async () => {
	const tags = await studio.run(() =>
		tagsWith(tagsWith({ album: "A" }, { artist: "", album: "" }), { artist: "Alton" }),
	);
	assert.deepEqual(tags, { album: "", artist: "Alton", gone: ["album"] });
});

/** A studio whose Music folder holds one song of six seconds; `read` answers its bytes, or fails as a disk does. */
const withSongInMusic = async (read) => {
	studio.close();
	const music = { list: async () => ({ dirs: [], files: [{ name: "tone.wav", size: 1, type: "audio/wav" }] }), read };
	studio = page({ state: { "dir:r": { path: "r", name: "r", ord: 1 } }, music });
	await studio.until('typeof booted!=="undefined"&&booted');
};
const toneWav = (level, seconds = 6) => {
	const samples = Int16Array.from({ length: 44100 * seconds }, (_, i) => Math.sin(i * 0.05) * level * 32767);
	const head = Buffer.alloc(44);
	head.write("RIFF");
	head.writeUInt32LE(36 + samples.byteLength, 4);
	head.write("WAVEfmt ", 8);
	head.writeUInt32LE(16, 16);
	head.writeUInt16LE(1, 20);
	head.writeUInt16LE(1, 22);
	head.writeUInt32LE(44100, 24);
	head.writeUInt32LE(88200, 28);
	head.writeUInt16LE(2, 32);
	head.writeUInt16LE(16, 34);
	head.write("data", 36);
	head.writeUInt32LE(samples.byteLength, 40);
	return new Blob([head, Buffer.from(samples.buffer)]);
};
it("measures a song whose first reading failed", async () => {
	let readings = 0;
	await withSongInMusic(async () => {
		if (++readings === 1) throw new Error("the disk was busy");
		return toneWav(0.5);
	});
	await studio.until("folderSongs[0]&&songLoudness(folderSongs[0])&&!studying");
	assert.equal(await studio.run(() => songStatus(folderSongs[0])), "");
});
it("analyses and measures a song once its folder can be read again, however long it was away", async () => {
	let readings = 0;
	await withSongInMusic(async () => {
		if (++readings <= 4) throw new Error("the folder is away");
		return toneWav(0.5);
	});
	await studio.until("folderSongs[0]&&songLoudness(folderSongs[0])&&!studying");
	assert.deepEqual(await studio.run(() => [songStatus(folderSongs[0]), !!analysisOf(folderSongs[0])]), ["", true]);
});
it("gives up on a file that never opens", async () => {
	let readings = 0;
	await withSongInMusic(async () => {
		readings++;
		return new Blob(["no sound"]);
	});
	await studio.until('songStatus(folderSongs[0])==="再生できません"');
	assert.equal(readings, 3);
});
it("measures a silent song once", async () => {
	let readings = 0;
	await withSongInMusic(async () => {
		readings++;
		return toneWav(0);
	});
	await studio.until("folderSongs[0]&&!studying&&analysisOf(folderSongs[0])");
	assert.deepEqual(await studio.run(() => unmeasuredSongs().map((song) => song.name)), []);
	assert.equal(readings, 1);
});
/** A linked folder with one song, the page not yet booted: `read` answers the song's bytes. */
const pageWithSong = (read, more = {}) => {
	studio.close();
	const music = { list: async () => ({ dirs: [], files: [{ name: "tone.wav", size: 1, type: "audio/wav" }] }), read };
	studio = page({ ...more, state: { "dir:r": { path: "r", name: "r", ord: 1 }, ...more.state }, music });
};
it("measures a song once while the project takes no change", async () => {
	let readings = 0;
	pageWithSong(async () => {
		readings++;
		return toneWav(0.5);
	});
	studio.w.pi.state.change = async () => {
		throw new Error("読むだけ");
	};
	await studio.until("typeof booted!=='undefined'&&booted&&folderSongs[0]&&!studying&&songLoudness(folderSongs[0])");
	assert.deepEqual(await studio.run(() => unmeasuredSongs().map((song) => song.name)), []);
	assert.equal(readings, 1);
});
it("keeps a measured loudness in this browser, not in the project", async () => {
	const files = new Map();
	pageWithSong(async () => toneWav(0.5), { files });
	await studio.until("typeof booted!=='undefined'&&booted&&folderSongs[0]&&!studying&&songLoudness(folderSongs[0])");
	const [measured, kept] = await studio.run(async () => {
		await saveFacts();
		return [songLoudness(folderSongs[0]), Object.keys(project).filter((key) => key.startsWith("loud:"))];
	});
	assert.deepEqual(kept, []);
	pageWithSong(
		async () => {
			throw new Error("read again");
		},
		{ files },
	);
	await studio.until("typeof booted!=='undefined'&&booted&&folderSongs[0]");
	assert.deepEqual(await studio.run(() => songLoudness(folderSongs[0])), measured);
});
it("knows the loudness a project of an earlier version kept", async () => {
	let readings = 0;
	const state = { "ana:tone.wav|1": { v: 6, bpm: 90, dur: 6 }, "loud:tone.wav|1": [-12.3, -1] };
	pageWithSong(
		async () => {
			readings++;
			return toneWav(0.5);
		},
		{ state },
	);
	await studio.until("typeof booted!=='undefined'&&booted&&folderSongs[0]");
	assert.deepEqual(await studio.run(() => [songLoudness(folderSongs[0]), unmeasuredSongs().length]), [[-12.3, -1], 0]);
	assert.equal(readings, 0);
});
it("lets go of the oldest nights' songs before they fill the project", async () => {
	studio.close();
	const night = {
		songs: Array.from({ length: 400 }, (_, i) => [1, `m:Reggae/Studio One/Hot Milk ${i}.mp3`, "Hot Milk", "Mittoo"]),
	};
	const state = Object.fromEntries(
		Array.from({ length: 30 }, (_, i) => [`set:2020-01-${String(i + 1).padStart(2, "0")}`, night]),
	);
	studio = page({ state });
	await studio.until('typeof booted!=="undefined"&&booted');
	const [nights, size, tonight] = await studio.run(() => {
		notePlayedSong(BUILTIN_SONGS[0]);
		const nights = Object.keys(project)
			.filter((key) => key.startsWith("set:"))
			.sort();
		const size = nights.reduce((sum, key) => sum + JSON.stringify(project[key]).length, 0);
		return [nights, size, project[tonightKey()].songs.length];
	});
	assert.ok(size <= 200_000, `${size} characters`);
	assert.equal(nights.at(-2), "set:2020-01-30", "the newest stay");
	assert.ok(!nights.includes("set:2020-01-01"), "the oldest go");
	assert.equal(tonight, 1);
});
it("keeps the songs to play next that this browser does not have", async () => {
	studio.close();
	studio = page({ state: { queue: ["file-of-another-browser", "nagare"] } });
	await studio.until('typeof booted!=="undefined"&&booted');
	const kept = await studio.run(() => {
		keepSongQueue();
		const opened = project.queue;
		toggleQueued(BUILTIN_SONGS[1]);
		keepSongQueue();
		return [opened, songQueue, project.queue];
	});
	const next = await studio.run(() => BUILTIN_SONGS[1].id);
	assert.deepEqual(kept, [
		["file-of-another-browser", "nagare"],
		["nagare", next],
		["file-of-another-browser", "nagare", next],
	]);
});
it("puts a queued song back in its place once its folder can be read", async () => {
	let listings = 0;
	studio.close();
	const music = {
		list: async () => {
			if (++listings === 1) throw new Error("the disk was not there");
			return { dirs: [], files: [{ name: "tone.wav", size: 1, type: "audio/wav" }] };
		},
		read: async () => toneWav(0.5),
	};
	const state = { "dir:r": { path: "r", name: "r", ord: 1 }, queue: ["nagare", "m:r/tone.wav"] };
	studio = page({ state, music });
	await studio.until('typeof booted!=="undefined"&&booted');
	const queues = await studio.run(async () => {
		const opened = [...songQueue];
		await readLinkedFolders();
		keepSongQueue();
		return [opened, songQueue, project.queue];
	});
	assert.deepEqual(queues, [["nagare"], ["nagare", "m:r/tone.wav"], ["nagare", "m:r/tone.wav"]]);
});
it("keeps the queue while a folder cannot be read for a moment, and passes its songs over", async () => {
	let isAway = false;
	studio.close();
	const music = {
		list: async () => {
			if (isAway) throw new Error("the disk is busy");
			return { dirs: [], files: [{ name: "tone.wav", size: 1, type: "audio/wav" }] };
		},
		read: async () => toneWav(0.5),
	};
	studio = page({ state: { "dir:r": { path: "r", name: "r", ord: 1 }, queue: ["m:r/tone.wav", "nagare"] }, music });
	await studio.until('typeof booted!=="undefined"&&booted');
	const readFolder = () =>
		studio.run(async () => {
			await readLinkedFolders();
			keepSongQueue();
			return [songQueue, project.queue];
		});
	isAway = true;
	assert.deepEqual(await readFolder(), [
		["m:r/tone.wav", "nagare"],
		["m:r/tone.wav", "nagare"],
	]);
	assert.equal(await studio.run(() => chooseNextSong().id), "nagare");
	isAway = false;
	assert.deepEqual(await readFolder(), [
		["m:r/tone.wav", "nagare"],
		["m:r/tone.wav", "nagare"],
	]);
});
/** Deck A plays, the auto DJ is on and looks for a song for deck B: three songs of a folder, read as `read` has it. */
const autoDjOverFolder = async (read, queue) => {
	studio.close();
	const files = [1, 2, 3].map((i) => ({ name: `tone${i}.wav`, size: i, type: "audio/wav" }));
	const music = { list: async () => ({ dirs: [], files }), read };
	studio = page({ state: { "dir:r": { path: "r", name: "r", ord: 1 } }, music });
	await studio.until('typeof booted!=="undefined"&&booted');
	await studio.until("folderSongs.length===3&&!studying&&folderSongs.every((song)=>analysisOf(song))", 120_000);
	await studio.run(async (queue) => {
		await deckA.load(BUILTIN_SONGS[0]);
		ensureAudio();
		setCrossfade(0);
		deckA.play();
		deckB.fresh = false;
		songQueue = queue;
		keepSongQueue();
	}, queue);
};
const queueNow = () =>
	studio.run(() => {
		keepSongQueue();
		return [songQueue, project.queue ?? [], autoDjOn];
	});
it("keeps a queued song that can't be read now in its place, and goes on with the next one", async () => {
	let isBroken = () => false;
	const read = async (path) => {
		if (isBroken(path)) throw new Error("the disk is busy");
		return toneWav(0.5);
	};
	await autoDjOverFolder(read, ["m:r/tone1.wav", "m:r/tone2.wav"]);
	isBroken = (path) => path.endsWith("tone1.wav");
	await studio.run(() => {
		TRY_LOADING_AGAIN_MS = 1e9;
		setAutoDj(true);
	});
	await studio.until('deckB.track?.id==="m:r/tone2.wav"&&!loadingNext');
	assert.deepEqual(await queueNow(), [["m:r/tone1.wav"], ["m:r/tone1.wav"], true]);
	// A song could be read: the one that could not is tried again at once.
	isBroken = () => false;
	await studio.run(() => {
		deckB.fresh = false;
	});
	await studio.until('deckB.track?.id==="m:r/tone1.wav"&&!loadingNext');
	assert.deepEqual(await queueNow(), [[], [], true]);
	await studio.run(() => deckA.pause());
});
it("waits with the queue whole while no song can be read, and goes on after a pause", async () => {
	let isAway = false;
	let failed = 0;
	const read = async () => {
		if (!isAway) return toneWav(0.5);
		failed++;
		throw new Error("the disk is away");
	};
	const queue = ["m:r/tone1.wav", "m:r/tone2.wav", "m:r/tone3.wav"];
	await autoDjOverFolder(read, queue);
	isAway = true;
	await studio.run(() => {
		// The page's clock, to be turned by hand.
		const real = performance.now.bind(performance);
		window.clockAhead = 0;
		performance.now = () => real() + clockAhead;
		setAutoDj(true);
	});
	while (failed < 3) await studio.wait(20);
	await studio.until("!loadingNext");
	assert.deepEqual(await queueNow(), [queue, queue, true]);
	isAway = false;
	await studio.run(() => {
		clockAhead = 21_000;
	});
	await studio.until('deckB.track?.id==="m:r/tone1.wav"&&!loadingNext');
	assert.deepEqual(await queueNow(), [queue.slice(1), queue.slice(1), true]);
	assert.equal(failed, 3, "each song was tried once before the pause");
	await studio.run(() => deckA.pause());
});
it("leaves a deck and the queue as they are when a person loads another song before the auto DJ's is ready", async () => {
	const kept = await studio.run(async () => {
		await deckA.load(BUILTIN_SONGS[0]);
		ensureAudio();
		setCrossfade(0);
		deckA.play();
		deckB.fresh = false;
		songQueue = [BUILTIN_SONGS[2].id];
		const prepare = prepareSong;
		let letGo;
		window.prepareSong = async (item) => {
			if (item === BUILTIN_SONGS[2]) await new Promise((resolve) => (letGo = resolve));
			return prepare(item);
		};
		autoDjOn = true;
		const tick = tickAutoDj();
		while (!letGo) await new Promise((resolve) => setTimeout(resolve));
		await loadDeck(deckB, BUILTIN_SONGS[1]);
		letGo();
		await tick;
		autoDjOn = false;
		deckA.pause();
		return [deckB.track.id, project["deck:B"], songQueue];
	});
	assert.deepEqual(kept, ["sumi", "sumi", ["hashi"]]);
});
it("moves a song's loudness along when its file's length changes", async () => {
	const moved = await studio.run(() => {
		keepLoudness("a.mp3|5", [-9, -0.5]);
		moveSongKeys("a.mp3|5", "a.mp3|26");
		return [loudnessFor("a.mp3|5") ?? null, loudnessFor("a.mp3|26")];
	});
	assert.deepEqual(moved, [null, [-9, -0.5]]);
});
it("moves the print a song is recognised by along when its file's length changes", async () => {
	await studio.run(async () => {
		await pi.files.put({ id: "fp:a.mp3|5", name: "fp:a.mp3|5", type: "", use: "print" }, new Blob(["print"]));
		moveSongKeys("a.mp3|5", "a.mp3|26");
	});
	await studio.until('pi.files.get("fp:a.mp3|26").then((print) => !!print)');
	await studio.until('pi.files.get("fp:a.mp3|5").then((print) => !print)');
	assert.deepEqual(
		[...studio.files.keys()].filter((id) => id.startsWith("fp:")),
		["fp:a.mp3|26"],
	);
});
it("says in the page's language why Pi's play button brings no sound before the page was pressed", async () => {
	const said = await studio.run(async () => {
		ensureAudio();
		const running = audioCtx;
		audioCtx = new Proxy(running, { get: (engine, name) => (name === "state" ? "suspended" : engine[name]) });
		const said = await PI_ACTIONS.toggle().catch((error) => error.message);
		audioCtx = running;
		return said;
	});
	assert.equal(said, "スタジオの画面を一度押すと、音を出せます。");
});
it("reads the project to an agent without what an old project kept of every song", async () => {
	const keys = await studio.run(async () => {
		await commit({ bpm: 99, "ana:a.mp3|5": { v: 6, bpm: 90 }, "loud:a.mp3|5": [-9, -0.5] }, false);
		return Object.keys(REMOTE_ACTIONS.project_read({}).project);
	});
	assert.deepEqual(keys, ["bpm"]);
});

const change = (set) =>
	studio.run((set) => REMOTE_ACTIONS.project_change({ set }).catch((error) => error.message), set);
it("lets an agent turn one dial of a built-in pad", async () => {
	await change({ "pad:3": { vol: 0.5 } });
	const { vol, src, name } = await studio.run(() => project["pad:3"]);
	assert.deepEqual([vol, src, name], [0.5, { t: "hit", k: "hat" }, await studio.run(() => DEFAULT_KIT[3].name)]);
});
it("refuses a value the page could not draw", async () => {
	assert.match(await change({ "clip:x": { at: 0 }, bpm: 99 }), /"clip:x" can't hold this value/);
	assert.equal(await studio.run(() => project.bpm), undefined, "all or none");
});
it("refuses a note, a script, a station or a playlist the page could not draw", async () => {
	for (const [key, value] of [
		["idea:x", {}],
		["idea:x", { text: 5 }],
		["mc", { lines: "hello" }],
		["mc", { quick: [5] }],
		["mc", { own: "memo" }],
		["mc", { songs: [] }],
		["mc", { name: 5 }],
		["fav", [null]],
		["fav", [{ name: "FM" }]],
		["list:x", { name: "金曜", ids: "a" }],
	])
		assert.match(await change({ [key]: value }), /can't hold this value/, `${key} ${JSON.stringify(value)}`);
});
it("refuses a master or a night's songs that would stop the home page or the song list", async () => {
	for (const [key, value] of [
		["mst", { on: 1, lufs: "-14" }],
		["set:2026-01-01", { songs: 5 }],
	])
		assert.match(await change({ [key]: value }), /can't hold this value/, `${key} ${JSON.stringify(value)}`);
	assert.deepEqual(await change({ mst: { on: 1, lufs: null }, "set:2026-01-01": {} }), { changed: 2 });
});
it("ticks the export on the home page only for a file of the song in work", async () => {
	const noted = await studio.run(async () => {
		await commit({ proj: { id: "P", name: "P" } }, false);
		const done = async (id, file) => {
			macState.mine = id;
			macState.now = { job: { id, kind: "export", status: "done", share: 1, file, words: "", lufs: -12, peak: -1 } };
			reportMacJob();
			macState.now = null;
			while (pendingSaves) await new Promise((resolve) => setTimeout(resolve, 5));
			return project.proj.file ?? null;
		};
		const afterMix = await done(1, "今夜のミックス.mp3");
		noteSongExport(2, songInWorkId());
		const afterSong = await done(2, "P.mp3");
		noteSongExport(3, songInWorkId());
		await commit({ proj: { id: "Q", name: "Q" } }, false);
		return [afterMix, afterSong, await done(3, "P 2.mp3")];
	});
	assert.deepEqual(noted, [null, "P.mp3", null]);
});
it("takes notes, shows, stations and playlists as people have kept them", async () => {
	const kept = {
		"idea:a": { text: "サビの案 #サビ", at: 1 },
		"idea:b": { text: "", at: 2, pin: 1, tags: ["hook"] },
		mc: { name: "夜の番組" },
		fav: [{ name: "FM", url: "https://fm.example/a", country: "", codec: "MP3", kbps: 128, tags: "" }],
		"list:a": { name: "金曜", ids: ["file1"], ord: 1 },
		"list:b": { name: "空" },
	};
	assert.deepEqual(await change(kept), { changed: 6 });
	const full = await studio.run(() => ({
		mc: { ...MC_DEFAULTS, quick: [], lines: ["お便り"], own: ["m1"], songs: { a: "紹介" } },
	}));
	assert.deepEqual(await change(full), { changed: 1 });
});
it("draws the notes, the radio and the finder around values that are broken", async () => {
	studio.close();
	studio = page({
		state: {
			"idea:x": {},
			"idea:y": { text: 5 },
			mc: { name: 5, style: 5, lines: "hello", quick: 5, own: "memo", songs: 5 },
			fav: [null, 5, { name: "FM", url: "https://fm.example/a" }],
		},
	});
	await studio.until('typeof booted!=="undefined"&&booted');
	const drawn = await studio.run(async () => {
		showPage("voice");
		showVoicePage("memo");
		const notes = $("idL").children.length;
		showPage("air");
		await new Promise((resolve) => requestAnimationFrame(resolve));
		openFinder();
		$("finQ").value = "fm";
		renderFinder();
		$("finder").close();
		return [
			notes,
			$("airR").textContent.includes("FM"),
			$("airNm").value,
			$("airK").children.length > 0,
			mcSettings().own,
		];
	});
	assert.deepEqual(drawn, [2, true, "101 ラジオ", true, []]);
});
/** Makes the project take no change, as it does from a Viewer or when it is full. */
const refuseChanges = () =>
	studio.run(() => {
		pi.state.change = async () => {
			throw new Error("読むだけ");
		};
	});
it("tells an agent that its change was not saved", async () => {
	await refuseChanges();
	assert.match(await change({ bpm: 99 }), /not saved/);
});
it("says nothing of a memo laid in the DAW, or of a copy with its tags, when that was not saved", async () => {
	const { said, saved } = await studio.run(async () => {
		const song = {
			id: "copy",
			name: "copy",
			file: new File([new Uint8Array(4000)], "copy.mp3", { type: "audio/mpeg" }),
		};
		localSongs.push(song);
		openSongDetails(song);
		$("sgTitle").value = "Another";
		pi.state.change = async () => {
			throw new Error("読むだけ");
		};
		const saved = [];
		pi.save = async (name) => saved.push(name);
		await $("sgOut").onclick();
		const said = [$("msg").textContent, await placeMemo({ id: "m", name: "memo", dur: 2 })];
		return { said, saved };
	});
	assert.match(said[0], /保存できません/);
	assert.equal(said[1], null);
	assert.deepEqual(saved, []);
});
it("asks before a recognized song takes the place of one that sounds", async () => {
	const asked = await studio.run(async () => {
		await deckB.load(BUILTIN_SONGS[0]);
		setCrossfade(1);
		deckB.play();
		showRecognitionMatch(BUILTIN_SONGS[1], 3);
		[...$("ytEarR").querySelectorAll("button")].find((button) => button.textContent === "デッキB").click();
		for (let i = 0; i < 200 && !$("sure").open; i++) await new Promise((resolve) => setTimeout(resolve, 5));
		const words = $("sure").open ? $("sureT").textContent : "";
		$("sureN").click();
		await new Promise((resolve) => setTimeout(resolve, 50));
		return [words, deckB.playing, deckB.track?.id === BUILTIN_SONGS[0].id];
	});
	assert.match(asked[0], /今鳴っています/);
	assert.deepEqual(asked.slice(1), [true, true]);
});
it("counts no step to undo for a change that was not saved", async () => {
	const steps = await studio.run(async () => {
		await commit({ bpm: 100 });
		await commit({ bpm: 110 });
		await undoChange();
		const { change } = pi.state;
		pi.state.change = async () => {
			throw new Error("読むだけ");
		};
		await commit({ bpm: 140 });
		pi.state.change = change;
		const left = [undoStack.length, redoStack.length];
		await redoChange();
		return [left, project.bpm];
	});
	assert.deepEqual(steps, [[1, 1], 110]);
});
it("draws the rest of a project whose pad has no sound", async () => {
	studio.close();
	studio = page({ state: { "pad:3": { vol: 0.5 }, cols: "x", "list:a": { name: "金曜", ids: [] } } });
	await studio.until('typeof booted!=="undefined"&&booted');
	assert.match(studio.$("shelf").textContent, /金曜/);
	assert.deepEqual(await studio.run(() => padAt(3).src), { t: "hit", k: "hat" });
});
it("knows every key that laying a song out in the DAW saves", async () => {
	const unknown = await studio.run(async () => {
		unpackSong(BUILTIN_SONGS[0]);
		while (clips().length < 9 || pendingSaves) await new Promise((resolve) => setTimeout(resolve, 10));
		return Object.entries(project)
			.filter(([key, value]) => !isFitFor(key, value))
			.map(([key]) => key);
	});
	assert.deepEqual(unknown, []);
});
const openFile = (text, name = "Theirs.json") =>
	studio.run(
		async ([text, name]) => {
			const opened = $("bFile").onchange({ target: { files: [new File([text], name)], value: "" } });
			while (!$("sure").open && !$("msg").textContent) await new Promise((resolve) => setTimeout(resolve, 5));
			if ($("sure").open) $("sureY").click();
			await opened;
		},
		[text, name],
	);
const projectFile = (project, version = 1) => JSON.stringify({ format: "hotmilk.dj", version, project });
it("opens a project file as another song, the present one saved", async () => {
	await studio.run(() =>
		commit({
			"trk:t": { name: "MINE", ord: 1 },
			"clip:c": { trk: "t", at: 0, len: 4, src: { t: "hit", k: "kick" } },
			mc: { name: "夜の番組" },
			proj: { id: "X", name: "Mine" },
		}),
	);
	await openFile(projectFile({ "trk:q": { name: "THEIRS", ord: 1 }, bpm: 99 }));
	const [name, tracksNow, show] = await studio.run(() => [
		project.proj.name,
		tracks().map((one) => one.name),
		project.mc,
	]);
	assert.deepEqual([name, tracksNow, show], ["Theirs", ["THEIRS"], { name: "夜の番組" }]);
	const mine = await studio.run(async () => (await pi.files.get("proj:X")).text());
	assert.match(mine, /MINE/);
});
it("leaves the show, the stars, the settings and the playlists alone when a project file is opened", async () => {
	const mine = {
		mc: { name: "夜の番組", lines: ["私の台本"] },
		a4: 432,
		fav: [{ name: "My FM", url: "https://a/1" }],
		"stat:a.mp3|5": { r: 5, n: 40 },
		cols: ["fav"],
		"list:p": { name: "私の", ids: ["x"], ord: 1 },
		"lyric:l": { title: "私の歌", body: "la" },
	};
	await studio.run((mine) => commit(mine), mine);
	// A file as 0.15 wrote it: with everything its person made, chose and played.
	const theirs = {
		"trk:q": { name: "THEIRS", ord: 1 },
		mc: { name: "Their show" },
		a4: 440,
		fav: [],
		"stat:a.mp3|5": { r: 1 },
		cols: ["bpm"],
		"list:p": { name: "theirs", ids: [], ord: 1 },
		"lyric:l": { title: "theirs", body: "" },
		"lyric:m": { title: "more", body: "" },
		"set:2025-01-01": { songs: [[1, "x", "Their night", ""]] },
	};
	await openFile(projectFile(theirs));
	const now = await studio.run(
		(keys) => Object.fromEntries(keys.map((key) => [key, project[key]])),
		Object.keys(mine),
	);
	assert.deepEqual(now, mine);
	assert.deepEqual(
		await studio.run(() => [tracks().map((one) => one.name), "lyric:m" in project, "set:2025-01-01" in project]),
		[["THEIRS"], true, false],
	);
});
it("brings the designs, looks and sheets of a project file that are not here, and the pattern songs its clips play", async () => {
	await openFile(
		projectFile({
			"clip:c": { trk: "t", at: 0, len: 4, src: { t: "part", track: "riddim", part: "bass" } },
			"pad:20": {
				name: "切り抜き",
				src: { t: "seq", bars: 1, pads: { 0: { src: { t: "slice", track: "loop", a: 0, b: 1 } } } },
			},
			"track:riddim": { name: "Riddim", bpm: 90 },
			"track:loop": { name: "Loop", bpm: 90 },
			"track:other": { name: "Other", bpm: 90 },
			"spk:s": { name: "箱" },
			"vlook:v": { name: "夜", at: 1, scene: 7, set: {} },
			"sheet:h": { name: "譜", abc: "X:1" },
		}),
	);
	assert.deepEqual(
		await studio.run(() =>
			Object.keys(project)
				.filter((key) => /^(track|spk|vlook|sheet):/.test(key))
				.sort(),
		),
		["sheet:h", "spk:s", "track:loop", "track:riddim", "vlook:v"],
	);
	assert.match(studio.$("msg").textContent, /スピーカーの設計 1、映像の見た目 1、楽譜 1、パターンの曲 2/);
});
it("brings back what was written, from a file of 0.15, where it is not here", async () => {
	await studio.run(() => commit({ "lyric:a": { title: "今の歌詞", body: "x", at: 2 } }));
	await openFile(
		projectFile({
			"clip:c": { trk: "t", at: 0, len: 4, src: { t: "hit", k: "kick" } },
			"lyric:a": { title: "古い歌詞", body: "y", at: 1 },
			"lyric:b": { title: "なくした歌詞", body: "z", at: 1 },
			"idea:i": { text: "雨", at: 1 },
			"list:l": { name: "金曜", ids: ["file1"] },
			"stat:a.mp3|1": { r: 5 },
		}),
	);
	const kept = await studio.run(() => [
		project["lyric:a"].title,
		project["lyric:b"]?.title,
		project["idea:i"]?.text,
		project["list:l"]?.name,
		project["stat:a.mp3|1"] ?? null,
	]);
	assert.deepEqual(kept, ["今の歌詞", "なくした歌詞", "雨", "金曜", null]);
	assert.match(studio.$("msg").textContent, /歌詞 1、メモ 1、プレイリスト 1.*番組、星、設定は入れていません/);
});
it("changes no design, look, sheet or pattern song that is here already when a project file has one of the same id", async () => {
	const mine = {
		"spk:s": { name: "私の箱" },
		"vlook:v": { name: "私の夜", at: 1, scene: 2, set: {} },
		"sheet:h": { name: "私の譜", abc: "X:1" },
		"track:riddim": { name: "My riddim", bpm: 80 },
	};
	await studio.run(async (mine) => {
		await commit(mine);
		// The new pattern song was announced: `openFile` waits for the next message.
		$("msg").textContent = "";
	}, mine);
	await openFile(
		projectFile({
			"clip:c": { trk: "t", at: 0, len: 4, src: { t: "part", track: "riddim", part: "bass" } },
			"spk:s": { name: "箱" },
			"vlook:v": { name: "夜", at: 9, scene: 7, set: {} },
			"sheet:h": { name: "譜", abc: "X:2" },
			"track:riddim": { name: "Riddim", bpm: 90 },
		}),
	);
	const now = await studio.run(
		(keys) => Object.fromEntries(keys.map((key) => [key, project[key]])),
		Object.keys(mine),
	);
	assert.deepEqual(now, mine);
	assert.equal(await studio.run(() => clips().length), 1);
	assert.doesNotMatch(studio.$("msg").textContent, /足しました/);
});
it("writes the song, what was made and the pattern songs it plays into a project file, and nothing of the person's records", async () => {
	await studio.run(() =>
		commit({
			"trk:t": { name: "T", ord: 1 },
			"clip:c": { trk: "t", at: 0, len: 4, src: { t: "part", track: "riddim", part: "bass" } },
			"track:riddim": { name: "Riddim", bpm: 90 },
			"track:other": { name: "Other", bpm: 90 },
			"spk:s": { name: "箱" },
			mc: { name: "夜の番組" },
			fav: [{ name: "My FM", url: "https://a/1" }],
			"stat:a.mp3|5": { r: 5 },
			"set:2025-01-01": { songs: [[1, "x", "My night", ""]] },
			"lyric:l": { title: "私の歌", body: "la" },
			a4: 432,
			proj: { id: "X", name: "Mine" },
		}),
	);
	await studio.run(() => $("bOut").onclick());
	const [, blob] = studio.saved.at(-1);
	const file = JSON.parse(await blob.text());
	assert.deepEqual([file.format, file.version], ["hotmilk.dj", 1]);
	assert.deepEqual(Object.keys(file.project).sort(), ["clip:c", "spk:s", "track:riddim", "trk:t"]);
});
it("leaves out of a project file what is broken in it", async () => {
	await openFile(projectFile({ "trk:q": { name: "THEIRS", ord: 1 }, "clip:c": { at: 0 }, evil: 1 }));
	assert.deepEqual(await studio.run(() => [tracks().length, clips().length, "evil" in project]), [1, 0, false]);
	assert.match(studio.$("msg").textContent, /壊れていた 1 件/);
});
it("refuses a project file of a later form", async () => {
	await openFile(projectFile({ bpm: 99 }, 2));
	assert.match(studio.$("msg").textContent, /新しい 101 Studio/);
	assert.equal(await studio.run(() => project.bpm), undefined);
});
it("leaves this studio's own things out of a project file", async () => {
	await studio.run(async () => {
		await commit({
			"clip:c": { trk: "t", at: 0, len: 4, src: { t: "hit", k: "kick" } },
			"memo:m": { name: "鼻歌", at: 1, dur: 1 },
			"dir:d": { path: "riddim", name: "riddim", ord: 1 },
			"cue:a.mp3|1": { hot: [1] },
			"fix:a.mp3|1": { bpm: 80 },
			"gearmap:KEYS": {},
			phones: { mode: "pair" },
			routing: { sends: {} },
			records: { on: true },
			mic: "UCX",
			lat: 210,
			voicelog: [[1, "long", 80, 3]],
		});
		await $("bOut").onclick();
	});
	const [, file] = studio.saved.at(-1);
	assert.deepEqual(Object.keys(JSON.parse(await file.text()).project), ["clip:c"]);
});
/** Saves a song P, opens another, changes P's entry in the list as `another` page would, and opens P: the question, and the song then. */
const openSavedAfter = (another) =>
	studio.run(async (another) => {
		await commit({
			"clip:c": { trk: "t", at: 0, len: 4, src: { t: "hit", k: "kick" } },
			proj: { id: "P", name: "P" },
		});
		await saveProject();
		await swapProject({ proj: { id: "Q", name: "Q" } });
		await pi.state.change(new Function("draft", another));
		const opening = openProject(savedProjects().find((one) => one.id === "P"));
		while (project.proj.id !== "P" && !$("sure").open) await new Promise((resolve) => setTimeout(resolve, 5));
		const asked = $("sure").open ? $("sureT").textContent : "";
		if (asked) $("sureN").click();
		await opening;
		return [asked, project.proj.id];
	}, another);
for (const [what, begun] of [
	["tracks", { "trk:1": { name: "ドラム", ord: 0, vol: 0.5 }, bpm: 142 }],
	["sections", { marks: [[0, "イントロ"]] }],
])
	it(`saves a song that has ${what} and no clip yet before another is opened`, async () => {
		const kept = await studio.run(async (begun) => {
			await commit({
				proj: { id: "Q", name: "Q" },
				"clip:c": { trk: "t", at: 0, len: 4, src: { t: "hit", k: "kick" } },
			});
			await saveProject();
			await swapProject({ ...begun, proj: { id: "P", name: "準備中" } });
			await openProject(savedProjects().find((one) => one.id === "Q"));
			return [
				project.proj.id,
				!!project["proj:P"],
				JSON.parse((await (await pi.files.get("proj:P"))?.text()) ?? "null"),
			];
		}, begun);
		assert.deepEqual(kept, ["Q", true, begun]);
	});
/** What is asked before a saved song is deleted, answered with no; whether the song is still in the list then. */
const askedBeforeDeleting = async (files) => {
	studio.close();
	const versions = [1, 2].map((at) => ({ id: "v" + at, at, name: "", bpm: 100, tracks: 1, clips: 1 }));
	studio = page({ state: { "proj:X": { name: "夜の曲", at: 5 }, "ver:X": versions }, files });
	await studio.until('typeof booted!=="undefined"&&booted');
	return studio.run(async () => {
		const deleting = deleteProject(savedProjects()[0]);
		while (!$("sure").open) await new Promise((resolve) => setTimeout(resolve, 5));
		const asked = $("sureT").textContent;
		$("sureN").click();
		await deleting;
		return [asked, savedProjects().length];
	});
};
it("says that a saved song is in another browser, and how many versions go, before it is deleted", async () => {
	const [asked, left] = await askedBeforeDeleting(new Map());
	assert.match(
		asked,
		/「夜の曲」を削除しますか？.*残した版 2 個も消えます。.*この端末にはありません。.*開けなくなります/,
	);
	assert.equal(left, 1);
});
it("says nothing of another browser before a saved song of this one is deleted", async () => {
	const blob = new Blob(["{}"]);
	const files = new Map([["proj:X", { id: "proj:X", name: "夜の曲", type: "", use: "project", added: 1, blob }]]);
	assert.doesNotMatch((await askedBeforeDeleting(files))[0], /この端末にはありません/);
});
it("asks before it opens the older copy of a song that another browser saved again", async () => {
	// The list tells of the other browser's save; the file in this browser is as it was.
	const [asked, song] = await openSavedAfter(
		'draft["proj:P"] = { ...draft["proj:P"], at: Date.now(), mark: "theirs" }',
	);
	assert.match(asked, /古い写し/);
	assert.equal(song, "Q");
});
it("opens a song as it was saved here without a question", async () => {
	assert.deepEqual(await openSavedAfter(""), ["", "P"]);
});
it("opens a song that an earlier version saved without a question", async () => {
	assert.deepEqual(await openSavedAfter('delete draft["proj:P"].mark'), ["", "P"]);
});
it("keeps no version of a song that was only opened after another", async () => {
	const due = await studio.run(async () => {
		const song = (kind) => ({ "clip:c": { trk: "t", at: 0, len: 4, src: { t: "hit", k: kind } } });
		await commit(song("kick"));
		versionDue();
		versionState.at = Date.now() - VERSION_EVERY;
		await swapProject(song("snare"));
		return versionDue(Date.now() + VERSION_EVERY);
	});
	assert.equal(due, false);
});
it("says once that no version could be kept by itself, and again only after one was kept", async () => {
	const said = await studio.run(async () => {
		const said = [];
		watchVersionsFromHere();
		const due = async () => {
			await commit({ bpm: 90 + said.length, "clip:c": { trk: "t", at: 0, len: 4, src: { t: "hit", k: "kick" } } });
			versionState.at = Date.now() - VERSION_EVERY;
			$("msg").textContent = "";
			await keepDueVersion();
			said.push($("msg").textContent);
		};
		const { put } = pi.files;
		pi.files.put = async () => {
			throw new Error("満杯");
		};
		await due();
		await due();
		pi.files.put = put;
		await due();
		return [...said, songVersions().length];
	});
	assert.deepEqual(said, ["前の版を自動で残せませんでした。満杯", "", "", 1]);
});
it("keeps no version of a song that another page changed", async () => {
	const due = await studio.run(async () => {
		await commit({ "clip:c": { trk: "t", at: 0, len: 4, src: { t: "hit", k: "kick" } } });
		watchVersionsFromHere();
		// As a change of another page arrives: the project is another, and this page has done nothing.
		await pi.state.change((draft) => {
			draft["clip:c"].at = 8;
		});
		const afterTheirs = versionDue(Date.now() + VERSION_EVERY);
		await commit({ bpm: 99 });
		return [afterTheirs, versionDue(Date.now() + VERSION_EVERY)];
	});
	assert.deepEqual(due, [false, true]);
});
it("does not open the talkback that was let go before the microphone was open", async () => {
	const talking = await studio.run(async () => {
		let open;
		pi.mic = () => new Promise((resolve) => (open = resolve));
		const asked = talk(true);
		await talk(false);
		open();
		await asked;
		return [routing.talking, routing.dim];
	});
	assert.deepEqual(talking, [false, false]);
});
it("gives the speakers their level back after a talkback pressed again before the microphone was open", async () => {
	const levels = await studio.run(async () => {
		let open;
		pi.mic = () => new Promise((resolve) => (open = resolve));
		const first = talk(true);
		await talk(false);
		const again = talk(true);
		open();
		await Promise.all([first, again]);
		const held = [routing.talking, routing.dim];
		await talk(false);
		return [held, [routing.talking, routing.dim]];
	});
	assert.deepEqual(levels, [
		[true, true],
		[false, false],
	]);
});
it("closes the microphone that was let go before it was open", async () => {
	const live = await studio.run(async () => {
		// As a microphone is: closing does nothing to one that is still opening.
		let live = false;
		let open;
		const opened = new Promise((resolve) => (open = resolve));
		pi.mic = async (on) => {
			if (on) await opened;
			live = on;
			return on ? { device: "", channels: 1 } : null;
		};
		const hear = () => {};
		const asked = openMic(hear);
		closeMic(hear);
		open();
		await asked;
		await microphone.settled;
		return live;
	});
	assert.equal(live, false);
});

/** How loud a rendered sound is between two times, as an RMS. */
const loudness = (samples, from, to) =>
	Math.sqrt(samples.slice(from * 44100, to * 44100).reduce((sum, x) => sum + x * x, 0) / ((to - from) * 44100));
it("goes on evenly where a clip with fades was cut", async () => {
	const [before, after] = await studio.run(async () => {
		await commit({
			bpm: 120,
			"trk:t": { name: "t", ord: 1, vol: 0.8 },
			"clip:c": {
				trk: "t",
				at: 0,
				len: 4,
				off: 0,
				fi: 1,
				fo: 1,
				name: "n",
				src: { t: "notes", sound: "organ", bars: 1, notes: [[0, 16, 60]] },
			},
		});
		const heard = async () => Array.from((await mixdown({ raw: true })).getChannelData(0).slice(0, 88200));
		const before = await heard();
		Object.assign(daw, { sel: "c", pos: 2 });
		editClip("split");
		return [before, await heard()];
	});
	near(loudness(after, 0.95, 1.05) / loudness(before, 0.95, 1.05), 1, 0.05, "at the cut");
	near(loudness(after, 0, 0.1) / loudness(before, 0, 0.1), 1, 0.05, "the fade in stays");
});
it("cuts an open hat with the closed one in a pattern of the DAW", async () => {
	const [choked, free] = await studio.run(async () => {
		const pattern = async (choke) => {
			const pad = (k) => ({ src: { t: "hit", k }, vol: 1, pitch: 0, start: 0, end: 1, mode: "one", choke });
			const rest = ".".repeat(15);
			const src = {
				t: "seq",
				bars: 1,
				swing: 0,
				pads: { 0: pad("horn"), 1: pad("hat") },
				steps: { 0: `x${rest}`, 1: "..x............." },
			};
			return Array.from((await ensureSource(src)).buffer.getChannelData(0));
		};
		await commit({ bpm: 120 });
		return [await pattern(1), await pattern(undefined)];
	});
	assert.ok(loudness(free, 0.4, 0.7) > 0.05, "the horn is long");
	assert.ok(loudness(choked, 0.4, 0.7) < loudness(free, 0.4, 0.7) / 20);
});
it("keeps a sound stopped that was cut, however many hits follow", async () => {
	const heard = await studio.run(async () => {
		audioFiles.set("held", createBuffer([new Float32Array(SAMPLE_RATE * 2).fill(0.5)]));
		audioFiles.set("silent", createBuffer([new Float32Array(2000)]));
		const pad = (id) => ({ src: { t: "file", id }, vol: 1, choke: 1 });
		const rest = ".".repeat(9);
		const src = { t: "seq", bars: 1, pads: { 0: pad("silent"), 1: pad("held") }, steps: { 0: `..x.x.x${rest}`, 1: `x......${rest}` } }; // biome-ignore format: a pattern
		await commit({ bpm: 120 });
		return Array.from((await ensureSource(src)).buffer.getChannelData(0));
	});
	assert.ok(loudness(heard, 0, 0.2) > 0.1, "it sounds until the first hit");
	assert.equal(loudness(heard, 0.27, 1.9), 0, "and not again at the second and the third");
});
it("sounds both hits of a doubled step that an open sound of its group shares, and cuts that with the second", async () => {
	const heard = await studio.run(async () => {
		audioFiles.set("tick", createBuffer([new Float32Array(SAMPLE_RATE * 0.02).fill(0.5)]));
		audioFiles.set("held", createBuffer([new Float32Array(SAMPLE_RATE * 2).fill(0.25)]));
		const pad = (id) => ({ src: { t: "file", id }, vol: 1, choke: 1 });
		const rest = ".".repeat(11);
		const src = { t: "seq", bars: 1, pads: { 3: pad("tick"), 4: pad("held") }, steps: { 3: `....2${rest}`, 4: `....x${rest}` } }; // biome-ignore format: a pattern
		await commit({ bpm: 120 });
		return Array.from((await ensureSource(src)).buffer.getChannelData(0));
	});
	// The step is at 0.5 s, its second hit a thirty-second note later, at 0.72 of the force.
	near(loudness(heard, 0.53, 0.555), 0.25 * 1.3, 0.02, "the open sound between the two hits");
	near(loudness(heard, 0.565, 0.58), 0.5 * 1.3 * 0.72, 0.03, "the second hit, alone");
	assert.equal(loudness(heard, 0.62, 1.9), 0, "nothing after it");
});
/** Clicks 0.6 s apart, the loud ones two beats after the first: a song whose bar starts there. */
const clicksFromThird = `
	const clicksFromThird = (wander) => {
		const beats = Float32Array.from({ length: 20 }, (_, i) => 0.3 + i * 0.6 + wander * Math.sin(i));
		const samples = new Float32Array(SAMPLE_RATE * 12.4);
		beats.forEach((beat, i) => {
			for (let k = 0; k < 400; k++)
				samples[Math.round(beat * SAMPLE_RATE) + k] = (i % 4 === 2 ? 0.9 : 0.2) * Math.sin(k) * Math.exp(-k / 80);
		});
		return { beats, buffer: createBuffer([samples]) };
	};
	/** How far the first loud click lies from the start of a bar of the project, in seconds. */
	const awayFromBar = (buffer) => {
		const time = buffer.getChannelData(0).findIndex((v) => Math.abs(v) > 0.45) / SAMPLE_RATE;
		const bar = 4 * secondsPerBeat();
		return Math.abs(mod(time + bar / 2, bar) - bar / 2);
	};`;
it("lays a wandering song on the bars set by hand, and another file on those heard", async () => {
	const [byHand, heard] = await studio.ev(`${clicksFromThird}
		await commit({ bpm: 100 });
		const { beats, buffer } = clicksFromThird(0.01);
		const song = { id: "s", name: "s", file: { name: "s.mp3", size: 1 } };
		localSongs.push(song);
		songCache.set(song, { buffer, beats, bpm: 100, off: beats[0], grid: 4, sure: true, down: beats[2] });
		const own = await ensureSource({ t: "file", id: "s", warp: 1 });
		audioFiles.set("other", buffer);
		const real = runInWorker;
		window.runInWorker = async (job) =>
			job.kind === "file"
				? { tempo: { bpm: 100, off: beats[0], beats, sure: true }, bar: { sure: 2, down: 2 } }
				: real(job);
		const other = await ensureSource({ t: "file", id: "other", warp: 1 });
		window.runInWorker = real;
		return [awayFromBar(own.buffer), awayFromBar(other.buffer)];`);
	near(byHand, 0, 0.02, "the bar set by hand");
	near(heard, 0, 0.02, "the bar that was heard");
});
it("lays a song in the DAW anew once its beats were corrected", async () => {
	const [before, after] = await studio.ev(`${clicksFromThird}
		await commit({ bpm: 100 });
		const { beats, buffer } = clicksFromThird(0);
		const song = { id: "s", name: "s", file: { name: "s.mp3", size: 1 } };
		localSongs.push(song);
		songCache.set(song, { buffer, beats: null, bpm: 100, off: beats[0], grid: 1, sure: true });
		const src = { t: "file", id: "s", warp: 1 };
		const before = awayFromBar((await ensureSource(src)).buffer);
		Object.assign(deckA, { track: song, buffer, beats: null, bpm: 100, off: beats[0], grid: 1 });
		await saveGrid(deckA, 100, beats[2], 4);
		return [before, awayFromBar((await ensureSource(src)).buffer)];`);
	near(before, 1.2, 0.02, "the loud beat, half a bar aside");
	near(after, 0, 0.02, "on the bar");
});
it("stretches loops to the tempo in the worker, not where the decks are played", async () => {
	const [kinds, seconds] = await studio.run(async () => {
		await commit({ bpm: 100 });
		audioFiles.set("loop", createBuffer([new Float32Array(SAMPLE_RATE)]));
		await prepareSong(BUILTIN_SONGS[0]);
		const kinds = [];
		const real = runInWorker;
		window.runInWorker = (job) => {
			kinds.push(job.kind);
			return real(job);
		};
		const file = await ensureSource({ t: "file", id: "loop", beats: 2 });
		const slice = await ensureSource({ t: "slice", track: BUILTIN_SONGS[0].id, a: 1, b: 2, beats: 2 });
		window.runInWorker = real;
		return [kinds, [file.buffer.duration, file.loop, slice.buffer.duration, slice.loop]];
	});
	assert.deepEqual(kinds, ["stretch", "stretch"]);
	for (const each of seconds) near(each, 1.2, 0.001, "two beats");
});
it("makes the sound of a clip's notes in the worker, and on the page where there is none", async () => {
	const [kinds, inWorker, onPage] = await studio.run(async () => {
		await commit({ bpm: 120, a4: 432 });
		const src = (bars) => ({ t: "notes", sound: "lead", bars, notes: [[0, 4, 69, 100]] });
		const kinds = [];
		const real = runInWorker;
		window.runInWorker = (job) => {
			kinds.push(job.kind);
			return real(job);
		};
		const made = await ensureSource(src(1));
		window.runInWorker = real;
		// A browser that starts no worker.
		workerLanes.fill(false);
		const here = await ensureSource(src(2));
		const heard = (built) => [
			built.loop,
			detectPitch(built.buffer.getChannelData(0).slice(2000, 6000), SAMPLE_RATE, 70, 1000).hz,
		];
		return [kinds, heard(made), heard(here)];
	});
	assert.deepEqual(kinds, ["notes"]);
	near(inWorker[0], 2, 1e-9, "a bar in seconds");
	near(onPage[0], 4, 1e-9, "two bars in seconds");
	// The A of the project, which the worker is told.
	near(inWorker[1], 432, 2, "hertz in the worker");
	near(onPage[1], 432, 2, "hertz on the page");
});
it("plays on from where the song is once a note drawn while it plays has its sound", async () => {
	const [drawnAt, goesOnFrom] = await studio.run(async (song) => {
		await commit({ ...song, bpm: 120 });
		showPage("daw");
		testClock.held = performance.now();
		await playDaw(0);
		testClock.held += 1000;
		// The new sound takes half a second to make, which is a beat of the song.
		const real = runInWorker;
		window.runInWorker = async (job) => {
			const made = await real(job);
			testClock.held += 500;
			return made;
		};
		const drawnAt = dawPosition();
		const clip = project["clip:c"];
		await commit({ "clip:c": { ...clip, src: { ...clip.src, notes: [...clip.src.notes, [2, 2, 76]] } } });
		const pass = daw.passes[0];
		while (daw.passes[0] === pass) await new Promise((resolve) => setTimeout(resolve, 5));
		const goesOnFrom = daw.passes[0].from;
		stopDaw();
		return [drawnAt, goesOnFrom];
	}, shortSong());
	near(goesOnFrom - drawnAt, 1, 0.05, "beats gone by meanwhile");
});
it("tunes a voice anew when the pitch of A changes", async () => {
	const keys = await studio.run(async () => {
		const src = { t: "file", id: "x", tn: { amt: 1 } };
		const before = sourceKey(src);
		await commit({ a4: 432 });
		return [before, sourceKey(src)];
	});
	assert.notEqual(keys[0], keys[1]);
});
it("keeps what was done to a clip while its tempo was fitted", async () => {
	const clip = await studio.run(async () => {
		await commit({
			"trk:t": { name: "t", ord: 1 },
			"clip:c": { trk: "t", at: 0, len: 4, off: 0, name: "n", src: { t: "slice", track: "nagare", a: 0, b: 2 } },
		});
		showPage("daw");
		daw.sel = "c";
		$("cFit").value = "4";
		const fitted = $("cFit").onchange({ target: $("cFit") });
		await commit({ "clip:c": { ...project["clip:c"], at: 8, g: -6 } });
		await fitted;
		return project["clip:c"];
	});
	assert.deepEqual([clip.at, clip.g, clip.src.beats], [8, -6, 4]);
});
it("keeps what was done to a clip while it was dragged along the timeline", async () => {
	const clip = await studio.run(async () => {
		await commit({
			"trk:t": { name: "t", ord: 1 },
			"clip:c": { trk: "t", at: 0, len: 4, off: 0, name: "n", src: { t: "hit", k: "kick" } },
		});
		showPage("daw");
		const pointer = (type, beat) =>
			lanesCanvas.dispatchEvent(
				new PointerEvent(type, {
					clientX: (beat - daw.scroll) * daw.zoom,
					clientY: RULER_HEIGHT + trackRowHeight / 2,
				}),
			);
		pointer("pointerdown", 2);
		pointer("pointermove", 6);
		await commit({ "clip:c": { ...project["clip:c"], g: -6 } });
		pointer("pointerup", 6);
		while (pendingSaves) await new Promise((resolve) => setTimeout(resolve, 10));
		return project["clip:c"];
	});
	assert.deepEqual([clip.at, clip.g], [4, -6]);
});
it("puts notes that follow fast into one clip", async () => {
	const counted = await studio.run(async () => {
		await Promise.all([enterNotes([[60, 100]]), enterNotes([[62, 100]])]);
		return [tracks().length, clips().map((clip) => clip.src.notes.map((note) => note[2]).sort())];
	});
	assert.deepEqual(counted, [1, [[60, 62]]]);
});
it("takes a swing back that was set after notes were found to be in line already", async () => {
	const notes = await studio.run(async () => {
		const played = [
			[0, 1, 60, 100],
			[1, 1, 62, 100],
			[3, 1, 64, 100],
		];
		await commit({
			"trk:t": { name: "t", ord: 1 },
			"clip:c": {
				trk: "t",
				at: 0,
				len: 4,
				off: 0,
				name: "n",
				src: { t: "notes", sound: "lead", bars: 1, notes: played },
			},
		});
		showPage("daw");
		daw.sel = "c";
		openNoteFeelPanel();
		[...$("fine").querySelectorAll("button")].find((button) => button.textContent === "そろえる").click();
		const swing = $("fine").querySelector('[aria-label="スイング"]');
		swing.value = 50;
		swing.onchange();
		const swung = project["clip:c"].src.notes.map((note) => note[0]);
		await undoChange();
		return [swung, project["clip:c"]?.src.notes.map((note) => note[0])];
	});
	assert.deepEqual(notes, [
		[0, 1.5, 3.5],
		[0, 1, 3],
	]);
});
it("aligns the notes as they are now, with those drawn while the panel was open", async () => {
	const starts = await studio.run(async () => {
		await commit({
			"trk:t": { name: "t", ord: 1 },
			"clip:c": {
				trk: "t",
				at: 0,
				len: 4,
				off: 0,
				name: "n",
				src: { t: "notes", sound: "lead", bars: 1, notes: [[0.3, 2, 60, 100]] },
			},
		});
		showPage("daw");
		daw.sel = "c";
		openNoteFeelPanel();
		const press = (name) => [...$("fine").querySelectorAll("button")].find((one) => one.textContent === name).click();
		const draw = (...notes) => updateNoteClip({ notes: [...project["clip:c"].src.notes, ...notes] });
		const startsNow = () => project["clip:c"].src.notes.map((note) => note[0]);
		await draw([4.2, 2, 64, 100]);
		press("そろえる");
		const drawnBeforeTheFirstAlign = startsNow();
		press("もとの演奏に戻す");
		const back = startsNow();
		await draw([8.1, 1, 67, 100]);
		press("そろえる");
		return [drawnBeforeTheFirstAlign, back, startsNow()];
	});
	assert.deepEqual(starts, [
		[0, 4],
		[0.3, 4.2],
		[0, 4, 8],
	]);
});
/** A song of one bar of notes, short enough to be mixed down several times. */
const shortSong = (vol = 0.8) => ({
	bpm: 200,
	"trk:t": { name: "t", ord: 1, vol },
	"clip:c": {
		trk: "t",
		at: 0,
		len: 16,
		off: 0,
		name: "n",
		src: {
			t: "notes",
			sound: "lead",
			bars: 1,
			notes: [
				[0, 4, 60],
				[4, 4, 64],
				[8, 4, 67],
				[12, 4, 72],
			],
		},
	},
});
it("takes a mastering back that began from the settings of the one before", async () => {
	const [before, after] = await studio.run(async (song) => {
		await commit(song);
		await autoMaster(-14);
		await commit({ mst: { ...project.mst, gain: 0 } }, false);
		const before = project.mst;
		await autoMaster(-14);
		await undoChange();
		return [before, project.mst];
	}, shortSong());
	assert.deepEqual(after, before);
});
it("shows on the dub desk's faders the volume a track has now", async () => {
	const shown = await studio.run(async (song) => {
		await commit(song);
		showPage("daw");
		const fader = () => $("dDub").querySelector('input[aria-label="t 音量"]');
		const onTheDubDesk = () => {
			daw.view = "dub";
			renderDaw();
			return +fader().value;
		};
		const first = onTheDubDesk();
		daw.view = "mix";
		renderDaw();
		await updateTrack({ id: "t" }, { vol: 0.3 });
		const changedInTheMix = onTheDubDesk();
		await undoChange();
		return [first, changedInTheMix, +fader().value];
	}, shortSong());
	assert.deepEqual(shown, [0.8, 0.3, 0.8]);
});
it("makes the list of clips once for a project, and anew when the project changes", async () => {
	const lists = await studio.run(async (song) => {
		await commit(song);
		const first = [clips(), tracks()];
		const sameWhileNothingChanges = clips() === first[0] && tracks() === first[1];
		await commit({ "clip:d": { ...project["clip:c"], at: 16 }, "trk:u": { name: "u", ord: 0 } });
		const grown = [clips().map((clip) => clip.id), tracks().map((track) => track.id)];
		await undoChange();
		return [sameWhileNothingChanges, grown, clips().map((clip) => clip.id), tracks().map((track) => track.id)];
	}, shortSong());
	assert.deepEqual(lists, [true, [["c", "d"], ["u", "t"]], ["c"], ["t"]]); // biome-ignore format: a table
});
it("leaves a track its name when the question for a new one is called off", async () => {
	const [calledOff, renamed] = await studio.run(async (song) => {
		await commit(song);
		showPage("daw");
		const ask = () => $("dHeads").querySelector("button.nm2").ondblclick();
		const asked = ask();
		$("sureN").click();
		const calledOff = await asked.then(
			() => project["trk:t"].name,
			(error) => error.message,
		);
		const again = ask();
		$("sureF").value = " 歌 ";
		$("sureY").click();
		await again;
		return [calledOff, project["trk:t"].name];
	}, shortSong());
	assert.deepEqual([calledOff, renamed], ["t", "歌"]);
});
it("forgets the loudness it measured once the song or its master changes, not when only the target does", async () => {
	const shown = await studio.run(async (song) => {
		await commit({ ...song, mst: { ...MASTER_DEFAULTS, on: 1, lufs: -14 } });
		showPage("daw");
		daw.view = "mix";
		renderDaw();
		const label = () => $("mstBox").querySelector(":scope > .lb").textContent;
		const first = label();
		const target = $("mstBox").querySelector("select");
		target.value = "-9";
		target.dispatchEvent(new Event("change"));
		const afterTarget = label();
		await updateTrack({ id: "t" }, { vol: 0.5 });
		const afterFader = label();
		await undoChange();
		const faderTakenBack = label();
		const low = $("mstBox").querySelector('[aria-label="マスター LOW"]');
		low.value = 3;
		low.onchange();
		return [first, afterTarget, afterFader, faderTakenBack, label(), project.mst.lufs ?? null];
	}, shortSong());
	assert.deepEqual(shown, ["-14.0 LUFS", "-14.0 LUFS", "未計測", "-14.0 LUFS", "未計測", null]);
});
it("offers no second mastering while one runs", async () => {
	await studio.run(async (song) => {
		await commit(song);
		showPage("daw");
		daw.view = "mix";
		renderDaw();
		window.masterButton = () =>
			[...$("dMix").querySelectorAll("button")].find((one) => one.textContent === "おまかせ");
		masterButton().click();
	}, shortSong());
	// Its first setting is saved, which draws the master anew, while it goes on to measure.
	await studio.until("project.mst?.on");
	assert.equal(await studio.ev("return masterButton().disabled"), true, "while it runs");
	await studio.until("project.mst?.lufs != null && !masterButton().disabled");
});
it("keeps a note played before the chosen clip, under a loop drawn wider than the clip, where it was played", async () => {
	const taken = await studio.run(() => {
		const clip = { trk: "t", at: 8, len: 4, off: 0, name: "n", src: { t: "notes", sound: "lead", bars: 1, notes: [[0, 2, 60, 100]] } }; // biome-ignore format: a clip
		const note = (beat, midi) => ({ beat, beats: 0.5, midi, velocity: 100 });
		const { at, len, src } = clipWithTake(clip, [note(13, 64), note(2, 67)]);
		return { at, len, bars: src.bars, notes: src.notes };
	});
	// The clip begins two bars earlier now: its own note and the one played after it lie 32 steps further in.
	assert.deepEqual(taken, {
		at: 0,
		len: 16,
		bars: 4,
		notes: [
			[8, 2, 67, 100],
			[32, 2, 60, 100],
			[52, 2, 64, 100],
		],
	});
});
it("records a note that is struck again before it was let go as long as it sounded", async () => {
	const notes = await studio.run(async () => {
		await commit({ bpm: 120 });
		showPage("daw");
		takeSettings.countIn = 0;
		await startNoteTake();
		const start = daw.passes[0].t + outputLag();
		pressKey(60, 100, start + 0.5);
		pressKey(60, 100, start + 1);
		releaseKey(60, start + 1.5);
		stopDaw();
		return clips()[0].src.notes;
	});
	assert.deepEqual(notes, [
		[4, 4, 60, 100],
		[8, 4, 60, 100],
	]);
});
it("keeps a word typed on a sung note when the next note is drawn without Enter", async () => {
	const sung = await studio.run(async () => {
		const note = (at, midi) => ({ at, len: 1, midi, word: "ら" });
		await commit({
			"trk:t": { name: "仮歌", ord: 1 },
			"clip:c": {
				trk: "t",
				at: 0,
				len: 8,
				off: 0,
				name: "仮歌",
				src: { t: "sing", len: 8, notes: [note(0, 60), note(1, 62)] },
			},
		});
		showPage("daw");
		await openVocalEditor("c");
		fitVocalPitch();
		typeOnSungNote(0);
		document.querySelector("#vocal .vot").value = "か";
		const pointer = (type, beat, midi) =>
			vocalCanvas.dispatchEvent(new PointerEvent(type, { clientX: vocalX(beat), clientY: vocalY(midi) }));
		pointer("pointerdown", 4, 65);
		// The pointer moves in a later turn of the page.
		await new Promise((resolve) => setTimeout(resolve));
		pointer("pointermove", 5, 65);
		pointer("pointerup", 5, 65);
		while (vocalEditor.saving || pendingSaves) await new Promise((resolve) => setTimeout(resolve, 10));
		return project["clip:c"].src.notes.map((one) => [one.at, one.word]);
	});
	assert.deepEqual(sung, [
		[0, "か"],
		[1, "ら"],
		[4, "ら"],
	]);
});
it("keeps the loudness a song has after its mastering, not the one from before it was lifted", async () => {
	const [told, kept] = await studio.run(async (song) => {
		await commit(song);
		const { now } = await autoMaster(-14);
		return [now, project.mst.lufs];
	}, shortSong(0.35));
	near(kept, -14, 0.5, "the loudness kept");
	assert.equal(kept, told);
});
it("takes back the edit of a voice that is still being made into sound, and only that", async () => {
	const heights = await studio.run(async () => {
		await commit({
			"trk:t": { name: "仮歌", ord: 1 },
			"clip:c": {
				trk: "t",
				at: 0,
				len: 8,
				off: 0,
				name: "仮歌",
				src: { t: "sing", len: 8, notes: [{ at: 0, len: 1, midi: 60, word: "ら" }] },
			},
		});
		showPage("daw");
		await openVocalEditor("c");
		const editor = vocalEditor;
		const press = (code, metaKey = false) =>
			$("vocal").dispatchEvent(new KeyboardEvent("keydown", { code, metaKey }));
		const settled = async () => {
			while (editor.saving || pendingSaves) await new Promise((resolve) => setTimeout(resolve, 10));
			return [project["clip:c"].src.notes[0].midi, editor.notes[0].midi];
		};
		press("KeyA", true);
		press("ArrowUp");
		await settled();
		press("ArrowUp");
		press("KeyZ", true);
		const afterOne = await settled();
		press("KeyZ", true);
		return [afterOne, await settled()];
	});
	assert.deepEqual(heights, [
		[61, 61],
		[60, 60],
	]);
});
it("goes on recording a voice past the end of the song, until it is stopped", async () => {
	const stillOn = await studio.run(async () => {
		await commit({ bpm: 200 });
		showPage("daw");
		await $("dMic").onclick();
		// A minute later, by the sound's clock: a song without clips is four bars long.
		testClock.held = testClock.now() + 60_000;
		while (daw.playing && dawPosition() < 17) await new Promise((resolve) => setTimeout(resolve, 10));
		const stillOn = [daw.playing, !!memoRecording];
		await $("dMic").onclick();
		testClock.held = null;
		return stillOn;
	});
	assert.deepEqual(stillOn, [true, true]);
});
it("keeps every change when the dials of a voice are turned one after the other", async () => {
	const tuning = await studio.run(async () => {
		const voice = Float32Array.from(
			{ length: SAMPLE_RATE },
			(_, i) => 0.3 * Math.sin((2 * Math.PI * 220 * i) / SAMPLE_RATE),
		);
		audioFiles.set("v", createBuffer([voice]));
		await commit({
			"trk:t": { name: "声", ord: 1 },
			"clip:c": { trk: "t", at: 0, len: 2, off: 0, name: "声", src: { t: "file", id: "v" } },
		});
		showPage("daw");
		daw.sel = "c";
		openClipSettings();
		const turned = [];
		const update = updateVocalClip;
		updateVocalClip = (...asked) => turned[turned.push(update(...asked)) - 1];
		let saved = 0;
		const save = commit;
		commit = (changes, keep) => {
			if ("clip:c" in changes) saved++;
			return save(changes, keep);
		};
		for (const [dial, value] of [
			["効き", 0.5],
			["合わせる速さ", 100],
			["音の高さ", 2],
		]) {
			const input = $("fine").querySelector(`[aria-label="${dial}"]`);
			input.value = value;
			input.onchange();
		}
		await Promise.all(turned);
		while (saved < 3 || pendingSaves) await new Promise((resolve) => setTimeout(resolve, 10));
		return project["clip:c"].src;
	});
	assert.deepEqual([tuning.tn?.amt, tuning.tn?.ms, tuning.pit], [0.5, 100, 2]);
});
it("lets another take be heard wherever the removed one was, if any was sung there", async () => {
	const parts = await studio.run(() => {
		const whole = { a: 0, b: 8 };
		const firstHalf = { a: 0, b: 4 };
		const lastHalf = { a: 4, b: 8 };
		return {
			theWholeSongAgain: partsWithoutTake(
				{
					len: 8,
					takes: [whole, firstHalf, lastHalf],
					parts: [
						[0, 1],
						[4, 2],
					],
				},
				2,
			),
			eachWhereItWasSung: partsWithoutTake({ len: 8, takes: [firstHalf, whole, lastHalf], parts: [[0, 1]] }, 1),
			theOnlyOther: partsWithoutTake({ len: 8, takes: [whole, whole], parts: [[0, 0]] }, 0),
		};
	});
	assert.deepEqual(parts, {
		theWholeSongAgain: [
			[0, 1],
			[4, 0],
		],
		eachWhereItWasSung: [
			[0, 0],
			[4, 1],
		],
		theOnlyOther: [[0, 0]],
	});
});
/** Presses a button of the voice page, does `then` while the microphone is still opening, and lets it open. */
const whileMicOpens = (voice, button, then) =>
	studio.run(
		async ([voice, button, then]) => {
			let open;
			const opened = new Promise((resolve) => (open = resolve));
			let live = false;
			const timers = new Set();
			const [start, stop] = [setInterval, clearInterval];
			window.setInterval = (work, every) => {
				const timer = start(work, every);
				if (work === layOutExercise) timers.add(timer);
				return timer;
			};
			window.clearInterval = (timer) => {
				timers.delete(timer);
				stop(timer);
			};
			pi.mic = async (on) => {
				if (on) await opened;
				live = on;
			};
			showPage("voice");
			showVoicePage(voice);
			$(button).click();
			if (then === "press again") $(button).click();
			else showPage("dj");
			open();
			for (let turn = 0; turn < 20; turn++) await microphone.settled;
			const state = { live, training: trainingState.on, measuring: !!trainingState.range, harp: harpRun.on };
			if (then === "press again") {
				stopTraining();
				state.goesOn = timers.size > 0;
			}
			return state;
		},
		[voice, button, then],
	);
it("starts no training and measures no range on a page that was left while the microphone opened", async () => {
	const quiet = { live: false, training: false, measuring: false, harp: false };
	assert.deepEqual(await whileMicOpens("train", "trGo", "leave"), quiet);
	assert.deepEqual(await whileMicOpens("train", "trRg", "leave"), quiet);
});
it("ends a training with one press, also when its start was pressed twice", async () => {
	const { training, goesOn } = await whileMicOpens("train", "trGo", "press again");
	assert.deepEqual([training, goesOn], [true, false]);
});
it("keeps the score of an exercise under its own name when another is chosen while it runs", async () => {
	const [kept, next] = await studio.run(async () => {
		showPage("voice");
		showVoicePage("train");
		$("trD").value = "five";
		await startTraining();
		trainingState.score = [0.8];
		$("trD").value = "oct";
		$("trD").dispatchEvent(new Event("change"));
		while (!trainingState.on) await new Promise((resolve) => setTimeout(resolve, 5));
		const next = trainingState.drill;
		stopTraining();
		return [project.voicelog.map(([, drill, score]) => [drill, score]), next];
	});
	assert.deepEqual([kept, next], [[["five", 80]], "oct"]);
});
it("closes the harmonica's microphone when its page is left while it opens", async () => {
	const listen = await whileMicOpens("harp", "hpMic", "leave");
	assert.equal(listen.live, false);
	await studio.run(() => setHarp({ mode: "wait" }));
	const start = await whileMicOpens("harp", "hpGo", "leave");
	assert.deepEqual([start.live, start.harp], [false, false]);
});
it("writes a voice memo out as a file when the project does not take it, and says so", async () => {
	const said = await studio.run(async () => {
		await startMemo();
		for (let i = 0; i < 10; i++) memoRecording.f(new Float32Array(4800).fill(0.1), 48000);
		pi.state.change = async () => {
			throw new Error("テスト拒否");
		};
		await stopMemo();
		return $("msg").textContent;
	});
	assert.match(said, /WAV ファイルとして書き出しました/);
	assert.match(studio.saved[0][0], /^メモ .*\.wav$/);
	assert.equal([...studio.files.keys()].filter((id) => id.startsWith("memo")).length, 0);
});
it("makes notes of all of a hummed memo, also past its fourth bar", async () => {
	const [kept, told, beats] = await studio.run(async () => {
		await commit({ bpm: 120 });
		// Half a second a note, twelve seconds: six bars.
		const hum = new Float32Array(SAMPLE_RATE * 12);
		let turn = 0;
		for (let i = 0; i < hum.length; i++) {
			const time = i / SAMPLE_RATE;
			turn += (2 * Math.PI * [220, 247, 262, 294][Math.floor(time * 2) % 4]) / SAMPLE_RATE;
			hum[i] = Math.sin(turn) * 0.3 * clamp(Math.min((time % 0.5) * 50, (0.45 - (time % 0.5)) * 50), 0, 1);
		}
		audioFiles.set("hum", createBuffer([hum]));
		await hummingToMidi({ id: "hum", name: "鼻歌", dur: 12 });
		const clip = clips().find((one) => one.src.t === "notes");
		return [clip.src.notes.length, Number.parseInt($("msg").textContent, 10), clip.len];
	});
	assert.equal(kept, told);
	assert.ok(kept >= 20, `${kept} notes`);
	assert.equal(beats, 32);
});
it("goes to a line that is pressed right after the lines were timed", async () => {
	const [time, position] = await studio.run(async () => {
		await commit({
			"trk:t": { name: "t", ord: 1 },
			"clip:c": { trk: "t", at: 0, len: 16, src: { t: "hit", k: "kick" } },
			"lyric:z": { title: "歌", body: "いち\nに", at: 1 },
		});
		currentLyricId = "z";
		openSingView();
		testClock.held = testClock.now();
		await markLineStart();
		for (let line = 0; line < 2; line++) {
			testClock.held += 1000;
			await markLineStart();
		}
		testClock.held = null;
		stopDaw();
		daw.pos = 0;
		$("singT").children[1].click();
		return [project["lyric:z"].tm[1], daw.pos];
	});
	assert.ok(time > 0);
	assert.equal(position, time);
});
it("keeps the rhythm and the melody of sung notes that are moved against the beginning or the highest note", async () => {
	const [early, high] = await studio.run(() => {
		const notes = [
			{ at: 0.25, midi: 90 },
			{ at: 0.5, midi: 94 },
			{ at: 1, midi: 60 },
		];
		const places = (moved) => moved.map(({ at, midi }) => [at, midi]);
		const chosen = new Set([0, 1]);
		return [moveSungNotes(notes, chosen, -1, 0), moveSungNotes(notes, chosen, 0, 12)].map(places);
	});
	assert.deepEqual(early, [
		[0, 90],
		[0.25, 94],
		[1, 60],
	]);
	assert.deepEqual(high, [
		[0.25, 92],
		[0.5, 96],
		[1, 60],
	]);
});
it("keeps every sung phrase that the present or a saved song sings, however many were made since", async () => {
	const seen = await studio.run(async () => {
		const sing = (midi) => ({
			trk: "t",
			at: 0,
			len: 4,
			src: { t: "sing", len: 4, singer: "7", notes: [{ at: 1, len: 1, midi, word: "ら" }] },
		});
		const nameOf = (song) => `sung:${phrasesOfSong(song)[0]}:0`;
		const present = { bpm: 120, "clip:c": sing(60) };
		const saved = { bpm: 90, "clip:c": sing(62) };
		await commit({ ...present, "proj:old": { name: "前の曲" } });
		const add = (id, added, use, text = "x") =>
			pi.files.put({ id, name: id, type: "", use, added }, new Blob([text]));
		await add(nameOf(present), 1, "clip");
		await add(nameOf(saved), 2, "clip");
		await add("proj:old", 3, "project", JSON.stringify(saved));
		for (let i = 0; i < 201; i++) await add(`sung:other${i}:0`, 10 + i, "clip");
		await forgetOldPhrases();
		const left = new Set((await pi.files.list()).map((row) => row.id));
		return [nameOf(present), nameOf(saved), "sung:other0:0", "sung:other1:0"].map((id) => left.has(id));
	});
	assert.deepEqual(seen, [true, true, false, true]);
});
it("plays the memo that was pressed last, whichever is loaded first, and none on a page gone to since", async () => {
	const [last, elsewhere] = await studio.run(async () => {
		await commit({ "memo:a": { name: "A", dur: 1, at: 1 }, "memo:b": { name: "B", dur: 1, at: 2 } }, false);
		const loaded = {};
		memoAtSpeed = (id) => new Promise((resolve) => (loaded[id] = resolve));
		const sound = createBuffer([new Float32Array(SAMPLE_RATE)]);
		showPage("voice");
		showVoicePage("memo");
		const both = [playMemo("a"), playMemo("b")];
		loaded.a(sound);
		await both[0];
		loaded.b(sound);
		await both[1];
		const last = memoPlayback?.id;
		stopMemoPlayback();
		const late = playMemo("a");
		showPage("dj");
		loaded.a(sound);
		await late;
		return [last, memoPlayback];
	});
	assert.deepEqual([last, elsewhere], ["b", null]);
});
it("makes one voice of a melody, also when its button is pressed twice", async () => {
	const voices = await studio.run(async () => {
		const src = { t: "notes", sound: "lead", bars: 1, notes: [[0, 4, 60]] };
		await commit({ "trk:t": { name: "t", ord: 1 }, "clip:c": { trk: "t", at: 0, len: 4, name: "n", src } });
		showPage("daw");
		await Promise.all([openVocalEditor("c"), openVocalEditor("c")]);
		return clips().filter((clip) => clip.src.t === "sing").length;
	});
	assert.equal(voices, 1);
});
it("leaves the DAW the range it repeated before the vocal editor was open", async () => {
	const range = await studio.run(async () => {
		const src = { t: "sing", len: 4, notes: [{ at: 0, len: 1, midi: 60, word: "ら" }] };
		await commit({ "trk:t": { name: "t", ord: 1 }, "clip:c": { trk: "t", at: 8, len: 4, name: "n", src } });
		showPage("daw");
		Object.assign(daw, { loop: true, lr: [0, 16] });
		await openVocalEditor("c");
		$("voLoop").click();
		$("voLoop").click();
		$("vocal").close();
		$("vocal").dispatchEvent(new Event("close"));
		return [daw.loop, daw.lr];
	});
	assert.deepEqual(range, [true, [0, 16]]);
});
it("starts no song when the recording of a voice was stopped before the microphone was open", async () => {
	const [counted, playing] = await studio.run(async () => {
		showPage("daw");
		let open;
		pi.mic = () => new Promise((resolve) => (open = resolve));
		let counted = 0;
		scheduleClick = () => counted++;
		const pressed = $("dMic").onclick();
		$("dMic").onclick();
		await Promise.resolve();
		open?.();
		await pressed;
		return [counted, daw.playing];
	});
	assert.deepEqual([counted, playing], [0, false]);
});
/** In the page: turns the sound's clock on by `seconds` and has the microphone hear them at `level`. */
const SING = `async (seconds, level = 0.3) => {
	testClock.held ??= testClock.now();
	for (let left = seconds; left > 0; left -= 0.05) {
		testClock.held += 50;
		memoRecording?.f(new Float32Array(2400).fill(level), 48000);
	}
	await new Promise((resolve) => setTimeout(resolve, 260));
}`;
it("keeps nothing of a voice that is stopped while it is still counted in", async () => {
	const [phase, kept] = await studio.ev(`
		const sing = ${SING};
		await commit({ bpm: 120 });
		showPage("daw");
		await $("dMic").onclick();
		await sing(1);
		const { phase } = voiceTake;
		await $("dMic").onclick();
		return [phase, [voiceTake, clips().length, memos().length]];
	`);
	assert.equal(phase, "count");
	assert.deepEqual(kept, [null, 0, 0]);
});
it("plays a voice back from where it began, and sings it again over itself", async () => {
	const seen = await studio.ev(`
		const sing = ${SING};
		await commit({ bpm: 120 });
		showPage("daw");
		daw.pos = 8;
		const record = async () => {
			await sing(4);
			await stopVoiceTake();
			while (voiceTake?.phase !== "done" || !daw.playing) await new Promise((resolve) => setTimeout(resolve, 10));
			const [clip] = clips();
			return [clips().length, Math.round(clip.at), Math.round(clip.len), clip.src.takes?.length ?? 1, Math.round(dawPosition())];
		};
		await startVoiceTake();
		const first = await record();
		// Heard to its end, it stops by itself and the song stands where the voice begins.
		await sing(3);
		const rested = [daw.playing, daw.pos];
		const again = takeStrips[0].again.onclick();
		await again;
		const second = await record();
		testClock.held = null;
		return { first, rested, second };
	`);
	assert.deepEqual(seen, { first: [1, 8, 4, 1, 8], rested: [false, 8], second: [1, 8, 4, 2, 8] });
});
it("tells a voice that is heard from one that is cut off and from a microphone that gives nothing", async () => {
	const told = await studio.run(() =>
		[
			[0.2, 0.001, 0.001],
			[0.2, 1, 0.1],
			[0.001, 0.002],
			[0, 0, 0],
		].map((peaks) => takeHearing(peaks, 0.7)),
	);
	assert.deepEqual(told, ["voice", "cut", "room", "none"]);
});
it("lays the voices of a song on one track as long as they don't overlap", async () => {
	const [verse, chorus, doubled] = await studio.run(async () => {
		const at = (id, from) => {
			const clip = placeVocalRecording({ id, passes: [{ beat: from, from, to: from + 4 }], over: null });
			return project["clip:" + clip].trk;
		};
		return [at("memo1", 0), at("memo2", 8), at("memo3", 9)];
	});
	assert.equal(chorus, verse);
	assert.notEqual(doubled, verse);
});
it("names every export after the song, also when a title was typed for an earlier one", async () => {
	await studio.run(async () => {
		await commit({
			"trk:t": { name: "T", ord: 0 },
			"clip:c": { trk: "t", at: 0, len: 4, src: { t: "notes", sound: "lead", bars: 1, notes: [[0, 4, 60]] } },
			out: { title: "Old title", artist: "Hot" },
		});
		showPage("daw");
		await renameSong(" 夜/海 ");
		await $("dMidO").onclick();
		await $("dWav").onclick();
		await $("bOut").onclick();
	});
	assert.deepEqual(studio.saved.map(([name]) => name).sort(), ["夜-海.json", "夜-海.mid", "夜-海.wav"]);
	const [shown, tags] = await studio.run(() => [$("dName").textContent, project.out]);
	assert.deepEqual([shown, tags], ["夜/海", { artist: "Hot" }]);
});
it("shows the singer that was picked while the list of singers was read", async () => {
	const shown = await studio.run(async () => {
		let answer;
		readSingers = () => new Promise((resolve) => (answer = resolve));
		const menu = singerMenu(() => {});
		const filled = renderSingerMenu(menu, "7");
		menu.value = "";
		answer([{ id: "7", name: "七" }]);
		await filled;
		return menu.value;
	});
	assert.equal(shown, "");
});
const refuseSaves = () =>
	studio.run(() => {
		pi.state.change = async () => {
			throw new Error("テスト拒否");
		};
	});
it("keeps a new idea and a rewritten note on the page when the project refuses them", async () => {
	await studio.run(async () => {
		await commit({ "idea:a": { text: "もと", at: 2 }, "idea:b": { text: "べつ", at: 1 } }, false);
		showPage("voice");
		showVoicePage("memo");
		noteView.open = "idea:a";
		renderMemos();
	});
	await refuseSaves();
	const [idea, note, afterAnother] = await studio.run(async () => {
		$("idT").value = "思いつき";
		await saveIdea();
		$("noB").value = "書き直した";
		$("noB").oninput();
		await saveNoteText();
		renderMemos();
		const note = $("noB").value;
		noteView.open = "idea:b";
		renderMemos();
		noteView.open = "idea:a";
		renderMemos();
		return [$("idT").value, note, $("noB").value];
	});
	assert.deepEqual([idea, note, afterAnother], ["思いつき", "書き直した", "書き直した"]);
});
it("leaves the line begun at the end of a note, and the caret, when the note is saved", async () => {
	const seen = await studio.run(async () => {
		await commit({ "idea:a": { text: "いち", at: 1 } }, false);
		showPage("voice");
		showVoicePage("memo");
		const field = $("noB");
		field.focus();
		field.value = "あいち\n";
		field.setSelectionRange(1, 1);
		field.oninput();
		await saveNoteText();
		renderMemos();
		return [field.value, field.selectionStart, project["idea:a"].text];
	});
	assert.deepEqual(seen, ["あいち\n", 1, "あいち"]);
});
it("keeps a note open while it is written in, also when the tag that is looked for is taken out", async () => {
	const shown = await studio.run(async () => {
		await commit({ "idea:a": { text: "#サビ いち", at: 2 }, "idea:b": { text: "#サビ に", at: 1 } }, false);
		showPage("voice");
		showVoicePage("memo");
		noteView.tag = "サビ";
		renderMemos();
		const field = $("noB");
		field.focus();
		field.value = "いち";
		field.oninput();
		await saveNoteText();
		renderMemos();
		return [noteView.shown, $("noB").value, document.activeElement.id];
	});
	assert.deepEqual(shown, ["idea:a", "いち", "noB"]);
});
it("keeps what was typed into a lyric when the project refuses it, also after another was open", async () => {
	await studio.run(async () => {
		await commit(
			{ "lyric:a": { title: "A", body: "もと", at: 2 }, "lyric:b": { title: "B", body: "", at: 1 } },
			false,
		);
		currentLyricId = "a";
		showPage("voice");
		showVoicePage("lyric");
	});
	await refuseSaves();
	const bodies = await studio.run(async () => {
		$("lyB").value = "書き直した";
		$("lyB").oninput();
		await saveLyric();
		return ["a", "b", "a"].map((id) => {
			currentLyricId = id;
			renderLyrics();
			return $("lyB").value;
		});
	});
	assert.deepEqual(bodies, ["書き直した", "", "書き直した"]);
});
it("shows a line that was added elsewhere to the lyric the cursor is in, and saves it with the next letter", async () => {
	const [seen, caret, kept] = await studio.run(async () => {
		await commit({ "lyric:a": { title: "A", body: "もと", at: 1 } }, false);
		currentLyricId = "a";
		showPage("voice");
		showVoicePage("lyric");
		const field = $("lyB");
		field.focus();
		field.setSelectionRange(1, 1);
		await pi.state.change((draft) => {
			draft["lyric:a"].body = "もと\n足した行";
		});
		const seen = [field.value, field.selectionStart];
		field.setRangeText("あ", 1, 1, "end");
		field.oninput();
		await saveLyric();
		return [...seen, project["lyric:a"].body];
	});
	assert.deepEqual([seen, caret, kept], ["もと\n足した行", 1, "もあと\n足した行"]);
});
it("takes back one edit of a voice at a time, whether it is saved yet or not", async () => {
	const heights = await studio.run(async () => {
		const src = { t: "sing", len: 8, notes: [{ at: 0, len: 1, midi: 60, word: "ら" }] };
		await commit({ "trk:t": { name: "t", ord: 1 }, "clip:c": { trk: "t", at: 0, len: 8, off: 0, name: "n", src } });
		showPage("daw");
		await openVocalEditor("c");
		const editor = vocalEditor;
		const press = (code, metaKey = false) =>
			$("vocal").dispatchEvent(new KeyboardEvent("keydown", { code, metaKey }));
		const settled = async () => {
			while (editor.saving || pendingSaves) await new Promise((resolve) => setTimeout(resolve, 5));
			return project["clip:c"].src.notes[0].midi;
		};
		press("KeyA", true);
		for (let i = 0; i < 4; i++) press("ArrowUp");
		press("KeyZ", true);
		const heights = [editor.notes[0].midi, await settled()];
		for (let i = 0; i < 3; i++) {
			press("KeyZ", true);
			heights.push(await settled());
		}
		return heights;
	});
	assert.deepEqual(heights, [63, 63, 62, 61, 60]);
});
it("ends the measuring of a voice's range when a training starts", async () => {
	const [training, measuring] = await studio.run(async () => {
		showPage("voice");
		showVoicePage("train");
		await measureRange();
		await startTraining();
		const state = [trainingState.on, !!trainingState.range];
		stopTraining();
		return state;
	});
	assert.deepEqual([training, measuring], [true, false]);
});
it("lets a note without a length be pressed in the piano roll, as takes under the pedal left them", async () => {
	const found = await studio.run(() => {
		const notes = [
			[4, 0, 60, 100],
			[8, 4, 60, 100],
		];
		return [4.1, 4.5, 9].map((step) => noteIndexAt(notes, { m: 60, f: step }));
	});
	assert.deepEqual(found, [0, -1, 1]);
});
it("gives up on a Mac that has stopped answering", async () => {
	const said = await studio.run(async () => {
		pi.desk = async () => {
			throw new Error("gone");
		};
		const { now: before } = performance;
		let skipped = 0;
		performance.now = () => before.call(performance) + (skipped += 15_000);
		return macJobDone(1).catch((error) => error.message);
	});
	assert.match(said, /返事がありません/);
});
it("gives up on a job the Mac has no more", async () => {
	const said = await studio.run(() => {
		pi.desk = async () => ({
			job: { id: 7, kind: "export", status: "running", share: 0 },
			player: { status: "idle" },
		});
		const waited = new Promise((resolve) => setTimeout(resolve, 3000, "still waiting"));
		return Promise.race([macJobDone(1).catch((error) => error.message), waited]);
	});
	assert.match(said, /見つかりません/);
});
it("plans a set of a large shelf without reading each song's facts again at every step", async () => {
	const [songs, planned, reads] = await studio.run(() => {
		let reads = 0;
		for (let i = 0; i < 60; i++)
			localSongs.push({
				id: "many" + i,
				name: "many " + i,
				bpm: 90 + (i % 30),
				get key() {
					reads++;
					return NOTE_NAMES[i % 12];
				},
			});
		currentShelf = "all";
		const plan = planSet({ minutes: 30, from: "all", seed: 7 });
		localSongs.length -= 60;
		return [63, plan.length, reads];
	});
	assert.ok(planned > 8, `${planned} songs planned`);
	assert.ok(reads <= songs * 2, `the keys of ${songs} songs were read ${reads} times`);
});
it("lays the sound of a deck that keeps its key out ahead before it plans a set", async () => {
	const ahead = await studio.ev(`
		testClock.held = performance.now();
		await deckA.load(BUILTIN_SONGS[0]);
		ensureAudio();
		deckA.setPct(8);
		lastFrameAt = performance.now() + 1e6; // The page draws: sound is laid out a little ahead.
		deckA.play();
		testClock.held += 1000;
		deckA.grains();
		const before = deckA.src.next - now();
		openSetPanel();
		const ahead = [before, deckA.src.next - now()];
		closeFinePanel();
		deckA.pause();
		return ahead;`);
	assert.ok(
		ahead[0] < 0.5 && ahead[1] > 1.5,
		`laid out ${ahead[0]} s ahead before, ${ahead[1]} s as the plan is made`,
	);
});
it("shows a mix in the making, and lets it be stopped, in a panel that was closed and opened again", async () => {
	const panel = () =>
		studio.run(() => {
			const button = (words) => [...$("fine").querySelectorAll("button")].find((one) => one.textContent === words);
			return [
				button("1本のミックスを作る").hidden,
				button("中止").hidden,
				$("fine").querySelector("p.lb").textContent,
			];
		});
	await studio.run(() => {
		pi.desk = async () => 1;
		pi.deskTake = () => new Promise((resolve) => (window.letMixGo = resolve));
		// Twenty seconds of a tone for each song: the mix is not what is looked at.
		window.prepareSong = async ({ bpm }) => {
			const tone = Float32Array.from({ length: 20 * SAMPLE_RATE }, (_, i) => 0.2 * Math.sin(i * 0.05));
			return { buffer: createBuffer([tone, tone]), bpm, off: 0, grid: 4, beats: null, gain: 1 };
		};
		currentShelf = "all";
		openSetPanel();
		[...$("fine").querySelectorAll("button")].find((one) => one.textContent === "1本のミックスを作る").click();
	});
	await studio.until("!!window.letMixGo");
	await studio.run(() => {
		closeFinePanel();
		openSetPanel();
	});
	const [makeHidden, stopHidden, words] = await panel();
	assert.deepEqual([makeHidden, stopHidden], [true, false]);
	assert.match(words, /曲目/);
	await studio.run(() => {
		[...$("fine").querySelectorAll("button")].find((one) => one.textContent === "中止").click();
		letMixGo();
	});
	await studio.until("!activeMix");
	const after = await panel();
	assert.deepEqual(after.slice(0, 2), [false, true]);
	assert.match(after[2], /^作れませんでした。/);
});
it("keeps each song's strength, and says anew how the songs follow, when a planned song is moved up", async () => {
	const [before, after, order, words] = await studio.run(() => {
		currentShelf = "all";
		openSetPanel();
		const strengths = () => Object.fromEntries(currentPlan.map((planned) => [planned.t.id, planned.en]));
		const before = strengths();
		const second = currentPlan[1].t;
		[...$("fine").querySelectorAll("button")].filter((button) => button.textContent === "↑")[1].click();
		const now = [before, strengths(), currentPlan[0].t === second, currentPlan.map((planned) => planned.why)];
		now.push(currentPlan.map((planned, i) => joinWords(i ? transitionCost(currentPlan[i - 1].t, planned.t) : null)));
		closeFinePanel();
		return [now[0], now[1], now[2], [now[3], now[4]]];
	});
	assert.deepEqual(after, before);
	assert.equal(order, true);
	assert.deepEqual(words[0], words[1]);
});
it("says that songs are still being analysed where a shelf of new files can't be planned yet", async () => {
	const said = await studio.run(() => {
		const say = () => {
			try {
				return planSet({ from: "all" }).length;
			} catch (error) {
				return error.message;
			}
		};
		for (let i = 0; i < 4; i++)
			localSongs.push({ id: "new" + i, name: "new " + i, file: { name: `new${i}.mp3`, size: 100 + i } });
		currentShelf = "all";
		const analysing = say();
		localSongs.length -= 4;
		for (const song of BUILTIN_SONGS) song.dud = true;
		const none = say();
		for (const song of BUILTIN_SONGS) delete song.dud;
		return [analysing, none];
	});
	assert.deepEqual(said, [
		"曲を解析している途中です。終わってから選び直してください",
		"曲が足りません。2曲以上ある棚を選んでください",
	]);
});
it("names the song that a mix could not be made for", async () => {
	const said = await studio.run(async () => {
		pi.desk = async () => 1;
		pi.deskTake = async () => {};
		window.prepareSong = async (song) => {
			if (song === BUILTIN_SONGS[1]) throw new Error("no sound in it");
			const tone = Float32Array.from({ length: 20 * SAMPLE_RATE }, (_, i) => 0.2 * Math.sin(i * 0.05));
			return { buffer: createBuffer([tone, tone]), bpm: song.bpm, off: 0, grid: 4, beats: null, gain: 1 };
		};
		return makeMix(BUILTIN_SONGS, { beats: 16 }).then(
			() => "made",
			(error) => error.message,
		);
	});
	assert.equal(said, "「Sumi」を読み込めませんでした。no sound in it");
});
it("plans a set by the song length it is asked for", async () => {
	const [short, full, usual] = await studio.run(async () => {
		const long = {
			bpm: 100,
			key: "Am",
			kick: "x...".repeat(4),
			sections: Array(4).fill({ bars: 64, parts: ["kick"] }),
		};
		await commit(
			Object.fromEntries(Array.from({ length: 9 }, (_, i) => ["track:l" + i, { ...long, name: "L" + i }])),
		);
		setSettings.cut = "short";
		const count = (cut) => planSet({ minutes: 14, from: "all", seed: 7, ...cut }).length;
		return [count({ cut: "short" }), count({ cut: "full" }), count({})];
	});
	assert.ok(short > full, `${short} short songs, ${full} whole ones`);
	assert.equal(usual, full, "not by what the panel was set to");
});
/** Deck A plays in slip, a loop on since second 10, by a clock the test turns. */
const slipInLoop = `
	testClock.held = performance.now();
	const turn = (seconds) => { testClock.held += seconds * 1000; };
	await deckA.load(BUILTIN_SONGS[0]);
	deckA.seek(10);
	deckA.play();
	turn(0.1);
	deckA.setSlip(true);
	deckA.setLoop(4);
	turn(3);`;
it("scratches on from where the deck was taken by hand, not from the loop left before", async () => {
	for (const leave of ["deckA.seek(40)", "deckA.skip(64)"]) {
		const [before, after] = await studio.ev(`${slipInLoop}
			${leave};
			turn(0.1);
			const before = deckA.pos();
			deckA.grab();
			deckA.drop();
			return [before, deckA.pos()];`);
		near(after, before, 0.1, leave);
	}
});
it("has no way back into a loop once the deck was braked to a stop", async () => {
	await studio.ev(`${slipInLoop} deckA.brake(); turn(1);`);
	await studio.until("!deckA.playing");
	const [before, after] = await studio.ev(`
		const turn = (seconds) => { testClock.held += seconds * 1000; };
		turn(5);
		deckA.play();
		turn(0.1);
		const before = deckA.pos();
		deckA.setLoop(4);
		deckA.setLoop(null);
		return [before, deckA.pos()];`);
	near(after, before, 0.1, "where it plays on");
});
it("goes on where the song would be once a cue held in slip is let go, also out of a loop", async () => {
	const [wanted, heard] = await studio.ev(`${slipInLoop}
		const wanted = deckA.slip.p + now() - deckA.slip.t + 1;
		deckA.hot[0] = 40;
		deckA.down8(0);
		turn(1);
		deckA.up8(0);
		return [wanted, deckA.pos()];`);
	near(heard, wanted, 0.05, "the song went on underneath");
});
it("starts a deck where the hand lets the record go, when play was pressed under the hand", async () => {
	const [under, after] = await studio.ev(`
		testClock.held = performance.now();
		const turn = (seconds) => { testClock.held += seconds * 1000; };
		await deckA.load(BUILTIN_SONGS[0]);
		ensureAudio();
		deckA.seek(10);
		const starts = [];
		const start = deckA.start.bind(deckA);
		deckA.start = (position, when) => { starts.push(position); return start(position, when); };
		deckA.grab();
		deckA.drag(5);
		turn(0.2);
		deckA.toggle();
		turn(0.5);
		const under = starts.length;
		deckA.drop();
		turn(1);
		const after = [starts, deckA.playing, deckA.pos()];
		deckA.pause();
		return [under, after];`);
	assert.equal(under, 0, "nothing sounds under the hand but the record itself");
	assert.deepEqual(after.slice(0, 2), [[15], true]);
	near(after[2], 16, 0.05, "where the deck says it is, a second later");
});
it("leaves a deck stopped that was stopped under the hand on its record", async () => {
	const playing = await studio.ev(`
		testClock.held = performance.now();
		const turn = (seconds) => { testClock.held += seconds * 1000; };
		await deckA.load(BUILTIN_SONGS[0]);
		ensureAudio();
		deckA.play();
		turn(1);
		deckA.grab();
		turn(0.2);
		deckA.toggle();
		const under = !!deckA.src;
		deckA.drop();
		turn(0.5);
		return [under, deckA.playing];`);
	assert.deepEqual(playing, [false, false]);
});
it("lets a brake run out as it began when the tempo is moved meanwhile", async () => {
	await studio.ev(`
		testClock.held = performance.now();
		const turn = (seconds) => { testClock.held += seconds * 1000; };
		await deckA.load(BUILTIN_SONGS[0]);
		ensureAudio();
		deckA.seek(10);
		deckA.play();
		turn(1);
		window.braked = { from: deckA.pos(), speeds: [] };
		deckA.brake();
		const speed = deckA.src.s.playbackRate;
		speed.setValueAtTime = (value) => braked.speeds.push(value);
		turn(0.3);
		deckA.setPct(10);
		turn(0.7);`);
	await studio.until("!deckA.playing");
	const [run, speeds, pct] = await studio.run(() => [deckA.at - braked.from, braked.speeds, deckA.pct]);
	near(run, 0.45, 0.02, "how far the song runs while it brakes");
	assert.deepEqual([speeds, pct], [[], 10]);
});
it("plays on from the cue point after CUE, not in a loop that lies elsewhere", async () => {
	const [loop, heard] = await studio.ev(`
		testClock.held = performance.now();
		const turn = (seconds) => { testClock.held += seconds * 1000; };
		await deckA.load(BUILTIN_SONGS[0]);
		ensureAudio();
		deckA.seek(40);
		deckA.doCue();
		deckA.seek(10);
		deckA.play();
		turn(0.2);
		deckA.setLoop(4);
		turn(1);
		deckA.doCue();
		deckA.play();
		turn(0.5);
		const now = [deckA.loop, deckA.pos()];
		deckA.pause();
		return now;`);
	assert.equal(loop, null);
	near(heard, 40.5, 0.05, "where the deck is half a second after play");
});
it("starts the place once that is clicked in the overview of a playing deck, and where a drag ends", async () => {
	const [clicked, dragged] = await studio.ev(`
		testClock.held = performance.now();
		const turn = (seconds) => { testClock.held += seconds * 1000; };
		await deckA.load(BUILTIN_SONGS[0]);
		ensureAudio();
		deckA.play();
		turn(1);
		let starts = [];
		const start = deckA.start.bind(deckA);
		deckA.start = (position, when) => { starts.push(Math.round((position / deckA.dur) * 100)); return start(position, when); };
		const overview = deckA.q.over;
		overview.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 40 });
		const pointer = (type, clientX) => overview.dispatchEvent(new PointerEvent(type, { clientX, clientY: 5, bubbles: true }));
		pointer("pointerdown", 500);
		turn(0.15);
		pointer("pointerup", 500);
		const clicked = starts;
		starts = [];
		pointer("pointerdown", 200);
		turn(0.15);
		pointer("pointerup", 700);
		deckA.pause();
		return [clicked, starts];`);
	assert.deepEqual([clicked, dragged], [[50], [20, 70]]);
});
it("puts the light of a kill button out when its dial is turned back up by hand", async () => {
	const lit = await studio.run(() => {
		const kill = deckA.kw.low.querySelector(".kill");
		const isLit = () => kill.getAttribute("aria-pressed") === "true";
		kill.click();
		const killed = [deckA.p.low, isLit()];
		deckA.in.low.value = 0;
		deckA.in.low.oninput();
		return [killed, [deckA.p.low, isLit()]];
	});
	assert.deepEqual(lit, [
		[-26, true],
		[0, false],
	]);
});
it("shows the BPM typed for a song of wandering tempo once its beats are found anew", async () => {
	const shown = await studio.run(async () => {
		const beatsAt = (bpm) => Float32Array.from({ length: 200 }, (_, i) => (i * 60) / bpm);
		await deckA.load(BUILTIN_SONGS[0]);
		const song = { id: "s", name: "s", file: { name: "s.mp3", size: 1 } };
		Object.assign(deckA, { track: song, beats: beatsAt(120), bpm: 120, grid: 1 });
		const real = runInWorker;
		window.runInWorker = async (job) =>
			job.kind === "grid" ? { tempo: { bpm: 96, beats: beatsAt(96), sure: true } } : real(job);
		openGridEditor(deckA);
		const field = $("gBpm");
		field.value = "96";
		field.onchange({ target: field });
		while (!project[fixKey(song)]) await new Promise((resolve) => setTimeout(resolve));
		await new Promise((resolve) => setTimeout(resolve));
		$("grid").close();
		return [deckA.bpm, field.value];
	});
	assert.deepEqual(shown, [96, "96"]);
});
it("scratches only the stems that are on", async () => {
	const heard = await studio.run(async () => {
		await deckA.load(BUILTIN_SONGS[0]);
		// The whole song, its drums and its bass, each a level of its own: 0.7 = 0.4 + 0.2 + 0.1 of music.
		const five = new AudioBuffer({ length: SAMPLE_RATE, numberOfChannels: 5, sampleRate: SAMPLE_RATE });
		for (const [channel, value] of [0.7, 0.7, 0.4, 0.4, 0.2].entries())
			five.copyToChannel(new Float32Array(SAMPLE_RATE).fill(value), channel);
		Object.assign(deckA, { buffer: five, stems: true });
		ensureAudio();
		const scratched = (...levels) => {
			deckA.sg = levels;
			deckA.scr = { cur: 0.5, to: 0.6, amp: 1 };
			const outputBuffer = createBuffer([new Float32Array(256), new Float32Array(256)]);
			deckA.sp.onaudioprocess({ outputBuffer });
			deckA.scr = null;
			return [0, 1].map((side) => outputBuffer.getChannelData(side)[100]);
		};
		return [scratched(1, 1, 1), scratched(0, 1, 1), scratched(1, 0, 0), scratched(0, 0, 1)];
	});
	for (const [i, wanted] of [0.7, 0.3, 0.4, 0.1].entries())
		for (const side of heard[i]) near(side, wanted, 1e-3, `level ${i}`);
});
it("offers only the ways to sheet music there are, also after one failed", async () => {
	const usable = await studio.run(async () => {
		openSheetDialog();
		await takeSheets(async () => {
			throw new Error("x");
		});
		return ["hpFileB", "hpClip", "hpUrlB", "hpAbcB"].map((id) => !$(id).disabled);
	});
	assert.deepEqual(usable, [true, false, false, true]);
});
it("shows a deck that no record works as unused", async () => {
	const chosen = await studio.run(() => {
		gearLine.now = { devices: [{ name: "X", ins: 4, outs: 4 }] };
		project.records = { on: true, device: "X", A: null, B: 2 };
		return [...recordsSection().querySelectorAll("select")]
			.slice(1, 3)
			.map((select) => select.selectedOptions[0]?.textContent);
	});
	assert.equal(chosen[0], "使わない");
});
it("writes a line's time in lyrics never with sixty seconds", async () => {
	assert.match(
		await studio.run(() => encodeLrc({ title: "t", body: "a", tm: [59.996 / secondsPerBeat()] })),
		/\[01:00\.00\]a/,
	);
});

it("takes what a project knew of the songs into this browser", async () => {
	studio.close();
	const files = new Map();
	const analysis = { v: 6, bpm: 76, key: "Am", dur: 6, title: "Bam Bam" };
	const music = {
		list: async () => ({ dirs: [], files: [{ name: "a.wav", size: 9, type: "audio/wav" }] }),
		read: async () => toneWav(0.3),
	};
	const dir = { "dir:r": { path: "r", name: "r", ord: 1 } };
	studio = page({ state: { ...dir, "ana:a.wav|9": analysis }, files, music });
	await studio.until('typeof booted!=="undefined"&&booted&&songFactsKept.analyses["a.wav|9"]');
	while (!files.has("facts")) await studio.wait(20);
	assert.equal(await studio.run(() => folderSongs[0].name), "Bam Bam");
	studio.close();
	studio = page({ state: dir, files, music });
	await studio.until('typeof booted!=="undefined"&&booted');
	assert.deepEqual(await studio.run(() => analysisOf(folderSongs[0])), analysis);
});
it("leaves what a project knew of few songs to the other browsers, and relieves one that is full", async () => {
	for (const [count, left] of [
		[1, 1],
		[4000, 0],
	]) {
		studio.close();
		const known = { v: 6, bpm: 76, key: "Am", dur: 6, title: "Bam Bam", artist: "Sister Nancy", album: "One, Two" };
		const state = Object.fromEntries(Array.from({ length: count }, (_, i) => [`ana:${i}.mp3|9`, known]));
		const files = new Map();
		studio = page({ state, files });
		await studio.until('typeof booted!=="undefined"&&booted');
		while (!files.has("facts") || (await studio.run(() => pendingSaves))) await studio.wait(20);
		assert.equal(await studio.run(() => Object.keys(project).filter((key) => key.startsWith("ana:")).length), left);
	}
});
it("takes the loudness a project kept into this browser, and relieves a full project of it", async () => {
	const name = "a song with a long name ".repeat(6);
	for (const [count, left] of [
		[1, 1],
		[2_000, 0],
	]) {
		studio.close();
		const state = Object.fromEntries(
			Array.from({ length: count }, (_, i) => [`loud:${name}${i}.mp3|9`, [-9.5, -0.3]]),
		);
		const files = new Map();
		studio = page({ state, files });
		await studio.until('typeof booted!=="undefined"&&booted');
		while (!files.has("facts") || (await studio.run(() => pendingSaves))) await studio.wait(20);
		const [inProject, known] = await studio.run(() => [
			Object.keys(project).filter((key) => key.startsWith("loud:")).length,
			loudnessFor(Object.keys(songFactsKept.loudness)[0]),
		]);
		assert.deepEqual([inProject, known], [left, [-9.5, -0.3]]);
	}
});
/** A linked folder whose one song is starred, before what lies at its place changes. */
const starred = async (seconds) => {
	studio.close();
	const song = { size: 1000, seconds };
	const music = {
		list: async () => ({ dirs: [], files: [{ name: "a.wav", size: song.size, type: "audio/wav" }] }),
		read: async () => toneWav(0.3, song.seconds),
	};
	studio = page({ state: { "dir:r": { path: "r", name: "r", ord: 1 } }, music });
	await studio.until('typeof booted!=="undefined"&&booted&&analysisOf(folderSongs[0])?.dur');
	await studio.run(() => setSongStats([folderSongs[0]], { r: 5 }));
	return song;
};
const readAgain = () =>
	studio.run(async () => {
		await readLinkedFolders();
		const isRead = () => analysisOf(folderSongs[0])?.dur && !studying && !pendingSaves;
		while (!isRead()) await new Promise((resolve) => setTimeout(resolve, 20));
		return [songStats(folderSongs[0]).r ?? 0, Object.keys(project).filter((key) => key.startsWith("stat:"))];
	});
it("keeps a song's stars when another app has written its tags", async () => {
	const song = await starred(3);
	song.size = 1200;
	assert.deepEqual(await readAgain(), [5, ["stat:a.wav|1200"]]);
});
it("gives a song's stars to no other recording in its place", async () => {
	const song = await starred(3);
	Object.assign(song, { size: 1200, seconds: 6 });
	assert.deepEqual(await readAgain(), [0, ["stat:a.wav|1000"]]);
});
it("gives a song's stars to nothing in its place when this browser never knew how long it was", async () => {
	studio.close();
	// This browser saw the folder, and was closed before it had analysed the song. The stars were given in another.
	const places = new Blob([JSON.stringify({ analyses: {}, places: { "m:r/a.wav": "a.wav|1000" } })]);
	const files = new Map([
		["facts", { id: "facts", name: "facts.json", type: "", use: "print", added: 1, blob: places }],
	]);
	const music = {
		list: async () => ({ dirs: [], files: [{ name: "a.wav", size: 1200, type: "audio/wav" }] }),
		read: async () => toneWav(0.3, 6),
	};
	const state = { "dir:r": { path: "r", name: "r", ord: 1 }, "stat:a.wav|1000": { r: 5 } };
	studio = page({ state, files, music });
	await studio.until('typeof booted!=="undefined"&&booted&&analysisOf(folderSongs[0])?.dur&&!studying&&!pendingSaves');
	assert.deepEqual(await studio.run(() => Object.keys(project).filter((key) => key.startsWith("stat:"))), [
		"stat:a.wav|1000",
	]);
});
it("leaves a song its stars when only its copy in a folder was changed", async () => {
	const song = await starred(3);
	await studio.run(() => localSongs.push({ id: "copy", name: "a", file: { name: "a.wav", size: 1000 }, dud: true }));
	song.size = 1200;
	assert.deepEqual(await readAgain(), [0, ["stat:a.wav|1000"]]);
});
it("knows a song again whose tags were written here", async () => {
	const songs = await studio.run(async () => {
		const add = () => addFiles([new File(["x"], "a.mp3", { type: "audio/mpeg" })]);
		await add();
		localSongs[0].file = { ...localSongs[0].file, name: "a.mp3", size: 26 };
		await add();
		return localSongs.map((song) => song.file.size);
	});
	assert.deepEqual(songs, [26]);
});
it("deletes a mix of this session with its file", async () => {
	const removed = await studio.run(async () => {
		const removed = [];
		pi.files.remove = async (id) => removed.push(id);
		const mix = { id: "mix1", name: "ミックス 1", bpm: 90, kept: true, file: undefined };
		localSongs.unshift(mix);
		const deleting = removeSong(mix);
		// The question comes once the songs kept here were looked through for the one to delete.
		while (!$("sure").open) await new Promise((resolve) => setTimeout(resolve, 5));
		$("sureY").click();
		await deleting;
		return removed;
	});
	assert.deepEqual(removed, ["mix1"]);
});
it("opens no other song while the present one can't be listed", async () => {
	await studio.run(async () => {
		await commit({
			"trk:t": { name: "MINE", ord: 1 },
			"clip:c": { trk: "t", at: 0, len: 4, src: { t: "hit", k: "kick" } },
		});
		const { change } = pi.state;
		pi.state.change = async (edit) => {
			const draft = structuredClone(project);
			edit(draft);
			if (Object.keys(draft).some((key) => key.startsWith("proj:"))) throw new Error("テスト拒否");
			return change(edit);
		};
	});
	await openFile(projectFile({ "trk:q": { name: "THEIRS", ord: 1 } }));
	assert.deepEqual(await studio.run(() => tracks().map((one) => one.name)), ["MINE"]);
	assert.match(studio.$("msg").textContent, /保存できません/);
});
/** How many stars the first row of the song list shows. */
const starsShown = () => studio.run(() => $("list").firstElementChild.querySelectorAll(".stars .lit").length);
it("draws the song list again only when something it shows has changed", async () => {
	const [stayed, replaced] = await studio.run(async () => {
		showPage("dj");
		const row = $("list").firstElementChild;
		await commit({ swing: 30 });
		const stayed = $("list").firstElementChild === row;
		await rateSong([shownSongs[0]], 4);
		return [stayed, $("list").firstElementChild !== row];
	});
	assert.deepEqual([stayed, replaced, await starsShown()], [true, true, 4]);
});
it("leaves the song list alone while another page is shown, and draws it when the DJ page is", async () => {
	await studio.run(async () => {
		showPage("dj");
		showPage("daw");
		await rateSong([shownSongs[0]], 5);
	});
	assert.equal(await starsShown(), 0);
	await studio.run(() => showPage("dj"));
	assert.equal(await starsShown(), 5);
});
it("gives a file that is added again the place it had in playlists", async () => {
	const ids = await studio.run(async () => {
		const add = async () => {
			await addFiles([new File(["x"], "a.mp3", { type: "audio/mpeg" })]);
			return localSongs.shift().id;
		};
		return [await add(), await add()];
	});
	assert.equal(ids[0], ids[1]);
});
it("gives a file the id on the page that Pi's file viewer keeps it under", async () => {
	// The viewer (`view/pi-integration.tsx`) keeps a song under `songFileId`: one song, however it came to the shelf.
	const id = await studio.run(async () => {
		await addFiles([new File(["x"], "a.mp3", { type: "audio/mpeg" })]);
		return localSongs[0].id;
	});
	assert.equal(id, songFileId("a.mp3", 1));
});
it("looks for samples anew in a song whose beats were set by hand since", async () => {
	const tempos = await studio.run(async () => {
		const tone = Float32Array.from({ length: 44100 * 14 }, (_, i) =>
			i % 22050 < 2000 ? Math.sin(i * 0.05) * 0.5 : 0,
		);
		const song = {
			id: "file-tone",
			name: "tone",
			file: new File([encodeWav(asMonoBuffer(tone, 44100))], "tone.wav"),
		};
		localSongs.push(song);
		const foundAt = async (bpm) => {
			await commit({ [fixKey(song)]: { bpm, off: 0, grid: 4, sure: true } }, false);
			songCache.delete(song);
			return (await findSongSamples(song)).bpm;
		};
		return [await foundAt(120), await foundAt(100)];
	});
	assert.deepEqual(tempos, [120, 100]);
});
/** Drops a file on the window, on the page that is shown. */
const drop = (page, wav = false) =>
	studio.run(
		([page, wav]) => {
			showPage(page);
			const sound = wav ? encodeWav(asMonoBuffer(new Float32Array(4410).fill(0.2), 44100)) : "x";
			const event = new Event("drop", { bubbles: true, cancelable: true });
			event.dataTransfer = { types: ["Files"], files: [new File([sound], "Dropped.wav", { type: "audio/wav" })] };
			document.body.dispatchEvent(event);
		},
		[page, wav],
	);
it("adds a file dropped on the home page to the songs, and says where it went", async () => {
	await drop("home");
	await studio.until('/DJ/.test($("msg").textContent)');
	assert.deepEqual(await studio.run(() => [localSongs.map((song) => song.name), project["pad:0"] ?? null]), [
		["Dropped"],
		null,
	]);
});
it("puts a file dropped on the sampler on the chosen pad", async () => {
	await drop("pads", true);
	await studio.until('project["pad:0"]');
	assert.deepEqual(await studio.run(() => [project["pad:0"].name, project["pad:0"].src.t, localSongs.length]), [
		"Dropped",
		"file",
		0,
	]);
});
it("leaves marked text that is dragged into a field to the browser", async () => {
	const taken = await studio.run(() =>
		["dragover", "drop"].map((kind) => {
			const event = new Event(kind, { bubbles: true, cancelable: true });
			event.dataTransfer = { types: ["text/plain"], files: [] };
			$("airSay").dispatchEvent(event);
			return event.defaultPrevented;
		}),
	);
	assert.deepEqual(taken, [false, false]);
});
it("finds the sounds nothing uses, and leaves everything else", async () => {
	studio.close();
	const old = Date.now() - 30 * 864e5;
	const file = (id, use, text = "x", added = old) => [
		id,
		{ id, name: id, type: "", use, added, blob: new Blob([text]) },
	];
	const files = new Map([
		file("used-clip", "clip"),
		file("lost-clip", "clip"),
		file("saved-clip", "clip"),
		file("sung:1:0", "clip"),
		file("fp:gone.mp3|1", "print"),
		file("proj:A", "project", '{"clip:x":{"src":{"t":"file","id":"saved-clip"}}}'),
		file("proj:gone", "project"),
		file("ver:v1", "project"),
		file("ver:gone", "project"),
		file("memo1", "memo"),
	]);
	const state = {
		"clip:c": { trk: "t", at: 0, len: 4, src: { t: "file", id: "used-clip" } },
		"proj:A": { name: "A" },
		"ver:A": [{ id: "v1", at: 1 }],
	};
	studio = page({ state, files });
	await studio.until('typeof booted!=="undefined"&&booted');
	assert.deepEqual(await studio.run(async () => (await unusedSounds()).map(({ id }) => id)), ["lost-clip"]);
});
it("keeps the sound of a clip that undo would bring back", async () => {
	studio.close();
	const id = "cut-clip";
	const files = new Map([[id, { id, name: id, type: "", use: "clip", added: 1, blob: new Blob(["x"]) }]]);
	studio = page({ state: { "clip:c": { trk: "t", at: 0, len: 4, src: { t: "file", id } } }, files });
	await studio.until('typeof booted!=="undefined"&&booted');
	const unused = await studio.run(async () => {
		await commit({ "clip:c": null });
		return unusedSounds();
	});
	assert.deepEqual(unused, []);
});
/** A studio where a recording and a song of the list are used by the song in work, a saved song and an earlier version. */
const withUsedSounds = async () => {
	studio.close();
	const file = (id, use, text = "x") => [id, { id, name: id, type: "", use, added: 1, blob: new Blob([text]) }];
	const uses = '{"pad:3":{"src":{"t":"file","id":"m1"}},"clip:c":{"src":{"t":"slice","track":"file9"}}}';
	const files = new Map([
		file("m1", "memo"),
		file("file9", "library"),
		file("proj:A", "project", uses),
		file("proj:B", "project"),
		file("ver:v1", "project", uses),
	]);
	const state = {
		"memo:m1": { name: "鼻歌", at: 1 },
		"pad:14": { name: "鼻歌", src: { t: "file", id: "m1" }, vol: 0.8, mode: "one" },
		"clip:c": { trk: "t", at: 0, len: 4, src: { t: "slice", track: "file9", a: 0, b: 1 } },
		"proj:A": { name: "夜の曲" },
		"proj:B": { name: "朝の曲" },
	};
	studio = page({ state, files });
	await studio.until('typeof booted!=="undefined"&&booted');
};
/** What the page asks before it deletes, answered with no. */
const askedBefore = (deleting) =>
	studio.run(async (deleting) => {
		const done = new Function(`return ${deleting}`)();
		while (!$("sure").open) await new Promise((resolve) => setTimeout(resolve, 5));
		const asked = $("sureT").textContent;
		$("sureN").click();
		await done;
		return asked;
	}, deleting);
it("names the songs that use a recording before it is deleted", async () => {
	await withUsedSounds();
	const asked = await askedBefore('removeNote({ kind: "memo", item: { id: "m1" }, key: "memo:m1", title: "鼻歌" })');
	assert.match(asked, /「鼻歌」は、今の曲、作った曲「夜の曲」、曲の前の版で使っています/);
	assert.doesNotMatch(asked, /朝の曲/);
});
it("names the songs that use a song of the list before it is deleted", async () => {
	await withUsedSounds();
	const asked = await askedBefore('removeSong(localSongs.find((song) => song.id === "file9"))');
	assert.match(asked, /は、今の曲、作った曲「夜の曲」、曲の前の版で使っています/);
});
it("names the songs that use a song of patterns before it is deleted", async () => {
	studio.close();
	const part = { trk: "t", at: 0, len: 4, src: { t: "part", track: "riddim", part: "bass" } };
	const blob = new Blob([JSON.stringify({ "clip:c": part })]);
	const files = new Map([["proj:A", { id: "proj:A", name: "A", type: "", use: "project", added: 1, blob }]]);
	const state = { "track:riddim": { name: "Riddim", bpm: 90 }, "clip:c": part, "proj:A": { name: "夜の曲" } };
	studio = page({ state, files });
	await studio.until('typeof booted!=="undefined"&&booted');
	const asked = await askedBefore(
		'(sheetSongs = projectSongs.filter((song) => song.id === "riddim")) && $("sgDel").onclick()',
	);
	assert.match(asked, /「Riddim」は、今の曲、作った曲「夜の曲」で使っています/);
});
// What a yes loses for good, or changes in a file: [what, how the page comes to ask].
for (const [what, asking] of [
	["a recording", 'removeNote({ kind: "memo", item: { id: "m1" }, key: "memo:m1", title: "鼻歌" })'],
	["a song of the list", 'removeSong(localSongs.find((song) => song.id === "song.mp3"))'],
	["the sounds nothing uses", '$("bTidy").onclick()'],
	["a saved song", 'deleteProject({ ...project["proj:A"], id: "A" })'],
	["a lyric", '((currentLyricId = "l"), $("lyDel").onclick())'],
	["a song's tags", 'writeManyTags([localSongs.find((song) => song.id === "song.mp3")], () => ({ title: "x" }))'],
])
	it(`leaves ${what} alone when the person says no`, async () => {
		studio.close();
		const sound = new Uint8Array([0xff, 0xfb, 0x90, 0]); // As an MP3 without a tag begins.
		const file = (id, use) => [id, { id, name: id, type: "", use, added: 1, blob: new Blob([sound]) }];
		const files = new Map([
			file("m1", "memo"),
			file("song.mp3", "library"),
			file("lost", "clip"),
			file("proj:A", "project"),
		]);
		const state = {
			"memo:m1": { name: "鼻歌", at: 1 },
			"proj:A": { name: "夜の曲" },
			"lyric:l": { title: "雨", body: "la" },
		};
		studio = page({ state, files });
		await studio.until('typeof booted!=="undefined"&&booted');
		const before = Object.fromEntries([...files].map(([id, { blob }]) => [id, blob]));
		await askedBefore(asking);
		for (const [id, blob] of Object.entries(before)) assert.equal(files.get(id)?.blob, blob, id);
		assert.deepEqual(
			await studio.run((keys) => Object.fromEntries(keys.map((key) => [key, project[key]])), Object.keys(state)),
			state,
		);
		assert.equal(await studio.run(() => localSongs.length), 1);
	});
it("plays every other step later by the swing", async () => {
	const [straight, swung] = await studio.run(async () => {
		const secondStep = async (swing) => {
			const pads = { 0: { src: { t: "hit", k: "hat" }, vol: 1, pitch: 0, start: 0, end: 1, mode: "one" } };
			const src = { t: "seq", bars: 1, swing, pads, steps: { 0: ".x.............." } };
			const samples = (await ensureSource(src)).buffer.getChannelData(0);
			return samples.findIndex((sample) => Math.abs(sample) > 0.01) / SAMPLE_RATE;
		};
		await commit({ bpm: 120 });
		return [await secondStep(0), await secondStep(40)];
	});
	near(straight, 0.125, 0.005, "the second step");
	near(swung - straight, 0.05, 0.001, "40% of a step");
});
const pressUndo = () =>
	studio.run(async () => {
		showPage("daw");
		document.body.dispatchEvent(
			new KeyboardEvent("keydown", { key: "z", code: "KeyZ", metaKey: true, bubbles: true }),
		);
		while (pendingSaves) await new Promise((resolve) => setTimeout(resolve, 5));
		return project.bpm;
	});
/** A song that is one clip, as keys of the project. */
const oneClip = (kind, more = {}) => ({
	"trk:t": { name: "ドラム", ord: 1 },
	"clip:c": { trk: "t", at: 0, len: 4, off: 0, name: kind, src: { t: "hit", k: kind } },
	...more,
});
/** The text of a kept song's file. */
const keptText = (id) => studio.run(async (id) => (await (await pi.files.get("proj:" + id))?.text()) ?? null, id);
it("keeps a song by itself once its changes have come to rest", async () => {
	const lists = await studio.run(async (song) => {
		await commit(song);
		await keepSongInWork(1000);
		const atOnce = savedProjects().length;
		await commit({ bpm: 91 });
		await keepSongInWork(3900);
		const whileWorking = savedProjects().length;
		await keepSongInWork(3900 + KEEP_AFTER);
		return [atOnce, whileWorking, savedProjects().map(({ bpm }) => bpm)];
	}, oneClip("kick"));
	assert.deepEqual(lists, [0, 0, [91]]);
	assert.match(await keptText(await studio.run(() => project.proj.id)), /"kick"/);
});
it("keeps a song that is changed without a rest within a minute", async () => {
	const kept = await studio.run(async (song) => {
		await keepSongInWork(0);
		for (let second = 1; second <= 60; second++) {
			await commit({ ...song, bpm: 80 + second });
			await keepSongInWork(second * 1000);
		}
		return savedProjects().length;
	}, oneClip("kick"));
	assert.equal(kept, 1);
});
it("lists nothing while there is nothing in the song", async () => {
	const kept = await studio.run(async () => {
		await commit({ bpm: 91, proj: { id: "E", name: "空" } });
		await keepSongInWork(0);
		await keepSongInWork(KEEP_AT_LEAST_EVERY * 2);
		return savedProjects().length;
	});
	assert.equal(kept, 0);
});
it("leaves the kept song as it was when all of it is deleted", async () => {
	const kept = await studio.run(async (song) => {
		await commit({ ...song, proj: { id: "P", name: "P" } });
		await saveProject();
		await commit({ "clip:c": null, "trk:t": null });
		await keepSongInWork(0);
		await keepSongInWork(KEEP_AT_LEAST_EVERY * 2);
		return (await pi.files.get("proj:P")).text();
	}, oneClip("kick"));
	assert.match(kept, /"kick"/);
});
it("puts no song into another's file when another is opened while one is being kept", async () => {
	await studio.run(
		async ([one, other]) => {
			await commit({ ...one, proj: { id: "ONE", name: "一" } });
			const { put } = pi.files;
			let go;
			pi.files.put = async (...file) => {
				await new Promise((resolve) => (go = resolve));
				return put(...file);
			};
			const keeping = saveProject();
			while (!go) await new Promise((resolve) => setTimeout(resolve, 5));
			pi.files.put = put;
			// As another page opens another song at this moment.
			await pi.state.change((draft) => {
				for (const key of Object.keys(draft)) delete draft[key];
				Object.assign(draft, other, { proj: { id: "TWO", name: "二" } });
			});
			go();
			await keeping;
			await saveProject();
		},
		[oneClip("kick"), oneClip("snare")],
	);
	assert.equal(await studio.run(() => project.proj.id), "TWO");
	assert.match(await keptText("ONE"), /"kick"/);
	assert.match(await keptText("TWO"), /"snare"/);
});
it("ends with the newest text when a song is kept twice at once", async () => {
	const [text, marked] = await studio.run(async (song) => {
		await commit({ ...song, proj: { id: "P", name: "P" } });
		const { put } = pi.files;
		let slow = 30;
		pi.files.put = async (...file) => {
			const wait = slow;
			slow = 0;
			await new Promise((resolve) => setTimeout(resolve, wait));
			return put(...file);
		};
		const first = saveProject();
		await commit({ bpm: 133 });
		await Promise.all([first, saveProject()]);
		const text = await (await pi.files.get("proj:P")).text();
		return [text, project["proj:P"].mark === shortDigest(text)];
	}, oneClip("kick"));
	assert.match(text, /"bpm":133/);
	assert.equal(marked, true);
});
it("says once that a song can't be kept, and keeps it when it can again", async () => {
	const said = await studio.run(async (song) => {
		const { put } = pi.files;
		pi.files.put = async () => {
			throw new Error("満杯");
		};
		const said = [];
		await commit(song);
		for (const time of [0, 4000, 130_000, 200_000]) {
			$("msg").textContent = "";
			if (time === 200_000) pi.files.put = put;
			await keepSongInWork(time);
			said.push($("msg").textContent);
		}
		return [said, savedProjects().length];
	}, oneClip("kick"));
	assert.deepEqual(said, [["", "「名前のない曲」を曲の一覧に残せませんでした。満杯", "", ""], 1]);
});
it("changes nothing of a song's entry when the song was only opened", async () => {
	const [before, after] = await studio.run(
		async ([one, other]) => {
			await commit({ ...one, proj: { id: "ONE", name: "一" } });
			await saveProject();
			await swapProject({ ...other, proj: { id: "TWO", name: "二" } });
			await saveProject();
			const entry = () => JSON.stringify(project["proj:ONE"]);
			const before = entry();
			await openProject({ ...project["proj:ONE"], id: "ONE" });
			await keepSongInWork(0);
			await keepSongInWork(KEEP_AT_LEAST_EVERY * 2);
			await openProject({ ...project["proj:TWO"], id: "TWO" });
			return [before, entry()];
		},
		[oneClip("kick"), oneClip("snare")],
	);
	assert.equal(after, before);
});
it("keeps a song under its new name", async () => {
	const names = await studio.run(async (song) => {
		await commit({ ...song, proj: { id: "P", name: "古い名前" } });
		await saveProject();
		await commit({ proj: { ...project.proj, name: "新しい名前" } }, false);
		await keepSongInWork(0);
		await keepSongInWork(KEEP_AT_LEAST_EVERY * 2);
		return savedProjects().map(({ name }) => name);
	}, oneClip("kick"));
	assert.deepEqual(names, ["新しい名前"]);
});
it("brings a composed song back with what was done to it after it was opened from the list", async () => {
	const names = await studio.run(async () => {
		openComposePanel();
		await makeTakes();
		const first = project.proj.id;
		const add = (name) =>
			commit({ ["clip:" + name]: { trk: tracks()[0].id, at: 0, len: 4, name, src: { t: "hit", k: "kick" } } });
		await add("mine");
		await openTake(1);
		await openProject({ ...project["proj:" + first], id: first });
		await add("later");
		await startNewSongForTest();
		await openTake(0);
		stopDaw();
		return ["mine", "later"].filter((name) => project["clip:" + name]);
		async function startNewSongForTest() {
			await saveProject();
			await swapProject({ proj: { id: "N", name: "新" } });
		}
	});
	assert.deepEqual(names, ["mine", "later"]);
});
it("deletes the song in work with its yes, and leaves an empty one", async () => {
	const left = await studio.run(async (song) => {
		await commit({ ...song, proj: { id: "P", name: "P" } });
		await saveProject();
		const deleting = deleteProject(savedProjects()[0]);
		while (!$("sure").open) await new Promise((resolve) => setTimeout(resolve, 5));
		$("sureY").click();
		await deleting;
		await undoChange();
		return [savedProjects().length, clips().length, await pi.files.get("proj:P")];
	}, oneClip("kick"));
	assert.deepEqual(left, [0, 0, null]);
});
it("undoes within the song in work only, and in each song what was done to it", async () => {
	const seen = await studio.run(
		async ([one, other]) => {
			await commit({ ...one, proj: { id: "ONE", name: "一" } }, false);
			await commit({ bpm: 91 });
			await commit({ bpm: 92 });
			await saveProject();
			await swapProject({ ...other, bpm: 120, proj: { id: "TWO", name: "二" } });
			await undoChange();
			const seen = [[project.proj.id, project.bpm]];
			await commit({ bpm: 121 });
			await undoChange();
			await undoChange();
			seen.push([project.proj.id, project.bpm]);
			await openProject({ ...project["proj:ONE"], id: "ONE" });
			await undoChange();
			seen.push([project.proj.id, project.bpm]);
			return seen;
		},
		[oneClip("kick"), oneClip("snare")],
	);
	assert.deepEqual(seen, [
		["TWO", 120],
		["TWO", 120],
		["ONE", 91],
	]);
});
it("undoes what was done to a song before it had a name", async () => {
	const bpm = await studio.run(async (song) => {
		await commit({ ...song, bpm: 90 });
		await commit({ bpm: 100 });
		await saveProject();
		await undoChange();
		return project.bpm;
	}, oneClip("kick"));
	assert.equal(bpm, 90);
});
it("undoes also at the very moment a song gets its id", async () => {
	const bpm = await studio.run(async (song) => {
		await commit({ ...song, bpm: 90 });
		await commit({ bpm: 100 });
		const { change } = pi.state;
		pi.state.change = async (edit) => {
			const done = change(edit);
			await new Promise((resolve) => setTimeout(resolve, 30));
			return done;
		};
		const saving = saveProject();
		await undoChange();
		await saving;
		return project.bpm;
	}, oneClip("kick"));
	assert.equal(bpm, 90);
});
it("says what undo and redo took back, and what they would", async () => {
	const said = await studio.run(async (song) => {
		await commit(song);
		const clip = project["clip:c"];
		const said = [];
		const undoIt = async () => {
			await undoChange();
			said.push($("msg").textContent);
		};
		await commit({ "clip:c": { ...clip, at: 8 } });
		await undoIt();
		await redoChange();
		said.push($("msg").textContent);
		await commit({ "clip:c": { ...clip, len: 2 }, "clip:d": { ...clip, at: 2, len: 2 } });
		await undoIt();
		await commit({ "clip:c": null });
		said.push(document.querySelector('[data-e="undo"]').title);
		await undoIt();
		await commit({ "seq:0": "x..............." });
		await undoIt();
		return said;
	}, oneClip("kick"));
	assert.deepEqual(said, [
		"元に戻しました: 「kick」を動かす",
		"やり直しました: 「kick」を動かす",
		"元に戻しました: 「kick」を分ける",
		"元に戻す: 「kick」を消す (⌘Z)",
		"元に戻しました: 「kick」を消す",
		"元に戻しました: パターンを変える",
	]);
});
it("makes a one drop and plays it with the first press on an empty home page", async () => {
	const heard = await studio.run(async () => {
		showPage("home");
		$("hActs").querySelector("button").click();
		while (!daw.playing) await new Promise((resolve) => setTimeout(resolve, 5));
		const heard = [currentPage, project.made.plan.genre, $("hName").textContent === project.proj.name];
		stopDaw();
		return heard;
	});
	assert.deepEqual(heard, ["home", "onedrop", true]);
});
it("plays a song of the list where one is, and opens it in the DAW by its name", async () => {
	const pages = await studio.run(
		async ([one, other]) => {
			await commit({ ...one, proj: { id: "ONE", name: "一" } });
			await saveProject();
			await swapProject({ ...other, proj: { id: "TWO", name: "二" } });
			showPage("home");
			const row = () => [...$("hList").children].find((row) => row.textContent.includes("一"));
			row().firstElementChild.click();
			while (!daw.playing) await new Promise((resolve) => setTimeout(resolve, 5));
			const pages = [[currentPage, project.proj.id]];
			row().firstElementChild.click();
			pages.push([daw.playing]);
			row().querySelector(".arn").click();
			pages.push([currentPage]);
			return pages;
		},
		[oneClip("kick"), oneClip("snare")],
	);
	assert.deepEqual(pages, [["home", "ONE"], [false], ["daw"]]);
});
it("lists the song in work from its first clip on", async () => {
	const rows = await studio.run(async (song) => {
		showPage("home");
		const rows = [$("hList").childElementCount];
		await commit(song);
		renderHome();
		rows.push($("hList").textContent);
		return rows;
	}, oneClip("kick"));
	assert.equal(rows[0], 0);
	assert.match(rows[1], /名前のない曲/);
});
const pickBeat = (name) =>
	studio.run(async (name) => {
		$("sPre").value = name;
		$("sPre").onchange({ target: $("sPre") });
		$("msg").textContent = "";
		while (!$("msg").textContent) await new Promise((resolve) => setTimeout(resolve, 5));
		const heard = [project.bpm, samplerState.playing, sequenceOf(0).slice(0, 16)];
		stopSequence();
		return heard;
	}, name);
it("plays a chosen beat at once, at the tempo of its music", async () => {
	assert.deepEqual(await pickBeat("ワンドロップ"), [75, true, "........X......."]);
});
it("leaves a song its tempo when a beat is chosen, and puts all back with one undo", async () => {
	await studio.run((song) => commit({ ...song, bpm: 88, "seq:0": "x..............." }), oneClip("kick"));
	assert.equal((await pickBeat("ハウス"))[0], 88);
	await studio.run(() => undoChange());
	assert.equal(await studio.run(() => project["seq:0"]), "x...............");
});
it("starts no beat over other music", async () => {
	await studio.run(() => {
		macState.now = { player: { status: "playing" } };
	});
	assert.equal((await pickBeat("ワンドロップ"))[1], false);
});
/** The names of what the finder shows for a query, without the row for Pi. */
const foundFor = (query) =>
	studio.run(
		(query) =>
			finderRows(query)
				.slice(0, -1)
				.map((row) => row.name),
		query,
	);
for (const [query, name] of [
	["テンポ", "テンポを変える"],
	["BPM", "テンポを変える"],
	["レゲエ", "レゲエ（ワンドロップ）の曲を作る"],
	["ループ", "繰り返して流す（ループ）"],
	["マイク", "声を録る"],
	["消す", "選んだクリップを消す"],
	["保存", "いまの曲を版として残す"],
	["声を録りたい", "声を録る"],
	["record my voice", "声を録る"],
	["how do I change the tempo", "テンポを変える"],
	["擦る", "擦る、パッド、つまみ"],
])
	it(`finds "${name}" by "${query}"`, async () => {
		const found = await foundFor(query);
		assert.ok(found.includes(name), found.join(", "));
	});
it("shows only what a query names in full, where something does", async () => {
	const found = await foundFor("ボイスメモ アイデア");
	assert.deepEqual(found, ["メモ"]);
	assert.deepEqual(await foundFor("ぬるぽがっ"), []);
});
/** Presses a key anywhere on the page. */
const pressKey = (code, more = {}) =>
	studio.run(
		async ([code, more]) => {
			document.body.dispatchEvent(new KeyboardEvent("keydown", { code, bubbles: true, cancelable: true, ...more }));
			while (pendingSaves) await new Promise((resolve) => setTimeout(resolve, 5));
		},
		[code, more],
	);
it("changes pages with ⌘1 to ⌘6, also while something is written", async () => {
	await pressKey("Digit4", { metaKey: true });
	assert.equal(await studio.run(() => currentPage), "pads");
	await studio.run(() => {
		showPage("voice");
		$("idF").dispatchEvent(new KeyboardEvent("keydown", { code: "Digit2", ctrlKey: true, bubbles: true }));
	});
	assert.equal(await studio.run(() => currentPage), "dj");
});
it("keeps a version with ⌘S, and none of an empty song", async () => {
	await pressKey("KeyS", { metaKey: true });
	assert.equal(await studio.run(() => songVersions().length), 0);
	await studio.run((song) => commit(song), oneClip("kick"));
	await pressKey("KeyS", { metaKey: true });
	await studio.until("songVersions().length === 1");
});
it("pauses all that plays on the decks with Space, and plays the same on", async () => {
	const playing = () => studio.run(() => [deckA.playing, deckB.playing]);
	await studio.run(() => {
		showPage("dj");
		deckA.play();
		deckB.play();
	});
	await pressKey("Space");
	assert.deepEqual(await playing(), [false, false]);
	await pressKey("Space");
	assert.deepEqual(await playing(), [true, true]);
	await studio.run(() => deckA.pause());
	await pressKey("Space");
	await pressKey("Space");
	assert.deepEqual(await playing(), [false, true]);
});
it("plays a song that is only a beat from the home page, and stops it with Space", async () => {
	await studio.run(async () => {
		await commit({ "seq:0": "x...x...x...x..." });
		showPage("home");
		$("hPlay").click();
	});
	assert.equal(await studio.run(() => samplerState.playing), true);
	await pressKey("Space");
	assert.equal(await studio.run(() => samplerState.playing), false);
});
it("takes one change back with ⌘Z", async () => {
	await studio.run(() => commit({ bpm: 90 }));
	await studio.run(() => commit({ bpm: 120 }));
	assert.equal(await pressUndo(), 90);
});
it("counts nothing as a change that changed nothing", async () => {
	await studio.run(() => commit({ bpm: 90 }));
	await studio.run(() => commit({ bpm: 120 }));
	await studio.run(() => commit({ bpm: 120 }));
	assert.equal(await pressUndo(), 90);
});
it("can still undo what could not be saved undone", async () => {
	await studio.run(() => commit({ bpm: 90 }));
	await studio.run(() => commit({ bpm: 120 }));
	await studio.run(() => {
		window.changeState = pi.state.change;
		pi.state.change = async () => {
			throw new Error("テスト拒否");
		};
	});
	assert.equal(await pressUndo(), 120);
	await studio.run(() => {
		pi.state.change = changeState;
	});
	assert.equal(await pressUndo(), 90);
});
it("keeps both steps when two undone at once could not be saved", async () => {
	for (const bpm of [90, 100, 110]) await studio.run((bpm) => commit({ bpm }), bpm);
	const steps = await studio.run(async () => {
		const { change } = pi.state;
		pi.state.change = async () => {
			await new Promise((resolve) => setTimeout(resolve, 20));
			throw new Error("テスト拒否");
		};
		await Promise.all([undoChange(), undoChange()]);
		pi.state.change = change;
		const steps = [project.bpm];
		for (let i = 0; i < 2; i++) {
			await undoChange();
			steps.push(project.bpm);
		}
		return steps;
	});
	assert.deepEqual(steps, [110, 100, 90]);
});
it("stops a held undo in the vocal editor at what was before it", async () => {
	for (const bpm of [80, 90]) await studio.run((bpm) => commit({ bpm }), bpm);
	const bpm = await studio.run(async () => {
		vocalEditor = { undoFloor: undoStack.at(-1), waiting: [] };
		await commit({ bpm: 100 });
		for (let i = 0; i < 4; i++) undoVocal();
		while (pendingSaves) await new Promise((resolve) => setTimeout(resolve, 5));
		vocalEditor = null;
		return project.bpm;
	});
	assert.equal(bpm, 90);
});
it("goes back to no earlier version while the present song can't be kept", async () => {
	studio.close();
	const old = { "clip:c": { trk: "t", at: 0, len: 4, src: { t: "hit", k: "snare" } } };
	const blob = new Blob([JSON.stringify(old)]);
	const files = new Map([["ver:v", { id: "ver:v", name: "v", type: "", use: "project", added: 1, blob }]]);
	const state = {
		proj: { id: "A", name: "A" },
		"ver:A": [{ id: "v", at: 1 }],
		"clip:c": { trk: "t", at: 0, len: 4, src: { t: "hit", k: "kick" } },
	};
	studio = page({ state, files });
	await studio.until('typeof booted!=="undefined"&&booted');
	const [refused, kind] = await studio.run(async () => {
		const { change } = pi.state;
		pi.state.change = async (edit) => {
			const draft = structuredClone(project);
			edit(draft);
			if (draft["ver:A"].length > 1) throw new Error("テスト拒否");
			return change(edit);
		};
		const refused = await restoreVersion({ id: "v" }).then(
			() => false,
			() => true,
		);
		return [refused, project["clip:c"].src.k];
	});
	assert.deepEqual([refused, kind], [true, "kick"]);
	assert.equal([...files.keys()].filter((id) => id.startsWith("ver:")).length, 1);
});
it("goes on to the other deck when the title bar asks for the next song", async () => {
	const blends = await studio.run(async () => {
		await deckA.load(BUILTIN_SONGS[0]);
		await deckB.load(BUILTIN_SONGS[1]);
		ensureAudio();
		deckA.play();
		await PI_ACTIONS.next();
		const begun = [deckB.playing, !!activeFade];
		stopAutoMix();
		for (const deck of [deckA, deckB]) deck.pause();
		return begun;
	});
	assert.deepEqual(blends, [true, true]);
});
it("goes on connecting a stream again when one try could not be recorded", async () => {
	const [triedAgain, on] = await studio.run(async () => {
		pi.desk = async () => ({});
		window.MediaRecorder = class {
			static isTypeSupported = () => true;
			constructor() {
				throw new Error("no recorder");
			}
		};
		// The waits between the tries are not what this is about.
		const { setTimeout: wait } = window;
		window.setTimeout = (after) => wait(after, 0);
		Object.assign(castState, { on: true, to: "rtmp://example.invalid/live", tries: 0 });
		reconnectCast();
		for (let i = 0; i < 200 && castState.tries < 3; i++) await new Promise((resolve) => wait(resolve, 5));
		window.setTimeout = wait;
		const seen = [castState.tries >= 3, castState.on];
		haltCastRecorder();
		return seen;
	});
	assert.deepEqual([triedAgain, on], [true, true]);
});
it("goes on sending a stream that broke off once", async () => {
	const seen = await studio.run(async () => {
		// The Mac as `mac/broadcast.ts` has it: busy while a stream runs, and "failed" to every piece of one that broke.
		const mac = { status: "idle", starts: 0, refused: 0, pieces: 0 };
		const now = () => ({ status: mac.status, seconds: 1, kbps: 100, words: "", to: "host" });
		pi.desk = async (name) => {
			if (name !== "castStart") return now();
			if (mac.status === "live") {
				mac.refused++;
				throw new Error("busy");
			}
			mac.status = "live";
			mac.starts++;
			mac.pieces = 0;
			return now();
		};
		pi.cast = async () => {
			if (mac.status === "live") mac.pieces++;
			return now();
		};
		const recording = new Set();
		window.MediaStream = class {};
		window.MediaRecorder = class {
			static isTypeSupported = () => true;
			state = "inactive";
			start() {
				this.state = "recording";
				recording.add(this);
				this.pieces = setInterval(() => this.ondataavailable?.({ data: new Blob(["piece"]) }), 5);
			}
			stop() {
				this.state = "inactive";
				recording.delete(this);
				clearInterval(this.pieces);
				// A recorder hands out what it still holds after it was stopped.
				Promise.resolve().then(() => this.ondataavailable?.({ data: new Blob(["rest"]) }));
			}
		};
		ensureAudio();
		const engine = audioCtx;
		audioCtx = new Proxy(engine, {
			get: (context, key) =>
				key === "createMediaStreamDestination"
					? () => ({ stream: { getAudioTracks: () => [] } })
					: typeof context[key] === "function"
						? context[key].bind(context)
						: context[key],
		});
		const recorded = routing.recOut;
		routing.recOut = { connect() {}, disconnect() {} };
		// The waits between the tries are not what this is about.
		const { setTimeout: wait } = window;
		window.setTimeout = (after, ms, ...more) => wait(after, ms >= 1000 ? 0 : ms, ...more);
		const until = async (done) => {
			for (let i = 0; i < 400 && !done(); i++) await new Promise((resolve) => wait(resolve, 5));
		};
		Object.assign(castState, { to: "rtmp://example.invalid/live", tries: 0, video: false });
		await startCast();
		await until(() => mac.pieces >= 2);
		mac.status = "failed";
		await until(() => mac.refused > 0 || (mac.starts === 2 && mac.pieces >= 5));
		const seen = { starts: mac.starts, refused: mac.refused, recording: recording.size, on: castState.on };
		await endCast();
		window.setTimeout = wait;
		audioCtx = engine;
		routing.recOut = recorded;
		return { ...seen, addressKept: castState.to };
	});
	assert.deepEqual(seen, { starts: 2, refused: 0, recording: 1, on: true, addressKept: "" });
});
it("keeps what was chosen for a broadcast while its panel is closed", async () => {
	const chosen = await studio.run(() => {
		const choice = () => $("fineC").querySelector('select[aria-label="番組も一緒に"]');
		showPage("air");
		openCastPanel();
		choice().value = "0";
		choice().dispatchEvent(new Event("change"));
		closeFinePanel();
		openCastPanel();
		const { value } = choice();
		closeFinePanel();
		return value;
	});
	assert.equal(chosen, "0");
});
it("keeps a gate chopping for as long as it stays on", async () => {
	await studio.ev(`
		testClock.held = performance.now();
		await deckA.load(BUILTIN_SONGS[0]);
		ensureAudio();
		deckA.play();
		testClock.held += 1000;
		const gate = deckA.n.gate.gain;
		const { setValueAtTime } = gate;
		window.opened = [];
		gate.setValueAtTime = (value, time) => { opened.push(time); return setValueAtTime.call(gate, value, time); };
		window.gateFrom = now();
		startDeckEffect(deckA, 3);
		testClock.held += 31_000;`);
	await studio.until("opened.length > 256");
	const [apart, sixteenth, till] = await studio.run(() => {
		const apart = opened.slice(1).map((time, i) => time - opened[i]);
		const till = opened.at(-1) - gateFrom;
		stopDeckEffect(deckA, 3);
		deckA.pause();
		return [[Math.min(...apart), Math.max(...apart)], 60 / deckA.bpm / 4, till];
	});
	near(apart[0], sixteenth, 1e-4, "the shortest step");
	near(apart[1], sixteenth, 1e-4, "the longest step, also where the steps were laid on");
	assert.ok(till > 60, `it opens for the last time after ${till} s`);
});
it("sets a deck's echo back when its cut to the other deck is stopped", async () => {
	const [set, usual] = await studio.run(async () => {
		await deckA.load(BUILTIN_SONGS[0]);
		await deckB.load(BUILTIN_SONGS[1]);
		ensureAudio();
		deckA.play();
		const set = [];
		const echo = deckA.n.ef.gain;
		const { setTargetAtTime } = echo;
		echo.setTargetAtTime = (value, ...rest) => {
			set.push(value);
			return setTargetAtTime.call(echo, value, ...rest);
		};
		cutWithEcho(deckA, deckB, 1);
		stopAutoMix();
		deckA.pause();
		return [set, djSettings().efb];
	});
	assert.equal(set.length, 2, "turned up, then back");
	assert.equal(set.at(-1), usual);
});
it("stops the MC's voice that sounds and the one waiting behind it", async () => {
	const stopped = await studio.run(async () => {
		ensureAudio();
		const [engine, stopped] = [audioCtx, []];
		let made = 0;
		audioCtx = new Proxy(engine, {
			get(context, key) {
				if (key !== "createBufferSource")
					return typeof context[key] === "function" ? context[key].bind(context) : context[key];
				return () => {
					const [voice, number] = [context.createBufferSource(), ++made];
					const stop = voice.stop.bind(voice);
					voice.stop = () => {
						stopped.push(number);
						stop();
					};
					return voice;
				};
			},
		});
		const words = () => new AudioBuffer({ length: SAMPLE_RATE * 3, numberOfChannels: 1, sampleRate: SAMPLE_RATE });
		await playMcVoice(words(), "いま話している言葉", { soon: 0.1 });
		await playMcVoice(words(), "そのあとに待つ言葉", { soon: 0.1 });
		$("airHu").click();
		audioCtx = engine;
		return stopped;
	});
	assert.deepEqual(stopped, [1, 2]);
});
it("shows the words the MC speaks while others wait behind them", async () => {
	const shown = await studio.run(async () => {
		showPage("air");
		ensureAudio();
		const words = () => new AudioBuffer({ length: SAMPLE_RATE * 3, numberOfChannels: 1, sampleRate: SAMPLE_RATE });
		const begins = await playMcVoice(words(), "いま話している言葉", { soon: 0.05 });
		await playMcVoice(words(), "そのあとに待つ言葉", { soon: 0.05 });
		while (now() < begins + 0.2) await new Promise((resolve) => setTimeout(resolve, 10));
		drawCaption();
		const shown = [$("airCp").textContent, $("airCp").classList.contains("said")];
		silenceMc();
		drawCaption();
		return [...shown, $("airCp").classList.contains("said")];
	});
	assert.deepEqual(shown, ["いま話している言葉", true, false]);
});
it("sounds the horn of its button, also when the show opens without one", async () => {
	const heard = await studio.run(async () => {
		await updateMcSettings({ horn: 0 });
		const [play, duck, heard] = [playBuffer, duckMusic, { horns: 0, turnedDown: 0 }];
		const done = new Promise((resolve) => {
			window.playBuffer = (...sound) => {
				heard.horns++;
				return play(...sound);
			};
			window.duckMusic = (...times) => {
				heard.turnedDown++;
				resolve();
				return duck(...times);
			};
		});
		$("airHo").click();
		await done;
		[window.playBuffer, window.duckMusic] = [play, duck];
		return heard;
	});
	assert.deepEqual(heard, { horns: 1, turnedDown: 1 });
});
it("lists the stations of the search made last, whichever is answered first", async () => {
	const listed = await studio.run(async () => {
		showPage("air");
		const answers = {};
		pi.desk = (name, { query } = {}) =>
			name === "airStations" ? new Promise((answer) => (answers[query] = answer)) : Promise.resolve([]);
		const station = (name) => [{ name, url: "https://example.invalid/" + name, country: "", codec: "", kbps: "" }];
		const [first, last] = [searchStations("reggae"), searchStations("jazz")];
		answers.jazz(station("Jazz FM"));
		await last;
		answers.reggae(station("Reggae FM"));
		await first;
		delete pi.desk;
		return [radioView.words, radioView.found.map((one) => one.name), radioView.asking];
	});
	assert.deepEqual(listed, ["jazz", ["Jazz FM"], false]);
});
it("keeps every favorite station and script line when one more than the list holds is added", async () => {
	const kept = await studio.run(async () => {
		showPage("air");
		const station = (number) => ({ name: "局 " + number, url: "https://example.invalid/" + number });
		const full = Array.from({ length: 60 }, (_, i) => i + 1);
		await commit({ fav: full.map(station), mc: { lines: full.map((number) => "行 " + number) } }, false);
		toggleFavorite(station(61));
		const refusedStation = $("msg").textContent;
		$("airSay").value = "行 61";
		$("airSl").click();
		const kept = [
			favoriteStations()[0].name,
			favoriteStations().length,
			mcSettings().lines[0],
			mcSettings().lines.length,
		];
		return [...kept, refusedStation, $("msg").textContent, $("airSay").value];
	});
	assert.deepEqual(kept.slice(0, 4), ["局 1", 60, "行 1", 60]);
	assert.match(kept[4], /60 局まで/);
	assert.match(kept[5], /60 行まで/);
	assert.equal(kept[6], "行 61", "the line that found no room stays to be used");
});
it("takes a new one-touch word for the MC, also after the last one was removed", async () => {
	const words = await studio.run(async () => {
		showPage("air");
		const answer = async (typed) => {
			for (let i = 0; i < 100 && !$("sure").open; i++) await new Promise((resolve) => setTimeout(resolve, 5));
			$("sureF").value = typed;
			$("sureY").click();
		};
		const chips = () => [...$("airK").children].map((chip) => chip.textContent);
		const settled = async (count) => {
			for (let i = 0; i < 100 && chips().length !== count; i++)
				await new Promise((resolve) => setTimeout(resolve, 5));
			return chips();
		};
		// Every word is emptied, which removes it.
		for (let left = chips().length - 1; left > 0; left--) {
			$("airK").firstChild.dispatchEvent(new Event("contextmenu", { cancelable: true }));
			await answer("");
			await settled(left);
		}
		const none = chips();
		$("airK").lastChild.click();
		await answer("いくぞ！");
		return [none, await settled(2), mcSettings().quick];
	});
	assert.deepEqual(words, [[""], ["いくぞ！", ""], ["いくぞ！"]]);
});
it("passes over a voice of one's own that was deleted since the show chose it", async () => {
	const [songs, told] = await studio.run(async () => {
		await commit({ mc: { talk: "few", own: ["gone"] } });
		await deckA.load(BUILTIN_SONGS[0]);
		ensureAudio();
		deckA.play();
		autoDjOn = true;
		Object.assign(mcState, { on: true, song: null, count: 1 });
		$("msg").textContent = "";
		await tickShow();
		mcState.on = autoDjOn = false;
		deckA.pause();
		return [mcState.count, $("msg").textContent];
	});
	assert.deepEqual([songs, told], [2, ""]);
});
it("lays no sound into another song that was opened while its tempo was sought", async () => {
	const placed = await studio.run(async () => {
		await pi.state.change((song) => Object.assign(song, { proj: { id: "songA", name: "A" } }));
		const buffer = new AudioBuffer({ length: 13 * SAMPLE_RATE, numberOfChannels: 1, sampleRate: SAMPLE_RATE });
		audioFiles.set("long", buffer);
		const placing = placeAudioClip("long", buffer, "long");
		await swapProject({ proj: { id: "songB", name: "B" } });
		await placing;
		return [project.proj.id, clips().length, $("msg").textContent];
	});
	assert.equal(placed[0], "songB");
	assert.equal(placed[1], 0);
	assert.match(placed[2], /別の曲を開いた/);
});
it("masters no silence: nothing would be as loud as wanted, and all that comes later far too loud", async () => {
	const [why, master] = await studio.run(async () => {
		const src = { t: "notes", sound: "lead", bars: 1, notes: [] };
		await commit({
			"trk:t": { name: "t", ord: 0, vol: 0.8 },
			"clip:c": { trk: "t", at: 0, len: 4, off: 0, name: "m", src },
		});
		return [await autoMaster(-14).catch((error) => error.message), project.mst ?? null];
	});
	assert.equal(why, "音がありません。");
	assert.equal(master, null);
});
it("keeps a clip shorter than a beat when it is laid on the grid", async () => {
	const length = await studio.run(async () => {
		const buffer = new AudioBuffer({ length: 0.3 * SAMPLE_RATE, numberOfChannels: 1, sampleRate: SAMPLE_RATE });
		buffer.copyToChannel(
			Float32Array.from({ length: buffer.length }, (_, i) => Math.sin(i / 8) * Math.exp(-i / 4000)),
			0,
		);
		audioFiles.set("shot", buffer);
		const src = { t: "file", id: "shot" };
		await commit({
			"trk:t": { name: "t", ord: 0, vol: 0.8 },
			"clip:c": { trk: "t", at: 0, len: 0.6, off: 0, name: "shot", src },
		});
		showPage("daw");
		daw.sel = "c";
		renderDaw();
		$("cFit").value = "warp";
		await $("cFit").onchange({ target: $("cFit") });
		return project["clip:c"].len * secondsPerBeat();
	});
	assert.ok(Math.abs(length - 0.3) < 0.01, `it is ${length} s long`);
});
it("lays the instruments of a MIDI file with one track on tracks of their own", async () => {
	const sources = await studio.run(async () => {
		// A bass on channel 1 and a hi-hat on channel 10, each a beat long, in the one track of a file of format 0.
		const track = [0, 0x90, 36, 100, 0, 0x99, 42, 100, 96, 0x80, 36, 0, 0, 0x89, 42, 0, 0, 255, 47, 0];
		const bytes = [
			77,
			84,
			104,
			100,
			0,
			0,
			0,
			6,
			0,
			0,
			0,
			1,
			0,
			96,
			77,
			84,
			114,
			107,
			0,
			0,
			0,
			track.length,
			...track,
		];
		await placeMidi(new File([new Uint8Array(bytes)], "one.mid"));
		return clips().map(({ src }) => [src.t, src.sound ?? null, src.steps ?? src.notes]);
	});
	assert.deepEqual(sources, [
		["notes", "bass", [[0, 4, 36, 100]]],
		["seq", null, { 3: "x..............." }],
	]);
});
it("gets a pattern's swing and accents back from its own MIDI file", async () => {
	const back = await studio.run(async () => {
		const hat = { name: "hat", src: { t: "hit", k: "hat" }, vol: 0.8 };
		const out = [];
		for (const swing of [0, 12, 50, 60]) {
			const src = { t: "seq", bars: 1, swing, pads: { 3: hat }, steps: { 3: "xXx.2.ox.x.x...x" } };
			await pi.state.change((song) => {
				for (const key of Object.keys(song)) if (/^(trk|clip):/.test(key)) delete song[key];
				Object.assign(song, { "trk:t": { name: "t", ord: 0, vol: 0.8 } });
				song["clip:c"] = { trk: "t", at: 0, len: 4, off: 0, name: "d", src };
			});
			const file = new File([exportMidi()], "d.mid");
			await commit({ "clip:c": null, "trk:t": null });
			await placeMidi(file);
			const [clip] = clips();
			out.push([clip.src.swing, clip.src.steps[3]]);
		}
		return out;
	});
	// A doubled step is two notes in the file. In a wide swing its second one lies nearer to its own step than to the next.
	assert.deepEqual(back, [
		[0, "xXx.xxox.x.x...x"],
		[12, "xXx.x.ox.x.x...x"],
		[50, "xXx.x.ox.x.x...x"],
		[60, "xXx.x.ox.x.x...x"],
	]);
});
it("plays a mono sound as loud as the same in stereo, and a pad as loud a little off the middle", async () => {
	const [mono, stereo, middle, aside] = await studio.run(async () => {
		const loud = (buffer) => {
			let sum = 0;
			for (let c = 0; c < 2; c++) for (const sample of buffer.getChannelData(c)) sum += sample * sample;
			return 10 * Math.log10(sum);
		};
		const wave = Float32Array.from({ length: SAMPLE_RATE }, (_, i) => 0.2 * Math.sin(i / 20));
		const out = [];
		for (const numberOfChannels of [1, 2]) {
			const buffer = new AudioBuffer({ length: wave.length, numberOfChannels, sampleRate: SAMPLE_RATE });
			for (let c = 0; c < numberOfChannels; c++) buffer.copyToChannel(wave, c);
			audioFiles.set("wave" + numberOfChannels, buffer);
			const src = { t: "file", id: "wave" + numberOfChannels };
			await commit({
				"trk:t": { name: "t", ord: 0, vol: 0.8 },
				"clip:c": { trk: "t", at: 0, len: 2, off: 0, name: "w", src },
			});
			out.push(loud(await mixdown({ raw: true })));
		}
		for (const pan of [0, 0.02]) {
			const offline = new OfflineAudioContext(2, SAMPLE_RATE, SAMPLE_RATE);
			const src = { t: "hit", k: "kick" };
			playBuffer(offline, { src, vol: 0.8, pan }, await ensureSource(src), 0, offline.destination);
			out.push(loud(await offline.startRendering()));
		}
		return out;
	});
	near(mono, stereo, 0.1, "a mono sound beside a stereo one, in dB");
	near(aside, middle, 0.2, "a pad a little to the right, in dB");
});
it("records a pad on the step that is heard, also in a swing of more than half a step", async () => {
	const rows = await studio.run(async () => {
		showPage("pads");
		ensureAudio();
		await ensureSource(padAt(3).src);
		const rows = [];
		for (const swing of [0, 40, 60]) {
			await commit({ swing, bpm: 120, [sequenceKey(3)]: null });
			testClock.held = testClock.now();
			samplerState.rec = true;
			playSequence();
			await new Promise((resolve) => setTimeout(resolve, 80));
			const stepSeconds = 60 / samplerTempo() / 4;
			const first = samplerState.q.find((step) => step.k === 0);
			testClock.held += (first.t + stepSeconds * (5 + swing / 100) + outputLag() - now()) * 1000;
			playPad(3);
			rows.push(sequenceOf(3).slice(0, 16));
			stopSequence();
			samplerState.rec = false;
			samplerState.take = null;
		}
		return rows;
	});
	assert.deepEqual(rows, [".....x..........", ".....x..........", ".....x.........."]);
});
it("keeps a line of the show's script until it is said", async () => {
	const kept = await studio.run(async () => {
		await commit({ mc: { talk: "few", lines: ["お便りです", "告知です"] } });
		await deckA.load(BUILTIN_SONGS[0]);
		ensureAudio();
		deckA.play();
		const said = [];
		const tell = async (voice) => {
			synthesizeMc = voice;
			playMcVoice = async (_buffer, words) => said.push(words);
			autoDjOn = true;
			Object.assign(mcState, { on: true, song: null, count: 1 });
			await tickShow();
			mcState.on = autoDjOn = false;
			return [...mcSettings().lines];
		};
		const failed = await tell(async () => {
			throw new Error("no voice");
		});
		const told = await tell(async () => null);
		deckA.pause();
		return [failed, told, said];
	});
	assert.deepEqual(kept, [["お便りです", "告知です"], ["告知です"], ["お便りです"]]);
});
it("sends every export under a name of its own: the Mac may still read the one before", async () => {
	const [sent, asked] = await studio.run(async () => {
		const sent = [];
		const asked = [];
		pi.deskTake = async (id) => void sent.push(id);
		pi.desk = async (name, args) => {
			if (name === "songConvert" || name === "deskExport") asked.push(args.what ?? args.id);
			return null;
		};
		mixdown = async () => new AudioBuffer({ length: 100, numberOfChannels: 2, sampleRate: 44100 });
		await commit({ "trk:t": { name: "t", ord: 1 }, "clip:c": { trk: "t", at: 0, len: 4, off: 0, name: "k", src: { t: "hit", k: "kick" } } }); // biome-ignore format: a clip
		await exportMix("a", "flac", {});
		await exportMix("b", "flac24", {});
		return [sent, asked];
	});
	assert.equal(new Set(sent).size, 2);
	assert.deepEqual(asked, sent);
});
it("takes key lock up again after a loop too short for it", async () => {
	const sounds = await studio.run(async () => {
		await deckA.load(BUILTIN_SONGS[0]);
		ensureAudio();
		deckA.seek(10);
		deckA.setPct(8);
		deckA.play();
		const isHeld = () => !!deckA.src.gr;
		const out = [isHeld()];
		deckA.setLoop(1 / 4);
		out.push(isHeld());
		deckA.setLoop(1 / 4);
		out.push(isHeld());
		deckA.setLoop(1 / 4);
		deckA.scaleLoop(4);
		out.push(isHeld());
		deckA.pause();
		return out;
	});
	assert.deepEqual(sounds, [true, false, true, true]);
});
it("stops the suggested song that is heard when it is pressed again", async () => {
	await studio.run(async () => {
		showPage("daw");
		openComposePanel();
		composeState.takes = composeTakes({ ...PLAN_DEFAULTS });
		await openTake(0);
	});
	const playing = await studio.run(() => {
		renderComposePanel();
		const before = daw.playing;
		document.querySelector(".take").click();
		return [before, daw.playing];
	});
	assert.deepEqual(playing, [true, false]);
});
it("lets the video encoder go when a film cannot be made", async () => {
	const [why, state] = await studio.run(async () => {
		let encoder;
		window.VideoEncoder = class {
			static isConfigSupported = async () => ({ supported: false });
			state = "unconfigured";
			constructor() {
				encoder = this;
			}
			close() {
				this.state = "closed";
			}
		};
		pi.desk = async () => ({});
		HTMLElement.prototype.scrollTo ??= () => {}; // jsdom lays nothing out.
		visualState.gl = {}; // jsdom draws no picture; the film ends before its first.
		const why = await makeFilm({ what: BUILTIN_SONGS[0].id, secs: 1 }).catch((error) => error.message);
		return [why, encoder.state];
	});
	assert.match(why, /圧縮できません/);
	assert.equal(state, "closed");
});
it("lets the Mac go when a broadcast cannot be recorded", async () => {
	const [asked, on] = await studio.run(async () => {
		const asked = [];
		pi.desk = async (name) => {
			asked.push(name);
			return {};
		};
		window.MediaRecorder = class {
			static isTypeSupported = () => true;
			constructor() {
				throw new Error("no recorder");
			}
		};
		await startCast().catch(() => {});
		return [asked.filter((name) => name.startsWith("cast")), castState.on];
	});
	assert.deepEqual([asked, on], [["castStart", "castStop"], false]);
});
it("goes on drawing after a page met an error, and reports it", async () => {
	await studio.run(() => {
		const draw = drawDj;
		drawDj = () => {
			drawDj = () => {
				window.drawnAgain = true;
				draw();
			};
			throw new Error("one bad picture");
		};
		showPage("dj");
		needsRedraw = true;
	});
	await studio.until("(needsRedraw=true,window.drawnAgain)");
	const reported = studio.errors.splice(0);
	assert.equal(reported.length, 1);
	assert.match(reported[0], /one bad picture/);
});
it("stops the Mac's work when the wait for it is stopped", async () => {
	const seen = await studio.run(async () => {
		const asked = [];
		pi.desk = async (name, args) => {
			asked.push([name, args?.action]);
			return { job: { id: 1, kind: "export", status: "running", share: 0 }, player: { status: "idle", queue: [] } };
		};
		const said = await macJobDone(1, () => {
			throw new Error("止めました");
		}).catch((error) => error.message);
		return [said, asked.at(-1)];
	});
	assert.deepEqual(seen, ["止めました", ["deskControl", "stopJob"]]);
});
it("takes a new song for a deck whose song played out by hand, when the auto DJ begins", async () => {
	await studio.ev(`
		testClock.held = performance.now();
		const turn = (seconds) => { testClock.held += seconds * 1000; };
		await deckA.load(BUILTIN_SONGS[0]);
		await deckB.load(BUILTIN_SONGS[1]);
		ensureAudio();
		setCrossfade(0);
		deckA.play();
		turn(1);
		deckA.seek(deckA.dur - 1);
		turn(2);
		deckA.ended();
		setCrossfade(1);
		deckB.play();
		turn(1);
		setAutoDj(true);`);
	await studio.until("deckA.track===BUILTIN_SONGS[2]&&!loadingNext");
	const next = await studio.run(() => {
		const next = onAirNext()[0];
		setAutoDj(false);
		deckB.pause();
		return next;
	});
	assert.equal(next, "Hashi");
});
it("lets go of a deck's loop, sound and all, when the auto DJ begins", async () => {
	const [loop, sounds] = await studio.run(async () => {
		await deckA.load(BUILTIN_SONGS[0]);
		ensureAudio();
		deckA.play();
		deckA.setLoop(4);
		const source = deckA.src.s;
		const looped = source.loop;
		setAutoDj(true);
		setAutoDj(false);
		const now = [deckA.loop, [looped, source.loop]];
		deckA.pause();
		return now;
	});
	assert.equal(loop, null);
	assert.deepEqual(sounds, [true, false]);
});
it("asks nothing of Pi by the Enter that ends a conversion of kana, as WebKit reports it", async () => {
	const asked = await studio.run(async () => {
		const asked = [];
		pi.handOver = async (text) => asked.push(text);
		openRequestDialog();
		$("want").value = "静かな曲から";
		const press = (keyCode) =>
			$("want").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode, bubbles: true }));
		press(229);
		await new Promise((resolve) => setTimeout(resolve));
		const converting = asked.length;
		press(13);
		await new Promise((resolve) => setTimeout(resolve));
		return [converting, asked.length];
	});
	assert.deepEqual(asked, [0, 1]);
});
it("says that the Mac is still at work in the page's own words", async () => {
	assert.match(await studio.run(() => explainMacError("できませんでした: busy")), /前の作業がまだ/);
});
it("undoes a run of changes whose first one was not saved", async () => {
	const levels = await studio.run(async () => {
		await commit({ bpm: 90 });
		const save = undoneTogether();
		const { change } = pi.state;
		pi.state.change = async () => {
			throw new Error("テスト拒否");
		};
		await save({ bpm: 100 });
		pi.state.change = change;
		await save({ bpm: 110 });
		await save({ bpm: 120 });
		await undoChange();
		return project.bpm;
	});
	assert.equal(levels, 90);
});
it("only lowers peaks with the limiter's dial, and leaves a mix at its first setting as it was", async () => {
	const heard = await studio.run(async () => {
		/** The level in dB a 1 kHz tone at `level` comes out with, through `wire`'s way out. */
		const through = async (level, wire) => {
			const context = new OfflineAudioContext(1, SAMPLE_RATE * 2, SAMPLE_RATE);
			const tone = Float32Array.from(
				{ length: SAMPLE_RATE * 2 },
				(_, i) => level * Math.sin((2 * Math.PI * 1000 * i) / SAMPLE_RATE),
			);
			const source = context.createBufferSource();
			source.buffer = createBuffer([tone]);
			const [from, to] = wire(context);
			source.connect(from);
			to.connect(context.destination);
			source.start();
			const samples = (await context.startRendering()).getChannelData(0);
			let peak = 0;
			for (let i = SAMPLE_RATE; i < 1.9 * SAMPLE_RATE; i++) peak = Math.max(peak, Math.abs(samples[i]));
			return 20 * Math.log10(peak);
		};
		const dialAt = (threshold) => (context) => {
			const nodes = createLimiter(context);
			setLimiter(threshold, nodes);
			return [nodes.limiter, nodes.out];
		};
		/** As it was before the dial was kept from adding loudness: the compressor alone, at the first setting. */
		const before = (context) => {
			const limiter = context.createDynamicsCompressor();
			Object.entries({ threshold: -3, ratio: 20, attack: 0.002, release: 0.12, knee: 0 }).forEach(
				([name, value]) => (limiter[name].value = value),
			);
			return [limiter, limiter];
		};
		const quiet = [];
		const loud = [];
		for (const threshold of [-0.5, -3, -12]) {
			quiet.push(await through(0.1, dialAt(threshold)));
			loud.push(await through(1, dialAt(threshold)));
		}
		return { quiet, loud, quietBefore: await through(0.1, before), loudBefore: await through(1, before) };
	});
	for (const level of heard.quiet) near(level, heard.quietBefore, 0.1, "a quiet tone, wherever the dial stands");
	near(heard.loud[1], heard.loudBefore, 0.1, "a tone at full level with the dial where it stands at first");
	assert.ok(
		heard.loud[0] > heard.loud[1] && heard.loud[1] > heard.loud[2] + 6,
		`full level comes out at ${heard.loud}`,
	);
});
it("mixes the lowest notes of a song as loud as the rest while no low cut is turned", async () => {
	const [low, middle, cut] = await studio.run(async () => {
		const levelOf = async (hz, track = {}) => {
			const tone = Float32Array.from(
				{ length: SAMPLE_RATE * 4 },
				(_, i) => 0.2 * Math.sin((2 * Math.PI * hz * i) / SAMPLE_RATE),
			);
			audioFiles.set("tone" + hz, createBuffer([tone]));
			await commit({
				bpm: 120,
				"trk:t": { name: "t", ord: 0, vol: 0.8, ...track },
				"clip:c": { trk: "t", at: 0, len: 8, off: 0, name: "t", src: { t: "file", id: "tone" + hz } },
			});
			const samples = (await mixdown({ raw: true })).getChannelData(0);
			let energy = 0;
			for (let i = SAMPLE_RATE; i < 3 * SAMPLE_RATE; i++) energy += samples[i] * samples[i];
			return Math.sqrt(energy / (2 * SAMPLE_RATE));
		};
		return [await levelOf(25), await levelOf(400), await levelOf(100, { hp: 100 })];
	});
	near(20 * Math.log10(low / middle), 0, 0.5, "25 Hz against 400 Hz, in dB");
	near(20 * Math.log10(cut / middle), 1, 0.2, "a low cut that is turned keeps the lift at its corner, in dB");
});
it("keeps of the DJ mixer's fine settings only what was chosen, and nothing after they are set back", async () => {
	const kept = await studio.run(async () => {
		showPage("dj");
		openDjSettings();
		const range = [...$("fine").querySelectorAll("select")].find((select) => select.ariaLabel === "テンポの幅");
		range.value = "8";
		range.onchange();
		const saved = async (isSaved) => {
			for (let i = 0; i < 500 && !isSaved(); i++) await new Promise((resolve) => setTimeout(resolve));
		};
		await saved(() => project.djp);
		const chosen = [project.djp, djSettings().rng, djSettings().efb];
		$("fineR").onclick();
		await saved(() => !project.djp);
		closeFinePanel();
		return [...chosen, djSettings().rng];
	});
	assert.deepEqual(kept, [{ rng: 8 }, 8, 0.55, 16]);
});
it("gives a deck's filter and the sampler's their character only on the side that is turned", async () => {
	const sides = await studio.run(() => {
		ensureAudio();
		const flat = (q) => (Math.abs(q - FLAT_Q) < 1e-6 ? "flat" : +q.toFixed(2));
		/** What the low and the high side of a filter are set to, as made and as last asked for. */
		const watch = (filters) =>
			filters.map((filter) => {
				const side = { now: flat(filter.Q.value) };
				const { setTargetAtTime } = filter.Q;
				filter.Q.setTargetAtTime = (value, ...rest) => {
					side.now = flat(value);
					return setTargetAtTime.call(filter.Q, value, ...rest);
				};
				return side;
			});
		const deck = watch([deckA.n.lp, deckA.n.hp]);
		const sampler = watch([samplerBus.lp, samplerBus.hp]);
		const read = () => [...deck, ...sampler].map((side) => side.now);
		const made = read();
		applyDjSettings({ ...djSettings(), res: 12 });
		const atRest = read();
		setMixerParam(deckA, "flt", -0.5);
		samplerState.fx.flt = 0.5;
		applySamplerFx();
		const turned = read();
		setMixerParam(deckA, "flt", 0);
		samplerState.fx.flt = 0;
		applySamplerFx();
		return [made, atRest, turned, read()];
	});
	const rest = ["flat", "flat", "flat", "flat"];
	assert.deepEqual(sides, [rest, rest, [1, "flat", "flat", 1], rest]);
});
it("lets no echo of a deck grow by itself, however often it repeats", async () => {
	const most = await studio.run(() => {
		ensureAudio();
		const hz = Float32Array.from({ length: 200 }, (_, i) => 20 * 1000 ** (i / 199));
		const [heard, phase] = [new Float32Array(200), new Float32Array(200)];
		deckA.n.el.getFrequencyResponse(hz, heard, phase);
		return Math.max(...heard);
	});
	assert.ok(most <= 1.001, `lifted ${most} times each round`);
});
it("gives an agent its answer once the server can be reached again", async () => {
	const told = await studio.run(async () => {
		const told = [];
		let isAway = true;
		pi.desk = async (_name, { done }) => {
			if (isAway) throw new Error("away");
			told.push(...done);
			return [];
		};
		await answerAsk({ id: 7, action: "songs", args: '{"limit":1}' });
		await syncHub(false).catch(() => {});
		isAway = false;
		for (let i = 0; i < 2; i++) await syncHub(false);
		return told.map(({ id, ok }) => [id, ok]);
	});
	assert.deepEqual(told, [[7, true]]);
});
it("passes on to another song when the auto DJ meets one that can't be played", async () => {
	const tried = await studio.run(async () => {
		const [broken, good] = BUILTIN_SONGS;
		await commit({ "list:x": { name: "金曜", ids: [broken.id, good.id] } });
		currentShelf = "list:x";
		const tried = [];
		for (const deck of [deckA, deckB]) {
			Object.assign(deck, { fresh: false, track: null });
			deck.play = () => {};
			deck.load = async (song) => {
				tried.push(song === broken ? "broken" : "good");
				if (song === broken) throw new Error("no sound");
				autoDjOn = false;
			};
		}
		autoDjOn = true;
		for (let i = 0; i < 4; i++) await tickAutoDj();
		autoDjOn = false;
		return tried;
	});
	assert.deepEqual(tried, ["broken", "good"]);
});

/** What a Mac calls the interfaces, and the channels {outs, ins} they have at 48 kHz; none for those known by maker alone. */
const INTERFACES = [
	["Fireface UCX (23590000)", 18, 18],
	["Fireface UCX II (24112345)", 20, 20],
	["Fireface UC (23451234)", 18, 18],
	["Fireface UFX (23701234)", 30, 30],
	["Fireface UFX II (23901234)", 30, 30],
	["Fireface 802 (23811234)", 30, 30],
	["Fireface UFX+ (23881234)", 94, 94],
	["Fireface UFX III (24201234)", 94, 94],
	["Babyface (23641234)", 12, 10],
	["Babyface Pro (71981234)", 12, 12],
	["Digiface USB (23991234)", 34, 32],
	["Fireface 800"],
	["Scarlett Solo USB", 2, 2],
	["Scarlett Solo 4th Gen", 2, 4],
	["Scarlett 2i2 USB", 2, 2],
	["Scarlett 2i2 4th Gen", 2, 4],
	["Scarlett 2i4 USB", 4, 2],
	["Scarlett 4i4 USB", 4, 6],
	["Scarlett 4i4 4th Gen", 6, 6],
	["Scarlett 6i6 USB", 6, 6],
	["Scarlett 8i6 USB", 6, 10],
	["Scarlett 18i6 USB"],
	["Scarlett 18i8 USB", 8, 18],
	["Scarlett 18i8 USB", 8, 20],
	["Scarlett 18i20 USB", 20, 18],
	["Scarlett 18i20 USB", 20, 20],
	["Scarlett 18i20 4th Gen", 26, 20],
	["Scarlett 16i16 4th Gen", 16, 18],
	["Scarlett 18i16 4th Gen"],
	["Clarett+ 8Pre", 20, 18],
	["Clarett 8Pre USB", 20, 18],
	["Clarett+ 4Pre", 8, 18],
	["Clarett 4Pre USB", 8, 18],
	["Clarett+ 2Pre", 4, 10],
	["Clarett 8PreX"],
	["Vocaster One USB", 4, 10],
	["Vocaster Two USB", 4, 14],
	["Universal Audio Thunderbolt"],
	["Volt 1", 2, 2],
	["Volt 1", 4, 6],
	["Volt 176", 2, 2],
	["Volt 2", 2, 2],
	["Volt 2", 8, 6],
	["Volt 2", 10, 18],
	["Volt 276", 2, 2],
	["Volt 4", 4, 4],
	["Volt 4", 10, 18],
	["Volt 4", 10, 20],
	["Volt 476", 4, 4],
	["Volt 476P", 4, 4],
	["Volt 4P", 10, 20],
	["Volt 876", 32, 32],
	["M2", 2, 2],
	["M4", 4, 4],
	["M4", 4, 8],
	["M6", 4, 6],
	["UltraLite-mk5", 22, 20],
	["828", 32, 30],
	["828mk3 Hybrid", 30, 32],
	["828x", 30, 32],
	["828mkII USB"],
	["828es"],
	["UltraLite-mk3 Hybrid", 14, 14],
	["UltraLite-mk4"],
	["MOTU 624"],
	["1248"],
	["16A"],
	["Audio Express", 8, 8],
	["4pre", 8, 8],
	["Track16", 14, 20],
	["MicroBook II", 8, 6],
	["Audient iD4", 2, 2],
	["Audient iD4", 4, 4],
	["Audient iD4+"],
	["Audient iD14", 4, 10],
	["Audient iD14", 6, 12],
	["Audient iD22"],
	["Audient iD24"],
	["Audient iD44", 24, 22],
	["Audient iD48", 24, 24],
	["EVO4", 4, 4],
	["EVO8", 6, 6],
	["EVO16", 24, 24],
	["SSL 2", 2, 4],
	["SSL 2+", 4, 4],
	["SSL 2+ MKII", 6, 8],
	["SSL 2 MKII"],
	["SSL 12"],
	["SSL 18"],
	["Steinberg UR22mkII", 2, 2],
	["Steinberg UR22C"],
	["Steinberg UR24C"],
	["Steinberg UR44"],
	["Steinberg UR44C"],
	["Steinberg UR242"],
	["Steinberg IXO22"],
	["ZG02"],
	["AG03"],
	["AG06MK2"],
	["AG08"],
	["AudioBox 1818 VSL", 18, 18],
	["AudioBox USB 96"],
	["Revelator io44", 6, 8],
	["Revelator io24"],
	["Studio 24c"],
	["Quantum ES 4"],
	["Duet 3"],
	["Symphony Desktop"],
	["BOOM"],
	["MiniFuse 1", 4, 4],
	["MiniFuse 2", 4, 4],
	["MiniFuse 4", 6, 6],
	["AudioFuse Studio", 18, 20],
	["AudioFuse"],
	["Traktor Kontrol Z1", 4, 0],
	["Traktor Audio 6"],
	["Traktor Kontrol S4 MK3"],
	["Komplete Audio 6"],
	["UMC202HD 192k", 2, 2],
	["UMC204HD 192k", 4, 2],
	["UMC404HD 192k", 4, 4],
	["UMC1820"],
	["FLOW 8", 4, 10],
	["FLOW 8", 4, 2],
	["X-USB"],
	["XR18"],
	["US-2x2HR", 2, 2],
	["US-4x4HR", 4, 4],
	["US-16x08", 8, 16],
	["Model 12", 10, 12],
	["Model 16", 14, 16],
	["Model 24", 22, 24],
	["SERIES 208i"],
	["Rubix22", 2, 2],
	["Rubix24", 4, 2],
	["Rubix44", 4, 4],
	["QUAD-CAPTURE", 4, 6],
	["OCTA-CAPTURE"],
	["BRIDGE CAST"],
	["BRIDGE CAST X"],
	["Fast Track Ultra"],
	["AIR 192 14"],
	["M-Track Duo"],
	["UAC-232"],
	["Zen Go Synergy Core"],
	["ZEDi-10", 4, 4],
	["Qu-16"],
	["RØDECaster Pro II", 10, 16],
	["RØDECaster Pro II", 10, 20],
	["DJM-900NXS2"],
	["DDJ-FLX4"],
	["Rane SL 3"],
	["SL 3"],
	["MC7000"],
];
it("tells every audio interface it knows from the others by its name", async () => {
	const names = [...new Set(INTERFACES.map(([name]) => name))];
	const { matches, unmet } = await studio.run(
		(names) => ({
			matches: names.map((name) => [name, KNOWN_INTERFACES.filter(({ match }) => match.test(name)).length]),
			unmet: KNOWN_INTERFACES.filter(({ match }) => !names.some((name) => match.test(name))).map(
				({ match }) => `${match}`,
			),
		}),
		names,
	);
	assert.deepEqual(
		matches.filter(([, count]) => count !== 1),
		[],
		"known by none, or by more than one entry",
	);
	assert.deepEqual(unmet, ["/\\bSaffire\\b|\\bRedNet\\b|\\bFocusrite Red\\b/i"], "entries this list has no name for");
});
it("has a name, a place for headphones and a loopback within the channels of each interface", async () => {
	const { wrong, entries } = await studio.run((INTERFACES) => {
		const wrong = [];
		for (const entry of KNOWN_INTERFACES)
			for (const shape of entry.modes ?? [entry]) {
				const { outputs = [], inputs = [], phones, phonesFollow, loopback = [], records = [] } = shape;
				const outs = shape.outs?.[0] ?? outputs.length * 2;
				const ins = shape.ins?.[0] ?? inputs.length;
				const must = (is, what) => is || wrong.push(`${entry.match}: ${what}`);
				must(entry.maker, "no maker");
				must(!(outputs.length || inputs.length) || entry.from, "names without their source");
				must(outputs.length * 2 <= outs && (shape.outs ?? []).every((n) => n % 2 === 0 && n <= outs), "outputs");
				must(inputs.length <= ins && (shape.ins ?? []).every((n) => n <= ins), "inputs");
				must(
					phones === undefined ||
						(phones % 2 === 0 && phones > 0 && phones + 1 < Math.min(outs, ...(shape.outs ?? []))),
					"phones",
				);
				must(!(phones && phonesFollow), "headphones that follow and have their own");
				must(
					[...loopback, ...records].every((n) => n + 1 < ins),
					"loopback or records outside",
				);
				const loops = loopback.flatMap((n) => [n, n + 1]);
				inputs.forEach((name, i) =>
					must(!/loop-?back/i.test(name ?? "") || loops.includes(i), `${name} is no loopback`),
				);
				const named = [outputs, inputs].map((names) => names.filter(Boolean));
				must(
					named.every((names) => new Set(names).size === names.length),
					"one name twice",
				);
			}
		const entries = INTERFACES.filter(([, outs]) => outs).map(([name, outs, ins]) => [
			name,
			outs,
			ins,
			socketsOf({ name, outs, ins }).sure,
		]);
		return { wrong, entries };
	}, INTERFACES);
	assert.deepEqual(wrong, []);
	assert.deepEqual(
		entries.filter(([, , , sure]) => sure !== "table"),
		[],
		"their channel counts are not the table's",
	);
});
it("shows an interface's sockets as printed, and only for the channel counts they are known for", async () => {
	const got = await studio.run(() => {
		const at = (name, outs, ins, more) => socketsOf({ name, outs, ins, ...more });
		return {
			old: at("Scarlett 18i20 USB", 20, 18),
			third: at("Scarlett 18i20 USB", 20, 20),
			thirdDual: at("Scarlett 18i20 USB", 18, 18),
			fast: at("Scarlett 16i16 4th Gen", 12, 14),
			m4: at("M4", 4, 8, { maker: "MOTU" }),
			notMotu: at("M4", 4, 8, { maker: "Shure" }),
			volt96: at("Volt 4", 10, 14),
			apollo: at("Universal Audio Thunderbolt", 6, 4, {
				outNames: ["MON L", "MON R", "HP L", "HP R", "LINE 3", "LINE 4"],
				inNames: ["MIC/LINE/HIZ 1", "MIC/LINE 2", "", "4"],
			}),
		};
	});
	assert.equal(got.old.inputs[8], "S/PDIF 1");
	assert.deepEqual(got.third.loopback, [8, 9]);
	assert.equal(got.third.outputs[3], "LINE OUT 7/8（ヘッドホン 1）");
	assert.equal(got.third.phones, 6);
	assert.deepEqual(
		[got.thirdDual.sure, got.thirdDual.outputs[0], got.thirdDual.maker],
		["numbers", "1/2", "Focusrite"],
	);
	assert.deepEqual(got.fast.inputs.slice(-5), ["S/PDIF 2", "ADAT 1", "ADAT 2", "ADAT 3", "ADAT 4"]);
	assert.deepEqual([got.m4.loopback, got.m4.phones, got.m4.phonesFollow], [[4, 5, 6, 7], undefined, true]);
	assert.deepEqual([got.notMotu.sure, got.notMotu.maker], ["numbers", "Shure"]);
	assert.equal(got.volt96.inputs[10], "LOOPBACK L");
	assert.deepEqual(got.apollo.outputs, ["MON L/R", "HP L/R", "LINE 3/4"]);
	assert.deepEqual(got.apollo.inputs, ["MIC/LINE/HIZ 1", "MIC/LINE 2", "入力 3", "入力 4"]);
	assert.deepEqual([got.apollo.sure, got.apollo.phones, got.apollo.desk], ["driver", 2, "ua"]);
});
it("believes the driver when an interface was told to put its loopback elsewhere", async () => {
	const moved = await studio.run(() =>
		socketsOf({
			name: "UltraLite-mk5",
			outs: 22,
			ins: 20,
			inNames: ["Loopback In 1", "Loopback In 2", "Mic/Line/Inst 1", "Mic/Line/Inst 2"],
		}),
	);
	assert.deepEqual(moved.loopback, [0, 1]);
	assert.equal(moved.inputs[2], "Mic/Line/Inst 1");
	assert.equal(moved.inputs[8], "入力 9");
	assert.equal(moved.phones, 10, "its outputs are where they were");
});
it("shows plain numbers where a driver's names only count", async () => {
	const said = await studio.run(() =>
		["1", "Channel 1", "Input 1", "Stream", "Analog 1", "Line 1"].map(
			(name) => socketsOf({ name: "Any", outs: 0, ins: 1, inNames: [name] }).inputs[0],
		),
	);
	assert.deepEqual(said, ["入力 1", "入力 1", "入力 1", "入力 1", "Analog 1", "Line 1"]);
});
it("has the sockets' names in English on the English page", async () => {
	const english = readFileSync(new URL("../../dist/studio.en.html", import.meta.url), "utf8");
	const texts = [...english.matchAll(/const socketPairs[\s\S]*?\nconst interfaceOf/g)][0][0];
	assert.doesNotMatch(texts, /[\u3040-\u30ff\u3400-\u9fff（）]/);
});

it("makes room in a large project by the old unnamed versions of other songs, and keeps what has a name", async () => {
	const version = (song, i, name = "") => ({ id: `${song}${i}`, at: 100 - i, name, bpm: 90, tracks: 1, clips: 1 });
	const versions = (song) => Array.from({ length: 9 }, (_, i) => version(song, i, i === 8 ? "これ" : ""));
	const files = new Map(
		["a", "b"].flatMap((song) =>
			versions(song).map(({ id }) => ["ver:" + id, { id: "ver:" + id, blob: new Blob(["{}"]) }]),
		),
	);
	studio.close();
	studio = page({ state: { proj: { id: "a", name: "A" }, "ver:a": versions("a"), "ver:b": versions("b") }, files });
	await studio.until('typeof booted!=="undefined"&&booted');
	const kept = () =>
		studio.run(() =>
			["a", "b"].map((song) =>
				songVersions(song)
					.map(({ id }) => id)
					.join(),
			),
		);
	const whole = "a0,a1,a2,a3,a4,a5,a6,a7,a8";
	await studio.run(() => makeRoom());
	assert.deepEqual(await kept(), [whole, whole.replaceAll("a", "b")], "there is room yet");
	await studio.run(() => commit({ "lyric:l": { title: "long", body: "x".repeat(760_000) } }, false).then(makeRoom));
	assert.deepEqual(await kept(), [whole, "b0,b1,b2,b3,b4,b8"]);
	assert.deepEqual([files.has("ver:b7"), files.has("ver:b8"), files.has("ver:a7")], [false, true, true]);
});
it("puts into the DAW what the band played, as mild or hot as each player was", async () => {
	const result = await studio.run(async () => {
		const wrong = [];
		for (const genre of Object.keys(BAND_GENRES))
			for (const level of [0, 1, 2]) {
				selectBandGenre(genre);
				for (const player of Object.values(bandState.players)) player.level = level;
				const heard = { notes: [], hits: 0, bass: [] };
				const stepSec = 60 / bandState.bpm / 4;
				const real = [playBandNote, playBandDrumHit];
				playBandNote = (id, midi, at) => {
					heard.notes.push(midi);
					if (id === "bass") heard.bass.push((at / stepSec).toFixed(3));
				};
				playBandDrumHit = () => heard.hits++;
				ensureAudio();
				for (let step = 0; step < 64; step++) scheduleBandStep(step, step * stepSec);
				[playBandNote, playBandDrumHit] = real;
				await sendBandToDaw();
				const made = clips().map((clip) => clip.src);
				const notes = made.flatMap((src) => (src.t === "notes" ? src.notes.map((note) => note[2]) : []));
				const hits = made
					.filter((src) => src.t === "seq")
					.flatMap((src) => Object.values(src.steps).map((steps) => steps.replaceAll(".", "").length))
					.reduce((sum, count) => sum + count, 0);
				const sorted = (list) => [...list].sort((a, b) => a - b).join();
				const bass = made.find((src) => src.t === "notes").notes.map(([at]) => at.toFixed(3));
				if (sorted(notes) !== sorted(heard.notes) || hits !== heard.hits || sorted(bass) !== sorted(heard.bass))
					wrong.push([genre, level]);
				await commit(
					Object.fromEntries(
						Object.keys(project)
							.filter((key) => /^(trk|clip):/.test(key))
							.map((key) => [key, null]),
					),
				);
			}
		return wrong;
	});
	assert.deepEqual(result, []);
});
it("ends a band note whose key is let go after the octave changed, and takes no shortcut for a note", async () => {
	const held = await studio.run(() => {
		openBandSession();
		const press = (type, more = {}) =>
			$("band").dispatchEvent(new KeyboardEvent(type, { key: "a", code: "KeyA", bubbles: true, ...more }));
		press("keydown");
		const first = bandState.held.size;
		$("bnOctUp").click();
		press("keyup");
		const after = bandState.held.size;
		press("keydown", { metaKey: true });
		return [first, after, bandState.held.size];
	});
	assert.deepEqual(held, [1, 0, 0]);
});
it("goes on from now after the page was held back, without playing all the band missed", async () => {
	const played = await studio.run(() => {
		startBandSession();
		clearInterval(bandState.timer);
		bandState.nextTime = audioCtx.currentTime - 20;
		const real = scheduleBandStep;
		let count = 0;
		scheduleBandStep = () => count++;
		tickBandSession();
		scheduleBandStep = real;
		stopBandSession();
		return count;
	});
	assert.ok(played >= 1 && played <= 3, `${played} steps at once`);
});
it("sends no sound out to be recognized before the person agrees, and asks only until then", async () => {
	const result = await studio.run(async () => {
		openSongSearch();
		const { desk } = pi;
		const sent = [];
		const seen = [];
		pi.desk = async (name) => {
			if (name !== "audioRecognize") throw new Error("not asked here");
			sent.push(name);
			return { found: false, note: "none" };
		};
		const listen = async (answer) => {
			const done = recognizeSamples(new Float32Array(44100 * 3), 44100);
			for (let i = 0; i < 100 && !$("sure").open; i++) await new Promise((resolve) => setTimeout(resolve, 5));
			seen.push([$("sure").open, sent.length]);
			if ($("sure").open) $(answer).click();
			await done;
			seen.push(sent.length);
		};
		await listen("sureN");
		await listen("sureY");
		await listen("sureY");
		pi.desk = desk;
		return seen;
	});
	assert.deepEqual(result, [[true, 0], 0, [true, 0], 1, [false, 2], 2]);
});
it("takes the band's tempo into an empty song only", async () => {
	const tempos = await studio.run(async () => {
		selectBandGenre("jazz");
		await sendBandToDaw();
		const empty = project.bpm;
		await commit({ bpm: 93 });
		await sendBandToDaw();
		return [empty, project.bpm];
	});
	assert.deepEqual(tempos, [118, 93]);
});
it("says in the end that no song was recognized, and passes over one that cannot be read", async () => {
	const status = await studio.run(async () => {
		openSongSearch();
		const { desk } = pi;
		pi.desk = null;
		localSongs.push({ id: "bad", name: "bad", file: new File([new Uint8Array(100)], "bad.mp3") });
		$("ytEarS").textContent = "聴いています…";
		await recognizeSamples(new Float32Array(44100 * 3), 44100);
		pi.desk = desk;
		return $("ytEarS").textContent;
	});
	assert.match(status, /見つかりませんでした/);
});
it("sends a sound to be recognized without folding its heights into it", async () => {
	const loudest = await studio.run(() => {
		const high = Float32Array.from({ length: 44100 }, (_, i) => Math.sin((2 * Math.PI * 10000 * i) / 44100));
		const wav = atob(encodeMono16kWavBase64(high, 44100));
		let peak = 0;
		for (let i = 2044; i < wav.length - 2000; i += 2) {
			const value = wav.charCodeAt(i) | (wav.charCodeAt(i + 1) << 8);
			peak = Math.max(peak, Math.abs(value > 32767 ? value - 65536 : value) / 32767);
		}
		return peak;
	});
	assert.ok(loudest < 0.01, `${loudest}`);
});
it("says why no version can be kept when the project takes no change", async () => {
	const why = await studio.run(async () => {
		const { change } = pi.state;
		pi.state.change = async () => {
			throw new Error("full");
		};
		try {
			return await keepVersion().then(
				() => "kept",
				(error) => error.message,
			);
		} finally {
			pi.state.change = change;
		}
	});
	assert.equal(why, "曲の一覧に書き込めませんでした。");
});
it("exports a song under the name it was given on Home, also after another title was typed for an export", async () => {
	const name = await studio.run(async () => {
		await commit({ proj: { id: "s", name: "前" }, out: { title: "打った題名", artist: "Hotmilk" } }, false);
		const renamed = $("hRen").onclick();
		while (!$("sure").open) await new Promise((resolve) => setTimeout(resolve, 2));
		$("sureF").value = "新しい名前";
		$("sureY").click();
		await renamed;
		return [project.out.title ?? songFileName(), project.proj.name, project.out.artist];
	});
	assert.deepEqual(name, ["新しい名前", "新しい名前", "Hotmilk"]);
});
/** The song ONE in work, with TWO in the list. */
const twoSongs = () =>
	studio.run(
		async ([one, two]) => {
			await commit({ ...two, proj: { id: "TWO", name: "二" } });
			await saveProject();
			await swapProject({ ...one, proj: { id: "ONE", name: "一" } });
			await saveProject();
		},
		[oneClip("kick"), oneClip("snare")],
	);
for (const [how, leave] of [
	["the list", 'openProject(savedProjects().find((one) => one.id === "TWO"))'],
	["a new song", "startNewProject()"],
	[
		"a project file",
		'$("bFile").onchange({ target: { files: [new File([\'{"format":"hotmilk.dj","version":1,"project":{"bpm":91}}\'], "x.json")] } })',
	],
])
	it(`keeps the notes being recorded with their song when ${how} takes its place`, async () => {
		await twoSongs();
		const kept = await studio.run(async (leave) => {
			takeSettings.countIn = 0;
			await startNoteTake();
			const start = daw.passes[0].t + outputLag();
			pressKey(60, 100, start + 0.1);
			releaseKey(60, start + 0.4);
			const leaving = new Function(`return ${leave}`)();
			const answering = setInterval(() => $("sure").open && $("sureY").click(), 5);
			await leaving;
			clearInterval(answering);
			const notes = (keys) =>
				Object.entries(keys).filter(([key, value]) => key.startsWith("clip:") && value.src.t === "notes").length;
			return {
				left: project.proj?.id !== "ONE",
				one: notes(JSON.parse(await (await pi.files.get("proj:ONE")).text())),
				here: notes(project),
			};
		}, leave);
		assert.deepEqual(kept, { left: true, one: 1, here: 0 });
	});
it("stays in a song whose recorded notes can't be saved", async () => {
	await twoSongs();
	const stayed = await studio.run(async () => {
		takeSettings.countIn = 0;
		await startNoteTake();
		const start = daw.passes[0].t + outputLag();
		pressKey(60, 100, start + 0.1);
		releaseKey(60, start + 0.4);
		const { change } = pi.state;
		pi.state.change = async () => {
			pi.state.change = change;
			throw new Error("full");
		};
		await openProject(savedProjects().find((one) => one.id === "TWO"));
		pi.state.change = change;
		return project.proj.id;
	});
	assert.equal(stayed, "ONE");
});
it("writes no mastering and no placed song into another song that was opened meanwhile", async () => {
	await twoSongs();
	const seen = await studio.run(async () => {
		const open = (id) => swapProject({ proj: { id, name: id } });
		const why = [];
		const mastering = autoMaster(-14).catch((error) => why.push(error.message));
		await open("THREE");
		await mastering;
		const prepare = prepareSong;
		let ready;
		prepareSong = () => new Promise((resolve) => (ready = resolve));
		const placing = placeSong({ id: "x", name: "x" });
		await new Promise((resolve) => setTimeout(resolve, 20));
		await open("FOUR");
		ready({ bpm: 100, beats: [0, 1], dn: 0 });
		await placing;
		why.push($("msg").textContent);
		prepareSong = prepare;
		return { why, keys: Object.keys(project).filter((key) => /^(mst|clip:|trk:)/.test(key)) };
	});
	assert.deepEqual(seen.keys, []);
	assert.equal(seen.why.filter((words) => /別の曲を開いた/.test(words)).length, 2, seen.why.join());
});
it("keeps the sound of every clip of a song, however many there are", async () => {
	const silent = await studio.run(async () => {
		const many = Object.fromEntries(
			Array.from({ length: 200 }, (_, i) => [
				"clip:c" + i,
				{ trk: "t", at: i * 4, len: 1, off: 0, name: "n", src: { t: "notes", sound: "bass", bars: 1, notes: [[0, 1, 30 + (i % 50), 50 + (i % 70)]] } }, // biome-ignore format: a clip
			]),
		);
		await commit({ "trk:t": { name: "t", ord: 1 }, ...many });
		for (let i = 0; i < 20; i++)
			await ensureSource({ t: "notes", sound: "lead", bars: 1, notes: [[0, 1, 60, i + 1]] });
		await prepareClips();
		await new Promise((resolve) => setTimeout(resolve, 20));
		return [clips().filter(({ src }) => !builtSources.has(sourceKey(src))).length, builtSources.size < 220];
	});
	assert.deepEqual(silent, [0, true]);
});
it("says nothing of success, and keeps the sound, when the project refuses a change", async () => {
	const seen = await studio.run(async () => {
		await commit({ "memo:m": { name: "鼻歌", at: 1, dur: 1 }, proj: { id: "S", name: "S" } });
		await pi.files.put({ id: "m", name: "m", type: "", use: "memo", added: 1 }, new Blob(["sound"]));
		const { change } = pi.state;
		pi.state.change = async () => {
			throw new Error("full");
		};
		const said = [];
		const hear = () => $("msg").classList.contains("show") && said.push($("msg").textContent);
		const removing = removeNote({ kind: "memo", item: { id: "m" }, key: "memo:m", title: "鼻歌" });
		while (!$("sure").open) await new Promise((resolve) => setTimeout(resolve, 5));
		$("sureY").click();
		await removing;
		hear();
		await sendBandToDaw();
		hear();
		pi.state.change = change;
		return [!!(await pi.files.get("m")), said];
	});
	assert.deepEqual(seen, [true, ["保存できませんでした。full", "保存できませんでした。full"]]);
});
it("hands the Mac a kept song as a file it can take out of the page", async () => {
	const took = await studio.run(async () => {
		const given = [];
		pi.desk = async (name) => (name === "songConvert" ? 7 : {});
		pi.deskTake = async (_id, blob) => given.push([blob instanceof Blob, await blob.text()]);
		const kept = { name: "a.mp3", size: 5, arrayBuffer: async () => new TextEncoder().encode("sound").buffer };
		return [await songForMac({ id: "a", file: kept }, "conv-"), given];
	});
	assert.equal(took[0].from, "upload");
	assert.deepEqual(took[1], [[true, "sound"]]);
});
it("asks YouTube nothing by itself, and only fills in what to search for", async () => {
	const seen = await studio.run(async () => {
		openSongSearch();
		const asked = [];
		const { desk } = pi;
		pi.desk = async (name) => {
			asked.push(name);
			if (name === "audioRecognize")
				return { provider: "audd", found: true, title: "Bam Bam", artist: "Sister Nancy", cover: "" };
			throw new Error("not asked here");
		};
		maySendSound = true;
		await recognizeSamples(new Float32Array(44100 * 3), 44100);
		pi.desk = desk;
		return [asked.includes("youtubeSearch"), $("ytQ").value];
	});
	assert.deepEqual(seen, [false, "Sister Nancy Bam Bam"]);
});
it("keeps albums of one name by two artists apart", async () => {
	const gains = await studio.run(async () => {
		const song = (name, artist, albumArtist, lufs) => {
			const file = { name, size: 1 };
			project[`tag:${name}|1`] = { artist, albumArtist, album: "Greatest Hits" };
			project[`loud:${name}|1`] = [lufs, -1];
			return { id: name, name, file };
		};
		const songs = [song("a", "Alton", "", -10), song("b", "Alton feat. Hortense", "", -12), song("c", "Gregory", "", -20), song("d", "X", "Various", -14), song("e", "Y", "Various", -16)]; // biome-ignore format: a list
		let of;
		writeManyTags = (_songs, changes) => (of = changes);
		writeLoudnessTags(songs, { album: true });
		const made = songs.map((one) => of(one).albumGain.toFixed(2));
		return made;
	});
	assert.equal(gains[0], gains[1]);
	assert.equal(gains[3], gains[4]);
	assert.equal(new Set(gains).size, 3);
});
it("remembers whose album a song is on", async () => {
	const artist = await studio.run(() => {
		const sound = new Uint8Array([0xff, 0xfb, 0x90, 0, 0, 0, 0, 0, 0, 0]);
		const { head } = changedSongHead(sound, { album: "Greatest Hits", albumArtist: "Alton Ellis" });
		return listedTags(new Uint8Array([...head, ...sound])).albumArtist;
	});
	assert.equal(artist, "Alton Ellis");
});
it("stops the Mac's player for the Mac's stop key, also when it is paused", async () => {
	const asked = await studio.run(async () => {
		const heard = [];
		pi.desk = async (name, args) => {
			if (name === "airDo") heard.push(args.action);
			return macState.now;
		};
		macState.now = { mpv: true, player: { status: "paused", title: "Night Nurse", count: 1, queue: [] } };
		await PI_ACTIONS.stop();
		return heard;
	});
	assert.deepEqual(asked, ["stop"]);
});
it("tells the page around it while a mix is made or notes are recorded", async () => {
	const told = await studio.run(async () => {
		const heard = [];
		pi.now = (_now, recording) => heard.push(recording);
		await commit({ "trk:t": { name: "t", ord: 1 }, "clip:c": { trk: "t", at: 0, len: 4, off: 0, name: "k", src: { t: "hit", k: "kick" } } }); // biome-ignore format: a clip
		const making = mixdown();
		reportNowPlaying();
		await making;
		reportNowPlaying();
		noteTake.on = true;
		reportNowPlaying();
		noteTake.on = false;
		reportNowPlaying();
		return heard;
	});
	assert.deepEqual(told, [true, false, true, false]);
});
for (const [when, pressed] of [
	["while it runs", ""],
	["right after it was stopped", "void stopVoiceTake();"],
])
	it(`lays a voice down in its own song when another is opened ${when}, twice, and plays nothing in that one`, async () => {
		const seen = await studio.ev(`
			const sing = ${SING};
			const clip = (k) => ({ "trk:t": { name: "t", ord: 1 }, "clip:c": { trk: "t", at: 0, len: 64, off: 0, name: k, src: { t: "hit", k } } });
			await commit({ ...clip("snare"), proj: { id: "TWO", name: "二" } });
			await saveProject();
			await swapProject({ ...clip("kick"), bpm: 120, proj: { id: "ONE", name: "一" } });
			showPage("daw");
			await startVoiceTake();
			await sing(4);
			const { put } = pi.files;
			pi.files.put = async (...file) => {
				await new Promise((resolve) => setTimeout(resolve, 60));
				return put(...file);
			};
			${pressed}
			const two = savedProjects().find((one) => one.id === "TWO");
			await Promise.all([openProject(two), openProject(two)]);
			await new Promise((resolve) => setTimeout(resolve, 400));
			testClock.held = null;
			const one = JSON.parse(await (await pi.files.get("proj:ONE")).text());
			return [Object.keys(one).filter((key) => key.startsWith("clip:")).length, project.proj.id, clips().length, daw.playing, voiceTake];
		`);
		assert.deepEqual(seen, [2, "TWO", 1, false, null]);
	});
it("makes no mix of a song that was left, and writes no mastering when another page opens one", async () => {
	await twoSongs();
	const seen = await studio.run(async () => {
		const why = [];
		// Worked out once, by rendering too.
		await compressorDelay();
		const { startRendering } = OfflineAudioContext.prototype;
		OfflineAudioContext.prototype.startRendering = async function () {
			const buffer = await startRendering.call(this);
			OfflineAudioContext.prototype.startRendering = startRendering;
			await swapProject({ proj: { id: "THREE", name: "三" }, mst: { on: true, gain: 12 } });
			return buffer;
		};
		await mixdown().catch((error) => why.push(error.message));
		OfflineAudioContext.prototype.startRendering = startRendering;
		await openProject(savedProjects().find((one) => one.id === "TWO"));
		const mastering = autoMaster(-14).catch((error) => why.push(error.message));
		await pi.state.change((draft) => {
			draft.proj = { id: "FOUR", name: "四" };
		});
		await mastering;
		return { why, mst: project.mst ?? null };
	});
	assert.deepEqual(seen, { why: Array(2).fill("途中で別の曲を開いたので、やめました。"), mst: null });
});
it("keeps a record of many singers together by its folder, and two records of one name apart", async () => {
	const gains = await studio.run(async () => {
		const song = (path, artist, lufs) => {
			project[`tag:${path}|1`] = { artist, album: "Reggae Hits" };
			project[`loud:${path}|1`] = [lufs, -1];
			return { id: "f:" + path, dir: "d", name: path, file: { name: path, size: 1 } };
		};
		const songs = [song("one/a", "Alton", -10), song("one/b", "Dennis", -14), song("two/a", "Gregory", -20)];
		let of;
		const real = writeManyTags;
		writeManyTags = (_songs, changes) => (of = changes);
		writeLoudnessTags(songs, { album: true });
		writeManyTags = real;
		return songs.map((one) => of(one).albumGain.toFixed(2));
	});
	assert.equal(gains[0], gains[1]);
	assert.notEqual(gains[0], gains[2]);
});
