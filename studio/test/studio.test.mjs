// The studio in a browser, end to end: node --test studio/test/studio.test.mjs [BROWSER=webkit|chromium] [SHOTS=dir]
import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, it } from "node:test";
import { played, studio, wav } from "./harness.mjs";

const BROWSER = process.env.BROWSER ?? "webkit";
let session;
before(async () => {
	session = await studio(BROWSER);
});
after(() => session.close());
beforeEach(() => session.fresh());
afterEach(() =>
	assert.deepEqual(
		session.errors.filter((error) => !/ScriptProcessor/.test(error)),
		[],
		"the page met an error",
	),
);
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} is not within ${by} of ${b}`);
const between = (value, low, high, what) =>
	assert.ok(value > low && value < high, `${what}: ${value} is not between ${low} and ${high}`);
const phase = () =>
	session.ev(() => {
		const time = now();
		const beatOf = (deck) => ((deck.pos(time) - deck.off) * deck.bpm) / 60;
		const x = mod(beatOf(deckA) - beatOf(deckB), 4);
		return x > 2 ? x - 4 : x;
	});
/** The first built-in song laid out in the DAW, and nothing else there. */
const songInDaw = () =>
	session.ev(async () => {
		unpackSong(BUILTIN_SONGS[0]);
		while (clips().length < 9 || pendingSaves) await new Promise((resolve) => setTimeout(resolve, 10));
	});
const click = (selector) => session.frame.click(selector);

it("syncs the second deck to the first, held key or not", async () => {
	await click(".deck.a .go");
	await session.sounds(0.5);
	await click('.deck.b button:has-text("SYNC")');
	await click(".deck.b .go");
	await session.sounds(0.9);
	near(await phase(), 0, 0.01, "phase");
	assert.equal(await session.ev(() => !!deckB.src.gr), true, "the changed tempo keeps its key");
	await session.ev(() => deckA.setPct(3));
	await session.sounds(0.5);
	near(await phase(), 0, 0.01, "phase after a tempo change");
	assert.ok(
		(await session.ev(async () => {
			let loudest = 0;
			for (let i = 0; i < 20; i++) {
				loudest = Math.max(loudest, analyserPeak(deckB.n.an));
				await new Promise((resolve) => setTimeout(resolve, 25));
			}
			return loudest;
		})) > 0.05,
		"B sounds",
	);
});
it("keeps an added song as it was over a reload", async () => {
	await session.frame.setInputFiles("#file", { name: "loop.wav", mimeType: "audio/wav", buffer: wav() });
	await session.until(() => localSongs[0]?.kept && songFacts(localSongs[0]).v === ANALYSIS_VERSION && !studying);
	assert.equal(
		await session.ev(() => $("list").querySelector(".tag")?.textContent),
		"内蔵",
		"a kept song needs no tag",
	);
	await session.ev(() => {
		selectedSongId = null;
		$("find").focus();
	});
	await session.page.keyboard.type("loop");
	await session.page.keyboard.press("Enter");
	const id = await session.until(() => [deckA, deckB].find((deck) => deck.track?.name === "loop")?.id);
	near(await session.ev(() => localSongs[0].bpm), 96, 0.2, "tempo");
	await session.ev((id) => {
		const deck = deckById(id);
		deck.seek(2.5);
		deck.q.pads[2].dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
	}, id);
	await session.until((id) => deckById(id).hot[2] != null && !pendingSaves, 5000, id);
	await session.open();
	assert.deepEqual(await session.ev((id) => [deckById(id).track.name, deckById(id).hot[2], localSongs.length], id), [
		"loop",
		2.5,
		1,
	]);
	await session.frame.setInputFiles("#file", { name: "loop.wav", mimeType: "audio/wav", buffer: wav() });
	assert.equal(await session.ev(() => localSongs.length), 1, "the same file again is one song");
});
it("edits the DAW: split, copy, paste, undo, redo", async () => {
	await click("[data-go=daw]");
	await session.ev(() => $("dSong").closest(".mnu").classList.add("open"));
	await session.frame.selectOption("#dSong", "nagare");
	const result = await session.until(() => clips().length > 8 && !pendingSaves && clips().length);
	const counts = (count) => session.until((count) => clips().length === count, 5000, count);
	await session.ev(() => {
		daw.sel = clips().find((clip) => clip.name === "hat").id;
		daw.pos = 32;
		renderDaw();
	});
	await click("[data-e=split]");
	await counts(result + 1);
	await session.ev(() => {
		editClip("copy");
		daw.pos = 260;
		editClip("paste");
	});
	await counts(result + 2);
	await click("[data-e=undo]");
	await click("[data-e=undo]");
	await counts(result);
	await click("[data-e=redo]");
	await counts(result + 1);
	await click("[data-e=fit]");
	assert.ok(
		await session.ev(() => (projectLength() - daw.scroll) * daw.zoom <= lanesCanvas.clientWidth),
		"the whole song shows",
	);
});
it("saves the mix as a WAV file", async () => {
	await songInDaw();
	await session.ev(() => $("dWav").click());
	const [[name, size, type]] = await session.outside(() => saved.length && saved);
	assert.match(name, /^DTM .*\.wav$/);
	assert.ok(size > 2e7);
	assert.equal(type, "audio/wav");
});
it("keeps a mix put on a deck over a reload", async () => {
	await songInDaw();
	await session.ev(() => $("dDeckB").click());
	await session.until(
		() =>
			deckB.track?.name === "ミックス 1" &&
			localSongs.find((song) => song.name === "ミックス 1")?.kept &&
			project["deck:B"] === deckB.track.id &&
			!pendingSaves,
		100_000,
	);
	await session.open();
	assert.deepEqual(await session.ev(() => [deckB.track.name, deckB.bpm, deckB.grid]), ["ミックス 1", 122, 4]);
});
it("plays the DAW", async () => {
	await songInDaw();
	await click("[data-go=daw]");
	await click("#dPlay");
	await session.until(() => daw.playing && dawPosition() > 1);
	assert.ok(
		(await session.ev(async () => {
			let loudest = 0;
			for (let i = 0; i < 20; i++) {
				loudest = Math.max(loudest, ...[...channelStrips.values()].map((x) => analyserPeak(x.an)));
				await new Promise((resolve) => setTimeout(resolve, 25));
			}
			return loudest;
		})) > 0.05,
	);
});
it("plays a ready-made beat on the sampler", async () => {
	await click("[data-go=pads]");
	await session.frame.selectOption("#sPre", "ダンスホール");
	await session.until(() => samplerState.q.length > 2 && Object.keys(samplerState.hits).length > 1);
});
it("takes a slice of a deck onto a pad", async () => {
	await click("[data-go=pads]");
	await session.ev(() => deckA.load(BUILTIN_SONGS[0]));
	await session.frame.locator(".pad").nth(14).click();
	await click("[data-cap=A]");
	await session.until(() => padAt(14).src.t === "slice");
});
it("silences the deck the crossfader leaves, both as loud in the middle", async () => {
	const settle = (at, a, b) =>
		session.ev(
			async ([at, a, b]) => {
				ensureAudio();
				setCrossfade(at);
				const off = () => Math.abs(deckA.n.x.gain.value - a) + Math.abs(deckB.n.x.gain.value - b);
				for (const end = now() + 3; off() > 0.01 && now() < end; ) await new Promise(requestAnimationFrame);
				return off();
			},
			[at, a, b],
		);
	for (const place of [
		[0, 1, 0],
		[0.5, Math.SQRT1_2, Math.SQRT1_2],
		[1, 0, 1],
	])
		assert.ok((await settle(...place)) <= 0.01, `at ${place[0]}`);
});
it("records what plays", async (t) => {
	if (await session.ev(() => $("rec").hidden)) return t.skip("this browser records nothing");
	await session.ev(() => deckA.play());
	await click("#rec");
	await session.sounds(1.5);
	await click("#rec");
	const [, size] = await session.outside(() => saved.find(([name]) => name.startsWith("DJ ")));
	assert.ok(size > 3000, `${size} bytes`);
});
it("shows a song an agent wrote into the project", async () => {
	await click("[data-go=dj]");
	await session.page.evaluate(() =>
		agent([{ key: "track:new", json: JSON.stringify({ name: "<b>新曲</b>", bpm: 100, kick: "X...X..." }) }]),
	);
	await session.until(
		() => $("list").textContent.includes("<b>新曲</b>") && $("msg").textContent.includes("届きました"),
	);
});
it("goes back to what is saved when a save is refused", async () => {
	await session.page.evaluate(() => {
		refuse = true;
	});
	const bpm = await session.ev(() => projectBpm());
	assert.notEqual(bpm, 77);
	await session.ev(() => commit({ bpm: 77 }));
	assert.equal(await session.ev(() => projectBpm()), bpm);
	assert.match(await session.ev(() => $("msg").textContent), /保存できませんでした/);
});
it("hands a request to Pi", async () => {
	await click("#askB");
	await session.frame.fill("#want", "静かな曲");
	await click("#ask");
	assert.deepEqual(await session.outside(() => handed.length > 0 && handed), ["静かな曲"]);
	assert.match(await session.ev(() => $("msg").textContent), /入力欄に入れました/);
});
it("copies a lyric when its button is pressed", async () => {
	await session.ev(async () => {
		await commit({ "lyric:irie": { title: "Irie", body: "one love", at: 1 } });
		showPage("voice");
		showVoicePage("lyric");
		// Stands for the clipboard, which belongs to whoever runs the test.
		window.copyHeard = new Promise((done) =>
			document.addEventListener(
				"copy",
				(event) => {
					event.preventDefault();
					done(event.target.value);
				},
				{ once: true },
			),
		);
	});
	await click("#lyC");
	assert.equal(await session.ev(() => copyHeard), "Irie\n\none love");
	assert.match(await session.ev(() => $("msg").textContent), /歌詞をコピーしました/);
});
it("obeys the buttons in Pi's title bar", async () => {
	const does = (action) =>
		session.page.evaluate(
			(action) =>
				document
					.querySelector("iframe")
					.contentWindow.postMessage({ channel: "hotmilk.dj", kind: "do", action }, "*"),
			action,
		);
	const told = (check) => session.outside(`(${check})(window.now) && [window.now]`).then(([state]) => state);
	await session.ev(async () => {
		showPage("dj");
		await deckA.load(BUILTIN_SONGS[0]);
		deckA.play();
	});
	const result = await told((state) => state?.on);
	assert.equal(result.title, await session.ev(() => deckA.track.name));
	await does("toggle");
	await told((state) => state && !state.on);
	assert.equal(await session.ev(() => deckA.playing), false);
	const at = await session.ev(() => deckA.pos());
	await does("toggle");
	await told((state) => state?.on);
	assert.ok(await session.ev((at) => deckA.playing && deckA.pos() >= at, at), "goes on where it stopped");
	await does("stop");
	await told((state) => state === null);
	assert.equal(await session.ev(() => deckA.playing), false);
	await does("nothing");
	await session.drawn();
});
it("refuses a file that is no project", async () => {
	const file = { name: "x.json", mimeType: "application/json", buffer: Buffer.from('{"a":1}') };
	await session.frame.setInputFiles("#bFile", file);
	await session.until(() => $("msg").textContent.includes("ではありません"));
});
it("takes in what it knows of a project file as another song, and keeps the one before whole", async () => {
	await songInDaw();
	const kept = () => session.ev(() => JSON.stringify(projectKeysMatching(EXPORTED_KEYS)));
	const before = await kept();
	const text = await session.ev(() =>
		JSON.stringify({
			format: "hotmilk.dj",
			version: 1,
			project: { ...projectKeysMatching(/^(trk|clip):/), bpm: 99, evil: 1 },
		}),
	);
	const file = { name: "p.json", mimeType: "application/json", buffer: Buffer.from(text) };
	await session.frame.setInputFiles("#bFile", file);
	await click("#sureY");
	await session.until(() => projectBpm() === 99);
	assert.equal(await session.ev(() => project.evil), undefined);
	await session.ev(() => openProject(savedProjects().find((song) => song.id !== songInWorkId())));
	await session.until(() => projectBpm() !== 99);
	assert.deepEqual(JSON.parse(await kept()), JSON.parse(before));
});
it("lists the files an earlier version kept in the browser", async () => {
	const page = await (await session.page.context().browser().newContext()).newPage();
	await page.goto(new URL("/m/view/browser-files.ts", session.page.url()).href);
	const [rows, text] = await page.evaluate(async () => {
		await new Promise((resolve) => {
			const asked = indexedDB.open("hotmilk.dj", 1);
			asked.onupgradeneeded = () => {
				const bytes = new TextEncoder().encode("sound").buffer;
				const row = { id: "a", name: "a.mp3", type: "audio/mpeg", size: 5, use: "library", added: 1, bytes };
				asked.result.createObjectStore("files", { keyPath: "id" }).put(row);
			};
			asked.onsuccess = () => {
				asked.result.close();
				resolve();
			};
		});
		const { listFiles, getFile } = await import("/m/view/browser-files.ts");
		return [await listFiles(), await (await getFile("a")).text()];
	});
	await page.context().close();
	assert.deepEqual(rows, [{ id: "a", name: "a.mp3", type: "audio/mpeg", size: 5, use: "library", added: 1 }]);
	assert.equal(text, "sound");
});
it("keeps and reads files again after the browser has closed its connection to them", async () => {
	const page = await (await session.page.context().browser().newContext()).newPage();
	await page.goto(new URL("/m/view/browser-files.ts", session.page.url()).href);
	const [listed, text] = await page.evaluate(async () => {
		const { listFiles, putFile, getFile } = await import("/m/view/browser-files.ts");
		const row = (id) => ({ id, name: `${id}.wav`, type: "audio/wav", use: "memo" });
		// The connections the module holds, as only the browser knows them.
		const held = new Set();
		const { transaction } = IDBDatabase.prototype;
		IDBDatabase.prototype.transaction = function (...asked) {
			held.add(this);
			return transaction.apply(this, asked);
		};
		await putFile(row("before"), new Blob(["one"]));
		await listFiles();
		for (const connection of held) connection.close();
		await putFile(row("after"), new Blob(["two"]));
		return [(await listFiles()).map((file) => file.id).sort(), await (await getFile("before")).text()];
	});
	await page.context().close();
	assert.deepEqual([listed, text], [["after", "before"], "one"]);
});
it("keeps a file while the browser's question about keeping files for good is not answered", async () => {
	const page = await (await session.page.context().browser().newContext()).newPage();
	await page.goto(new URL("/m/view/browser-files.ts", session.page.url()).href);
	const listed = await page.evaluate(async () => {
		navigator.storage.persist = () => new Promise(() => {});
		const { listFiles, putFile } = await import("/m/view/browser-files.ts");
		await putFile({ id: "a", name: "a.wav", type: "audio/wav", use: "memo" }, new Blob(["one"]));
		return (await listFiles()).map((file) => file.id);
	});
	await page.context().close();
	assert.deepEqual(listed, ["a"]);
});
it("saves a change of thousands of keys", async () => {
	await session.ev(() =>
		commit(Object.fromEntries(Array.from({ length: 4500 }, (_, i) => ["stat:song " + i, { r: 3 }]))),
	);
	await session.open();
	assert.equal(await session.ev(() => entriesOf("stat:").length), 4500);
});
it("closes a window by a press outside it, not by one that began in it", async () => {
	await session.ev(() => openSongDetails(BUILTIN_SONGS[0]));
	const box = await session.frame.locator("#song").boundingBox();
	const { mouse } = session.page;
	const isOpen = () => session.ev(() => $("song").open);
	await mouse.move(box.x + box.width / 2, box.y + 60);
	await mouse.down();
	await mouse.move(box.x - 8, box.y + 60);
	await mouse.up();
	assert.equal(await isOpen(), true, "a text was marked");
	await mouse.click(box.x + 4, box.y + box.height / 2);
	assert.equal(await isOpen(), true, "the rim was pressed");
	await mouse.click(box.x - 8, box.y + 60);
	assert.equal(await isOpen(), false);
});
it("changes the view of the devices page after a fader was put back where it was", async () => {
	await session.ev(() => openGearPage("mix"));
	const { x, y, width, height } = await session.frame.locator("#gvMix .fad input").first().boundingBox();
	const at = [x + width / 2, y + height / 2];
	const { mouse } = session.page;
	await mouse.click(...at);
	await mouse.down();
	await mouse.move(at[0], at[1] + 30, { steps: 4 });
	await mouse.move(...at, { steps: 4 });
	await mouse.up();
	await click("[data-gv=matrix]");
	assert.equal(await session.frame.locator("#gvMatrix").isVisible(), true);
});
it("counts a voice training once, also when the range is measured after it", async () => {
	await session.page.evaluate(() => {
		window.voice = 262;
	});
	await session.ev(() => {
		showPage("voice");
		showVoicePage("train");
		showTrainingSide("sing");
	});
	await click("#trGo");
	await session.until(() => trainingState.score.length > 0, 60_000);
	await click("#trGo");
	await session.until(() => project.voicelog?.length === 1);
	await click("#trRg");
	await session.until(() => trainingState.range);
	await click("#trRg");
	await session.until(() => !trainingState.range && !pendingSaves);
	assert.equal(await session.ev(() => project.voicelog.length), 1);
});
it("fits its pane at every size", async () => {
	for (const [width, height] of [
		[772, 704],
		[646, 704],
		[415, 704],
		[1200, 760],
		[1440, 960],
	]) {
		await session.page.setViewportSize({ width, height });
		for (const tab of ["dj", "daw", "mix", "dub", "pads", "voice", "memo", "train", "air", "home"]) {
			await session.ev((tab) => {
				const page = { mix: "daw", dub: "daw", memo: "voice", train: "voice" }[tab] ?? tab;
				if (page === "daw") {
					daw.view = tab === "daw" ? "edit" : tab;
				}
				showPage(page);
				if (page === "voice") showVoicePage(tab === "voice" ? "lyric" : tab);
				$("msg").className = "";
			}, tab);
			await session.drawn();
			const result = await session.ev(
				(tab) => ({
					over: document.documentElement.scrollWidth - innerWidth,
					tall: (() => {
						const section = $(`v-${{ mix: "daw", dub: "daw", memo: "voice", train: "voice" }[tab] ?? tab}`);
						return section.scrollHeight - section.clientHeight;
					})(),
					cut: [...document.querySelectorAll("button")]
						.filter(
							(button) =>
								button.offsetParent &&
								button.scrollWidth > button.clientWidth + 1 &&
								!button.closest(".p8,.pads,#dHeads,.inf,.shelf,.li"),
						)
						.map((button) => button.textContent || button.ariaLabel),
				}),
				tab,
			);
			assert.equal(result.over, 0, `${width} ${tab} is too wide`);
			assert.deepEqual(result.cut, [], `${width} ${tab}`);
			if (width >= 560) assert.ok(result.tall <= 1, `${width}x${height} ${tab} scrolls ${result.tall}`);
			if (process.env.SHOTS)
				await session.page.screenshot({ path: `${process.env.SHOTS}/${BROWSER}-${width}-${tab}.png` });
		}
	}
});
const add = async (name, buffer) => {
	await session.frame.setInputFiles("#file", { name, mimeType: "audio/wav", buffer });
	await session.until(
		(name) =>
			localSongs.find((song) => song.file?.name === name)?.kept &&
			songFacts(localSongs.find((song) => song.file?.name === name)).v === ANALYSIS_VERSION,
		20_000,
		name,
	);
};
it("keeps a steady song on the beats of a band whose tempo wanders", async () => {
	const band = played(70, 82, 0.035);
	await add("band.wav", band.wav);
	const other = played(60, 86, 0);
	await add("steady.wav", other.wav);
	await session.ev(async () => {
		await deckA.load(localSongs.find((song) => song.name === "band"));
		await deckB.load(localSongs.find((song) => song.name === "steady"));
	});
	assert.deepEqual(await session.ev(() => [!!deckA.beats, !!deckB.beats]), [true, false]);
	await session.ev(() => {
		deckA.seek(8);
		deckA.play();
		deckB.setSync(true);
		deckB.play();
	});
	await session.sounds(2.5);
	// against where the beats truly are, not where the studio thinks they are
	const at = (list, time) => {
		let i = 0;
		while (list[i + 1] < time) i++;
		return i + (time - list[i]) / (list[i + 1] - list[i]);
	};
	const off = [];
	for (let i = 0; i < 40; i++) {
		const [a, b] = await session.ev(() => {
			const time = now();
			return [deckA.pos(time), deckB.pos(time)];
		});
		const gap = at(band.beats, a) - at(other.beats, b);
		off.push(Math.abs(gap - Math.round(gap)) * (60 / 82) * 1000);
		await session.sounds(0.25);
	}
	off.sort((x, y) => x - y);
	assert.ok(
		off[20] < 15 && off[37] < 30,
		`beats apart by ${off[20].toFixed(1)} ms (median), ${off[37].toFixed(1)} ms (95%)`,
	);
	console.log(`# beats apart: ${off[20].toFixed(1)} ms median, ${off[37].toFixed(1)} ms at 95%`);
});
it("jumps to a cue in time, however late the finger", async () => {
	await session.ev(async () => {
		await deckA.load(BUILTIN_SONGS[0]);
		deckA.setHot(1, deckA.bt(64));
		deckA.play();
	});
	for (const ms of [730, 910, 1130]) {
		await session.sounds(ms / 1000);
		const [result, found] = await session.ev(() => {
			for (let i = 0; ; i++) {
				const t = audioCtx.currentTime;
				const n = deckA.bn(deckA.pos(t + 0.01));
				deckA.jumpTo(deckA.hot[1]);
				const m = deckA.bn(deckA.pos(t + 0.01));
				if (audioCtx.currentTime === t || i > 20) return [n, m];
			}
		});
		const shift = result - found;
		near(shift, Math.round(shift), 0.02, "beat phase kept");
		assert.ok(Math.abs(found - 64) <= 0.6);
	}
});
it("rides out a stalled page with the key held", async () => {
	await session.ev(() => {
		deckA.setPct(5);
		deckA.play();
	});
	await session.sounds(0.6);
	const spare = await session.ev(() => {
		const e = performance.now() + 200;
		while (performance.now() < e);
		return deckA.src.next - now();
	});
	assert.ok(spare > 0, `sound ran out ${-spare} s before the page came back`);
});
it("keeps the songs lined up to play next over a reload", async () => {
	for (const name of ["Hashi", "Sumi"])
		await session.frame.locator("#list tr", { hasText: name }).getByLabel("を次に流す").click();
	await session.outside(() => project().queue?.length === 2);
	await session.open();
	assert.deepEqual(await session.ev(() => songQueue), ["hashi", "sumi"]);
	await session.frame.locator("#list tr", { hasText: "Sumi" }).getByLabel("を次に流す曲から外す").click();
	await session.frame.locator("#list tr", { hasText: "Hashi" }).getByLabel("を次に流す曲から外す").click();
	await session.outside(() => project().queue === undefined);
});
it("mixes on by itself, song after song, without a silence", async () => {
	for (const [n, bpm] of [
		["one", 90],
		["two", 93],
		["three", 141],
		["four", 96],
	])
		await add(`${n}.wav`, played(14, bpm, 0).wav);
	await session.ev(() => {
		mixBeats = 4;
		autoDjHistory.length = 0;
		for (const n of ["one", "two", "three"]) toggleQueued(localSongs.find((song) => song.name === n));
		deckA.fresh = deckB.fresh = false;
	});
	await click("#dj");
	const heard = new Set();
	const begun = await session.ev(() => now());
	let sounding = null; // When a song was heard last; the first has a moment to begin.
	let longest = 0;
	for (let time = begun; heard.size < 4 && time < begun + 100; ) {
		await session.sounds(0.1);
		const [name, at] = await session.ev(() => [deckOnAir()?.track.name ?? null, now()]);
		time = at;
		if (name) {
			heard.add(name);
			sounding = time;
		} else if (sounding !== null) longest = Math.max(longest, time - sounding);
	}
	assert.ok(
		["one", "two", "three"].every((name) => heard.has(name)),
		[...heard].join(),
	);
	assert.ok(heard.size >= 4, "goes on past the queue");
	assert.ok(longest <= 0.5, `${longest} s of silence`);
});
it("asks before it replaces what is playing, in the page", async () => {
	await session.ev(() => {
		deckA.play();
		loadDeck(deckA, BUILTIN_SONGS[1]);
	});
	await session.until(() => $("sure").open);
	await click("#sureN");
	await session.until(() => !$("sure").open);
	assert.equal(await session.ev(() => deckA.playing), true);
});
it("brings the sound back after an interruption", async () => {
	await session.ev(() => deckA.play());
	await session.until(() => deckA.playing && deckA.pos() > 0.2);
	await session.ev(() => audioCtx.suspend());
	await session.until(() => audioCtx.state === "running", 5000);
	await session.until(() => $("lost").hidden, 5000);
	assert.equal(await session.page.evaluate(() => awake), true);
	await session.ev(() => deckA.pause());
	await session.outside(() => awake === false);
});
it("measures the speaker's delay from taps", async () => {
	await click(".top .mnb");
	await click("#prepB");
	await click("#pTap");
	await session.ev(async () => {
		const t0 = latencyRun.t;
		for (let i = 3; i < 11; i++) {
			const at = t0 + i * 0.7 + 0.21;
			while (now() < at) await new Promise((resolve) => setTimeout(resolve, 4));
			$("pTap").dispatchEvent(new PointerEvent("pointerdown"));
		}
	});
	near(await session.until(() => project.lat), 210, 25, "delay");
	if (process.env.SHOTS) await session.page.screenshot({ path: `${process.env.SHOTS}/${BROWSER}-prep.png` });
	await click("#pAuto");
	await click("#prepX");
});
it("plays every record at the chosen A, whatever its tempo", async () => {
	const result = await session.ev(async () => {
		const x = new Float32Array(SAMPLE_RATE * 20);
		for (let i = 0; i < x.length; i++)
			x[i] =
				0.3 * Math.sin((2 * Math.PI * 440 * 2 ** (-20 / 1200) * i) / SAMPLE_RATE) +
				0.15 * Math.sin((2 * Math.PI * 659.26 * 2 ** (-20 / 1200) * i) / SAMPLE_RATE); // a record 20 cents flat
		const wav = encodeWav(createBuffer([x, x]));
		const file = new File([wav], "flat.wav", { type: "audio/wav" });
		await addFiles([file]);
		return true;
	});
	assert.ok(result);
	await session.until(() => {
		const song = localSongs.find((song) => song.file?.name === "flat.wav");
		return song && songFacts(song).v === ANALYSIS_VERSION;
	});
	const hear = (setup) =>
		session.ev(async (setup) => {
			const song = localSongs.find((song) => song.file?.name === "flat.wav");
			await commit({ a4: setup.a4 }, false);
			await deckA.load(song);
			ensureAudio();
			deckA.setPct(setup.pct);
			const sp = audioCtx.createScriptProcessor(1024, 1, 1);
			const got = [];
			sp.onaudioprocess = (event) => got.push(new Float32Array(event.inputBuffer.getChannelData(0)));
			deckA.n.trim.connect(sp);
			sp.connect(audioCtx.destination);
			deckA.at = 1;
			deckA.play();
			while (got.length * 1024 < 2.5 * audioCtx.sampleRate) await new Promise(requestAnimationFrame);
			deckA.pause();
			sp.disconnect();
			deckA.n.trim.disconnect(sp);
			const y = new Float32Array(got.length * 1024);
			got.forEach((chunk, i) => y.set(chunk, i * 1024));
			const size = 32768;
			const magnitudes = createFft(size)(y, y.length - size - 4096);
			let peakBin = 0;
			for (let k = 100; k < (700 * size) / audioCtx.sampleRate; k++)
				if (magnitudes[k] > magnitudes[peakBin]) peakBin = k;
			const offset =
				(0.5 * (magnitudes[peakBin - 1] - magnitudes[peakBin + 1])) /
				(magnitudes[peakBin - 1] - 2 * magnitudes[peakBin] + magnitudes[peakBin + 1]);
			return ((peakBin + offset) * audioCtx.sampleRate) / size;
		}, setup);
	near(await hear({ a4: null, pct: 0 }), 434.95, 0.6, "as it is");
	near(await hear({ a4: 444, pct: 0 }), 444, 0.8, "at 444");
	near(await hear({ a4: 444, pct: 6 }), 444, 0.9, "at 444, faster");
});
it("lays out what is worth sampling in a song", async () => {
	await click("[data-go=dj]");
	await session.ev(() => openSampleFinder(BUILTIN_SONGS[1]));
	await session.until(() => !$("mineA").hidden, 40_000);
	const found = await session.ev(() => sampleFinds.get("sumi"));
	assert.equal(found.drums.kick.slice(0, 16), "x...x...x...x...");
	assert.notEqual(found.loops.length, 0, "loops");
	assert.notEqual(found.shots.length, 0, "single hits");
	assert.notEqual(found.breaks.length, 0, "breaks");
	assert.ok(
		found.breaks.some((x) => x.b <= 15.2),
		"finds the drum-only start",
	);
	if (process.env.SHOTS) await session.page.screenshot({ path: `${process.env.SHOTS}/${BROWSER}-mine.png` });
	await click("#mineP");
	await session.until(() => padAt(16)?.src.t === "slice" && !pendingSaves);
	const result = await session.ev(() => clips().length);
	await session.frame.locator("#mineL .mr", { hasText: "ループ 1" }).getByText("DTMへ").click();
	await session.until((count) => clips().length === count + 1, 5000, result);
	const e = await session.ev(async () => {
		const c = clips().find((clip) => clip.src.beats);
		const result = await ensureSource(c.src);
		return [result.loop, c.src.beats * secondsPerBeat(), result.buffer.duration, result.max];
	});
	near(e[0], e[1], 1e-6, "loop length");
	near(e[2], e[1], 0.001, "sound length");
	assert.ok(e[3] > 0.1);
	await click("#mineM");
	const [, size] = await session.outside(() => saved.find(([name]) => name.endsWith(".mid")));
	assert.ok(size > 100, `${size} bytes`);
	await click("#mineX");
});
it("plays a song from a folder that is linked", async () => {
	await session.page.evaluate(
		(list) => {
			window.music = list.map(([name, base64]) => [
				name,
				new Blob([Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0))]),
			]);
		},
		[
			["one.wav", played(20, 90, 0).wav.toString("base64")],
			["two.wav", played(20, 96, 0).wav.toString("base64")],
		],
	);
	await click("[data-go=dj]");
	await click("#addB");
	await click("#addM summary");
	await session.frame.locator("#dirs .dirb", { hasText: "riddim" }).click();
	await session.frame.getByText("このフォルダをつなぐ").click();
	await session.until(
		() => folderSongs.length === 2 && folderSongs.every((song) => songFacts(song).v === ANALYSIS_VERSION),
		30_000,
	);
	assert.equal(await session.ev(() => shownSongs.length), 2);
	await session.ev(() => loadDeck(deckA, folderSongs[0]));
	await session.until(() => deckA.track?.id.startsWith("m:"));
	assert.equal(await session.ev(() => project["deck:A"]), "m:riddim/one.wav");
});
it("prints a dub as it was played on the desk", async () => {
	await session.ev(async () => {
		const changes = { bpm: 120, dubrec: null };
		for (const key of Object.keys(project)) if (/^(trk|clip):/.test(key)) changes[key] = null;
		await commit(changes);
		unpackSong(BUILTIN_SONGS[0]);
		daw.view = "dub";
		showPage("daw");
	});
	await session.until(() => document.querySelectorAll("#dDub .drop").length === 7);
	await click("#dubR");
	await session.until(() => daw.playing && dawPosition() > 1);
	await click("#dDub .drop >> nth=0");
	await session.until(() => channelStrips.get(tracks()[0].id).gate.gain.value < 0.01, 3000);
	await session.sounds(0.3);
	await click("#dDub .drop >> nth=0");
	await session.until(() => channelStrips.get(tracks()[0].id).gate.gain.value > 0.99, 3000);
	await click("#dubR");
	await session.ev(() => stopDaw());
	const ev = await session.until(() => project.dubrec?.ev?.length >= 2 && project.dubrec.ev);
	assert.deepEqual(
		ev.map((move) => move[2]),
		[0, 1],
	);
	const [cut, full] = await session.ev(
		async ([a, b]) => {
			const mix = await mixdown({ raw: true });
			const x = mix.getChannelData(0);
			const energy = (from, to) => {
				let sum = 0;
				for (
					let i = Math.round(from * secondsPerBeat() * SAMPLE_RATE);
					i < to * secondsPerBeat() * SAMPLE_RATE;
					i++
				)
					sum += x[i] * x[i];
				return Math.sqrt(sum / (to - from));
			};
			return [energy(a + 0.02, b - 0.02), energy(16, 20)];
		},
		[ev[0][0], ev[1][0]],
	);
	assert.ok(cut < full * 0.6, `${cut} of ${full}`);
});
it("plays a memo that was recorded", async () => {
	await session.ev(() => {
		showPage("voice");
		showVoicePage("memo");
	});
	await click("#meR");
	await session.sounds(1.2);
	await click("#meR");
	const found = await session.until(() => memos()[0]);
	assert.ok(found.dur > 0.7);
	await session.frame.locator("#meL .try").first().click();
	await session.until(() => memoPlayback);
});
it("keeps a verse as it is typed, with a mark for each line", async () => {
	await session.ev(() => {
		showPage("voice");
		showVoicePage("lyric");
	});
	await click("#lyNew");
	await session.until(() => !$("lyE").hidden);
	await session.frame.fill("#lyB", "とまらない\nかえらない");
	await session.ev(() => {
		document.activeElement.blur();
		const area = $("lyB");
		area.value += "\nのこる";
		area.oninput();
		renderLyrics();
	});
	await session.until(() => project["lyric:" + currentLyricId].body.includes("のこる"));
	await session.frame.fill("#lyB", "とまらない\nかえらない");
	await session.until(() => project["lyric:" + currentLyricId].body.includes("かえらない"));
	assert.equal(await session.ev(() => document.querySelectorAll("#lyG i").length), 2);
});
it("scores a held note by how near it is sung", async () => {
	await session.ev(() => {
		showPage("voice");
		showVoicePage("train");
		showTrainingSide("sing");
	});
	await session.page.evaluate(() => {
		window.voice = 146.83;
	});
	await session.frame.selectOption("#trD", "long");
	await click("#trGo");
	await session.until(() => trainingState.score.length > 0, 20_000);
	assert.ok(await session.ev(() => trainingState.score[0] > 0.8), "a D sung on D");
	await click("#trGo");
});
it("changes to a copied pattern on the bar", async () => {
	await session.ev(async () => {
		showPage("pads");
		const changes = {};
		for (const key of Object.keys(project)) if (/^(seq|pad):/.test(key)) changes[key] = null;
		await commit(changes);
		samplerState.slot = 0;
		samplerState.sel = 0;
		samplerState.bank = 0;
		samplerState.page = 0;
		renderSampler();
	});
	await click("#steps button >> nth=0");
	await session.frame
		.locator("#steps button")
		.nth(4)
		.click({ modifiers: ["Shift"] });
	assert.equal(await session.ev(() => sequenceOf(0).slice(0, 5)), "x...X");
	await session.ev(() => $("sCopy").click());
	await session.until(() => samplerState.slot === 1 && sequenceOf(0, 1).startsWith("x...X"));
	await click("#steps button >> nth=8");
	await session.until(() => sequenceOf(0, 1)[8] === "x");
	assert.equal(await session.ev(() => sequenceOf(0, 0)[8]), ".");
	await click("#sPlay");
	await session.until(() => samplerState.playing);
	await session.frame.locator("#sSlots button").nth(0).click();
	await session.until(() => samplerState.slot === 0 && samplerState.want == null, 8000);
});
it("moves a note on the piano roll with the mouse", async () => {
	await session.ev(async () => {
		const src = { t: "notes", sound: "lead", bars: 1, notes: [[2, 2, 55]] };
		await commit({
			"trk:t": { name: "音", vol: 0.8, ord: 1 },
			"clip:c": { trk: "t", at: 0, len: 16, off: 0, name: "n", src },
		});
		showPage("daw");
		daw.view = "edit";
		daw.sel = "c";
		daw.oct = 48;
		renderDaw();
	});
	await session.drawn();
	// Where the roll shows step 2.6 and step 6.6 of the note's row.
	const [from, to] = await session.ev(() => {
		$("roll").scrollIntoView({ block: "center" });
		const rect = $("roll").getBoundingClientRect();
		const placeOf = (step) => {
			for (let y = rect.top + 2; y < rect.bottom; y += 2)
				for (let x = rect.left + 1; x < rect.right; x++) {
					const position = rollEventPosition({ clientX: x, clientY: y });
					if (position.m === 55 && !position.key && position.f >= step) return [x, y + 2];
				}
			return null;
		};
		return [placeOf(2.6), placeOf(6.6)];
	});
	await dragOver(from, to);
	await session.until(() => String(project["clip:c"].src.notes) === "6,2,55");
});
it("plays a dub it made by itself", async () => {
	await songInDaw();
	await session.ev(() => {
		daw.view = "dub";
		showPage("daw");
	});
	await session.frame.getByText("おまかせDUB").click();
	await session.until(() => project.dubrec?.ev?.length > 5 && daw.playing);
});
it("kills a band until it is pressed again", async () => {
	await session.frame.locator("#kA .kill", { hasText: "LOW" }).click();
	assert.equal(await session.ev(() => deckA.p.low), -26);
	await session.frame.locator("#kA .kill", { hasText: "LOW" }).click();
	assert.equal(await session.ev(() => deckA.p.low), 0);
});
it("draws the pitch of a voice that sings freely", async () => {
	await session.ev(() => {
		showPage("voice");
		showVoicePage("train");
		showTrainingSide("sing");
	});
	await session.frame.selectOption("#trD", "free");
	await click("#trGo");
	await session.until(() => trainingState.line.length > 5, 15_000);
	await click("#trGo");
});
it("takes a number typed on a dial", async () => {
	await session.ev(async () => {
		const changes = { mst: null, dub: null, dubrec: null, bpm: 120 };
		for (const key of Object.keys(project)) if (/^(trk|clip):/.test(key)) changes[key] = null;
		await commit(changes);
		await commit({
			"trk:t": { name: "声", vol: 0.8, ord: 1 },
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
						[4, 4, 60, 40],
					],
				},
			},
		});
		showPage("daw");
		daw.view = "mix";
		renderDaw();
	});
	await session.frame.getByLabel("声 を細かく調整").click();
	await session.frame.locator("#fine .full2", { hasText: "低音の位置" }).locator("span").click();
	await session.frame.locator(".typein").fill("85");
	await session.frame.locator(".typein").press("Enter");
	await session.until(() => project["trk:t"].loF === 85);
	await session.frame.locator("#fine .full2", { hasText: "しきい値" }).locator("span").click();
	await session.frame.locator(".typein").fill("-30");
	await session.frame.locator(".typein").press("Enter");
	await session.until(() => project["trk:t"].c?.th === -30);
	await click("#fineX");
});
it("closes a page's settings when another page is opened", async () => {
	await session.ev(() => openDjSettings());
	await session.until(() => !$("fine").hidden);
	await click("[data-go=pads]");
	await session.until(() => $("fine").hidden);
});
it("listens to a song on another output, from its middle", async () => {
	await session.ev(async () => {
		showPage("dj");
		currentShelf = "all";
		renderShelves();
		renderSongList();
		selectedSongId = BUILTIN_SONGS[0].id;
		markSelectedSong();
	});
	await session.page.evaluate(() => {
		window.calls = [];
	});
	await click(".libr .mnb");
	await click("#monB");
	await session.until(() => macState.outs?.length === 2);
	await session.frame.getByLabel("音の出口").selectOption("coreaudio/x");
	await session.until(() => macState.now.player.output === "coreaudio/x");
	await session.ev(() => previewSelected());
	await session.until(() => macState.now.player.status === "playing" && $("fineC").textContent.includes("Nagare"));
	const [up, calls] = await session.page.evaluate(() => [taken.ear, calls]);
	assert.equal(up[1], "RIFF");
	const payload = calls.find(([name]) => name === "airPlay")[1];
	assert.equal(payload.from, "upload");
	assert.ok(payload.at > 20);
	await session.frame.getByLabel("一時停止").click();
	await session.until(() => macState.now.player.status === "paused");
});
it("takes in only an address, not a search, from the spare player", async () => {
	await click(".libr .mnb");
	await click("#monB");
	await session.frame.fill("#monW", "king tubby");
	await session.frame.getByRole("button", { name: "聴く", exact: true }).click();
	await session.until(() => macState.now.player.title === "king tubby");
	await session.frame.getByRole("button", { name: "取り込む", exact: true }).click();
	assert.equal(await session.page.evaluate(() => calls.some(([name]) => name === "deskFetch")), false);
	await session.frame.fill("#monW", "https://example.com/song");
	await session.frame.getByRole("button", { name: "取り込む", exact: true }).click();
	await session.until(() => linkedFolders().some((folder) => folder.path === "101 Studio"));
});
it("writes the mix into Music in a chosen format", async () => {
	await session.ev(async () => {
		const changes = { bpm: 120, mst: null, dub: null, dubrec: null };
		for (const key of Object.keys(project)) if (/^(trk|clip):/.test(key)) changes[key] = null;
		await commit(changes);
		await commit({
			"trk:t": { name: "音", vol: 0.8, ord: 1 },
			"clip:c": {
				trk: "t",
				at: 0,
				len: 8,
				off: 0,
				name: "n",
				src: { t: "notes", sound: "bass", bars: 1, notes: [[0, 8, 40]] },
			},
		});
		showPage("daw");
		daw.view = "edit";
		renderDaw();
	});
	await session.ev(() => $("dOut").click());
	await session.frame.getByLabel("形式", { exact: true }).selectOption("flac");
	await session.frame.locator("#fine").getByLabel("曲名").fill("夜明け");
	await session.frame.getByText("ミュージックに保存").click();
	await session.until(() => $("fineC").textContent.includes("「夜明け.flac」を保存しました"), 40_000);
	const up = await session.page.evaluate(() => Object.entries(taken).findLast(([id]) => id.startsWith("mix"))[1]);
	assert.equal(up[1], "RIFF");
	assert.ok(up[0] > 44100 * 4 * 6);
	await click("#fineX");
});
it("plays a station found by its genre", async () => {
	await session.page.evaluate(() => {
		calls.length = 0;
	});
	await click("[data-go=air]");
	await session.until(() => radioView.voices?.length === 2);
	await session.frame.getByText("レゲエ", { exact: true }).click();
	await session.until(() => document.querySelectorAll("#airR .ar").length === 2);
	assert.equal(await session.ev(() => document.querySelectorAll("#airR b").length), 0, "a station's words are words");
	await session.frame.getByLabel("Dub Lab をお気に入りに入れる").click();
	await session.until(() => project.fav?.length === 1);
	await session.frame.locator("#airR .arn", { hasText: "Dub Lab" }).first().click();
	await session.until(() => $("airT").textContent === "Dub Lab" && !$("airL").hidden);
	await click("#airX");
	await session.until(() => macState.now.player.status === "idle");
});
it("takes a song out of the player's queue", async () => {
	await click("[data-go=air]");
	await session.frame.fill("#airW", "augustus pablo");
	await click("#airWp");
	await session.until(() => document.querySelectorAll("#airQ .ar").length === 1);
	await session.frame.fill("#airW", "king tubby");
	await click("#airWa");
	await session.until(() => document.querySelectorAll("#airQ .ar").length === 2);
	await session.frame.getByLabel("king tubby をキューから外す").click();
	await session.until(() => document.querySelectorAll("#airQ .ar").length === 1);
	await click("#airX");
	await session.until(() => macState.now.player.status === "idle");
});
it("turns the music down only while the MC speaks", async () => {
	await session.ev(async () => {
		showPage("dj");
		setCrossfade(0);
		await deckA.load(BUILTIN_SONGS[0]);
		deckA.play();
	});
	await session.sounds(0.4);
	const at = await session.ev(() =>
		speakMc("{title}、{show}", { soon: 0.1 }).then(() => ({
			said: mcState.said[0][1],
			len: [...mcState.voices].at(-1).buffer.duration,
			wait: mcState.till - now(),
		})),
	);
	assert.equal(at.said, "Nagare、101 ラジオ");
	assert.ok(at.wait < at.len + 4.3);
	await session.until(() => mcState.till - now() < 0.25 && now() < mcState.till);
	assert.ok((await session.ev(() => duckGain.gain.value)) < 0.45, "music under the words");
	await session.until(() => now() > mcState.till + 1.6);
	assert.ok((await session.ev(() => duckGain.gain.value)) > 0.95, "music back");
});
it("plays the decks from a DDJ", async () => {
	const play = (...bytes) => session.page.evaluate((list) => gear.play(...list), bytes);
	await session.ev(async () => {
		showPage("dj");
		stopAutoMix();
		await deckA.load(BUILTIN_SONGS[0]);
		await deckB.load(BUILTIN_SONGS[1]);
		deckA.seek(20);
	});
	await session.page.evaluate(() => gear.plug("DDJ-FLX4"));
	await session.until(() => controllers.size === 1);
	await play(0x90, 11, 127, 0x90, 11, 0);
	await session.until(() => deckA.playing);
	await session.page.waitForFunction(() =>
		gear.sent.some(({ id, bytes }) => id === "8" && `,${bytes},`.includes(",144,11,127,")),
	);
	// The tempo slider and the faders send two halves of one value.
	await play(0xb0, 0, 96, 0xb0, 32, 0);
	await play(0xb1, 19, 0, 0xb1, 51, 0, 0xb6, 31, 127, 0xb6, 63, 127);
	await session.until(() => crossfade === 1 && deckB.p.vol === 0);
	assert.equal(await session.ev(() => deckA.pct), 8);
	await play(0x97, 0x62, 127, 0x97, 0x62, 0);
	await session.until(() => deckA.loop?.beats === 1);
	await play(0x97, 0x62, 127, 0x97, 0x62, 0);
	await session.until(() => !deckA.loop);
	// A quarter turn back scratches by a quarter of a record's turn, and with slip the song has gone on meanwhile.
	const slipped = await session.ev(() => {
		deckA.setSlip(true);
		return [deckA.pos(), now(), deckA.rate];
	});
	await play(0x90, 0x36, 127);
	for (let i = 0; i < 18; i++) await play(0xb0, 0x22, 54);
	await session.until(() => deckA.scr);
	await session.until(([at]) => Math.abs(deckA.scr.to - at + 0.45) < 0.12, 3000, slipped); // a quarter turn back
	await play(0x90, 0x36, 0);
	await session.until(() => deckA.playing && !deckA.scr);
	near(
		await session.ev(([at, time, rate]) => deckA.pos() - (at + (now() - time) * rate), slipped),
		0,
		0.03,
		"the song went on under the scratch",
	);
});
it("learns a control of another controller, whose keys play notes", async () => {
	const play = (...bytes) => session.page.evaluate((list) => gear.play(...list), bytes);
	await session.page.evaluate(() => gear.plug("KEYS 25"));
	await session.until(() => [...controllers.values()][0]?.name === "KEYS 25");
	const heard = await session.ev(async () => {
		const notes = [];
		window.stopNotes = onPlayedNote((note) => {
			notes.push(note);
			return true;
		});
		window.playedNotes = notes;
		gearLine.learning = { action: "vol", deck: "A" };
		return notes.length;
	});
	assert.equal(heard, 0);
	await play(0x90, 60, 100);
	await play(0xb0, 74, 10);
	await session.until(() => project["gearmap:KEYS 25"]?.["176:74"]);
	await play(0xb0, 74, 0);
	await session.until(() => deckA.p.vol === 0);
	await session.ev(() => gearLine.learning === null);
	await play(0x90, 64, 127, 0x80, 64, 0);
	await session.until(() => playedNotes.length >= 2);
	const last = await session.ev(() => {
		stopNotes();
		return playedNotes.slice(-2).map(({ on, note }) => [on, note]);
	});
	assert.deepEqual(last, [
		[true, 64],
		[false, 64],
	]);
	await session.page.evaluate(() => {
		gear.now = { ...gear.now, inputs: [], outputs: [] };
		gear.state++;
	});
	await session.until(() => controllers.size === 0);
});
it("sends a deck to the headphones before its fader", async () => {
	const ear = await session.ev(async () => {
		ensureAudio();
		await updatePhones({ mode: "split" });
		const tap = audioCtx.createAnalyser();
		tap.fftSize = 1024;
		phonesBus.out.connect(tap);
		await deckB.load(BUILTIN_SONGS[1]);
		setMixerParam(deckB, "vol", 0);
		deckB.play();
		const loudest = async () => {
			let most = 0;
			for (let i = 0; i < 40; i++) {
				most = Math.max(most, analyserPeak(tap));
				await new Promise((resolve) => setTimeout(resolve, 20));
			}
			return most;
		};
		const before = await loudest();
		toggleEar(deckB);
		const after = await loudest();
		toggleEar(deckB);
		deckB.pause();
		setMixerParam(deckB, "vol", 0.85);
		await updatePhones({ mode: "off" });
		return [before, after];
	});
	assert.ok(ear[0] < 0.01 && ear[1] > 0.05, String(ear));
});
it("plays a song in the other deck's key at its own tempo", async () => {
	const matched = await session.ev(async () => {
		await deckA.load(BUILTIN_SONGS[0]);
		await deckB.load(BUILTIN_SONGS[1]);
		deckB.matchKey();
		deckB.play();
		return [deckB.semi, deckB.keyName, deckA.keyName];
	});
	assert.deepEqual(matched, [4, "Am", "Am"]);
	near(await session.ev(() => deckB.bend), 2 ** (4 / 12), 0.001, "four semitones");
	await session.until(() => deckB.pos() > 0.2);
	const place = () => session.ev(() => [deckB.pos(), now()]);
	const [at, time] = await place();
	await session.sounds(0.5);
	const [later, then] = await place();
	near((later - at) / (then - time), 1, 0.02, "tempo");
	await session.ev(() => deckB.matchKey());
	assert.equal(await session.ev(() => deckB.semi), 0, "pressed again, its own key");
});
it("repeats a pad for as long as it is held", async () => {
	await session.ev(async () => {
		showPage("pads");
		await ensureSource(padAt(3).src);
		window.struck = [];
		const trigger = triggerPad;
		triggerPad = (...hit) => {
			struck.push(hit);
			return trigger(...hit);
		};
	});
	await session.frame.locator("#v-pads button", { hasText: /^1\/16$/ }).click();
	const pad = await session.frame.locator(".pad").nth(3).boundingBox();
	await session.page.mouse.move(pad.x + 20, pad.y + 20);
	await session.page.mouse.down();
	await session.until(() => struck.length >= 5);
	await session.page.mouse.up();
	const count = await session.ev(() => struck.length);
	await session.sounds(0.4);
	assert.equal(await session.ev(() => struck.length), count, "nothing after the finger");
});
it("has a singing app sing only the phrases that changed", async () => {
	const sung = () =>
		session.page.evaluate(() => calls.filter(([name]) => name === "singPhrase").map(([, args]) => args));
	const src = {
		t: "sing",
		len: 16,
		singer: "vs:1:2:3",
		notes: [
			{ at: 0, len: 1, midi: 60, word: "と" },
			{ at: 1, len: 1, midi: 62, word: "ー" },
			{ at: 2, len: 1, midi: 64, word: "おっ" },
			{ at: 8, len: 2, midi: 65, word: "く", depth: 40 },
		],
	};
	const heard = await session.ev(async (src) => {
		await commit({ bpm: 120 });
		const { buffer } = await ensureSource(src);
		const samples = buffer.getChannelData(0);
		const rate = buffer.sampleRate;
		const loud = (from, to) => {
			let most = 0;
			for (let i = Math.round(from * rate); i < to * rate; i++) most = Math.max(most, Math.abs(samples[i]));
			return most;
		};
		return [loud(0.05, 1.2), loud(1.9, 3.5), loud(3.8, 4.9), loud(5.4, 8)];
	}, src);
	between(heard[0], 0.1, 2, "the first phrase");
	between(heard[1], -1, 0.001, "the rest after it");
	between(heard[2], 0.1, 2, "the second phrase");
	between(heard[3], -1, 0.001, "the rest after that");
	const first = await sung();
	assert.equal(first.length, 2);
	assert.deepEqual(
		first[0].notes.map(({ word, midi }) => [word, midi]),
		[
			["と", 60],
			["お", 62],
			["お", 64],
		],
	);
	assert.equal(first[1].notes[0].at, 0);
	assert.equal(first[1].notes[0].depth, 40);
	await session.ev((src) => ensureSource(src), {
		...src,
		notes: src.notes.map((note) => (note.midi === 65 ? { ...note, midi: 67 } : note)),
	});
	assert.equal((await sung()).length, 3, "one phrase changed, one is sung again");
	// Kept in the browser: a page opened anew needs the app no more.
	await session.until(async () => (await pi.files.list()).filter(({ id }) => id.startsWith("sung:")).length === 3);
	assert.equal(
		await session.ev(async (src) => {
			sungPhrases.clear();
			await ensureSource({ ...src, len: 17 });
			return true;
		}, src),
		true,
	);
	assert.equal((await sung()).length, 3);
	await session.ev(() => commit({ bpm: null }));
});
for (const [name, tab] of [
	["スピーカーを作る", "スピーカー設計"],
	["ハーモニカを吹く", "ハーモニカ"],
])
	it(`opens "${tab}" from the home page`, async () => {
		await click("[data-go=home]");
		await session.frame.locator("#hDoors").getByText(name, { exact: true }).click();
		assert.equal(
			await session.frame.getByText(tab, { exact: true }).and(session.frame.locator(".on:visible")).count(),
			1,
		);
	});
