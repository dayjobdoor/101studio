// What points at the sounds kept in this browser: for finding those nothing points at any more (of deleted clips and pads),
// and for saying which songs use one before it is deleted. Only a person can say whether a sound may go: an exported project
// or a song kept in another browser may still need it.

/** The songs and versions kept in this browser: [what the page calls it, its text]. */
async function keptSongs(rows) {
	const songs = [];
	for (const row of rows.filter((row) => row.use === "project")) {
		const name = row.id.startsWith("proj:") ? `作った曲「${project[row.id]?.name ?? row.name}」` : "曲の前の版";
		songs.push([name, (await (await pi.files.get(row.id))?.text()) ?? ""]);
	}
	return songs;
}

async function unusedSounds() {
	const rows = await pi.files.list();
	const kept = (await keptSongs(rows)).map(([, text]) => text);
	const texts = [JSON.stringify(project), JSON.stringify([undoStack, redoStack]), ...kept];
	// Sung phrases and spoken syllables have a rule of their own (`voice/singer.js`).
	return rows.filter(({ id, use }) => use === "clip" && !id.includes(":") && !texts.some((text) => text.includes(id)));
}

/** Where a sound is in use, as the page names the places: the song in work, saved songs, earlier versions. */
async function placesUsing(id) {
	const rows = pi.files ? await pi.files.list() : [];
	// The song in work is as the project has it, not as it was saved last.
	const others = await keptSongs(rows.filter((row) => row.id !== "proj:" + project.proj?.id));
	const places = [["今の曲", JSON.stringify(currentSongKeys())], ...others];
	return [...new Set(places.filter(([, text]) => text.includes(id)).map(([name]) => name))];
}

/** What to say before a sound is deleted that songs still use; nothing when none does. */
async function warningOfUse(id, name) {
	const places = await placesUsing(id);
	return places.length
		? `「${name}」は、${places.join("、")}で使っています。削除すると、そこでは鳴らなくなります。`
		: "";
}

$("bTidy").onclick = async () => {
	try {
		const rows = await unusedSounds();
		if (!rows.length) return showToast("使っていない音はありません。");
		const size = (rows.reduce((sum, row) => sum + row.size, 0) / 1e6).toFixed(1);
		const sure = await confirmDialog(
			`いまの曲、ほかの作った曲、前の版のどれも使っていない音が ${rows.length} 個（${size} MB）あります。この端末から消しますか？ 書き出したプロジェクトや、別のブラウザで作った曲で使っている音は、そちらで鳴らなくなります。元に戻せません。`,
			"消す",
		);
		if (!sure) return;
		// Something may have come into use again while the question was open.
		const still = new Set((await unusedSounds()).map((row) => row.id));
		const gone = rows.filter((row) => still.has(row.id));
		for (const row of gone) await pi.files.remove(row.id);
		showToast(`使っていない音を ${gone.length} 個消しました。`);
	} catch (error) {
		showToast("片付けられませんでした。" + error.message, true);
	}
};
