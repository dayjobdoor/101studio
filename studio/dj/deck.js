// One DJ deck: playback, scratching, key lock, sync, loops and cues.

class Deck {
	constructor(id) {
		Object.assign(this, {
			id,
			track: null,
			buffer: null,
			playing: false,
			at: 0,
			t0: 0,
			pct: 0,
			loop: null,
			cue: 0,
			hot: Array(8).fill(null),
			sync: false,
			p: {},
			bpm: 120,
			off: 0,
			down: 0,
			beats: null,
			mult: 1,
			lean: 0,
			turns: [],
			head: 0,
			tail: 0,
			job: 0,
			mode: "CUE",
			held8: [],
			lock: true,
			ear: false,
			semi: 0,
			slipOn: false,
		});
		for (const param in MIXER_PARAMS) this.p[param] = MIXER_PARAMS[param][3];
	}
	get rate() {
		return 1 + this.pct / 100;
	}
	get other() {
		return this === deckA ? deckB : deckA;
	}
	get dur() {
		return this.buffer ? this.buffer.duration : 0;
	}
	wire() {
		const createFilter = (type, freq) => {
			const filter = audioCtx.createBiquadFilter();
			filter.type = type;
			filter.frequency.value = freq;
			return filter;
		};
		this.n = {
			low: createFilter("lowshelf", 220),
			mid: createFilter("peaking", 1000),
			hi: createFilter("highshelf", 4200),
			lp: createFilter("lowpass", 20000),
			hp: createFilter("highpass", 10),
			vol: audioCtx.createGain(),
			x: audioCtx.createGain(),
			an: audioCtx.createAnalyser(),
			trim: audioCtx.createGain(),
			gate: audioCtx.createGain(),
			es: audioCtx.createGain(),
			ed: audioCtx.createDelay(3),
			ef: audioCtx.createGain(),
			el: createFilter("lowpass", 5200),
			rs: audioCtx.createGain(),
			ear: audioCtx.createGain(),
		};
		{
			const nodes = this.n;
			nodes.es.gain.value = nodes.rs.gain.value = 0;
			nodes.el.Q.value = nodes.lp.Q.value = nodes.hp.Q.value = FLAT_Q;
			nodes.ef.gain.value = 0.55;
			nodes.x.connect(nodes.es).connect(nodes.ed).connect(nodes.el).connect(sourceInput(this.id));
			nodes.el.connect(nodes.ef).connect(nodes.ed);
			nodes.x.connect(nodes.rs).connect(djReverb);
		} // After the fader, so that an echo rings on when the deck is faded out.
		this.n.mid.Q.value = 0.7;
		this.n.an.fftSize = 1024;
		const nodes = this.n;
		nodes.trim.gain.value = (this.gain || 1) * 10 ** ((this.trim || 0) / 20);
		nodes.trim.connect(nodes.low);
		nodes.low
			.connect(nodes.mid)
			.connect(nodes.hi)
			.connect(nodes.lp)
			.connect(nodes.hp)
			.connect(nodes.gate)
			.connect(nodes.vol)
			.connect(nodes.x)
			.connect(sourceInput(this.id));
		nodes.vol.connect(nodes.an);
		nodes.ear.gain.value = this.ear ? 1 : 0;
		nodes.gate.connect(nodes.ear).connect(phonesBus.decks);
		// Scratching reads the buffer sample by sample in both directions. The frame's CSP blocks worklets, so it uses a ScriptProcessor.
		this.sp = audioCtx.createScriptProcessor(256, 0, 2);
		this.sp.onaudioprocess = (event) => {
			const scratch = this.scr;
			const buffer = event.outputBuffer;
			if (!scratch || !this.buffer) return;
			const from = scratch.cur;
			// A hand on the screen gives places to run after; a record also its speed, which carries on between them.
			const moved = scratch.speed == null ? 0 : (scratch.speed * buffer.length) / buffer.sampleRate;
			scratch.to += moved;
			const to = clamp(from + moved + (scratch.to - moved - from) * (moved ? 0.12 : 0.35), 0, this.dur);
			const samples = this.buffer.getChannelData(0);
			const right = this.buffer.getChannelData(Math.min(1, this.buffer.numberOfChannels - 1));
			const sampleRate = this.buffer.sampleRate;
			const leftOut = buffer.getChannelData(0);
			const rightOut = buffer.getChannelData(1);
			const length = leftOut.length;
			// A deck with stems is mixed as `stemIn` does: the whole song, less the drums and the bass that are off.
			const hasStems = this.buffer.numberOfChannels > 2;
			const [drums, bass, music] = hasStems ? this.sg : [1, 1, 1];
			const [leftDrums, rightDrums, bothBass] = hasStems
				? [2, 3, 4].map((channel) => this.buffer.getChannelData(channel))
				: [];
			const at = (whole, drumPart, j) =>
				hasStems
					? (whole[j] || 0) * music + (drumPart[j] || 0) * (drums - music) + (bothBass[j] || 0) * (bass - music)
					: whole[j] || 0;
			const amp = Math.min(1, ((Math.abs(to - from) * sampleRate) / length) * 4);
			for (let i = 0; i < length; i++) {
				const x = (from + ((to - from) * i) / length) * sampleRate;
				const j = x | 0;
				const fraction = x - j;
				const gain = scratch.amp + ((amp - scratch.amp) * i) / length;
				leftOut[i] = (at(samples, leftDrums, j) * (1 - fraction) + at(samples, leftDrums, j + 1) * fraction) * gain;
				rightOut[i] = (at(right, rightDrums, j) * (1 - fraction) + at(right, rightDrums, j + 1) * fraction) * gain;
			}
			scratch.amp = amp;
			scratch.cur = to;
		};
		for (const param in this.p) this.apply(param);
		applyDjSettings();
	}
	apply(param) {
		if (!audioCtx || !this.n) return;
		const value = this.p[param];
		const nodes = this.n;
		if (param === "vol") glideTo(nodes.vol.gain, value * value);
		else if (param === "flt") {
			glideTo(nodes.lp.frequency, value < -0.02 ? 20000 * 0.006 ** -value : 20000);
			glideTo(nodes.hp.frequency, value > 0.02 ? 10 * 600 ** value : 10);
			this.shapeFilter();
		} else glideTo(nodes[param].gain, value);
	}
	/**
	 * The filter has its character, a lift at its corner, on the side that is turned or `swept` ("lp" or "hp"). The side
	 * that rests lets the song through as it is: with the lift it would raise the lowest and the highest of every song.
	 */
	shapeFilter(character = djSettings().res, swept = null) {
		const turned = this.p.flt;
		glideTo(this.n.lp.Q, turned < -0.02 || swept === "lp" ? character : FLAT_Q);
		glideTo(this.n.hp.Q, turned > 0.02 || swept === "hp" ? character : FLAT_Q);
	}
	pos(time = now()) {
		if (this.scr) return audioCtx.state === "running" ? this.scr.cur : this.scr.to;
		if (!this.playing) return this.at;
		if (this.braking) {
			const x = clamp(time - this.t0, 0, BRAKE_SECONDS);
			return Math.min(this.dur, this.at + this.brakedFrom * (x - (x * x) / 2 / BRAKE_SECONDS));
		}
		let position = this.at + Math.max(0, time - this.t0) * this.rate;
		const loop = this.loop;
		if (loop && position >= loop.b) position = loop.a + mod(position - loop.a, loop.b - loop.a);
		return Math.min(position, this.dur);
	}
	anchor() {
		const time = now();
		if (this.playing && time >= this.t0) {
			this.at = this.pos(time);
			this.t0 = time;
		}
	}
	halt(when = now()) {
		if (!this.src) return;
		const { s: source, g: gain, gr: grains } = this.src;
		this.src = null;
		gain.gain.setTargetAtTime(0, when, 0.002);
		if (source) {
			source.onended = null;
			source.stop(when + 0.02);
		} else
			for (const x of grains)
				try {
					x.stop(when + 0.02);
				} catch {}
	}
	// The position heard now, for drawing and for positions marked by ear.
	heard() {
		return this.playing && !this.scr ? this.pos(now() - outputLag()) : this.pos();
	}
	// Converts between song time and beat number, on a steady grid or on the beats as played.
	bn(position) {
		const beats = this.beats;
		if (!beats) return ((position - this.off) * this.bpm) / 60;
		let lo = 0;
		let hi = beats.length - 1;
		if (position <= beats[0]) return (position - beats[0]) / (beats[1] - beats[0]) - this.down;
		if (position >= beats[hi]) return hi + (position - beats[hi]) / (beats[hi] - beats[hi - 1]) - this.down;
		while (hi - lo > 1) {
			const middle = (lo + hi) >> 1;
			if (beats[middle] <= position) lo = middle;
			else hi = middle;
		}
		return lo + (position - beats[lo]) / (beats[hi] - beats[lo]) - this.down;
	}
	bt(beatNumber) {
		const beats = this.beats;
		if (!beats) return this.off + (beatNumber * 60) / this.bpm;
		beatNumber += this.down;
		const last = beats.length - 1;
		if (beatNumber <= 0) return beats[0] + beatNumber * (beats[1] - beats[0]);
		if (beatNumber >= last) return beats[last] + (beatNumber - last) * (beats[last] - beats[last - 1]);
		const i = beatNumber | 0;
		return beats[i] + (beatNumber - i) * (beats[i + 1] - beats[i]);
	}
	tempoAt(position) {
		if (!this.beats) return this.bpm;
		const beatNumber = this.bn(position);
		return 480 / (this.bt(beatNumber + 4) - this.bt(beatNumber - 4));
	}
	get pace() {
		return this.tempoAt(this.pos()) * this.rate;
	}
	get left() {
		return this.loop ? Infinity : Math.max(0, (this.tail || this.dur) - this.pos()) / this.rate;
	}
	// How much higher the song sounds: the semitones chosen, and what moves it to the chosen reference A.
	get bend() {
		return this.tuning * 2 ** (this.semi / 12);
	}
	get tuning() {
		if (!project.a4 || !this.track) return 1;
		const facts = this.track.file ? songFacts(this.track) : null;
		const cents = project.fit !== 0 && facts?.tight > 0.22 ? facts.cents || 0 : 0;
		return clamp((project.a4 / 440) * 2 ** (-cents / 1200), 0.94, 1.06);
	}
	get held() {
		return (
			!this.braking &&
			((this.lock && (Math.abs(this.pct) > 0.005 || (this.sync && !!(this.beats || this.other.beats)))) ||
				Math.abs(this.bend - 1) > 4e-4) &&
			!(this.loop && this.loop.b - this.loop.a < 0.2)
		);
	}
	start(position, when) {
		this.halt(when);
		const gain = audioCtx.createGain();
		gain.gain.setValueAtTime(0, when);
		gain.gain.linearRampToValueAtTime(1, when + 0.003);
		gain.connect(this.buffer.numberOfChannels > 2 ? this.stemIn() : this.n.trim);
		this.at = position;
		this.t0 = when;
		this.playing = true;
		if (this.held) {
			const seg = audioCtx.createGain();
			seg.connect(gain);
			this.src = { g: gain, seg, gr: new Set(), next: when, prev: null, skip: 0 };
			this.grains();
			return;
		}
		const source = audioCtx.createBufferSource();
		source.buffer = this.buffer;
		source.playbackRate.value = this.rate;
		if (this.loop) {
			source.loop = true;
			source.loopStart = this.loop.a;
			source.loopEnd = this.loop.b;
		}
		source.connect(gain);
		source.start(when, position);
		this.src = { s: source, g: gain };
		source.onended = () => {
			if (this.src?.s === source) this.ended();
		};
	}
	ended() {
		this.halt();
		this.playing = false;
		this.at = this.dur;
		this.fresh = false; // It has played out: the auto DJ takes another song for this deck.
		renderDj();
	}
	// Key lock: overlapping 90 ms grains at the original speed, each aligned to best continue the previous one (WSOLA).
	// They are laid out `ahead` seconds: little while the page draws, more while it may not come back in time.
	grains(ahead = document.hidden || performance.now() - lastFrameAt > 500 ? 1.6 : 0.26) {
		const playing = this.src;
		if (!playing?.gr) return;
		const time = now();
		if (this.pos(time) >= this.dur - 0.02 && !this.loop && !this.braking) {
			this.ended();
			return;
		}
		if (playing.next < time - 0.02) {
			playing.next = time + 0.01;
			playing.prev = null;
		}
		const grainRate = (this.lock ? 1 : this.rate) * this.bend;
		const grain = (at, offset) => {
			const source = audioCtx.createBufferSource();
			const gain = audioCtx.createGain();
			source.buffer = this.buffer;
			source.playbackRate.value = grainRate;
			gain.gain.setValueCurveAtTime(playing.prev == null ? FIRST_GRAIN_WINDOW : HANN_WINDOW, at, 2 * GRAIN_HOP);
			source.connect(gain).connect(playing.seg);
			source.start(at, offset, 2 * GRAIN_HOP * grainRate);
			playing.gr.add(source);
			source.onended = () => playing.gr.delete(source);
			playing.prev = offset;
			playing.next = at + GRAIN_HOP;
		};
		while (playing.next < time + ahead) {
			const at = playing.next;
			const want = this.pos(at);
			let offset = want;
			if (offset >= this.dur - GRAIN_HOP) break;
			if (playing.prev != null) offset = this.fitGrain(playing.prev + GRAIN_HOP * grainRate, offset);
			grain(at, Math.max(0, offset));
			const hits = this.hits;
			let lo = 0;
			let hi = hits.length;
			while (lo < hi) {
				const middle = (lo + hi) >> 1;
				if (hits[middle] < want) lo = middle + 1;
				else hi = middle;
			}
			for (; lo < hits.length; lo++) {
				const hitTime = hits[lo];
				const hitAt = at + (hitTime - want) / this.rate;
				const cut = hitAt - GRAIN_LEAD;
				if (cut >= at + GRAIN_HOP || (this.loop && hitTime >= this.loop.b)) break;
				if (hitAt <= playing.skip || hitTime < GRAIN_LEAD) continue;
				const cutAt = Math.max(at, cut);
				const seg = audioCtx.createGain();
				playing.seg.gain.setValueAtTime(1, cutAt);
				playing.seg.gain.linearRampToValueAtTime(0, cutAt + GRAIN_FADE);
				seg.gain.setValueAtTime(0, cutAt);
				seg.gain.linearRampToValueAtTime(1, cutAt + GRAIN_FADE);
				seg.connect(playing.g);
				playing.seg = seg;
				playing.prev = null;
				playing.skip = hitAt + 0.03;
				grain(
					cutAt,
					Math.max(0, this.join(offset + (cutAt - at) * grainRate, hitTime - (hitAt - cutAt) * grainRate)),
				);
				break;
			}
		}
	}
	// A hit may land up to PHASE_TOLERANCE early or late, inaudibly, so that a held bass note stays in phase.
	join(from, to) {
		const decimated = this.dec;
		const lowRate = this.buffer.sampleRate / 8;
		const fromIndex = Math.round(from * lowRate);
		const toIndex = Math.round(to * lowRate);
		const length = Math.round(0.02 * lowRate);
		const search = Math.round(PHASE_TOLERANCE * lowRate);
		if (
			fromIndex < 0 ||
			fromIndex + length >= decimated.length ||
			toIndex - search < 0 ||
			toIndex + search + length >= decimated.length
		)
			return to;
		let top = -2;
		let at = 0;
		for (let k = -search; k <= search; k++) {
			let dot = 0;
			let energy = 1e-9;
			for (let i = 0; i < length; i++) {
				const value = decimated[toIndex + k + i];
				dot += decimated[fromIndex + i] * value;
				energy += value * value;
			}
			const score = dot / Math.sqrt(energy);
			if (score > top) {
				top = score;
				at = k;
			}
		}
		return to + at / lowRate;
	}
	fitGrain(from, to) {
		const decimated = this.dec;
		const lowRate = this.buffer.sampleRate / 8;
		const fromIndex = Math.round(from * lowRate);
		const toIndex = Math.round(to * lowRate);
		const length = Math.round(GRAIN_HOP * lowRate);
		const search = Math.round(0.009 * lowRate);
		if (
			fromIndex < 0 ||
			fromIndex + length >= decimated.length ||
			toIndex - search < 0 ||
			toIndex + search + length >= decimated.length
		)
			return to;
		const best = (x, y, len, range, arr, strideStep) => {
			let top = -2;
			let at = 0;
			for (let k = -range; k <= range; k++) {
				let dot = 0;
				let energy = 1e-9;
				for (let i = 0; i < len; i += strideStep) {
					const value = arr[y + k + i];
					dot += arr[x + i] * value;
					energy += value * value;
				}
				const score = (dot / Math.sqrt(energy)) * (1 - (dot > 0 ? 0.25 : -0.25) * (k / range) ** 2);
				if (score > top || top === -2) {
					top = score;
					at = k;
				}
			}
			return at;
		};
		const shift = best(fromIndex, toIndex, length, search, decimated, 1);
		const samples = this.buffer.getChannelData(0);
		const sampleRate = this.buffer.sampleRate;
		const fromSample = Math.round(from * sampleRate);
		const toSample = (toIndex + shift) * 8;
		const compared = Math.round(GRAIN_HOP * sampleRate * 0.6);
		if (toSample - 8 < 0 || toSample + 8 + compared >= samples.length || fromSample + compared >= samples.length)
			return (toIndex + shift) / lowRate;
		return (toSample + best(fromSample, toSample, compared, 8, samples, 3)) / sampleRate;
	}
	retune() {
		if (this.playing && !this.braking) {
			const time = now() + 0.01;
			this.start(this.pos(time), time);
		}
		renderDj();
	}
	// Moves the key by whole semitones; the tempo stays.
	setSemi(semi) {
		this.semi = clamp(semi, -12, 12);
		this.retune();
	}
	get keyName() {
		return shiftedKey(this.track?.key || songFacts(this.track || {}).key, this.semi);
	}
	// Moves the key by as little as makes it the other song's, or its relative major or minor. Again: back to its own.
	matchKey() {
		const own = this.track?.key || songFacts(this.track || {}).key;
		const target = circleOfFifths({ key: this.other.keyName });
		if (!own || !target) {
			showToast("キーが分からない曲があるので、合わせられません。", true);
			return;
		}
		const shift = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6].find(
			(semi) => circleOfFifths({ key: own }, semi).n === target.n,
		);
		this.setSemi(this.semi === shift ? 0 : shift);
		showToast(
			this.semi
				? `デッキ${this.id} のキーを ${own} から ${this.keyName} にしました（${signed(this.semi)}）。`
				: `デッキ${this.id} は元のキー ${own} です。`,
		);
	}
	setLock(on) {
		this.lock = on;
		if (this.playing && Math.abs(this.pct) > 0.005) {
			const time = now() + 0.01;
			this.start(this.pos(time), time);
		}
		renderDj();
	}
	seek(position) {
		position = clamp(position, 0, Math.max(0, this.dur - 0.01));
		// Whoever goes elsewhere by hand wants no way back: slip would bring them to where the song was before.
		if (!(this.loop && position >= this.loop.a && position < this.loop.b)) this.loop = this.slip = null;
		if (this.playing) this.start(position, now() + 0.01);
		else this.at = position;
		recordGoesOnFrom(this, position);
		renderDj();
	}
	play() {
		if (!this.buffer) return;
		ensureAudio();
		// Under a hand on the record nothing starts: it plays from where the hand lets it go.
		if (this.scr) {
			this.scr.was = true;
			this.noteStart();
			renderDj();
			return;
		}
		if (this.at >= this.dur - 0.05) this.at = this.cue || 0;
		this.noteStart();
		const when = now() + 0.03;
		this.start(this.sync && this.other.playing ? this.aligned(when) : this.at, when);
		renderDj();
	}
	noteStart() {
		if (!this.track || autoDjHistory.at(-1) === this.track.id) return;
		autoDjHistory.push(this.track.id);
		notePlayedSong(this.track);
	}
	/** Plays on from `position` after a record was let go. */
	putDown(position) {
		if (this.scr) {
			this.scr = null;
			this.sp.disconnect();
		}
		this.slip = null;
		this.sync = false;
		this.noteStart();
		this.start(clamp(position, 0, this.dur - 0.02), now() + 0.005);
		renderDj();
	}
	pause() {
		if (this.scr) this.scr.was = false;
		this.at = this.pos();
		this.slip = null;
		this.braking = false;
		this.halt();
		this.playing = false;
		renderDj();
	}
	toggle() {
		if (this.scr ? this.scr.was : this.playing) {
			if (autoDjOn && deckOnAir() === this) setAutoDj(false);
			this.pause();
		} else this.play();
	}
	doCue() {
		if (this.playing) {
			this.pause();
			this.at = this.cue;
			// As when the deck is taken elsewhere by hand: a loop the cue point lies outside of is left for good.
			if (this.loop && !(this.cue >= this.loop.a && this.cue < this.loop.b)) this.loop = null;
		} else {
			noteCueStep(this.track, "cue", this.cue, this.at);
			this.cue = this.at;
			saveCues(this);
		}
		renderDj();
	}
	// Slip: the song goes on unheard under a loop, a scratch or a held hot cue, and is heard again from there.
	setSlip(on) {
		this.slipOn = on;
		if (!on) this.slip = null;
		renderDj();
	}
	markSlip() {
		if (this.slipOn && this.playing && !this.slip) this.slip = { p: this.pos(), t: now() };
	}
	down8(i, shift) {
		const mode = (this.held8[i] = this.mode);
		if (mode === "PAD") {
			playPad(i);
			return;
		}
		if (!this.buffer) return;
		if (mode === "CUE") {
			if (shift) this.clearHot(i);
			else if (this.hot[i] == null) this.setHot(i);
			else {
				this.markSlip();
				const { slip } = this;
				this.jumpTo(this.hot[i]);
				this.slip = slip;
			}
		} else if (mode === "LOOP") this.setLoop(LOOP_BEATS[i]);
		else if (mode === "JUMP") this.skip(JUMP_BEATS[i]);
		else if (mode === "ROLL") this.rollOn(ROLL_BEATS[i]);
		else if (mode === "STEM") toggleStem(this, i);
		else if (mode === "KEY") KEY_SHIFTS[i] == null ? this.matchKey() : this.setSemi(KEY_SHIFTS[i]);
		else startDeckEffect(this, i);
	}
	up8(i) {
		const mode = this.held8[i];
		this.held8[i] = null;
		if (mode === "PAD") releasePad(i);
		else if (mode === "ROLL" || (mode === "CUE" && this.slip)) this.rollOff();
		else if (mode === "FX") stopDeckEffect(this, i);
	}
	snapBeat(position) {
		return clamp(this.bt(Math.round(this.bn(position))), 0, this.dur - 0.02);
	}
	setHot(i, position = null) {
		const at = position ?? (this.playing && quantizeOn ? this.snapBeat(this.heard()) : this.heard());
		noteCueStep(this.track, i, this.hot[i], at);
		this.hot[i] = at;
		saveCues(this);
		renderDj();
	}
	clearHot(i) {
		if (this.hot[i] == null) return;
		const step = noteCueStep(this.track, i, this.hot[i], null);
		this.hot[i] = null;
		saveCues(this);
		renderDj();
		showToast(`キュー ${i + 1} を消しました。`, false, offerUndo(step));
	}
	// When quantized, a jump keeps the position within the beat, so it lands in time despite late fingers or speakers.
	jumpTo(position) {
		if (!this.playing || !quantizeOn) return this.seek(position);
		const beatNumber = this.bn(this.pos(now() + 0.01));
		let withinBeat = beatNumber - Math.floor(beatNumber);
		if (withinBeat > 0.5) withinBeat -= 1;
		this.seek(this.bt(Math.round(this.bn(position)) + withinBeat));
	}
	skip(beats) {
		this.loop = this.slip = null;
		this.seek(this.bt(this.bn(this.pos(now() + (this.playing ? 0.01 : 0))) + beats));
	}
	nudge(seconds) {
		if (this.sync) this.lean += (seconds * this.pace) / 60;
		this.seek(this.pos(now() + (this.playing ? 0.01 : 0)) + seconds);
	}
	brake() {
		if (!this.playing || this.braking) return;
		const position = this.pos(now() + 0.005);
		if (autoDjOn && deckOnAir() === this) setAutoDj(false);
		this.sync = false;
		this.loop = this.slip = null;
		this.braking = true;
		this.brakedFrom = this.rate;
		const time = now() + 0.005;
		this.start(position, time);
		const rate = this.src.s.playbackRate;
		rate.setValueAtTime(this.rate, time);
		rate.linearRampToValueAtTime(0.001, time + BRAKE_SECONDS);
		setTimeout(
			() => {
				if (!this.braking) return;
				const stopped = this.pos();
				this.halt();
				this.braking = false;
				this.playing = false;
				this.at = stopped;
				renderDj();
			},
			BRAKE_SECONDS * 1000 + 20,
		);
	}
	grab() {
		if (!this.buffer || this.scr) return;
		ensureAudio();
		const was = this.playing && !this.braking;
		const position = this.pos();
		this.markSlip();
		this.braking = false;
		this.halt();
		this.playing = false;
		this.at = position;
		this.loop = null;
		this.scr = { cur: position, to: position, amp: 0, was };
		this.sp.connect(this.n.trim);
		renderDj();
	}
	drag(seconds) {
		if (this.scr) this.scr.to = clamp(this.scr.to + seconds, 0, this.dur - 0.02);
		needsRedraw = true;
	}
	drop() {
		const scratch = this.scr;
		if (!scratch) return;
		this.scr = null;
		this.sp.disconnect();
		const slip = this.slip;
		this.slip = null;
		this.at = slip ? Math.min(this.dur - 0.01, slip.p + (now() + 0.005 - slip.t) * this.rate) : scratch.to;
		if (scratch.was) this.start(this.at, now() + 0.005);
		renderDj();
	}
	rollOn(beats) {
		if (!this.playing) return;
		this.slip = { p: this.pos(), t: now() };
		this.loop = null;
		this.setLoop(beats);
	}
	rollOff() {
		const slip = this.slip;
		this.slip = null;
		if (!slip) return;
		this.loop = null;
		if (this.playing)
			this.start(Math.min(this.dur - 0.01, slip.p + (now() + 0.005 - slip.t) * this.rate), now() + 0.005);
		renderDj();
	}
	setPct(percentChange, user = true) {
		// A brake runs out as it began: the new tempo is for the next start.
		if (!this.braking) this.anchor();
		this.pct = clamp(percentChange, -16, 16);
		if (this.src && !this.braking) {
			if (this.held === !!this.src.s) {
				const time = now() + 0.01;
				this.start(this.pos(time), time);
			} else this.src.s?.playbackRate.setValueAtTime(this.rate, now());
		}
		if (user) this.sync = false;
		if (this.other.sync) this.other.match();
		renderDj();
	}
	match() {
		const target = this.other.pace;
		const own = this.tempoAt(this.pos());
		for (const multiple of [1, 0.5, 2]) {
			const pct = ((target * multiple) / own - 1) * 100;
			if (Math.abs(pct) <= 16) {
				this.mult = multiple;
				this.setPct(pct, false);
				return true;
			}
		}
		return false;
	}
	aligned(when) {
		const other = this.other;
		const whole = this.mult === 1 && this.grid === 4 && other.grid === 4 ? 4 : 1;
		const have = this.bn(this.playing ? this.pos(when) : this.at);
		let distance = mod(other.bn(other.pos(when)) * (this.mult || 1) + this.lean - have, whole);
		if (distance > whole / 2) distance -= whole;
		let target = this.bt(have + distance);
		while (target < 0) target = this.bt(have + (distance += whole));
		return Math.min(target, this.dur - 0.01);
	}
	setSync(on, quiet = false) {
		if (!on) {
			this.sync = false;
			renderDj();
			return true;
		}
		if (!this.buffer || !this.other.buffer) return false;
		this.other.sync = false;
		this.lean = 0;
		if (!this.match()) {
			this.sync = false;
			if (!quiet) showToast("テンポ差が大きく、±16% の範囲では合わせられません。", true);
			renderDj();
			return false;
		}
		this.sync = true;
		if (this.playing && this.other.playing) {
			this.loop = this.slip = null;
			const time = now() + 0.02;
			this.start(this.aligned(time), time);
		}
		renderDj();
		return true;
	}
	// While either song's tempo wanders, the synced deck adjusts its speed to keep the beats together.
	follow() {
		const other = this.other;
		if (
			!this.sync ||
			!this.playing ||
			!other.playing ||
			this.scr ||
			other.scr ||
			this.slip ||
			other.slip ||
			this.braking ||
			other.braking ||
			!this.src ||
			!(this.beats || other.beats)
		)
			return;
		const time = now() + 0.05;
		const position = this.pos(time);
		const otherPosition = other.pos(time);
		const beatError = other.bn(otherPosition) * this.mult + this.lean - this.bn(position);
		const off = beatError - Math.round(beatError);
		const pct = clamp(
			(((other.tempoAt(otherPosition) * other.rate * this.mult) / this.tempoAt(position)) *
				(1 + clamp(off * 0.14, -0.03, 0.03)) -
				1) *
				100,
			-16,
			16,
		);
		this.glide(pct);
	}
	/** Changes the speed a little, many times a second, without a seam. */
	glide(pct) {
		if (Math.abs(pct - this.pct) < 0.01 || !this.src) return;
		this.anchor();
		this.pct = pct;
		if (this.src.s) {
			if (this.held) {
				const time = now() + 0.01;
				this.start(this.pos(time), time);
			} else this.src.s.playbackRate.setValueAtTime(this.rate, now());
		}
		this.q.pct.textContent = (pct >= 0 ? "+" : "") + pct.toFixed(2) + "%";
		this.q.tempo.value = pct;
		needsRedraw = true;
	}
	// A loop by hand: from the beat where `in` was pressed to the one where `out` is.
	markLoop(edge) {
		if (!this.buffer) return;
		const beat = this.bn(this.heard());
		const at = quantizeOn ? Math.round(beat) : beat;
		if (edge === "in") {
			this.loopFrom = at;
			return;
		}
		if (this.loop) this.setLoop(null);
		else if (this.loopFrom != null && at > this.loopFrom) this.loopBetween(this.loopFrom, at - this.loopFrom);
	}
	scaleLoop(factor) {
		if (!this.loop) return;
		const beats = clamp((this.bn(this.loop.b) - this.bn(this.loop.a)) * factor, 1 / 32, 128);
		this.loopBetween(this.bn(this.loop.a), Math.round(beats * 32) / 32);
	}
	setLoop(beats) {
		if (!this.buffer) return;
		this.anchor();
		if (this.loop && (!beats || this.loop.beats === beats)) {
			if (this.slip) {
				this.rollOff();
				return;
			}
			this.loop = null;
			if (this.src?.s && !this.held) this.src.s.loop = false;
			else this.relay();
			renderDj();
			return;
		}
		if (!beats) return;
		const gridStep = Math.min(1, beats);
		const position = this.pos();
		this.loopBetween(Math.floor(this.bn(position) / gridStep + 1e-6) * gridStep, beats);
	}
	loopBetween(firstBeat, beats) {
		this.anchor();
		const position = this.pos();
		const start = Math.max(0, this.bt(firstBeat));
		const end = this.bt(firstBeat + beats);
		if (end > this.dur || end - start < 0.01) return;
		this.markSlip();
		this.loop = { a: start, b: end, beats };
		if (this.src) {
			const source = this.src.s;
			// A very short loop sounds without grains: into it, and out of it with key lock, the sound begins anew.
			if (!!source === this.held || position >= end)
				this.start(start + mod(position - start, end - start), now() + 0.005);
			else if (source) {
				source.loopStart = start;
				source.loopEnd = end;
				source.loop = true;
			} else this.relay();
		}
		renderDj();
	}
	/** Grains are laid out ahead as the song ran then: after a loop was set or left they are laid anew, or it would be late. */
	relay() {
		if (!this.src || !this.playing) return;
		const time = now() + 0.005;
		this.start(this.pos(time), time);
	}
	/** `mayTake`: asked when the song is ready, whether the deck still takes it. Answers false when it did not. */
	async load(item, mayTake = () => true) {
		const job = ++this.job;
		this.loading = true;
		renderDj();
		try {
			const got = await prepareSong(item);
			if (job !== this.job) return;
			if (!mayTake()) return false;
			this.halt();
			if (this.scr) {
				this.scr = null;
				this.sp.disconnect();
			}
			this.playing = false;
			this.slip = null;
			Object.assign(this, {
				track: item,
				buffer: got.buffer,
				stems: false,
				sg: [1, 1, 1],
				bpm: got.bpm,
				off: got.off,
				grid: got.grid,
				beats: got.beats || null,
				down: 0,
				lean: 0,
				head: got.head || 0,
				tail: got.tail || 0,
				braking: false,
				fresh: true,
				wave: got.wave,
				dec: got.dec,
				hits: got.hits,
				sure: got.sure !== false,
				guessedGain: got.gain || 1,
				songChannels: got.buffer.numberOfChannels, // Of the song itself: with stems the buffer has more.
				gain: songGain(item, got.gain, got.buffer.numberOfChannels),
				at: 0,
				loop: null,
				sync: false,
				semi: 0,
				loopFrom: null,
				pct: 0,
				cue: 0,
				hot: Array(8).fill(null),
			});
			{
				const savedCues = project[cuesKey(item)];
				if (savedCues)
					Object.assign(this, {
						cue: clamp(+savedCues.cue || 0, 0, this.dur),
						at: clamp(+savedCues.cue || 0, 0, this.dur),
						hot: this.hot.map((_, i) =>
							typeof savedCues.hot?.[i] === "number" && savedCues.hot[i] < this.dur ? savedCues.hot[i] : null,
						),
					});
			}
			applyTrim(this);
			if (this.beats) this.down = got.down != null ? Math.round(this.bn(got.down)) : got.downBeat || 0;
			this.turns = (got.marks || [])
				.filter(([time]) => time > this.head + 8 && time < this.tail - 8)
				.map(([time, up]) => {
					const unit = this.grid === 4 ? 4 : 1;
					return { t: this.bt(Math.round(this.bn(time) / unit) * unit), up };
				});
			if (!this.cue && this.head > 0.35) this.at = this.head; // After the leading silence.
			this.other.sync = false;
			recordStartsOver(this);
		} finally {
			if (job === this.job) {
				this.loading = false;
				renderDj();
				renderSongList();
			}
		}
	}
}

const BRAKE_SECONDS = 0.9;
const GRAIN_HOP = 0.045;
const GRAIN_LEAD = 0.024;
const PHASE_TOLERANCE = 0.004;
const GRAIN_FADE = 0.007;
const HANN_WINDOW = Float32Array.from({ length: 65 }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / 64));
const FIRST_GRAIN_WINDOW = HANN_WINDOW.map((weight, i) => (i < 32 ? 1 : weight));
