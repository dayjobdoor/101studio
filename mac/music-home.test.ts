import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, it } from "node:test";
import { musicHome } from "./music-home.ts";

const folder = mkdtempSync(join(tmpdir(), "101-home-"));
after(() => rmSync(folder, { recursive: true, force: true }));
const home = join(folder, "home");
const listed = join(home, ".config/user-dirs.dirs");
mkdirSync(join(home, ".config"), { recursive: true });
it("takes the music folder from the environment first", () => {
	writeFileSync(listed, 'XDG_MUSIC_DIR="$HOME/Listed"\n');
	assert.equal(musicHome({ XDG_MUSIC_DIR: "/Volumes/Records/" }, home), "/Volumes/Records");
	assert.equal(musicHome({ XDG_MUSIC: "$HOME/Tunes" }, home), join(home, "Tunes"));
});
it("takes the music folder from the XDG user directories without one there", () => {
	writeFileSync(listed, '# made by hand\nXDG_MUSIC_DIR="$HOME/Listed"\n');
	assert.equal(musicHome({}, home), join(home, "Listed"));
});
it("falls back to Music in the home folder", () => {
	writeFileSync(listed, 'XDG_MUSIC_DIR="$HOME"\n');
	assert.equal(musicHome({ XDG_MUSIC_DIR: "relative" }, home), join(home, "Music"));
});
