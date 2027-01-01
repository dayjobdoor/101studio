// One loudness for every song, without a compressor and without touching a file: each song is measured as broadcasters do
// ([LUFS, true peak in dB], kept in this browser: `song-facts.js`) and turned up or down as a whole when it plays. A song is
// never turned up so far that its peaks would clip; what it then lacks is shown. `project.level` {on, to} is the loudness aimed at.

const LEVEL_DEFAULTS = { on: 1, to: -14 };
const LEVEL_CEILING = -1; // dB true peak, left free for what follows the decks.
const REPLAYGAIN_AT = -18; // LUFS that ReplayGain 2.0 tags are counted from.
const levelSettings = () => ({ ...LEVEL_DEFAULTS, ...(project.level || {}) });
const songLoudness = (song) => loudnessFor(songKey(song)) || null;

/** How far a song of this loudness and peak is turned, in dB, to lie at `to`, and how much it falls short of it. */
function levelChange([lufs, peak], to) {
	const wanted = to - lufs;
	const most = LEVEL_CEILING - peak;
	return { change: Math.min(wanted, most), short: Math.max(0, wanted - most) };
}

/**
 * The gain a deck gives a song; what the quick look at its waveform said while it is not measured yet. A song of one channel
 * was measured as one loudspeaker, and sounds from two.
 */
function songGain(song, guessed = 1, channels = 2) {
	const known = songLoudness(song);
	const { on, to } = levelSettings();
	if (!on) return 1;
	if (!known) return guessed || 1;
	const [lufs, peak] = known;
	const heard = channels === 1 ? lufs + 10 * Math.log10(2) : lufs;
	return 10 ** (levelChange([heard, peak], to).change / 20);
}

/** The loudest level every one of these songs can be brought to without clipping. */
const levelForAll = (songs) => {
	const known = songs.map(songLoudness).filter(Boolean);
	return known.length
		? Math.floor(Math.min(...known.map(([lufs, peak]) => lufs + LEVEL_CEILING - peak)) * 10) / 10
		: null;
};

async function measureSong(song, buffer) {
	const chs = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, i) => buffer.getChannelData(i).slice());
	const { lufs, peak } = await runInWorker({ kind: "loud", chs, sr: buffer.sampleRate });
	if (lufs <= -70) song.silent = true;
	else keepLoudness(songKey(song), [+lufs.toFixed(2), +peak.toFixed(2)]);
}

const unmeasuredSongs = () =>
	[...localSongs, ...folderSongs].filter((song) => isReadable(song) && !song.silent && !songLoudness(song));
let measuring = null;
/** Measures the songs of the shelves one by one while nothing plays: reading a song takes a second or two of work. */
async function measureShelves() {
	if (measuring || studying || deckA.playing || deckB.playing || daw.playing || document.hidden) return;
	const song = unmeasuredSongs()[0];
	if (!song) return;
	measuring = song;
	const bytes = await bytesOfSong(song);
	if (bytes)
		try {
			await measureSong(song, await decodeAudio({ arrayBuffer: () => bytes }));
			noteOpenedSong(song);
			if (shownColumns().includes("loud")) renderSongList();
		} catch {
			noteFailedReading(song);
		}
	measuring = null;
}
setInterval(measureShelves, 1500);

/** Applies a changed level to the songs on the decks, gliding. */
function applyLevel() {
	for (const deck of [deckA, deckB]) {
		if (!deck.track) continue;
		deck.gain = songGain(deck.track, deck.guessedGain, deck.songChannels);
		applyTrim(deck);
	}
}

const formatLufs = (value) => `${value.toFixed(1).replace("-", "−")} LUFS`;

