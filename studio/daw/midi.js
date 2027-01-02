// Reads and writes MIDI files.

function exportMidi() {
	const microsPerBeat = Math.round(6e7 / projectBpm());
	const ticksPerBeat = 480;
	const str = (text) => [...new TextEncoder().encode(text)];
	const variableLength = (n) => {
		const groups = [n & 127];
		while ((n >>= 7)) groups.unshift((n & 127) | 128);
		return groups;
	};
	const chunkBytes = (id, bytes) => [
		...str(id),
		(bytes.length >>> 24) & 255,
		(bytes.length >>> 16) & 255,
		(bytes.length >>> 8) & 255,
		bytes.length & 255,
		...bytes,
	];
	const title = str(songTitle());
	const midiTracks = [
		[
			// The first track's name is the song's.
			...(title.length ? [0, 255, 3, ...variableLength(title.length), ...title] : []),
			0,
			255,
			81,
			3,
			(microsPerBeat >> 16) & 255,
			(microsPerBeat >> 8) & 255,
			microsPerBeat & 255,
			0,
			255,
			88,
			4,
			4,
			2,
			24,
			8,
			0,
			255,
			47,
			0,
		],
	];
	for (const track of tracks()) {
		const events = [];
		for (const clip of clips().filter((clip) => clip.trk === track.id)) {
			const put = (beat, length, midi, vel, channel) => {
				if (beat < clip.at - 1e-6 || beat >= clip.at + clip.len - 1e-6) return;
				const endBeat = Math.min(beat + length, clip.at + clip.len);
				events.push(
					[Math.round(beat * ticksPerBeat), 1, channel, midi, vel],
					[Math.max(Math.round(beat * ticksPerBeat) + 1, Math.round(endBeat * ticksPerBeat)), 0, channel, midi, 0],
				);
			};
			if (clip.src.t === "notes") {
				const loopBeats = (clip.src.bars || 1) * 4;
				for (
					let repeat = Math.floor((clip.off || 0) / loopBeats);
					repeat * loopBeats < (clip.off || 0) + clip.len;
					repeat++
				)
					for (const [step, length, midi, vel = 100] of clip.src.notes || [])
						put(
							clip.at - (clip.off || 0) + repeat * loopBeats + step / 4,
							length / 4,
							midi,
							clamp(Math.round(vel), 1, 127),
							0,
						);
			} else if (clip.src.t === "seq") {
				const loopBeats = (clip.src.bars || 1) * 4;
				const stepCount = loopBeats * 4;
				const GENERAL_MIDI = {
					kick: 36,
					snare: 38,
					clap: 39,
					hat: 42,
					open: 46,
					rim: 37,
					cow: 56,
					shaker: 70,
					tomL: 45,
					tomH: 50,
					sub: 35,
				};
				// As the pattern sounds in a clip (project/sources.js): no muted pad, every other step late by the swing, a
				// doubled step as so many notes, and a step of chance only where it plays.
				for (
					let repeat = Math.floor((clip.off || 0) / loopBeats);
					repeat * loopBeats < (clip.off || 0) + clip.len;
					repeat++
				)
					for (const i in clip.src.steps) {
						if (clip.src.pads[i]?.mute) continue;
						[...clip.src.steps[i]].slice(0, stepCount).forEach((mark, order) => {
							if (!STEP_FORCE[mark] || (mark === "?" && !stepPlays(+i, stepCount + order))) return;
							const late = feltHit(clip.src.feel, +i, order)[0] + (order % 2 ? (clip.src.swing || 0) / 100 : 0);
							const repeats = STEP_REPEATS[mark] || 1;
							for (let q = 0; q < repeats; q++)
								put(
									clip.at - (clip.off || 0) + repeat * loopBeats + (order + late + q / repeats) / 4,
									0.2 / repeats,
									GENERAL_MIDI[clip.src.pads[i]?.src?.k] ?? 48 + +i,
									clamp(Math.round(90 * STEP_FORCE[mark] * (q ? 0.72 : 1)), 1, 127),
									9,
								);
						});
					}
			}
		}
		if (!events.length) continue;
		events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
		const nameBytes = str(track.name.slice(0, 60));
		const bytes = [0, 255, 3, ...variableLength(nameBytes.length), ...nameBytes];
		let at = 0;
		for (const [tick, on, channel, midi, vel] of events) {
			bytes.push(...variableLength(tick - at), (on ? 144 : 128) | channel, midi, vel);
			at = tick;
		}
		bytes.push(0, 255, 47, 0);
		midiTracks.push(bytes);
	}
	if (midiTracks.length < 2) throw new Error("音符のあるクリップがありません");
	return new Uint8Array([
		...chunkBytes("MThd", [0, 1, 0, midiTracks.length, ticksPerBeat >> 8, ticksPerBeat & 255]),
		...midiTracks.flatMap((trackBytes) => chunkBytes("MTrk", trackBytes)),
	]);
}

