// The head of a song file: what lies before its sound and holds its tags. Reads an MP3's ID3v2 (2.2 to 2.4) and a FLAC's
// blocks, and makes a new head with some fields changed. Whatever else a head holds stays as it is, and a new head takes
// exactly the room of the old one when it fits, so that the file keeps its length.

const HEAD_SPARE = 4096; // Room for the next changes, in a head that has to grow.
const RATED = [0, 1, 64, 128, 196, 255]; // Stars as POPM frames hold them, the way Windows and most players write them.
const RATED_BY = "Windows Media Player 9 Series";
const starsOf = (value) => (value <= 0 ? 0 : value < 32 ? 1 : value < 96 ? 2 : value < 160 ? 3 : value < 224 ? 4 : 5);

const ID3_TEXTS = {
	title: "TIT2",
	artist: "TPE1",
	album: "TALB",
	albumArtist: "TPE2",
	label: "TPUB",
	genre: "TCON",
	year: "TYER",
	track: "TRCK",
	bpm: "TBPM",
	key: "TKEY",
};
// The three-letter frames of ID3v2.2 that have the same content under a longer name.
const ID3_OLD_NAMES = {
	TT1: "TIT1", TT2: "TIT2", TT3: "TIT3", TP1: "TPE1", TP2: "TPE2", TP3: "TPE3", TP4: "TPE4", TAL: "TALB",
	TCO: "TCON", TYE: "TYER", TRK: "TRCK", TPA: "TPOS", TBP: "TBPM", TKE: "TKEY", TCM: "TCOM", TCR: "TCOP",
	TEN: "TENC", TSS: "TSSE", TXT: "TEXT", TXX: "TXXX", COM: "COMM", ULT: "USLT", POP: "POPM", CNT: "PCNT",
	TLA: "TLAN", TRC: "TSRC", TPB: "TPUB", BUF: "RBUF", CRA: "AENC", ETC: "ETCO", EQU: "EQUA", GEO: "GEOB",
	IPL: "IPLS", MCI: "MCDI", MLL: "MLLT", REV: "RVRB", RVA: "RVAD", SLT: "SYLT", STC: "SYTC", TDA: "TDAT",
	TDY: "TDLY", TFT: "TFLT", TIM: "TIME", TLE: "TLEN", TMT: "TMED", TOA: "TOPE", TOF: "TOFN", TOL: "TOLY",
	TOR: "TORY", TOT: "TOAL", TRD: "TRDA", TSI: "TSIZ", UFI: "UFID", WAF: "WOAF", WAR: "WOAR", WAS: "WOAS",
	WCM: "WCOM", WCP: "WCOP", WPB: "WPUB", WXX: "WXXX", TCP: "TCMP", TS2: "TSO2", TSA: "TSOA", TSC: "TSOC",
	TSP: "TSOP", TST: "TSOT", GP1: "GRP1", PCS: "PCST", TDR: "TDRL", TDS: "TDES", TID: "TGID", WFD: "WFED",
	TKW: "TKWD", TCT: "TCAT", MVN: "MVNM", MVI: "MVIN",
}; // biome-ignore format: a table
const FLAC_TEXTS = {
	title: "TITLE",
	artist: "ARTIST",
	album: "ALBUM",
	albumArtist: "ALBUMARTIST",
	label: "LABEL",
	genre: "GENRE",
	year: "DATE",
	track: "TRACKNUMBER",
	bpm: "BPM",
	key: "INITIALKEY",
	comment: "COMMENT",
	lyrics: "LYRICS",
};

const latin = (bytes) => Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
const latinBytes = (text) => Uint8Array.from(text, (char) => char.charCodeAt(0) & 255);
function joinBytes(...parts) {
	const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
	let at = 0;
	for (const part of parts) {
		out.set(part, at);
		at += part.length;
	}
	return out;
}
const big = (value, count) =>
	Uint8Array.from({ length: count }, (_, i) => Math.floor(value / 256 ** (count - 1 - i)) & 255);
