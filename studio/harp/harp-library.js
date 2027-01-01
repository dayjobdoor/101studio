// The person's own sheet music: taken from files, addresses, pasted ABC and DAW clips, kept in the project as ABC text, and
// written out as MusicXML, ABC and pictures.

const SHEETS_MAX = 200;
const SHEET_TEXT_MAX = 60_000;

/** The score as ABC, and how many of its bars that holds: a long one ends early. */
function abcToKeep(score) {
	let bars = Math.min(score.bars.length, SHEET_BARS_MAX);
	for (;;) {
		const abc = writeAbc({ ...score, bars: score.bars.slice(0, bars) });
		if (abc.length <= SHEET_TEXT_MAX) return { abc, bars };
		bars = Math.floor(bars * Math.min(0.95, SHEET_TEXT_MAX / abc.length));
		if (!bars) throw new Error("楽譜が長すぎます");
	}
}

const ownSheets = () =>
	entriesOf("sheet:")
		.filter((sheet) => typeof sheet.abc === "string")
		.sort((x, y) => (y.added || 0) - (x.added || 0));

/** Keeps scores as the person's own, opens the first, and says what was left out: `leftOut` tunes before these already, and files. */
async function keepSheets(scores, from, leftOut = 0, unread = []) {
	const room = SHEETS_MAX - ownSheets().length;
	if (room <= 0) throw new Error("楽譜がいっぱいです。使わないものを削除してください");
	const changes = {};
	let first = null;
	const added = Date.now();
	const cut = [];
	scores.slice(0, room).forEach((score, i) => {
		const { abc, bars } = abcToKeep(score);
		if (bars < score.bars.length) cut.push([score.title || "名前のない楽譜", bars]);
		const id = createId();
		first ??= id;
		changes["sheet:" + id] = {
			name: score.title || "名前のない楽譜",
			by: score.by,
			from: String(from).slice(0, 300),
			added: added - i,
			abc,
		};
	});
	await commitOrFail(changes);
	$("hpGet").close();
	harpView.list = "mine";
	openHarpPiece("sheet:" + first);
	const taken = Object.keys(changes).length;
	const missing = leftOut + scores.length - taken;
	showToast(
		[
			taken > 1 ? `楽譜を ${taken}曲 取り込みました。` : `「${changes["sheet:" + first].name}」を取り込みました。`,
			missing ? `${missing}曲は取り込めませんでした。` : "",
			...unread.slice(0, 3).map((name) => `「${name}」は読めませんでした。`),
			unread.length > 3 ? `ほかに ${unread.length - 3} つのファイルも読めませんでした。` : "",
			...cut.map(([name, bars]) => `「${name}」は長いので、はじめの ${bars}小節だけです。`).slice(0, 3),
		].join(""),
		missing > 0 || cut.length > 0 || unread.length > 0,
	);
}

/** The melody among a MIDI file's tracks: high, seldom two notes at once, and there for most of the tune. */
function melodyTrack(tracks) {
	const rated = tracks
		.filter((track) => !track.notes.every((note) => note[4] === 9))
		.map((track) => {
			const { notes } = track;
			const pitch = notes.reduce((sum, note) => sum + note[2], 0) / notes.length;
			const together = notes.filter((note, i) => i && note[0] - notes[i - 1][0] < 0.2).length / notes.length;
			const named = /melod|vocal|lead|sing|flute|harmonica|メロ|歌/i.test(track.name) ? 25 : 0;
			return { track, rate: named + (pitch - 60) * 0.7 - together * 40 + Math.min(20, notes.length / 6) };
		});
	return rated.sort((x, y) => y.rate - x.rate)[0]?.track ?? null;
}

/** The meter and key a MIDI file says it is in; its header events are looked for by their fixed first bytes. */
function midiSigns(bytes) {
	const signs = {};
	for (let i = 0; i + 6 < bytes.length; i++) {
		if (bytes[i] !== 0xff) continue;
		if (!signs.meter && bytes[i + 1] === 0x58 && bytes[i + 2] === 4 && bytes[i + 4] <= 4)
			signs.meter = parseAbcMeter(`${bytes[i + 3]}/${2 ** bytes[i + 4]}`);
		if (!signs.key && bytes[i + 1] === 0x59 && bytes[i + 2] === 2 && bytes[i + 4] <= 1) {
			const fifths = (bytes[i + 3] << 24) >> 24;
			// Many programs write C major without knowing the key: that says nothing.
			if (fifths && Math.abs(fifths) <= 7) signs.key = { fifths, mode: bytes[i + 4] ? "minor" : "major" };
		}
	}
	return signs;
}

