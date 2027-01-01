// Natural voices for the MC. Kokoro (Apache 2.0) is installed on request and runs on this Mac only; VOICEVOX and AivisSpeech
// are used when their apps are running. Nothing is downloaded without asking.
import { type ChildProcess, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, writeFileSync } from "node:fs";
import { access, mkdir, open, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { locate, plainText, programEnv, type Run, run } from "./programs.ts";

const HOME = process.env.STUDIO101_VOICES ?? join(homedir(), "Library/Application Support/101 Studio/voice");
const FROM = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/";
const FILES = [
	{
		name: "kokoro-v1.0.int8.onnx",
		size: 92_361_271,
		sum: "6e742170d309016e5891a994e1ce1559c702a2ccd0075e67ef7157974f6406cb",
	},
	{
		name: "voices-v1.0.bin",
		size: 28_214_398,
		sum: "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d",
	},
] as const;
const PACKAGES = [
	"kokoro-onnx==0.6.1",
	"misaki==0.9.4",
	"pyopenjtalk==0.4.1",
	"onnxruntime==1.32.0",
	"numpy==2.5.5",
	"soundfile==0.14.0",
];
export const KOKORO = [
	{ id: "kk:jf_alpha", name: "アルファ（女性）", lang: "ja-JP" },
	{ id: "kk:jf_tebukuro", name: "てぶくろ（女性）", lang: "ja-JP" },
	{ id: "kk:jf_gongitsune", name: "ごんぎつね（女性）", lang: "ja-JP" },
	{ id: "kk:jf_nezumi", name: "ねずみ（女性）", lang: "ja-JP" },
	{ id: "kk:jm_kumo", name: "くも（男性）", lang: "ja-JP" },
	{ id: "kk:af_heart", name: "Heart (US)", lang: "en-US" },
	{ id: "kk:am_michael", name: "Michael (US)", lang: "en-US" },
	{ id: "kk:bm_george", name: "George (UK)", lang: "en-GB" },
] as const;

const SCRIPT = `import json, sys, io, base64, re
from kokoro_onnx import Kokoro
from misaki import ja
import soundfile as sf
k = Kokoro(sys.argv[1], sys.argv[2])
g = ja.JAG2P(version="pyopenjtalk")
LATIN = re.compile(r"[A-Za-z][A-Za-z0-9'’& .-]*[A-Za-z0-9]")
# Marks of the reader that this model does not know, as the ones it does; unknown ones are left out, sound and all.
KNOWN = str.maketrans({"g": "ɡ", "K": "kw", "G": "ɡw", "ᶄ": "kʲ", "ᶃ": "ɡʲ", "ƫ": "tʲ", "ᶁ": "dʲ", "ᶀ": "bʲ", "ᶈ": "pʲ", "ᶆ": "mʲ", "ᶉ": "ɾʲ"})
def japanese(text):
    # The reader answers sounds and, after them, as many pitch marks, which this model would speak as sounds.
    sounds, _ = g(text)
    return sounds[: len(sounds) // 2].translate(KNOWN)
def sounds_of(text):
    # English names are read as English by the same voice; without this they are spelled out letter by letter.
    out, at = [], 0
    for found in LATIN.finditer(text):
        name = found.group(0)
        if name.isupper() and len(name) < 4:
            continue
        before = text[at : found.start()]
        if before.strip():
            out.append(japanese(before))
        out.append(k.tokenizer.phonemize(" ".join(w if len(w) < 4 and w.isupper() else w.lower() for w in name.split()), "en-us"))
        at = found.end()
    if text[at:].strip():
        out.append(japanese(text[at:]))
    return re.sub(r" +([,.!?])", r"\\1", " ".join(out))
print(json.dumps({"ready": True}), flush=True)
for line in sys.stdin:
    m = json.loads(line)
    try:
        v = m["voice"]
        if v[0] == "j":
            a, r = k.create(sounds_of(m["text"]), voice=v, speed=m["speed"], is_phonemes=True)
        else:
            a, r = k.create(m["text"], voice=v, speed=m["speed"], lang="en-gb" if v[0] == "b" else "en-us")
        b = io.BytesIO()
        sf.write(b, a, r, format="WAV", subtype="PCM_16")
        print(json.dumps({"id": m["id"], "wav": base64.b64encode(b.getvalue()).decode()}), flush=True)
    except Exception as e:
        print(json.dumps({"id": m["id"], "error": str(e)[:300]}), flush=True)
`;

const python = join(HOME, "env/bin/python");
const there = (path: string) =>
	access(path).then(
		() => true,
		() => false,
	);
export const kokoroReady = () => there(join(HOME, "ready"));

async function sumOf(path: string): Promise<string> {
	const hash = createHash("sha256");
	for await (const piece of createReadStream(path)) hash.update(piece as Buffer);
	return hash.digest("hex");
}

/** Fetches the voices (about 115 MB) and what runs them (about 250 MB), each checked; `tell` hears the share done. */
export async function installKokoro(tell: (share: number) => void, running: (run: Run) => void): Promise<void> {
	const uv = await locate("uv");
	if (uv === undefined) throw new Error("uv is not installed");
	await mkdir(HOME, { recursive: true });
	const all = FILES.reduce((sum, { size }) => sum + size, 0);
	let done = 0;
	const fetching = new AbortController();
	const { signal } = fetching;
	running({ done: Promise.resolve({ stdout: "", stderr: "" }), stop: () => fetching.abort(new Error("stopped")) });
	for (const { name, size, sum } of FILES) {
		const to = join(HOME, name);
		if ((await there(to)) && (await sumOf(to)) === sum) {
			done += size;
			continue;
		}
		const answer = await fetch(FROM + name, { signal });
		if (!answer.ok || answer.body === null) throw new Error(`the voices could not be fetched (${answer.status})`);
		const half = await open(`${to}.half`, "w");
		try {
			for await (const piece of answer.body) {
				await half.write(piece as Uint8Array);
				done += (piece as Uint8Array).length;
				if (done > all * 1.05) throw new Error("the voices are not what was expected");
				tell((done / all) * 0.5);
			}
		} finally {
			await half.close();
		}
		if ((await sumOf(`${to}.half`)) !== sum) {
			await rm(`${to}.half`, { force: true });
			throw new Error("the voices are not what was expected");
		}
		await rename(`${to}.half`, to);
	}
	const step = async (args: string[], share: number) => {
		const going = run(uv, args, { timeoutMs: 20 * 60_000 });
		running(going);
		await going.done;
		tell(share);
	};
	await step(["venv", "--python", "3.12", "--allow-existing", join(HOME, "env")], 0.55);
	await step(["pip", "install", "--python", python, ...PACKAGES], 0.9);
	// The first use downloads the reading dictionary (23 MB): do it now instead of during a show.
	await writeFile(join(HOME, "ready"), new Date().toISOString());
	try {
		await kokoro("こんにちは", "jf_alpha", 1);
	} catch (error) {
		await rm(join(HOME, "ready"), { force: true });
		throw error;
	}
}

type Mouth = {
	child: ChildProcess;
	ready: Promise<void>;
	waiting: Map<number, { resolve: (wav: string) => void; reject: (error: Error) => void }>;
};
const KEY = Symbol.for("hotmilk.dj.mouth");
const kept = globalThis as unknown as Record<symbol, Mouth | undefined>;
kept[KEY]?.child.kill("SIGKILL");
kept[KEY] = undefined;
let ids = 0;
let idle: NodeJS.Timeout | undefined;

function mouth(): Mouth {
	const had = kept[KEY];
	if (had !== undefined) return had;
	// The script may be newer than the one written when the voices were installed.
	writeFileSync(join(HOME, "speak.py"), SCRIPT);
	const child = spawn(python, [join(HOME, "speak.py"), ...FILES.map(({ name }) => join(HOME, name))], {
		env: programEnv(),
		cwd: HOME,
		stdio: ["pipe", "pipe", "ignore"],
	});
	const waiting: Mouth["waiting"] = new Map();
	// Words written to a program that has just ended: its end is told to whoever waits, below.
	child.stdin?.on("error", () => {});
	const end = () => child.kill("SIGKILL");
	process.once("exit", end);
	const ready = new Promise<void>((resolve, reject) => {
		const gone = () => {
			process.off("exit", end);
			if (kept[KEY]?.child === child) kept[KEY] = undefined;
			for (const { reject: fail } of waiting.values()) fail(new Error("the voice stopped"));
			reject(new Error("the voice did not start"));
		};
		child.once("error", gone);
		child.once("exit", gone);
		createInterface({ input: child.stdout as NodeJS.ReadableStream }).on("line", (line) => {
			let message: { ready?: boolean; id?: number; wav?: string; error?: string };
			try {
				message = JSON.parse(line);
			} catch {
				return;
			}
			if (message.ready) return resolve();
			const one = waiting.get(message.id ?? -1);
			waiting.delete(message.id ?? -1);
			if (message.wav !== undefined) one?.resolve(message.wav);
			else one?.reject(new Error(message.error ?? "the voice failed"));
		});
	});
	ready.catch(() => {});
	kept[KEY] = { child, ready, waiting };
	return kept[KEY];
}

/** Ends the program that speaks; it starts anew with the next words. */
export function quietKokoro(): void {
	clearTimeout(idle);
	kept[KEY]?.child.kill();
}

/** Loading the voices takes seconds; the first time fetches a dictionary as well. */
const READY_WITHIN = 5 * 60_000;
/** Waits until a program says it is ready. One that hangs before it does is ended, or everything after it would wait too. */
export async function untilReady(child: ChildProcess, ready: Promise<void>, ms = READY_WITHIN): Promise<void> {
	const slow = setTimeout(() => child.kill("SIGKILL"), ms);
	try {
		await ready;
	} finally {
		clearTimeout(slow);
	}
}

/** The longest text it is given takes it seconds: one that takes this long hangs. */
const ANSWER_WITHIN = 90_000;
/** `text` in Kokoro's voice, as a WAV file in base64. */
export async function kokoro(text: string, voice: string, speed: number, within = ANSWER_WITHIN): Promise<string> {
	const speaker = mouth();
	await untilReady(speaker.child, speaker.ready);
	const id = ++ids;
	clearTimeout(idle);
	// Stops after ten idle minutes to free about 300 MB of memory.
	idle = setTimeout(() => speaker.child.kill(), 600_000);
	idle.unref();
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => {
			speaker.waiting.delete(id);
			reject(new Error("the voice took too long"));
			// It answers one after the other: behind words it hangs on, all later ones would wait as long. The next start anew.
			if (kept[KEY] === speaker) kept[KEY] = undefined;
			speaker.child.kill("SIGKILL");
		}, within);
		speaker.waiting.set(id, {
			resolve: (wav) => {
				clearTimeout(timer);
				resolve(wav);
			},
			reject: (error) => {
				clearTimeout(timer);
				reject(error);
			},
		});
		speaker.child.stdin?.write(`${JSON.stringify({ id, text, voice, speed })}\n`);
	});
}

