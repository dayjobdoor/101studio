// Makes a melody clip sing: a new clip beside it with one syllable a note, to be edited in the vocal editor.

function toMorae(kana) {
	const out = [];
	for (const char of toKatakana(kana).replace(/[^ァ-ヴー]/g, "")) {
		if (/[ァィゥェォャュョヮ]/.test(char) && out.length && !/[ーッ]/.test(out.at(-1))) out[out.length - 1] += char;
		else out.push(char);
	}
	return out.map((mora) => mora.replace(/[ァ-ヶ]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 96)));
}

/** The melody of a clip, in beats from its start: of notes that start together the highest. */
function melodyOfClip(clip) {
	const melody = [];
	for (const { at, len, midi } of clipMelody(clip).toSorted((x, y) => x.at - y.at)) {
		if (at >= clip.len - 0.05) continue;
		const note = { at: +at.toFixed(4), len: +len.toFixed(4), midi };
		const last = melody.at(-1);
		if (!last || Math.abs(last.at - at) >= 0.02) melody.push(note);
		else if (midi > last.midi) melody[melody.length - 1] = note;
	}
	return melody;
}

// Lays syllables on notes from `first` on. A small っ shortens the syllable before it, and what is left over is answered.
function layMorae(notes, first, morae) {
	const out = [...notes];
	let i = first - 1;
	let used = 0;
	for (const mora of morae) {
		if (mora === "っ" && i >= first) {
			out[i] = { ...out[i], word: out[i].word + mora };
			used++;
			continue;
		}
		if (i + 1 >= out.length) break;
		i++;
		used++;
		out[i] = { ...out[i], word: mora };
	}
	return { notes: out, last: i, left: morae.length - used };
}

async function moraeOfText(text) {
	const lines = text.split("\n").map(stripMarks).filter(Boolean);
	await readLyricLines(lines).catch(() => {});
	return lines.flatMap((line) => toMorae(readingOf(line)));
}

const lyricToSing = () => playingLyric() ?? lyrics()[0];

/** Puts a singing copy of a melody clip on a new track. Answers its id. */
async function createSungClip(id) {
	const clip = project["clip:" + id];
	const melody = clip?.src.t === "notes" ? melodyOfClip(clip) : [];
	if (!melody.length) {
		showToast("先に、ピアノロールで音符を置いてください。", true);
		return null;
	}
	const lyric = lyricToSing();
	// A composed tune knows which lines it was made for.
	const words = clip.lines?.join("\n") ?? lyric?.body;
	const morae = words ? await moraeOfText(words) : [];
	// The Mac's voice is a woman's: a bass line is sung an octave up.
	const highest = Math.max(...melody.map((note) => note.midi));
	const lift = highest < 55 ? 12 * Math.ceil((55 - highest) / 12) : 0;
	const { notes, left } = layMorae(
		melody.map((note) => ({ ...note, midi: note.midi + lift, word: morae.length ? "ー" : "ら" })),
		0,
		morae,
	);
	const trackId = createId();
	const clipId = createId();
	await commit({
		["trk:" + trackId]: {
			name: "仮歌",
			ord: (project["trk:" + clip.trk].ord ?? 0) + 0.5,
			vol: 0.8,
			pan: 0,
			color: TRACK_COLORS[6],
			hp: 120,
			rs: 0.16,
			es: 0.08,
		},
		["clip:" + clipId]: {
			trk: trackId,
			at: clip.at,
			len: clip.len,
			off: 0,
			name: "仮歌",
			src: { t: "sing", len: clip.len, notes },
			fo: 0.1,
		},
	});
	if (left > 0) showToast(`歌詞が ${left} 音余りました。音符を足すか、歌詞を直してください。`);
	return clipId;
}

$("rSing").onclick = () => openVocalEditor();
