// The view around the frame, on a page of a real browser and a real Pi: what it answers the frame, and by which of its
// person's ticks. It needs a Chromium (`CHROMIUM_BIN`, or one on the Mac); without one it is passed over.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { StudioKind } from "../contract.ts";
import { CHANNEL } from "./bridge.ts";
import { setNowPlaying } from "./stage.ts";

// A silent studio would keep its frame for two minutes after it was closed.
afterEach(() => setNowPlaying({ on: true, title: "", by: "", next: false }));

/** Opens the studio for a person with a role; the answer sends a message as the frame does and waits for the reply. */
async function frameFor(as: "admin" | "viewer") {
	const page = await componentPage({ as });
	const studio = await page.make(StudioKind);
	// As a person opens it; the frame itself is held by the stage, a part of the page the plugin adds.
	page.show(studio);
	const frame = await waitFor(() => {
		const found = document.querySelector<HTMLIFrameElement>("iframe[data-dj-studio]");
		assert.ok(found?.contentWindow);
		return found;
	});
	// The frame has an origin of its own, into which no test can see: one that can be asked stands in its window's place.
	let taken: (reply: Record<string, unknown>) => void = () => {};
	const inside = { postMessage: (reply: Record<string, unknown>) => taken(reply) };
	Object.defineProperty(frame, "contentWindow", { value: inside });
	const say = (message: Record<string, unknown>, source: unknown = inside) => {
		const event = new MessageEvent("message", { data: { channel: CHANNEL, ...message } });
		Object.defineProperty(event, "source", { value: source });
		window.dispatchEvent(event);
	};
	const ask = (message: Record<string, unknown>) =>
		new Promise<Record<string, unknown>>((resolve) => {
			taken = (reply) => reply.kind === "answer" && resolve(reply);
			say(message);
		});
	return { page, ask, say };
}
const takes = (page: ComponentPage) =>
	page.calls.log.filter(({ method }) => method === "deskTake").map(({ args }) => args[0]);

it("brings a new tag to the Mac for a person who may write tags", async () => {
	const { page, ask } = await frameFor("admin");
	const answer = await ask({ kind: "desk-take", id: 1, up: "tag", blob: new Blob(["ID3"]) });
	assert.deepEqual([answer.ok, answer.error], [true, undefined]);
	assert.deepEqual(takes(page), [{ id: "tag", at: 0, base64: "SUQz" }]);
});
it("brings nothing to the Mac for a person who may only look", async () => {
	const { page, ask } = await frameFor("viewer");
	const answer = await ask({ kind: "desk-take", id: 1, up: "tag", blob: new Blob(["ID3"]) });
	assert.equal(answer.ok, false);
	assert.deepEqual(takes(page), []);
});
it("answers what it does not know, so that the page does not wait for ever", async () => {
	const { ask } = await frameFor("viewer");
	const { id, ok } = await ask({ kind: "eval", id: 7 });
	assert.deepEqual([id, ok], [7, false]);
});
it("holds its frame in a sandbox without Pi's origin", async () => {
	await frameFor("viewer");
	assert.equal(document.querySelector("iframe[data-dj-studio]")?.getAttribute("sandbox"), "allow-scripts");
});
it("does nothing that another window asks", async () => {
	const { page, ask, say } = await frameFor("admin");
	const message = (id: number, up: string) => ({ kind: "desk-take", id, up, blob: new Blob(["ID3"]) });
	say(message(1, "stranger"), window);
	// The frame's own ask came later: once it is answered, the other's would have been done.
	await ask(message(2, "frame"));
	assert.deepEqual(
		takes(page).map((args) => (args as { id: string }).id),
		["frame"],
	);
});