/* ---- VOICEVOX and what speaks its language: only what answers on this Mac itself ---- */
const APPS = [
	{ port: 50021, name: "VOICEVOX" },
	{ port: 10101, name: "AivisSpeech" },
] as const;
const local = (port: number, path: string, init: RequestInit = {}, ms = 60_000) =>
	fetch(`http://127.0.0.1:${port}${path}`, { ...init, signal: AbortSignal.timeout(ms) });
export async function voicevoxVoices(): Promise<{ id: string; name: string; lang: string }[]> {
	const lists = await Promise.all(
		APPS.map(async ({ port, name }) => {
			try {
				const rows = (await (await local(port, "/speakers", {}, 1_200)).json()) as {
					name: string;
					styles: { id: number; name: string }[];
				}[];
				return rows.slice(0, 80).flatMap((row) =>
					row.styles.slice(0, 12).map((style) => ({
						id: `vv:${port}:${Number(style.id)}`,
						name: `${name}: ${plainText(row.name)}（${plainText(style.name)}）`.slice(0, 80),
						lang: "ja-JP",
					})),
				);
			} catch {
				return [];
			}
		}),
	);
	return lists.flat();
}
export async function speakWithVoicevox(id: string, text: string, speed: number): Promise<string> {
	const [, port = "", style = ""] = /^vv:(\d+):(\d+)$/.exec(id) ?? [];
	if (!APPS.some((app) => String(app.port) === port)) throw new Error("no such voice");
	const query = await local(Number(port), `/audio_query?speaker=${style}&text=${encodeURIComponent(text)}`, {
		method: "POST",
	});
	if (!query.ok) throw new Error("the voice app refused");
	const how = {
		...((await query.json()) as object),
		speedScale: speed,
		intonationScale: 1.35,
		outputSamplingRate: 44100,
	};
	const sound = await local(Number(port), `/synthesis?speaker=${style}`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(how),
	});
	if (!sound.ok) throw new Error("the voice app refused");
	return Buffer.from(await sound.arrayBuffer()).toString("base64");
}
