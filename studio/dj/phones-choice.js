// How the headphones are connected, asked at a deck's headphone button when it is pressed for the first time: a small choice
// there, so that nobody has to leave the decks in the middle of a set. The rest is on the devices' page.

function closePhonesChoice() {
	const box = $("phones");
	if (box.matches(":popover-open")) box.hidePopover();
}

async function choosePhones(deck, mode) {
	closePhonesChoice();
	await updatePhones({ mode });
	deck.ear = false;
	toggleEar(deck);
	showToast(
		mode === "split"
			? `デッキ${deck.id}をヘッドホンで聴いています。左がスピーカー、右がヘッドホンです。`
			: `デッキ${deck.id}をヘッドホンで聴いています。`,
	);
	deck.q.ear.focus({ focusVisible: false });
}

function openPhonesChoice(deck) {
	// Asked by a controller's button while another page is shown.
	if (currentPage !== "dj") {
		showToast("ヘッドホンのつなぎ方が、まだ決まっていません。", false, [
			"選ぶ",
			() => {
				showPage("dj");
				openPhonesChoice(deck);
			},
		]);
		return;
	}
	ensureAudio();
	const box = $("phones");
	const hasPair = outputChannels() >= 4;
	const choice = (mode, name, words, isOff = false) =>
		el(
			"button",
			{ className: "phc", disabled: isOff, onclick: () => choosePhones(deck, mode) },
			el("b", { textContent: name }),
			el("small", { textContent: words }),
		);
	box.replaceChildren(
		el("b", { className: "pht", textContent: "ヘッドホンのつなぎ方" }),
		choice(
			"pair",
			"別の出口",
			hasPair
				? `${pairName(phonesSettings().cue)} から聴きます。会場の音は変わりません。`
				: "DDJ など、4つ以上の出口がある機器につなぐと使えます。",
			!hasPair,
		),
		choice("split", "分配ケーブル", "左がスピーカー、右がヘッドホンになり、会場の音はモノラルになります。"),
		el("button", {
			className: "phm",
			textContent: "機器の画面でくわしく決める",
			onclick: () => {
				closePhonesChoice();
				openGearPanel();
			},
		}),
	);
	closePhonesChoice();
	box.showPopover();
	const at = deck.q.ear.getBoundingClientRect();
	const { width, height } = box.getBoundingClientRect();
	box.style.left = clamp(at.left + at.width / 2 - width / 2, 8, innerWidth - width - 8) + "px";
	box.style.top =
		(at.top - height - 8 > 8 ? at.top - height - 8 : Math.min(at.bottom + 8, innerHeight - height - 8)) + "px";
	box.querySelector("button:not(:disabled)").focus({ focusVisible: false });
}
