// The DJ page under a real hand, in a browser: songs dragged to decks, the queue and playlists, files dropped on a deck, a
// drive with thousands of songs, a folder that only a press can open, the headphones' choice.
// node --test studio/test/dj-drag.test.mjs [BROWSER=webkit|chromium]
import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, it } from "node:test";
import { studio, wav } from "./harness.mjs";

let session;
before(async () => {
	session = await studio(process.env.BROWSER ?? "webkit", { width: 1360, height: 860 });
});
after(() => session.close());
beforeEach(() => session.fresh());
afterEach(() => assert.deepEqual(session.errors, [], "the page met an error"));

const boxOf = async (selector) =>
	(await session.frame.locator(selector).first().boundingBox()) ?? assert.fail(selector);
const row = (id) => `#list tr[data-id="${id}"]`;
/** Drags a song by its id to a place within `to`: `down` 0 its upper edge, 1 its lower one. Lets go unless told otherwise. */
async function drag(id, to, { down = 0.5, letGo = true } = {}) {
	const { mouse } = session.page;
	const from = await boxOf(`${row(id)} td`);
	await mouse.move(from.x + 40, from.y + from.height / 2);
	await mouse.down();
	await mouse.move(from.x + 60, from.y + from.height / 2 + 3, { steps: 4 });
	await session.until(() => songDrag.kind === "songs");
	// The places that came with the drag may have moved it. A place hears of the drag from its second move over it on.
	const box = await boxOf(to);
	const [x, y] = [box.x + Math.min(200, box.width / 2), box.y + box.height * down];
	await mouse.move(x, y);
	await mouse.move(x + 2, y, { steps: 2 });
	await session.until(() => !!songDrag.place);
	if (letGo) await mouse.up();
}
const isOver = () => session.until(() => !songDrag.kind && !document.body.dataset.drag);

it("puts a song on the deck it is dragged to", async () => {
	await drag("hashi", ".deck.b");
	await session.until(() => deckB.track?.id === "hashi");
	await isOver();
	assert.equal(await session.ev(() => deckA.track.id), "nagare");
});
it("puts marked songs into the playlist they are dragged to", async () => {
	await session.ev(() => makePlaylist("Tonight"));
	await session.frame.click(`${row("nagare")} td`);
	await session.frame
		.locator(`${row("sumi")} td`)
		.first()
		.click({ modifiers: ["Shift"] });
	await drag("sumi", '[data-put^="list:"]');
	await session.until(() => playlists()[0].ids.length === 2);
	assert.deepEqual(await session.ev(() => playlists()[0].ids), ["nagare", "sumi"]);
});
it("moves a song within the queue to where it is let go", async () => {
	await session.ev(() => {
		queueSongs(BUILTIN_SONGS);
		showShelf("next");
	});
	await drag("nagare", row("hashi"), { down: 0.8 });
	await isOver();
	assert.deepEqual(await session.ev(() => songQueue), ["sumi", "hashi", "nagare"]);
});
it("changes nothing when a drag is given up with Esc", async () => {
	await drag("hashi", ".deck.a", { letGo: false });
	await session.page.keyboard.press("Escape");
	await session.page.mouse.up();
	await isOver();
	assert.deepEqual(await session.ev(() => [deckA.track.id, songQueue]), ["nagare", []]);
});
it("puts a file that is dropped on a deck there, and keeps it among the songs", async () => {
	await session.ev(
		(bytes) => {
			const transfer = new DataTransfer();
			transfer.items.add(new File([Uint8Array.from(bytes)], "Dropped.wav", { type: "audio/wav" }));
			const deck = document.querySelector(".deck.b");
			for (const kind of ["dragover", "drop"])
				deck.dispatchEvent(new DragEvent(kind, { bubbles: true, cancelable: true, dataTransfer: transfer }));
		},
		[...wav(4, 90)],
	);
	await session.until(() => deckB.track?.name === "Dropped" && localSongs[0]?.kept);
	assert.equal(await session.ev(() => shownSongs[0].name), "Dropped");
});

/** The drive the person will choose in the Mac's window: `count` songs that no browser can open, in folders. */
const plugIn = (count) =>
	session.page.evaluate((count) => {
		const songs = Array.from({ length: count }, (_, i) => [
			`Crate ${i % 9}/Tune ${i}.wav`,
			new Blob([new Uint8Array(i + 1)]),
		]);
		window.drive = { at: "/0123456789abcdef", name: "RIDDIMS", songs };
	}, count);
it("links the folder the person chooses on the Mac, for a press on the button", async () => {
	await plugIn(3);
	await session.frame.click("#addB");
	await session.frame.click("#addF");
	await session.until(() => shownSongs.length === 3 && !$("addD").open);
});
it("draws only the rows in view of a drive with thousands of songs, and reaches the last by keyboard", async () => {
	await plugIn(3000);
	await session.frame.click("#addB");
	await session.frame.click("#addF");
	await session.until(() => shownSongs.length === 3000, 60_000);
	assert.ok((await session.ev(() => $("list").children.length)) < 150);
	await session.ev(() => {
		selectedSongId = shownSongs.at(-2).id;
	});
	await session.page.keyboard.press("ArrowDown");
	const isSeen = await session.until(() => {
		const { bottom } = songScroller().getBoundingClientRect();
		const last = document.querySelector("#list tr.sel")?.getBoundingClientRect();
		return last && last.height > 0 && last.bottom <= bottom + 1 && selectedSongId === shownSongs.at(-1).id;
	});
	assert.equal(isSeen, true);
});
it("asks at the headphone button how they are connected, without leaving the decks", async () => {
	await session.frame.click("#fB .ear");
	await session.frame.locator("#phones").getByText("分配ケーブル").click();
	await session.until(() => deckB.ear && phonesSettings().mode === "split");
	assert.deepEqual(await session.ev(() => [currentPage, $("phones").matches(":popover-open")]), ["dj", false]);
});
