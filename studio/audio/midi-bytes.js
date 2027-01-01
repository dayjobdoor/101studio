// Encodes the patterns found in a song as a standard MIDI file with bass, chords and drums on separate tracks.

function midiBytes(found, bpm) {
	const variableLength = (value) => {
		const groups = [value & 127];
		while ((value >>= 7)) groups.unshift((value & 127) | 128);
		return groups;
	};
	const str = (text) => [...text].map((letter) => letter.charCodeAt(0));
	const u32 = (value) => [value >>> 24, (value >> 16) & 255, (value >> 8) & 255, value & 255];
	const ticksPerStep = 120;
	const track = (name, midiChannel, program, notes) => {
		const events = [];
		for (const [step, length, pitch, vel] of notes)
			events.push([step * ticksPerStep, 1, pitch, vel ?? 96], [(step + length) * ticksPerStep - 4, 0, pitch, 0]);
		events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
		let at = 0;
		const bytes = [0, 255, 3, name.length, ...str(name)];
		if (program != null) bytes.push(0, 192 | midiChannel, program);
		for (const [tick, on, midi, vel] of events) {
			bytes.push(...variableLength(tick - at), (on ? 144 : 128) | midiChannel, midi, vel);
			at = tick;
		}
		bytes.push(...variableLength(Math.max(0, found.bars * 16 * ticksPerStep - at)), 255, 47, 0);
		return [...str("MTrk"), ...u32(bytes.length), ...bytes];
	};
	const microsPerBeat = Math.round(6e7 / bpm);
	const head = [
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
	];
	const drumNotes = [];
	for (const [kind, drumPitch] of [
		["kick", 36],
		["snare", 38],
		["hat", 42],
	])
		[...found.drums[kind]].forEach((mark, i) => {
			if (mark === "x") drumNotes.push([i, 1, drumPitch, kind === "hat" ? 72 : 104]);
		});
	return Uint8Array.from([
		...str("MThd"),
		...u32(6),
		0,
		1,
		0,
		4,
		1,
		224,
		...str("MTrk"),
		...u32(head.length),
		...head,
		...track("Bass", 0, 33, found.bass),
		...track(
			"Chords",
			1,
			4,
			found.chords.flatMap((chord) => chord.notes.map((n) => [chord.step, chord.len, n + 12, 80])),
		),
		...track("Drums", 9, null, drumNotes),
	]);
}
