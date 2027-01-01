// MusicXML, plain or zipped (.mxl): reads the melody of the first part that has notes, and writes a score back.

/** A small reader for XML: `{name, attrs, kids, text}`. Comments, declarations and what lies outside elements are skipped. */
function readXml(source) {
	const names = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
	const plain = (text) =>
		text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w+));/gi, (whole, decimal, hex, name) => {
			const code = decimal ? +decimal : hex ? Number.parseInt(hex, 16) : 0;
			return code ? (code <= 0x10ffff ? String.fromCodePoint(code) : "") : (names[name] ?? whole);
		});
	const root = { name: "", attrs: {}, kids: [], text: "" };
	const open = [root];
	const TOKEN =
		/<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][^>]*(?:\[[\s\S]*?\]\s*)?>|<(\/?)([\w:.-]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
	for (const [, data, closing, name, attributes, alone, text] of source.matchAll(TOKEN)) {
		const here = open.at(-1);
		if (text !== undefined || data !== undefined) here.text += data ?? plain(text);
		else if (closing) {
			if (open.length > 1 && here.name === name) open.pop();
		} else if (name) {
			const node = { name, attrs: {}, kids: [], text: "" };
			for (const [, key, double, single] of attributes.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))
				node.attrs[key] = plain(double ?? single);
			here.kids.push(node);
			if (!alone && open.length < 60) open.push(node);
		}
	}
	return root;
}

const xmlKid = (node, ...path) => path.reduce((at, name) => at?.kids.find((kid) => kid.name === name), node);
const xmlWords = (node, ...path) => xmlKid(node, ...path)?.text.trim() ?? "";

