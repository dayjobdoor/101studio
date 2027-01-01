// The tuning dialog: the reference pitch and just intonation.

function renderTuning() {
	document
		.querySelectorAll("[data-a4]")
		.forEach((button) => setPressed(button, (project.a4 || 0) === +button.dataset.a4));
	$("tA").value = project.a4 || "";
	$("tFit").checked = project.fit !== 0;
	setPressed($("tJust"), project.just);
	$("tJust").textContent = project.just ? "純正律 オン" : "純正律 オフ";
	$("tRoot").value = project.root ?? "";
	$("tDecks").textContent = [deckA, deckB]
		.map((deck) => {
			if (!deck.track) return `${deck.id}: 曲なし`;
			const facts = deck.track.file ? songFacts(deck.track) : null;
			const own = facts?.tight > 0.22 ? 440 * 2 ** ((facts.cents || 0) / 1200) : null;
			return `${deck.id}: ${facts ? (own ? `もとは約 A=${own.toFixed(1)}` : "もとの基準音は不明（440 とみなす）") : "内蔵音源（440）"}${project.a4 ? ` → ${project.a4}` : ""}`;
		})
		.join("\n");
}

$("tuneB").onclick = () => {
	renderTuning();
	showDialog($("tune"));
};

$("tuneX").onclick = () => $("tune").close();
const setTune = (changes) => commit(changes, false).then(renderTuning);
document
	.querySelectorAll("[data-a4]")
	.forEach((button) => (button.onclick = () => setTune({ a4: +button.dataset.a4 || null })));

$("tA").onchange = (event) => {
	const value = parseFloat(event.target.value);
	if (value >= 415 && value <= 466) setTune({ a4: +value.toFixed(1) });
	else {
		showToast("基準音は 415 から 466 の間で入れてください。", true);
		renderTuning();
	}
};

$("tFit").onchange = (event) => setTune({ fit: event.target.checked ? 1 : 0 });
$("tJust").onclick = () => setTune({ just: project.just ? 0 : 1 });
$("tRoot").onchange = (event) => setTune({ root: event.target.value === "" ? null : +event.target.value });
