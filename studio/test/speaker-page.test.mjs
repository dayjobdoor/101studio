// The loudspeaker designer's rules on the page, in jsdom: what is saved when, and what a change brings along.
// WEBAUDIO=<folder with node-web-audio-api>/ node --test studio/test/speaker-page.test.mjs
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { page } from "./jsdom.mjs";

let studio;
beforeEach(async () => {
	studio = page();
	await studio.until('typeof booted!=="undefined"&&booted');
	await studio.run(() => openGearPage("speaker"));
});
afterEach(() => {
	const { errors } = studio;
	studio.close();
	assert.deepEqual(errors, [], "the page met an error");
});
const saved = () => studio.run(() => savedDesigns().map(({ design }) => design));
/** Moves the slider named `key` to `place` (0 to 1), and lets go with `drop`. */
const slide = (key, place, drop) =>
	studio.run(
		([key, place, drop]) => {
			const range = document.querySelector(`#gvSpeaker input[data-spk="${key}"]`);
			range.value = place * 1000;
			range.dispatchEvent(new Event("input"));
			if (drop) range.dispatchEvent(new Event("change"));
		},
		[key, place, drop],
	);
const press = (selector) =>
	studio.run((selector) => document.querySelector(`#gvSpeaker ${selector}`).click(), selector);
const type = (text) =>
	studio.run((text) => {
		const input = document.querySelector(".typein");
		input.value = text;
		input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
	}, text);

it("an example is shown without being saved", async () => {
	assert.ok((await studio.run(() => speaker.figures.whole.f3)) > 20);
	assert.deepEqual(await saved(), []);
});
it("a slider in motion changes the curves, not the project", async () => {
	const before = await studio.run(() => speaker.figures.alone.f3);
	await slide("fb", 0.7, false);
	assert.notEqual(await studio.run(() => speaker.figures.alone.f3), before);
	assert.deepEqual(await saved(), []);
});
it("letting go of a slider saves the design once", async () => {
	await slide("fb", 0.4, false);
	await slide("fb", 0.7, true);
	const [design] = await saved();
	assert.equal(design.box.fb, await studio.run(() => speaker.design.box.fb));
	assert.equal(await studio.run(() => undoStack.length), 1);
});
it("undo brings the design back as it was", async () => {
	await press('[data-spk="vb="]');
	await type("80");
	await press('[data-spk="vb="]');
	await type("90 L");
	await studio.run(() => undoChange());
	assert.equal(await studio.run(() => speaker.design.box.vb), 80);
});
it("a change that someone else makes to the design is shown", async () => {
	await slide("vb", 0.5, true);
	await studio.run(() => pi.state.change((draft) => (draft[`spk:${speaker.id}`].box.vb = 77)));
	assert.equal(await studio.run(() => document.querySelector('[data-spk="vb="]').textContent), "77 L");
});
it("another kind of box comes with a volume that suits the unit", async () => {
	await press('[data-spk="box-sealed"]');
	const { vb, qtc } = await studio.run(() => ({
		vb: speaker.design.box.vb,
		qtc: sealedFigures(speaker.result.motor, speaker.design.box.vb).qtc,
	}));
	assert.ok(vb > 20 && vb < 120, String(vb));
	assert.ok(Math.abs(qtc - Math.SQRT1_2) < 0.01, String(qtc));
});
it("a figure that is typed makes the example one's own", async () => {
	await studio.run(() => showSpeakerStep("units"));
	await studio.run(() => {
		const input = document.querySelector('[data-spk="ts-fs"]');
		input.value = "36";
		input.dispatchEvent(new Event("change"));
	});
	const [{ units }] = await saved();
	assert.deepEqual([units[0].ts.fs, units[0].example, units[0].name], [36, false, "15インチ ウーファー"]);
});
it("a figure left empty shows what follows from the others", async () => {
	await studio.run(() => showSpeakerStep("units"));
	// 0.38 beside 6
	assert.equal(await studio.run(() => document.querySelector('[data-spk="ts-qts"]').placeholder), "0.357");
});
it("a pasted data sheet replaces all figures of the unit", async () => {
	await studio.run(() => showSpeakerStep("units"));
	await studio.run(() => {
		openUnitPicker(null, speaker.design.units[0]);
		document.querySelector('#spkPicker [data-tab="paste"]').click();
		const text = document.querySelector("#spkPicker textarea");
		text.value = "Fs 31 Hz\nQes 0.4\nQms 7\nVas 210 L\nSd 880 cm²\nRe 5.1 Ω";
		text.dispatchEvent(new Event("input"));
		document.querySelector("#spkPicker .on.hot").click();
	});
	assert.deepEqual((await saved())[0].units[0].ts, { fs: 31, qes: 0.4, qms: 7, vas: 210, sd: 880, re: 5.1 });
});
/** Opens the list for the lowest way, chooses `name` there and takes it. */
const choose = (name) =>
	studio.run((name) => {
		showSpeakerStep("units");
		openUnitPicker(0);
		const search = document.querySelector("#spkPicker input");
		search.value = name;
		search.dispatchEvent(new Event("input"));
		document.querySelector(".spklist button").click();
		document.querySelector("#spkPicker .on.hot").click();
	}, name);
