// The studio's page without a browser: jsdom for the page, a real Web Audio engine (node-web-audio-api, from the folder
// in WEBAUDIO) for offline sound, and a stand-in clock for live sound. It can't see: how things look needs a browser.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { JSDOM, VirtualConsole } from "jsdom";
import { CORE } from "../parts.mjs";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const core = CORE.map(read).join("\n");
/** All but the page's own small helpers, which need its document. */
const pure = [
	...CORE.filter((f) => f !== "shell/basics.js")
		.map(read)
		.join("\n")
		.matchAll(/^(?:async )?function (\w+)/gm),
].map((m) => m[1]);
const require = createRequire(process.env.WEBAUDIO ?? import.meta.url);
const wa = require("node-web-audio-api");
// The engine frees a buffer's samples with the buffer, even while a view of them is in use: each view keeps its buffer.
const buffersOf = new WeakMap();
const { getChannelData } = wa.AudioBuffer.prototype;
wa.AudioBuffer.prototype.getChannelData = function (channel) {
	const samples = getChannelData.call(this, channel);
	buffersOf.set(samples.buffer, this);
	return samples;
};
// jsdom looks every global up through a proxy, which makes a loop over samples a thousand times slower than in a
// browser: the pure functions run here instead, as they do in the page's worker.
const quick = new Function("AudioBuffer", `${core}\nreturn {${pure.join(",")}}`)(wa.AudioBuffer);
export function page({ state = {}, files = new Map(), music = null } = {}) {
	const errors = [];
	const vc = new VirtualConsole();
	vc.on("jsdomError", (e) => {
		if (!/Not implemented/.test(e.message)) errors.push(e.detail?.stack ?? e.message);
	});
	vc.on("error", (...a) => errors.push(a.join(" ")));
	const html = readFileSync(new URL("../../dist/studio.html", import.meta.url), "utf8");
	const saved = [];
	const hub = { mic: null };
	const dom = new JSDOM(html, {
		runScripts: "dangerously",
		pretendToBeVisual: true,
		virtualConsole: vc,
		url: "http://localhost/",
		beforeParse(w) {
			let v = structuredClone(state);
			const ws = [];
			w.pi = {
				state: {
					get value() {
						return v;
					},
					get: async () => v,
					watch(f) {
						ws.push(f);
						f(v);
					},
					change: async (f) => {
						const d = structuredClone(v);
						f(d);
						v = JSON.parse(JSON.stringify(d));
						for (const g of ws) g(v);
					},
				},
				ready: Promise.resolve(),
				files: {
					list: async () => [...files.values()].map(({ blob, ...r }) => ({ ...r, size: blob.size })),
					put: async (f, blob) => {
						files.set(f.id, { ...f, blob });
					},
					get: async (id) => files.get(id)?.blob ?? null,
					remove: async (id) => {
						files.delete(id);
					},
				},
				save: async (n, b) => {
					saved.push([n, b]);
				},
				copy: async () => {},
				awake: async () => {},
				mic: async (on) => {
					hub.micOn = on;
				},
				onMic: (f) => {
					hub.mic = f;
				},
				...(music ? { music } : {}),
			};
			for (const k of [
				"Float32Array",
				"Float64Array",
				"Uint8Array",
				"Int16Array",
				"Int32Array",
				"Uint16Array",
				"Uint32Array",
				"ArrayBuffer",
				"DataView",
			])
				w[k] = globalThis[k];
			w.OfflineAudioContext = wa.OfflineAudioContext;
			w.AudioBuffer = wa.AudioBuffer;
			w.TextDecoder = TextDecoder;
			w.structuredClone = structuredClone;
			w.Blob = Blob;
			w.File = File;
			w.Response = Response;
			w.URL.createObjectURL = () => "blob:x";
			w.URL.revokeObjectURL = () => {};
			w.Worker = class {
				postMessage({ id, m }) {
					setImmediate(async () => {
						let d;
						try {
							d = { id, r: await quick.runAudioJob(m) };
						} catch (e) {
							d = { id, x: String(e.message ?? e) };
						}
						this.onmessage({ data: d });
					});
				}
			};
			// live sound: an offline context's nodes under a clock that runs by the wall
			// `testClock.held`, in milliseconds, stops that clock for a test to turn by hand.
			w.testClock = { held: null, now: () => w.testClock.held ?? performance.now() };
			// biome-ignore lint/complexity/useArrowFunction: called with `new`, which arrow functions do not allow.
			w.AudioContext = function () {
				const c = new wa.OfflineAudioContext(2, 128, 44100);
				const t0 = w.testClock.now();
				return new Proxy(c, {
					get(o, k) {
						if (k === "currentTime") return (w.testClock.now() - t0) / 1000;
						if (k === "state") return "running";
						if (k === "resume" || k === "suspend") return async () => {};
						if (k === "outputLatency") return 0.02;
						// It never runs here; a gain can be connected both ways, as it can.
						if (k === "createScriptProcessor") return () => o.createGain();
						const x = o[k];
						return typeof x === "function" ? x.bind(o) : x;
					},
					set(_o, _k, _x) {
						return true;
					},
				});
			};
			const none = new Proxy(() => none, {
				get: (_, k) => (k === "measureText" ? () => ({ width: 10 }) : k === Symbol.toPrimitive ? () => 0 : none),
				set: () => true,
			});
			w.HTMLCanvasElement.prototype.getContext = (t) => (t === "2d" ? none : null);
			w.HTMLDialogElement.prototype.showModal ??= function () {
				this.open = true;
			};
			w.HTMLDialogElement.prototype.close ??= function (v) {
				this.open = false;
				if (v !== undefined) this.returnValue = v;
				this.onclose?.();
			};
			w.HTMLElement.prototype.scrollIntoView = () => {};
			w.HTMLElement.prototype.setPointerCapture = () => {};
			w.ResizeObserver = class {
				observe() {}
			};
			w.PointerEvent ??= w.MouseEvent;
			w.matchMedia ??= () => ({ matches: false });
		},
	});
	const w = dom.window;
	for (const k of pure) w[k] = quick[k];
	const ev = async (code) => {
		const v = await w.eval(`(async()=>{${code}})()`);
		return v === undefined ? v : JSON.parse(JSON.stringify(v));
	} /* plain values of this side */;
	/** Runs a function of a test in the page, with plain values in and out. */
	const run = (f, a) => ev(`return (${f})(${JSON.stringify(a) ?? ""})`);
	const wait = (ms) => new Promise((r) => setTimeout(r, ms));
	return {
		w,
		ev,
		run,
		wait,
		errors,
		saved,
		files,
		hub,
		$: (id) => w.document.getElementById(id),
		until: async (code, ms = 30_000) => {
			for (const end = Date.now() + ms; Date.now() < end; await wait(40)) {
				const v = await ev(`return (${code})`).catch(() => null);
				if (v) return v;
			}
			throw new Error(`never: ${code}\n${errors.slice(0, 3).join("\n")}`);
		},
		close: () => w.close(),
	};
}
