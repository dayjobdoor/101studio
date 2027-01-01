import assert from "node:assert/strict";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, it } from "node:test";

type Asked = { path: string; body: Record<string, unknown> };
const asked: Asked[] = [];
const bodyOf = async (request: IncomingMessage) => {
	let text = "";
	for await (const piece of request) text += piece;
	return text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
};
/** VOICEVOX as its API has it: a query has one value for each frame, and what breaks its rules is refused. */
const app = createServer(async (request, response) => {
	const body = await bodyOf(request);
	const path = request.url ?? "";
	asked.push({ path, body });
	const json = (value: unknown, status = 200) =>
		response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
	if (path === "/singers")
		return json([
			{ name: "波音リツ", styles: [{ id: 6000, name: "ノーマル", type: "singing_teacher" }] },
			{ name: "ずんだもん", styles: [{ id: 3003, name: "ノーマル", type: "frame_decode" }] },
			{ name: "別の歌手", styles: [{ id: 3090, name: "強い", type: "sing" }] },
			{ name: "話す人", styles: [{ id: 1, name: "ふつう", type: "talk" }] },
		]);
	if (path === "/engine_manifest") return json({ frame_rate: 93.75 });
	if (path.startsWith("/sing_frame_audio_query")) {
		const notes = body.notes as { key: number | null; frame_length: number; lyric: string }[];
		if (notes[0]?.key !== null || notes.some(({ key, lyric }) => (key === null) !== (lyric === "")))
			return json({ detail: "楽譜が不正です" }, 400);
		const frames = notes.flatMap(({ key, frame_length }) =>
			Array<number>(frame_length).fill(key === null ? 0 : 440 * 2 ** ((key - 69) / 12)),
		);
		return json({
			f0: frames,
			volume: frames.map((hz) => (hz ? 0.5 : 0)),
			phonemes: [],
			volumeScale: 1,
			outputSamplingRate: 24_000,
			outputStereo: false,
		});
	}
	response.writeHead(200, { "content-type": "audio/wav" }).end(Buffer.from("RIFFsound"));
});
let sing: typeof import("./singing.ts").sing;
let singers: typeof import("./singing.ts").singers;
let scoreOf: typeof import("./singing.ts").scoreOf;
let port = 0;

before(async () => {
	await new Promise<void>((resolve) => app.listen(0, "127.0.0.1", resolve));
	port = (app.address() as AddressInfo).port;
	process.env.STUDIO101_SINGERS = String(port);
	({ sing, singers, scoreOf } = await import("./singing.ts"));
});
after(() => app.close());

it("lists the voices that sing, each with who teaches it the tune", async () => {
	assert.deepEqual(await singers(), [
		{ id: `vs:${port}:6000:3003`, name: "ずんだもん（ノーマル）" },
		{ id: `vs:${port}:3090:3090`, name: "別の歌手（強い）" },
	]);
});

it("writes notes in frames that never drift, with rests where nothing is sung", () => {
	// 200 short notes that are no whole number of frames long.
	const notes = Array.from({ length: 200 }, (_, i) => ({ at: i * 0.1234, dur: 0.1234, midi: 60, word: "ら" }));
	const { score, spans } = scoreOf(notes, 93.75);
	assert.equal(score[0]?.key, null);
	assert.equal(score.at(-1)?.key, null);
	const last = spans.at(-1);
	assert.ok(Math.abs((last?.from ?? 0) - 24 - 199 * 0.1234 * 93.75) <= 0.5);
	const gap = scoreOf(
		[
			{ at: 0, dur: 0.5, midi: 60, word: "あ" },
			{ at: 1, dur: 0.5, midi: 62, word: "い" },
		],
		93.75,
	).score;
	assert.deepEqual(
		gap.map(({ key }) => key),
		[null, 60, null, 62, null],
	);
});

it("sings a phrase, louder and with vibrato only where that is asked", async () => {
	const { base64, lead } = await sing(`vs:${port}:6000:3003`, [
		{ at: 0, dur: 1, midi: 69, word: "ど" },
		{ at: 1, dur: 1, midi: 69, word: "れ", force: 1.5, depth: 50, rate: 5, after: 0.2 },
	]);
	assert.equal(Buffer.from(base64, "base64").toString(), "RIFFsound");
	assert.ok(Math.abs(lead - 24 / 93.75) < 1e-9);
	const { path, body } = asked.at(-1) as Asked;
	assert.equal(path, "/frame_synthesis?speaker=3003");
	assert.equal(body.outputSamplingRate, 44_100);
	const [f0, volume] = [body.f0 as number[], body.volume as number[]];
	const second = 24 + 94;
	assert.ok(f0.slice(24, second).every((hz) => hz === 440));
	const cents = f0.slice(second + 45, second + 90).map((hz) => 1200 * Math.log2(hz / 440));
	assert.ok(Math.max(...cents) > 45, `up by ${Math.max(...cents)} of 50 cents`);
	assert.ok(Math.max(...cents) < 51, `no further than 50 cents: ${Math.max(...cents)}`);
	assert.ok(Math.min(...cents) < -45, `down by ${Math.min(...cents)} of 50 cents`);
	assert.equal(volume[30], 0.5);
	assert.equal(volume[second + 10], 0.75);
	await assert.rejects(sing("vs:1:2:3", [{ at: 0, dur: 1, midi: 60, word: "あ" }]), /no such singer/);
});