function parseMusicXml(source) {
	const root = readXml(source);
	const sheet = xmlKid(root, "score-partwise");
	if (!sheet)
		throw new Error(
			xmlKid(root, "score-timewise")
				? "この種類の MusicXML（timewise）には対応していません"
				: "MusicXML ではありません",
		);
	const parts = sheet.kids.filter((kid) => kid.name === "part");
	const sounds = (part) =>
		part.kids.reduce(
			(sum, bar) => sum + bar.kids.filter((kid) => kid.name === "note" && xmlKid(kid, "pitch")).length,
			0,
		);
	const part = parts.find((one) => sounds(one) > 0);
	if (!part) throw new Error("音符がありません");
	const score = emptyScore({
		title: (xmlWords(sheet, "work", "work-title") || xmlWords(sheet, "movement-title")).slice(0, 200),
		by: xmlWords(sheet, "identification", "creator").slice(0, 200),
	});
	let divisions = 1;
	let started = false;
	let endings = null;
	let { fifths, meter } = score;
	for (const measure of part.kids.filter((kid) => kid.name === "measure").slice(0, SHEET_BARS_MAX + 1)) {
		const bar = { len: 0, notes: [] };
		const heard = [];
		let at = 0;
		let onset = 0;
		let longest = 0;
		for (const kid of measure.kids) {
			if (kid.name === "attributes") {
				divisions = clamp(+xmlWords(kid, "divisions") || divisions, 1, 100_000);
				const sign = xmlWords(kid, "key", "fifths");
				if (sign) {
					const next = clamp(Math.round(+sign) || 0, -7, 7);
					const mode = xmlWords(kid, "key", "mode");
					if (!started)
						Object.assign(score, { fifths: next, mode: MODE_FIFTHS[mode] === undefined ? "major" : mode });
					else if (next !== fifths) bar.fifths = next;
					fifths = next;
				}
				const time = parseAbcMeter(`${xmlWords(kid, "time", "beats")}/${xmlWords(kid, "time", "beat-type")}`);
				if (time) {
					if (!started) score.meter = time;
					else if (time.join() !== meter.join()) bar.meter = time;
					meter = time;
				}
			} else if (kid.name === "backup") at = Math.max(0, at - (+xmlWords(kid, "duration") || 0));
			else if (kid.name === "forward") at += +xmlWords(kid, "duration") || 0;
			else if (kid.name === "direction" || kid.name === "sound") {
				const tempo = +(kid.name === "sound" ? kid : xmlKid(kid, "sound"))?.attrs.tempo;
				if (tempo > 0 && !started) score.bpm = clamp(Math.round(tempo), 20, 300);
			} else if (kid.name === "barline") {
				const repeat = xmlKid(kid, "repeat");
				if (repeat?.attrs.direction === "forward") bar.open = true;
				if (repeat?.attrs.direction === "backward") bar.close = clamp(+repeat.attrs.times || 2, 2, 9);
				const ending = xmlKid(kid, "ending");
				if (ending?.attrs.type === "start") endings = (ending.attrs.number ?? "1").match(/\d/g)?.map(Number) ?? [1];
				if (endings) bar.ending = endings;
				if (ending && ending.attrs.type !== "start") endings = null;
				if (/light-light/.test(xmlWords(kid, "bar-style"))) bar.double = true;
			} else if (kid.name === "note" && !xmlKid(kid, "grace")) {
				const duration = +xmlWords(kid, "duration") || 0;
				if (!xmlKid(kid, "chord")) {
					onset = at;
					at += duration;
				}
				longest = Math.max(longest, at);
				const pitch = xmlKid(kid, "pitch");
				const step = LETTERS.indexOf(xmlWords(pitch, "step") || "?");
				const three = xmlKid(kid, "time-modification");
				const note = {
					from: onset,
					to: onset + duration,
					at: Math.round((onset * TICKS) / divisions),
					len: Math.round((duration * TICKS) / divisions),
					midi: null,
				};
				if (three) note.tup = [+xmlWords(three, "actual-notes") || 3, +xmlWords(three, "normal-notes") || 2];
				if (pitch && step >= 0) {
					const alter = clamp(Math.round(+xmlWords(pitch, "alter")) || 0, -2, 2);
					note.midi = clamp((+xmlWords(pitch, "octave") + 1) * 12 + LETTER_PITCH[step] + alter, 0, 127);
					Object.assign(note, { step, alter });
					if (kid.kids.some((one) => one.name === "tie" && one.attrs.type === "start")) note.tie = true;
				}
				note.voice = xmlWords(kid, "voice") || "1";
				if (note.len > 0) heard.push(note);
			}
		}
		if (endings) bar.ending = endings;
		bar.len = Math.round((longest * TICKS) / divisions);
		// The voice that begins the bar is the melody; of notes struck together, the highest.
		const voice = heard.find((note) => note.midi != null)?.voice ?? heard[0]?.voice;
		let last = { from: null, to: 0 };
		for (const { voice: own, from, to, ...note } of heard) {
			if (own !== voice) continue;
			const before = bar.notes.at(-1);
			if (last.from === from) {
				if ((note.midi ?? -1) > (before.midi ?? -1)) {
					bar.notes[bar.notes.length - 1] = { ...note, at: before.at };
					last = { from, to };
				}
				continue;
			}
			// In the file's own units: rounded to ticks, the notes of a septuplet lie one apart.
			const free = from - last.to;
			const end = before ? before.at + before.len : 0;
			const rest = Math.round((Math.max(0, free) * TICKS) / divisions);
			checkNoteLength(Math.max(note.len, rest));
			if (rest) bar.notes.push({ at: end, len: rest, midi: null });
			if (free >= 0) note.at = end + rest;
			bar.notes.push(note);
			last = { from, to };
		}
		if (!bar.notes.length && bar.len) bar.notes.push({ at: 0, len: bar.len, midi: null });
		started = true;
		if (bar.notes.length) score.bars.push(bar);
	}
	return score;
}

/** How a length is written: `{type, dots}` with type as a power of two under a whole note; null when it takes a tie. */
function writtenValue(ticks) {
	for (let power = 0; power <= 7; power++) {
		const plain = (TICKS * 4) / 2 ** power;
		for (const [dots, by] of [
			[0, 1],
			[1, 1.5],
			[2, 1.75],
		])
			if (Math.abs(ticks - plain * by) < 1.5) return { type: power, dots };
	}
	return null;
}

