// The song's name: shown in the DAW's bar, changed there, and carried by every file the song leaves the studio as.

/** What a song is called that nobody has named, in either language: another browser may have kept it. */
const NO_SONG_NAME = /^(名前のない曲|Untitled song)$/;

/** The song's name; else the title typed for its last export; "" when it has neither. */
const songTitle = () => {
	const { name = "" } = project.proj ?? {};
	return (NO_SONG_NAME.test(name) ? "" : name) || project.out?.title || "";
};

/** How a file of the song is called, without its ending: by the time as long as the song has no name. */
const songFileName = (nameless = "DTM") =>
	(songTitle() || `${nameless} ${timestamp()}`).replace(/[/\\:]/g, "-").slice(0, 120);

/** Names the song in work. A title typed for an earlier export gives way: the next one carries the new name. */
async function renameSong(typed) {
	const name = typed.trim().slice(0, 60);
	if (!name || name === songTitle()) return;
	const { title, ...tags } = project.out ?? {};
	await commit({ proj: { ...songInWork(), name }, ...(title ? { out: tags } : {}) }, false);
	try {
		if (project["proj:" + project.proj?.id]) await saveProject();
	} catch (error) {
		showToast("保存できませんでした。" + error.message, true);
	}
}

function renderSongName() {
	const title = songTitle();
	$("dName").textContent = title || "曲の名前";
	$("dName").ariaLabel = title ? `曲の名前: ${title}` : "曲に名前を付ける";
	$("dName").classList.toggle("none", !title);
}

$("dName").onclick = () =>
	openNumberInput($("dName"), songTitle(), (typed) => renameSong(typed).then(renderSongName), {
		ariaLabel: "曲の名前",
		className: "typein name",
		width: 240,
		left: $("dName").getBoundingClientRect().left,
		maxLength: 60,
	});
