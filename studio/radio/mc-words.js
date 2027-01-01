// What the MC says: titles made speakable, greetings, and phrases. It states only what the studio knows: titles, artists,
// tempos, the time.

function speakableTitle(title) {
	return (
		String(title || "")
			.normalize("NFKC")
			.replace(/\.(mp3|wav|m4a|flac)$/i, "")
			.replace(
				/[([{【「][^)\]}】」]*(official|audio|video|lyric|remaster|instr|inst\b|version|ver\b|karaoke|hd|hq|4k|prod|free|download|riddim driven|公式|カラオケ)[^)\]}】」]*[)\]}】」]/gi,
				" ",
			)
			.replace(/\b(official|audio|video|hq|hd|4k|instrumental|instrument|instr|inst)\b/gi, " ")
			.replace(/[_|~*"“”"']+/g, " ")
			.replace(/[()[\]{}【】]/g, " ")
			.replace(/\s+/g, " ")
			.replace(/^\s*\d{1,3}\s*[-–—.]\s*(?=\D)/, "")
			.replace(/^[\s\-–—:]+|[\s\-–—:]+$/g, "")
			.slice(0, 90) || "この曲"
	);
}

const speakableTime = (date = new Date(), inEnglish = false) => {
	const hours = date.getHours();
	const minutes = date.getMinutes();
	return inEnglish
		? `${hours % 12 || 12}${minutes ? " " + String(minutes).padStart(2, "0") : " o'clock"}${hours < 12 ? " AM" : " PM"}`
		: `${hours < 12 ? "午前" : "午後"}${hours % 12}時${minutes ? minutes + "分" : ""}`;
};

// How the hour is greeted, from the hour each greeting starts at.
const MC_GREETINGS = {
	radio: [
		[0, "まだ起きてるそこのあなた、最高です"],
		[5, "グッドモーニング"],
		[11, "ハロー、調子どう？"],
		[18, "グッドイブニング"],
	],
	sound: [
		[0, "真夜中の宇宙へようこそ"],
		[5, "朝から低音、浴びてくか"],
		[11, "昼間っから、鳴らしていくぞ"],
		[18, "今夜も集まったな"],
	],
	english: [
		[0, "To everyone still up tonight"],
		[5, "Good morning, good morning"],
		[11, "Good afternoon, people"],
		[18, "Good evening, massive"],
	],
};

const greetingFor = (hour = new Date().getHours(), style = "radio") =>
	(MC_GREETINGS[style] ?? MC_GREETINGS.radio).findLast(([from]) => from <= hour)[1];

