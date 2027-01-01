// The studio's own analysis and deck code without a browser: a stand-in audio clock records every grain the deck
// schedules and adds them up, so what a held key does to the sound can be measured sample by sample.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { CORE } from "../parts.mjs";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const core = CORE.map(read).join("\n");
class Param {
	constructor(v = 0) {
		this.value = v;
		this.ev = [];
	}
	setValueAtTime(v, t) {
		this.ev.push(["set", t, v]);
		return this;
	}
	linearRampToValueAtTime(v, t) {
		this.ev.push(["lin", t, v]);
		return this;
	}
	setTargetAtTime(v, t, k) {
		this.ev.push(["tgt", t, v, k]);
		return this;
	}
	setValueCurveAtTime(c, t, d) {
		this.curve = [c, t, d];
		return this;
	}
	cancelScheduledValues() {
		return this;
	}
	at(t) {
		let v = this.value;
		let last = -1e9;
		for (const e of this.ev) {
			if (e[1] > t) {
				if (e[0] === "lin") return v + ((e[2] - v) * (t - last)) / (e[1] - last);
				break;
			}
			v = e[0] === "tgt" ? e[2] + (v - e[2]) * Math.exp(-(t - e[1]) / e[3]) : e[2];
			last = e[1];
		}
		return v;
	}
}
export function deckOf(channel, { sr = 44100, bpm = 90, beats = null } = {}) {
	const grains = [];
	const ctx = {
		currentTime: 0,
		sampleRate: sr,
		state: "running",
		createGain: () => ({
			gain: new Param(1),
			connect(n) {
				this.to = n;
				return n;
			},
			disconnect() {},
		}),
		createBufferSource: () => ({
			playbackRate: new Param(1),
			connect(n) {
				this.to = n;
				return n;
			},
			start(at, o, d) {
				grains.push({ s: this, at, o, d });
			},
			stop(t) {
				this.end = t;
			},
		}),
	};
	const world = vm.createContext({ console, performance, setTimeout, project: {}, document: { hidden: false } });
	vm.runInContext(
		`${core}
		let audioCtx = null, lastFrameAt = 1e15, deckA, deckB;
		const MIXER_PARAMS = {}, renderDj = () => {}, outputLag = () => 0, now = () => audioCtx.currentTime;
		${read("dj/deck.js")}
		globalThis.T = {
			Deck, scanSilence, asMonoBuffer,
			setCtx: (ctx) => { audioCtx = ctx; },
			pair: (a, b) => { deckA = a; deckB = b; },
		};`,
		world,
	);
	const { Deck, scanSilence, asMonoBuffer } = world.T;
	world.T.setCtx(ctx);
	const d = new Deck("A");
	const e = new Deck("B");
	world.T.pair(d, e);
	const b = { ...asMonoBuffer(channel, sr), duration: channel.length / sr, numberOfChannels: 1 };
	const got = scanSilence(b);
	d.n = { trim: ctx.createGain() };
	Object.assign(d, {
		buffer: b,
		bpm,
		off: 0,
		grid: 4,
		beats,
		wave: got.wave,
		dec: got.dec,
		hits: got.hits,
		track: { id: "t" },
		tail: b.duration,
	});
	// plays `seconds` from `from` at `pct`, in 25 ms steps, and answers what would be heard
	d.hear = (from, pct, seconds) => {
		grains.length = 0;
		ctx.currentTime = 1;
		d.pct = pct;
		d.at = from;
		d.lock = true;
		d.start(from, 1);
		for (let t = 1; t < 1 + seconds; t += 0.025) {
			ctx.currentTime = t;
			d.grains();
		}
		const out = new Float32Array(Math.round(seconds * sr));
		for (const { s, at, o, d: dur } of grains) {
			const g = s.to.gain;
			const seg = s.to.to.gain;
			const whole = s.to.to.to.gain; // Fades what was laid out to nothing when the deck starts anew.
			const r = s.playbackRate.value;
			const n = Math.round((dur / r) * sr);
			const p0 = Math.round((at - 1) * sr);
			for (let i = 0; i < n; i++) {
				const k = p0 + i;
				if (k < 0 || k >= out.length) continue;
				const t = at + i / sr;
				const x = (o + (i / sr) * r) * sr;
				const j = x | 0;
				if (j + 1 >= channel.length) break;
				const c = g.curve
					? (() => {
							const q = ((t - g.curve[1]) / g.curve[2]) * (g.curve[0].length - 1);
							const m = Math.min(g.curve[0].length - 2, q | 0);
							return g.curve[0][m] + (g.curve[0][m + 1] - g.curve[0][m]) * (q - m);
						})()
					: 1;
				if (t >= s.end) break;
				out[k] += (channel[j] + (channel[j + 1] - channel[j]) * (x - j)) * c * seg.at(t) * whole.at(t);
			}
		}
		return out;
	};
	return d;
}
