// Writes tags into a song of the music folder. A song's tags lie before its sound: only that head is ever replaced, and only
// by one that is a well-formed head itself. The sound after it is copied byte for byte and compared before the song takes
// its place. The old head is kept, so that it can be put back.
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import {
	access,
	copyFile,
	type FileHandle,
	mkdir,
	open,
	readdir,
	readFile,
	rename,
	rm,
	stat,
	writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, extname, join } from "node:path";
import { promisify } from "node:util";

const KEPT = process.env.STUDIO101_TAGS ?? join(homedir(), "Library/Application Support/101 Studio/tags");
const KEPT_EACH = 2;
/** Room for all kept heads: a tag with a picture may be a megabyte, and a shelf thousands of songs. */
const KEPT_ROOM = Number(process.env.STUDIO101_TAGS_ROOM ?? 2 * 1024 ** 3);
const HEAD_MOST = 32 * 1024 * 1024;

/** Whole pieces of a file from `at`, fewer bytes only at its end. */
async function bytesAt(file: FileHandle, at: number, length: number): Promise<Buffer> {
	const into = Buffer.alloc(length);
	const { bytesRead } = await file.read(into, 0, length, at);
	return into.subarray(0, bytesRead);
}

/** How long the head of an MP3 is, from its first ten bytes: 0 without an ID3v2 tag. */
function id3Length(start: Buffer): number {
	if (start.length < 10 || start.toString("latin1", 0, 3) !== "ID3") return 0;
	const [version = 0, , flags = 0] = start.subarray(3, 6);
	const size = start.subarray(6, 10);
	if (version < 2 || version > 4 || size.some((byte) => byte > 127)) throw new Error("its tag is damaged");
	const body = size.reduce((sum, byte) => sum * 128 + byte, 0);
	return 10 + body + (version === 4 && flags & 0x10 ? 10 : 0);
}

/** The blocks before a FLAC's sound: how long they are, and the first one, which describes the sound. */
async function flacHead(
	read: (at: number, length: number) => Promise<Buffer>,
): Promise<{ length: number; info: Buffer }> {
	if ((await read(0, 4)).toString("latin1") !== "fLaC") throw new Error("it is no FLAC file");
	let info: Buffer | undefined;
	for (let at = 4; at < HEAD_MOST; ) {
		const start = await read(at, 4);
		if (start.length < 4) break;
		const type = (start[0] ?? 0) & 127;
		const length = start.readUIntBE(1, 3);
		if (info === undefined) {
			if (type !== 0 || length !== 34) break;
			info = await read(at + 4, 34);
		}
		at += 4 + length;
		if ((start[0] ?? 0) & 128) return { length: at, info };
	}
	throw new Error("its head is damaged");
}

const headLength = async (kind: string, file: FileHandle): Promise<number> =>
	kind === ".mp3"
		? id3Length(await bytesAt(file, 0, 10))
		: (await flacHead((at, length) => bytesAt(file, at, length))).length;

/** Refuses a new head that is not whole, or one that says something else about the sound. */
async function check(kind: string, head: Buffer, file: FileHandle): Promise<number> {
	if (head.length > HEAD_MOST) throw new Error("the tag is too large");
	if (kind === ".mp3") {
		if (head.length > 0 && id3Length(head) !== head.length) throw new Error("the new tag is not whole");
		return headLength(kind, file);
	}
	const now = await flacHead((at, length) => bytesAt(file, at, length));
	const next = await flacHead(async (at, length) => head.subarray(at, at + length));
	if (next.length !== head.length || !next.info.equals(now.info)) throw new Error("the new tag is not whole");
	return now.length;
}

async function soundOf(path: string, from: number): Promise<string> {
	const hash = createHash("sha256");
	for await (const piece of createReadStream(path, { start: from })) hash.update(piece as Buffer);
	return hash.digest("hex");
}

/** Copies a file with what belongs to it: permissions, dates, and Finder's labels, which Node's own copy leaves behind. */
async function twin(from: string, to: string): Promise<void> {
	if (process.platform === "darwin") await promisify(execFile)("/bin/cp", ["-p", from, to]);
	else await copyFile(from, to, constants.COPYFILE_EXCL);
}

