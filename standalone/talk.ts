// The talk with Pi beside the studio, when it runs without Pi Roam. A request written in the studio comes into the box, as
// it does in Pi Roam: the person reads it once more and sends it.
import { DID } from "../agents/tool-words.ts";
import { messages } from "../messages.ts";
import type { Told } from "./base.ts";
import type { PiTalk } from "./pi.ts";
import { type Language, textOf, wordsIn } from "./words.ts";

type Call = (name: string, args: unknown) => Promise<unknown>;

const part = <Name extends keyof HTMLElementTagNameMap>(
	name: Name,
	set: Partial<HTMLElementTagNameMap[Name]> = {},
	...inner: (Node | string)[]
): HTMLElementTagNameMap[Name] => {
	const made = Object.assign(document.createElement(name), set);
	made.append(...inner);
	return made;
};

/** The talk, in `language`; `call` reaches the studio's server. */
export function talkWithPi(language: Language, call: Call) {
	const t = wordsIn(language);
	const log = part("div", {
		className: "log",
		role: "log",
		tabIndex: 0,
		ariaLabel: t("piTalk"),
	});
	const box = part("textarea", {
		rows: 3,
		maxLength: 20_000,
		placeholder: t("piAsk"),
		ariaLabel: t("piAsked"),
	});
	const send = part("button", { className: "go", type: "submit" });
	const again = part("button", { type: "button", textContent: t("piNew") });
	const shut = part("button", { type: "button", textContent: "✕", ariaLabel: t("piClose") });
	const form = part("form", {}, box, send);
	const panel = part(
		"aside",
		{ hidden: true, ariaLabel: "Pi" },
		part("header", {}, part("b", {}, "Pi"), again, shut),
		log,
		form,
	);
	/** Brings the talk back after it was closed. */
	const opener = part("button", {
		className: "pi",
		type: "button",
		hidden: true,
		textContent: "Pi",
		ariaLabel: t("piOpen"),
	});
	document.body.append(panel, opener);

	const toolWords = (name: string) =>
		textOf((DID[name] ?? messages.message("didStudio")) as unknown as Told, language);
	let talk: PiTalk = { busy: false, missing: false, lines: [] };
	/** What could not even be said to Pi. */
	let trouble = "";
	let isSending = false;
	const draw = () => {
		const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
		const lines = talk.lines.map(({ who, text, key }) => ({
			className: who as string,
			text: key !== undefined ? t(key) : who === "tool" ? toolWords(text) : text,
		}));
		if (lines.length === 0) lines.push({ className: "hint", text: t("piHint") });
		if (talk.missing) lines.push({ className: "problem", text: t("piMissing") });
		if (trouble !== "") lines.push({ className: "problem", text: trouble });
		if (talk.busy) lines.push({ className: "hint", text: t("piWorking") });
		// Only what changed: Pi speaks in many pieces, and a line the person has marked to copy must stay marked.
		for (const [at, { className, text }] of lines.entries()) {
			const shown = log.children[at];
			if (shown === undefined) log.append(part("p", { className }, text));
			else if (shown.className !== className) shown.replaceWith(part("p", { className }, text));
			else if (shown.textContent !== text) shown.textContent = text;
		}
		while (log.children.length > lines.length) log.lastElementChild?.remove();
		if (atEnd) log.scrollTop = log.scrollHeight;
		send.textContent = t(talk.busy ? "piStop" : "piSend");
		again.disabled = talk.lines.length === 0;
		opener.hidden = !panel.hidden || talk.lines.length === 0;
	};
	const open = (isOpen: boolean) => {
		panel.hidden = !isOpen;
		draw();
	};
	const doing = (work: Promise<unknown>) => {
		trouble = "";
		draw();
		work.catch((error: Error) => {
			trouble = error.message;
			draw();
		});
	};
	form.onsubmit = (event) => {
		event.preventDefault();
		if (talk.busy) return doing(call("piStop", {}));
		const text = box.value.trim();
		if (text === "") return box.focus();
		// The page hears a moment later that Pi is at work: a second Enter before that is the same request.
		if (isSending) return;
		isSending = true;
		log.scrollTop = log.scrollHeight;
		doing(
			call("piSay", { text })
				.then((wasTold) => {
					// It stays when Pi was not told (none here, stopped while it started), and so does what was typed meanwhile.
					if (wasTold === true && box.value.trim() === text) box.value = "";
				})
				.finally(() => {
					isSending = false;
				}),
		);
	};
	box.onkeydown = (event) => {
		// 229: the Enter that ends a conversion of kana, as WebKit reports it.
		if (event.key !== "Enter" || event.shiftKey || event.isComposing || event.keyCode === 229) return;
		event.preventDefault();
		if (!talk.busy) form.requestSubmit();
	};
	again.onclick = () => doing(call("piForget", {}));
	shut.onclick = () => open(false);
	opener.onclick = () => open(true);
	draw();
	return {
		show(now: PiTalk) {
			// It opens by itself when Pi begins, not at every piece Pi says: closed while Pi works, it stays closed.
			const begins = now.busy && !talk.busy;
			talk = now;
			if (begins) panel.hidden = false;
			draw();
		},
		/** The studio has left this page: so does the talk, which is told to the page that shows the studio. */
		leave() {
			talk = { busy: false, missing: false, lines: [] };
			open(false);
		},
		/**
		 * Puts a request of the studio into the box, below what is there. The keyboard stays where it is: the frame may
		 * ask at any moment, and an Enter meant for the studio must not send what the frame put here.
		 */
		take(text: string) {
			box.value = box.value.trim() === "" ? text : `${box.value.trimEnd()}\n${text}`;
			open(true);
		},
	};
}
