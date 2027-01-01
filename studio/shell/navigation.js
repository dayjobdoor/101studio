// Switches pages, and the help dialog.

function showPage(page) {
	if (currentPage === "gear" && page !== "gear") closeGearPage();
	if (currentPage === "pads" && page !== "pads") liftAllPads();
	currentPage = page;
	document.body.dataset.tab = page;
	for (const name of ["home", "dj", "daw", "pads", "voice", "air", "gear"]) $("v-" + name).hidden = name !== page;
	document.querySelectorAll("[data-go]").forEach((button) => {
		const on = button.dataset.go === page;
		setPressed(button, on);
		button.removeAttribute("aria-pressed");
		button.ariaSelected = String(on);
	});
	$("want").placeholder = (PAGE_REQUESTS[page] || PAGE_REQUESTS.dj)[0];
	if (page !== "voice") {
		stopTraining();
		stopDiction();
		leaveHarp();
		saveLyric();
	}
	renderDj();
	if (page === "dj") renderSongList();
	renderDaw();
	renderSampler();
	renderVoice();
	setPressed($("gearB"), page === "gear");
	if (page === "gear") renderRouting();
	if (page === "air") openRadio();
	if (page === "home") {
		lastHomeSignature = "";
		renderHome();
	}
}

document.querySelectorAll("[data-go]").forEach((button) => {
	button.onclick = () => showPage(button.dataset.go);
	// A browser keeps ⌘1 to ⌘6 for its own tabs.
	if (!IS_APP) button.title = button.title.replace("⌘", "⌃");
});

const showDjLower = (part) => {
	$("v-dj").dataset.low = part;
	document
		.querySelectorAll("[data-low]")
		.forEach((button) => button.tagName === "BUTTON" && setPressed(button, button.dataset.low === part));
	needsRedraw = true;
};

document
	.querySelectorAll("button[data-low]")
	.forEach((button) => (button.onclick = () => showDjLower(button.dataset.low)));
showDjLower("mix");

/** Opens the help of the page, or that of the page a heading of it belongs to, at the heading. */
function openHelp(heading = null) {
	const page = heading?.closest("[data-help]")?.dataset.help ?? currentPage;
	document.querySelectorAll("[data-help]").forEach((x) => (x.hidden = x.dataset.help !== page));
	showDialog($("help"));
	if (heading) $("help").scrollTop = heading.offsetTop - $("help").firstElementChild.offsetHeight - 16;
}
$("helpB").onclick = () => openHelp();

$("helpX").onclick = () => $("help").close();

closeOutside($("help"));

if (document.fullscreenEnabled ?? document.webkitFullscreenEnabled)
	$("full").onclick = () => {
		const page = document.documentElement;
		document.fullscreenElement || document.webkitFullscreenElement
			? (document.exitFullscreen || document.webkitExitFullscreen).call(document)
			: (page.requestFullscreen || page.webkitRequestFullscreen)
					.call(page)
					?.catch?.(() => showToast("この画面では全画面にできません。", true));
	};
else $("full").hidden = true;
