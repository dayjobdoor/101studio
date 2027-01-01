// The Voice page: switches between lyrics, memos, training and the harmonica.

let voicePage = "lyric";

const showVoicePage = (page) => {
	if (voicePage === "lyric") saveLyric();
	if (page !== "train") {
		stopTraining();
		stopDiction();
	}
	if (page !== "harp") leaveHarp();
	voicePage = page;
	document.querySelectorAll("[data-vs]").forEach((button) => setPressed(button, button.dataset.vs === page));
	for (const x of ["lyric", "memo", "train", "harp"]) $("vs-" + x).hidden = x !== page;
	renderVoice();
};

document.querySelectorAll("[data-vs]").forEach((button) => (button.onclick = () => showVoicePage(button.dataset.vs)));

function renderVoice() {
	if (currentPage !== "voice") return;
	needsRedraw = true;
	if (voicePage === "lyric") renderLyrics();
	else if (voicePage === "memo") renderMemos();
	else if (voicePage === "harp") renderHarp();
	else if (trainingSide === "say") renderDiction();
	else renderTraining();
}

function drawVoice() {
	if (voicePage === "memo") drawNotes();
	else if (voicePage === "harp") drawHarp();
	else if (voicePage === "train" && trainingSide === "say") drawDiction();
	else if (voicePage === "train") {
		drawTraining();
		drawScores();
	}
}
