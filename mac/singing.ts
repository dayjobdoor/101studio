// Songs sung by VOICEVOX or an app that speaks its language, when one runs on this Mac: a singing voice proper, where the
// Mac's own is spoken syllables put together. A phrase is sung at a time, so that a changed note is heard again soon.
import { plainText } from "./programs.ts";

/** A sung syllable, times in seconds from the phrase's start; `force` 1 is as the singer would, `depth` in cents. */
export type SungNote = {
	readonly at: number;
	readonly dur: number;
	readonly midi: number;
	readonly word: string;
	readonly force?: number;
	readonly depth?: number;
	readonly rate?: number;
	readonly after?: number;
};
type Query = {
	f0: number[];
	volume: number[];
	phonemes: { phoneme: string; frame_length: number }[];
	volumeScale: number;
	outputSamplingRate: number;
	outputStereo: boolean;
};
type Style = { id: number; name: string; type: string };

/** The apps and where they listen: only what answers on this Mac itself. */
const PORTS = (process.env.STUDIO101_SINGERS ?? "50021,10101").split(",").map(Number);
/** A rest before the first note, for its consonant, and after the last one, for its end. */
const LEAD_FRAMES = 24;
const REST_FRAMES = 24;
const SAMPLE_RATE = 44_100;

const at = (port: number, path: string) => `http://127.0.0.1:${port}${path}`;
async function ask<T>(port: number, path: string, body?: unknown, ms = 120_000): Promise<T> {
	const answer = await fetch(at(port, path), {
		signal: AbortSignal.timeout(ms),
		...(body === undefined
			? {}
			: { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
	});
	if (!answer.ok) {
		const why = plainText(await answer.text()).slice(0, 200);
		throw new Error(`the singing app refused: ${why || answer.status}`);
	}
	return (await answer.json()) as T;
}

/**
 * The voices that sing. One of the kind `frame_decode` needs a teacher that turns notes into a tune first; the kind `sing`
 * does both itself.
 */
export async function singers(): Promise<{ id: string; name: string }[]> {
	const lists = await Promise.all(
		PORTS.map(async (port) => {
			try {
				const rows = await ask<{ name: string; styles: Style[] }[]>(port, "/singers", undefined, 1_500);
				const styles = rows.flatMap((row) => row.styles.map((style) => ({ ...style, singer: row.name })));
				const teacher = styles.find(({ type }) => type === "singing_teacher")?.id;
				return styles.flatMap(({ id, name, type, singer }) => {
					const guide = type === "sing" ? id : type === "frame_decode" ? teacher : undefined;
					if (guide === undefined) return [];
					return [
						{
							id: `vs:${port}:${guide}:${id}`,
							name: plainText(`${singer}（${name}）`).slice(0, 80),
						},
					];
				});
			} catch {
				return [];
			}
		}),
	);
	return lists.flat().slice(0, 300);
}

/** The notes as the app takes them: whole frames that add up without drifting, rests between, a rest first and last. */
export function scoreOf(notes: readonly SungNote[], frameRate: number) {
	const score: { key: number | null; frame_length: number; lyric: string }[] = [];
	const spans: { note: SungNote; from: number; to: number }[] = [];
	let written = 0;
	const rest = (frames: number) => {
		if (frames > 0) score.push({ key: null, frame_length: frames, lyric: "" });
		written += frames;
	};
	for (const note of [...notes].sort((a, b) => a.at - b.at)) {
		const from = Math.max(written || LEAD_FRAMES, LEAD_FRAMES + Math.round(note.at * frameRate));
		const to = Math.max(from + 1, LEAD_FRAMES + Math.round((note.at + note.dur) * frameRate));
		rest(from - written);
		score.push({ key: note.midi, frame_length: to - from, lyric: note.word });
		spans.push({ note, from, to });
		written = to;
	}
	rest(REST_FRAMES);
	return { score, spans };
}

/** Sings a phrase. `lead`: how many seconds of the sound come before the phrase's start. */
export async function sing(singer: string, notes: readonly SungNote[]): Promise<{ base64: string; lead: number }> {
	const [, port = "", guide = "", voice = ""] = /^vs:(\d+):(\d+):(\d+)$/.exec(singer) ?? [];
	if (!PORTS.includes(Number(port))) throw new Error("no such singer");
	if (notes.length === 0) throw new Error("nothing to sing");
	const { frame_rate: frameRate = 93.75 } = await ask<{ frame_rate?: number }>(
		Number(port),
		"/engine_manifest",
		undefined,
		5_000,
	);
	const { score, spans } = scoreOf(notes, frameRate);
	const query = await ask<Query>(Number(port), `/sing_frame_audio_query?speaker=${guide}`, { notes: score });
	for (const { note, from, to } of spans) {
		const { force = 1, depth = 0, rate = 5.4, after = 0.18 } = note;
		for (let frame = from; frame < to; frame++) {
			if (force !== 1 && query.volume[frame] !== undefined) query.volume[frame] = (query.volume[frame] ?? 0) * force;
			const since = (frame - from) / frameRate - after;
			// Vibrato is the singer's own; what is asked for comes on top, growing in over a quarter of a second.
			if (depth > 0 && since > 0 && query.f0[frame])
				query.f0[frame] =
					(query.f0[frame] ?? 0) *
					2 ** ((depth * Math.min(1, since / 0.25) * Math.sin(2 * Math.PI * rate * since)) / 1200);
		}
	}
	const sound = await fetch(at(Number(port), `/frame_synthesis?speaker=${voice}`), {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ ...query, outputSamplingRate: SAMPLE_RATE, outputStereo: false }),
		signal: AbortSignal.timeout(180_000),
	});
	if (!sound.ok) throw new Error(`the singing app refused: ${sound.status}`);
	return { base64: Buffer.from(await sound.arrayBuffer()).toString("base64"), lead: LEAD_FRAMES / frameRate };
}
