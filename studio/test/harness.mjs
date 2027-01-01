// The studio in its frame as the plugin's view holds it, without a Pi: the same sandbox and policy, the real
// `view/browser-files.ts`, and a project kept by the outer page (`outer-page.mjs`). `browser`: "webkit" (what the Mac app
// shows) or "chromium".
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import { chromium, webkit } from "playwright-core";

const fileUrl = (f) => new URL(`../../${f}`, import.meta.url);
export async function studio(browser, viewport = { width: 772, height: 704 }) {
	const csp = /const CSP = (\[[\s\S]*?\]\.join\("; "\));/
		.exec(readFileSync(fileUrl("view/frame.ts"), "utf8"))[1]
		// biome-ignore lint/suspicious/noTemplateCurlyInString: the source text of `frame.ts`.
		.replace("${SANDBOX}", "allow-scripts");
	const headers = {
		"content-type": "text/html; charset=utf-8",
		"content-security-policy": new Function(`return ${csp.replaceAll("`", '"')}`)(),
	};
	const outer = `<!doctype html><meta charset=utf-8>
<script type=importmap>{"imports":{"@earendil-works/pi-roam/v1":"/m/standalone/base.ts"}}</script>
<style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%;display:block}</style>
<iframe sandbox="allow-scripts" allow="autoplay *; fullscreen *"></iframe>
<script type=module src="/m/studio/test/outer-page.mjs"></script>`;
	const server = createServer((q, r) => {
		if (q.url === "/studio")
			r.writeHead(200, headers).end(
				readFileSync(fileUrl(process.env.PAGE === "en" ? "dist/studio.en.html" : "dist/studio.html")),
			);
		else if (q.url.startsWith("/m/"))
			r.writeHead(200, { "content-type": "text/javascript" }).end(
				stripTypeScriptTypes(readFileSync(fileUrl(q.url.slice("/m/".length)), "utf8")),
			);
		else r.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(outer);
	});
	await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
	const b = await (browser === "webkit"
		? webkit.launch()
		: chromium.launch({ args: ["--mute-audio", ...(process.env.GPU ? ["--use-angle=metal"] : [])] }));
	const errors = [];
	const s = {
		page: null,
		errors,
		frame: null,
		/** Lets time pass where time itself is what is tested: measured by the sound's own clock. */
		sounds: async (seconds) => {
			const from = await s.ev(() => {
				ensureAudio();
				return now();
			});
			await s.until((end) => now() >= end, 15_000 + seconds * 4000, from + seconds);
		},
		/** What was drawn last is on the screen. */
		drawn: () => s.ev(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))),
		/** Waits for something of the outer page, which stands for the Mac and Pi; answers it. */
		outside: async (f, a) => (await s.page.waitForFunction(f, a, { polling: 50, timeout: 60_000 })).jsonValue(),
		ev: (f, a) => s.frame.evaluate(f, a),
		until: async (f, ms = 15_000, a) => {
			for (const end = Date.now() + ms; ; await s.page.waitForTimeout(50)) {
				const v = await s.ev(f, a).catch(() => null);
				if (v) return v;
				if (Date.now() > end) throw new Error(`never: ${f}\n${errors.join("\n")}`);
			}
		},
		/** A page of its own with nothing kept from any before it. */
		fresh: async () => {
			await s.page?.context().close();
			errors.length = 0;
			s.page = await (await b.newContext({ viewport })).newPage();
			s.page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
			s.page.on("pageerror", (e) => errors.push(e.stack ?? String(e)));
			await s.open();
		},
		/** Loads the page again: what it kept is still there. */
		open: async () => {
			await s.page.goto(`http://127.0.0.1:${server.address().port}/`);
			s.frame = await (await s.page.waitForSelector("iframe")).contentFrame();
			await s.until("typeof booted!=='undefined'&&booted", 90_000);
			s.frame = await (await s.page.$("iframe")).contentFrame();
			await s.ev(() => showPage("dj"));
		},
		close: async () => {
			await b.close();
			server.close();
		},
	};
	await s.fresh();
	return s;
}
const pcm = (x, tag) => {
	const n = x.length;
	const b = Buffer.alloc(44 + n * 2);
	b.write("RIFF");
	b.writeUInt32LE(36 + n * 2, 4);
	b.write("WAVEfmt ", 8);
	b.writeUInt32LE(16, 16);
	b.writeUInt16LE(1, 20);
	b.writeUInt16LE(1, 22);
	b.writeUInt32LE(44100, 24);
	b.writeUInt32LE(88200, 28);
	b.writeUInt16LE(2, 32);
	b.writeUInt16LE(16, 34);
	b.write("data", 36);
	b.writeUInt32LE(n * 2, 40);
	for (let i = 0; i < n; i++) b.writeInt16LE((Math.max(-1, Math.min(1, x[i])) * 30000) | 0, 44 + i * 2);
	return tag ? Buffer.concat([tag, b]) : b;
};
// drums as a band plays them, the tempo wandering by `drift`; answers the file and where each beat really is
export function played(seconds, bpm, drift, lead = 0.6) {
	const sr = 44100;
	const x = new Float32Array(sr * seconds);
	const beats = [];
	let seed = 11;
	const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
	const hit = (at, f, d, v, noise) => {
		const p = Math.round(at * sr);
		for (let i = 0; i < d * sr * 5 && p + i < x.length; i++)
			x[p + i] += v * Math.exp(-i / sr / d) * (noise ? rnd() * 2 - 1 : Math.sin((2 * Math.PI * f * i) / sr));
	};
	for (let t = lead, b = 0; t < seconds - 0.4; b++) {
		beats.push(t);
		const len = 60 / (bpm * (1 + drift * Math.sin(b / 21)));
		const j = () => (rnd() - 0.5) * 0.012;
		if (b % 2) hit(t + j(), 190, 0.05, 0.5, true);
		else hit(t + j(), 60, 0.09, 0.7);
		hit(t + j(), 0, 0.012, 0.25, true);
		hit(t + len / 2 + j(), 0, 0.012, 0.2, true);
		t += len;
	}
	return { wav: pcm(x), beats };
}
// a dense drum loop as a WAV file, for what a real song asks of the page
export function wav(seconds = 20, bpm = 96) {
	const sr = 44100;
	const n = sr * seconds;
	const b = Buffer.alloc(44 + n * 2);
	const beat = (60 / bpm) * sr;
	b.write("RIFF");
	b.writeUInt32LE(36 + n * 2, 4);
	b.write("WAVEfmt ", 8);
	b.writeUInt32LE(16, 16);
	b.writeUInt16LE(1, 20);
	b.writeUInt16LE(1, 22);
	b.writeUInt32LE(sr, 24);
	b.writeUInt32LE(sr * 2, 28);
	b.writeUInt16LE(2, 32);
	b.writeUInt16LE(16, 34);
	b.write("data", 36);
	b.writeUInt32LE(n * 2, 40);
	let seed = 5;
	const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
	for (let i = 0; i < n; i++) {
		const k = i % beat;
		const h = i % (beat / 2);
		const s = (i + beat) % (beat * 2);
		const v =
			0.5 * Math.sin(k * 0.009) * Math.exp(-k / 6000) +
			0.16 * (random() * 2 - 1) * Math.exp(-h / 900) +
			0.3 * (random() * 2 - 1) * Math.exp(-s / 3500) +
			0.12 * Math.sin(i * 0.0157 * (1 + (Math.floor(i / beat / 4) % 3) * 0.12));
		b.writeInt16LE((Math.max(-1, Math.min(1, v)) * 14000) | 0, 44 + i * 2);
	}
	return b;
}
