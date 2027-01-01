// Folders outside Music: the one a person chose in the Mac's own window is read, nothing above or beside it, and nothing any
// more once it was taken back. The window itself never opens here: a small program answers in its place.
import assert from "node:assert/strict";
import {
	chmodSync,
	mkdirSync,
	mkdtempSync,
	realpathSync,
	renameSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, it } from "node:test";

const root = realpathSync(mkdtempSync(join(tmpdir(), "101-chosen-")));
const [chooser, home, music, usb] = ["chooser", "home", "Music", "usb"].map((name) => join(root, name)) as [
	string,
	string,
	string,
	string,
];
// Read as the modules load: nothing of this Mac's own is touched, and its window never opens.
Object.assign(process.env, { STUDIO101_HOME: home, STUDIO101_CHOOSER: chooser, XDG_MUSIC_DIR: music });
const { chooseFolder, givenFolders, takeFolderBack } = await import("./chosen-folders.ts");
const { musicFolder, musicPiece, musicSongPath, musicTargets, taggedSongPath } = await import("./music-folder.ts");

/** What the person does in the Mac's window: chooses `path`, or cancels. */
const answers = (path: string) => {
	writeFileSync(chooser, `#!/bin/sh\nprintf '%s\\n' '${path}'\n`);
	chmodSync(chooser, 0o755);
};
const chosen = async (path: string) => {
	answers(path);
	const choice = await chooseFolder("open", "ja");
	assert.equal(choice.state, "done");
	return choice.state === "done" ? choice.folder.at : "";
};
beforeEach(() => {
	for (const folder of [home, music, usb, `${usb} 2`]) rmSync(folder, { recursive: true, force: true });
	mkdirSync(join(music, "dub"), { recursive: true });
	mkdirSync(join(usb, "Crates", "Roots"), { recursive: true });
	mkdirSync(`${usb} 2`);
	writeFileSync(join(usb, "Crates", "one.mp3"), "one");
	writeFileSync(join(usb, "Crates", "Roots", "two.mp3"), "two");
	writeFileSync(join(usb, "Crates", "notes.txt"), "secret");
	writeFileSync(join(usb, "above.mp3"), "secret");
	writeFileSync(join(`${usb} 2`, "near.mp3"), "secret");
	symlinkSync(join(usb, "above.mp3"), join(usb, "Crates", "way-out.mp3"));
});
after(() => rmSync(root, { recursive: true }));

it("reads the songs of a chosen folder, also those further down", async () => {
	const at = await chosen(join(usb, "Crates/"));
	assert.deepEqual(await musicFolder(at), {
		dirs: ["Roots"],
		files: [{ name: "one.mp3", size: 3, type: "audio/mpeg" }],
	});
	assert.equal(atob((await musicPiece(`${at}/Roots/two.mp3`, 0)).base64), "two");
	assert.deepEqual(
		(await musicTargets(at)).map(({ name }) => name),
		["one", "two"],
	);
});

it("reads nothing above or beside it, and nothing but songs", async () => {
	const at = await chosen(join(usb, "Crates"));
	for (const path of [
		`${at}/../above.mp3`,
		`${at}/way-out.mp3`,
		`${at}/notes.txt`,
		`${at}/../../usb 2/near.mp3`,
		`${at} 2/near.mp3`,
		join(usb, "above.mp3"),
		join(usb, "Crates", "one.mp3"),
		"/one.mp3",
		"//Crates/one.mp3",
	])
		await assert.rejects(musicPiece(path, 0), /no such folder or song/, path);
	for (const path of [`${at}/..`, usb, "/"]) await assert.rejects(musicFolder(path), /no such/, path);
});

it("reads nothing of a folder any more once it was taken back", async () => {
	const at = await chosen(join(usb, "Crates"));
	const [folder] = await givenFolders();
	assert.ok(folder);
	assert.deepEqual([folder.name, folder.path, folder.here], ["Crates", join(usb, "Crates"), true]);
	assert.deepEqual(await takeFolderBack(folder.id), []);
	await assert.rejects(musicFolder(at), /no such/);
	assert.equal(await chosen(join(usb, "Crates")), at, "chosen again, its songs are the same ones");
});

it("keeps the list to this person", async () => {
	await chosen(join(usb, "Crates"));
	assert.equal(statSync(join(home, "folders.json")).mode & 0o777, 0o600);
});

it("allows nothing by a list that was written by hand or damaged", async () => {
	await chosen(join(usb, "Crates"));
	for (const text of [JSON.stringify([{ id: "x", path: usb }]), '[{"id":', "null"]) {
		writeFileSync(join(home, "folders.json"), text);
		assert.deepEqual(await givenFolders(), []);
	}
});

it("knows a folder that is away, and reads it again when it is back", async () => {
	const at = await chosen(join(usb, "Crates"));
	renameSync(usb, `${usb} out`);
	assert.equal((await givenFolders())[0]?.here, false);
	await assert.rejects(musicFolder(at), /its drive is out/);
	// Something else in its place that leads elsewhere is not the folder that was chosen.
	mkdirSync(usb);
	symlinkSync(`${usb} 2`, join(usb, "Crates"));
	assert.equal((await givenFolders())[0]?.here, false);
	await assert.rejects(musicPiece(`${at}/near.mp3`, 0), /no such/);
	rmSync(usb, { recursive: true });
	renameSync(`${usb} out`, usb);
	assert.equal((await musicFolder(at)).files.length, 1);
});

it("changes nothing when the person cancels", async () => {
	answers("");
	assert.deepEqual(await chooseFolder("open", "en"), { state: "none" });
	assert.deepEqual(await givenFolders(), []);
});

it("refuses a folder that holds all a person has", async () => {
	for (const path of ["/", homedir(), "/Users"]) {
		answers(path);
		await assert.rejects(chooseFolder("open", "ja"), /more than songs/, path);
	}
	assert.deepEqual(await givenFolders(), []);
});

it("names a folder within Music, or within one allowed already, as part of that", async () => {
	assert.equal(await chosen(join(music, "dub")), "dub");
	assert.deepEqual(await givenFolders(), []);
	const at = await chosen(join(usb, "Crates"));
	assert.equal(await chosen(join(usb, "Crates", "Roots")), `${at}/Roots`);
	assert.equal((await givenFolders()).length, 1);
});

it("closes a window nobody answers when it is asked to", async () => {
	writeFileSync(chooser, "#!/bin/sh\nexec sleep 600\n");
	chmodSync(chooser, 0o755);
	const open = chooseFolder("open", "ja");
	assert.deepEqual(await chooseFolder("stop", "ja"), { state: "none" });
	assert.deepEqual(await open, { state: "none" });
	assert.deepEqual(await chooseFolder("wait", "ja"), { state: "none" });
});

it("reads a chosen folder and writes no tags there", async () => {
	const at = await chosen(join(usb, "Crates"));
	assert.equal(await musicSongPath(`${at}/one.mp3`), join(usb, "Crates", "one.mp3"));
	await assert.rejects(taggedSongPath(`${at}/one.mp3`), /in Music only/);
});