/** The scores in a file of any kind that is read; `name` stands in for a missing title, `counted` as for `readAbcText`. */
async function readSheetFile(bytes, name, counted) {
	const kind = sheetKind(bytes);
	const title = name.replace(/\.[a-z0-9]{1,9}$/i, "").slice(0, 120);
	const named = (score) => ({ ...score, title: score.title || title });
	if (kind === "midi") {
		const parsed = parseMidi(bytes);
		const track = melodyTrack(parsed.tracks);
		if (!track) throw new Error("メロディーの音符がありません");
		const { meter, key } = midiSigns(bytes);
		const played = track.notes.map(([at, len, midi]) => ({ at: at / 4, len: len / 4, midi }));
		return [
			named(
				scoreFromPlayed(played, {
					meter: meter ?? [4, 4],
					key,
					bpm: clamp(Math.round(parsed.bpm || 100), 30, 300),
				}),
			),
		];
	}
	if (kind === "mxl") return [named(parseMusicXml(await unzipMusicXml(bytes)))];
	if (kind === "xml") return [named(parseMusicXml(sheetText(bytes)))];
	if (kind === "abc") return readAbcText(sheetText(bytes), title, counted);
	throw new Error("ABC、MusicXML、MIDI のどれでもありません");
}

/** The tunes of an ABC text; one that cannot be read is passed over when others can, and added to `counted.leftOut`. */
function readAbcText(text, title = "", counted = { leftOut: 0 }) {
	const found = splitAbc(text);
	const tunes = found.length ? found : [text];
	const scores = [];
	let why = null;
	for (const tune of tunes.slice(0, 50))
		try {
			const score = parseAbc(tune);
			scores.push({ ...score, title: score.title || title });
		} catch (error) {
			why = error;
		}
	if (!scores.length) throw why ?? new Error("音符がありません");
	counted.leftOut += tunes.length - scores.length;
	return scores;
}

/** The notes of a DAW clip as they sound, in quarter notes from its start; null for a clip without notes. */
function clipMelody(clip) {
	const { src, len } = clip;
	const off = clip.off || 0;
	if (src?.t === "sing")
		return src.notes.map(({ at, len: length, midi }) => ({ at, len: length, midi: Math.round(midi) }));
	if (src?.t !== "notes") return null;
	const loop = (src.bars || 1) * 4;
	const notes = [];
	for (let round = Math.floor(off / loop); round * loop < off + len; round++)
		for (const [step, length, midi] of src.notes || []) {
			const at = round * loop + step / 4 - off;
			if (at >= -1e-6 && at < len) notes.push({ at: Math.max(0, at), len: Math.min(length / 4, len - at), midi });
		}
	return notes;
}

/** Why the Mac did not fetch a file, in the person's language. */
const SCORE_FETCH_WORDS = [
	[/answered 40[34]|answered 410/, "そのアドレスにファイルがないか、公開されていません"],
	[/answered/, "相手のサーバーがエラーを返しました"],
	[
		/no ABC/,
		"そのアドレスにあるのは、ABC、MusicXML、MIDI のファイルではありません。ファイルそのもののアドレスを入れてください",
	],
	[/larger than/, "ファイルが大きすぎます（5 MB まで）"],
	[/15 seconds|abort/, "相手のサーバーから返事がありません"],
	[
		/public internet|usual https|name or password|only https|not an address/,
		"このアドレスからは取り込めません。インターネットで公開されている https のアドレスを入れてください",
	],
	[/ENOTFOUND|ENODATA/, "そのアドレスが見つかりません。つづりを確かめてください"],
];

const tellSheets = (text, bad = false) => {
	$("hpGetS").textContent = text;
	$("hpGetS").classList.toggle("bad", bad);
};

/** Runs one way of taking a sheet in, and says in the dialog how it went. */
async function takeSheets(work, waiting = "") {
	tellSheets(waiting);
	for (const id of ["hpFileB", "hpClip", "hpUrlB", "hpAbcB"]) $(id).disabled = true;
	try {
		await work();
		tellSheets("");
	} catch (error) {
		tellSheets("取り込めませんでした。" + error.message, true);
	}
	allowSheetWays();
}

/** Lets the ways be pressed that there are now: a clip has to be chosen, and only the Mac can fetch. */
function allowSheetWays() {
	const clip = project["clip:" + daw.sel];
	const usable = !!clip && ["notes", "sing"].includes(clip.src?.t);
	$("hpClip").disabled = !usable;
	$("hpUrlB").disabled = !pi.desk;
	$("hpFileB").disabled = $("hpAbcB").disabled = false;
}

function openSheetDialog() {
	tellSheets("");
	allowSheetWays();
	$("hpGet").showModal();
}

$("hpAdd").onclick = openSheetDialog;
$("hpGetX").onclick = () => $("hpGet").close();
closeOutside($("hpGet"));
$("hpFileB").onclick = () => $("hpFile").click();
$("hpFile").onchange = (event) => {
	const files = [...event.target.files];
	event.target.value = "";
	if (files.length) takeSheets(() => takeSheetFiles(files));
};

/** Takes the sheets out of files; one that can't be read keeps none of the others away. */
async function takeSheetFiles(files) {
	const scores = [];
	const unread = [];
	let from = "";
	let why = null;
	const taken = files.slice(0, 30);
	const counted = { leftOut: files.length - taken.length };
	for (const file of taken)
		try {
			if (file.size > 5_000_000) throw new Error(`「${file.name}」は大きすぎます（5 MB まで）`);
			scores.push(...(await readSheetFile(new Uint8Array(await file.arrayBuffer()), file.name, counted)));
			from ||= file.name;
		} catch (error) {
			unread.push(file.name);
			why ??= error;
		}
	if (!scores.length) throw why;
	await keepSheets(scores, from, counted.leftOut, unread);
}