const keptName = (path: string) => createHash("sha256").update(path).digest("hex").slice(0, 32);
/** The heads kept of a song, the oldest first. Known by its place and its sound: another song may have taken the place. */
const keptOf = async (path: string, sound: string): Promise<string[]> => {
	const mine = `${keptName(path)}-${sound.slice(0, 16)}-`;
	return (await readdir(KEPT).catch(() => [])).filter((name) => name.startsWith(mine)).sort();
};
let keptSize: number | undefined;
/** Clears the oldest kept heads away once they take more than their room, whatever song they are of. */
async function makeRoom(added: number): Promise<void> {
	if (keptSize !== undefined && keptSize + added <= KEPT_ROOM) {
		keptSize += added;
		return;
	}
	const heads = [];
	for (const name of (await readdir(KEPT)).filter((one) => one.endsWith(".head"))) {
		const { size, mtimeMs } = await stat(join(KEPT, name));
		heads.push({ name, size, at: mtimeMs });
	}
	heads.sort((a, b) => a.at - b.at);
	keptSize = heads.reduce((sum, { size }) => sum + size, 0);
	for (const { name, size } of heads) {
		if (keptSize <= KEPT_ROOM) break;
		await rm(join(KEPT, name), { force: true });
		keptSize -= size;
	}
}
/** Keeps a head for `restoreSongHead`: of each song the first, from before the studio wrote any, and the last. */
async function keep(path: string, sound: string, head: Buffer): Promise<void> {
	await mkdir(KEPT, { recursive: true });
	await writeFile(join(KEPT, `${keptName(path)}-${sound.slice(0, 16)}-${Date.now()}.head`), head);
	const names = await keptOf(path, sound);
	for (const name of names.slice(1, 1 - KEPT_EACH)) await rm(join(KEPT, name), { force: true });
	await makeRoom(head.length);
}

const DRAFT = /^\.101studio-[0-9a-f-]{36}\.tmp$/;
/** A draft is there for seconds. One that nothing touched for this long was left when the studio ended while it wrote. */
const DRAFT_LEFT = 60 * 60_000;
/** Clears drafts away that were left in `folder`: each is as large as its song, and hidden. */
async function clearDrafts(folder: string): Promise<void> {
	for (const name of (await readdir(folder).catch(() => [])).filter((one) => DRAFT.test(one))) {
		// Its change time, as a copy has the dates of its song.
		const touched = (await stat(join(folder, name)).catch(() => undefined))?.ctimeMs ?? Date.now();
		if (Date.now() - touched > DRAFT_LEFT) await rm(join(folder, name), { force: true });
	}
}

/**
 * Puts `head` in the place of the head of `song`, which must be `size` bytes long as the page read it. Answers the song's
 * new length.
 */
export async function writeSongHead(song: string, size: number, head: Buffer, keeping = true): Promise<number> {
	const kind = extname(song).toLowerCase();
	if (kind !== ".mp3" && kind !== ".flac") throw new Error("tags are written into MP3 and FLAC files only");
	// Also before anything is copied: a copy of a locked file is locked too, and could not be cleared away.
	await access(song, constants.W_OK).catch(() => {
		throw new Error("the song is locked");
	});
	await clearDrafts(dirname(song));
	const file = await open(song, "r");
	const draft = join(dirname(song), `.101studio-${randomUUID()}.tmp`);
	try {
		if ((await file.stat()).size !== size) throw new Error("the song has changed since it was read");
		const old = await check(kind, head, file);
		if (old > size) throw new Error("its tag is damaged");
		const sound = await soundOf(song, old);
		const replaced = await bytesAt(file, 0, old);
		await twin(song, draft);
		const to = await open(draft, "r+");
		try {
			let at = head.length;
			await to.write(head, 0, head.length, 0);
			if (old !== head.length)
				for (let from = old; from < size; ) {
					const piece = await bytesAt(file, from, Math.min(4 * 1024 * 1024, size - from));
					if (piece.length === 0) break;
					await to.write(piece, 0, piece.length, at);
					at += piece.length;
					from += piece.length;
				}
			await to.truncate(size - old + head.length);
			await to.sync();
		} finally {
			await to.close();
		}
		if ((await soundOf(draft, head.length)) !== sound)
			throw new Error("the sound was not copied whole: nothing was changed");
		if ((await stat(song)).size !== size) throw new Error("the song has changed meanwhile: nothing was written");
		if (keeping) await keep(song, sound, replaced);
		await rename(draft, song);
		return size - old + head.length;
	} finally {
		await file.close();
		await rm(draft, { force: true });
	}
}

/** Puts the head back that the last writing replaced; answers the song's length, or `undefined` when none is kept. */
export async function restoreSongHead(song: string): Promise<number | undefined> {
	const file = await open(song, "r");
	const old = await headLength(extname(song).toLowerCase(), file).finally(() => file.close());
	const last = (await keptOf(song, await soundOf(song, old))).at(-1);
	if (last === undefined) return undefined;
	const size = await writeSongHead(song, (await stat(song)).size, await readFile(join(KEPT, last)), false);
	await rm(join(KEPT, last), { force: true });
	return size;
}
