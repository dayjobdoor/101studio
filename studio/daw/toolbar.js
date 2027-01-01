// Wires the DAW's toolbar buttons and selects.

$("dDeckA").onclick = () => mixToDeck(deckA);
$("dDeckB").onclick = () => mixToDeck(deckB);
$("dPlay").onclick = () => (daw.playing ? stopDaw() : playDaw());

$("dRew").onclick = () => {
	daw.pos = 0;
	daw.scroll = 0;
	if (daw.playing) playDaw(0);
	renderDaw();
};

$("dMet").onclick = () => {
	daw.metro = !daw.metro;
	setPressed($("dMet"), daw.metro);
};

$("dLoop").onclick = () => {
	daw.loop = !daw.loop;
	if (!daw.loop) daw.lr = null;
	if (daw.playing) playDaw(dawPosition());
	renderDaw();
};

$("dBpm").onchange = (event) => {
	const value = parseFloat(event.target.value);
	if (value >= 60 && value <= 200) commit({ bpm: value });
	else {
		showToast("BPM は 60 から 200 の間で入れてください。", true);
		renderDaw();
	}
};

// Tap tempo: the middle one of the last gaps between taps, so that one uneven tap changes nothing. Saved when the tapping stops.
const tempoTaps = { times: [], timer: 0 };

function tappedTempo(times) {
	const gaps = times.slice(1).map((time, i) => time - times[i]);
	gaps.sort((one, other) => one - other);
	const middle = gaps.length >> 1;
	const gap = gaps.length % 2 ? gaps[middle] : (gaps[middle - 1] + gaps[middle]) / 2;
	let bpm = 60000 / gap;
	while (bpm < 60) bpm *= 2;
	while (bpm > 200) bpm /= 2;
	return Math.round(bpm);
}

$("dTap").onpointerdown = (event) => {
	tempoTaps.times = [...tempoTaps.times.slice(-8), event.timeStamp];
	clearTimeout(tempoTaps.timer);
	const { length } = tempoTaps.times;
	$("dTap").textContent = length < 4 ? `あと${4 - length}` : "タップ";
	if (length >= 4) $("dBpm").value = tappedTempo(tempoTaps.times);
	tempoTaps.timer = setTimeout(() => {
		$("dTap").textContent = "タップ";
		if (tempoTaps.times.length >= 4) commit({ bpm: tappedTempo(tempoTaps.times) });
		tempoTaps.times = [];
	}, 1500);
};
$("dTap").onclick = (event) => event.preventDefault(); // Within the BPM's label, a click would open the field.

document.querySelectorAll("[data-v]").forEach(
	(button) =>
		(button.onclick = () => {
			daw.view = button.dataset.v;
			renderDaw();
		}),
);

/** The buttons a narrow bar has no room for stand in its menu as well. */
for (const button of document.querySelectorAll("[data-press]")) button.onclick = () => $(button.dataset.press).click();

$("dTrk").onclick = () => {
	const [id, newTrack] = createTrack("トラック " + (tracks().length + 1));
	daw.trk = id;
	commit({ ["trk:" + id]: newTrack });
};

$("dNotes").onclick = () => addClip({ t: "notes", sound: "lead", bars: 1, notes: [] }, 4, "メロディ");
$("dFile").onclick = () => $("dFileIn").click();

$("dFileIn").onchange = (event) => {
	const file = event.target.files[0];
	event.target.value = "";
	if (file) placeFile(file, placeAudioClip);
};

$("dFilm").onclick = () => {
	filmSettings.what = "daw";
	openVisuals();
	openFilmPanel();
};

$("dChord").onclick = () => ($("fine").hidden || finePanel.key !== "chord" ? openChordPanel() : closeFinePanel());

$("dAuto").append(
	el("option", { value: "", textContent: "オートメーション" }),
	...Object.entries(AUTOMATION_TARGETS).map(([key, value]) => el("option", { value: key, textContent: value.l })),
);

$("dAuto").onchange = (event) => {
	daw.auto = event.target.value || null;
	setPressed($("dAuto"), !!daw.auto);
	needsRedraw = true;
	if (daw.auto)
		showToast(
			`「${AUTOMATION_TARGETS[daw.auto].l}」の線を描けます。押すと点、引っ張ると変化、ダブルクリックで消えます。`,
		);
};
