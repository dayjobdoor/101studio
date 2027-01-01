// The texts of `messages.ts` in a language, for the studio without Pi Roam: there no Pi puts them into the reader's.
import { messages } from "../messages.ts";
import { invalid, type Told } from "./base.ts";

export type Language = "en" | "ja";
/** `told` in `language`. */
export const textOf = (told: Told, language: Language): string =>
	(messages as unknown as { read(told: Told, language: Language): string }).read(told, language);
type Text = Parameters<typeof messages.message>;
const toldOf = (...text: Text) => (messages.message as (...text: unknown[]) => unknown)(...text) as Told;
/** The texts by their keys, in `language`. */
export const wordsIn =
	(language: Language) =>
	(...text: Text): string =>
		textOf(toldOf(...text), language);
/** An error the server tells in the reader's language (`server.ts`); `english` is for the terminal. */
export const refusal = (english: string, ...text: Text): Error =>
	invalid("args", english, { message: toldOf(...text) });