const XML_TYPES = ["whole", "half", "quarter", "eighth", "16th", "32nd", "64th", "128th"];
const xmlText = (text) =>
	String(text).replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]);

/** The score as MusicXML; `tabs`, by note id, stand under the notes as words. */
function writeMusicXml(score, tabs = null) {
	const lines = [
		'<?xml version="1.0" encoding="UTF-8"?>',
		'<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">',
		'<score-partwise version="4.0">',
		`<work><work-title>${xmlText(score.title)}</work-title></work>`,
		`<identification>${score.by ? `<creator type="composer">${xmlText(score.by)}</creator>` : ""}<encoding><software>101 Studio</software></encoding></identification>`,
		'<part-list><score-part id="P1"><part-name>Harmonica</part-name></score-part></part-list>',
		'<part id="P1">',
	];
	const mode = score.mode;
	const keyXml = (fifths) => `<key><fifths>${fifths}</fifths><mode>${mode}</mode></key>`;
	const timeXml = ([beats, unit]) => `<time><beats>${beats}</beats><beat-type>${unit}</beat-type></time>`;
	let tied = null;
	score.bars.forEach((bar, i) => {
		const before = score.bars[i - 1];
		const after = score.bars[i + 1];
		const short = i === 0 && bar.len < barTicks(score.meter);
		lines.push(`<measure number="${i + 1}"${short ? ' implicit="yes"' : ""}>`);
		const starts = bar.ending && (before?.ending?.join() !== bar.ending.join() || before?.close);
		if (bar.open || starts)
			lines.push(
				`<barline location="left">${bar.open ? "<bar-style>heavy-light</bar-style>" : ""}${starts ? `<ending number="${bar.ending.join(",")}" type="start"/>` : ""}${bar.open ? '<repeat direction="forward"/>' : ""}</barline>`,
			);
		if (i === 0)
			lines.push(
				`<attributes><divisions>${TICKS}</divisions>${keyXml(score.fifths)}${timeXml(score.meter)}<clef><sign>G</sign><line>2</line></clef></attributes>`,
				`<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${Math.round(score.bpm)}</per-minute></metronome></direction-type><sound tempo="${Math.round(score.bpm)}"/></direction>`,
			);
		else if (bar.fifths != null || bar.meter)
			lines.push(
				`<attributes>${bar.fifths != null ? keyXml(bar.fifths) : ""}${bar.meter ? timeXml(bar.meter) : ""}</attributes>`,
			);
		bar.notes.forEach((note, k) => {
			const written = note.tup ? (note.len * note.tup[0]) / note.tup[1] : note.len;
			const value = writtenValue(written);
			const isTied = tied === note.midi && note.midi != null;
			const tab = tabs?.[`${i}:${k}`];
			const sound =
				note.midi == null
					? "<rest/>"
					: `<pitch><step>${LETTERS[note.step]}</step>${note.alter ? `<alter>${note.alter}</alter>` : ""}<octave>${writtenOctave(note.midi, note.step, note.alter)}</octave></pitch>`;
			lines.push(
				`<note>${sound}<duration>${note.len}</duration>${isTied ? '<tie type="stop"/>' : ""}${note.tie ? '<tie type="start"/>' : ""}<voice>1</voice>${value ? `<type>${XML_TYPES[value.type]}</type>${"<dot/>".repeat(value.dots)}` : ""}${note.tup ? `<time-modification><actual-notes>${note.tup[0]}</actual-notes><normal-notes>${note.tup[1]}</normal-notes></time-modification>` : ""}${isTied || note.tie ? `<notations>${isTied ? '<tied type="stop"/>' : ""}${note.tie ? '<tied type="start"/>' : ""}</notations>` : ""}${tab ? `<lyric number="1"><syllabic>single</syllabic><text>${xmlText(tab)}</text></lyric>` : ""}</note>`,
			);
			tied = note.tie ? note.midi : null;
		});
		const ends = bar.ending && (after?.ending?.join() !== bar.ending.join() || bar.close);
		if (bar.close || bar.double || ends || !after)
			lines.push(
				`<barline location="right"><bar-style>${bar.double && !bar.close && after ? "light-light" : bar.close || !after ? "light-heavy" : "regular"}</bar-style>${ends ? `<ending number="${bar.ending.join(",")}" type="${bar.close ? "stop" : "discontinue"}"/>` : ""}${bar.close ? `<repeat direction="backward"${bar.close > 2 ? ` times="${bar.close}"` : ""}/>` : ""}</barline>`,
			);
		lines.push("</measure>");
	});
	lines.push("</part>", "</score-partwise>", "");
	return lines.join("\n");
}

