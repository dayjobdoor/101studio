// The strip over the waveforms while the studio plays by itself: the show, a broadcast, the automatic mixing, and what comes
// next and when.

const onAirView = { shown: "", spoken: "" };

/** What runs by itself now, the most public first: [kind, words, more words where there is room, what a press opens]. */
function onAirStates() {
	const states = [];
	if (castState.on) {
		const status = castState.now;
		const live = status?.status === "live";
		states.push([
			live ? "cast" : "wait",
			!live ? "配信: つないでいます…" : castState.to ? "配信中" : "録音中",
			live ? formatTime(status.seconds) : "",
			() => {
				showPage("air");
				openCastPanel();
			},
		]);
	}
	if (mcState.on) states.push(["show", "番組中", mcSettings().name, () => showPage("air")]);
	if (autoDjOn) states.push(["auto", "おまかせDJ", "", null]);
	return states;
}

/** The song after the one that plays, and how it gets there. */
function onAirNext() {
	if (activeFade) return ["", "次の曲へつないでいます"];
	const deck = deckOnAir();
	if (!deck || !autoDjOn) return ["", ""];
	const { other } = deck;
	const next = other.fresh && !other.loading ? other.track : null;
	if (!next) return ["", "次の曲を準備中"];
	const left = Math.max(0, deck.left - (mixBeats * 60) / deck.pace);
	return [next.name, deck.left === Infinity ? "ループ中" : `あと ${formatTime(left)}`];
}

function renderOnAir() {
	const strip = $("onAir");
	const states = onAirStates();
	const was = strip.hidden;
	strip.hidden = !states.length;
	if (was !== strip.hidden) needsRedraw = true;
	if (strip.hidden) {
		onAirView.shown = "";
		return;
	}
	if (currentPage !== "dj") return;
	const [next, when] = onAirNext();
	const talking = mcState.on && now() < mcState.till;
	const shown = JSON.stringify([states, next, when, talking, songQueue.length]);
	if (shown === onAirView.shown) return;
	onAirView.shown = shown;
	strip.dataset.kind = states[0][0];
	const badges = $("onAirS");
	states.forEach(([kind, words, more, open], i) => {
		let badge = badges.children[i];
		// Kept while its kind stays, so that a press is not lost to a passing second.
		if (badge?.dataset.kind !== kind) {
			badge = el("button", { type: "button", className: "oab" }, el("i"), el("span"), el("small"));
			badge.dataset.kind = kind;
			badges.children[i] ? badges.children[i].replaceWith(badge) : badges.append(badge);
		}
		badge.onclick = open;
		badge.disabled = !open;
		badge.children[1].textContent = words;
		badge.lastElementChild.textContent = more;
	});
	while (badges.children.length > states.length) badges.lastElementChild.remove();
	$("onAirM").hidden = !talking;
	$("onAirL").hidden = !next;
	$("onAirN").textContent = next;
	$("onAirN").title = next;
	$("onAirW").textContent = when + (songQueue.length ? ` · ほかに ${songQueue.length} 曲` : "");
	const stop = $("onAirX");
	stop.hidden = !mcState.on && !autoDjOn;
	stop.textContent = mcState.on ? "番組を終える" : "自動を止める";
	// Read aloud once when the state changes, not with every second.
	const spoken = states.map(([kind]) => kind).join();
	if (spoken !== onAirView.spoken) $("onAirR").textContent = states.map(([, words]) => words).join(", ");
	onAirView.spoken = spoken;
}

$("onAirX").onclick = () => (mcState.on ? setShow(false) : setAutoDj(false));
setInterval(renderOnAir, 250);
