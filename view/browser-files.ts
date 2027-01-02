// Stores the studio's files in this browser (IndexedDB): added songs, recordings, saved songs and their versions, what was
// worked out about songs. The view does this for the frame, whose opaque origin has no storage. Nothing here sends a file
// to the server; the view does when the Mac's programs need one (`desk-take` in `studio-view.tsx`), as text that
// `base64Of` makes of it.

/** What the studio lists of a kept file. */
export type FileRow = {
	readonly id: string;
	readonly name: string;
	readonly type: string;
	readonly size: number;
	/** `library`: a song in the list. `clip`: a sound used by the DAW or a pad. `memo`: a voice memo. `print`: what was
	 * worked out about songs (how one is recognised, and `facts`: analyses, loudness). `project`: a saved song or a version. */
	readonly use: "library" | "clip" | "memo" | "print" | "project";
	readonly added: number;
};
// Stores bytes instead of Blobs: WebKit (the Mac app) rejects Blobs in IndexedDB when its storage is not on disk.
type Kept = FileRow & { readonly bytes: ArrayBuffer };

const DATABASE = "hotmilk.dj";
const FILES = "files";
/**
 * The rows alone, as listing would otherwise read every song into memory. They have a database of their own, made from the
 * files whenever a row is missing: that of the files stays as every earlier version of the studio knows it. A version
 * before 0.15 writes no rows, so a file it writes over keeps the row of the file before: after going back to such a
 * version and forth again, this database has to be deleted by hand (nothing here does).
 */
const ROWS_DATABASE = "hotmilk.dj.rows";
const ROWS = "rows";

const opened = new Map<string, Promise<IDBDatabase>>();
function database(name: string, store: string): Promise<IDBDatabase> {
	const known = opened.get(name);
	if (known !== undefined) return known;
	const opening = new Promise<IDBDatabase>((resolve, reject) => {
		const asked = indexedDB.open(name, 1);
		asked.onupgradeneeded = () => void asked.result.createObjectStore(store, { keyPath: "id" });
		asked.onsuccess = () => {
			// Another tab upgrades the database: close this connection and reopen it on the next use.
			asked.result.onversionchange = () => {
				asked.result.close();
				opened.delete(name);
			};
			// The browser closes it by itself too (its storage was cleared, its database process ended).
			asked.result.onclose = () => opened.delete(name);
			resolve(asked.result);
		};
		asked.onerror = () => {
			opened.delete(name);
			reject(asked.error);
		};
	});
	opened.set(name, opening);
	return opening;
}

/** Runs `ask` in one transaction; settles once the transaction is durable, not when the request is answered. */
async function run<T>(
	mode: IDBTransactionMode,
	ask: (store: IDBObjectStore) => IDBRequest<T>,
	[name, store]: readonly [string, string] = [DATABASE, FILES],
): Promise<T> {
	let db = await database(name, store);
	let tx: IDBTransaction;
	try {
		tx = db.transaction(store, mode);
	} catch {
		// A connection that was closed without a word takes no more: a new one does, or says what is wrong.
		opened.delete(name);
		db = await database(name, store);
		tx = db.transaction(store, mode);
	}
	return new Promise((resolve, reject) => {
		const request = ask(tx.objectStore(store));
		tx.oncomplete = () => resolve(request.result);
		tx.onabort = () => reject(tx.error ?? request.error);
	});
}
const inRows = [ROWS_DATABASE, ROWS] as const;
/** Without room for a row it is made again from its file at the next listing. */
const noteRow = (row: FileRow) => run("readwrite", (rows) => rows.put(row), inRows).catch(() => {});
const forgetRow = (id: string) => run("readwrite", (rows) => rows.delete(id), inRows).catch(() => {});

/** The kept files, the newest first. */
export async function listFiles(): Promise<FileRow[]> {
	const ids = (await run("readonly", (files) => files.getAllKeys())).map(String);
	const noted = await run<FileRow[]>("readonly", (rows) => rows.getAll(), inRows).catch(() => []);
	const known = new Map(noted.map((row) => [row.id, row]));
	const list: FileRow[] = [];
	for (const id of ids) {
		let row = known.get(id);
		known.delete(id);
		if (row === undefined) {
			const kept = await run<Kept | undefined>("readonly", (files) => files.get(id));
			if (kept === undefined) continue;
			const { bytes: _, ...rest } = kept;
			row = rest;
			await noteRow(row);
		}
		list.push(row);
	}
	for (const id of known.keys()) await forgetRow(id);
	return list.sort((a, b) => b.added - a.added);
}

let persistent = false;
/**
 * Stores `blob`. Until the browser has agreed to keep the files for good it is asked along with every put, which does not
 * wait for the answer: a browser that asks its person may be left without one.
 */
export async function putFile(row: Omit<FileRow, "added" | "size">, blob: Blob): Promise<void> {
	if (!persistent)
		void navigator.storage
			?.persist?.()
			.then((granted) => {
				persistent = granted;
			})
			.catch(() => {});
	const bytes = await blob.arrayBuffer(); // read before the transaction: it ends while nothing is asked of it
	const kept: FileRow = { ...row, size: blob.size, added: Date.now() };
	// Forgotten first: if the page ends in between, the row is made again and never tells of the file before.
	await forgetRow(row.id);
	await run("readwrite", (files) => files.put({ ...kept, bytes } satisfies Kept));
	await noteRow(kept);
}

/** File `id`'s bytes; `null` when this browser doesn't have it. */
export async function getFile(id: string): Promise<Blob | null> {
	const kept = await run<Kept | undefined>("readonly", (files) => files.get(id));
	return kept === undefined ? null : new Blob([kept.bytes], { type: kept.type });
}

/** Deletes file `id`. Safe to repeat. */
export async function removeFile(id: string): Promise<void> {
	await run("readwrite", (files) => files.delete(id));
	await forgetRow(id);
}

let lastSave = Promise.resolve();
/** Saves `blob` as file `name`, after the saves before it: WebKit drops a download that another one follows at once. */
export function saveFile(blob: Blob, name: string): Promise<void> {
	lastSave = lastSave.then(() => {
		const url = URL.createObjectURL(blob);
		Object.assign(document.createElement("a"), { href: url, download: name }).click();
		setTimeout(() => URL.revokeObjectURL(url), 60_000);
		return new Promise((resolve) => setTimeout(resolve, 200));
	});
	return lastSave;
}

/** `blob` as base64, for the way to the server; through a data URL, which works for large blobs in every browser. */
export function base64Of(blob: Blob): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result).split(",", 2)[1] ?? "");
		reader.onerror = () => reject(reader.error);
		reader.readAsDataURL(blob);
	});
}
