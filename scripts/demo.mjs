// Films the demo of the README anew, from the built page: docs/demo.<en|ja>.mp4 with its sound, and the silent moving picture
// that leads to it. It needs ffmpeg and a Mac's graphics.
//   npm run build && PAGE=en node scripts/demo.mjs && PAGE=ja node scripts/demo.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

process.env.GPU = "1";
const { studio } = await import("../studio/test/harness.mjs");
const language = process.env.PAGE === "en" ? "en" : "ja";
const say = (en, ja) => (language === "en" ? en : ja);
const SIZE = { width: 1440, height: 810 };
const folder = mkdtempSync(join(tmpdir(), "101-demo-"));
const session = await studio("chromium", SIZE);
const { page, ev } = session;
const wait = (seconds) => page.waitForTimeout(seconds * 1000);

// What a film lacks of a real screen: the pointer, and a line that says what is seen.
await ev(() => {
	const layer = document.createElement("div");
	layer.id = "film";
	layer.style.cssText = "position:fixed;inset:0;z-index:2147483647;pointer-events:none";
	layer.innerHTML = `<div id="filmDot" style="position:absolute;width:22px;height:22px;margin:-11px;border-radius:50%;background:#fff9;border:2px solid #fff;box-shadow:0 1px 8px #000a;left:720px;top:600px;transition:left .5s ease-in-out,top .5s ease-in-out,scale .12s"></div>
<div id="filmSay" style="position:absolute;left:50%;bottom:26px;translate:-50%;padding:11px 24px;border-radius:99px;background:#0b0c0fe6;border:1px solid #fff3;box-shadow:0 8px 30px #000a;font:600 23px -apple-system,sans-serif;white-space:nowrap;color:#fff;opacity:0;transition:opacity .3s"></div>`;
	document.body.append(layer);
});
const caption = (text) =>
	ev((text) => {
		const line = document.getElementById("filmSay");
		line.style.opacity = text ? 1 : 0;
		if (text) line.textContent = text;
	}, text);
/** Moves the pointer to what `find` answers, and presses it. */
async function press(find) {
	const at = await session.until(find);
	await ev(([x, y]) => {
		const { style } = document.getElementById("filmDot");
		style.left = `${x}px`;
		style.top = `${y}px`;
	}, at);
	await wait(0.6);
	await ev(() => document.getElementById("filmDot").style.setProperty("scale", 0.6));
	await page.mouse.click(...at);
	await wait(0.12);
	await ev(() => document.getElementById("filmDot").style.setProperty("scale", 1));
}
const pressId = (id) =>
	press(
		new Function(`const r = document.querySelector(${JSON.stringify(id)}).getBoundingClientRect();
		return r.width && [r.x + r.width / 2, r.y + r.height / 2];`),
	);

// The songs are made ready before the camera runs.
await ev(async () => {
	ensureAudio();
	await loadDeck(deckA, BUILTIN_SONGS[0]);
	await loadDeck(deckB, BUILTIN_SONGS[1]);
	showPage("home");
	$("msg").hidePopover?.();
});
await wait(1);

const frames = [];
const camera = await page.context().newCDPSession(page);
camera.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
	frames.push({ data, at: metadata.timestamp });
	camera.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
});
await ev(
	() =>
		new Promise((started) => {
			const to = audioCtx.createMediaStreamDestination();
			recordOutput().connect(to);
			const film = { parts: [], recorder: new MediaRecorder(to.stream, { audioBitsPerSecond: 256e3 }) };
			film.recorder.ondataavailable = ({ data }) => film.parts.push(data);
			film.recorder.onstart = () => {
				film.at = Date.now() / 1000;
				started();
			};
			film.recorder.start();
			window.film = film;
		}),
);
await camera.send("Page.startScreencast", { format: "jpeg", quality: 92, everyNthFrame: 2 });