// What the MC says, by style and occasion. A phrase whose {slot} has nothing to say is left out of the draw. `hook`, the
// credit and `tail` make the words of a song that comes on, so that few of them come twice.
const MC_PHRASES = {
	radio: {
		open: [
			"{greet}！ {show}、スタート！ ボリューム、ちょっと上げてもらっていい？ 一曲目、{by}！",
			"{greet}！ お待たせしました、{show}！ ここから先は、音楽まかせ。まずはこれ、{by}！",
			"{show}、オンエア！ {greet}！ 肩の力、抜いてこう。いくよ、{by}！",
		],
		greet: ["{greet}！ {show}、スタート！", "お待たせしました、{show}！ {greet}！"],
		hook: [
			"さあ、次いこう！",
			"これ、待ってたでしょ？",
			"はい、来た来た！",
			"ここで、この一曲！",
			"耳、貸して！",
			"いい流れ、できてます！",
			"そのまま、そのまま！",
			"このつなぎ、気持ちいいね！",
		],
		credit: ["{by}！", "かかってるのは、{by}！", "お届けするのは、{by}！", "この曲、{by}！"],
		tail: [
			"ボリューム上げて、どうぞ！",
			"体、揺らしてって！",
			"最後まで、ゆるっといこう。",
			"一緒に、乗ってこう！",
			"手、止めて聴いちゃって！",
		],
		back: ["いま聴いてもらったのが、{prev}。からの、{by}！", "{prev}から、つないで、{by}！"],
		faster: ["ここから、上げてくよ！ BPM {bpm}、{by}！", "ギア、一段上げます！ {by}！"],
		slower: ["ちょっとテンポ落として、ゆらゆらいこう。{by}。", "ここらで、深呼吸。BPM {bpm}、{by}。"],
		next: [
			"このあと、{next}！ まだ離れないでよ！",
			"次、{next}！ チャンネル、そのまま！",
			"飲み物、今のうち！ このあとは、{next}！",
		],
		id: ["いま聴いてるのは、{show}！", "{show}！ まだまだ、続くよ！", "{show}、いい音だけ、つないでます！"],
		time: ["時計は、{time}！", "{time}、回りました！", "ただいま、{time}！ まだまだ、いくよ！"],
		shout: ["ここ、好き！", "いいねえ！", "気持ちいい！", "はい、乗ってこう！"],
		end: [
			"{show}、今日はここまで！ 一緒に聴いてくれて、ほんとにありがとう！ また、ここで会おう！",
			"そろそろ、時間です！ {show}、最後の一曲、かけっぱなしでお別れ！ じゃあ、またね！",
		],
	},
	sound: {
		open: [
			"ヨー、ヨー、ヨー！ {show}、ただいま参上！ {greet}！ 一発目、いくぞ！ {by}！",
			"マイクチェック、ワン、ツー！ {show}！ {greet}！ スピーカーの前、集まれ！ {by}！",
			"レディ、オア、ノット！ {show}、鳴らすぞ！ まずは挨拶がわりに、{by}！",
		],
		greet: ["ヨー、ヨー、ヨー！ {show}、ただいま参上！ {greet}！", "マイクチェック、ワン、ツー！ {show}、鳴らすぞ！"],
		hook: [
			"フォワード！",
			"来た来た来た！",
			"手ぇ上げろ！",
			"ワゴワン！",
			"まだまだ、いけるだろ！",
			"セレクター、ラン・イット！",
			"逃がさねえぞ！",
			"もう一丁！",
			"ついてこいよ！",
		],
		credit: ["{by}！", "{by}、行くぞ！", "食らえ、{by}！", "こいつは、{by}！"],
		tail: [
			"ビッグチューン！",
			"ライター、上げろ！",
			"低音、浴びてけ！",
			"跳べ、跳べ、跳べ！",
			"腰、入れてけ！",
			"スピーカー、揺らせ！",
		],
		back: ["{prev}から、ノンストップ！ {by}！", "ビッグアップ、{prev}！ 続けて、{by}！"],
		faster: ["ギア上げるぞ！ BPM {bpm}！ {by}！", "火ぃつけろ！ {by}！"],
		slower: ["落とすぞ、ベース聴け！ {by}！", "重たいの、いくぞ！ BPM {bpm}！ {by}！"],
		next: [
			"次の弾は、{next}！ 構えとけ！",
			"トイレ行くなよ！ 次、{next}！",
			"まだまだ、帰さねえぞ！ このあと、{next}！",
		],
		id: ["鳴らしてるのは、{show}！", "{show}！ サウンド、止めるな！", "ディス・イズ、{show}！"],
		time: ["{time}！ 夜は、これから！", "時計見るな！ {time}だ！", "{time}！ まだまだ、終わらねえぞ！"],
		shout: ["ブヤカ！", "ビッグアップ！", "リディム、聴け！", "オーライ！", "もっと来い！", "いいぞ、いいぞ！"],
		end: [
			"{show}、ここまで！ 最後までいたやつ、全員ビッグアップ！ ワン、ラブ！",
			"ラストだ！ {show}、ありがとな！ 気ぃつけて帰れよ！ リスペクト！",
		],
	},
	english: {
		open: [
			"Yes, yes, yes! {greet}! This is {show}, live and direct! First tune, {by}!",
			"Mic check, one, two! {show} is in the building! Turn it up! {by}!",
		],
		greet: ["Yes, yes, yes! {greet}! This is {show}!", "Mic check, one, two! {show}, live and direct!"],
		hook: [
			"Hold tight!",
			"Here we go!",
			"Run it, selector!",
			"Forward!",
			"Oh, you know this one!",
			"Don't stop now!",
		],
		credit: ["{by}!", "This one's {by}!", "That's {by}!"],
		tail: ["Big tune!", "Turn it up!", "Feel that bass!", "Move something!", "Lighters up!"],
		back: ["That was {prev}! Straight into {by}!", "Big up {prev}! Now, {by}!"],
		faster: ["Picking up the pace! {bpm} BPM! {by}!", "Let's go up a gear! {by}!"],
		slower: ["Slow it down, easy now. {by}.", "Nice and heavy, {bpm} BPM. {by}."],
		next: ["Don't go anywhere! Next up, {next}!", "Coming in hot, {next}! Stay locked!"],
		id: ["You're locked in to {show}!", "{show}! Nothing but music!"],
		time: ["It's {time}, and we're just warming up!", "{time} on the clock!"],
		shout: ["Big up!", "Wheel and come again!", "Yes, selector!", "Feel it!"],
		end: ["That's it from {show}! Big up everyone who stayed! One love!", "Last one! {show}, signing off! Respect!"],
	},
};

