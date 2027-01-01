// Every page and panel of the studio, in both languages and at several sizes: nothing runs out of its place, no button
// cuts its words, and the English page shows no Japanese. PAGE=en for the English one: node --test studio/test/look.test.mjs
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { studio } from "./harness.mjs";

const EN = process.env.PAGE === "en";
let s;
before(async () => {
	s = await studio(process.env.BROWSER ?? "webkit", { width: 1100, height: 700 });
	await s.ev(async () => {
		unpackSong(BUILTIN_SONGS[2]);
		while (clips().length < 9 || pendingSaves) await new Promise((resolve) => setTimeout(resolve, 10));
		await deckA.load(BUILTIN_SONGS[0]);
		await deckB.load(BUILTIN_SONGS[1]);
		const voice = { id: "voice", name: "voice.wav", type: "audio/wav", use: "memo" };
		await pi.files.put(voice, encodeWav(createBuffer([synthSound("lead", 60, 2)])));
		const clip = { trk: "voice", len: 4, off: 0 };
		await commit({
			"trk:voice": { name: "Voice", ord: 99, vol: 0.8 },
			"clip:voice": { ...clip, at: 0, name: "Voice", src: { t: "file", id: voice.id } },
			"clip:tune": {
				...clip,
				at: 8,
				name: "Tune",
				src: { t: "notes", sound: "lead", bars: 1, notes: [[0, 4, 60], [4, 4, 64]] }, // biome-ignore format: two notes
			},
			"lyric:look": { title: "Dawn", body: "The first line of a song\nand the second one", at: 1 },
		});
		currentLyricId = "look";
	});
});
after(() => s.close());

