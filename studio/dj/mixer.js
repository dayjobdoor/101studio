// The two decks, the DJ settings, the crossfader and the mixer's parameters.

const deckOnAir = () =>
	deckA.playing && deckB.playing
		? crossfade < 0.5
			? deckA
			: deckB
		: deckA.playing
			? deckA
			: deckB.playing
				? deckB
				: null;
const nextDeck = () => deckOnAir()?.other;

const deckA = new Deck("A");
const deckB = new Deck("B");

const deckById = (id) => {
	if (id === "A") return deckA;
	if (id === "B") return deckB;
	throw new Error("deck は A か B");
};

const DJ_DEFAULTS = {
	lowF: 220,
	midF: 1000,
	midQ: 0.7,
	hiF: 4200,
	res: 1,
	curve: 0,
	efb: 0.55,
	etone: 5200,
	lim: LIMITER_AT_FIRST,
	rng: 16,
};

const djSettings = () => ({ ...DJ_DEFAULTS, ...(project.djp || {}) });

function applyDjSettings(settings = djSettings()) {
	for (const deck of [deckA, deckB]) {
		const tempoSlider = deck.q?.tempo;
		if (tempoSlider) {
			tempoSlider.min = -settings.rng;
			tempoSlider.max = settings.rng;
			tempoSlider.value = deck.pct;
		}
		const nodes = deck.n;
		if (!nodes) continue;
		glideTo(nodes.low.frequency, settings.lowF);
		glideTo(nodes.mid.frequency, settings.midF);
		glideTo(nodes.mid.Q, settings.midQ);
		glideTo(nodes.hi.frequency, settings.hiF);
		deck.shapeFilter(settings.res);
		glideTo(nodes.ef.gain, settings.efb);
		glideTo(nodes.el.frequency, settings.etone);
	}
	if (masterLimiter) setLimiter(settings.lim);
	if (deckA.n && deckB.n) applyCrossfade(settings);
}

const applyTrim = (deck) => {
	if (deck.n) glideTo(deck.n.trim.gain, (deck.gain || 1) * 10 ** ((deck.trim || 0) / 20));
};

// "Smooth" keeps the loudness constant through the middle; "cut" keeps both decks at full level until the end. Auto mix is always smooth.
function applyCrossfade(settings = djSettings()) {
	if (!audioCtx) return;
	const curve = activeFade ? 0 : settings.curve;
	const gainAt = (x) => Math.cos((x * Math.PI) / 2) * (1 - curve) + Math.min(1, (1 - x) / 0.05) * curve;
	glideTo(deckA.n.x.gain, gainAt(crossfade));
	glideTo(deckB.n.x.gain, gainAt(1 - crossfade));
}

function setCrossfade(value) {
	const wasLeft = crossfade < 0.5;
	crossfade = clamp(value, 0, 1);
	$("xf").value = crossfade;
	applyCrossfade();
	if (!activeFade && wasLeft !== crossfade < 0.5) renderDj();
}

function setMixerParam(deck, param, value) {
	deck.p[param] = clamp(value, MIXER_PARAMS[param][1], MIXER_PARAMS[param][2]);
	deck.in[param].value = deck.p[param];
	deck.apply(param);
	const knob = deck.kw?.[param];
	if (knob) setPressed(knob.querySelector(".kill"), deck.p[param] <= -26);
}