await caption(say("101 Studio: a music studio in one window", "101 Studio：画面ひとつの音楽スタジオ"));
await wait(2.6);
await caption(say("One press, one song", "1回押すと、1曲できる"));
await pressId("#hActs .hot");
await session.until(() => daw.playing, 30_000);
await wait(2.5);
await pressId('[data-go="daw"]');
await caption(say("Every note, drum and word is yours to change", "音符もドラムも言葉も、全部直せる"));
await wait(6.5);
await pressId('[data-go="voice"]');
await ev(() => showVoicePage("train"));
await caption(say("Warm up your voice, syllable by syllable", "喉と口をあたためるボイトレ"));
await wait(3.5);
await ev(() => {
	openGearPage("speaker");
	openDesign(null, "stack");
	showSpeakerStep("box");
	document.querySelector(".spkcutaway")?.scrollIntoView({ block: "center" });
});
await caption(say("Design a loudspeaker, down to the cutting plan", "スピーカーを、板取りまで設計"));
await wait(3.5);
await ev(() => {
	stopAllSound();
	openGearPage("mt40");
});
await caption(say("An electronic keyboard whose backing plays along", "伴奏が一緒に鳴る電子キーボード"));
// Not the rock rhythm: a known song is built on it.
await press(() => {
	const button = [...document.querySelectorAll("#gvMt40 button")].find((one) =>
		/^(Lovers|ラヴァーズ)$/.test(one.textContent),
	);
	const r = button?.getBoundingClientRect();
	return r?.width && [r.x + r.width / 2, r.y + r.height / 2];
});
await wait(7.5);
await ev(() => {
	stopAllSound();
	openGearPage("mk");
	chooseMkProgram("mk-4");
});
await caption(say("A synthesizer with a vocoder and 128 sounds", "ボコーダーと128個の音のシンセサイザー"));
await wait(0.4);
for (const [notes, from, to] of [
	[[45, 52, 57], 35, 80],
	[[41, 48, 57], 80, 120],
]) {
	await ev((notes) => {
		for (const note of notes) pressMk(note);
	}, notes);
	for (let step = 0; step < 20; step++) {
		await ev((value) => setMkValue("one", "cutoff", value), Math.round(from + ((to - from) * step) / 19));
		await wait(0.16);
	}
	await ev(() => releaseMkKeys());
}
await ev(() => stopAllSound());
await pressId('[data-go="dj"]');
await caption(say("Two decks: sync, stems, loops, or let it mix", "2デッキ。シンク、ステム、ループ、おまかせも"));
await ev(() => deckA.play());
await wait(3.5);
await ev(() => {
	deckB.sync = true;
	deckB.play();
});
await wait(1);
for (let step = 0; step <= 20; step++) {
	await ev((value) => setCrossfade(value), step / 20);
	await wait(0.15);
}
await ev(() => openVisuals());
await caption(say("Fourteen scenes that hear each drum", "ドラムを聴き分けて動く14の映像"));
await ev(() => document.getElementById("filmDot").style.setProperty("opacity", 0));
for (const scene of [0, 10, 3, 1]) {
	await ev((scene) => showScene(scene), scene);
	await wait(3.4);
}
await caption("github.com/dayjobdoor/101studio");
await wait(3);

const last = Date.now() / 1000;
await camera.send("Page.stopScreencast");
const sound = await ev(
	() =>
		new Promise((done) => {
			film.recorder.onstop = async () => {
				const reader = new FileReader();
				reader.onload = () => done({ at: film.at, data: reader.result.split(",")[1] });
				reader.readAsDataURL(new Blob(film.parts));
			};
			film.recorder.stop();
		}),
);
console.log(session.errors, `${frames.length} pictures, ${(last - frames[0].at).toFixed(1)} s`);
await session.close();

writeFileSync(join(folder, "sound.webm"), Buffer.from(sound.data, "base64"));
const list = frames.map(({ data, at }, i) => {
	writeFileSync(join(folder, `${i}.jpg`), Buffer.from(data, "base64"));
	return `file '${i}.jpg'\nduration ${Math.max(0.001, (frames[i + 1]?.at ?? last) - at).toFixed(4)}`;
});
writeFileSync(join(folder, "list.txt"), list.join("\n"));
const out = (name) => fileURLToPath(new URL(`../docs/${name}`, import.meta.url));
const ffmpeg = (...args) => execFileSync("ffmpeg", ["-v", "error", "-y", ...args], { cwd: folder, stdio: "inherit" });
const length = last - frames[0].at;
ffmpeg(
	...["-f", "concat", "-i", "list.txt", "-ss", String(Math.max(0, frames[0].at - sound.at)), "-i", "sound.webm"],
	...["-vf", `fps=30,scale=1280:720:flags=lanczos,fade=t=out:st=${length - 0.8}:d=0.8`, "-t", String(length)],
	...["-af", `loudnorm=I=-16:TP=-1.5,afade=t=out:st=${length - 1.5}:d=1.5`],
	...["-c:v", "libx264", "-preset", "veryslow", "-crf", "29", "-pix_fmt", "yuv420p"],
	...["-c:a", "aac", "-b:a", "128k", "-ar", "48000", "-movflags", "+faststart", "-map_metadata", "-1"],
	out(`demo.${language}.mp4`),
);
ffmpeg(
	...["-i", out(`demo.${language}.mp4`), "-vf", "setpts=PTS/5,fps=10,scale=800:-1:flags=lanczos", "-an", "-loop", "0"],
	...["-c:v", "libwebp_anim", "-quality", "55", "-compression_level", "6", out(`images/demo.${language}.webp`)],
);
rmSync(folder, { recursive: true });