const PAGES = ["home", "dj", "daw", "mix", "dub", "pads", "voice", "memo", "train", "harp", "ideas", "air", "gear"];
const PANELS = {
	home: [
		"openFinder()",
		"openVersionPanel()",
		'$("helpB").click()',
		"openRequestDialog()",
		// The lightest scene: the tests' browsers draw without a graphics chip.
		"(showScene(11),openVisuals())",
		"(openVisuals(),visualState.auto||toggleAutoScenes(),toggleLookPanel(true))",
		"(openVisuals(),openVisualSettings())",
	],
	dj: [
		"openGearPanel()",
		// The show and a broadcast at once, the strip at its fullest.
		'(mcState.on=autoDjOn=true,castState.on=true,castState.to="rtmp://x",castState.now={status:"live",seconds:4000},mcState.till=now()+99,renderOnAir())',
		"(mcState.on=autoDjOn=castState.on=false,castState.now=null,mcState.till=0,renderOnAir())",
		"openDjSettings()",
		"openLevelPanel()",
		"openColumnPanel()",
		"openSongDetails(BUILTIN_SONGS[0])",
		"openPreviewPanel()",
		"openSetPanel()",
		'$("prep").showModal?.()',
		'$("tuneB").click()',
		'void confirmDialog("Delete “The first line of a song, and the second one”?", "Delete", "A name")',
		'$("addB").click()',
		"openPhonesChoice(deckA)",
		'document.querySelector(".libr .mnb").click()',
		'(showIncoming("x","A long name of a folder on a drive… 1,234",{share:0.4,stop(){}}),showDropPlaces("songs"))',
		'(endSongDrag(),endIncoming("x"))',
		`openRekordboxImport(new File(['<DJ_PLAYLISTS><COLLECTION><TRACK TrackID="1" Location="file://localhost/Volumes/A%20USB%20drive/a.mp3"/></COLLECTION><PLAYLISTS><NODE Type="0" Name="ROOT"><NODE Type="1" Name="Warm up" KeyType="0"><TRACK Key="1"/></NODE></NODE></PLAYLISTS></DJ_PLAYLISTS>'],"rekordbox.xml"))`,
		"openGridEditor(deckA)",
		"openSampleFinder(BUILTIN_SONGS[0])",
		"openSongSearch()",
		"(djJingleState.open=true,renderDjRack())",
		"(djJingleState.open=false,renderDjRack())",
	],
	daw: [
		"openComposePanel()",
		"openBandSession()",
		"openChordPanel()",
		"openKeyMode()",
		'setKeyMode({mode:"chord"})',
		"(chooseStepMode(true),closeKeyMode())",
		"openTrackSettings(tracks()[0].id)",
		"openClipSettings(clips()[0].id)",
		"openExportPanel()",
		"openFilmPanel()",
		'(daw.sel="tune",openNoteFeelPanel())',
		'openVocalEditor("voice")',
		"startVoiceTake({ from: 0 })",
		// Sung for a moment: the strip with what can be done with a take.
		"(async()=>{const heard=()=>new Promise((ok)=>setTimeout(ok,50));while(voiceTake.phase!=='sing'||dawPosition()<1)await heard();await stopVoiceTake()})()",
	],
	voice: ["openSingView()"],
	mix: ["openMasterSettings()"],
	dub: ["openDubSettings()"],
	pads: ["openPadSettings()"],
	train: ["openDictionEditor()", 'showTrainingSide("sing")', "openTrainingSettings()", 'showTrainingSide("say")'],
	harp: [
		"openHarpSettings()",
		"openSheetDialog()",
		'$("vs-harp").classList.add("open")',
		'setHarp({ kind: "chromatic", over: true })',
		'setHarp({ kind: "tremolo" })',
		'setHarp({ kind: "richter" })',
	],
	gear: [
		'openGearPage("mt40")',
		'(mt40.view="real",renderMt40())',
		'(mt40.view="sim",renderMt40())',
		'openGearPage("mk")',
		'chooseMkProgram("mk-22")',
		"turnMkDial(1,8)",
		'(mk.view="all",chooseMkProgram("mk-1"))',
		'(mk.view="real",renderMk())',
		'(mk.view="sim",chooseMkProgram("mk-1"))',
		...["units", "box", "net", "done"].map(
			(step) => `(openGearPage("speaker"),speaker.part="sound",showSpeakerStep("${step}"))`,
		),
		'(speaker.part="measures",showSpeakerStep("box"))',
		'(speaker.part="boards",showSpeakerStep("box"))',
		"(openDesign(null,'system'),showSpeakerStep('net'))",
		"(openDesign(null,'backload/FE206NV2'),speaker.part='sound',showSpeakerStep('box'))",
		"(speaker.part='measures',showSpeakerStep('box'))",
		"(openDesign(null,'pipe/FE103NV2'),speaker.folds={matrix:true},setDesign((one)=>{one.net.matrix=true}),showSpeakerStep('done'))",
		"openUnitPicker(0)",
		"openNewDesign()",
		'openGearPage("matrix")',
		'openGearPage("rme")',
		'openGearPage("devices")',
		'openGearPage("mix")',
	],
	air: ["openMcSettings()", "openCastPanel()"],
};
const show = (page) =>
	s.ev((t) => {
		if (visualState.on) closeVisuals();
		closeFinePanel();
		for (const d of document.querySelectorAll("dialog[open]")) d.close();
		const v = { mix: "daw", dub: "daw", memo: "voice", train: "voice", harp: "voice", ideas: "voice" }[t] ?? t;
		if (v === "daw") daw.view = t === "daw" ? "edit" : t;
		showPage(v);
		if (v === "voice") showVoicePage({ voice: "lyric", ideas: "idea" }[t] ?? t);
		$("msg").className = "";
	}, page);
