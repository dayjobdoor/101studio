import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { it } from "node:test";
import type { Network } from "./score-fetch.ts";
import { fetchSheet, textOfPage } from "./sheet-fetch.ts";

/** One host of a made-up internet that answers with `body` whatever is asked. */
const answering = (body: string | Buffer, address = "93.184.216.34"): Network => ({
	resolve: async () => [{ address, family: 4 }],
	open: async () => ({ status: 200, headers: {}, body: Readable.from([Buffer.from(body)]) }),
});
const PAGE = `<!doctype html><html><head><title>FE103NV2 | Fostex</title><style>p{color:red}</style></head><body>
<nav>Home</nav><script>var fs = 99</script><!-- fs 77 Hz -->
<table><tr><th>fs (F0)</th><td>91.8&nbsp;Hz</td></tr><tr><th>Sd</th><td>50 cm&sup2;</td></tr></table>
<dl><dt>Re</dt><dd>7.7&#8486;</dd></dl></body></html>`;

it("gives a page's words as one reads them, a line for each row", () => {
	assert.deepEqual(textOfPage(PAGE), {
		title: "FE103NV2 | Fostex",
		text: "fs (F0) 91.8 Hz\nSd 50 cm²\nRe\n7.7\u2126",
	});
});
it("is soon done with a page made to keep it busy", () => {
	const start = performance.now();
	for (const piece of ["<", "<!--", "<title", "<script>", "<p "]) textOfPage(piece.repeat(1_000_000 / piece.length));
	assert.ok(performance.now() - start < 2_000);
});
it("reads the page at an address", async () => {
	const { text } = await fetchSheet("https://a.example.org/fe103", answering(PAGE));
	assert.match(text, /fs \(F0\) 91\.8 Hz/);
});
it("reads a page in the encoding it names", async () => {
	const page = Buffer.concat([
		Buffer.from('<html><head><meta charset="shift_jis"></head><body><p>'),
		Buffer.from([0x8c, 0xfb, 0x8c, 0x61]), // 口径
		Buffer.from("</p></body></html>"),
	]);
	assert.equal((await fetchSheet("https://a.example.org/", answering(page))).text, "口径");
});
it("refuses an address within the home", async () => {
	await assert.rejects(fetchSheet("https://a.example.org/", answering(PAGE, "192.168.1.1")), /not on the public/);
});
it("refuses a file that is neither a page nor a PDF", async () => {
	await assert.rejects(fetchSheet("https://a.example.org/x.zip", answering("PK\x03\x04")), /no page and no PDF/);
});
/** The smallest PDF with a line of text. */
function pdfSaying(text: string): Buffer {
	const stream = `BT /F1 12 Tf 20 100 Td (${text}) Tj ET`;
	const parts = [
		"<</Type/Catalog/Pages 2 0 R>>",
		"<</Type/Pages/Kids[3 0 R]/Count 1>>",
		"<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
		`<</Length ${stream.length}>>stream\n${stream}\nendstream`,
		"<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
	];
	let file = "%PDF-1.4\n";
	const places = parts.map((part, i) => {
		const at = file.length;
		file += `${i + 1} 0 obj${part}endobj\n`;
		return at;
	});
	const table = places.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("");
	return Buffer.from(
		`${file}xref\n0 6\n0000000000 65535 f \n${table}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${file.length}\n%%EOF`,
	);
}
it("reads the text of a PDF", { skip: process.platform !== "darwin" }, async () => {
	const { title, text } = await fetchSheet("https://a.example.org/2226H.pdf", answering(pdfSaying("Fs: 40 Hz")));
	assert.deepEqual([title, text.trim()], ["2226H.pdf", "Fs: 40 Hz"]);
});
it("says so when a PDF holds no text", { skip: process.platform !== "darwin" }, async () => {
	await assert.rejects(fetchSheet("https://a.example.org/scan.pdf", answering(pdfSaying(""))), /pictures only/);
});
