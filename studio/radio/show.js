// The radio show: decides when the MC talks and what about.

const songsPerTalk = () => ({ few: 3, some: 2, many: 1 })[mcSettings().talk] || 2;

async function setShow(on) {
	if (on === mcState.on) return;
	if (on && !pi.desk) {
		showToast("番組モードは、Pi のプラグイン版だけで使えます。", true);
		return;
	}
	mcState.on = on;
	if (on) {
		ensureAudio();
		// Pause the Mac mpv player when starting the DJ-driven show so the two streams never clash.
		if (macState.now?.player?.status === "playing") controlMacPlayer("pause").catch(() => {});
		Object.assign(mcState, { song: null, track: null, count: 0, ready: null });
		if (!autoDjOn) setAutoDj(true);
		showToast(`「${mcSettings().name}」を始めました。曲の合間に MC が話します。`);
	} else {
		if (autoDjOn) setAutoDj(false);
		const words = pickPhrase("end");
		speakMc(words).catch(() => {});
		showToast("番組を終えます。今の曲は最後まで流れます。");
	}
	renderRadio();
	renderDjRack();
	renderOnAir();
}

async function tickShow() {
	if (!mcState.on || mcState.making || mcState.held) return;
	if (!autoDjOn) {
		mcState.on = false;
		renderRadio();
		return;
	}
	const deck = deckOnAir();
	if (!deck || !deck.track || activeFade || deck.scr) return;
	const settings = mcSettings();
	const other = deck.other;
	const next = other.fresh && other.track ? other.track : null;
	// A song that has just come on.
	if (mcState.song !== deck.track.id) {
		mcState.making++;
		const song = deck.track;
		// Memos that are still there: one may have been deleted since it was chosen.
		const ownVoices = settings.own.filter((id) => project["memo:" + id]);
		try {
			const first = !mcState.count;
			const own = settings.songs[songKey(song)] ?? settings.songs[song.id];
			const speak = first || own != null || mcState.count % songsPerTalk() === 0;
			const prev = mcState.track;
			Object.assign(mcState, { song: song.id, track: song, nexted: false, shouted: false });
			const letters = settings.lines;
			if (speak || (letters.length && mcState.count % 2 === 1)) {
				if (first && settings.horn) await playMcHorn();
				const words = [];
				const letter = first ? undefined : letters[0];
				if (letter !== undefined) words.push(fillPhrase(letter, { song: song, next }));
				if (speak) words.push(mcState.ready?.id === song.id ? mcState.ready.words : introFor(song, next, prev));
				for (const [i, introWords] of words.entries()) {
					const voiceBuffer = await synthesizeMc(introWords);
					if (!mcState.on || deckOnAir()?.track !== song) break;
					await playMcVoice(voiceBuffer, introWords);
					// Out of the script only once it is said: the voice may fail, or the song be changed meanwhile.
					if (i === 0 && letter !== undefined) {
						const { lines } = mcSettings();
						await updateMcSettings({ lines: lines.filter((_, at) => at !== lines.indexOf(letter)) });
					}
				}
			} else if (ownVoices.length && mcState.count % 3 === 1) {
				const id = ownVoices[Math.floor(Math.random() * ownVoices.length)];
				const voiceBuffer = levelVoice(await audioFileById(id));
				if (mcState.on) await playMcVoice(voiceBuffer, `（自分の声）${project["memo:" + id]?.name || ""}`);
			} else if (mcState.count % 5 === 4) await speakMc(pickPhrase("id"));
			mcState.count++;
		} catch (error) {
			mcState.count++;
			showToast("MC が話せませんでした。" + explainMacError(error.message), true);
		}
		mcState.making--;
		renderRadio();
		return;
	}
	// A shout in the middle of the song, that ends as it lifts.
	if (!mcState.shouted && (settings.style === "sound" ? settings.talk !== "few" : settings.talk === "many")) {
		const position = deck.pos();
		const lifts = (deck.turns || []).some(({ t, up }) => up && t - position > 4 && t - position < 9);
		if (lifts && position > 40 && deck.left > 45 && now() > mcState.till + 15) {
			mcState.shouted = true;
			await speakMc(pickPhrase("shout", { song: deck.track })).catch(() => {});
			return;
		}
	}
	// Announces the next song shortly before it comes in.
	if (next && !mcState.nexted && settings.talk !== "few" && deck.left !== Infinity) {
		const lead = (mixBeats * 60) / deck.pace;
		const gap = deck.left - lead;
		if (gap < 16 && gap > 5 && (settings.talk === "many" || mcState.count % 2 === 0)) {
			mcState.nexted = true;
			mcState.making++;
			try {
				const words = pickPhrase("next", { next });
				const voiceBuffer = await synthesizeMc(words);
				if (mcState.on && !activeFade && deckOnAir() === deck && deck.left - lead > voiceBuffer.duration + 0.6)
					await playMcVoice(voiceBuffer, words, { soon: 0.1 });
			} catch {}
			mcState.making--;
		}
	}
}

setInterval(
	() =>
		tickShow().catch(() => {
			mcState.making = 0;
		}),
	300,
);

// Prepares the next song's words and voice while there is time, so that the MC is there as it comes on.
setInterval(() => {
	const deck = deckOnAir();
	const song = deck?.other.fresh ? deck.other.track : null;
	if (!mcState.on || mcState.making || !mcState.count || !song || mcState.ready?.id === song.id) return;
	if (mcState.count % songsPerTalk() !== 0 && mcSettings().songs[songKey(song)] == null) return;
	const words = introFor(song, null, deck.track);
	mcState.ready = { id: song.id, words };
	synthesizeMc(words).catch(() => {});
}, 1500);
