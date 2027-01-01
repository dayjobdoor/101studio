// The dialog that corrects a song's BPM and beat positions by tapping.

let gridDraft = null;
let gridTaps = [];
/** Only what was done in this window is taken back in it. */
let gridStepsBefore = 0;
const showGridStep = () => ($("gBack").disabled = djSteps.done.length <= gridStepsBefore);

function openGridEditor(deck) {
	gridDraft = deck;
	gridTaps = [];
	$("gName").textContent = `デッキ${deck.id}: ${deck.track.name}`;
	$("gBpm").value = deck.bpm;
	$("gTap").textContent = "叩く";
	gridStepsBefore = djSteps.done.length;
	showGridStep();
	$("grid").showModal();
	$("gTap").focus();
}

$("gTap").onpointerdown = $("gTap").onkeydown = (event) => {
	if (event.type === "keydown" && (event.repeat || (event.key !== " " && event.key !== "Enter"))) return;
	event.preventDefault();
	if (!gridDraft.playing) {
		showToast("先に曲を再生してください。", true);
		gridDraft.play();
		gridTaps = [];
		return;
	}
	const position = gridDraft.heard();
	if (gridTaps.length && (position < gridTaps.at(-1) || position - gridTaps.at(-1) > 2.2)) gridTaps = [];
	gridTaps.push(position);
	if (gridTaps.length > 16) gridTaps.shift();
	const tapCount = gridTaps.length;
	$("gTap").textContent = tapCount < 4 ? `あと ${4 - tapCount} 回` : `叩く（${tapCount} 回）`;
	if (tapCount >= 4) {
		clearTimeout(gridTaps.timer);
		let sumX = 0;
		let sumY = 0;
		let sumXX = 0;
		let sumXY = 0;
		gridTaps.forEach((y, x) => {
			sumX += x;
			sumY += y;
			sumXX += x * x;
			sumXY += x * y;
		});
		const beatSeconds = (tapCount * sumXY - sumX * sumY) / (tapCount * sumXX - sumX * sumX);
		const firstBeat = (sumY - beatSeconds * sumX) / tapCount;
		$("gBpm").value = (60 / beatSeconds).toFixed(1);
		// The deck that was tapped for: by the time the taps are taken, the editor may show the other one.
		const deck = gridDraft;
		gridTaps.timer = setTimeout(
			() =>
				saveGrid(deck, 60 / beatSeconds, firstBeat + beatSeconds * (tapCount - 1), 1).then(() => {
					if (gridDraft === deck) $("gBpm").value = deck.bpm;
					showToast(`BPM を ${Math.round(deck.bpm)} に合わせました。`);
				}),
			900,
		);
	}
};

$("gBpm").onchange = (event) => {
	const value = parseFloat(event.target.value);
	const deck = gridDraft;
	// A song of wandering tempo has its beats found anew, which takes a moment: the field follows when that is done.
	if (value >= 40 && value <= 220)
		saveGrid(deck, value, deck.beats ? deck.heard() : deck.off).then(() => {
			if (gridDraft === deck) event.target.value = deck.bpm;
		});
	else showToast("BPM は 40 から 220 の間で入れてください。", true);
	event.target.value = gridDraft.bpm;
};

document.querySelectorAll("[data-x]").forEach(
	(button) =>
		(button.onclick = () => {
			const value = gridDraft.bpm * button.dataset.x;
			if (value < 40 || value > 220) {
				showToast("BPM が 40 から 220 の範囲を外れます。", true);
				return;
			}
			saveGrid(gridDraft, value, gridDraft.beats ? gridDraft.heard() : gridDraft.off).then(
				() => ($("gBpm").value = gridDraft.bpm),
			);
		}),
);

$("gOne").onclick = () => {
	saveGrid(gridDraft, gridDraft.bpm, gridDraft.heard(), 4);
	showToast("今の位置を小節の頭にしました。");
};

$("gBack").onclick = async () => {
	await undoDjStep();
	$("gBpm").value = gridDraft.bpm;
	showGridStep();
};

$("gX").onclick = () => $("grid").close();

closeOutside($("grid"));
