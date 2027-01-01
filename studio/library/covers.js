// The pictures in the songs' files, in small, for the rows of the song list. A file is read for its picture once: when it is
// analysed, or when its row is first seen. What was found is kept in this browser as `cover:<file>`; `songFactsKept.covers`
// knows which files have one (1) and which have none (0).

const COVER_PIXELS = 72;
/** A row must stay in sight for this long before its file is read: a list that scrolls by reads nothing. */
const COVER_WAIT = 400;
const covers = { urls: new Map(), rows: new Map(), timer: 0, on: false, failed: new Set() };

/** Makes and keeps the small picture of a song from its file's bytes; answers it, or null when the file has none. */
async function keepCover(song, bytes) {
	const key = fileKey(song);
	const { art } = readSongTags(bytes).fields;
	let small = null;
	// A picture that no browser opens is none.
	const image = art && (await createImageBitmap(new Blob([art.bytes], { type: art.type })).catch(() => null));
	if (image) {
		const side = Math.min(image.width, image.height);
		const canvas = el("canvas", { width: COVER_PIXELS, height: COVER_PIXELS });
		const pen = canvas.getContext("2d");
		pen.imageSmoothingQuality = "high";
		const [left, top] = [(image.width - side) / 2, (image.height - side) / 2];
		pen.drawImage(image, left, top, side, side, 0, 0, COVER_PIXELS, COVER_PIXELS);
		small = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8));
		await pi.files.put({ id: "cover:" + key, name: "cover:" + key, type: "image/jpeg", use: "print" }, small);
	}
	songFactsKept.covers[key] = small ? 1 : 0;
	saveFactsSoon();
	return small;
}

/** The address of a song's small picture; "" when its file has none or can't be read. */
async function coverOf(song) {
	if (!song.file || !pi.files) return "";
	const key = fileKey(song);
	if (covers.urls.has(key)) return covers.urls.get(key);
	const known = songFactsKept.covers[key];
	if (known === 0 || covers.failed.has(key)) return "";
	try {
		const kept = known ? await pi.files.get("cover:" + key) : null;
		const small = kept ?? (await keepCover(song, new Uint8Array(await song.file.arrayBuffer())));
		const url = small ? URL.createObjectURL(small) : "";
		covers.urls.set(key, url);
		return url;
	} catch {
		covers.failed.add(key);
		return "";
	}
}

/** The file has other tags now, or is gone. */
function forgetCover(key) {
	URL.revokeObjectURL(covers.urls.get(key) ?? "");
	covers.urls.delete(key);
	covers.failed.delete(key);
	if (songFactsKept.covers[key]) pi.files?.remove("cover:" + key).catch(() => {});
	delete songFactsKept.covers[key];
	saveFactsSoon();
}

/** Fetches the pictures of the rows that are in sight, one after another. */
async function fetchCovers() {
	if (covers.on) return;
	covers.on = true;
	for (const [box, song] of covers.rows) {
		covers.rows.delete(box);
		if (!box.isConnected) continue;
		const url = await coverOf(song);
		if (url) showCover(box, url);
	}
	covers.on = false;
}

const coverWatch = window.IntersectionObserver
	? new IntersectionObserver((entries) => {
			for (const { target, isIntersecting } of entries)
				if (isIntersecting) covers.rows.set(target, target.song);
				else covers.rows.delete(target);
			clearTimeout(covers.timer);
			covers.timer = setTimeout(fetchCovers, COVER_WAIT);
		})
	: null;

/** The list makes room for pictures as soon as one of its songs has one. */
function showCover(box, url) {
	coverWatch?.unobserve(box);
	box.style.backgroundImage = `url("${url}")`;
	box.closest("table")?.classList.add("covered");
}

/** The place of a song's picture in its row. */
function coverBox(song) {
	const box = el("span", { className: "cov" });
	if (!song.file || !pi.files) return box;
	const url = covers.urls.get(fileKey(song));
	if (url) box.style.backgroundImage = `url("${url}")`;
	else if (url === undefined && songFactsKept.covers[fileKey(song)] !== 0) {
		box.song = song;
		coverWatch?.observe(box);
	}
	return box;
}
const hasCover = (song) => !!song.file && songFactsKept.covers[fileKey(song)] === 1;