const syncsafe = (value) => Uint8Array.of((value >> 21) & 127, (value >> 14) & 127, (value >> 7) & 127, value & 127);
const fromBig = (bytes, at, count) => {
	let value = 0;
	for (let i = 0; i < count; i++) value = value * 256 + bytes[at + i];
	return value;
};
const fromSyncsafe = (bytes, at) => (bytes[at] << 21) | (bytes[at + 1] << 14) | (bytes[at + 2] << 7) | bytes[at + 3];

/** Which kind of head a file has, by its first bytes: "mp3" also for a file without a tag, null for other files. */
function headKind(bytes) {
	const start = latin(bytes.subarray(0, 4));
	if (start === "fLaC") return "flac";
	if (start.startsWith("ID3") || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)) return "mp3";
	return null;
}

/* ---- text inside ID3 frames: an encoding, then a description or none, then the words ---- */
/**
 * Letters with an accent and the apostrophe of Windows as Western words have them: alone between plain letters. In Shift_JIS
 * such a byte would be one kanji in the middle of an English word; Japanese words have these bytes side by side, or others.
 */
const WESTERN =
	/(?<![\x80-\xff])(?:(?<=[A-Za-z])[\xc0-\xff]|[\xc0-\xdf]|[\xe0-\xff](?=[A-Za-z]{2})|(?<=[A-Za-z])\x92(?=[a-z]))(?![\x80-\xff])/g;
function latinDecoded(bytes) {
	const plain = latin(bytes);
	if (!/[\x80-\xff]/.test(plain)) return plain;
	if (!/[\x80-\xff]/.test(plain.replace(WESTERN, ""))) return new TextDecoder("latin1").decode(bytes);
	// Old Japanese taggers wrote Shift_JIS and called it Latin.
	try {
		return new TextDecoder("shift_jis", { fatal: true }).decode(bytes);
	} catch {
		return new TextDecoder("latin1").decode(bytes);
	}
}
function id3Decoded(encoding, bytes) {
	if (encoding === 0 || encoding > 3) return latinDecoded(bytes);
	if (encoding === 3) return new TextDecoder().decode(bytes);
	const bigEndian = encoding === 2 ? !(bytes[0] === 255 && bytes[1] === 254) : bytes[0] === 254 && bytes[1] === 255;
	const marked = (bytes[0] === 255 && bytes[1] === 254) || (bytes[0] === 254 && bytes[1] === 255);
	const text = bytes.subarray(marked ? 2 : 0);
	return new TextDecoder(bigEndian ? "utf-16be" : "utf-16le").decode(text.subarray(0, text.length & ~1));
}
/** Where a text that ends with a zero ends, and where what follows begins. */
function id3TextEnd(encoding, bytes, from) {
	const wide = encoding === 1 || encoding === 2;
	for (let at = from; at < bytes.length; at += wide ? 2 : 1)
		if (!bytes[at] && (!wide || !bytes[at + 1])) return [at, at + (wide ? 2 : 1)];
	return [bytes.length, bytes.length];
}
const id3Text = (content) =>
	id3Decoded(content[0], content.subarray(1)).replace(/\0+$/, "").replace(/\0/g, " / ").trim();
/** COMM and TXXX: {about, text}; `from` skips what comes before the description. */
function id3Described(content, from) {
	const [end, next] = id3TextEnd(content[0], content, from);
	return {
		about: id3Decoded(content[0], content.subarray(from, end)),
		text: id3Decoded(content[0], content.subarray(next)).replace(/\0+$/, ""),
	};
}
/** Words as a tag of this version holds them: plain where they are, else UTF-16 (2.3) or UTF-8 (2.4). */
function id3Encoding(version, ...texts) {
	const plain = texts.every((text) => /^[\x20-\x7e\n]*$/.test(text));
	const code = plain ? 0 : version === 4 ? 3 : 1;
	const encode = (text) => {
		if (plain) return latinBytes(text);
		if (version === 4) return new TextEncoder().encode(text);
		const out = new Uint8Array(2 + text.length * 2);
		out.set([255, 254]);
		for (let i = 0; i < text.length; i++) {
			out[2 + i * 2] = text.charCodeAt(i) & 255;
			out[3 + i * 2] = text.charCodeAt(i) >> 8;
		}
		return out;
	};
	return { code: Uint8Array.of(code), encode, zero: code === 1 ? new Uint8Array(2) : new Uint8Array(1) };
}

