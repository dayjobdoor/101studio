// Earlier versions of the song in work, for going back further than undo does: one is kept by itself while the song changes,
// and whenever the person asks. `ver:<song>` [{id, at, name, bpm, tracks, clips}] is the list; the versions are files here.

const VERSION_EVERY = 10 * 60_000;
const VERSIONS_KEPT = 30;
/** From this many characters on, the project (`PROJECT_MAX`) makes room: other songs keep only so many unnamed versions. */
const PROJECT_IS_LARGE = 750_000;
const VERSIONS_OF_OTHERS = 5;
const versionState = { kept: null, at: Date.now(), edits: 0, failed: false };

const songVersions = (songId = project.proj?.id) => project["ver:" + songId] ?? [];

/** Keeps the song as it is now. Those without a name make room for newer ones; named ones stay until deleted. */
async function keepVersion(name = "") {
	if (!pi.files) throw new Error("版を残せるのは、Pi のプラグイン版だけです");
	const songId = await idOfSongInWork();
	if (!songId) throw new Error("曲の一覧に書き込めませんでした。");
	const text = songAsText();
	const id = createId();
	await pi.files.put(
		{ id: "ver:" + id, name: name || projectName(), type: "application/json", use: "project" },
		new Blob([text], { type: "application/json" }),
	);
	const version = { id, at: Date.now(), name, bpm: projectBpm(), tracks: tracks().length, clips: clips().length };
	const list = [version, ...songVersions(songId)];
	const dropped = list.filter((one) => !one.name).slice(VERSIONS_KEPT);
	if (!(await commit({ ["ver:" + songId]: list.filter((one) => !dropped.includes(one)) }, false))) {
		await pi.files.remove("ver:" + id).catch(() => {});
		throw new Error("版の一覧に書き込めませんでした。");
	}
	for (const old of dropped) await pi.files.remove("ver:" + old.id).catch(() => {});
	Object.assign(versionState, { kept: text, at: Date.now(), edits: songEdits });
	await makeRoom();
	return version;
}

/**
 * The lists of songs and versions grow by themselves, and a full project takes no change at all. When it gets large, the
 * oldest unnamed versions of the songs that are not in work go; what has a name stays, and so does every song.
 */
async function makeRoom() {
	if (JSON.stringify(project).length < PROJECT_IS_LARGE) return;
	const changes = {};
	const gone = [];
	for (const [key, versions] of Object.entries(project)) {
		if (!key.startsWith("ver:") || key === "ver:" + songInWorkId()) continue;
		const old = versions.filter((one) => !one.name).slice(VERSIONS_OF_OTHERS);
		if (!old.length) continue;
		changes[key] = versions.filter((one) => !old.includes(one));
		gone.push(...old);
	}
	if (!gone.length || !(await commit(changes, false))) return;
	for (const { id } of gone) await pi.files.remove("ver:" + id).catch(() => {});
}

/** Puts a version back. The song as it was before is kept first, and undo takes the change back as well. */
async function restoreVersion(version) {
	const blob = await pi.files.get("ver:" + version.id);
	if (!blob) throw new Error("この版は、別のブラウザか端末に保存されています");
	const text = await blob.text();
	await finishTakes();
	if (!isProjectEmpty() && songAsText() !== text) await keepVersion();
	await swapProject(JSON.parse(text), "前の版に戻す");
	Object.assign(versionState, { kept: text, at: Date.now(), edits: songEdits });
}

async function removeVersion(version, songId = project.proj?.id) {
	const left = songVersions(songId).filter((one) => one.id !== version.id);
	await commit({ ["ver:" + songId]: left.length ? left : null }, false);
	await pi.files.remove("ver:" + version.id).catch(() => {});
}

/** Counts from the song as it is now: another one was opened, and is not to be kept for being different from the last. */
const watchVersionsFromHere = () =>
	Object.assign(versionState, { kept: songAsText(), at: Date.now(), edits: songEdits });

/**
 * Whether this page has changed the song for long enough to keep it again. A song that was only opened is not kept, nor
 * one that another page changed: each page that is open would keep a version of its own, in its own browser.
 */
