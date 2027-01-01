// Ids of kept files that are worked out from the file itself, so that the studio's page and the view around it give the
// same file the same id. The page's build joins this file to its scripts as it stands, less the `export`s: plain
// JavaScript only, the parameters telling their types by what they default to.

/** 53 bits of a text's content, for a name. */
export function shortDigest(text = "") {
	let [high, low] = [0xdeadbeef, 0x41c6ce57];
	for (let i = 0; i < text.length; i++) {
		const code = text.charCodeAt(i);
		high = Math.imul(high ^ code, 2654435761);
		low = Math.imul(low ^ code, 1597334677);
	}
	high = Math.imul(high ^ (high >>> 16), 2246822507) ^ Math.imul(low ^ (low >>> 13), 3266489909);
	low = Math.imul(low ^ (low >>> 16), 2246822507) ^ Math.imul(high ^ (high >>> 13), 3266489909);
	return (4294967296 * (2097151 & low) + (high >>> 0)).toString(36);
}

/** A song's file gets the same id wherever it is added, and again: playlists, clips and the queue find it by that. */
export const songFileId = (name = "", size = 0) => `file${shortDigest(`${name}|${size}`)}`;