/* ---- ID3 ---- */
const withoutUnsync = (bytes) => {
	const out = new Uint8Array(bytes.length);
	let length = 0;
	for (let i = 0; i < bytes.length; i++) {
		out[length++] = bytes[i];
		if (bytes[i] === 255 && bytes[i + 1] === 0) i++;
	}
	return out.subarray(0, length);
};

/**
 * {version, length, frames: [{id, flags, content}], whole}, frames in their order. A tag is not `whole` when something in it
 * could not be read, and so would be lost if the tag was written anew. One that is `cutShort` can only be read.
 */
function id3Frames(bytes, { cutShort = false } = {}) {
	if (latin(bytes.subarray(0, 3)) !== "ID3") return { version: 3, length: 0, frames: [], whole: true };
	const [version, , flags] = bytes.subarray(3, 6);
	const size = fromSyncsafe(bytes, 6);
	const length = 10 + size + (version === 4 && flags & 16 ? 10 : 0);
	if (version < 2 || version > 4 || (length > bytes.length && !cutShort)) throw new Error("タグが壊れています");
	let body = bytes.subarray(10, 10 + size);
	if (flags & 128 && version < 4) body = withoutUnsync(body);
	let at = 0;
	if (flags & 64 && version > 2) at = version === 4 ? fromSyncsafe(body, 0) : fromBig(body, 0, 4) + 4;
	const frames = [];
	const isPacked = version === 2 && flags & 64; // A way to pack a tag of 2.2 was never defined.
	let whole = !isPacked;
	const [nameLength, headLength] = version === 2 ? [3, 6] : [4, 10];
	// More than the rules allow: taggers wrote "RVA ", "Tcmp" and 2.2 names with a zero after them.
	const isName = (from) => /^[\x20-\x7e]{3}[\x20-\x7e\0]?$/.test(latin(body.subarray(from, from + nameLength)));
	while (!isPacked && at + headLength <= body.length && body[at] && isName(at)) {
		const id = latin(body.subarray(at, at + nameLength));
		let count = version === 2 ? fromBig(body, at + 3, 3) : fromBig(body, at + 4, 4);
		if (version === 4) {
			// iTunes once wrote plain sizes into 2.4 tags: the one after which another frame or the end follows is right.
			const safe = fromSyncsafe(body, at + 4);
			const follows = (size) => {
				const next = at + headLength + size;
				return next === body.length || (next < body.length && (!body[next] || isName(next)));
			};
			if (safe === count || follows(safe) || !follows(count)) count = safe;
		}
		if (at + headLength + count > body.length) break;
		const content = body.subarray(at + headLength, at + headLength + count);
		const frameFlags = version === 2 ? [0, 0] : [body[at + 8], body[at + 9] | (version === 4 && flags & 128 ? 2 : 0)];
		at += headLength + count;
		if (version > 2) frames.push({ id, flags: frameFlags, content });
		else if (id === "PIC") {
			const format = latin(content.subarray(1, 4));
			const mime = format === "-->" ? format : /JPG/i.test(format) ? "image/jpeg" : `image/${format.toLowerCase()}`;
			const picture = joinBytes(content.subarray(0, 1), latinBytes(mime + "\0"), content.subarray(4));
			frames.push({ id: "APIC", flags: [0, 0], content: picture });
		} else if (ID3_OLD_NAMES[id]) frames.push({ id: ID3_OLD_NAMES[id], flags: [0, 0], content });
		else whole = false;
	}
	// After the last frame come zeros alone.
	whole &&= !body.subarray(at).some(Boolean);
	return { version: version === 2 ? 3 : version, length, frames, whole };
}
/** A frame's content as written, without what 2.4 may lay over it; null when it is packed or locked. */
function plainContent({ content, flags }, version) {
	if (version !== 4) return flags[1] & 0xc0 ? null : content;
	if (flags[1] & 0x0c) return null;
	const inner = content.subarray(flags[1] & 1 ? 4 : 0);
	return flags[1] & 2 ? withoutUnsync(inner) : inner;
}

