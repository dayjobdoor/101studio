// Deck effects that sound while a pad is held, in time with the song.

function startDeckEffect(deck, i) {
	if (!audioCtx || !deck.buffer) return;
	const nodes = deck.n;
	const time = now();
	const beat = 60 / deck.pace;
	if (i < 2) {
		nodes.ed.delayTime.setTargetAtTime(Math.min(2.9, beat * [0.5, 0.75][i]), time, 0.01);
		glideTo(nodes.es.gain, 0.85);
	} else if (i === 2) glideTo(nodes.rs.gain, 1.1);
	else if (i === 3) {
		nodes.gate.gain.cancelScheduledValues(time);
		layGate(deck, time);
	} else if (i === 4) {
		deck.shapeFilter(djSettings().res, "lp");
		nodes.lp.frequency.cancelScheduledValues(time);
		nodes.lp.frequency.setTargetAtTime(260, time, beat * 0.9);
	} else if (i === 5) {
		deck.shapeFilter(djSettings().res, "hp");
		nodes.hp.frequency.cancelScheduledValues(time);
		nodes.hp.frequency.setTargetAtTime(2400, time, beat * 0.9);
	} else if (i === 6) deck.brake();
	else if (deck.playing) {
		if (autoDjOn && deckOnAir() === deck) setAutoDj(false);
		startDeckEffect(deck, 0);
		nodes.ef.gain.setTargetAtTime(0.7, time, 0.03);
		setTimeout(() => {
			stopDeckEffect(deck, 0);
			if (deck.playing) deck.pause();
			setTimeout(() => glideTo(nodes.ef.gain, djSettings().efb), 4000);
		}, beat * 1000);
	}
}

function stopDeckEffect(deck, i) {
	if (!audioCtx) return;
	const nodes = deck.n;
	const time = now();
	if (i < 2) glideTo(nodes.es.gain, 0);
	else if (i === 2) glideTo(nodes.rs.gain, 0);
	else if (i === 3) {
		deck.gateTill = null;
		nodes.gate.gain.cancelScheduledValues(time);
		nodes.gate.gain.setTargetAtTime(1, time, 0.003);
	} else if (i === 4 || i === 5) {
		nodes.lp.frequency.cancelScheduledValues(time);
		nodes.hp.frequency.cancelScheduledValues(time);
		deck.apply("flt");
	}
}

/** Lays the gate's steps, a sixteenth each, for 64 beats from `from` on. `deck.gateTill` is where they end while it is held. */
function layGate(deck, from) {
	const beat = 60 / deck.pace;
	const beatNumber = deck.bn(deck.pos(from));
	// A step that begins just now is the first: counted from the next one, the gate would stay shut for a step.
	const first = from + (Math.ceil(beatNumber * 4 - 1e-3) / 4 - beatNumber) * beat;
	const gateGain = deck.n.gate.gain;
	for (let k = 0; k < 256; k++) {
		gateGain.setValueAtTime(1, first + (k * beat) / 4);
		gateGain.setTargetAtTime(0, first + ((k + 0.5) * beat) / 4, 0.004);
	}
	deck.gateTill = first + 64 * beat;
}

// A gate that stays on is laid further before its steps end: the last one leaves it shut. It finds the song's tempo anew.
setInterval(() => {
	for (const deck of [deckA, deckB])
		if (deck.gateTill && deck.n && deck.gateTill - now() < 2) layGate(deck, deck.gateTill);
}, 500);