$("hpAbcB").onclick = () =>
	takeSheets(async () => {
		const text = $("hpAbc").value.trim();
		if (!text) throw new Error("ABC の文字を貼り付けてください");
		const counted = { leftOut: 0 };
		await keepSheets(readAbcText(text, "", counted), "ABC", counted.leftOut);
		$("hpAbc").value = "";
	});

$("hpUrlB").onclick = () =>
	takeSheets(async () => {
		const address = $("hpUrl").value.trim();
		if (!address) throw new Error("アドレスを入れてください");
		if (!/^https:\/\//i.test(address)) throw new Error("https:// で始まるアドレスを入れてください");
		if (/^https:\/\/([^/]*\.)?thesession\.org\b/i.test(address))
			throw new Error("The Session の規約は、AI と組み合わせたアプリでの利用を認めていないため、取り込めません");
		const { name, base64 } = await callMac("scoreFetch", { address }).catch((error) => {
			throw new Error(SCORE_FETCH_WORDS.find(([said]) => said.test(error.message))?.[1] ?? error.message);
		});
		const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
		const counted = { leftOut: 0 };
		await keepSheets(await readSheetFile(bytes, name, counted), address, counted.leftOut);
		$("hpUrl").value = "";
	}, "取り込んでいます…");
$("hpUrl").onkeydown = (event) => {
	if (event.key === "Enter" && !isConverting(event)) $("hpUrlB").click();
};

$("hpClip").onclick = () =>
	takeSheets(async () => {
		const clip = project["clip:" + daw.sel];
		const melody = clip && clipMelody(clip);
		if (!melody?.length) throw new Error("DTM で、音符のあるクリップをえらんでください");
		const score = scoreFromPlayed(melody, { bpm: clamp(Math.round(projectBpm()), 30, 300), title: clip.name || "" });
		await keepSheets([score], "DTM");
	});

$("vs-harp").addEventListener("drop", (event) => {
	const files = [...event.dataTransfer.files].filter((file) => /\.(abc|txt|musicxml|xml|mxl|midi?)$/i.test(file.name));
	if (!files.length) return;
	event.preventDefault();
	event.stopPropagation();
	openSheetDialog();
	takeSheets(() => takeSheetFiles(files));
});

/** The texts under the notes for a file: with plain signs, which every program can show. */
const exportedTabs = () =>
	Object.fromEntries(
		Object.entries(harpView.fingers).map(([id, finger]) => [id, finger ? tabOf(finger).replace("−", "-") : "×"]),
	);

const printedSheet = () => {
	const { kind, key } = harpSettings();
	return drawStaff(harpView.score, {
		width: 794,
		tabs: harpView.tabs,
		names: harpView.names,
		print: true,
		head: `${HARP_NAMES[kind]} ${key}`,
	});
};

async function sheetPicture() {
	const { svg, width, height } = printedSheet();
	const image = el("img");
	// Long sheets are drawn smaller: a canvas has a limit.
	const scale = Math.min(3, 12_000 / height);
	const canvas = el("canvas", { width: Math.round(width * scale), height: Math.round(height * scale) });
	image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
	await image.decode();
	canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
	const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
	if (!blob) throw new Error("画像にできませんでした");
	return blob;
}

const SHEET_FILES = {
	musicxml: () =>
		new Blob([writeMusicXml(harpView.score, exportedTabs())], { type: "application/vnd.recordare.musicxml+xml" }),
	abc: () => new Blob([writeAbc(harpView.score, exportedTabs())], { type: "text/plain" }),
	svg: () => new Blob([printedSheet().svg], { type: "image/svg+xml" }),
	png: sheetPicture,
};

async function saveSheet(kind) {
	try {
		if (!pi.save) throw new Error("Pi のプラグイン版だけで使えます");
		const name = (harpView.score.title || "楽譜").replace(/[\\/:*?"<>|]/g, " ").slice(0, 80);
		await pi.save(`${name}.${kind}`, await SHEET_FILES[kind]());
		showToast("楽譜を保存しました。");
	} catch (error) {
		showToast("保存できませんでした。" + error.message, true);
	}
}

/** Puts the melody, as it is played with its repeats, on a DAW track. */
function placeSheetInDaw() {
	const { notes, len } = playedScore(harpView.score);
	const beats = Math.max(4, Math.ceil(len / TICKS / 4) * 4);
	addClip(
		{
			t: "notes",
			sound: "lead",
			bars: beats / 4,
			notes: notes.map((note) => [
				+((note.at / TICKS) * 4).toFixed(3),
				+((note.len / TICKS) * 4).toFixed(3),
				note.midi,
				100,
			]),
		},
		beats,
		(harpView.score.title || "ハーモニカ").slice(0, 40),
	);
	showToast("DTM に、メロディーのクリップを置きました。");
}