function id3Fields({ version, frames }) {
	const fields = {};
	const byId = Object.fromEntries(Object.entries(ID3_TEXTS).map(([field, id]) => [id, field]));
	byId.TDRC = "year";
	for (const frame of frames) {
		const content = plainContent(frame, version);
		if (!content?.length) continue;
		const field = byId[frame.id];
		if (field) fields[field] ||= id3Text(content);
		else if (frame.id === "COMM") {
			const { about, text } = id3Described(content, 4);
			if (!about && text) fields.comment ||= text.trim();
		} else if (frame.id === "USLT") {
			const { about, text } = id3Described(content, 4);
			if (text && (!about || !fields.lyrics)) fields.lyrics = text.trim();
		} else if (frame.id === "TXXX") {
			const { about, text } = id3Described(content, 1);
			if (/^replaygain_track_gain$/i.test(about)) fields.gain = parseFloat(text);
			if (/^replaygain_track_peak$/i.test(about)) fields.peak = parseFloat(text);
			if (/^replaygain_album_gain$/i.test(about)) fields.albumGain = parseFloat(text);
			if (/^replaygain_album_peak$/i.test(about)) fields.albumPeak = parseFloat(text);
		} else if (frame.id === "POPM") {
			const [end, next] = id3TextEnd(0, content, 0);
			if (end < content.length && content[next] !== undefined) fields.rating ||= starsOf(content[next]);
			const plays = content.subarray(next + 1);
			if (plays.length) fields.plays = Math.max(fields.plays || 0, fromBig(plays, 0, plays.length));
		} else if (frame.id === "PCNT") fields.plays = Math.max(fields.plays || 0, fromBig(content, 0, content.length));
		else if (frame.id === "APIC" && !fields.art) {
			const [mimeEnd, afterMime] = id3TextEnd(0, content, 1);
			const [, from] = id3TextEnd(content[0], content, afterMime + 1);
			const type = latin(content.subarray(1, mimeEnd)) || "image/jpeg";
			if (/^image\//.test(type)) fields.art = { type, bytes: content.subarray(from) };
		}
	}
	if (fields.year) fields.year = fields.year.slice(0, 4);
	if (fields.genre) fields.genre = fields.genre.replace(/^\((\d+)\)$/, "$1").replace(/^\(\d+\)(.+)/, "$1");
	if (fields.genre === "16") fields.genre = "Reggae";
	return fields;
}

/** The owner, stars and plays of a POPM frame: {owner: with its zero, stars: 0-255, plays}. */
function popmParts(content) {
	const [, next] = id3TextEnd(0, content, 0);
	const plays = content.subarray(next + 1);
	return { owner: content.subarray(0, next), stars: content[next] ?? 0, plays: fromBig(plays, 0, plays.length) };
}

/** Frames with `changes` in them: each field's own frames are replaced, an empty value takes them out. */
function id3Changed({ version, frames }, changes) {
	let kept = [...frames];
	const added = [];
	const without = (test) => {
		kept = kept.filter((frame) => !test(frame));
	};
	const add = (id, ...parts) => added.push({ id, flags: [0, 0], content: joinBytes(...parts) });
	const text = (id, words) => {
		const { code, encode } = id3Encoding(version, words);
		add(id, code, encode(words));
	};
	const described = (id, language, about, words) => {
		const { code, encode, zero } = id3Encoding(version, about, words);
		add(id, code, latinBytes(language), encode(about), zero, encode(words));
	};
	for (const [field, frameId] of Object.entries(ID3_TEXTS)) {
		if (!(field in changes)) continue;
		const id = field === "year" && version === 4 ? "TDRC" : frameId;
		without((frame) => frame.id === id || (field === "year" && ["TYER", "TDRC", "TDAT"].includes(frame.id)));
		const value = field === "bpm" ? Math.round(+changes.bpm || 0) || "" : (changes[field] ?? "");
		if (value !== "") text(id, String(value));
	}
	if ("comment" in changes) {
		without((frame) => {
			const content = frame.id === "COMM" && plainContent(frame, version);
			return !!content && !id3Described(content, 4).about;
		});
		if (changes.comment) described("COMM", /[^\x20-\x7e]/.test(changes.comment) ? "jpn" : "eng", "", changes.comment);
	}
	if ("lyrics" in changes) {
		without((frame) => {
			const content = frame.id === "USLT" && plainContent(frame, version);
			return !!content && !id3Described(content, 4).about;
		});
		if (changes.lyrics) described("USLT", /[^\x20-\x7e]/.test(changes.lyrics) ? "jpn" : "eng", "", changes.lyrics);
	}
	for (const [field, name, words] of [
		["gain", "replaygain_track_gain", (value) => `${value.toFixed(2)} dB`],
		["peak", "replaygain_track_peak", (value) => value.toFixed(6)],
		["albumGain", "replaygain_album_gain", (value) => `${value.toFixed(2)} dB`],
		["albumPeak", "replaygain_album_peak", (value) => value.toFixed(6)],
	]) {
		if (!(field in changes)) continue;
		without((frame) => {
			const content = frame.id === "TXXX" && plainContent(frame, version);
			return !!content && id3Described(content, 1).about.toLowerCase() === name;
		});
		if (changes[field] != null) described("TXXX", "", name, words(changes[field]));
	}
	if ("soundCheck" in changes) {
		without((frame) => {
			const content = frame.id === "COMM" && plainContent(frame, version);
			return !!content && id3Described(content, 4).about === "iTunNORM";
		});
		if (changes.soundCheck) {
			const hex8 = (n) =>
				Math.round(clamp(n, 0, 0xffff))
					.toString(16)
					.toUpperCase()
					.padStart(8, "0");
			const gDb = changes.soundCheck.gain ?? 0;
			const pk = changes.soundCheck.peak ?? 1;
			const s1000 = hex8(1000 * 10 ** (-gDb / 10));
			const s2500 = hex8(2500 * 10 ** (-gDb / 10));
			const spk = hex8(clamp(pk, 0, 1) * 32767);
			const norm = ` ${s1000} ${s1000} ${s2500} ${s2500} 00024CA8 00024CA8 ${spk} ${spk} 00024CA8 00024CA8`;
			described("COMM", "eng", "iTunNORM", norm);
		}
	}
	if ("rating" in changes || "plays" in changes) {
		// The frame whose stars are shown: the first that has any. What other players keep in theirs is not ours to change.
		const isPopm = (frame) => frame.id === "POPM" && plainContent(frame, version);
		const rated = kept.findIndex((frame) => isPopm(frame) && popmParts(plainContent(frame, version)).stars);
		const at = rated < 0 ? kept.findIndex(isPopm) : rated;
		const now = at < 0 ? { owner: latinBytes(RATED_BY + "\0"), stars: 0, plays: 0 } : popmParts(plainContent(kept[at], version)); // biome-ignore format: short
		const stars = "rating" in changes ? RATED[changes.rating || 0] : now.stars;
		const plays = "plays" in changes ? Math.max(0, Math.round(changes.plays || 0)) : now.plays;
		const content = joinBytes(now.owner, Uint8Array.of(stars), big(plays, 4));
		const next = stars || plays ? [{ id: "POPM", flags: [0, 0], content }] : [];
		if (at < 0) added.push(...next);
		else kept.splice(at, 1, ...next);
		if ("plays" in changes) without((frame) => frame.id === "PCNT");
	}
	if ("art" in changes) {
		// The picture that is shown, which is the first; others, of the back or the label, stay.
		const at = kept.findIndex((frame) => frame.id === "APIC" && plainContent(frame, version));
		const next = [];
		if (changes.art) {
			const head = joinBytes(Uint8Array.of(0), latinBytes(changes.art.type + "\0"), Uint8Array.of(3, 0));
			next.push({ id: "APIC", flags: [0, 0], content: joinBytes(head, changes.art.bytes) });
		}
		if (at < 0) added.push(...next);
		else kept.splice(at, 1, ...next);
	}
	// Pictures last: players that read only the start of a tag still find its words.
	const all = [...kept, ...added];
	return [...all.filter((frame) => frame.id !== "APIC"), ...all.filter((frame) => frame.id === "APIC")];
}

function id3Head({ version, length }, frames) {
	const body = joinBytes(
		...frames.flatMap(({ id, flags, content }) => [
			latinBytes(id),
			version === 4 ? syncsafe(content.length) : big(content.length, 4),
			Uint8Array.from(flags),
			content,
		]),
	);
	const total = 10 + body.length <= length ? length : 10 + body.length + HEAD_SPARE;
	if (total - 10 >= 1 << 28) throw new Error("タグが大きすぎます");
	const out = new Uint8Array(total);
	out.set([73, 68, 51, version, 0, 0, ...syncsafe(total - 10)]);
	out.set(body, 10);
	return out;
}

/* ---- FLAC ---- */
function flacBlocks(bytes) {
	const blocks = [];
	for (let at = 4; ; ) {
		if (at + 4 > bytes.length) throw new Error("ファイルの先頭が壊れています");
		const last = bytes[at] & 128;
		const count = fromBig(bytes, at + 1, 3);
		if (at + 4 + count > bytes.length) throw new Error("ファイルの先頭が壊れています");
		blocks.push({ type: bytes[at] & 127, content: bytes.subarray(at + 4, at + 4 + count) });
		at += 4 + count;
		if (last) return { length: at, blocks };
	}
}
const fromLittle = (bytes, at) => bytes[at] + bytes[at + 1] * 256 + bytes[at + 2] * 65536 + bytes[at + 3] * 16777216;
const little = (value) => big(value, 4).reverse();
/** The comments of a FLAC: {vendor: bytes, list: ["NAME=words"], whole: all of them could be read}. */
function flacComments(blocks) {
	const content = blocks.find(({ type }) => type === 4)?.content;
	if (!content) return { vendor: latinBytes("101 Studio"), list: [], whole: true };
	const vendorLength = fromLittle(content, 0);
	const list = [];
	let at = 4 + vendorLength;
	let left = at + 4 <= content.length ? fromLittle(content, at) : 1;
	at += 4;
	for (; left > 0 && at + 4 <= content.length; left--) {
		const count = fromLittle(content, at);
		if (at + 4 + count > content.length) break;
		list.push(new TextDecoder().decode(content.subarray(at + 4, at + 4 + count)));
		at += 4 + count;
	}
	return { vendor: content.subarray(4, 4 + vendorLength), list, whole: left === 0 };
}
const commentName = (comment) => comment.slice(0, Math.max(0, comment.indexOf("="))).toUpperCase();
const commentWords = (comment) => comment.slice(comment.indexOf("=") + 1);

function flacFields(blocks) {
	const { list } = flacComments(blocks);
	const first = (name) => {
		const found = list.find((comment) => commentName(comment) === name);
		return found === undefined ? undefined : commentWords(found);
	};
	const fields = {};
	for (const [field, name] of Object.entries(FLAC_TEXTS)) if (first(name)) fields[field] = first(name);
	if (fields.year) fields.year = fields.year.slice(0, 4);
	const rating = parseFloat(first("FMPS_RATING")) * 5 || parseFloat(first("RATING")) / 20;
	if (rating) fields.rating = clamp(Math.round(rating), 0, 5);
	const plays = parseInt(first("PLAYCOUNT"), 10);
	if (plays) fields.plays = plays;
	for (const [field, name] of [
		["gain", "REPLAYGAIN_TRACK_GAIN"],
		["peak", "REPLAYGAIN_TRACK_PEAK"],
		["albumGain", "REPLAYGAIN_ALBUM_GAIN"],
		["albumPeak", "REPLAYGAIN_ALBUM_PEAK"],
	]) {
		const value = parseFloat(first(name)); // biome-ignore format: short
		if (Number.isFinite(value)) fields[field] = value;
	}
	const picture = blocks.find(({ type }) => type === 6)?.content;
	if (picture) {
		const mimeLength = fromBig(picture, 4, 4);
		const aboutLength = fromBig(picture, 8 + mimeLength, 4);
		const at = 8 + mimeLength + 4 + aboutLength + 16;
		const type = latin(picture.subarray(8, 8 + mimeLength));
		fields.art = { type, bytes: picture.subarray(at + 4, at + 4 + fromBig(picture, at, 4)) };
	}
	return fields;
}

function flacHead(bytes, changes) {
	const { length, blocks } = flacBlocks(bytes);
	const { vendor, list } = flacComments(blocks);
	let comments = [...list];
	const put = (name, words) => {
		comments = comments.filter((comment) => commentName(comment) !== name);
		if (words !== "" && words != null) comments.push(`${name}=${words}`);
	};
	for (const [field, name] of Object.entries(FLAC_TEXTS))
		if (field in changes) put(name, field === "bpm" ? Math.round(+changes.bpm || 0) || "" : changes[field]);
	if ("rating" in changes) {
		put("RATING", changes.rating ? changes.rating * 20 : "");
		put("FMPS_RATING", changes.rating ? (changes.rating / 5).toFixed(1) : "");
	}
	if ("plays" in changes) put("PLAYCOUNT", changes.plays || "");
	if ("gain" in changes) put("REPLAYGAIN_TRACK_GAIN", changes.gain == null ? "" : `${changes.gain.toFixed(2)} dB`);
	if ("peak" in changes) put("REPLAYGAIN_TRACK_PEAK", changes.peak == null ? "" : changes.peak.toFixed(6));
	if ("albumGain" in changes)
		put("REPLAYGAIN_ALBUM_GAIN", changes.albumGain == null ? "" : `${changes.albumGain.toFixed(2)} dB`);
	if ("albumPeak" in changes)
		put("REPLAYGAIN_ALBUM_PEAK", changes.albumPeak == null ? "" : changes.albumPeak.toFixed(6));
	const encoded = comments.map((comment) => new TextEncoder().encode(comment));
	const words = joinBytes(
		little(vendor.length),
		vendor,
		little(encoded.length),
		...encoded.flatMap((comment) => [little(comment.length), comment]),
	);
	const shown = "art" in changes ? blocks.find(({ type }) => type === 6) : undefined;
	const next = blocks.filter((block) => block.type !== 4 && block.type !== 1 && block !== shown);
	next.splice(1, 0, { type: 4, content: words });
	if (changes.art) {
		const { type, bytes: picture } = changes.art;
		const others = next.findIndex((block) => block.type === 6);
		next.splice(others < 0 ? next.length : others, 0, {
			type: 6,
			content: joinBytes(
				big(3, 4),
				big(type.length, 4),
				latinBytes(type),
				new Uint8Array(20),
				big(picture.length, 4),
				picture,
			),
		});
	}
	const used = 4 + next.reduce((sum, { content }) => sum + 4 + content.length, 0);
	const room = length - used;
	if (room !== 0) next.push({ type: 1, content: new Uint8Array(room >= 4 ? room - 4 : HEAD_SPARE) });
	if (next.some(({ content }) => content.length >= 1 << 24)) throw new Error("画像が大きすぎます");
	return joinBytes(
		latinBytes("fLaC"),
		...next.flatMap(({ type, content }, i) => [
			Uint8Array.of(type | (i === next.length - 1 ? 128 : 0)),
			big(content.length, 3),
			content,
		]),
	);
}

/** What a song's head says: {kind, length, fields}; `fields` has title, artist, rating (0-5), plays, gain, peak, art, ... */
function readSongTags(bytes) {
	const kind = headKind(bytes);
	if (kind === "flac") {
		const { length, blocks } = flacBlocks(bytes);
		return { kind, length, fields: flacFields(blocks) };
	}
	if (kind !== "mp3") return { kind, length: 0, fields: {} };
	const tag = id3Frames(bytes);
	return { kind, length: tag.length, fields: id3Fields(tag) };
}

/** What the last 128 bytes of an old MP3 say (ID3v1). */
function endTags(bytes) {
	const end = bytes.subarray(-128);
	if (end.length < 128 || latin(end.subarray(0, 3)) !== "TAG") return {};
	const field = (from, length) =>
		latinDecoded(end.subarray(from, id3TextEnd(0, end.subarray(0, from + length), from)[0]));
	return { title: field(3, 30), artist: field(33, 30), album: field(63, 30), year: field(93, 4) };
}

/**
 * What the song list and the cover on the visuals take from any file, also one whose tag is broken or cut short: texts, and
 * `art` {type, bytes}. A comment counts here also when it has a name, but not the numbers iTunes keeps in them.
 */
function listedTags(bytes) {
	let found = {};
	try {
		if (headKind(bytes) === "flac") found = flacFields(flacBlocks(bytes).blocks);
		else if (latin(bytes.subarray(0, 3)) === "ID3") {
			const tag = id3Frames(bytes, { cutShort: true });
			const comments = tag.frames.flatMap((frame) => {
				const content = frame.id === "COMM" && plainContent(frame, tag.version);
				return content ? [id3Described(content, 4).text] : [];
			});
			const comment = comments.find((words) => words.trim() && !/^[0-9A-F ]{16,}$/.test(words));
			found = { ...id3Fields(tag), comment };
		}
	} catch {
		// Not a tag that anything can be read from.
	}
	const atEnd = endTags(bytes);
	const words = (field) =>
		(found[field] || atEnd[field] || "").replace(/\0/g, " / ").trim().slice(0, 300) || undefined;
	const fields = ["title", "artist", "album", "albumArtist", "genre", "year", "track", "key", "comment"];
	return {
		...Object.fromEntries(fields.map((field) => [field, words(field)])),
		bpm: parseFloat(found.bpm) || undefined,
		art: found.art,
	};
}

/**
 * A new head for a song, with the fields named in `changes` as they say ("" or null takes one out) and all else kept.
 * Fields of `missing` are written only where the song has none. A field that says already what it should is left byte for
 * byte: a full date, several artists or another player's scale mean more than the page shows of them.
 */
function changedSongHead(bytes, { missing = {}, ...wanted }) {
	const kind = headKind(bytes);
	if (!kind) throw new Error("この形式のファイルには、タグを書き込めません");
	const now = readSongTags(bytes).fields;
	const said = (field, value) => (field === "bpm" ? Math.round(+value || 0) || "" : (value ?? "")) || "";
	const changes = Object.fromEntries([
		...Object.entries(missing).filter(
			([field, value]) => value != null && value !== "" && now[field] === undefined && !(field in wanted),
		),
		...Object.entries(wanted).filter(
			([field, value]) => field === "art" || String(said(field, value)) !== String(said(field, now[field])),
		),
	]);
	const tag = kind === "mp3" ? id3Frames(bytes) : flacComments(flacBlocks(bytes).blocks);
	if (!tag.whole) throw new Error("タグに読めない部分があります。失わないように、書き込みませんでした");
	return { head: kind === "flac" ? flacHead(bytes, changes) : id3Head(tag, id3Changed(tag, changes)) };
}
