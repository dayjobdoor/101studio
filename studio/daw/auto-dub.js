// Generates a dub arrangement in four-bar phrases: the rhythm stays, other tracks drop in and out, and drops end in an echo.

const trackRole = (name) =>
	/bass|ベース|sub/i.test(name)
		? "bass"
		: /kick|snare|clap|hat|open|drum|beat|ドラム|キック|スネア|ハット|ビート|rim/i.test(name)
			? "drum"
			: "top";

function autoDub(trackList, clipList, end, seed) {
	const rnd = seededRandom(seed);
	const pick = (choices) => choices[Math.floor(rnd() * choices.length)];
	const by = (role) => trackList.filter((track) => trackRole(track.name) === role);
	const moves = [];
	const addMove = (beat, key, value) => {
		const home = key[0] === "g" ? 1 : 0;
		if (beat >= end) {
			if (value !== home) return;
			beat = end - 0.05;
		}
		moves.push([+beat.toFixed(3), key, value]);
	};
	const busy = (track, beat) =>
		clipList.some((clip) => clip.trk === track.id && clip.at < beat + 0.01 && clip.at + clip.len > beat);
	const throwIt = (track, beat, length = 1, key = "e") => {
		addMove(beat, key + ":" + track.id, 1);
		addMove(beat + length, key + ":" + track.id, 0);
	};
	let was = "";
	for (let phraseStart = 16; phraseStart < end - 8; phraseStart += 16) {
		const top = by("top").filter((track) => busy(track, phraseStart));
		const drumsHere = by("drum").filter((track) => busy(track, phraseStart));
		const bassHere = by("bass").filter((track) => busy(track, phraseStart));
		let kind = pick(
			["strip", "strip", "bassout", "drumout", "throw", "throw", "sweep", "plain"].filter((other) => other !== was),
		);
		if (
			(!bassHere.length && kind === "bassout") ||
			(!drumsHere.length && kind === "drumout") ||
			(!top.length && kind === "strip")
		)
			kind = "throw";
		was = kind;
		if (kind === "strip") {
			const cycle = pick([8, 8, 12]);
			for (const track of top) {
				throwIt(track, phraseStart - 1);
				addMove(phraseStart, "g:" + track.id, 0);
				addMove(phraseStart + cycle, "g:" + track.id, 1);
			}
			if (top.length) throwIt(pick(top), phraseStart + cycle, 0.5);
		} else if (kind === "bassout") {
			for (const track of bassHere) {
				addMove(phraseStart + 12, "g:" + track.id, 0);
				addMove(phraseStart + 16, "g:" + track.id, 1);
			}
			if (rnd() < 0.5) addMove(phraseStart + 15.5, "slap", 1);
		} else if (kind === "drumout") {
			for (const track of drumsHere) {
				throwIt(track, phraseStart + 7, 1);
				addMove(phraseStart + 8, "g:" + track.id, 0);
				addMove(phraseStart + 12, "g:" + track.id, 1);
			}
		} else if (kind === "sweep") {
			[2, 4, 6, 4, 2, 0].forEach((value, i) => addMove(phraseStart + 10 + i, "big", value));
		}
		const throwable = [...top, ...drumsHere];
		if (kind !== "strip" && throwable.length) {
			const track = pick(top.length ? top : throwable);
			throwIt(track, phraseStart + pick([3, 7, 11, 15]), pick([0.5, 1]));
			if (rnd() < 0.45) throwIt(pick(throwable), phraseStart + pick([5, 13]), 0.5, "r");
		}
		if (rnd() < 0.18) addMove(phraseStart + pick([0, 8]), "slap", 1);
		if (rnd() < 0.12) {
			addMove(phraseStart + 14, "siren", 1);
			addMove(phraseStart + 15.5, "siren", 0);
		}
	}
	return moves.sort((x, y) => x[0] - y[0]);
}
