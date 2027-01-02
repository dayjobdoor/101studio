// The studio without Pi in a browser: node --test studio/test/standalone.test.mjs [BROWSER=webkit|chromium]
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium, webkit } from "playwright-core";

const START = fileURLToPath(new URL("../../standalone/start.mjs", import.meta.url));
const home = mkdtempSync(join(tmpdir(), "101-alone-"));
mkdirSync(join(home, "bin"));
symlinkSync(fileURLToPath(new URL("../../standalone/fake-pi.mjs", import.meta.url)), join(home, "bin/pi"));
let browser;
let context;
let server;
let address;
async function start(port = "0") {
	server = spawn(process.execPath, [START, "--no-open", "--port", port], {
		env: {
			...process.env,
			STUDIO101_HOME: home,
			STUDIO101_SOCKET: join(home, "s.sock"),
			XDG_MUSIC_DIR: home,
			PATH: `${join(home, "bin")}:${process.env.PATH}`,
			TERM: "dumb",
		},
	});
	let said = "";
	address = await new Promise((resolve, reject) => {
		server.stdout.on("data", (words) => {
			said += words;
			const found = /http:\S+/.exec(said);
			if (found) resolve(found[0]);
		});
		server.once("exit", () => reject(new Error(said)));
	});
}
const stop = () => new Promise((resolve) => server.once("exit", resolve) && server.kill());
before(async () => {
	browser = await (process.env.BROWSER === "chromium" ? chromium.launch({ args: ["--mute-audio"] }) : webkit.launch());
});
after(async () => {
	await browser.close();
	rmSync(home, { recursive: true, force: true });
});
beforeEach(async () => {
	await start();
	context = await browser.newContext({ locale: "ja-JP" });
});
afterEach(async () => {
	await context.close();
	await stop();
});
/** Waits for something of the frame, whose policy lets nothing evaluate a text within it. */
async function until(frame, said) {
	for (const end = Date.now() + 60_000; ; await new Promise((resolve) => setTimeout(resolve, 50))) {
		if (await frame.evaluate(said).catch(() => false)) return;
		if (Date.now() > end) throw new Error(`never: ${said}`);
	}
}
const studioOf = async (page) => (await page.waitForSelector("iframe")).contentFrame();
async function opened(at = address) {
	const page = await context.newPage();
	await page.goto(at);
	const frame = await studioOf(page);
	await until(frame, "typeof booted !== 'undefined' && booted");
	return { page, frame };
}

