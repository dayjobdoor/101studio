// What this person thinks of a song and how often it was played: `stat:<song>` {r: 1-5 stars, f: 1 a favorite, n: plays,
// at: when last}. A play counts once half a song, or half a minute of it, was heard on a deck.

const PLAY_HEARD = 30;
const statKey = (song) => "stat:" + songKey(song);
const songStats = (song) => project[statKey(song)] || {};

/** Changes what is kept of some songs; `changes` as an object, or made from each song's own. An empty one is taken out. */
function setSongStats(songs, changes, keep = true) {
	const all = {};
	for (const song of songs) {
		const now = songStats(song);
		const next = { ...now, ...(typeof changes === "function" ? changes(now) : changes) };
		// Stars and plays that were taken back stay as 0: a file that has them should lose them too.
		for (const field of Object.keys(next))
			if (!next[field] && !(["r", "n"].includes(field) && field in now)) delete next[field];
		if (JSON.stringify(next) !== JSON.stringify(now)) all[statKey(song)] = Object.keys(next).length ? next : null;
	}
	return Object.keys(all).length ? commit(all, keep).then(renderSongList) : Promise.resolve();
}

/** Takes over the stars and plays that another player wrote into a new song's file. */
function adoptFileStats(song, bytes) {
	try {
		const { rating = 0, plays = 0 } = readSongTags(bytes).fields;
		// A song may have been played here before its file was read.
		if (rating || plays) setSongStats([song], ({ r = rating, n = 0 }) => ({ r, n: Math.max(n, plays) }), false);
	} catch {}
}

/** Pressing the stars a song has already takes them away. */
const rateSong = (songs, stars) =>
	setSongStats(songs, { r: songs.every((song) => songStats(song).r === stars) ? 0 : stars });
const loveSongs = (songs) => setSongStats(songs, { f: songs.every((song) => songStats(song).f) ? 0 : 1 });

const heardOnDecks = new Map();
/** Counts what the decks play, called about once a second with the seconds since the last time. */
function countHeard(seconds) {
	for (const deck of [deckA, deckB]) {
		let heard = heardOnDecks.get(deck);
		if (heard?.track !== deck.track)
			heardOnDecks.set(deck, (heard = { track: deck.track, seconds: 0, counted: false }));
		if (!deck.playing || deck.scr || !deck.track) continue;
		heard.seconds += seconds;
		if (heard.counted || heard.seconds < Math.min(PLAY_HEARD, deck.dur / 2)) continue;
		heard.counted = true;
		setSongStats([deck.track], ({ n = 0 }) => ({ n: n + 1, at: Date.now() }), false);
	}
}
{
	let last = performance.now();
	setInterval(() => {
		const time = performance.now();
		countHeard(Math.min(3, (time - last) / 1000));
		last = time;
	}, 1000);
}

const daysAgo = (at) => {
	const days = Math.floor((Date.now() - at) / 864e5);
	return days < 1
		? "今日"
		: days < 60
			? `${days}日前`
			: new Date(at).toLocaleDateString(LOCALE, { year: "numeric", month: "short" });
};

/** Five stars to press; `onRate` gets how many. Also worked with the arrow keys. */
function starButtons(rating, name, onRate) {
	const box = el("span", { className: "stars", role: "radiogroup", ariaLabel: `${name} の評価` });
	box.append(
		...[1, 2, 3, 4, 5].map((stars) =>
			el(
				"button",
				{
					type: "button",
					role: "radio",
					className: stars <= (rating || 0) ? "lit" : "",
					ariaChecked: String(stars === rating),
					ariaLabel: `星 ${stars}`,
					title: stars === rating ? "もう一度押すと消えます" : `星 ${stars}`,
					onclick: () => onRate(stars),
				},
				createIcon("star"),
			),
		),
	);
	box.onkeydown = (event) => {
		const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
		if (!step) return;
		event.preventDefault();
		event.stopPropagation();
		const next = clamp((rating || 0) + step, 0, 5);
		if (next !== (rating || 0)) onRate(next || rating);
	};
	return box;
}

function heartButton(on, name, onPress) {
	const button = el(
		"button",
		{
			type: "button",
			className: "heart",
			ariaLabel: on ? `${name} をお気に入りから外す` : `${name} をお気に入りに入れる`,
			title: "お気に入り",
			onclick: onPress,
		},
		createIcon(on ? "hearted" : "heart"),
	);
	setPressed(button, !!on);
	return button;
}