it("opens the speaker design from any page's menu", async () => {
	await click("[data-go=dj]");
	await click(".top .mnb");
	await click("#speakerB");
	assert.equal(await session.frame.locator("#gvSpeaker").isVisible(), true);
});
it("opens what is found by its name", async () => {
	const type = async (text) => {
		await session.ev(() => openFinder());
		await session.frame.locator("#finQ").fill(text);
		return session.ev(() => finder.rows.map((row) => [row.name, row.kind]));
	};
	await session.ev(async () => {
		await commit({ "idea:zz": { text: "夜明けのサビ #hook", at: 1 } });
		showPage("home");
	});
	assert.equal((await type("さんぷら"))[0][0], "サンプラー");
	await session.page.keyboard.press("Enter");
	assert.equal(await session.ev(() => currentPage), "pads");
	assert.equal(await session.ev(() => $("finder").open), false);
	const mix = await type("mix");
	const names = mix.map(([name]) => name);
	assert.ok(names.includes("ミックス"), `by its name: ${names}`);
	assert.ok(names.includes("次の曲へつなぐ"), `by another word for it: ${names}`);
	await session.page.keyboard.press("Escape");
	assert.deepEqual((await type("nagare"))[0], ["Nagare", "曲"]);
	await session.page.keyboard.press("Escape");
	assert.deepEqual((await type("夜明け"))[0], ["夜明けのサビ #hook", "言葉"]);
	await session.page.keyboard.press("Enter");
	assert.equal(await session.ev(() => noteView.open), "idea:zz");
	// Two words narrow it down; nonsense is left for Pi.
	assert.equal((await type("声 編集"))[0][0], "声を編集する");
	await session.page.keyboard.press("Escape");
	const none = await type("ゃゅょ???[(");
	assert.equal(none.length, 1);
	assert.match(none[0][0], /^Pi に頼む/);
	await session.page.keyboard.press("Escape");
	// Every action's code is there to run.
	assert.deepEqual(
		await session.ev(() => FINDER_ACTIONS.filter(([, , run]) => typeof run !== "function").map(([name]) => name)),
		[],
	);
});
it("turns the finder on and off with a key", async () => {
	await click("[data-go=dj]"); // The keys go to what was pressed last.
	await session.page.keyboard.press("Meta+k");
	assert.equal(await session.ev(() => $("finder").open), true);
	await session.page.keyboard.press("Meta+k");
	assert.equal(await session.ev(() => $("finder").open), false);
});
it("performs its words phrase by phrase, on the beat", async () => {
	const result = await session.ev(async () => {
		await commit({ mc: { style: "sound" } });
		const phrases = phrasesOf("フォワード！ Dolly My Baby！ 夜は、これから。");
		const buffer = await synthesizeMc("フォワード！ Dolly My Baby！ 夜は、これから。", 120);
		const x = buffer.getChannelData(0);
		const starts = [];
		let quiet = 1e9;
		for (let i = 0; i < x.length; i++) {
			if (Math.abs(x[i]) > 0.02) {
				if (quiet > buffer.sampleRate * 0.05) starts.push(i / buffer.sampleRate);
				quiet = 0;
			} else quiet++;
		}
		const all = [];
		for (const style of ["radio", "sound", "english"]) {
			await commit({ mc: { style, name: "SHOW" } });
			const song = { name: "Tune", artist: "Singer", bpm: 90, id: "x" };
			for (const kind of Object.keys(MC_PHRASES[style]))
				for (let i = 0; i < 20; i++) all.push(pickPhrase(kind, { song, next: song, prev: song }));
			// Without a song before, nothing speaks of one.
			for (let i = 0; i < 20; i++) all.push(presentSong(song, undefined));
		}
		await commit({
			mc: { ...MC_DEFAULTS, style: "sound", quick: ["ようこそ、今夜も最後まで楽しんでいってください。"] },
		});
		const quick = mcSettings().quick;
		await commit({ mc: null });
		return {
			words: phrases.map((phrase) => phrase.words),
			throws: echoThrows.get(buffer).length,
			starts,
			unfilled: all.filter((words) => !words || /[{}]|undefined/.test(words)),
			quick: quick === MC_QUICK.sound,
		};
	});
	assert.deepEqual(result.words, ["フォワード！", "Dolly My Baby！", "夜は、これから。"]);
	assert.equal(result.throws, 3);
	assert.equal(result.starts.length, 3);
	for (const start of result.starts.slice(1))
		near((start - result.starts[0]) % 0.25, 0, 0.02, "a phrase starts on a half beat");
	assert.deepEqual(result.unfilled, []);
	assert.ok(result.quick, "the first one-touch words follow the style");
});
/** The strip of the DJ page that says what runs by itself, as it is read there. */
const strip = () =>
	session.ev(() =>
		$("onAir").checkVisibility()
			? {
					badges: [...$("onAirS").children].map((badge) => badge.innerText.replace(/\s+/g, " ")),
					next: $("onAirN").innerText,
					when: $("onAirW").innerText,
					stop: $("onAirX").innerText,
				}
			: null,
	);
