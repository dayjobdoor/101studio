// The studio in another language: its page is written in Japanese, and every Japanese text in it is a key of a catalog
// (`en.json`). `textsOf` and `textsOfPage` find them (string and template literals of the scripts, texts and
// attributes of the page), `buildCodePair` and `translatedPage` put the catalog's words in their place. A template's values are {0},
// {1}, ... and may move. A catalog's `null` keeps the text as it is (what the MC says in Japanese, readings).
import { parse, tokenizer } from "acorn";

// "DTM" is Japan's word for a DAW: a Japanese text without a Japanese letter, which must not stay on the English page.
const JA = /[\u3005\u3040-\u30ff\u3400-\u9fff\uff01-\uff60、。「」〜・]|\bDTM\b/;
const has = (text) => JA.test(text);
/** A text of the page as the catalog names it, however its file wraps it. */
const keyOf = (text) => text.trim().replace(/\s+/g, " ");
const PARSE_OPTIONS = { ecmaVersion: "latest", allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true };

/** Strips JS comments (using exact Acorn comment spans) and collapses leading indent outside strings/templates. */
function stripSpans(code, comments, templates) {
	if (comments.length === 0 && templates.length === 0) return code.replace(/^[ \t]+/gm, "").replace(/\n{2,}/g, "\n");
	// First remove comments without changing line breaks (block comments with newlines keep one \n for ASI).
	let out = "";
	let at = 0;
	let cIdx = 0;
	let tIdx = 0;
	const emitNonTemplate = (from, to) => {
		if (to <= from) return;
		while (cIdx < comments.length && comments[cIdx].end <= from) cIdx++;
		let pos = from;
		let chunk = "";
		while (cIdx < comments.length && comments[cIdx].start < to) {
			const c = comments[cIdx++];
			if (c.start > pos) chunk += code.slice(pos, c.start);
			chunk +=
				c.type === "Block" && code.slice(c.start, c.end).includes("\n") ? "\n" : c.type === "Block" ? " " : "";
			pos = c.end;
		}
		if (pos < to) chunk += code.slice(pos, to);
		out += chunk.replace(/^[ \t]+/gm, "").replace(/\n{2,}/g, "\n");
	};
	for (; tIdx < templates.length; tIdx++) {
		const tpl = templates[tIdx];
		if (tpl.start < at) continue;
		emitNonTemplate(at, tpl.start);
		out += code.slice(tpl.start, tpl.end);
		at = tpl.end;
	}
	emitNonTemplate(at, code.length);
	return out;
}

/** The Japanese literals of `code`: `{ start, end, key, parts }`, nested ones within the parts of a template. */
function scanCode(code, collectMeta = false) {
	const found = [];
	const comments = collectMeta ? [] : undefined;
	const templates = collectMeta ? [] : undefined;
	const walk = (node, into, inTemplate) => {
		if (node === null || typeof node !== "object") return;
		if (Array.isArray(node)) {
			for (let i = 0; i < node.length; i++) walk(node[i], into, inTemplate);
			return;
		}
		const type = node.type;
		if (type === "Literal") {
			if (typeof node.value === "string" && has(node.value))
				into.push({ start: node.start, end: node.end, key: node.value });
			return;
		}
		if (type === "TemplateLiteral") {
			if (collectMeta && !inTemplate) templates.push({ start: node.start, end: node.end });
			const inner = node.expressions.map((one) => {
				const own = [];
				walk(one, own, true);
				return { start: one.start, end: one.end, found: own };
			});
			const key = node.quasis.map((quasi, i) => quasi.value.cooked + (i < inner.length ? `{${i}}` : "")).join("");
			if (node.quasis.some((quasi) => has(quasi.value.cooked)))
				into.push({ start: node.start, end: node.end, key, parts: inner });
			else for (let i = 0; i < inner.length; i++) into.push(...inner[i].found);
			return;
		}
		// A Japanese key of an object is shown as its name.
		if (type === "Property" && !node.computed && node.key.type === "Identifier" && has(node.key.name))
			into.push({ start: node.key.start, end: node.key.end, key: node.key.name });
		for (const name in node) {
			if (name === "type" || name === "start" || name === "end" || name === "loc" || name === "raw") continue;
			walk(node[name], into, inTemplate);
		}
	};
	const opts = collectMeta ? { ...PARSE_OPTIONS, onComment: comments } : PARSE_OPTIONS;
	walk(parse(code, opts), found, false);
	found.sort((a, b) => a.start - b.start);
	return { found, comments, templates };
}

function literals(code) {
	if (!has(code)) return [];
	return scanCode(code, false).found;
}
const all = (found) => found.flatMap((one) => [one.key, ...(one.parts ?? []).flatMap((part) => all(part.found))]);
export const textsOf = (code) => all(literals(code));

