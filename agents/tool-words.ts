// What an agent did with a tool, in words for the person: on the cards of Pi Roam's sessions and in the talk of `standalone/`.
import type { MessageData } from "@earendil-works/pi-roam/v1";
import { messages } from "../messages.ts";

export const DID: Readonly<Record<string, MessageData>> = {
	play: messages.message("didPlay"),
	radio: messages.message("didPlay"),
	compose: messages.message("didCompose"),
	project_change: messages.message("didChange"),
	song_edit: messages.message("didChange"),
	project_read: messages.message("didRead"),
	status: messages.message("didRead"),
	songs: messages.message("didRead"),
	show: messages.message("didShow"),
	script: messages.message("didShow"),
	say: messages.message("didSay"),
	deck: messages.message("didDeck"),
	export: messages.message("didExport"),
	film: messages.message("didFilm"),
	plan_set: messages.message("didPlan"),
};