const stripShows = (text) =>
	session.until((text) => $("onAir").innerText.replace(/\s+/g, " ").includes(text), 15_000, text);
it("says on the DJ page what the decks will mix by themselves", async () => {
	await session.page.setViewportSize({ width: 1100, height: 700 });
	await session.ev(async () => {
		await deckA.load(BUILTIN_SONGS[0]);
		deckA.play();
	});
	await session.drawn();
	assert.equal(await strip(), null, "a deck played by hand does not run by itself");
	await session.ev(() => toggleQueued(BUILTIN_SONGS[1]));
	await session.ev(() => toggleQueued(BUILTIN_SONGS[2]));
	await session.ev(() => {
		deckB.fresh = false; // Played already: the next is taken from the queue.
	});
	await click("#dj");
	await stripShows("Sumi");
	const shown = await strip();
	assert.deepEqual(shown.badges, ["おまかせDJ"]);
	assert.equal(shown.next, "Sumi");
	assert.match(shown.when, /^あと \d+:\d\d · ほかに 1 曲$/);
	await click("#onAirX");
	await session.until(() => $("onAir").hidden);
	assert.equal(await session.ev(() => deckA.playing), true, "the song plays on");
});
it("ends a show from the DJ page that says it is on", async () => {
	await session.page.setViewportSize({ width: 1100, height: 700 });
	await click("[data-go=air]");
	await click("#airOn");
	await click("[data-go=dj]");
	await stripShows("番組中");
	assert.deepEqual((await strip()).badges, ["番組中 101 ラジオ", "おまかせDJ"]);
	await click("#onAirX");
	await session.until(() => $("onAir").hidden);
	assert.equal(await session.ev(() => mcState.on), false);
});
it("tells a broadcast from a recording on the DJ page", async () => {
	await session.page.setViewportSize({ width: 1100, height: 700 });
	const cast = (to) =>
		session.ev(async (to) => {
			castState.to = to;
			await startCast();
		}, to);
	await cast("rtmp://somewhere/live");
	await stripShows("配信中");
	await session.ev(() => endCast());
	await session.until(() => $("onAir").hidden);
	await cast("");
	await stripShows("録音中");
	await session.ev(() => endCast());
});
it("runs a show from its opening to its end", async () => {
	await session.ev(async () => {
		deckA.pause();
		if (deckB.playing) deckB.pause();
		await commit({
			mc: {
				...MC_DEFAULTS,
				talk: "many",
				horn: 0,
				time: 0,
				lines: ["お便りです。"],
				songs: { [BUILTIN_SONGS[1].id]: "この曲は特別です。" },
			},
		});
		mcState.said = [];
		songQueue = [BUILTIN_SONGS[1].id, BUILTIN_SONGS[2].id];
		deckA.fresh = deckB.fresh = false;
		mixBeats = 4;
		showPage("air");
	});
	await click("#airOn");
	await session.until(() => mcState.on && mcState.said.length >= 1, 20_000);
	const first = await session.ev(() => mcState.said.map((x) => x[1]).join("|"));
	assert.match(first, /101 ラジオ/);
	assert.match(first, /この曲は特別です/);
	await session.until(() => deckOnAir()?.other.fresh && deckOnAir().other.track && !deckOnAir().other.loading, 20_000);
	await session.until(() => now() > mcState.till + 0.5, 20_000);
	await session.ev(() => {
		const deck = deckOnAir();
		deck.seek(deck.tail - ((mixBeats * 60) / deck.pace + 14) * deck.rate);
	});
	await session.until(() => mcState.said.some((x) => x[1].includes("Hashi")), 15_000);
	const was = await session.ev(() => deckOnAir().track.id);
	await session.ev(() => {
		const deck = deckOnAir();
		deck.seek(deck.tail - ((mixBeats * 60) / deck.pace + 1) * deck.rate);
	});
	await session.until((previous) => !activeFade && deckOnAir()?.track.id !== previous, 20_000, was);
	await session.until(() => mcState.said.some((x) => x[1] === "お便りです。"), 15_000);
	assert.equal(await session.ev(() => mcSettings().lines.length), 0);
	await click("#airOn");
	await session.until(() => !mcState.on && !autoDjOn);
	await session.ev(() => {
		silenceMc();
		deckA.playing && deckA.pause();
		deckB.playing && deckB.pause();
		mixBeats = 32;
	});
});
/** Asks the page as a terminal or an agent does; answers the result, or the words of a refusal. */
const asked = async (action, args) => {
	const id = await session.page.evaluate(
		([action, args]) => {
			window.askedCount = (window.askedCount ?? 0) + 1;
			asks.push({ id: askedCount, action, args: JSON.stringify(args) });
			return askedCount;
		},
		[action, args],
	);
	const answer = await session.outside((id) => answers.find((x) => x.id === id), id);
	return answer.ok ? JSON.parse(answer.value) : answer.value;
};
it("works the studio for a terminal or an agent", async () => {
	assert.equal((await asked("songs", { query: "nagare" })).songs[0].name, "Nagare");
	assert.equal((await asked("deck", { action: "load", song: "sumi", deck: "B" })).deck, "B");
	assert.equal((await asked("deck", { action: "play", deck: "B" })).playing, true);
	assert.match((await asked("say", { text: "こんばんは" })).said, /こんばんは/);
	assert.equal((await asked("project_change", { set: { bpm: 97 } })).changed, 1);
	assert.equal(await session.ev(() => project.bpm), 97);
	assert.equal((await asked("project_read", { prefix: "bpm" })).project.bpm, 97);
	assert.equal((await asked("script", { lines: ["一つめ"], song: "hashi", text: "次は{title}" })).songs, 1);
	await session.outside(() => JSON.parse(page1.report).daw.bpm === 97);
});
it("rates a song for an agent", async () => {
	await asked("song_edit", { song: "nagare", stars: 4, favorite: true, plays: 7 });
	const [{ stars, favorite, plays }] = (await asked("songs", { query: "nagare" })).songs;
	assert.deepEqual({ stars, favorite, plays }, { stars: 4, favorite: true, plays: 7 });
});
it("tells a terminal or an agent why it does not do what is asked", async () => {
	assert.match(await asked("deck", { action: "load", song: "no such" }), /no song/);
	await asked("deck", { action: "load", song: "sumi", deck: "B" });
	await asked("deck", { action: "play", deck: "B" });
	assert.match(await asked("deck", { action: "load", song: "nagare", deck: "B" }), /is playing/);
	assert.match(await asked("project_change", { set: { "ana:x": 1 } }), /not a key/);
	assert.match(await asked("nothing", {}), /no action/);
});
it("leaves a request for another agent", async () => {
	await click("[data-go=air]");
	await click("#askB");
	await session.frame.locator("#askC button").first().click();
	await click("#askF");
	assert.match(await session.outside(() => letters.at(-1)), /番組の台本/);
});
it("makes a film of the right length, frame by frame", async () => {
	await songInDaw();
	const j = await session.ev(() => {
		initVisuals();
		showScene(11); // The lightest to draw: Chromium draws in software here.
		return makeFilm({ what: "daw", shape: "hd", secs: 1, fps: 10, from: 4, name: "試写" });
	});
	assert.equal(j.file, "試写.mp4");
	const [v, a, call] = await session.page.evaluate(() => [
		taken["film-v"],
		taken["film-a"],
		calls.find(([name]) => name === "filmWrite")[1],
	]);
	assert.ok(v[0] > 3_000, `${v[0]} bytes of film`);
	assert.equal(a[0], 44 + 1 * 44100 * 4);
	assert.equal(call.fps, 10);
	assert.equal(await session.ev(() => visualState.film), null);
	await session.until(() => project.proj?.film === "試写.mp4");
	assert.equal(await session.ev(() => songSteps().find((x) => x[0] === "動画")[1]), true);
});
it("makes a film of the scene the project was left at when the visuals were never opened", async () => {
	await songInDaw();
	const drawn = await session.ev(async () => {
		await saveVisualSettings({ scene: 11 });
		const drawn = new Set();
		await makeFilm({ what: "daw", shape: "hd", secs: 1, fps: 10 }, (words) => {
			if (words.startsWith("描")) drawn.add(visualState.scene);
		});
		return [...drawn];
	});
	assert.deepEqual(drawn, [11]);
});
it("holds no picture of a film's size once the film is made", async () => {
	await songInDaw();
	const [made, left] = await session.ev(async () => {
		initVisuals();
		showScene(11);
		const { gl, kit } = visualState;
		const made = [];
		const { target } = kit;
		kit.target = (...size) => {
			const one = target.apply(kit, size);
			made.push(one.texture);
			return one;
		};
		await makeFilm({ what: "daw", shape: "hd", secs: 1, fps: 10 });
		return [made.length, made.filter((texture) => gl.isTexture(texture)).length];
	});
	assert.ok(made > 5, `${made} pictures`);
	assert.equal(left, 0);
});
it("keeps a film to its scene when another is chosen meanwhile, which comes after it", async () => {
	await songInDaw();
	const [drawn, after, name] = await session.ev(async () => {
		openVisuals();
		showScene(11);
		const drawn = new Set();
		await makeFilm({ what: "daw", shape: "hd", secs: 1, fps: 10 }, (words) => {
			if (!words.startsWith("描")) return;
			drawn.add(visualState.scene);
			document.querySelectorAll(".vpick")[12].click();
			if (!visualState.auto) $("vizA").click();
		});
		return [[...drawn], visualState.scene, $("vizN").textContent];
	});
	assert.deepEqual([drawn, after, name], [[11], 12, "うずまき"]);
});
it("lays a chord progression and its bass out in the DAW", async () => {
	await session.ev(() => {
		showPage("daw");
		Object.assign(chordSettings, { key: 0, prog: "王道進行", low: "ワンドロップ", feel: "裏打ち（スカンク）" });
		openChordPanel();
	});
	await session.frame.locator("#fine").getByText("DTM に置く").click();
	await session.until(() => clips().length === 2);
	assert.deepEqual(await session.ev(() => tracks().map((track) => track.name)), ["コード", "ベース"]);
});
it("adds a point to a volume line where the mouse draws", async () => {
	await session.ev(async () => {
		await commit({
			"trk:t": { name: "音", vol: 0.8, ord: 1, auto: { vol: [[0, 1], [16, 1]] } }, // biome-ignore format: two points
			"clip:c": {
				trk: "t",
				at: 0,
				len: 16,
				off: 0,
				name: "n",
				src: { t: "notes", sound: "organ", bars: 4, notes: [] },
			},
		});
		daw.view = "edit";
		showPage("daw");
	});
	await session.frame.selectOption("#dAuto", "vol");
	await session.drawn();
	const [from, to] = await session.ev(() => {
		const rect = lanesCanvas.getBoundingClientRect();
		const y = rect.top + RULER_HEIGHT + trackRowHeight / 2;
		return [4, 5].map((beat) => [rect.left + (beat - daw.scroll) * daw.zoom, y]);
	});
	await dragOver(from, to);
	const line = await session.until(() => project["trk:t"].auto.vol.length === 3 && project["trk:t"].auto.vol);
	near(line[1][0], 5, 0.26, "the beat it was let go on");
	assert.ok(line[1][1] < 1, `lower than it was: ${line[1][1]}`);
});
it("cuts a printed pattern where it strikes", async () => {
	await session.ev(async () => {
		showPage("pads");
		const changes = { seqlen: 1, swing: 0, chain: null };
		for (const key of Object.keys(project)) if (/^(seq|pad):/.test(key)) changes[key] = null;
		await commit(changes);
		await commit({ "seq:0": "x...2...x.......", "seq:3": "x.x.x.x.x.x.x.x." });
		samplerState.slot = 0;
		samplerState.sel = 0;
		samplerState.bank = 0;
		renderSampler();
	});
	await session.ev(() => $("pPrint").click());
	await session.until(() => padAt(samplerState.sel)?.name === "リサンプル");
	const at = await session.ev(() => samplerState.sel);
	await click("#pHits");
	await session.until(() => samplerState.bank === 1 && project["pad:17"]);
	const result = await session.ev(
		() => Array.from({ length: 16 }, (_, i) => project["pad:" + (16 + i)]).filter(Boolean).length,
	);
	assert.ok(at > 12, `printed onto the first free pad: ${at}`);
	between(result, 5, 15, "strikes cut");
});
it("keeps in the pattern what was played before it was asked to", async () => {
	await session.ev(async () => {
		showPage("pads");
		await commit({ seqlen: 1, swing: 0 });
		ensureAudio();
		const st = 60 / samplerTempo() / 4;
		const time = now() - outputLag();
		samplerState.past = [
			[time - 12 * st, 1],
			[time - 8 * st, 1],
			[time - 4 * st, 2],
			[time, 1],
		];
	});
	await session.ev(() => $("sKeep").click());
	await session.until(
		() =>
			sequenceOf(1)[0] === "x" && sequenceOf(1)[4] === "x" && sequenceOf(2)[8] === "x" && sequenceOf(1)[12] === "x",
	);
});
it("takes up again a song that was put aside", async () => {
	await session.ev(async () => {
		const changes = { bpm: 101 };
		for (const key of Object.keys(project)) if (/^(trk|clip|proj:)/.test(key)) changes[key] = null;
		await commit(changes);
		await commit({
			proj: { id: "one", name: "一つめ" },
			"trk:t": { name: "音", vol: 0.8, ord: 1 },
			"clip:c": {
				trk: "t",
				at: 0,
				len: 8,
				off: 0,
				name: "n",
				src: { t: "notes", sound: "lead", bars: 2, notes: [[0, 4, 60]] },
			},
		});
		showPage("home");
		renderHome();
	});
	await click("#hNew");
	await session.frame.fill("#sureF", "二つめ");
	await click("#sureY");
	await session.until(() => project.proj.name === "二つめ" && !clips().length && project["proj:one"]);
	await session.ev(() =>
		commit({
			bpm: 77,
			"trk:u": { name: "別", vol: 0.8, ord: 1 },
			"clip:d": {
				trk: "u",
				at: 0,
				len: 4,
				off: 0,
				name: "m",
				src: { t: "notes", sound: "bass", bars: 1, notes: [] },
			},
		}),
	);
	await session.frame.locator("#hList .arn", { hasText: "一つめ" }).click();
	await session.until(
		() =>
			project.proj.id === "one" &&
			project.bpm === 101 &&
			clips().length === 1 &&
			clips()[0].id === "c" &&
			savedProjects().length === 2,
	);
});
/** Asks the page for the pitch heard at `beats` of the mix, as MIDI numbers. */
const mixedPitches = (beats) =>
	session.ev(async (beats) => {
		const mix = await mixdown({ raw: true, eq: false });
		return beats.map((beat) => {
			const from = Math.round(beat * secondsPerBeat() * mix.sampleRate);
			const { hz } = detectPitch(mix.getChannelData(0).slice(from, from + mix.sampleRate * 0.08), mix.sampleRate);
			return hz ? +(69 + 12 * Math.log2(hz / 440)).toFixed(2) : 0;
		});
	}, beats);