/** A text of a MIDI file, which names no encoding: UTF-8 where it is that, else Shift_JIS, as Japanese programs wrote it. */
function midiText(bytes) {
	try {
		return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
	} catch {
		return new TextDecoder("shift_jis").decode(bytes);
	}
}

function parseMidi(bytes) {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	if (bytes.length < 14 || view.getUint32(0) !== 0x4d546864) throw new Error("MIDI ファイルではありません");
	const ticksPerBeat = view.getUint16(12);
	if (ticksPerBeat & 0x8000 || !ticksPerBeat) throw new Error("この時間の書き方には対応していません");
	let position = 8 + view.getUint32(4);
	let bpm = null;
	const out = [];
	while (position + 8 <= bytes.length) {
		const id = view.getUint32(position);
		const end = Math.min(bytes.length, position + 8 + view.getUint32(position + 4));
		position += 8;
		if (id === 0x4d54726b) {
			let ticks = 0;
			let run = 0;
			let name = "";
			const on = new Map();
			const notes = [];
			const finish = (key) => {
				const started = on.get(key);
				if (!started) return;
				on.delete(key);
				notes.push([
					+((started[0] / ticksPerBeat) * 4).toFixed(3),
					+Math.max(0.05, ((ticks - started[0]) / ticksPerBeat) * 4).toFixed(3),
					key & 127,
					started[1],
					key >> 7,
				]);
			};
			const readVariableLength = () => {
				let number = 0;
				// Four bytes at the most, as the standard has it: a broken file must not turn the number negative.
				for (let i = 0; i < 4 && position < end; i++) {
					const byte = bytes[position++];
					number = (number << 7) | (byte & 127);
					if (!(byte & 128)) break;
				}
				return number;
			};
			while (position < end) {
				ticks += readVariableLength();
				let status = bytes[position];
				if (status & 128) position++;
				else status = run;
				if (status < 240) run = status;
				if (status === 255) {
					const metaKind = bytes[position++];
					const size = readVariableLength();
					if (metaKind === 81 && bpm == null)
						bpm = 6e7 / ((bytes[position] << 16) | (bytes[position + 1] << 8) | bytes[position + 2]);
					if (metaKind === 3 && !name) name = midiText(bytes.subarray(position, position + size)).slice(0, 40);
					position += size;
				} else if (status === 240 || status === 247) {
					// Read first: `position +=` would add to where it stood before the reading.
					const size = readVariableLength();
					position += size;
				} else {
					const command = status >> 4;
					const midiChannel = status & 15;
					const firstData = bytes[position++] & 127;
					const secondData = command === 12 || command === 13 ? 0 : bytes[position++] & 127;
					const key = midiChannel * 128 + firstData;
					// A note struck again ends the one that still sounds.
					if (command === 8 || command === 9) finish(key);
					if (command === 9 && secondData) on.set(key, [ticks, secondData]);
				}
			}
			// What nothing ended lasts to the end of the track.
			for (const key of [...on.keys()]) finish(key);
			notes.sort((x, y) => x[0] - y[0] || x[2] - y[2]);
			// Many files have every instrument in one track, each on a channel of its own.
			for (const channel of new Set(notes.map((note) => note[4])))
				out.push({ name, notes: notes.filter((note) => note[4] === channel) });
		}
		position = end;
	}
	return { bpm, tracks: out };
}

