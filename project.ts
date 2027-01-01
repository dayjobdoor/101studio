// Applies changes to the project's keys. Separate from the server, so that tests can run it alone.
import type { Static } from "@earendil-works/pi-roam/v1";
import { invalid } from "@earendil-works/pi-roam/v1";
import { PROJECT_MAX, type Project, type ProjectOp } from "./contract.ts";
import { messages } from "./messages.ts";

/** What a studio starts with. */
export const EMPTY: Static<typeof Project> = { revision: 0, text: "{}" };

/** Returns `project` with `ops` applied; throws on invalid JSON or when the project becomes too large. */
export function applyOps(
	project: Static<typeof Project>,
	ops: readonly Static<typeof ProjectOp>[],
): Static<typeof Project> {
	// Keys are untrusted: a Map treats `__proto__` like any other key.
	const keys = new Map<string, unknown>(Object.entries(JSON.parse(project.text) as Record<string, unknown>));
	for (const { key, json } of ops) {
		if (json === undefined) keys.delete(key);
		else {
			try {
				keys.set(key, JSON.parse(json));
			} catch {
				throw invalid("args", `dj: the value of ${JSON.stringify(key)} is not JSON`);
			}
		}
	}
	const text = JSON.stringify(Object.fromEntries(keys));
	if (text.length > PROJECT_MAX) {
		throw invalid("args", `dj: the project would hold ${text.length} characters; at most ${PROJECT_MAX}`, {
			message: messages.message("tooLarge"),
		});
	}
	return { revision: project.revision + 1, text };
}
