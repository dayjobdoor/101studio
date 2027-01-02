// What a terminal (`101 ...`) or an agent may ask of the open page. Each action does what a person could do by hand, and is
// undone the same way.

const describeSong = (song) => {
	const facts = songFacts(song);
	return {
		id: song.id,
		name: song.name,
		...(song.artist ? { artist: song.artist } : {}),
		bpm: +(song.bpm || facts.bpm || 0).toFixed(1),
		...(song.key || facts.key ? { key: song.key || facts.key } : {}),
		...(songStats(song).r ? { stars: songStats(song).r } : {}),
		...(songStats(song).f ? { favorite: true } : {}),
		plays: songStats(song).n || 0,
		seconds: Math.round(songLength(song) || 0),
		...((project[tonightKey()]?.songs || []).some((x) => x[1] === song.id) ? { playedTonight: true } : {}),
	};
};

function findSong(wanted) {
	const candidates = allSongs().filter((song) => !song.dud);
	const query = foldText(wanted).trim();
	const words = query.split(/\s+/);
	const song =
		candidates.find((song) => song.id === wanted) ??
		candidates.find((song) => foldText(song.name) === query) ??
		candidates.find((song) => {
			const name = foldText(`${song.name} ${song.artist || ""}`);
			return words.every((x) => name.includes(x));
		});
	if (!song || !query) throw new Error(`no song "${wanted}" in the studio`);
	return song;
}

const requireSound = async () => {
	ensureAudio();
	for (let i = 0; i < 10 && audioCtx.state !== "running"; i++)
		await new Promise((resolve) => setTimeout(resolve, 100));
	if (audioCtx.state !== "running")
		throw new Error("the browser keeps the sound off until the studio's page is clicked once");
};

const describeDeck = (deck) =>
	deck.track
		? {
				song: deck.track.name,
				...(deck.track.artist ? { artist: deck.track.artist } : {}),
				playing: deck.playing,
				bpm: +deck.pace.toFixed(1),
				seconds: Math.floor(deck.pos() / 10) * 10,
				of: Math.round(deck.dur),
			}
		: null;

function studioReport() {
	const deck = deckOnAir();
	const words = [
		deck ? `▶ ${deck.track?.name}（デッキ${deck.id}、${Math.round(deck.pace)} BPM）` : "",
		daw.playing ? "DTM を再生中" : "",
		mcState.on ? `番組「${mcSettings().name}」放送中` : "",
	]
		.filter(Boolean)
		.join(" / ");
	return {
		words: words,
		A: describeDeck(deckA),
		B: describeDeck(deckB),
		onAir: deck?.id ?? null,
		auto: autoDjOn,
		mixing: !!activeFade,
		queue: songQueue.map((id) => allSongs().find((song) => song.id === id)?.name).filter(Boolean),
		show: {
			on: mcState.on,
			name: mcSettings().name,
			style: mcSettings().style,
			talk: mcSettings().talk,
			script: mcSettings().lines.length,
			lastSaid: mcState.said[0]?.[1] ?? "",
		},
		songs: allSongs().length,
		page: currentPage,
		daw: { playing: daw.playing, bpm: projectBpm(), tracks: tracks().length, clips: clips().length },
	};
}

const LOSSLESS_EXTENDED = new Set(["alac", "aiff", "flac24", "wav24", "aiff24"]);

async function exportMix(name, format, tags) {
	if (!clips().length) throw new Error("the DAW's project is empty");
	const song = await idOfSongInWork();
	const buffer = await mixdown({ tail: 3 });
	const bits = format.endsWith("24") ? 24 : 16;
	// A name of its own: under one name, a second export would cut off the sound the Mac still reads for the first.
	const id = "mix" + createId();
	await pi.deskTake(id, new Blob([encodeWav(buffer, bits)]));
	macState.mine = LOSSLESS_EXTENDED.has(format)
		? await callMac("songConvert", { from: "upload", what: id, name, format, ...tags })
		: await callMac("deskExport", { id, name, format, ...tags });
	noteSongExport(macState.mine, song);
	return macState.mine;
}