/** An empty project of 120 BPM with one recorded voice: `notes` of [from, to, MIDI number] in seconds. */
const singInto = (notes, seconds) =>
	session.ev(
		async ([notes, seconds]) => {
			const changes = { bpm: 120, vkey: { key: 0, mode: "major" }, mst: null };
			for (const key of Object.keys(project)) if (/^(trk|clip|lyric):/.test(key)) changes[key] = null;
			await commit(changes);
			const sr = 44100;
			const x = new Float32Array(sr * seconds);
			for (const [from, to, midi] of notes)
				for (let i = Math.round(from * sr); i < to * sr; i++) {
					const time = i / sr - from;
					const level = 0.2 * Math.min(1, time / 0.02, (to - from - time) / 0.02);
					for (const k of [1, 2, 3])
						x[i] += (level / k) * Math.sin(2 * Math.PI * k * 440 * 2 ** ((midi - 69) / 12) * time);
				}
			await pi.files.put(
				{ id: "memoVoice", name: "v.wav", type: "audio/wav", use: "memo" },
				encodeWav(createBuffer([x])),
			);
			await commit({
				"trk:v": { name: "声", ord: 0, vol: 0.8 },
				"clip:v": { trk: "v", at: 4, len: seconds * 2, off: 0, name: "声", src: { t: "file", id: "memoVoice" } },
			});
			daw.view = "edit";
			daw.sel = "v";
			daw.loop = false;
			audioFiles.delete("memoVoice");
			builtSources.clear();
			voiceFinds.clear();
			showPage("daw");
		},
		[notes, seconds],
	);
