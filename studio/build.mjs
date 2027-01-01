// Joins the studio's files into one HTML page per language: studio.generated.ts (what the plugin serves) and
// dist/studio.html, dist/studio.en.html (the same pages alone, for an HTML widget or a test). `--check` fails when the
// generated file is out of date.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { brotliCompressSync, constants } from "node:zlib";
import { buildCodePair, translatedPage } from "./i18n/translate.mjs";
import { asScript, CORE, PAGE, SHARED } from "./parts.mjs";

const here = new URL("./", import.meta.url);
const read = (path) => readFileSync(new URL(path, here), "utf8");

/** Strips CSS block comments (string-safe) and collapses blank lines / leading indentation. */
function compactCss(css) {
	let out = "";
	let i = 0;
	const n = css.length;
	while (i < n) {
		const ch = css[i];
		if (ch === '"' || ch === "'") {
			const q = ch;
			out += ch;
			i++;
			while (i < n && css[i] !== q) {
				if (css[i] === "\\") {
					out += css[i] + (css[i + 1] ?? "");
					i += 2;
				} else out += css[i++];
			}
			if (i < n) out += css[i++];
		} else if (ch === "/" && css[i + 1] === "*") {
			i += 2;
			while (i < n && !(css[i] === "*" && css[i + 1] === "/")) i++;
			i += 2;
		} else out += css[i++];
	}
	return out
		.replace(/[ \t]*\n[ \t]*/g, "\n")
		.replace(/\n{2,}/g, "\n")
		.trim();
}

/** Removes comments, indents and blank lines. The page must not hold text in a `<pre>` or `<textarea>`: it would lose them too. */
function compactHtml(html) {
	return html
		.replace(/<style>([\s\S]*?)<\/style>/g, (_, css) => `<style>\n${compactCss(css)}\n</style>`)
		.replace(/<!--(?!\s*scripts\s*-->)[\s\S]*?-->/g, "")
		.replace(/^[ \t]+/gm, "")
		.replace(/\n{2,}/g, "\n");
}

/** A page file with its `<!-- include path -->` lines replaced by those files, which may include more. */
const assembled = (path) => read(path).replace(/^\s*<!-- include (\S+) -->$/gm, (_, part) => assembled(part).trimEnd());
const withScripts = (page, core, code) =>
	page.replace(
		"<!-- scripts -->",
		() => `<script id="core">\n${core}</script>\n<script>\n"use strict";\n${code}</script>`,
	);

const page = compactHtml(assembled("shell/page.html"));

const catalog = JSON.parse(read("i18n/en.json"));
const used = new Set();
const missing = new Set();
const translate = (text) => {
	used.add(text);
	if (Object.hasOwn(catalog, text)) return catalog[text];
	missing.add(text);
	return text;
};

function buildFiles(paths, mapSource = (s) => s) {
	const jaParts = [];
	const enParts = [];
	for (const path of paths) {
		const [ja, en] = buildCodePair(mapSource(read(path)), translate);
		jaParts.push(ja);
		enParts.push(en);
	}
	return [jaParts.join("\n"), enParts.join("\n")];
}

const pageEn = translatedPage(page, translate).replace('<html lang="ja">', '<html lang="en">');
const [coreJa, coreEnRaw] = buildFiles(CORE);
const [sharedJa, sharedEn] = buildFiles(SHARED, asScript);
const [pageJsJa, pageJsEnRaw] = buildFiles(PAGE);
const setEnLocale = (code) => code.replace('LANG = "ja"', 'LANG = "en"').replace('LOCALE = "ja-JP"', 'LOCALE = "en"');

const japanese = withScripts(page, coreJa, `${sharedJa}\n${pageJsJa}`);
const english = withScripts(pageEn, setEnLocale(coreEnRaw), `${sharedEn}\n${setEnLocale(pageJsEnRaw)}`);

const listed = (texts) => texts.map((text) => JSON.stringify(text)).join("\n");
if (missing.size > 0) throw new Error(`i18n/en.json lacks:\n${listed([...missing])}`);
const unused = Object.keys(catalog).filter((text) => !used.has(text));
if (unused.length > 0) throw new Error(`i18n/en.json has texts nothing uses:\n${listed(unused)}`);
if (japanese.includes("\0") || english.includes("\0")) throw new Error("studio HTML must not contain NUL bytes");

// Both languages share >90% identical JS/CSS/HTML: Brotli's 4MB window deduplicates across JA + EN into one ~1 MB blob.
const packed = brotliCompressSync(Buffer.from(`${japanese}\0${english}`, "utf8"), {
	params: { [constants.BROTLI_PARAM_QUALITY]: 5 },
}).toString("base64");

const generated = `// Made by studio/build.mjs from studio/. Edit those files, then run \`npm run build\`.
import { brotliDecompressSync } from "node:zlib";

const _raw = brotliDecompressSync(Buffer.from(${JSON.stringify(packed)}, "base64")).toString("utf8");
const _sep = _raw.indexOf("\\0");
export const STUDIO_HTML: string = _raw.slice(0, _sep);
export const STUDIO_HTML_EN: string = _raw.slice(_sep + 1);
`;
const target = new URL("../studio.generated.ts", here);
if (process.argv.includes("--check")) {
	// Not the file's bytes: another version of Node.js may compress the same page differently.
	const kept = await import(target.href);
	if (kept.STUDIO_HTML !== japanese || kept.STUDIO_HTML_EN !== english)
		throw new Error("studio.generated.ts is stale: npm run build");
} else {
	writeFileSync(target, generated);
	mkdirSync(new URL("../dist/", here), { recursive: true });
	writeFileSync(new URL("../dist/studio.html", here), japanese);
	writeFileSync(new URL("../dist/studio.en.html", here), english);
	console.log(`studio: ${japanese.length} characters (${(generated.length / 1024).toFixed(0)} KB generated)`);
}