const REMOTE_ACTIONS = {
	songs: ({ query = "", limit = 100 }) => {
		const terms = foldText(query).split(/\s+/).filter(Boolean);
		const found = allSongs().filter((song) =>
			terms.every((term) =>
				foldText(`${song.name} ${song.artist || ""} ${songFacts(song).genre || ""}`).includes(term),
			),
		);
		return { count: found.length, songs: found.slice(0, limit).map(describeSong) };
	},
	song_edit: async ({ song, stars, favorite, plays, ...tags }) => {
		const match = findSong(song ?? "");
		const stats = {
			...(stars == null ? {} : { r: stars }),
			...(favorite == null ? {} : { f: favorite ? 1 : 0 }),
			...(plays == null ? {} : { n: plays }),
		};
		await setSongStats([match], stats);
		const words = Object.fromEntries(
			Object.entries(tags)
				.filter(([field, value]) => ["title", "artist", "album", "genre", "year"].includes(field) && value != null)
				.map(([field, value]) => [field, String(value).slice(0, 200)]),
		);
		if (Object.keys(words).length) {
			if (!match.file) throw new Error("only a song with a file of its own has tags");
			const key = "tag:" + fileKey(match);
			await commitOrFail({ [key]: tagsWith(project[key], words) });
			withSongName(match);
			renderSongList();
		}
		return describeSong(match);
	},
	deck: async ({ action, song, deck: id, beats }) => {
		const wantedDeck = id ? deckById(id) : null;
		if (action === "load") {
			const match = findSong(song ?? "");
			const to = wantedDeck ?? pickFreeDeck();
			if (!to) throw new Error("both decks are playing: wait for one, or pause it");
			if (to.playing) throw new Error(`deck ${to.id} is playing: pause it or take the other`);
			await to.load(match);
			lastDeck = to;
			commit({ ["deck:" + to.id]: match.id }, false);
			return { deck: to.id, ...describeSong(match) };
		}
		await requireSound();
		if (action === "mix") {
			const deck = deckOnAir();
			if (!deck) throw new Error("nothing plays");
			if (activeFade) throw new Error("a mix is under way");
			if (!deck.other.buffer || deck.other.loading) throw new Error("the other deck is empty: load a song first");
			startAutoMix(beats || mixBeats);
			return { words: `デッキ${deck.id}から${deck.other.id}へつないでいます` };
		}
		const deck = wantedDeck ?? (action === "play" ? pickFreeDeck() : deckOnAir());
		if (!deck?.buffer) throw new Error("no song on that deck");
		if (action === "play") {
			if (!deck.playing) {
				if (!deckOnAir()) setCrossfade(deck === deckA ? 0 : 1);
				deck.play();
			}
		} else if (action === "pause") {
			if (deck.playing) deck.pause();
		} else if (!deck.setSync(true)) throw new Error("the tempos are too far apart to sync");
		return { deck: deck.id, ...describeDeck(deck) };
	},
	show: async ({ on, name, style, talk, songs: next }) => {
		const changes = {};
		if (name) changes.name = name.slice(0, 60);
		if (MC_PHRASES[style]) changes.style = style;
		if (["few", "some", "many"].includes(talk)) changes.talk = talk;
		if (Object.keys(changes).length) await updateMcSettings(changes);
		if (next) {
			const ids = next.map((wanted) => findSong(wanted).id);
			songQueue = [...new Set(ids)];
			renderSongList();
		}
		if (on !== undefined) {
			if (on) await requireSound();
			await setShow(on);
		}
		return {
			words: mcState.on ? `番組「${mcSettings().name}」放送中` : "番組は止まっています",
			...studioReport().show,
			queue: studioReport().queue,
		};
	},
	say: async ({ text, when = "now" }) => {
		await requireSound();
		const startsAt = await speakMc(text, when === "bar" ? {} : { when: Math.max(now() + 0.05, mcState.till + 0.15) });
		return { said: mcState.said[0]?.[1] ?? text, inSeconds: +Math.max(0, (startsAt ?? now()) - now()).toFixed(1) };
	},
	script: async ({ lines, song, text, clear }) => {
		const settings = mcSettings();
		const changes = {};
		if (clear) {
			changes.lines = [];
			changes.songs = {};
		}
		if (lines)
			changes.lines = [
				...(changes.lines ?? settings.lines),
				...lines.map((line) => String(line).trim().slice(0, 600)).filter(Boolean),
			].slice(-60);
		if (song) {
			const match = findSong(song);
			const introductions = { ...(changes.songs ?? settings.songs) };
			if (text) introductions[songKey(match)] = text.slice(0, 600);
			else delete introductions[songKey(match)];
			changes.songs = introductions;
		}
		await updateMcSettings(changes, true);
		renderRadio();
		return { lines: mcSettings().lines, songs: Object.keys(mcSettings().songs).length };
	},
	// Without what projects from before kept of every song's analysis and loudness: thousands of keys of no use to an agent.
	project_read: ({ prefix = "" }) => ({
		project: Object.fromEntries(
			Object.entries(project).filter(([key]) => key.startsWith(prefix) && !/^(ana:|loud:)/.test(key)),
		),
	}),
	project_change: async ({ set = {}, remove = [] }) => {
		const changes = {};
		for (const key of [...Object.keys(set), ...remove])
			if (!AGENT_KEYS.test(key)) throw new Error(`"${key}" is not a key to change`);
		for (const key of remove) changes[key] = null;
		for (const [key, value] of Object.entries(JSON.parse(JSON.stringify(set)))) {
			// A pad may be given in part, as a person turns one dial of it.
			const pad = key.startsWith("pad:") && isRecord(value) && !value.src ? padAt(+key.slice(4)) : null;
			changes[key] = pad ? { ...deepCopy(pad), ...value } : value;
			if (value !== null && !isFitFor(key, changes[key])) throw new Error(`"${key}" can't hold this value`);
		}
		if (!Object.keys(changes).length) throw new Error("nothing to change");
		await commitOrFail(changes);
		renderDaw();
		renderSampler();
		return { changed: Object.keys(changes).length };
	},
	plan_set: async ({ minutes, curve = "rise", do: how = "show", name }) => {
		const plan = planSet({ minutes, curve, from: "all" });
		const listed = plan.map((planned) => ({ ...describeSong(planned.t), why: planned.why }));
		if (how === "play") {
			await requireSound();
			songQueue = plan.map((planned) => planned.t.id);
			renderSongList();
			if (!autoDjOn) setAutoDj(true);
		} else if (how === "playlist") {
			const id = createId();
			await commitOrFail({
				["list:" + id]: {
					name: String(name || "自動選曲").slice(0, 40),
					ids: plan.map((planned) => planned.t.id),
					ord: Date.now(),
				},
			});
			renderShelves();
		} else if (how === "file") {
			const job = await makeMix(
				plan.map((planned) => planned.t),
				{ name: String(name || "ミックス") },
			);
			return { file: `Music/101 Studio/${job.file}`, lufs: job.lufs, songs: listed };
		}
		return { songs: listed };
	},
	compose: async ({ genre, length = "mid", seed }) => {
		const composed = await composeSong({
			genre,
			form: length,
			key: -1,
			seed: seed || 1 + Math.floor(Math.random() * 1e6),
		});
		return {
			name: composed.name,
			bpm: composed.bpm,
			key: NOTE_NAMES[composed.key] + (composed.mode === "minor" ? "m" : ""),
			sections: composed.secs.map(([n, at]) => ({ name: n, beat: at })),
		};
	},
	film: async ({ song, shape = "wide", seconds = 0, scene, smooth = false }) => {
		if (scene != null) {
			if (!visualState.gl) initVisuals();
			showScene(scene);
		}
		const job = await makeFilm({
			what: song ? findSong(song).id : "daw",
			shape,
			secs: seconds,
			fps: smooth ? 60 : 30,
		});
		return { file: `Music/101 Studio/${job.file}`, lufs: job.lufs, truePeak: job.peak };
	},
	dub: async ({ play }) => {
		if (!clips().length) throw new Error("the DAW's project is empty");
		const moves = autoDub(tracks(), clips(), projectLength(), (Math.random() * 1e9) | 0);
		await commitOrFail({ dubrec: { ev: moves } });
		if (play) {
			await requireSound();
			daw.view = "dub";
			showPage("daw");
			playDaw(0);
		}
		return { moves: moves.length };
	},
	export: async ({ name, format = "mp3" }) => {
		await exportMix(String(name), format, { title: String(name), artist: project.out?.artist || "", album: "" });
		const job = await macJobDone(macState.mine);
		return { file: `Music/101 Studio/${job.file}`, lufs: job.lufs, truePeak: job.peak };
	},
};