/** How late every second step of a drum pattern comes, in percent of a step, as the sampler's swing counts it. */
function swingOf(notes) {
	const late = notes
		.map(([start]) => mod(start, 2) - 1)
		.filter((by) => by > -0.2 && by < 0.7)
		.sort((a, b) => a - b);
	// The lower middle one: a doubled step brings as many notes half a step later, which are no swing.
	return clamp(Math.round((late[(late.length - 1) >> 1] ?? 0) * 100), 0, 60);
}

async function placeMidi(file) {
	const parsed = parseMidi(new Uint8Array(await file.arrayBuffer()));
	if (!parsed.tracks.length) throw new Error("音符がありません");
	const empty = !clips().length;
	const changes = {};
	const PAD_BY_NOTE = {
		35: 0,
		36: 0,
		38: 1,
		40: 1,
		39: 2,
		42: 3,
		44: 3,
		46: 4,
		37: 5,
		56: 6,
		70: 7,
		45: 8,
		41: 8,
		43: 8,
		47: 9,
		48: 9,
		50: 9,
	};
	if (empty && parsed.bpm) changes.bpm = clamp(+parsed.bpm.toFixed(2), 60, 200);
	let ord = (tracks().at(-1)?.ord ?? -1) + 1;
	let trackCount = tracks().length;
	let first = null;
	for (const midiTrack of parsed.tracks.slice(0, 24)) {
		const drum = midiTrack.notes.every((x) => x[4] === 9);
		const bars = Math.max(1, Math.ceil(Math.max(...midiTrack.notes.map((x) => x[0] + x[1])) / 16 - 1e-6));
		const id = createId();
		const clipId = createId();
		const avg = midiTrack.notes.reduce((a, x) => a + x[2], 0) / midiTrack.notes.length;
		first ??= clipId;
		changes["trk:" + id] = {
			name: midiTrack.name || (drum ? "ドラム" : "MIDI " + (trackCount + 1)),
			ord: ord++,
			vol: 0.7,
			pan: 0,
			color: TRACK_COLORS[trackCount++ % TRACK_COLORS.length],
		};
		if (drum) {
			const stepCount = Math.min(bars, 64) * 16;
			const pads = {};
			const steps = {};
			const swing = swingOf(midiTrack.notes);
			// Of two notes on one step the louder one stays: it is written last.
			for (const [start, , midi, velocity] of midiTrack.notes.toSorted((a, b) => a[3] - b[3])) {
				const i = PAD_BY_NOTE[midi] ?? 7;
				const stepIndex = Math.min(stepCount - 1, Math.floor(nearestGridLine(start, 1, swing) + 1e-6));
				pads[i] ??= deepCopy(padAt(i));
				steps[i] ??= ".".repeat(stepCount);
				steps[i] =
					steps[i].slice(0, stepIndex) +
					(velocity > 112 ? "X" : velocity < 64 ? "o" : "x") +
					steps[i].slice(stepIndex + 1);
			}
			changes["clip:" + clipId] = {
				trk: id,
				at: 0,
				len: stepCount / 4,
				off: 0,
				name: "ドラム",
				src: { t: "seq", bars: stepCount / 16, swing, pads, steps },
			};
		} else
			changes["clip:" + clipId] = {
				trk: id,
				at: 0,
				len: bars * 4,
				off: 0,
				name: midiTrack.name || "MIDI",
				src: {
					t: "notes",
					sound: avg < 50 ? "bass" : "lead",
					bars,
					notes: midiTrack.notes.map((x) => x.slice(0, 4)).slice(0, 6000),
				},
			};
	}
	daw.sel = first;
	await commit(changes);
	showToast(`MIDI から ${parsed.tracks.length} トラックを置きました。`);
}

$("dMidO").onclick = async () => {
	try {
		await pi.save(`${songFileName()}.mid`, new Blob([exportMidi()], { type: "audio/midi" }));
		showToast("MIDI を保存しました。");
	} catch (error) {
		showToast("MIDI を書き出せませんでした。" + error.message, true);
	}
};

$("dMidI").onclick = () => $("dMidF").click();

$("dMidF").onchange = async (event) => {
	const file = event.target.files[0];
	event.target.value = "";
	if (file)
		try {
			await placeMidi(file);
		} catch (error) {
			showToast("MIDI を読めませんでした。" + error.message, true);
		}
};