/** Whatever slides or fades in has arrived, and is drawn. */
const settled = async () => {
	await s.drawn();
	await s.ev(() =>
		Promise.allSettled(
			document
				.getAnimations()
				.filter((one) => Number.isFinite(one.effect?.getComputedTiming().endTime))
				.map((one) => one.finished),
		).then(() => {}),
	);
	await s.drawn();
};
const look = () =>
	s.ev(() => {
		const out = [];
		const japanese = new Set();
		const JA = /[\u3040-\u30ff\u4e00-\u9fff]/;
		// What is practised in Japanese says so itself.
		const isMeantJapanese = (e) => !!(e.closest ? e : e.parentElement)?.closest('[lang="ja"]:not(html)');
		const shown = (e) => e.checkVisibility?.({ visibilityProperty: true }) ?? e.offsetParent;
		const scrolls = (e) => {
			for (let p = e.parentElement; p; p = p.parentElement)
				if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX)) return true;
			return false;
		};
		for (const e of document.body.querySelectorAll("*")) {
			if (!shown(e) || e.closest("svg,canvas,option,script,style")) continue;
			const r = e.getBoundingClientRect();
			const name = `${e.tagName}#${e.id}.${e.className} ${(e.ariaLabel || e.textContent || "").trim().slice(0, 30)}`;
			if (r.width && (r.right > innerWidth + 1 || r.left < -1) && !scrolls(e)) out.push(`outside: ${name}`);
			const box =
				/^(BUTTON|INPUT|SELECT)$/.test(e.tagName) && r.width && !e.closest(".fa,[data-low]")
					? e.closest(".panel")
					: null;
			const edge = box?.getBoundingClientRect();
			if (box && (r.right > edge.right + 1 || r.left < edge.left - 1)) {
				let scrolled = false;
				for (let p = e.parentElement; p && p !== box; p = p.parentElement)
					scrolled ||= /auto|scroll/.test(getComputedStyle(p).overflowX);
				if (!scrolled) out.push(`over its panel: ${name}`);
			}
			// A control cut off by a box that hides what runs over it.
			if (/^(BUTTON|INPUT|SELECT)$/.test(e.tagName) && r.width)
				for (
					let p = e.parentElement;
					p && !/auto|scroll/.test(getComputedStyle(p).overflowX);
					p = p.parentElement
				) {
					const q = p.getBoundingClientRect();
					if (
						/hidden|clip/.test(getComputedStyle(p).overflowX) &&
						(r.right > q.right + 2 || r.left < q.left - 2)
					) {
						out.push(`hidden: ${name} in #${p.id}.${p.className}`);
						break;
					}
				}
			if (
				e.tagName === "BUTTON" &&
				e.scrollWidth > e.clientWidth + 1 &&
				getComputedStyle(e).textOverflow !== "ellipsis" &&
				!e.closest(".p8,.pads,#dHeads,.inf,.shelf,.li")
			)
				out.push(`cut: ${name}`);
			for (const text of [
				e.title,
				e.ariaLabel,
				e.placeholder,
				...[...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data),
			])
				if (text && JA.test(text) && !isMeantJapanese(e)) japanese.add(text.trim().slice(0, 60));
		}
		for (const box of document.querySelectorAll("dialog[open]"))
			if (box.scrollWidth > box.clientWidth + 1) out.push(`wider than its window: ${box.id}`);
		for (const e of document.querySelectorAll("option,[title],[aria-label]"))
			for (const text of [e.title, e.ariaLabel, e.tagName === "OPTION" ? e.textContent : ""])
				if (text && JA.test(text) && !isMeantJapanese(e)) japanese.add(text.trim().slice(0, 60));
		return { out: [...new Set(out)], japanese: [...japanese] };
	});

for (const [width, height] of [
	[1100, 700],
	[944, 760],
	[772, 704],
	[415, 704],
	[360, 640],
])
	it(`holds together at ${width}x${height}${EN ? ", in English" : ""}`, async () => {
		await s.page.setViewportSize({ width, height });
		const found = [];
		const japanese = new Set();
		for (const page of PAGES)
			for (const panel of ["", ...(PANELS[page] ?? [])]) {
				await show(page);
				if (panel !== "") await s.ev(`(async()=>{await ${panel}})()`);
				await settled();
				const seen = await look();
				found.push(...seen.out.map((one) => `${page} ${panel} ${one}`));
				for (const one of seen.japanese) japanese.add(one);
				if (process.env.SHOTS)
					await s.page.screenshot({
						path: `${process.env.SHOTS}/${EN ? "en" : "ja"}-${width}-${page}-${panel.replace(/\W/g, "")}.png`,
					});
			}
		if (EN)
			assert.deepEqual(
				[...japanese].filter((one) => one !== "イヤホン"),
				[],
			); // the output the test makes up
		assert.deepEqual(found, []);
		assert.deepEqual(
			s.errors.filter((error) => !/ScriptProcessor/.test(error)),
			[],
			"the page met an error",
		);
	});
