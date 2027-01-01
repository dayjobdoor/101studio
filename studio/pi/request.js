// "Ask Pi": writes a request with the page's context and hands it to Pi, or leaves it for an agent of the terminal.

/** What each page suggests asking for, and what Pi is told of the project's keys. */
const PAGE_REQUESTS = {
	dj: [
		"例: 深夜っぽいダークなテクノ、128 BPM",
		"dj-track-request",
		'change_state ops ["s",["track:<id>"],{id,name,bpm,key,kick,snare,clap,hat,open: 16-step strings of X x o ., bass/lead: arrays of MIDI notes or null per 16th, chords: one MIDI array per bar, sections?: [{bars,parts:[...]}]}]',
	],
	daw: [
		"例: 後半の前に2小節ドラムを抜いて",
		"daw-request",
		'project = saved keys. change_state: clip:<id> {trk,at,len,off,name,src} in beats, trk:<id> {name,ord,vol,pan,mute,solo}, bpm. src: {t:"part",track,part,duck} | {t:"notes",sound:lead|pluck|bass|pad,bars,notes:[[step,len,midi]]}',
	],
	pads: [
		"例: 跳ねるダンスホールのビートを組んで",
		"sampler-request",
		"project = saved keys. change_state: seq:<pad 0-31> a 64-char string of x and . (16 per bar), seqlen 1|2|4, swing 0-60, bpm, pad:<n> {name,src,vol,pitch,start,end,mode:one|gate|loop,rev}. Unset pads 0-12: kick snare clap hat open rim cowbell shaker tomL tomH sub siren horn",
	],
};

const REQUEST_IDEAS = {
	dj: [
		"今夜の流れに合う次の5曲を選んで並べて",
		"手持ちのリディムで、静かに始まって盛り上がる1時間の順番を考えて",
		"似た雰囲気の新しいリディムを1曲作って一覧に入れて",
	],
	daw: [
		"今のプロジェクトを DUB ミックスにして",
		"ベースラインをレゲエらしく作り直して",
		"イントロと間奏を足して3分の曲に仕上げて",
	],
	pads: [
		"跳ねるダンスホールのビートを組んで",
		"今のパターンに合う2つ目のパターンを B に作って",
		"ワンドロップの4小節を作って",
	],
	voice: ["今の歌詞の続きを、同じ音数で書いて", "この歌詞を英語とパトワ混じりに直す案を出して"],
	air: [
		"番組の台本を10本書いて。曲にまつわる確かな話だけで",
		"かける順番を決めて、曲ごとの紹介を書いて",
		"深夜向けの落ち着いた番組を始めて",
		"リスナーのお便りコーナーの進行を書いて",
	],
};

const describePageState = () =>
	currentPage === "dj" || currentPage === "air"
		? JSON.stringify(studioReport())
		: currentPage === "voice" && currentLyricId
			? `歌詞の id: ${currentLyricId}`
			: "";

const pageName = () =>
	({ dj: "DJ", daw: "DTM", pads: "サンプラー", voice: "声", air: "ラジオ" })[currentPage] || "ホーム";

const requestText = (prompt, inPi) =>
	inPi
		? prompt + (currentPage === "voice" && describePageState() ? `（${describePageState()}）` : "")
		: `101 Studio からの依頼（${pageName()}の画面）\n\n${prompt}\n\n道具: 101 Studio の MCP（status から）。つながっていなければ、端末の \`101 tools\` と \`101 call <道具> '<JSON>'\`。${describePageState() ? `\n今の様子: ${describePageState()}` : ""}`;

function openRequestDialog() {
	$("askC").replaceChildren(
		...(REQUEST_IDEAS[currentPage] || REQUEST_IDEAS.dj).map((idea) =>
			el("button", {
				className: "chip",
				textContent: idea,
				onclick: () => {
					$("want").value = idea;
					$("want").focus();
				},
			}),
		),
	);
	$("askD").showModal();
	$("want").focus();
}

async function sendRequest() {
	const prompt = $("want").value.trim();
	if (!prompt) {
		$("want").focus();
		showToast("してほしいことを書いてください。");
		return;
	}
	$("ask").disabled = true;
	const [, type, how] = PAGE_REQUESTS[currentPage] || PAGE_REQUESTS.dj;
	$("askD").close();
	try {
		if (pi.handOver) {
			await pi.handOver(requestText(prompt, true));
			$("want").value = "";
			showToast("Pi の入力欄に入れました。確かめて送ってください。");
			return;
		}
		await pi.send({
			type,
			prompt,
			...(currentPage === "dj"
				? { playing: window.dj.status() }
				: { project: projectKeysMatching(currentPage === "daw" ? /^(clip:|trk:|bpm)/ : /^(pad:|seq|swing|bpm)/) }),
			how,
		});
		$("want").value = "";
		showToast("Pi に頼みました。結果はこの画面に反映されます。");
	} catch {
		showToast("Pi に送れませんでした。もう一度お試しください。", true);
	} finally {
		$("ask").disabled = false;
	}
}

$("ask").onclick = sendRequest;
$("askF").hidden = !pi.desk;

/** Keeps the request until an agent of the terminal takes it. */
async function leaveRequest() {
	const request = $("want").value.trim();
	if (!request) {
		$("want").focus();
		showToast("してほしいことを書いてください。");
		return;
	}
	try {
		await callMac("airLeave", { text: requestText(request) });
		$("want").value = "";
		$("askD").close();
		showToast("依頼を預かりました。端末の AI に「スタジオの依頼をお願い」と伝えてください。");
	} catch {
		showToast("預けられませんでした。もう一度お試しください。", true);
	}
}
$("askF").onclick = leaveRequest;

$("askB").onclick = openRequestDialog;
$("askX").onclick = () => $("askD").close();

$("want").onkeydown = (event) => {
	if (event.key === "Enter" && !isConverting(event)) sendRequest();
};