function versionDue(now = Date.now()) {
	const text = songAsText();
	versionState.kept ??= text;
	const isChangedHere = songEdits !== versionState.edits && text !== versionState.kept;
	return !isProjectEmpty() && isChangedHere && now - versionState.at >= VERSION_EVERY;
}

/** Keeps a version when one is due. That it could not is said once, not every ten minutes, until one is kept again. */
async function keepDueVersion() {
	if (!booted || !pi.files || daw.playing || samplerState.playing || recording || !versionDue()) return;
	versionState.at = Date.now();
	try {
		await keepVersion();
		versionState.failed = false;
	} catch (error) {
		if (!versionState.failed) showToast("前の版を自動で残せませんでした。" + error.message, true);
		versionState.failed = true;
	}
}
setInterval(keepDueVersion, 30_000);

function openVersionPanel() {
	const list = el("div", { className: "vers" });
	let drawn = "";
	const draw = () => {
		const versions = songVersions();
		const signature = JSON.stringify([project.proj?.id, versions]);
		if (signature === drawn) return;
		drawn = signature;
		list.replaceChildren(
			...(versions.length ? versions.map(versionRow) : [el("p", { className: "lb lvs" }, "まだ版はありません。")]),
		);
	};
	openFinePanel(
		"versions",
		"前の版",
		() => [
			fineGroup(
				"いまの曲",
				el("p", {
					className: "lb lvs",
					textContent:
						"曲を直している間、10分ごとに自動で残します。戻す前にも、いまの曲を残します。音のファイルは含みません。",
				}),
				el("button", { className: "wide", onclick: keepNamedVersion }, "名前を付けて、いま残す"),
			),
			fineGroup("残した版", list),
		],
		{ tick: draw },
	);
	draw();
}

function versionRow(version) {
	const when = new Date(version.at).toLocaleString(LOCALE, {
		month: "numeric",
		day: "numeric",
		hour: "2-digit",
		minute: "2-digit",
	});
	const back = async () => {
		try {
			await restoreVersion(version);
			showToast(`${when} の版に戻しました。戻す前の曲も残してあります。`);
		} catch (error) {
			showToast("戻せませんでした。" + error.message, true);
		}
	};
	const remove = async () => {
		if (await confirmDialog(`${when} の版を削除しますか？`, "削除する")) await removeVersion(version);
	};
	return el(
		"div",
		{ className: "ar" },
		el(
			"button",
			{ className: "arn", title: "この版に戻す", onclick: back },
			el("span", { textContent: version.name || when }),
			el("small", {
				textContent: `${version.name ? when + " · " : ""}${Math.round(version.bpm)} BPM · ${version.tracks} トラック · ${version.clips} クリップ`,
			}),
		),
		el(
			"button",
			{ className: "x", ariaLabel: `${version.name || when} を削除`, title: "削除", onclick: remove },
			createIcon("del"),
		),
	);
}

/** Keeps the song as it is with one press (⌘S); a name can follow. */
async function keepVersionNow() {
	if (isProjectEmpty()) return showToast("まだ空です。残すものがありません。");
	try {
		const { id } = await keepVersion();
		const songId = songInWorkId();
		showToast("いまの曲を、版として残しました。", false, ["名前を付ける", () => nameVersion(songId, id)]);
	} catch (error) {
		showToast("残せませんでした。" + error.message, true);
	}
}

async function nameVersion(songId, id) {
	const name = await confirmDialog("この版の名前", "決定", "");
	if (!name?.trim()) return;
	const versions = songVersions(songId).map((one) =>
		one.id === id ? { ...one, name: name.trim().slice(0, 60) } : one,
	);
	await commit({ ["ver:" + songId]: versions }, false);
}

async function keepNamedVersion() {
	const usual = `版 ${songVersions().filter((one) => one.name).length + 1}`;
	const name = await confirmDialog("この版の名前", "残す", usual);
	if (name === false) return;
	try {
		await keepVersion(name.trim().slice(0, 60) || usual);
		showToast("いまの曲を、版として残しました。");
	} catch (error) {
		showToast("残せませんでした。" + error.message, true);
	}
}

$("hVer").onclick = () => ($("fine").hidden || finePanel.key !== "versions" ? openVersionPanel() : closeFinePanel());