const UNZIPPED_MAX = 20_000_000;

/** The score file within a zipped MusicXML, as text. */
async function unzipMusicXml(bytes) {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	let end = bytes.length - 22;
	while (end >= Math.max(0, bytes.length - 65_600) && view.getUint32(end, true) !== 0x06054b50) end--;
	if (end < 0 || end < bytes.length - 65_600) throw new Error("圧縮された MusicXML（.mxl）として読めません");
	const files = new Map();
	let at = view.getUint32(end + 16, true);
	for (let i = view.getUint16(end + 10, true); i > 0 && at + 46 <= bytes.length; i--) {
		if (view.getUint32(at, true) !== 0x02014b50) break;
		const nameSize = view.getUint16(at + 28, true);
		const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameSize));
		files.set(name, {
			packed: view.getUint16(at + 10, true),
			size: view.getUint32(at + 20, true),
			at: view.getUint32(at + 42, true),
		});
		at += 46 + nameSize + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
	}
	const read = async (name) => {
		const file = files.get(name);
		if (!file || file.at + 30 > bytes.length) return null;
		const from = file.at + 30 + view.getUint16(file.at + 26, true) + view.getUint16(file.at + 28, true);
		const data = bytes.subarray(from, from + file.size);
		if (file.packed === 0) return new TextDecoder().decode(data);
		if (file.packed !== 8) throw new Error("圧縮された MusicXML（.mxl）として読めません");
		const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
		const decoder = new TextDecoder();
		let text = "";
		let size = 0;
		for (;;) {
			const { done, value } = await reader.read();
			if (done) return text + decoder.decode();
			size += value.length;
			if (size > UNZIPPED_MAX) {
				await reader.cancel();
				throw new Error("ファイルが大きすぎます");
			}
			text += decoder.decode(value, { stream: true });
		}
	};
	const container = await read("META-INF/container.xml");
	const named = container && xmlKid(readXml(container), "container", "rootfiles", "rootfile")?.attrs["full-path"];
	const text = await read(
		named || [...files.keys()].find((name) => /\.(musicxml|xml)$/i.test(name) && !name.startsWith("META-INF")),
	);
	if (text == null) throw new Error("圧縮された MusicXML（.mxl）として読めません");
	return text;
}

/** What a file of notes is, by its first bytes: "midi", "mxl", "xml", "abc" or null. */
function sheetKind(bytes) {
	const head = String.fromCharCode(...bytes.subarray(0, 4));
	if (head === "MThd") return "midi";
	if (head === "PK\x03\x04") return "mxl";
	const text = sheetText(bytes.subarray(0, 60_000));
	if (/<score-(partwise|timewise)/.test(text)) return "xml";
	return looksLikeAbc(text) && !/^\s*</.test(text) ? "abc" : null;
}

/** A text file's text, in UTF-8 or UTF-16 as its first bytes say, else Latin-1 as older ABC files have it. */
function sheetText(bytes) {
	if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
	if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
	const text = new TextDecoder().decode(bytes);
	return text.includes("\ufffd") && !/^<\?xml/.test(text) ? new TextDecoder("latin1").decode(bytes) : text;
}