/** The first texts of the one-touch buttons, by style. */
const MC_QUICK = {
	radio: [
		"ボリューム、上げてこう！",
		"いい感じ！ このままいくよ！",
		"初めましての人も、ゆっくりしてって！",
		"最高の時間を、ありがとう！",
	],
	sound: ["騒げ、騒げ！", "手ぇ上げろ！ もっと高く！", "まだまだ、いけるか！", "全員、ビッグアップ！"],
	english: ["Make some noise!", "Hands up! Higher!", "Are you ready?", "Big up everybody!"],
};

const speakableCredit = (song, inEnglish) => {
	const artist = speakableTitle(song.artist || "");
	let title = speakableTitle(song.name);
	if (!song.artist) return title;
	if (title.toLowerCase().startsWith(artist.toLowerCase()))
		title = title.slice(artist.length).replace(/^\s*[-–—:]\s*/, "") || title;
	return inEnglish ? `${title} by ${artist}` : `${artist}で、${title}`;
};

const slotsOf = ({ song, next, prev } = {}) => {
	const settings = mcSettings();
	const inEnglish = settings.style === "english";
	const credit = (of) => (of ? speakableCredit(of, inEnglish) : "");
	return {
		show: settings.name,
		time: speakableTime(new Date(), inEnglish),
		greet: greetingFor(undefined, settings.style),
		title: song ? speakableTitle(song.name) : "",
		artist: song?.artist ? speakableTitle(song.artist) : "",
		by: credit(song),
		next: credit(next),
		prev: credit(prev),
		bpm: song ? String(Math.round(songFacts(song).bpm || song.bpm || 0) || "") : "",
	};
};

const fillPhrase = (phrase, about) => {
	const slots = slotsOf(about);
	return phrase.replace(/\{(\w+)\}/g, (x, slot) => slots[slot] ?? x);
};

// Draws a phrase that can be filled and was not said lately.
function pickPhrase(kind, about) {
	const slots = slotsOf(about);
	const phrases = MC_PHRASES[mcSettings().style]?.[kind] ?? MC_PHRASES.radio[kind];
	const fit = phrases.filter((phrase) => [...phrase.matchAll(/\{(\w+)\}/g)].every(([, slot]) => slots[slot]));
	const lately = (mcState.lately[kind] ??= []);
	const fresh = fit.filter((phrase) => !lately.includes(phrase));
	const phrase = (fresh.length ? fresh : fit)[Math.floor(Math.random() * (fresh.length || fit.length))] ?? "";
	lately.push(phrase);
	while (lately.length > phrases.length / 2) lately.shift();
	return fillPhrase(phrase, about);
}

// Words for a song that comes on after `prev`: about the tempo when it changes much, what was heard, or a hook and the credit.
function presentSong(song, prev) {
	const about = { song, prev };
	const tempoOf = (of) => (of ? songFacts(of).bpm || of.bpm || 0 : 0);
	const change = tempoOf(prev) ? tempoOf(song) / tempoOf(prev) : 1;
	const chance = Math.random();
	if (chance < 0.6 && change > 1.05 && change < 1.5) return pickPhrase("faster", about);
	if (chance < 0.6 && change < 0.95 && change > 0.67) return pickPhrase("slower", about);
	if (prev && chance < 0.3) return pickPhrase("back", about);
	return [
		chance < 0.8 && pickPhrase("hook", about),
		pickPhrase("credit", about),
		chance > 0.45 && pickPhrase("tail", about),
	]
		.filter(Boolean)
		.join(" ");
}

// The words for a song coming on: the script written for it, else phrases, now and then with the time.
function introFor(song, next, prev) {
	const settings = mcSettings();
	const own = settings.songs[songKey(song)] ?? settings.songs[song.id];
	const out = [];
	if (!mcState.count) out.push(pickPhrase(own ? "greet" : "open", { song }));
	else if (!own) out.push(presentSong(song, prev));
	if (own) out.push(fillPhrase(own, { song, next, prev }));
	if (mcState.count && settings.time && mcState.count % 4 === 2) out.unshift(pickPhrase("time"));
	return out.join(" ");
}
