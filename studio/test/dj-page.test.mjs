// The DJ page and how songs come in, in jsdom: folders on drives that come and go, dropped folders, what is lined up while both
// decks sound, undo of cues, grids and playlists, and a rekordbox collection.
// WEBAUDIO=<folder with node-web-audio-api>/ node --test studio/test/dj-page.test.mjs
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { page } from "./jsdom.mjs";

let studio;
const open = async (options) => {
	studio?.close();
	studio = page(options);
	await studio.until('typeof booted!=="undefined"&&booted');
	await studio.run(() => showPage("dj"));
};
beforeEach(() => open());
afterEach(() => {
	const { errors } = studio;
	studio.close();
	studio = undefined;
	assert.deepEqual(errors, [], "the page met an error");
});
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} is not within ${by} of ${b}`);
const said = () => studio.$("msg").firstChild?.textContent ?? "";

/* ---- a drive with songs ---- */

const DRIVE = "/0123456789abcdef";
/** The Mac with a USB drive: Finder's folders below it, as the server lists them. `drive.here` false: it was pulled out. */
function driveWith(files) {
	const drive = { here: true, given: false, failsAt: null };
	const folders = () =>
		drive.given ? [{ id: DRIVE.slice(1), name: "RIDDIMS", path: "/Volumes/RIDDIMS", here: drive.here }] : [];
	const music = {
		list: async (path) => {
			if (!drive.given || !drive.here || path === drive.failsAt) throw new Error("its drive is out");
			const below = files.filter((at) => `${DRIVE}/${at}`.startsWith(`${path}/`));
			const rest = below.map((at) => `${DRIVE}/${at}`.slice(path.length + 1));
			return {
				dirs: [...new Set(rest.filter((at) => at.includes("/")).map((at) => at.split("/")[0]))],
				files: rest
					.filter((at) => !at.includes("/"))
					.map((name) => ({ name, size: 10 + name.length, type: "audio/wav" })),
			};
		},
		read: async () => {
			throw new Error("its drive is out");
		},
		given: async () => folders(),
		choose: async () => {
			drive.given = true;
			return { state: "done", folder: { at: DRIVE, name: "RIDDIMS" } };
		},
		takeBack: async () => {
			drive.given = false;
			return folders();
		},
	};
	return { drive, music };
}
const SONGS = ["Intro.mp3", "Real Rock/Armagideon.mp3", "Real Rock/dub/Version.mp3"];
const linked = async (files = SONGS) => {
	const { drive, music } = driveWith(files);
	await open({ music });
	await studio.run(async () => {
		$("addB").click();
		await chooseFolderOnMac();
	});
	return drive;
};
const names = () => studio.run(() => shownSongs.map((song) => song.name));

it("lists the songs of a chosen folder with those in the folders below it", async () => {
	await linked();
	assert.deepEqual(await names(), ["Intro", "Armagideon", "Version"]);
	assert.match(said(), /RIDDIMS.*3/);
	assert.equal(await studio.run(() => $("addD").open), false);
});
it("keeps the songs of a drive that was pulled out, in the list, playlists and queue, and has them back with it", async () => {
	const drive = await linked();
	await studio.run(async () => {
		await makePlaylist("今夜", folderSongs);
		queueSongs(folderSongs.slice(1));
	});
	const now = () =>
		studio.run(async () => {
			await lookForDrives();
			keepSongQueue();
			return [
				folderSongs.length,
				playlists()[0].ids.length,
				project.queue.length,
				folderSongs.filter(isAway).length,
			];
		});
	drive.here = false;
	assert.deepEqual(await now(), [3, 3, 2, 3]);
	assert.match(studio.$("list").textContent, /読めません/);
	assert.equal(await studio.run(() => $("sure").open), false);
	drive.here = true;
	assert.deepEqual(await now(), [3, 3, 2, 0]);
});
it("forgets no song when the drive goes while it is read, and knows that it went", async () => {
	await linked();
	const counts = await studio.run(async () => {
		const { list } = pi.music;
		let calls = 0;
		pi.music.list = (path) => (++calls > 1 ? Promise.reject(new Error("gone")) : list(path));
		await readLinkedFolders();
		return [folderSongs.length, folderSongs.filter(isAway).length];
	});
	assert.deepEqual(counts, [3, 3]);
});
it("says how many songs of a playlist are on a drive that is not there at the start", async () => {
	const { drive, music } = driveWith(SONGS);
	drive.here = false;
	drive.given = true;
	const ids = [`m:${DRIVE}/Intro.mp3`, "nagare"];
	await open({
		music,
		state: { "dir:a": { path: DRIVE, name: "RIDDIMS", deep: 1 }, "list:a": { name: "今夜", ids } },
	});
	await studio.run(() => showShelf("list:a"));
	assert.deepEqual(await names(), ["Nagare"]);
	assert.match(studio.$("none").textContent, /1 曲/);
	assert.equal(studio.$("none").hidden, false);
	assert.deepEqual(await studio.run(() => project["list:a"].ids), ids);
});
it("lets a folder go for good: its songs leave the list and the studio may not read it any more", async () => {
	const drive = await linked();
	const letGo = studio.run(async () => {
		const done = askToLetGo(linkedFolders()[0]);
		$("sureY").click();
		await done;
		return [folderSongs.length, linkedFolders().length];
	});
	assert.deepEqual(await letGo, [0, 0]);
	assert.equal(drive.given, false);
});
it("offers no tags for the files of a folder that was chosen to be read", async () => {
	await linked();
	assert.deepEqual(await studio.run(() => folderSongs.map(isTaggable)), [false, false, false]);
});

/* ---- a folder from Finder ---- */

/** Drops a made-up folder: `tree` names files (true) and folders (their trees). Folders come in portions, as from a browser. */
const dropFolder = (tree) =>
	studio.run((tree) => {
		const entry = (name, inside) =>
			inside === true
				? { name, isDirectory: false, file: (done) => done(new File([name], name)) }
				: {
						name,
						isDirectory: true,
						createReader: () => {
							const left = Object.entries(inside).map(([name, inside]) => entry(name, inside));
							return {
								readEntries: async (done) => {
									await window.untilRead;
									done(left.splice(0, 100));
								},
							};
						},
					};
		window.folder = entry("USB", tree);
		const items = [{ kind: "file", webkitGetAsEntry: () => folder, getAsFile: () => null }];
		const event = new Event("drop", { bubbles: true, cancelable: true });
		event.dataTransfer = { types: ["Files"], files: [], items };
		document.body.dispatchEvent(event);
	}, tree);
it("reads a dropped folder through, however many files it has, and leaves out what is hidden or no song", async () => {
	const many = Object.fromEntries(Array.from({ length: 230 }, (_, i) => [`tune ${i}.mp3`, true]));
	await dropFolder({
		".hidden.mp3": true,
		"cover.jpg": true,
		"Set.band": { "loop.wav": true },
		Crate: { ...many, Dub: { "deep.mp3": true } },
		"last.wav": true,
	});
	await studio.until("localSongs.length===232&&localSongs.every((song)=>song.kept)", 60_000);
	const [first, second, last] = await studio.run(() => {
		const all = localSongs.map((song) => song.name).reverse();
		return [all[0], all[1], all.at(-1)];
	});
	assert.deepEqual([first, second, last], ["deep", "tune 0", "last"]);
	assert.equal(studio.$("coming").hidden, true);
});
it("adds nothing of a dropped folder when it is stopped", async () => {
	await studio.run(() => {
		window.untilRead = Promise.resolve();
		const show = showIncoming;
		// The folder takes so long that the person can press.
		window.showIncoming = (...args) => {
			show(...args);
			window.untilRead = new Promise((resolve) => (window.goOn = resolve));
		};
	});
	await dropFolder({ A: { "a.mp3": true }, B: { "b.mp3": true } });
	await studio.until('window.goOn&&!$("coming").hidden');
	await studio.run(() => {
		$("comingX").click();
		goOn();
	});
	await studio.until('/やめました/.test($("msg").textContent)');
	assert.equal(await studio.run(() => localSongs.length), 0);
});
it("keeps dropped songs one after another, and stops with those that are kept", async () => {
	await studio.run(() => {
		const { put } = pi.files;
		window.atOnce = window.most = 0;
		window.letOn = [];
		pi.files.put = async (row, blob) => {
			if (row.use !== "library") return put(row, blob);
			most = Math.max(most, ++atOnce);
			await new Promise((resolve) => letOn.push(resolve));
			atOnce--;
			return put(row, blob);
		};
		takeFiles(Array.from({ length: 8 }, (_, i) => new File(["x".repeat(i + 1)], `${i}.mp3`)));
	});
	for (let i = 1; i <= 2; i++) {
		await studio.until("letOn.length===1");
		await studio.run(() => letOn.shift()());
	}
	await studio.until('/3 \\/ 8/.test($("comingT").textContent)&&letOn.length===1');
	await studio.run(() => {
		$("comingX").click();
		letOn.shift()();
	});
	await studio.until('$("coming").hidden');
	assert.deepEqual(await studio.run(() => [localSongs.map((song) => song.name), most]), [["2", "1", "0"], 1]);
	assert.equal([...studio.files.values()].filter((file) => file.use === "library").length, 3);
});
it("says once that there is no room, and leaves the songs playable", async () => {
	await studio.run(() => {
		window.tried = 0;
		pi.files.put = async ({ use }) => {
			if (use === "library") tried++;
			throw new Error("full");
		};
		takeFiles(Array.from({ length: 6 }, (_, i) => new File(["x".repeat(i + 1)], `${i}.mp3`)));
	});
	await studio.until('/空きが足りず、6 曲/.test($("msg").textContent)');
	assert.deepEqual(await studio.run(() => [tried, localSongs.length, localSongs.some((song) => song.saving)]), [
		1,
		6,
		false,
	]);
});

/* ---- both decks sound ---- */

const bothPlay = () =>
	studio.run(async () => {
		await deckA.load(BUILTIN_SONGS[0]);
		await deckB.load(BUILTIN_SONGS[1]);
		ensureAudio();
		setCrossfade(0.4);
		deckA.play();
		deckB.play();
	});
const row = (id) => `document.querySelector('#list tr[data-id="${id}"]')`;
it("lines a song up on a double click while both decks sound, and loads it when one has stopped", async () => {
	await bothPlay();
	await studio.ev(`${row("hashi")}.dispatchEvent(new MouseEvent("dblclick",{bubbles:true}))`);
	assert.deepEqual(await studio.run(() => [deckA.track.id, deckB.track.id, songQueue]), ["nagare", "sumi", ["hashi"]]);
	await studio.run(() => deckA.pause());
	await studio.until('deckA.track.id==="hashi"');
	assert.deepEqual(await studio.run(() => [deckB.playing, songQueue]), [true, []]);
	await studio.run(() => deckB.pause());
});
it("forgets a song that was lined up when the person thinks better of it", async () => {
	await bothPlay();
	await studio.run(() => {
		loadDeck(pickFreeDeck(), BUILTIN_SONGS[2]);
		$("msg").querySelector("button").click();
		deckA.pause();
	});
	await studio.wait(1600);
	assert.deepEqual(await studio.run(() => [deckA.track.id, songQueue]), ["nagare", []]);
	await studio.run(() => deckB.pause());
});
it("asks before either deck of a blend is taken away, and gives the other the room when it is", async () => {
	await studio.run(async () => {
		await deckA.load(BUILTIN_SONGS[0]);
		await deckB.load(BUILTIN_SONGS[1]);
		ensureAudio();
		setCrossfade(0);
		deckA.play();
		startAutoMix(64);
		setCrossfade(0.8);
		window.loading = loadDeck(deckA, BUILTIN_SONGS[2]);
	});
	assert.equal(await studio.run(() => $("sure").open && !!activeFade), true);
	await studio.run(async () => {
		$("sureY").click();
		await loading;
	});
	assert.deepEqual(await studio.run(() => [deckA.track.id, deckB.playing, crossfade, !!activeFade]), [
		"hashi",
		true,
		1,
		false,
	]);
	await studio.run(() => deckB.pause());
});
it("leaves a deck its song when it was started while the next one was prepared", async () => {
	const got = await studio.run(async () => {
		await deckA.load(BUILTIN_SONGS[0]);
		setCrossfade(0);
		const prepare = prepareSong;
		window.prepareSong = async (item) => {
			deckA.play();
			return prepare(item);
		};
		await loadDeck(deckA, BUILTIN_SONGS[2]);
		window.prepareSong = prepare;
		return [deckA.track.id, deckA.playing, songQueue];
	});
	assert.deepEqual(got, ["nagare", true, ["hashi"]]);
	await studio.run(() => deckA.pause());
});
it("still swaps a deck nobody hears without a question", async () => {
	const got = await studio.run(async () => {
		await deckA.load(BUILTIN_SONGS[0]);
		await deckB.load(BUILTIN_SONGS[1]);
		setCrossfade(0);
		deckA.play();
		deckB.play();
		await loadDeck(pickFreeDeck(), BUILTIN_SONGS[2]);
		return [deckA.track.id, deckB.track.id, $("sure").open];
	});
	assert.deepEqual(got, ["nagare", "hashi", false]);
	await studio.run(() => deckA.pause());
});

/* ---- undo ---- */

const press = (key) => studio.ev(`dispatchEvent(new KeyboardEvent("keydown",${JSON.stringify(key)}))`);
const undo = async () => {
	await press({ code: "KeyZ", metaKey: true });
	await studio.until("!pendingSaves");
};
const hotCues = () => studio.run(() => [deckA.hot[0], project["cue:nagare"]?.hot[0] ?? null]);
it("brings a deleted cue back, by the message and by the keyboard", async () => {
	await studio.run(async () => {
		await deckA.load(BUILTIN_SONGS[0]);
		deckA.setHot(0, 4);
		deckA.clearHot(0);
	});
	assert.deepEqual(await hotCues(), [null, null]);
	await studio.run(() => $("msg").querySelector("button").click());
	assert.deepEqual(await hotCues(), [4, 4]);
	await studio.run(() => deckA.clearHot(0));
	await undo();
	assert.deepEqual(await hotCues(), [4, 4]);
	await press({ code: "KeyZ", metaKey: true, shiftKey: true });
	assert.deepEqual(await hotCues(), [null, null]);
});
it("brings a cue back to its song when another one is on the deck", async () => {
	await studio.run(async () => {
		await deckA.load(BUILTIN_SONGS[0]);
		deckA.setHot(0, 4);
		deckA.clearHot(0);
		await deckA.load(BUILTIN_SONGS[1]);
	});
	await undo();
	assert.deepEqual(await hotCues(), [null, 4]);
});
it("takes a beat grid back as it was", async () => {
	const grids = await studio.run(async () => {
		const tone = Float32Array.from({ length: 44100 * 8 }, (_, i) =>
			i % 22050 < 2000 ? Math.sin(i * 0.05) * 0.5 : 0,
		);
		takeFiles([new File([encodeWav(asMonoBuffer(tone, 44100))], "beat.wav")]);
		await deckA.load(localSongs[0]);
		const now = () => [deckA.bpm, deckA.off, deckA.grid, project[fixKey(deckA.track)] ?? null];
		const all = [now()];
		await saveGrid(deckA, 100, 0.3, 4);
		all.push(now());
		await undoDjStep();
		all.push(now());
		await redoDjStep();
		return [...all, now()];
	});
	assert.deepEqual(grids[2], grids[0]);
	assert.deepEqual(grids[3], grids[1]);
	assert.equal(grids[1][0], 100);
});
it("puts songs into a playlist where they were dropped, and takes that back", async () => {
	const orders = await studio.run(async () => {
		const [a, b, c] = BUILTIN_SONGS;
		const key = await makePlaylist("今夜", [a, b]);
		showShelf(key);
		await putInPlaylist(key, [c], 1);
		const orders = [project[key].ids];
		await putInPlaylist(key, [a], 3);
		orders.push(project[key].ids);
		await undoDjStep();
		await undoDjStep();
		return [...orders, project[key].ids];
	});
	assert.deepEqual(orders, [
		["nagare", "hashi", "sumi"],
		["hashi", "sumi", "nagare"],
		["nagare", "sumi"],
	]);
});
it("takes nothing back that was changed elsewhere since", async () => {
	const ids = await studio.run(async () => {
		const key = await makePlaylist("今夜", [BUILTIN_SONGS[0]]);
		await putInPlaylist(key, [BUILTIN_SONGS[1]]);
		await commit({ [key]: { ...project[key], ids: ["hashi"] } }, false);
		await undoDjStep();
		return project[key].ids;
	});
	assert.deepEqual(ids, ["hashi"]);
	assert.match(said(), /戻せません/);
});
it("puts and moves a song among the songs that are here, past one on a drive that was taken out", async () => {
	const orders = await studio.run(async () => {
		showPage("dj");
		const key = await makePlaylist(
			"今夜",
			["gone", "nagare", "hashi", "gone2", "sumi"].map((id) => ({ id })),
		);
		showShelf(key);
		const shown = () => shownSongs.map(({ id }) => id);
		const before = shown();
		// Above the row of Hashi: jsdom lays nothing out, so a row's middle is at 0.
		const target = document.querySelector('#list tr[data-id="hashi"]');
		const { at } = dropPlaceAt({ target, clientY: 0 });
		await putSongs([BUILTIN_SONGS.find(({ id }) => id === "sumi")], { shelf: key, at });
		renderSongList();
		const dropped = shown();
		await moveOnShelf("sumi", 1);
		renderSongList();
		await moveOnShelf("nagare", -1);
		return [before, dropped, shown(), project[key].ids];
	});
	assert.deepEqual(orders, [
		["nagare", "hashi", "sumi"],
		["nagare", "sumi", "hashi"],
		["nagare", "hashi", "sumi"],
		["gone", "nagare", "hashi", "sumi", "gone2"],
	]);
});
it("shows the queue as a shelf whose order can be changed", async () => {
	await studio.run(() => {
		queueSongs(BUILTIN_SONGS);
		showShelf("next");
		moveOnShelf("hashi", -1);
	});
	assert.deepEqual(await names(), ["Nagare", "Hashi", "Sumi"]);
	assert.deepEqual(await studio.run(() => songQueue), ["nagare", "hashi", "sumi"]);
});

/* ---- rekordbox ---- */

const track = (id, place, size, inside, more = "") =>
	`<TRACK TrackID="${id}" Name="x" Size="${size}" ${more} Location="file://localhost${place}">${inside}</TRACK>`;
const TEMPO = '<TEMPO Inizio="0.523" Bpm="128.00" Metro="4/4" Battito="3"/>';
const COLLECTION = `<?xml version="1.0" encoding="UTF-8"?>
<DJ_PLAYLISTS Version="1.0.0"><PRODUCT Name="rekordbox" Version="7.3.0" Company="AlphaTheta"/><COLLECTION Entries="3">
${track(7, "/Volumes/RIDDIMS/Real%20Rock/Armagideon.mp3", 1, `${TEMPO}<POSITION_MARK Name="A &lt;1&gt;" Type="0" Start="12.345" Num="1" Red="40"/><POSITION_MARK Name="" Type="4" Start="30" End="34" Num="2"/><POSITION_MARK Name="" Type="0" Start="2.5" Num="-1"/>`, 'Rating="204" PlayCount="6"')}
${track(8, "/Users/somebody/Music/Intro.mp3", 19, '<TEMPO Inizio="0.1" Bpm="70.00" Metro="4/4" Battito="1"/><TEMPO Inizio="60" Bpm="72.50" Metro="4/4" Battito="1"/>')}
${track(9, "/Volumes/ELSEWHERE/lost%20%26%20found.mp3", 5, "")}
</COLLECTION><PLAYLISTS><NODE Type="0" Name="ROOT" Count="1"><NODE Name="Reggae" Type="0" Count="1">
<NODE Name="Warm &amp; up" Type="1" KeyType="0" Entries="3"><TRACK Key="9"/><TRACK Key="8"/><TRACK Key="7"/></NODE></NODE>
<NODE Name="By place" Type="1" KeyType="1" Entries="1"><TRACK Key="file://localhost/Volumes/RIDDIMS/Real%20Rock/Armagideon.mp3"/></NODE>
</NODE></PLAYLISTS></DJ_PLAYLISTS>`;
const imported = (state = {}) =>
	studio.run(
		async ([xml, state]) => {
			await commit(state, false);
			await openRekordboxImport(new File([xml], "rekordbox.xml"));
			const words = [$("rbS").textContent, $("rbMt").textContent];
			await $("rbGo").onclick();
			return words;
		},
		[COLLECTION, state],
	);
const ARMAGIDEON = "Armagideon.mp3|24";
it("brings playlists, cues, grids and stars over from a rekordbox collection", async () => {
	await linked();
	const [count, example] = await imported();
	assert.match(count, /3 曲のうち 2 曲/);
	assert.match(example, /\/Volumes\/ELSEWHERE$/);
	const got = await studio.run((song) => {
		const lists = playlists().map(({ name, ids }) => [name, ids.map((id) => id.split("/").at(-1))]);
		return { lists, cue: project["cue:" + song], fix: project["fix:" + song], stat: project["stat:" + song] };
	}, ARMAGIDEON);
	assert.deepEqual(got.lists, [
		["Reggae / Warm & up", ["Intro.mp3", "Armagideon.mp3"]],
		["By place", ["Armagideon.mp3"]],
	]);
	assert.deepEqual(got.cue, { cue: 2.5, hot: [null, 12.345, 30, null, null, null, null, null] });
	assert.deepEqual(got.stat, { r: 4, n: 6 });
	// Beat 3 of a bar at 0.523 s and 128 BPM: the bar began two beats before it, and every 1.875 s.
	assert.equal(got.fix.bpm, 128);
	near(got.fix.off, 0.523 - 2 * 0.46875 + 1.875, 1e-4, "where a bar begins");
});
it("leaves the beats of a song whose tempo changes to be followed from where rekordbox begins", async () => {
	await linked();
	await imported();
	assert.deepEqual(await studio.run(() => project["fix:Intro.mp3|19"]), {
		hint: 70,
		near: 0.1,
		down: 0.1,
		sure: true,
	});
});
it("writes nothing over that was set here, adds to a list only what it lacks, and goes back in one step", async () => {
	await linked();
	const mine = { ["cue:" + ARMAGIDEON]: { cue: 1, hot: [null] }, ["stat:" + ARMAGIDEON]: { r: 2, n: 1 } };
	await imported(mine);
	const kept = () => studio.run((keys) => keys.map((key) => project[key]), Object.keys(mine));
	assert.deepEqual(await kept(), Object.values(mine));
	const lists = await studio.run(async () => {
		const [{ id }] = playlists();
		await commit({ ["list:" + id]: { ...project["list:" + id], name: "Mine", ids: ["nagare"] } }, false);
		return id;
	});
	await imported();
	assert.deepEqual(await studio.run((id) => [project["list:" + id].name, project["list:" + id].ids.length], lists), [
		"Mine",
		3,
	]);
	await undo();
	assert.deepEqual(await studio.run((id) => project["list:" + id].ids, lists), ["nagare"]);
	assert.deepEqual(await kept(), Object.values(mine));
});
it("shows an imported cue on the deck that has the song, so that the next one set there does not erase it", async () => {
	await studio.run(async () => {
		const tone = new File([encodeWav(asMonoBuffer(new Float32Array(44100 * 40).fill(0.1), 44100))], "Armagideon.mp3");
		takeFiles([tone]);
		await deckA.load(localSongs[0]);
	});
	const xml = COLLECTION.replace('Size="1"', `Size="${await studio.run(() => localSongs[0].file.size)}"`);
	const cues = await studio.run(async (xml) => {
		await openRekordboxImport(new File([xml], "rekordbox.xml"));
		await $("rbGo").onclick();
		deckA.setHot(0, 1);
		return project[cuesKey(deckA.track)].hot.slice(0, 3);
	}, xml);
	assert.deepEqual(cues, [1, 12.345, 30]);
});
it("says so when a file is no rekordbox collection", async () => {
	await studio.run(() => openRekordboxImport(new File(["<score-partwise/>"], "song.xml")));
	assert.match(studio.$("rbS").textContent, /コレクションではない/);
	assert.equal(studio.$("rbGo").hidden, true);
});