const vocalSpot = (code) =>
	session.ev(`(()=>{const r=vocalCanvas.getBoundingClientRect(),[x,y]=${code};return [r.left+x,r.top+y]})()`);
const noteSpot = (i) =>
	vocalSpot(
		`(n=>[vocalX(voiceBeatOf((voiceNoteStart(n)+voiceNoteEnd(n))/2)),vocalY(shownPitch(n))])(vocalEditor.notes[${i}])`,
	);
const dragOver = async ([fromX, fromY], [toX, toY]) => {
	await session.page.mouse.move(fromX, fromY);
	await session.page.mouse.down();
	await session.page.mouse.move((fromX + toX) / 2, (fromY + toY) / 2, { steps: 3 });
	await session.page.mouse.move(toX, toY, { steps: 3 });
	await session.page.mouse.up();
};
const saved = () => session.until(() => !vocalEditor.saving && !pendingSaves);
it("edits a recorded note as it is heard in the mix", async () => {
	await singInto(
		[
			[0.2, 0.7, 60.3],
			[0.8, 1.4, 64.2],
			[1.5, 2, 67],
		],
		2.2,
	);
	assert.equal(await session.ev(() => $("cVoice").textContent), "声を編集");
	await click("#cVoice");
	await session.until(() => vocalEditor.notes.length === 3 && vocalEditor.top != null);
	await session.drawn();
	const [x, y] = await noteSpot(1);
	const row = await session.ev(() => vocalEditor.rowHeight);
	// From an E a little sharp up a bit more than a tone: the scale's next note but one is G.
	await dragOver([x, y], [x, y - row * 2.6]);
	await saved();
	const edited = await session.ev(() => project["clip:v"].src.ve.notes.map((note) => note.s ?? 0));
	near(64.2 + edited[1], 67, 0.05, "it snaps to the scale");
	assert.deepEqual([edited[0], edited[2]], [0, 0]);
	const [first, second, third] = await mixedPitches([4 + 0.9, 4 + 2.1, 4 + 3.4]);
	near(first, 60.3, 0.12, "the first note stays");
	near(second, 67, 0.12, "the second moved");
	near(third, 67, 0.12, "the third stays");
	await click("#voAb");
	await session.until(() => project["clip:v"].src.ve.off);
	near((await mixedPitches([4 + 2.1]))[0], 64.2, 0.12, "the original is heard");
	await click("#voAb");
	await session.until(() => !project["clip:v"].src.ve.off);
	// All at once, then back step by step.
	await session.ev(() => vocalEditor.chosen.clear());
	await session.frame.getByRole("button", { name: "音程をそろえる" }).click();
	await saved();
	near((await mixedPitches([4 + 0.9]))[0], 60, 0.12, "tuned to C");
	await click("#voUndo");
	await click("#voUndo");
	await session.until(() => !project["clip:v"].src.ve && !vocalEditor.notes.some(isVoiceNoteEdited));
	assert.equal(await session.ev(() => $("voUndo").disabled), true, "undo ends where the editor opened");
	// Cut in two by a double click, joined again, and the end drawn out.
	const [cutX, cutY] = await noteSpot(1);
	await session.page.mouse.dblclick(cutX, cutY);
	await session.until(() => vocalEditor.notes.length === 4);
	await session.ev(() => (vocalEditor.chosen = new Set([1, 2])) && renderVocalEditor());
	await session.frame.getByRole("button", { name: "つなぐ" }).click();
	await session.until(() => vocalEditor.notes.length === 3);
	const edge = await vocalSpot(
		"(n=>[vocalX(voiceBeatOf(voiceNoteEnd(n)))-2,vocalY(shownPitch(n))])(vocalEditor.notes[2])",
	);
	await dragOver(edge, [edge[0] + 30, edge[1]]);
	await saved();
	assert.ok(
		await session.ev(() => voiceNoteEnd(vocalEditor.notes[2]) > vocalEditor.notes[2].b + 0.03),
		"a longer note",
	);
	await session.page.keyboard.press("Escape");
	await session.until(() => !$("vocal").open);
});
it("plays from the pressed place in time with the project", async () => {
	await singInto(
		[
			[0.2, 0.7, 60],
			[0.8, 1.4, 64],
			[1.5, 2, 67],
		],
		2.2,
	);
	await click("#cVoice");
	await session.until(() => vocalEditor.notes.length === 3 && vocalEditor.top != null);
	const [x, y] = await vocalSpot("[vocalX(6),vocalCanvas.clientHeight-4]");
	await session.page.mouse.click(x, y);
	near(await session.ev(() => daw.pos), 6, 0.1, "the playhead");
	await session.page.keyboard.press("Space");
	await session.until(() => daw.playing && dawPosition() > 6.2);
	await session.page.keyboard.press("Space");
	await session.until(() => !daw.playing);
	near(await session.ev(() => daw.pos), 6, 0.1, "back where it began");
	await click("#voX");
});
it("sings a melody with the syllables typed on it", async () => {
	await session.page.evaluate(() => {
		const before = window.mac;
		window.mac = async (name, args) => {
			if (name !== "moraeSay") return before(name, args);
			window.asked = [...(window.asked || []), args.morae];
			// Every syllable a voice of 200 Hz, with silence between.
			const rate = 22050;
			const each = Math.round(rate * 0.7);
			const bytes = new Uint8Array(44 + args.morae.length * each * 2);
			const view = new DataView(bytes.buffer);
			[..."RIFF"].forEach((char, i) => view.setUint8(i, char.charCodeAt(0)));
			view.setUint32(4, bytes.length - 8, true);
			[..."WAVEfmt "].forEach((char, i) => view.setUint8(8 + i, char.charCodeAt(0)));
			view.setUint32(16, 16, true);
			view.setUint16(20, 1, true);
			view.setUint16(22, 1, true);
			view.setUint32(24, rate, true);
			view.setUint32(28, rate * 2, true);
			view.setUint16(32, 2, true);
			view.setUint16(34, 16, true);
			[..."data"].forEach((char, i) => view.setUint8(36 + i, char.charCodeAt(0)));
			view.setUint32(40, bytes.length - 44, true);
			for (let n = 0; n < args.morae.length; n++)
				for (let i = 0; i < rate * 0.3; i++) {
					const wave = [1, 2, 3].reduce((sum, k) => sum + Math.sin((2 * Math.PI * 200 * k * i) / rate) / k, 0);
					view.setInt16(44 + (n * each + i) * 2, wave * 6000, true);
				}
			let text = "";
			for (const byte of bytes) text += String.fromCharCode(byte);
			return btoa(text);
		};
	});
	await session.ev(async () => {
		const notes = [
			[0, 4, 60],
			[4, 4, 62],
			[8, 4, 64],
			[12, 4, 65],
		];
		await commit({
			bpm: 120,
			vkey: { key: 0, mode: "major" },
			"trk:v": { name: "声", ord: 0, vol: 0.8 },
			"clip:n": {
				trk: "v",
				at: 0,
				len: 4,
				off: 0,
				name: "メロディ",
				src: { t: "notes", sound: "lead", bars: 1, notes },
			},
		});
		daw.view = "edit";
		daw.sel = "n";
		showPage("daw");
	});
	assert.equal(await session.ev(() => $("cVoice").textContent), "歌わせる");
	await click("#cVoice");
	await session.until(() => vocalEditor?.mode === "sing" && vocalEditor.notes.length === 4 && vocalEditor.top != null);
	await session.ev(() => updateTrack({ id: "v" }, { mute: true }));
	const spot = (i) => vocalSpot(`(n=>[vocalX(vocalStart()+n.at+n.len/2),vocalY(n.midi)])(vocalEditor.notes[${i}])`);
	await session.page.mouse.dblclick(...(await spot(0)));
	await session.frame.waitForSelector(".vot");
	await session.page.keyboard.type("がっこー");
	await session.page.keyboard.press("Enter");
	await session.until(() => vocalEditor.notes[2].word === "ー");
	assert.equal(await session.ev(() => document.querySelector(".vot").value), "ら", "typing goes on at the next note");
	await session.page.keyboard.type("は");
	await session.page.keyboard.press("Enter");
	await saved();
	assert.deepEqual(await session.ev(() => vocalClip().src.notes.map((note) => note.word)), ["がっ", "こ", "ー", "は"]);
	const heard = await mixedPitches([0.3, 1.6, 2.6, 3.6]);
	for (const [i, midi] of [60, 62, 64, 65].entries()) near(heard[i], midi, 0.45, `note ${i + 1}`);
	const [x, y] = await spot(3);
	const row = await session.ev(() => vocalEditor.rowHeight);
	await dragOver([x, y], [x, y - 2 * row]);
	await saved();
	near((await mixedPitches([3.6]))[0], 67, 0.45, "the note moved up a tone");
	// A new note after the last: the melody grows.
	await session.ev(() => zoomVocal(0.6, 60));
	await session.drawn();
	const place = await vocalSpot("[vocalX(4.1),vocalY(60)]");
	await dragOver(place, [place[0] + 10, place[1]]);
	await saved();
	assert.deepEqual(
		await session.ev(() => [vocalEditor.notes.length, vocalClip().src.len, vocalClip().len]),
		[5, 5, 5],
	);
	const asked = await session.page.evaluate(() => window.asked.length);
	await session.ev(async () => {
		syllableSounds.clear();
		builtSources.clear();
		await ensureSource(vocalClip().src);
	});
	assert.equal(await session.page.evaluate(() => window.asked.length), asked, "the syllables are kept in the browser");
	await click("#voX");
});
it("plays the chosen part of each take", async () => {
	await singInto([[0.1, 0.5, 60]], 0.6);
	await session.ev(async () => {
		await commit({ "clip:v": null, "trk:v": null });
		showPage("daw");
		daw.sel = null;
		daw.pos = 0;
		daw.lr = [0, 4];
		daw.loop = true;
	});
	// Two passes of a loop in one recording, the voice higher from the second on.
	await session.page.evaluate(() => (window.voice = 220));
	await session.ev(() => $("dMic").click());
	await session.until(() => daw.passes.length > 1 && daw.passes.at(-1).t < now(), 20_000);
	await session.page.evaluate(() => (window.voice = 330));
	await session.until(() => dawPosition() > 3.4, 10_000);
	await session.ev(() => $("dMic").click());
	const id = await session.until(() => clips()[0]?.src.t === "takes" && clips()[0].id);
	const first = await session.ev((id) => project["clip:" + id].src, id);
	assert.equal(first.takes.length, 2);
	assert.equal(first.takes[0].id, first.takes[1].id, "two takes of one recording");
	near(first.takes[1].at - first.takes[0].at, 2, 0.05, "a loop apart");
	near((await mixedPitches([2.6]))[0], 64, 0.3, "the last pass is heard");
	// A third over the same place joins them.
	await session.ev(() => {
		daw.loop = false;
		daw.pos = 0;
	});
	await session.page.evaluate(() => (window.voice = 440));
	await session.ev(() => $("dMic").click());
	// Well past the end of the others: what a take leaves uncovered goes on in the one before it, and on a busy Mac the
	// microphone lies some tenths of a second behind.
	await session.until(() => daw.playing && dawPosition() > 5, 20_000);
	await session.ev(() => $("dMic").click());
	await session.until((id) => project["clip:" + id].src.takes.length === 3, 15_000, id);
	assert.equal(await session.ev(() => tracks().length), 1);
	await session.until(() => voiceTake?.phase === "done");
	await click("#v-daw .vt .x");
	await click("#cVoice");
	await session.until(() => vocalEditor?.waves?.size === 2);
	const at = (take, beat) => vocalSpot(`[vocalX(${beat}),TAKES_TOP+${take}*TAKE_ROW_HEIGHT+TAKE_ROW_HEIGHT/2]`);
	await dragOver(await at(0, 1.5), await at(0, 2.5));
	await saved();
	const [before, chosen, after] = await mixedPitches([1, 1.9, 3]);
	near(before, 69, 0.3, "the third take");
	near(chosen, 57, 0.3, "the first take where it was swiped");
	near(after, 69, 0.3, "the third again");
	await click('[data-vom="tune"]');
	await session.until(() => vocalEditor.mode === "tune" && vocalEditor.notes.length === 3);
	await click("#voX");
	await session.ev(() => {
		daw.pos = 0;
	});
});
it("arranges notes by tags, words and pins", async () => {
	await singInto([[0.1, 0.5, 60]], 0.6);
	await session.ev(() => commit({ "clip:v": null, "trk:v": null }));
	await session.ev(async () => {
		const changes = {};
		for (const key of Object.keys(project)) if (/^(memo|idea):/.test(key)) changes[key] = null;
		await commit(changes);
		await commit({
			"memo:memoVoice": { name: "鼻歌", at: 3, dur: 0.6 },
			"idea:a": { text: "雨の匂い #サビ", at: 2 },
			"lyric:a": { title: "夜道", body: "雨あがりの道", at: 1 },
		});
		showPage("voice");
		showVoicePage("memo");
	});
	const rows = () => session.ev(() => [...document.querySelectorAll("#idL b")].map((row) => row.textContent));
	assert.deepEqual(await rows(), ["鼻歌", "雨の匂い #サビ", "夜道"]);
	await session.frame.fill("#idF", "雨");
	assert.deepEqual(await rows(), ["雨の匂い #サビ", "夜道"]);
	await session.frame.fill("#idF", "");
	await session.ev(() => {
		noteView.open = "memo:memoVoice";
		renderMemos();
	});
	await session.frame.fill("#noA", "#サビ");
	await session.page.keyboard.press("Enter");
	await session.until(() => project["memo:memoVoice"].tags?.[0] === "サビ");
	await session.frame.locator("#noF").getByText("#サビ").click();
	assert.deepEqual(await rows(), ["鼻歌", "雨の匂い #サビ"]);
	await session.ev(() => document.querySelectorAll("#idL .nop")[1].click());
	await session.until(() => document.querySelector("#idL b").textContent.startsWith("雨の匂い"));
});
it("lays a trimmed memo into the DAW", async () => {
	await singInto([[0.1, 0.5, 60]], 0.6);
	await session.ev(async () => {
		await commit({ "clip:v": null, "trk:v": null, "memo:memoVoice": { name: "鼻歌", at: 3, dur: 0.6 } });
		showPage("voice");
		showVoicePage("memo");
		noteView.open = "memo:memoVoice";
		renderMemos();
	});
	await session.until(() => $("noW")?.getBoundingClientRect().width > 0);
	const box = await session.ev(() => {
		const rect = $("noW").getBoundingClientRect();
		return [rect.left + MEMO_WAVE_MARGIN, rect.top + rect.height / 2, rect.width - 2 * MEMO_WAVE_MARGIN];
	});
	await dragOver([box[0], box[1]], [box[0] + box[2] / 3, box[1]]);
	near(await session.until(() => project["memo:memoVoice"].a), 0.2, 0.02, "where it begins now");
	const slow = await session.ev(async () => {
		const buffer = await memoAtSpeed("memoVoice", 0.5);
		const { hz } = detectPitch(buffer.getChannelData(0).slice(0.4 * 44100, 0.5 * 44100), 44100);
		return [buffer.duration, 69 + 12 * Math.log2(hz / 440)];
	});
	near(slow[0], 1.2, 0.02, "twice as long");
	near(slow[1], 60, 0.15, "the same pitch");
	await session.frame.getByRole("button", { name: "DTMへ" }).click();
	const clip = await session.until(() => clips().find((clip) => clip.src.id === "memoVoice"));
	near(clip.off, 0.4, 0.05, "placed from the trim on");
});
it("sends the show out in pieces", async () => {
	await session.ev(async () => {
		showPage("dj");
		await deckA.load(BUILTIN_SONGS[0]);
		deckA.play();
		castState.to = "";
		castState.video = false;
		await startCast();
	});
	await session.until(() => castState.now?.status === "live", 15_000);
	const result = await session.page.evaluate(() => pieces.length);
	assert.ok(result >= 1);
	await session.ev(async () => {
		await endCast();
		deckA.pause();
	});
	assert.ok(await session.page.evaluate(() => calls.some(([name]) => name === "castStop")));
});
it("makes a lyric of an idea", async () => {
	await session.ev(() => {
		showPage("voice");
		showVoicePage("memo");
	});
	await session.frame.fill("#idT", "雨の匂い #サビ");
	await click("#idK");
	await session.until(() => ideas().length === 1);
	await session.frame.fill("#idT", "ベースは低く");
	await click("#idK");
	await session.frame.fill("#idF", "サビ");
	await session.until(() => document.querySelectorAll("#idL .ar").length === 1);
	await session.frame.getByLabel("歌詞にする").click();
	await session.until(() => voicePage === "lyric" && project["lyric:" + currentLyricId].body.startsWith("雨の匂い"));
});
it("brings the dub desk to rest once the song stops", async () => {
	await songInDaw();
	await session.ev(async () => {
		const id = tracks()[0].id;
		await commit({
			dub: { ...DUB_DEFAULTS, fb: 0.7 },
			dubrec: {
				ev: [
					[0, `g:${id}`, 0],
					[0, "siren", 1],
					[0.5, "slap", 1],
					[90, "siren", 0],
				],
			},
		});
		showPage("daw");
		await playDaw(0);
	});
	await session.until(() => liveDesk.fb.gain.value > 1.3); // Wild while it plays.
	await session.ev(async () => {
		await commit({ dubrec: null });
		stopDaw();
	});
	await session.until(
		() =>
			liveDesk.fb.gain.value < 0.82 &&
			liveDesk.sirG.gain.value < 0.001 &&
			channelStrips.get(tracks()[0].id).gate.gain.value > 0.99,
	);
	await session.until(() => analyserPeak(masterAnalyser) < 0.002, 25_000);
});
it("lets the sound engine sleep only while nothing plays", async () => {
	await session.ev(() => {
		showPage("dj");
		ensureAudio();
		deckA.pause();
		deckB.pause();
		stopDaw();
		stopSequence();
		silenceMc();
		IDLE_SLEEP_MS = 300;
		lastActiveAt = performance.now() - 5000;
	});
	await session.until(() => audioCtx.state === "suspended", 12_000);
	await session.ev(async () => {
		await deckA.load(BUILTIN_SONGS[0]);
		deckA.play();
	});
	await session.until(() => audioCtx.state === "running" && deckA.pos() > 0.4, 8000);
	await session.ev(() => {
		IDLE_SLEEP_MS = 30_000;
		deckA.pause();
	});
});
it("plays every pad mode without an error", async () => {
	await session.ev(async () => {
		// A press is held for a moment, and a deck that a pad brakes is let come to rest.
		const heldFor = async (seconds) => {
			for (const until = now() + seconds; now() < until; ) await new Promise(requestAnimationFrame);
		};
		deckA.play();
		for (const mode of ["LOOP", "JUMP", "ROLL", "FX", "PAD", "CUE"])
			for (let i = 0; i < 8; i++) {
				deckA.mode = mode;
				renderDj();
				deckA.down8(i);
				await heldFor(0.04);
				deckA.up8(i);
				while (deckA.braking) await new Promise(requestAnimationFrame);
				if (!deckA.playing) {
					deckA.at = 10;
					deckA.play();
				}
			}
	});
	await session.sounds(1.2);
	assert.equal(await session.ev(() => deckA.playing), true);
});