const quoted = (text) => JSON.stringify(text).replaceAll("</", "<\\/");
const ticked = (text) => text.replace(/[\\`]/g, "\\$&").replaceAll("${", "\\${").replaceAll("</", "<\\/");

function applyRange(code, from, to, items, say) {
	let out = "";
	let at = from;
	for (const one of items) {
		const word = say(one.key);
		out += code.slice(at, one.start);
		at = one.end;
		if (one.parts === undefined) {
			out += word === null ? code.slice(one.start, one.end) : quoted(word);
			continue;
		}
		const values = one.parts.map((part) => `\${${applyRange(code, part.start, part.end, part.found, say)}}`);
		const bits = (word ?? one.key).split(/\{(\d+)\}/);
		out += `\`${bits.map((bit, i) => (i % 2 ? values[Number(bit)] : ticked(bit))).join("")}\``;
	}
	return out + code.slice(at, to);
}

/** Strips comments & leading indentation from an ASCII-only JS file via Acorn tokenizer (no AST needed). */
function compactAsciiCode(code) {
	const comments = [];
	const templates = [];
	// Track template nesting accurately across `${ ... }` expressions using a stack of brace depths.
	const stack = [];
	let braceDepth = 0;
	let outerStart = -1;
	const tokens = tokenizer(code, { ecmaVersion: "latest", onComment: comments });
	for (const tok of tokens) {
		const label = tok.type.label;
		if (label === "`") {
			if (stack.length === 0 || stack[stack.length - 1] !== braceDepth) {
				if (stack.length === 0) outerStart = tok.start;
				stack.push(braceDepth);
			} else {
				stack.pop();
				if (stack.length === 0) templates.push({ start: outerStart, end: tok.end });
			}
		} else if (label === "${" || label === "{") {
			braceDepth++;
		} else if (label === "}") {
			braceDepth--;
		}
	}
	return stripSpans(code, comments, templates);
}

/**
 * Produces both compact Japanese and compact English JS for one source file in a single pass.
 * Pure-English files skip AST parsing completely and only run Acorn's fast tokenizer.
 */
export function buildCodePair(code, say) {
	if (!has(code)) {
		const compact = compactAsciiCode(code);
		return [compact, compact];
	}
	const { found, comments, templates } = scanCode(code, true);
	const ja = stripSpans(code, comments, templates);
	if (found.length === 0) return [ja, ja];
	const en = stripAndTranslate(code, comments, templates, found, say);
	return [ja, en];
}

function stripAndTranslate(code, comments, templates, found, say) {
	const events = [];
	let tIdx = 0;
	for (const c of comments) {
		while (tIdx < templates.length && templates[tIdx].end <= c.start) tIdx++;
		if (tIdx < templates.length && c.start >= templates[tIdx].start && c.end <= templates[tIdx].end) continue;
		events.push({ kind: "comment", start: c.start, end: c.end, c });
	}
	for (const item of found) events.push({ kind: "lit", start: item.start, end: item.end, item });
	for (const tpl of templates) events.push({ kind: "tpl", start: tpl.start, end: tpl.end });
	events.sort((a, b) => a.start - b.start || (a.kind === "tpl" ? -1 : 1));
	const compactSlice = (from, to) =>
		to <= from
			? ""
			: code
					.slice(from, to)
					.replace(/^[ \t]+/gm, "")
					.replace(/\n{2,}/g, "\n");
	let out = "";
	let at = 0;
	for (let i = 0; i < events.length; i++) {
		const ev = events[i];
		if (ev.start < at) continue;
		out += compactSlice(at, ev.start);
		if (ev.kind === "tpl") {
			const inside = [];
			for (let j = i + 1; j < events.length && events[j].end <= ev.end; j++)
				if (events[j].kind === "lit") inside.push(events[j].item);
			out += inside.length > 0 ? applyRange(code, ev.start, ev.end, inside, say) : code.slice(ev.start, ev.end);
		} else if (ev.kind === "comment") {
			out +=
				ev.c.type === "Block" && code.slice(ev.c.start, ev.c.end).includes("\n")
					? "\n"
					: ev.c.type === "Block"
						? " "
						: "";
		} else {
			out += applyRange(code, ev.start, ev.end, [ev.item], say);
		}
		at = ev.end;
	}
	out += compactSlice(at, code.length);
	return out;
}

const PIECES =
	/<!--[\s\S]*?-->|<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|(>)([^<]+)(?=<)|(\s(?:title|aria-label|placeholder|alt|value|label|content)=")([^"]*)(?=")/g;
/** The page's own Japanese: texts between tags and the values of attributes, outside its styles and comments. */
export function textsOfPage(html) {
	const found = [];
	for (const [, , text, , attr] of html.matchAll(PIECES)) {
		const words = keyOf(text ?? attr ?? "");
		if (words && has(words)) found.push(words);
	}
	return found;
}
export const translatedPage = (html, say) =>
	html.replace(PIECES, (whole, open, text, name, attr) => {
		const words = text ?? attr;
		if (words === undefined || !has(words)) return whole;
		const word = say(keyOf(words));
		if (word === null) return whole;
		return (
			(open ?? name) +
			words.replace(words.trim(), () => (text === undefined ? word.replaceAll('"', "&quot;") : word))
		);
	});
