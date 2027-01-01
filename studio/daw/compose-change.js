// Changes a composed song: one part made anew with the rest kept, or a section added.

const composedSections = () => (project.made ? (project.marks || []).filter((mark) => mark.chords) : []);
const songHarmony = (chords) => ({ key: project.made.key, mode: project.made.mode, chords });

/** The clips a composed part has within a section. */
const partClips = (part, section) =>
	clips().filter(
		(clip) =>
			clip.part === part &&
			clip.trk === project.made.trk?.[part] &&
			clip.at >= section.at - 0.01 &&
			clip.at < section.at + section.bars * 4 - 0.01,
	);

/** The tune within a section as [beat, length in beats, midi], its loop written out. */
const sectionTune = (section) =>
	partClips("m", section).flatMap((clip) => {
		const loopBeats = (clip.src.bars || 1) * 4;
		const notes = [];
		for (let from = 0; from < clip.len; from += loopBeats)
			for (const [start, length, midi] of clip.src.notes || [])
				if (from + start / 4 < clip.len) notes.push([clip.at - section.at + from + start / 4, length / 4, midi]);
		return notes;
	});

/** How well a progression carries a tune: the share of its time that lies on tones of the chord below. */
function progressionFit(chords, tune) {
	const scale = SCALE_DEGREES[chords[0]];
	let within = 0;
	let whole = 1e-6;
	for (const [beat, length, midi] of tune) {
		const degree = chords[1][Math.floor(beat / 4) % chords[1].length];
		const tones = [0, 2, 4].map((step) => mod(project.made.key + scale[mod(degree - 1 + step, 7)], 12));
		const weight = length * (beat % 1 < 0.01 ? 1.5 : 1);
		whole += weight;
		if (tones.includes(midi % 12)) within += weight;
	}
	return within / whole;
}

/** A clip made anew keeps the instrument that was chosen for the one it replaces. */
function withInstrumentOf(clip, old) {
	if (!old || clip.src.t !== old.src.t) return clip;
	const src = { ...clip.src };
	if (src.t === "notes") {
		src.sound = old.src.sound;
		src.p = old.src.p;
	} else src.pads = Object.fromEntries(Object.entries(src.pads).map(([i, pad]) => [i, old.src.pads[i] ?? pad]));
	return { ...clip, src };
}

/**
 * Makes `part` (d, b, c or m) anew in one section, or in all (`index` -1). Sections of a kind share their material, as when the
 * song was composed. New chords take the bass and the pad with them, and are chosen to carry the tune that stays.
 */
async function remakePart(part, index = -1, seed = 1 + Math.floor(Math.random() * 1e6)) {
	const { made } = project;
	const sections = composedSections();
	const targets = index < 0 ? sections : [sections[index]].filter(Boolean);
	if (!targets.length) throw new Error("作り直せる場所がありません");
	const rnd = seededRandom(seed);
	const pick = (choices) => choices[Math.floor(rnd() * choices.length)];
	const plan = { ...PLAN_DEFAULTS, ...made.plan, without: [] };
	const marks = deepCopy(project.marks);
	const changes = {};
	const material = {};
	let touched = 0;
	for (const target of targets) {
		const mark = marks.find((one) => one.at === target.at);
		const old = Object.fromEntries(SONG_TRACKS.map(([key]) => [key, partClips(key, target)]));
		const kind = target.kind;
		if (!old[part].length && kind !== "verse" && kind !== "hook") continue;
		// Drums and tunes differ by kind; harmony is the chorus' own or that of all the rest.
		const group = part === "c" || part === "b" ? String(kind === "hook") : kind;
		const shared = (material[group] ??= {});
		if (part === "c") {
			if (!shared.chords) {
				const tune = targets
					.filter((section) => (section.kind === "hook") === (kind === "hook"))
					.map(sectionTune)
					.find((notes) => notes.length);
				const candidates = Object.values(PROGRESSIONS).filter(
					(chords) =>
						chords[0] === target.chords[0] &&
						chords[1].length === 4 &&
						String(chords[1]) !== String(target.chords[1]),
				);
				candidates.sort((one, other) => progressionFit(other, tune ?? []) - progressionFit(one, tune ?? []));
				shared.chords = pick(candidates.slice(0, 3));
			}
			mark.chords = shared.chords;
		}
		if (part === "b") {
			shared.low ??= pick(BASS_VARIATIONS.filter((rhythm) => String(rhythm) !== String(target.low)));
			mark.low = shared.low;
		}
		const section = { ...mark, lift: 0, drums: composeDrums(plan, kind, part === "d" ? rnd : null) };
		if (part === "d") {
			section.drums = shared.drums ??= section.drums;
			if (kind !== "intro" && rnd() < 0.7) section.fill = pick(DRUM_FILLS);
		}
		if (part === "m") {
			if (kind !== "verse" && kind !== "hook") continue;
			if (mark.lines) Object.assign(section, composeTune(plan, songHarmony(mark.chords), section, rnd));
			else Object.assign(section, (shared.tune ??= composeTune(plan, songHarmony(mark.chords), section, rnd)));
		}
		const fresh = sectionClips(plan, made, section);
		for (const key of part === "c" ? ["c", "b", "p"] : [part]) {
			if (key !== part && !old[key].length) continue; // A bass that was taken out stays out.
			let trackId = made.trk?.[key];
			if (!project["trk:" + trackId]) {
				trackId = changes.made?.trk?.[key] ?? createId();
				changes["trk:" + trackId] = songTrack(key, plan);
				changes.made = { ...deepCopy(made), trk: { ...(changes.made ?? made).trk, [key]: trackId } };
			}
			for (const clip of old[key]) changes["clip:" + clip.id] = null;
			for (const clip of fresh[key]) {
				changes["clip:" + createId()] = { trk: trackId, off: 0, ...withInstrumentOf(clip, old[key][0]) };
				touched++;
			}
		}
	}
	if (!touched) throw new Error("この場所には、そのパートがありません");
	changes.marks = marks;
	await commit(changes);
	return { from: targets[0].at, clips: touched };
}

