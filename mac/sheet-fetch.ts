// The words of a loudspeaker unit's data sheet, from the address of its maker's page or PDF: what a person would copy from
// it. The page reads the figures out of them (`studio/speaker/driver.js`).
import { rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { plainText, run } from "./programs.ts";
import { fetchPublicFile, type Network, nameOf } from "./score-fetch.ts";

export type FetchedSheet = { title: string; text: string };

/** What the page takes at most; a data sheet has a few thousand characters. */
const TEXT_MAX = 60_000;
/** A product page with all its scripts is a few hundred thousand characters. */
const PAGE_MAX = 1_500_000;

const ENTITIES: Readonly<Record<string, string>> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'",
	nbsp: " ",
	times: "×",
	deg: "°",
	phi: "φ",
	Phi: "Φ",
	Omega: "Ω",
	ohm: "Ω",
	micro: "µ",
	sup2: "²",
	sup3: "³",
	middot: "·",
	ell: "ℓ",
	plusmn: "±",
};
const unescaped = (text: string) =>
	text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w{2,8}));/gi, (whole, decimal, hex, name) => {
		if (name !== undefined) return ENTITIES[name] ?? whole;
		const code = decimal === undefined ? Number.parseInt(hex, 16) : Number(decimal);
		return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
	});

/** `text` without what lies between `open` and `close`, both included; one that is never closed ends the text. */
function without(text: string, open: string, close: string): string {
	const small = text.toLowerCase();
	const kept: string[] = [];
	let at = 0;
	for (;;) {
		const from = small.indexOf(open, at);
		kept.push(text.slice(at, from < 0 ? undefined : from));
		if (from < 0) return kept.join(" ");
		const to = small.indexOf(close, from + open.length);
		if (to < 0) return kept.join(" ");
		at = to + close.length;
	}
}

/**
 * The text of a page as one reads it: a line for each row of a table and each paragraph. Any page may be asked for, so each
 * step goes through the text once: no pattern here can be made to begin again and again.
 */
export function textOfPage(page: string): FetchedSheet {
	const html = page.slice(0, PAGE_MAX);
	const words = (part: string) => plainText(unescaped(part.replace(/<[^<>]*>/g, " ")).replace(/\s+/g, " "));
	let body = without(html, "<!--", "-->");
	for (const name of ["title", "script", "style", "noscript", "svg", "nav", "header", "footer"])
		body = without(body, `<${name}`, `</${name}>`);
	body = body.replace(/\s+/g, " ").replace(/<(?:br|\/?(?:tr|p|li|div|dt|dl|h\d|ul|table|section))\b[^<>]*>/gi, "\n");
	return {
		title: words(/<title[^<>]*>([^<]*)/i.exec(html)?.[1] ?? "").slice(0, 200),
		text: body
			.split("\n")
			.map(words)
			.filter((line) => line !== "")
			.join("\n")
			.slice(0, TEXT_MAX),
	};
}

/** Names the encoding a page says it is in; pages without a word are taken for UTF-8. */
function decoded(bytes: Buffer): string {
	const named = /charset\s*=\s*["']?([\w-]{3,20})/i.exec(bytes.subarray(0, 4_096).toString("latin1"))?.[1];
	try {
		return new TextDecoder(named ?? "utf-8").decode(bytes);
	} catch {
		return bytes.toString("utf8");
	}
}

const PDF_READER = `ObjC.import("PDFKit");
function run([path]) {
	const sheet = $.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(path));
	return sheet.isNil() ? "" : ObjC.unwrap(sheet.string);
}`;
const pdfSandbox = (path: string) => {
	const quoted = (text: string) => JSON.stringify(text);
	return [
		"(version 1)",
		"(allow default)",
		"(deny network*)",
		"(deny file-write*)",
		`(deny file-read-data (subpath ${quoted(homedir())}))`,
		`(allow file-read* (literal ${quoted(path)}))`,
	].join("");
};
/** The text of a PDF, read by the Mac's own PDFKit. A scanned one without text gives nothing. */
export async function textOfPdf(bytes: Buffer): Promise<string> {
	if (process.platform !== "darwin") throw new Error("a PDF is read on a Mac only");
	const path = join(tmpdir(), `101studio-sheet-${crypto.randomUUID()}.pdf`);
	try {
		await writeFile(path, bytes, { mode: 0o600 });
		// A file from anywhere is read by a program that can reach neither the network nor the person's files.
		const reader = ["/usr/bin/osascript", "-l", "JavaScript", "-e", PDF_READER, path];
		const { stdout } = await run("/usr/bin/sandbox-exec", ["-p", pdfSandbox(path), ...reader], { timeoutMs: 20_000 })
			.done;
		return stdout.slice(0, TEXT_MAX);
	} finally {
		await rm(path, { force: true });
	}
}

/** Fetches the data sheet at `address`. Rejects, in a sentence, what is neither a page nor a PDF with text. */
export async function fetchSheet(address: string, network?: Network): Promise<FetchedSheet> {
	const { url, bytes } = await fetchPublicFile(address, network);
	if (bytes.subarray(0, 5).toString("latin1") === "%PDF-") {
		const text = await textOfPdf(bytes);
		if (text.trim() === "") throw new Error("this PDF holds pictures only, no text");
		return { title: nameOf(url), text };
	}
	const html = decoded(bytes);
	if (!/<(html|body|table|p|div)[\s>]/i.test(html.slice(0, 20_000))) throw new Error("this is no page and no PDF");
	return textOfPage(html);
}
