// Triggers pads and plays the step sequence.

const syncDeck = () =>
	samplerState.sync
		? deckA.playing && deckB.playing
			? crossfade < 0.5
				? deckA
				: deckB
			: deckA.playing
				? deckA
				: deckB.playing
					? deckB
					: null
		: null;

const samplerTempo = () => {
	const deck = syncDeck();
	return deck ? deck.pace : projectBpm();
};

/** `change`: what this one hit has other than the pad's own settings. */
function triggerPad(i, when, force = 1, change = null) {
	const own = padAt(i);
	if (!own) return;
	const pad = change ? { ...own, ...change } : own;
	const built = builtSource(pad.src);
	if (!built) return;
	const group = pad.choke
		? Object.keys(samplerState.v).filter((j) => +j !== i && samplerState.v[j] && padAt(j)?.choke === pad.choke)
		: [];
	const cutAt = chokeAt(
		group.map((j) => samplerState.v[j]),
		when,
	);
	samplerState.v[i]?.stop(when);
	samplerState.v[i] = playBuffer(audioCtx, pad, built, when, samplerBus.in, force);
	if (cutAt < Infinity) samplerState.v[i].stop(cutAt);
	samplerState.hits[i] = performance.now() + Math.max(0, when - now()) * 1000;
	samplerState.v[i].loop = pad.mode === "loop";
}

const strengthMark = (force) => (force >= 1.2 ? "X" : force < 0.7 ? "o" : "x");

function playPad(i, { force = 1, change = null } = {}) {
	ensureAudio();
	samplerState.past = [...(samplerState.past || []).slice(-255), [now() - outputLag(), i]];
	samplerState.sel = i;
	const pad = padAt(i);
	if (pad) {
		if (pad.mode === "loop" && samplerState.v[i]?.loop) {
			samplerState.v[i].stop();
			samplerState.v[i] = null;
		} else triggerPad(i, now(), force, change);
		if (samplerState.rec && samplerState.playing) {
			const stepSeconds = 60 / samplerTempo() / 4;
			const stepCount = patternBars() * 16;
			const lastStep = samplerState.q.at(-1);
			if (lastStep) {
				const struck = lastStep.k + (now() - outputLag() - lastStep.t) / stepSeconds;
				const line = nearestGridLine(struck, 1, +project.swing || 0);
				const stepIndex = mod(Math.floor(line + 1e-6), stepCount);
				const marks = sequenceOf(i).split("");
				marks[stepIndex] = strengthMark(force);
				saveRecorded({ [sequenceKey(i)]: marks.join("") });
			}
		}
	}
	renderSampler();
}

function releasePad(i) {
	if (padAt(i)?.mode === "gate" && samplerState.v[i]) {
		samplerState.v[i].stop();
		samplerState.v[i] = null;
	}
}

function playSequence() {
	ensureAudio();
	if (!Array.from({ length: 32 }, (_, i) => sequenceOf(i).slice(0, patternBars() * 16)).some(hasSteps))
		showToast("まだ音が置かれていません。「ビート」で選ぶか、下の16個のボタンで置けます。");
	const deck = syncDeck();
	let time = now() + 0.06;
	if (deck) {
		const beatNumber = deck.bn(deck.pos(time));
		const unit = deck.grid === 4 ? 4 : 1;
		time += (deck.bt(Math.ceil(beatNumber / unit - 1e-6) * unit) - deck.pos(time)) / deck.rate;
	}
	samplerState.playing = true;
	samplerState.next = 0;
	samplerState.t = time;
	samplerState.q = [];
	renderSampler();
}

function stopSequence() {
	samplerState.playing = false;
	samplerState.rec = false;
	samplerState.take = null;
	samplerState.want = null;
	samplerState.q = [];
	for (const i in samplerState.v) samplerState.v[i]?.stop();
	samplerState.v = {};
	renderSampler();
}

setInterval(() => {
	if (!samplerState.playing) return;
	const stepCount = patternBars() * 16;
	while (samplerState.t < now() + 0.13) {
		const stepSeconds = 60 / samplerTempo() / 4;
		const stepIndex = samplerState.next % stepCount;
		const time = samplerState.t + (stepIndex % 2 ? (stepSeconds * (+project.swing || 0)) / 100 : 0);
		if (stepIndex === 0) {
			if (samplerState.want != null) {
				samplerState.slot = samplerState.want;
				samplerState.want = null;
				setTimeout(renderSampler, 0);
			} else if (project.chain && samplerState.chainOn) {
				const chain = [...project.chain];
				samplerState.ci = ((samplerState.ci ?? -1) + 1) % chain.length;
				const to = "ABCD".indexOf(chain[samplerState.ci]);
				if (to >= 0 && to !== samplerState.slot) {
					samplerState.slot = to;
					setTimeout(renderSampler, 0);
				}
			}
		}
		if (samplerState.t > now() - 0.05)
			for (let i = 0; i < 32; i++) {
				const mark = sequenceOf(i)[stepIndex];
				const force = STEP_FORCE[mark];
				if (force && !padAt(i)?.mute && (mark !== "?" || Math.random() < 0.5)) {
					const repeats = STEP_REPEATS[mark] || 1;
					for (let q = 0; q < repeats; q++)
						triggerPad(i, Math.max(time + (q * stepSeconds) / repeats, now()), force * (q ? 0.72 : 1));
				}
			}
		samplerState.q.push({ k: stepIndex, t: samplerState.t });
		if (samplerState.q.length > 8) samplerState.q.shift();
		samplerState.next++;
		samplerState.t += stepSeconds;
		const deck = syncDeck();
		if (deck && !deck.loop && !deck.slip) {
			const deckStep = deck.bn(deck.pos(samplerState.t)) * 4;
			const off = deckStep - Math.round(deckStep);
			if (Math.abs(off) < 0.35) samplerState.t -= off * stepSeconds * 0.3;
		}
	}
}, 25);
