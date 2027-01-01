// Opens the fine settings that fit the current page and selection.

function openPageSettings() {
	if (visualState.on) return openVisualSettings();
	if (currentPage === "gear") return openMasterSettings();
	if (currentPage === "dj") return openDjSettings();
	if (currentPage === "air") return openMcSettings();
	if (currentPage === "pads") return openPadSettings();
	if (currentPage === "voice") {
		if (voicePage === "harp") return openHarpSettings();
		if (voicePage !== "train") showVoicePage("train");
		return openTrainingSettings();
	}
	if (daw.view === "dub") return openDubSettings();
	if ((daw.view || "edit") === "edit" && project["clip:" + daw.sel]) return openClipSettings();
	const id = tracks().some((track) => track.id === daw.trk) ? daw.trk : tracks()[0]?.id;
	if (id) openTrackSettings(id);
	else openMasterSettings();
}

$("fineB").onclick = () => ($("fine").hidden ? openPageSettings() : closeFinePanel());
$("vizF").onclick = openVisualSettings;
$("rTone").onclick = openClipSettings;
$("cMore").onclick = openClipSettings;