/**
 * Adds a section of `kind` before the ending, or at the end: a copy of the last one of that kind with everything in it, or a
 * new one. What comes after moves back. A clip that lies across the place, as a recording of the whole song does, is neither
 * moved nor cut: `across` tells how many there are, for the person to look at.
 */
async function extendSong(kind) {
	const { made } = project;
	const sections = composedSections();
	if (!sections.length) throw new Error("「作曲」で作った曲で使えます");
	const last = sections.at(-1);
	const at = last.kind === "end" && kind !== "end" ? last.at : projectLength();
	const model = sections.findLast((section) => section.kind === kind);
	const plan = { ...PLAN_DEFAULTS, ...made.plan };
	const bars = model?.bars ?? sectionBars(kind);
	const beats = bars * 4;
	const changes = {};
	const moved = (beat) => (beat >= at - 0.01 ? beat + beats : beat);
	for (const clip of clips())
		if (clip.at >= at - 0.01)
			changes["clip:" + clip.id] = { ...deepCopy(project["clip:" + clip.id]), at: clip.at + beats };
	for (const track of tracks())
		if (track.auto)
			changes["trk:" + track.id] = {
				...deepCopy(project["trk:" + track.id]),
				auto: Object.fromEntries(
					Object.entries(track.auto).map(([key, points]) => [
						key,
						points.map(([beat, value]) => [moved(beat), value]),
					]),
				),
			};
	if (project.dubrec?.ev)
		changes.dubrec = { ...project.dubrec, ev: project.dubrec.ev.map(([beat, ...rest]) => [moved(beat), ...rest]) };
	let section;
	if (model) {
		section = { ...deepCopy(model), at };
		const until = model.at + beats;
		for (const { id: _, ...clip } of clips()) {
			const from = Math.max(clip.at, model.at);
			const to = Math.min(clip.at + clip.len, until);
			if (to - from < 0.01) continue;
			changes["clip:" + createId()] = {
				...deepCopy(clip),
				at: at + from - model.at,
				len: to - from,
				off: (clip.off || 0) + from - clip.at,
			};
		}
	} else {
		const near = sections.findLast((one) => one.kind === "verse") ?? last;
		section = {
			at,
			bars,
			kind,
			chords: near.chords,
			feel: kind === "bridge" || kind === "end" ? "のばす" : near.feel,
			low: near.low,
			name: SECTION_NAMES[kind],
		};
		const rnd = seededRandom(1 + Math.floor(Math.random() * 1e6));
		const fresh = sectionClips(plan, made, {
			...section,
			drums: composeDrums(plan, kind),
			...(kind === "verse" || kind === "hook"
				? composeTune(plan, songHarmony(section.chords), { ...section, lift: 0 }, rnd)
				: {}),
		});
		for (const [part, list] of Object.entries(fresh))
			for (const clip of list)
				if (project["trk:" + made.trk?.[part]])
					changes["clip:" + createId()] = { trk: made.trk[part], off: 0, ...clip };
	}
	changes.marks = [...(project.marks || []).map((mark) => ({ ...mark, at: moved(mark.at) })), section].sort(
		(one, other) => one.at - other.at,
	);
	const across = clips().filter((clip) => clip.at < at - 0.01 && clip.at + clip.len > at + 0.01).length;
	await commit(changes);
	return { section, across };
}