it("a unit chosen from the list brings its figures, its measures and its source, and a cabinet that suits it", async () => {
	const before = await studio.run(() => speaker.design.box.vb);
	await choose("2226");
	const [{ units, ways, box }] = await saved();
	const mine = units.find(({ id }) => id === ways[0].unit);
	assert.deepEqual([mine.name, mine.ts.fs, mine.ts.vas, mine.fit.cut], ["JBL 2226H", 40, 175, 355]);
	assert.match(mine.source, /^https:\/\/jblpro\.com\//);
	assert.notEqual(box.vb, before);
	const { port, notes } = await studio.run(() => ({
		port: speaker.result.port,
		notes: speaker.notes.filter(({ kind, step }) => kind === "bad" && step === "box"),
	}));
	assert.ok(port.length > port.shortest);
	assert.deepEqual(notes, []);
});
it("one undo takes back a chosen unit with the cabinet made for it", async () => {
	await slide("vb", 0.5, true);
	const [before] = await saved();
	await choose("FE103NV2");
	await studio.run(() => undoChange());
	assert.deepEqual((await saved())[0], before);
});
it("a small unit is not given the watts of the large one before it", async () => {
	await choose("FE103NV2");
	assert.equal(await studio.run(() => speaker.design.net.watts), 5);
});
it("the list shows what fits the maker, the kind and the words typed", async () => {
	const names = await studio.run(() => [
		unitsMatching({ text: "ja 38cm" }).map(({ name }) => name),
		unitsMatching({ maker: "JBL", kind: "tweeter" }).map(({ name }) => name),
		unitsMatching({ text: "fe103", now: true }).map(({ name }) => name),
	]);
	assert.deepEqual(names, [
		["JA-3870", "JA-3871", "JA-3881", "JA-3882"],
		["2402H", "2404H", "2405H"],
		["FE103NV2", "FE103A-VB"],
	]);
});
it("a unit is read from its maker's page, and the page's name becomes its own", async () => {
	const used = await studio.run(async () => {
		const real = pi.desk;
		pi.desk = async (name, args) =>
			name === "sheetFetch"
				? {
						title: "W160 | Maker",
						text: `${args.address}\nFs 43 Hz\nQes 0.34\nQms 3.65\nVas 13 L\nSd 113 cm²\nRe 5.8 Ω`,
					}
				: real(name, args);
		openUnitPicker(0);
		document.querySelector('#spkPicker [data-tab="address"]').click();
		const input = document.querySelector("#spkPicker input");
		input.value = "https://maker.example/w160";
		[...document.querySelectorAll("#spkPicker button")].find((one) => one.textContent === "読み込む").click();
		const take = document.querySelector("#spkPicker .bar .on.hot");
		while (take.disabled) await new Promise((resolve) => setTimeout(resolve, 5));
		take.click();
		const { units, ways } = speaker.design;
		return units.find(({ id }) => id === ways[0].unit);
	});
	assert.deepEqual([used.name, used.source, used.ts.fs], ["W160", "https://maker.example/w160", 43]);
});
it("a figure typed as a European sheet has it is not taken for ten times as much", async () => {
	await studio.run(() => showSpeakerStep("units"));
	const typed = (key, text) =>
		studio.run(
			([key, text]) => {
				const input = document.querySelector(`[data-spk="ts-${key}"]`);
				input.value = text;
				input.dispatchEvent(new Event("change"));
				return speaker.design.units[0].ts[key];
			},
			[key, text],
		);
	assert.equal(await typed("re", "5,4"), 5.4);
	assert.equal(await typed("re", "abc"), 5.4);
	assert.equal(await typed("pe", "1,200"), 1200);
});
it("another shape of port keeps the opening's area", async () => {
	await studio.run(() => showSpeakerStep("box"));
	const area = () => studio.run(() => speaker.result.port.area * 1e4);
	const round = await area();
	await press('[data-spk="port:rect"]');
	assert.ok(Math.abs((await area()) / round - 1) < 0.02);
	assert.equal((await saved())[0].box.port.shape, "rect");
});
it("makes the port wide enough to be quiet", async () => {
	await studio.run(() => {
		showSpeakerStep("box");
		setDesign((design) => Object.assign(design.box.port, { n: 2, d: 6 }));
	});
	const speed = () => studio.run(() => speaker.figures.whole.speed.v);
	assert.ok((await speed()) > 17);
	await studio.run(() =>
		[...document.querySelectorAll("#spkControls button")]
			.find((one) => one.textContent === "風切り音が出ない太さにする")
			.click(),
	);
	assert.ok((await speed()) <= 17.2);
});
it("a slot's width at the slider's end is the whole width, not a hair of a slot", async () => {
	await studio.run(() => setDesign((design) => (design.box.port.shape = "slot")));
	await studio.run(() => showSpeakerStep("box"));
	await slide("port-w", 0.005, true);
	assert.equal((await saved())[0].box.port.w, 0);
});
it("the steps shown for the port's length add up to it", async () => {
	const steps = await studio.run(() => portSteps(speaker.result).map(([, value]) => value));
	const [, , needed, ...rest] = steps.map((value) =>
		Number(value.replace(/[−＋]\s*/, (sign) => (sign[0] === "−" ? "-" : "")).replace(/ .*/, "")),
	);
	const length = rest.pop();
	assert.ok(Math.abs(needed + rest.reduce((sum, value) => sum + value, 0) - length) < 0.03, steps.join());
});
it("a second way of working it out agrees with every design one can begin with, whatever the port's shape", async () => {
	const off = await studio.run(() => {
		const wrong = [];
		for (const kind of Object.keys(EXAMPLE_DESIGNS))
			for (const shape of PORT_SHAPES) {
				openDesign(null, kind);
				setDesign((design) => (design.box.port.shape = shape));
				if (speaker.result.port && !canMakePort()) continue;
				for (const { what, value, ok } of designChecks(speaker.result))
					if (!ok) wrong.push([kind, shape, what, value]);
			}
		return wrong;
	});
	assert.deepEqual(off, []);
});
it("says when a unit is deeper than the cabinet", async () => {
	const told = (d) =>
		studio.run((d) => {
			setDesign((design) => {
				design.units[0].fit = { deep: 137 };
				Object.assign(design.cab, { shape: "free", w: 500, h: 0, d });
			});
			return speaker.notes.find(({ text }) => text.includes("奥行き 137 mm") || text.includes("の後ろが裏板まで"))
				?.kind;
		}, d);
	assert.deepEqual([await told(100), await told(130), await told(300)], ["bad", "care", undefined]);
});
it("a drawing shows the front and the section with the port's length", async () => {
	const drawing = await studio.run(() => {
		showSpeakerStep("box");
		return [$("spkStage").querySelector(".spksection").textContent, centimeterText(speaker.result.port.length)];
	});
	assert.ok(drawing[0].includes(drawing[1]), drawing.join());
});
it("the curves' negative numbers stay numbers in the file for a spreadsheet", async () => {
	const file = await studio.run(async () => {
		let text = "";
		pi.save = async (_name, blob) => {
			text = await blob.text();
		};
		exportCurves();
		await new Promise((resolve) => setTimeout(resolve));
		return text;
	});
	assert.match(file, /,-\d/);
	assert.doesNotMatch(file, /'-?\d/);
});
it("a measured impedance dropped on the page is taken by the open unit", async () => {
	await studio.run(async () => {
		speaker.unit = speaker.design.units[1].id;
		await dropMeasured([new File(["100 6 0\n200 7 5\n400 9 9\n800 30 0\n1600 8 -9\n"], "hf.zma")]);
	});
	const [{ units }] = await saved();
	assert.deepEqual([units[0].zma, units[1].zma.name, units[1].zma.v], [null, "hf.zma", [6, 7, 9, 30, 8]]);
	assert.ok(
		Math.abs((await studio.run(() => readCurve(SPEAKER_FREQS, speaker.result.ways[1].z.map(cAbs), 800))) - 30) < 0.5,
	);
});
it("three ways come with two crossovers and a middle unit", async () => {
	await studio.run(() => showSpeakerStep("units"));
	await press('[data-spk="ways:3"]');
	const [{ ways, cross }] = await saved();
	assert.deepEqual([ways.length, cross.map(({ f }) => f)], [3, [300, 2500]]);
	assert.equal(new Set(ways.map(({ unit }) => unit)).size, 3);
});
it("a part takes the value one has at hand", async () => {
	await studio.run(() => showSpeakerStep("net"));
	await studio.run(() =>
		document.querySelector('[data-part="0:lp1.L"]').dispatchEvent(new MouseEvent("click", { bubbles: true })),
	);
	await type("1.5");
	assert.deepEqual((await saved())[0].ways[0].own, { "lp1.L": 0.0015 });
	assert.equal(await studio.run(() => speaker.result.ways[0].elements[0].parts[0].v), 0.0015);
});
it("tells what the textbook's values leave out beside a step, and only then", async () => {
	const told = () => studio.run(() => $("spkControls").textContent.includes("段差を直す部品の影響"));
	await studio.run(() => {
		openDesign(null, "shelf");
		showSpeakerStep("net");
	});
	assert.equal(await told(), false);
	await press('[data-spk="values:book"]');
	assert.equal(await told(), true);
	await press('[data-spk="step0"]');
	assert.equal(await told(), false);
});
it("a part whose value is cleared is computed again", async () => {
	await studio.run(() => setDesign((design) => (design.ways[0].own["lp1.L"] = 0.0015)));
	await studio.run(() => showSpeakerStep("net"));
	await studio.run(() =>
		document.querySelector('[data-part="0:lp1.L"]').dispatchEvent(new MouseEvent("click", { bubbles: true })),
	);
	await type(" ");
	assert.deepEqual((await saved())[0].ways[0].own, {});
});
it("a copy leaves the first design as it is", async () => {
	await slide("vb", 0.5, true);
	const { vb } = (await saved())[0].box;
	await studio.run(() => duplicateDesign());
	await slide("vb", 0.7, true);
	const designs = await saved();
	assert.equal(designs.length, 2);
	assert.equal(designs[0].box.vb, vb);
	assert.notEqual(designs[1].box.vb, vb);
});
it("warns of an impedance that is too low for the amplifier", async () => {
	const badOhms = () => studio.run(() => speaker.notes.some(({ kind, step }) => kind === "bad" && step === "net"));
	assert.equal(await badOhms(), false);
	await studio.run(() => setDesign((design) => (design.ways[0].count = 3)));
	assert.equal(await badOhms(), true);
});
it("writes parts whose names a spreadsheet would run as text", async () => {
	assert.equal(await studio.run(() => csvText([["=1+1", 'a "b", c', -3]])), '\ufeff\'=1+1,"a ""b"", c",-3\r\n');
});
it("the design sheet holds the port, the boards and the parts", async () => {
	const report = await studio.run(() => speakerReport());
	for (const line of [/内径 12.5 cm の円 × 2 本/, /側板 {2}\d+ × \d+ mm {2}4 枚/, /低音のコイル: [\d.]+ mH/])
		assert.match(report, line);
});
it("three measures of one's own that miss the volume are a thing to check, and in the design sheet", async () => {
	const told = () =>
		studio.run(() => ({
			notes: speaker.notes.filter(({ text }) => text.startsWith("この寸法の容積は")).map(({ kind }) => kind),
			report: speakerReport(),
		}));
	const measure = (w, h, d) =>
		studio.run(
			([w, h, d]) =>
				setDesign((design) => {
					design.box.vb = 125;
					Object.assign(design.cab, { shape: "free", w, h, d });
				}),
			[w, h, d],
		);
	await measure(400, 0, 400);
	const right = await told();
	assert.deepEqual(right.notes, []);
	assert.match(right.report, /設計の容積: 125 L\n実際の容積: 125 L/);
	await measure(400, 500, 400);
	const wrong = await told();
	// 80 L less the units, tubes and the brace.
	assert.deepEqual(wrong.notes, ["care"]);
	assert.match(wrong.report, /設計の容積: 125 L\n実際の容積: 6\d(\.\d)? L/);
	assert.match(wrong.report, /・この寸法の容積は/);
	await measure(100, 100, 100);
	assert.deepEqual((await told()).notes, ["bad"]);
});
it("warns of passive radiators that move further than they can", async () => {
	const told = () => studio.run(() => speaker.notes.find(({ text }) => /でパッシブラジエーターが/.test(text))?.kind);
	const most = (xmax) => studio.run((xmax) => setDesign((design) => (design.box.pr.xmax = xmax)), xmax);
	await press('[data-spk="box-passive"]');
	await most(100);
	assert.equal(await told(), undefined);
	const { mm } = await studio.run(() => speaker.figures.whole.passive);
	await most(mm / 1.2);
	assert.equal(await told(), "care");
	await most(mm / 2);
	assert.equal(await told(), "bad");
	assert.ok(await studio.run(() => document.querySelector('[data-spk="pr-xmax"]')));
	assert.match(await studio.run(() => speakerReport()), /でのパッシブラジエーターの動き: [\d.]+ mm/);
});
it("the phase of one way is the one its files hold", async () => {
	const { drawn, written } = await studio.run(() => {
		openDesign(null, "closed");
		setDesign((design) => {
			design.net.kind = "passive";
			design.ways[0].step = true;
		});
		showSpeakerStep("net");
		const { ys } = graphContents("phase", true).lines.at(-1);
		return { drawn: ys, written: speaker.result.sum.map(([re, im]) => (Math.atan2(im, re) * 180) / Math.PI) };
	});
	assert.deepEqual(drawn, written);
});
it("the design sheet has no port of less than nothing", async () => {
	await studio.run(() =>
		setDesign((design) => {
			design.box.port.d = 5;
			design.box.fb = 90;
		}),
	);
	assert.ok((await studio.run(() => speaker.result.port.length)) < 0);
	const report = await studio.run(() => speakerReport());
	assert.match(report, /ポート: 内径 5 cm の円 × 2 本、この寸法では作れません/);
	assert.doesNotMatch(report, /長さ -\d/);
});
it("says which figures the bass unit still lacks", async () => {
	const lacks = (ts) =>
		studio.run((ts) => {
			setDesign((design) => (design.units[0].ts = ts));
			return speaker.notes.find(({ step, kind }) => step === "units" && kind === "bad")?.text.split("に足りない")[1];
		}, ts);
	const rest = { fs: 40, sd: 855, re: 5.4 };
	assert.equal(await lacks({ ...rest, qts: 0.4 }), "数値: Vas。箱の計算には必要です。");
	assert.equal(await lacks({ ...rest, vas: 170 }), "数値: Q（Qts、Qes、Qms のうち2つ）。箱の計算には必要です。");
	assert.equal(await lacks({ ...rest, vas: 170, qes: 0.4 }), "数値: Qts か Qms。箱の計算には必要です。");
	assert.equal(await lacks({ ...rest, vas: 170, qes: 0.4, qms: 6 }), undefined);
});
it("the design sheet of a bandpass tells where its divider stands", async () => {
	await studio.run(() =>
		setDesign((design) => {
			suitBox(design, "bandpass");
			Object.assign(design.box, { vr: 80, vb: 60 });
		}),
	);
	const { report, front, back } = await studio.run(() => {
		const { rooms } = speaker.result.cabinet.size;
		return { report: speakerReport(), front: Math.round(rooms.front.d), back: Math.round(rooms.back.d) };
	});
	assert.ok(report.includes(`前の部屋（ポート）: 60 L、奥行き ${front} mm`), report);
	assert.ok(report.includes(`後ろの部屋（閉じる）: 80 L、奥行き ${back} mm`), report);
	assert.match(report, /部屋の仕切り板 {2}\d+ × \d+ mm/);
});
it("the design sheet tells the chamber of a middle unit, for each of them", async () => {
	await studio.run(() => {
		openDesign(null, "system");
		setDesign((design) => (design.ways[1].count = 2));
	});
	assert.match(await studio.run(() => speakerReport()), /中音だけの部屋: ユニット1本あたり 30 L/);
	assert.ok((await studio.run(() => speaker.result.cabinet.taken)) > 60);
});
it("the sound of the audition has the level of the design, within 0.5 dB", async () => {
	const off = await studio.run(() => {
		ensureAudio();
		const { sum } = speaker.result;
		const samples = auditionBuffer(speaker.result).getChannelData(0);
		const [re, im] = [Float64Array.from(samples), new Float64Array(samples.length)];
		fourierOf(samples.length)(re, im, 1);
		const loud = Math.max(...sum.map(cAbs));
		return [60, 200, 1000, 8000].map((f) => {
			const bin = Math.round((f / 44_100) * samples.length);
			const heard = inDecibels(Math.hypot(re[bin], im[bin]));
			return heard - inDecibels(readCurve(SPEAKER_FREQS, sum.map(cAbs), (bin * 44_100) / samples.length) / loud);
		});
	});
	for (const one of off) assert.ok(Math.abs(one) < 0.5, String(off));
});
it("a project file holds the designs", async () => {
	await slide("vb", 0.5, true);
	await studio.run(() => $("bOut").onclick());
	const [, blob] = studio.saved.at(-1);
	assert.equal(Object.keys(JSON.parse(await blob.text()).project).filter((key) => key.startsWith("spk:")).length, 1);
});
it("says that a slot is made narrower than asked, in the notes and beside its slider", async () => {
	const told = (w) =>
		studio.run((w) => {
			openDesign(null, "sub");
			setDesign((design) => {
				Object.assign(design.cab, { shape: "free", w: 450, h: 0, d: 500 });
				design.box.port.w = w;
			});
			const text = /スリットの幅 100 cm は、内側の幅が 45 cm の箱では作れないので、45 cm で/;
			return [speaker.notes.some((note) => text.test(note.text)), text.test($("spkControls").textContent)];
		}, w);
	assert.deepEqual(await told(100), [true, true]);
	assert.deepEqual(await told(30), [false, false]);
});
it("the design sheet names the filter its cone travel counts on, and the travel without it", async () => {
	const report = (sub) =>
		studio.run((sub) => {
			openDesign(null, "sub");
			setDesign((design) => (design.net.sub = sub));
			return speakerReport();
		}, sub);
	const [, without] = /450 W でのコーンの動き: ([\d.]+) mm/.exec(await report(0));
	assert.match(await report(0), /サブソニックフィルター: なし/);
	const filtered = await report(30);
	assert.match(filtered, /サブソニックフィルター: 30 Hz より下を 24 dB\/oct で切る/);
	assert.ok(filtered.includes(`450 W でコーンが ${without} mm 動きます（Xmax 10 mm）`), filtered);
});
it("the design sheet holds the wadding, the placement and the measures of a horn", async () => {
	const report = (kind) =>
		studio.run((kind) => {
			openDesign(null, kind);
			return speakerReport();
		}, kind);
	assert.match(await report("closed"), /吸音材: 箱の 50 %、およそ 240 g/);
	assert.match(await report("closed"), /置き方: 床や壁に付ける/);
	assert.match(await report("shelf"), /置き方: 床や壁から離す/);
	assert.match(
		await report("scoop"),
		/ホーンの長さ: 2.30 m\nのど（入口）の断面積: 620 cm²\n口（出口）の断面積: 2900 cm²\nコーンの後ろの部屋: 14 L\n広がり方: 指数（ホーン）/,
	);
});
it("says when passive radiators are too heavy for the tuning asked", async () => {
	const told = (fb) =>
		studio.run((fb) => {
			setDesign((design) => {
				design.box.type = "passive";
				Object.assign(design.box, { vb: 100, fb });
				Object.assign(design.box.pr, { n: 1, sd: 530, vas: 120, fs: 20 });
			});
			return speaker.notes.find(({ text }) => text.includes("それより高くはできません"))?.text;
		}, fb);
	assert.match(await told(60), /重りなしでも 29.7 Hz で共振/);
	assert.equal(await told(25), undefined);
});
it("calls a port shorter than the front board one that can't be made", async () => {
	const { length, note, report, panel } = await studio.run(() => {
		setDesign((design) => {
			Object.assign(design.box, { vb: 60, fb: 62, port: { ...design.box.port, n: 1, d: 10 } });
			design.cab.front = 2;
		});
		return {
			length: speaker.result.port.length,
			note: speaker.notes.some(({ kind, text }) => kind === "bad" && text.includes("ポートが短くなりすぎて")),
			report: speakerReport().includes("この寸法では作れません"),
			panel: document.querySelector("#spkControls .spkbig").textContent.startsWith("作れません"),
		};
	});
	assert.ok(length > 0 && length < 3.6, String(length));
	assert.deepEqual([note, report, panel], [true, true, true]);
});
for (const [what, kind, sheet, texts] of [
	["the boards inside a horn", "scoop", "1820x910", ["ホーンや管の中の仕切り板は、ここには入っていません"]],
	["the boards of a middle unit's chamber", "system", "1820x910", ["中音だけの部屋の板は、ここには入っていません"]],
	["the boards too big for the sheet", "sub", "910x600", ["この板に入らないもの: 天板と底板"]],
])
	it(`the design sheet and the drawing both name ${what} as left out`, async () => {
		const report = await studio.run(
			([kind, sheet]) => {
				openDesign(null, kind);
				setDesign((design) => (design.cab.sheet = sheet));
				exportSheets();
				return speakerReport();
			},
			[kind, sheet],
		);
		const drawing = await studio.saved.at(-1)[1].text();
		for (const text of texts) assert.deepEqual([report.includes(text), drawing.includes(text)], [true, true]);
	});
it("the page of boards says that a middle unit's chamber is left out", async () => {
	await studio.run(() => {
		openDesign(null, "system");
		speaker.part = "boards";
		showSpeakerStep("box");
	});
	assert.match(await studio.run(() => $("spkControls").textContent), /中音だけの部屋の板は、ここには入っていません/);
});
it("holds a crossover against the resonance a unit has in its chamber", async () => {
	const told = (f) =>
		studio.run((f) => {
			openDesign(null, "system");
			// 52 Hz and 78 L in 30 L: 98.7 Hz.
			setDesign((design) => (design.cross[0].f = f));
			return speaker.notes.find(({ text }) => text.includes("部屋に入れると"))?.text;
		}, f);
	assert.match(await told(110), /98.7 Hz で共振します。クロスオーバー 110 Hz/);
	assert.equal(await told(200), undefined);
});
it("no example and no number of ways begins with a crossover too near a resonance", async () => {
	const near = await studio.run(() => {
		const told = [];
		const look = (what) => speaker.notes.some(({ text }) => text.includes("が近すぎます")) && told.push(what);
		for (const kind of Object.keys(EXAMPLE_DESIGNS)) {
			openDesign(null, kind);
			look(kind);
		}
		for (const count of [2, 3, 4]) {
			openDesign(null, "closed");
			setWays(count);
			look(count);
		}
		return told;
	});
	assert.deepEqual(near, []);
});
it("a crossover stops before its neighbor, whichever of them moves", async () => {
	const corners = () => studio.run(() => speaker.design.cross.map(({ f }) => Math.round(f)));
	await studio.run(() => {
		openDesign(null, "system");
		showSpeakerStep("net");
	});
	await slide("cross1", 0, true);
	const [low, high] = await corners();
	assert.equal(high, Math.round(low * 1.3));
	await slide("cross1", 0.8, true);
	await slide("cross0", 1, true);
	const [moved, stays] = await corners();
	assert.ok(moved > low && Math.abs(moved - stays / 1.3) < 1, `${moved} below ${stays}`);
});
it("passive radiators for two units are each like one of them", async () => {
	const pr = (count) =>
		studio.run((count) => {
			openDesign(null, "sub");
			setDesign((design) => {
				design.ways[0].count = count;
				suitBox(design, "passive");
			});
			return speaker.design.box.pr;
		}, count);
	assert.deepEqual(await pr(2), { ...(await pr(1)), n: 2 });
});
it("passive radiators are among the things to buy, with the figures to choose them by", async () => {
	const [, what, count, note] = await studio.run(() => {
		setDesign((design) => {
			design.box.type = "passive";
			Object.assign(design.box, { vb: 100, fb: 25 });
			Object.assign(design.box.pr, { n: 2, sd: 530, vas: 120, fs: 20, xmax: 12 });
		});
		return partsToBuy().find(([name]) => name === "パッシブラジエーター");
	});
	assert.deepEqual([what, count], ["Sd 530 cm², Vas 120 L, Fs 20 Hz", 2]);
	assert.match(note, /^Xmax 12 mm、重り \d+ g ずつ$/);
});
it("undo of an example's first change shows the example again, and redo the design", async () => {
	const { undone, redone } = await studio.run(async () => {
		openDesign(null, "stack");
		setDesign((design) => (design.name = "first"));
		openDesign(null, "sub");
		setDesign((design) => (design.box.vb = 300));
		await undoChange();
		const undone = [speaker.id, speaker.design.name, speaker.design.box.vb];
		await redoChange();
		return { undone, redone: [speaker.design.name, speaker.design.box.vb] };
	});
	assert.deepEqual(undone, [null, "18インチ サブ", 210]);
	assert.deepEqual(redone, ["18インチ サブ", 300]);
});
it("undo of a copy shows the design it was copied from", async () => {
	const [first, shown] = await studio.run(async () => {
		openDesign(null, "stack");
		setDesign((design) => (design.name = "first"));
		const first = speaker.id;
		openDesign(null, "sub");
		setDesign((design) => (design.name = "second"));
		openDesign(first);
		duplicateDesign();
		await undoChange();
		return [first, speaker.id];
	});
	assert.equal(shown, first);
});
it("a design saved before crossovers kept apart opens as it was saved", async () => {
	const design = await studio.run(async () => {
		const old = { ...exampleDesign("system"), at: 1 };
		old.cross[0].f = 1500;
		old.box.port = { ...old.box.port, shape: "slot", w: 100 };
		await pi.state.change((draft) => (draft["spk:old"] = old));
		openDesign("old");
		return {
			cross: speaker.design.cross.map(({ f }) => f),
			wide: speaker.design.box.port.w,
			old: project["spk:old"].at,
		};
	});
	assert.deepEqual(design, { cross: [1500, 1600], wide: 100, old: 1 });
});
it("a slider let go where it was taken, which sends no change, is let go", async () => {
	await slide("vb", 0.5, false);
	assert.equal(await studio.run(() => speaker.sliding), true);
	await studio.run(() =>
		document
			.querySelector('#gvSpeaker input[data-spk="vb"]')
			.dispatchEvent(new Event("pointerup", { bubbles: true })),
	);
	await studio.until("!speaker.sliding");
	assert.equal((await saved()).length, 1);
});
/** Opens the dialog of new designs, chooses `unit` under Nagaoka's rules and presses for `type`. */
const startByRules = (type, unit) =>
	studio.run(
		([type, unit]) => {
			openNewDesign();
			const pick = document.querySelector('#spkNew [data-spk="start-unit"]');
			pick.value = unit;
			pick.dispatchEvent(new Event("change"));
			const told = document.querySelector(`#spkNew [data-spk="start-${type}"] .made`).textContent;
			document.querySelector(`#spkNew [data-spk="start-${type}"]`).click();
			return told;
		},
		[type, unit],
	);
it("one press makes a back-loaded horn from a unit, with its boards, as large as the button said", async () => {
	const told = await startByRules("backload", "FE166NV2");
	const { made, unit, boards, tooBig, sheet, bad } = await studio.run(() => ({
		made: measureText(speaker.result.cabinet.size.outer),
		unit: speaker.design.units[0].name,
		boards: cuttingPlan().pieces.map(({ name }) => boardName(name)),
		tooBig: cuttingPlan().tooBig,
		sheet: speaker.design.cab.sheet,
		bad: speaker.notes.filter(({ kind }) => kind === "bad"),
	}));
	assert.ok(told.endsWith(made), `${told} and ${made}`);
	assert.deepEqual([unit, sheet, tooBig, bad], ["FOSTEX FE166NV2", "1820x910", [], []]);
	for (const name of ["空気室の底板", "音道の仕切り 1", "音道の仕切り 2", "音道の底板"])
		assert.ok(boards.includes(name), name);
	assert.deepEqual(await saved(), []);
});
it("no start by the rules has a board too big or a wrong check, whatever the unit", async () => {
	const wrong = await studio.run(() => {
		const told = [];
		for (const { name } of nagaokaUnits())
			for (const type of Object.keys(NAGAOKA_STARTS)) {
				openDesign(null, `${type}/${name}`);
				if (cuttingPlan().tooBig.length) told.push([name, type, "too big"]);
				for (const { what, value, wanted, ok } of designChecks(speaker.result))
					if (!ok && !what.endsWith("の Qts")) told.push([name, type, what, value, wanted]);
			}
		return told;
	});
	assert.deepEqual(wrong, []);
});
it("the design sheet of a horn holds its ducts and boards, whose rules they are, and what to drive it with", async () => {
	await startByRules("backload", "FE126NV2");
	const report = await studio.run(() => speakerReport());
	for (const line of [
		/氏の設計図ではありません/,
		/音道 1: 長さ \d+ mm、高さ \d+ mm/,
		/音道の仕切り 2 {2}\d+ × \d+ mm {2}2 枚/,
		/スピーカーケーブル: CANARE 4S8、3 m。往復 0\.045 Ω/,
		/スピーカーケーブル: CANARE 4S8 × 3 m/,
		/平均 85 dB を 2\.0 m で聴くには/,
	])
		assert.match(report, line);
	assert.doesNotMatch(report, /ここには入っていません|undefined|NaN/);
});
it("another unit gives a back-loaded horn new measures", async () => {
	await startByRules("backload", "FE103NV2");
	const before = await studio.run(() => speaker.design.box.duct);
	await choose("FE206NV2");
	const [{ box }] = await saved();
	assert.equal(box.type, "backload");
	assert.ok(box.duct.s0 > before.s0 * 3 && box.duct.len > before.len, JSON.stringify(box.duct));
});
it("a cable too thin for its length is said, and a thicker one named", async () => {
	const told = () => studio.run(() => cableTexts(speaker.result).advice);
	await studio.run(() => showSpeakerStep("done"));
	assert.match(await told(), /^4S8 で足ります/);
	await studio.run(() => setDesign((design) => (design.net.cord = 25)));
	assert.match(await told(), /^この長さなら 4S12F を/);
	assert.match(await studio.run(() => $("spkStage").textContent), /この長さなら 4S12F を/);
});
it("the wiring of a matrix is shown only when asked for, with a word on bridged amplifiers", async () => {
	const stage = () => studio.run(() => $("spkStage").textContent);
	await studio.run(() => showSpeakerStep("done"));
	assert.doesNotMatch(await stage(), /マトリックスのつなぎ方/);
	await studio.run(() => setDesign((design) => (design.net.matrix = true)));
	assert.match(await stage(), /マトリックスのつなぎ方.*BTL/s);
});
it("opens every known cabinet without a fault, and says where it is from", async () => {
	const opened = await studio.run(() =>
		knownCabinetIds().map((id) => {
			openNewDesign();
			document.querySelector(`[data-spk="start-known-${id}"]`).click();
			showSpeakerStep("done");
			return {
				id,
				bad: speaker.notes.filter(({ kind }) => kind === "bad").map(({ text }) => text),
				page: document.querySelector("#gearspeaker, #speaker, body").textContent,
				source: KNOWN_CABINETS[id].source.replace(/^https:\/\/(www\.)?/, ""),
			};
		}),
	);
	assert.equal(opened.length, 20);
	for (const { id, bad, page, source } of opened) {
		assert.deepEqual(bad, [], id);
		assert.ok(page.includes(source), id);
	}
});