it("shows a change made from outside the page", async () => {
	const { page, frame } = await opened();
	const [at, key] = address.split("/#key=");
	await fetch(`${at}/call/change`, {
		method: "POST",
		headers: { origin: at, "x-studio-key": key },
		body: JSON.stringify({ ops: [{ key: "bpm", json: "97" }] }),
	});
	await until(frame, "projectBpm() === 97");
	assert.equal(page.url(), `${at}/`); // The key does not stay in the address.
});
it("shows in the title that something plays, also when it has no name", async () => {
	const { page, frame } = await opened();
	await frame.evaluate('pi.now({ on: true, title: "", by: "", next: false })');
	await page.waitForFunction(() => document.title === "▶ 101 Studio");
	await frame.evaluate('pi.now({ on: true, title: "Night Nurse", by: "", next: false })');
	await page.waitForFunction(() => document.title === "▶ Night Nurse");
	await frame.evaluate('pi.now({ on: false, title: "Night Nurse", by: "", next: false })');
	await page.waitForFunction(() => document.title === "101 Studio");
	// A voice memo by itself plays nothing: the app asks before it quits by the same mark as for the Mac's recordings.
	await frame.evaluate("(memoRecording = {}), reportNowPlaying()");
	await page.waitForFunction(() => document.title === "● 101 Studio");
	await frame.evaluate("(memoRecording = null), reportNowPlaying()");
	await page.waitForFunction(() => document.title === "101 Studio");
});
/** The page in the Mac app's window: `heard` keeps what the app is told. */
async function openedInApp() {
	const page = await context.newPage();
	await page.addInitScript(() => {
		if (self !== top) return;
		window.heard = [];
		window.webkit = { messageHandlers: { studio: { postMessage: (said) => window.heard.push(said) } } };
	});
	await page.goto(address);
	const frame = await studioOf(page);
	await until(frame, "typeof booted !== 'undefined' && booted");
	await page.waitForFunction(() => window.heard.at(-1)?.ready === true && window.heard.at(-1).now === null);
	return { page, frame };
}
it("tells the Mac app what plays", async () => {
	const { page, frame } = await openedInApp();
	await frame.evaluate('pi.now({ on: true, title: "Night Nurse", by: "Gregory", next: true }, true)');
	await page.waitForFunction(() => window.heard.at(-1).working);
	assert.deepEqual(await page.evaluate(() => window.heard.at(-1)), {
		ready: true,
		now: { on: true, title: "Night Nurse", by: "Gregory", next: true },
		working: true,
	});
});
it("stops and starts what plays by the Mac app's key", async () => {
	const { page, frame } = await openedInApp();
	await frame.evaluate("playSequence()");
	await page.waitForFunction(() => window.heard.at(-1).now?.on === true);
	await page.evaluate(() => window.studioDo("toggle"));
	await page.waitForFunction(() => window.heard.at(-1).now?.on === false);
	assert.equal(await frame.evaluate("samplerState.playing"), false);
	await page.evaluate(() => window.studioDo("toggle"));
	await page.waitForFunction(() => window.heard.at(-1).now?.on === true);
	assert.equal(await frame.evaluate("samplerState.playing"), true);
});
it("takes the files opened with the Mac app, also when one of them can't be read", async () => {
	const { page, frame } = await openedInApp();
	// The app answers these addresses itself (`OpenedFiles` in `main.swift`).
	await page.route("**/given/song", (route) => route.fulfill({ body: Buffer.alloc(4000) }));
	await page.route("**/given/gone", (route) => route.abort());
	await page.evaluate(() =>
		window.studioOpen([
			{ url: "/given/gone", name: "gone.mp3", type: "audio/mpeg" },
			{ url: "/given/song", name: "曲 & 1.mp3", type: "audio/mpeg" },
		]),
	);
	await until(frame, 'localSongs.some((song) => song.name === "曲 & 1") && currentPage === "dj"');
	assert.equal(await frame.evaluate('localSongs.some((song) => song.name === "gone")'), false);
});
it("saves files that are made at once one after another: WebKit keeps only the last of those asked for together", async () => {
	const { page, frame } = await opened();
	// Playwright takes a download before WebKit can drop it, so the time between them is what is seen here.
	await page.evaluate(() => {
		window.saved = [];
		HTMLAnchorElement.prototype.click = function () {
			window.saved.push({ name: this.download, at: performance.now() });
		};
	});
	await frame.evaluate('Promise.all(["a.wav", "b.wav", "c.wav"].map((name) => pi.save(name, new Blob(["sound"]))))');
	const saved = await page.evaluate(() => window.saved);
	assert.deepEqual(
		saved.map(({ name }) => name),
		["a.wav", "b.wav", "c.wav"],
	);
	assert.ok(saved[1].at - saved[0].at >= 150, "the second follows at once");
	assert.ok(saved[2].at - saved[1].at >= 150, "the third follows at once");
});
it("says so when the studio has stopped", async () => {
	const { page } = await opened();
	await stop();
	await page.locator("#words", { hasText: "つなぎ直しています" }).waitFor();
	await start(new URL(address).port);
	await page.locator("#words", { hasText: "アプリか、ターミナルの" }).waitFor();
});
it("says that the project was damaged where the person can read and press it, once", async () => {
	await stop();
	writeFileSync(join(home, "project.json"), '{"revision":4,"proj');
	await start();
	const { page } = await opened();
	// A press needs the button on top: the frame covers the whole page.
	await page.getByRole("button", { name: "OK" }).click({ timeout: 10_000 });
	await page.locator("#words").waitFor({ state: "hidden" });
	await page.reload();
	await until(await studioOf(page), "typeof booted !== 'undefined' && booted");
	assert.equal(await page.locator("#words").isHidden(), true);
});
it("says in plain words that the studio refuses a page from before it was started anew", async () => {
	const { page, frame } = await opened();
	const refusal = { status: 403, contentType: "text/plain", body: "not from the studio's page" };
	await page.route("**/call/air", (route) => route.fulfill(refusal));
	assert.match(await frame.evaluate('pi.desk("air").catch((error) => error.message)'), /開き直してください/);
});
it("leaves the studio that is open alone until the person takes it", async () => {
	const { page: first, frame } = await opened();
	const second = await context.newPage();
	await second.goto(address);
	await second.getByText("スタジオは別の場所で開いています。").waitFor();
	assert.equal(await frame.evaluate("booted"), true);
	await second.getByRole("button", { name: "ここに表示" }).click();
	await until(await studioOf(second), "typeof booted !== 'undefined' && booted");
	await first.getByText("スタジオは別の場所で開いています。").waitFor();
	assert.equal(await first.locator("iframe").count(), 0);
});
it("no longer says that it records once another page has taken the studio", async () => {
	const { page: first, frame } = await opened();
	await frame.evaluate("(memoRecording = {}), reportNowPlaying()");
	await first.waitForFunction(() => document.title === "● 101 Studio");
	const second = await context.newPage();
	await second.goto(address);
	await second.getByRole("button", { name: "ここに表示" }).click();
	await first.waitForFunction(() => document.title === "101 Studio", undefined, { timeout: 10_000 });
});
it("comes back after the page is loaded again", async () => {
	const { page } = await opened();
	await page.reload();
	await until(await studioOf(page), "typeof booted !== 'undefined' && booted");
	await page.locator("#words").waitFor({ state: "hidden" });
});
it("sends a page without the key to the app", async () => {
	const page = await context.newPage();
	await page.goto(new URL("/", address).href);
	await page.getByText("アプリか、ターミナルの").waitFor();
	assert.equal(await page.locator("iframe").count(), 0);
});
it("puts a request of the studio into Pi's box, and sends it when the person does", async () => {
	const { page, frame } = await opened();
	await frame.click("#askB");
	await frame.fill("#want", "静かな曲");
	await frame.click("#ask");
	const box = page.getByRole("textbox", { name: "Pi への依頼" });
	await box.waitFor();
	assert.match(await box.inputValue(), /静かな曲/);
	// The keyboard is still the studio's: an Enter typed there sends nothing.
	assert.equal(await page.evaluate(() => document.activeElement?.tagName), "IFRAME");
	await page.keyboard.press("Enter");
	await page.getByRole("button", { name: "送る" }).click();
	await page.locator(".log .pi", { hasText: "静かな曲" }).waitFor();
	assert.equal(await page.locator(".log .person").count(), 1);
	assert.equal(await box.inputValue(), "");
});
it("keeps the talk closed while Pi goes on, and opens it again by the button at the edge", async () => {
	const { page, frame } = await opened();
	await frame.evaluate('pi.handOver("count 300")');
	await page.getByRole("button", { name: "送る" }).click();
	const said = page.locator(".log .pi");
	await said.filter({ hasText: /^1 / }).waitFor();
	await page.getByRole("button", { name: "閉じる" }).click();
	// Pi says more, and the talk stays put away.
	await page.waitForFunction(() => /\b6 /.test(document.querySelector(".log .pi")?.textContent ?? ""));
	assert.equal(await page.locator("aside").isHidden(), true);
	await page.getByRole("button", { name: "Pi との会話を開く" }).click();
	await said.waitFor();
	// A page loaded while Pi works shows that it does.
	await page.reload();
	await page.getByRole("button", { name: "止める" }).click();
	await page.getByRole("button", { name: "送る" }).waitFor();
});
it("puts the talk away with the studio when another page takes it", async () => {
	const { page, frame } = await opened();
	await frame.evaluate('pi.handOver("irie")');
	await page.getByRole("button", { name: "送る" }).click();
	await page.locator(".log .pi", { hasText: "irie" }).waitFor();
	const second = await context.newPage();
	await second.goto(address);
	await second.getByRole("button", { name: "ここに表示" }).click();
	await page.getByText("スタジオは別の場所で開いています。").waitFor();
	assert.deepEqual([await page.locator("aside").isHidden(), await page.locator("button.pi").isHidden()], [true, true]);
});
it("sends once however fast Enter is pressed twice, and keeps in the box what Pi was not told", async () => {
	const { page, frame } = await opened();
	await frame.evaluate('pi.handOver("irie")');
	const box = page.getByRole("textbox", { name: "Pi への依頼" });
	// The studio's answer is held back, as it is while Pi starts, and then says that Pi was not told.
	const asked = [];
	let answer;
	const held = new Promise((resolve) => (answer = resolve));
	await page.route("**/call/piSay", async (route) => {
		asked.push(route);
		await held;
		await route.fulfill({ contentType: "application/json", body: '{"value":false}' });
	});
	await box.press("Enter");
	await box.press("Enter");
	const answered = page.waitForResponse("**/call/piSay");
	answer();
	await answered;
	assert.equal(asked.length, 1);
	assert.equal(await box.inputValue(), "irie");
});
it("keeps what the person marked in the talk while Pi goes on speaking", async () => {
	const { page, frame } = await opened();
	await frame.evaluate('pi.handOver("count 300")');
	await page.getByRole("button", { name: "送る" }).click();
	const said = page.locator(".log .pi");
	await said.filter({ hasText: /^1 / }).waitFor();
	await page.evaluate(() => getSelection()?.selectAllChildren(document.querySelector(".log .person")));
	await said.filter({ hasText: /\b4 / }).waitFor();
	assert.equal(await page.evaluate(() => String(getSelection())), "count 300");
	await page.getByRole("button", { name: "止める" }).click();
	await page.getByRole("button", { name: "送る" }).waitFor();
});
it("keeps a token of a person on the Mac, from a page that has no storage of its own", async () => {
	const { frame } = await opened();
	await frame.evaluate("openSongSearch()");
	await frame.evaluate('$("ytApiB").click()');
	await frame.fill("#ytApiTok", "MyToken123");
	await frame.evaluate('$("ytApiSave").click()');
	await until(frame, '$("msg").textContent.includes("保存しました")');
	const file = join(home, "lookup-keys.json");
	assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { audd: "MyToken123" });
	assert.equal(statSync(file).mode & 0o777, 0o600);
	assert.equal(await frame.evaluate('$("ytApiTok").value'), "");
});
