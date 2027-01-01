// How a person finds their way: names, tips, empty pages and the help. node --test studio/test/guidance.test.mjs
import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, it } from "node:test";
import { studio } from "./harness.mjs";

let session;
before(async () => {
	session = await studio(process.env.BROWSER ?? "webkit", { width: 1100, height: 760 });
});
after(() => session.close());
beforeEach(() => session.fresh());
afterEach(() => assert.deepEqual(session.errors, [], "the page met an error"));
const visible = (selector) => session.frame.locator(selector).isVisible();
/** Whether all of an element lies within the window. */
const inWindow = (selector) =>
	session.ev((selector) => {
		const { left, right, top, bottom, width } = document.querySelector(selector).getBoundingClientRect();
		return width > 0 && left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight;
	}, selector);

it("names the signs at the top where there is room", async () => {
	assert.deepEqual(await session.frame.locator(".tnm:visible").allTextContents(), ["機器", "調整", "映像"]);
});
it("says what a button does, its key apart", async () => {
	await session.frame.click("[data-go=daw]");
	await session.frame.hover("[data-e=undo]");
	await session.until(() => $("tip").matches(":popover-open"));
	assert.deepEqual(await session.ev(() => [$("tip").firstChild.data, $("tip").querySelector("kbd").textContent]), [
		"元に戻す",
		"⌘Z",
	]);
});
it("says nothing that the button says itself, only its key", async () => {
	await session.frame.hover("[data-go=dj]");
	await session.until(() => $("tip").matches(":popover-open"));
	assert.equal(await session.ev(() => $("tip").textContent), "⌃2");
});
it("takes back what it said of a button that now says something else", async () => {
	await session.ev(() => showPage("dj"));
	await session.ev(() => ($("dj").title = "もう一方の曲へ、ゆっくり移ります"));
	await session.frame.hover("#dj");
	await session.until(() => $("tip").matches(":popover-open"));
	await session.ev(() => ($("dj").textContent = "自動ミックスを中止"));
	await session.until(() => !$("tip").matches(":popover-open"));
});
it("gives a button its title back when the pointer leaves", async () => {
	await session.ev(() => showPage("home"));
	await session.frame.hover("#fineB");
	await session.until(() => $("tip").matches(":popover-open"));
	await session.frame.hover("#hName");
	await session.until(() => !$("tip").matches(":popover-open"));
	assert.match(await session.frame.getAttribute("#fineB", "title"), /^細かい調整/);
});
for (const view of ["edit", "mix", "dub"])
	it(`lays out a sample song from the empty ${view} view`, async () => {
		await session.frame.click("[data-go=daw]");
		await session.frame.click(`[data-v=${view}]`);
		await session.frame.locator("button:visible", { hasText: "見本の曲を並べる" }).click();
		await session.until(() => tracks().length > 3);
		assert.equal(await session.frame.locator(".blank:visible").count(), 0);
	});
it("begins the first lyrics from the empty lyric book", async () => {
	await session.frame.click("[data-go=voice]");
	await session.frame.locator("#lyN button").click();
	await session.until(() => lyrics().length === 1);
	assert.equal(await visible("#lyB"), true);
});
it("opens the help at its beginning", async () => {
	await session.page.setViewportSize({ width: 1100, height: 420 });
	await session.frame.click("[data-go=dj]");
	await session.frame.click(".top .mnb");
	await session.frame.click("#helpB");
	assert.equal(await session.ev(() => $("help").scrollTop), 0);
	assert.equal(await inWindow("#helpX"), true);
});
it("opens the help of another page at the heading that was found", async () => {
	await session.page.setViewportSize({ width: 1100, height: 420 });
	await session.frame.click("#finB");
	await session.frame.fill("#finQ", "ボイトレ");
	await session.frame.locator(".finr", { hasText: "使い方" }).first().click();
	const heading = session.frame.locator("#help h3", { hasText: "ボイトレ" });
	assert.equal(await heading.isVisible(), true);
	assert.ok((await session.ev(() => $("help").scrollTop)) > 0);
});
it("shows only the tools the mix can use", async () => {
	await session.frame.click("[data-go=daw]");
	await session.frame.click("[data-v=mix]");
	assert.deepEqual([await visible("[data-e=split]"), await visible("[data-e=undo]")], [false, true]);
});
it("shows every use of a deck's pads", async () => {
	await session.frame.click("[data-go=dj]");
	const cut = await session.ev(() =>
		[...document.querySelectorAll(".deck .modes")].map((modes) => modes.scrollWidth - modes.clientWidth),
	);
	assert.deepEqual(cut, [0, 0]);
});
it("brings a song that was played lately back on a deck", async () => {
	await session.ev(async () => {
		await setSongStats([BUILTIN_SONGS[2]], { n: 1, at: Date.now() });
		showPage("home");
	});
	await session.frame.locator("#hPlayedL button").click();
	await session.until(() => [deckA, deckB].some((deck) => deck.track?.id === BUILTIN_SONGS[2].id));
	assert.equal(await visible("#v-dj"), true);
});
it("points at the first step of a song that is not done", async () => {
	await session.ev(async () => {
		await commit({ "trk:t": { name: "音", ord: 1 } });
		showPage("home");
	});
	assert.deepEqual(await session.frame.locator(".step.next b").allTextContents(), ["歌詞"]);
});
it("keeps the buttons of the lyrics on a narrow window", async () => {
	await session.page.setViewportSize({ width: 415, height: 704 });
	await session.frame.click("[data-go=voice]");
	await session.frame.locator("#lyN button").click();
	await session.frame.locator("#lyB").waitFor();
	assert.deepEqual([await inWindow("#lyR"), await inWindow("#lySing")], [true, true]);
});
