// What a button is for, said where the pointer rests: its `title`, sooner than the system shows one and with its keys apart.

const TIP_AFTER = 420;
/** Between buttons beside each other the next one is said at once. */
const TIP_AGAIN = 350;
const tip = { of: null, title: "", timer: 0, hiddenAt: -1e9, label: "" };
/** The words a button wears, to tell a tip that only repeats them. */
const labelOf = (owner) => (owner.matches("button") ? owner.textContent.replace(/\s+/g, "") : "");
/** What a button does has changed with its words: what was said of it no longer holds. */
const tipWatch = new MutationObserver(() => tip.of && labelOf(tip.of) !== tip.label && hideTip());

/** One key as a title names it: a letter, a digit or an arrow, with ⌘, ⌃ and ⇧ before it, or a key's name. */
const TIP_KEY = "(?:[⌘⌃⇧]*[A-Z0-9←→↑↓]|Shift|Space|Enter|Esc|Delete|Backspace)";
// The wide brackets by their numbers: written out, the build would take this for a text to translate.
const TIP_KEYS = new RegExp(`^(.*?)(?:\\s*[(\\uff08](${TIP_KEY}(?:[ +]${TIP_KEY})*)[)\\uff09])?$`, "s");

/** "再生 / 停止 (Space)" as its words and its keys. Other words in brackets, "(V で選んだ曲)", stay words. */
function tipParts(title) {
	const [, words, keys] = TIP_KEYS.exec(title);
	return { words, keys: keys ?? "" };
}

function showTip(owner) {
	const { words, keys } = tipParts(tip.title);
	const box = $("tip");
	const isSaid = words.replace(/\s+/g, "") === labelOf(owner);
	if (isSaid && !keys) return;
	box.classList.toggle("bare", isSaid);
	box.replaceChildren(...(isSaid ? [] : [words]), ...(keys ? [el("kbd", { textContent: keys })] : []));
	if (box.matches(":popover-open")) box.hidePopover();
	box.showPopover();
	const at = owner.getBoundingClientRect();
	const { width, height } = box.getBoundingClientRect();
	const under = at.bottom + 7 + height < innerHeight - 6;
	box.style.left = clamp(at.left + at.width / 2 - width / 2, 6, Math.max(6, innerWidth - width - 6)) + "px";
	box.style.top = (under ? at.bottom + 7 : Math.max(6, at.top - height - 7)) + "px";
}

function hideTip() {
	clearTimeout(tip.timer);
	const { of: owner, title } = tip;
	if (!owner) return;
	// Without its title in the meantime the system would not say it a second time.
	if (!owner.title) owner.title = title;
	tip.of = null;
	tipWatch.disconnect();
	if ($("tip").matches(":popover-open")) {
		$("tip").hidePopover();
		tip.hiddenAt = performance.now();
	}
}

addEventListener("pointerover", (event) => {
	const owner = event.target.closest?.("[title]") ?? null;
	if (tip.of?.contains(event.target)) return;
	hideTip();
	if (!owner?.title || event.pointerType === "touch" || event.buttons) return;
	Object.assign(tip, { of: owner, title: owner.title, label: labelOf(owner) });
	if (tip.label) tipWatch.observe(owner, { childList: true, characterData: true, subtree: true });
	owner.removeAttribute("title");
	const soon = performance.now() - tip.hiddenAt < TIP_AGAIN;
	tip.timer = setTimeout(() => owner.isConnected && showTip(owner), soon ? 0 : TIP_AFTER);
});
for (const happening of ["pointerdown", "keydown", "wheel", "blur"])
	addEventListener(happening, hideTip, { capture: true, passive: true });
document.documentElement.addEventListener("pointerleave", hideTip);