function openLevelPanel() {
	const set = (changes) => commit({ level: { ...levelSettings(), ...changes } }, false).then(applyLevel);
	const chart = el("div", { className: "lvc", role: "img", ariaLabel: "曲ごとの音の大きさ" });
	const said = el("p", { className: "lb lvs", role: "status" });
	const songs = () =>
		allSongs()
			.filter(shelfTest())
			.filter((song) => song.file);
	let drawn = "";
	const draw = () => {
		const { on, to } = levelSettings();
		const rows = songs().map((song) => [song, songLoudness(song)]);
		const known = rows.filter(([, loud]) => loud);
		const signature = JSON.stringify([on, to, rows.length, known.map(([, loud]) => loud)]);
		if (signature === drawn) return;
		drawn = signature;
		// Each song a bar from quiet to loud: grey as it is, the light part as it will play.
		const place = (lufs) => clamp(((lufs + 32) / 30) * 100, 0, 100);
		chart.replaceChildren(
			...known
				.sort(([, x], [, y]) => x[0] - y[0])
				.map(([song, loud]) => {
					const { change, short } = levelChange(loud, to);
					const bar = el("i", {
						className: short > 0.05 && on ? "short" : "",
						title: `${song.name}: ${formatLufs(loud[0])}${on ? ` → ${formatLufs(loud[0] + change)}` : ""}`,
					});
					bar.style.setProperty("--was", place(loud[0]) + "%");
					bar.style.setProperty("--now", place(loud[0] + (on ? change : 0)) + "%");
					return bar;
				}),
		);
		chart.style.setProperty("--to", place(to) + "%");
		chart.classList.toggle("off", !on);
		const shortOnes = known.filter(([, loud]) => levelChange(loud, to).short > 0.05).length;
		said.textContent = [
			known.length < rows.length
				? `${rows.length} 曲のうち ${known.length} 曲を測りました。残りは、何も鳴っていない間に測ります。`
				: `${known.length} 曲を測りました。`,
			on && shortOnes ? `${shortOnes} 曲は、これ以上上げると音が割れるので、少し小さく鳴ります（だいだい色）。` : "",
		]
			.filter(Boolean)
			.join("");
	};
	let tagMode = "track";
	const write = el(
		"button",
		{
			className: "wide",
			title: "ほかのプレーヤー（Apple Music / foobar2000 / Rekordbox 等）でも同じ大きさで鳴るように、ReplayGain と Apple Sound Check タグを無劣化で書く",
			onclick: () => writeLoudnessTags(songs(), { album: tagMode === "album" }),
		},
		"曲のファイルにも書く",
	);
	openFinePanel(
		"level",
		"音量をそろえる",
		() => [
			fineGroup(
				"流すとき",
				el("p", {
					className: "lb lvs",
					textContent: "曲ごとに全体の音量だけを上げ下げします。音は圧縮せず、ファイルも変えません。",
				}),
				fineSelect({
					l: "音量をそろえる",
					opts: [
						["1", "入"],
						["0", "切"],
					],
					get: () => String(levelSettings().on),
					set: (value) => set({ on: +value }),
				}),
				fineKnob({
					l: "そろえる大きさ",
					min: -26,
					max: -6,
					st: 0.1,
					def: LEVEL_DEFAULTS.to,
					f: formatLufs,
					get: () => levelSettings().to,
					set: (to) => set({ to }),
				}),
				el("button", {
					className: "wide",
					textContent: "どの曲も割れない大きさにする",
					onclick: () => {
						const to = levelForAll(songs());
						if (to == null) showToast("まだ測った曲がありません。");
						else
							set({ to: clamp(to, -26, -6) }).then(() =>
								showToast(`${formatLufs(clamp(to, -26, -6))} にしました。`),
							);
					},
				}),
			),
			fineGroup("この棚の曲（白い線がもとの大きさ）", chart, said),
			fineGroup(
				"ほかのプレーヤーでも（完全ロスレス）",
				el("p", {
					className: "lb lvs",
					textContent:
						"MP3 と FLAC の先頭に ReplayGain 2.0 と Apple Sound Check（iTunNORM）を書きます。音データは一切変えません。アルバム単位なら曲間の強弱を保てます。",
				}),
				fineSelect({
					l: "そろえ方",
					opts: [
						["track", "トラック別（DJ 向け）"],
						["album", "アルバム単位（曲順の強弱を維持）"],
					],
					get: () => tagMode,
					set: (v) => {
						tagMode = v;
					},
				}),
				write,
			),
		],
		{ tick: draw },
	);
	draw();
}

$("levelB").onclick = () => ($("fine").hidden || finePanel.key !== "level" ? openLevelPanel() : closeFinePanel());
$("colB").onclick = () => ($("fine").hidden || finePanel.key !== "cols" ? openColumnPanel() : closeFinePanel());
