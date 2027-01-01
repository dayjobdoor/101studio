// Captures the microphone or an audio interface's input for the frame, which may not do so itself. Voice processing (echo
// and noise reduction) is off, as it would damage a singing voice.
import type { MicrophoneFrom } from "./bridge.ts";

export type Microphone = {
	/** The device that is heard, by its name, and how many channels the browser gives of it. */
	readonly device: string;
	readonly channels: number;
	close(): void;
};

const PLAIN = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };

/** The stream of the device called `name`; the Mac's own choice when there is none of that name. */
async function streamOf(name: string): Promise<MediaStream> {
	const media = navigator.mediaDevices;
	const usual = await media.getUserMedia({ audio: { ...PLAIN, channelCount: { ideal: 32 } } });
	if (name === "" || usual.getAudioTracks()[0]?.label === name) return usual;
	// Names are told only after the microphone was allowed.
	const wanted = (await media.enumerateDevices()).find(
		({ kind, label }) => kind === "audioinput" && (label === name || label.startsWith(`${name} (`)),
	);
	if (wanted === undefined) return usual;
	for (const track of usual.getTracks()) track.stop();
	return media.getUserMedia({
		audio: { ...PLAIN, channelCount: { ideal: 32 }, deviceId: { exact: wanted.deviceId } },
	});
}

/**
 * The wanted ones of an input's channels as one voice. Two stay as loud as one, as a stereo microphone has the voice in both;
 * more do not make it quieter: of an interface with eighteen inputs, one or two have a microphone.
 */
export function oneVoice(
	channels: readonly Float32Array[],
	wanted: MicrophoneFrom["channel"],
): Float32Array<ArrayBuffer> {
	const chosen =
		wanted === "all"
			? channels
			: channels.filter((_, i) => (typeof wanted === "number" ? i === wanted : wanted.includes(i)));
	const some = chosen.length > 0 ? chosen : channels.slice(0, 1);
	const voice = new Float32Array(some[0]?.length ?? 0);
	const share = 1 / Math.min(2, some.length);
	for (const one of some) for (let i = 0; i < voice.length; i++) voice[i] = (voice[i] ?? 0) + (one[i] ?? 0) * share;
	return voice;
}

/** Opens the input and hands each stretch of its sound to `heard`, until closed. Rejects when it isn't allowed. */
export async function openMicrophone(
	{ device, channel }: MicrophoneFrom,
	heard: (data: Float32Array, rate: number) => void,
): Promise<Microphone> {
	if (navigator.mediaDevices === undefined) throw new Error("no microphone here");
	const stream = await streamOf(device);
	const context = new AudioContext();
	const source = context.createMediaStreamSource(stream);
	const track = stream.getAudioTracks()[0];
	const channels = Math.max(1, track?.getSettings().channelCount ?? source.channelCount);
	// The page's content policy blocks worklet modules, so this uses a ScriptProcessor.
	const tap = context.createScriptProcessor(2048, Math.min(32, channels), 1);
	tap.onaudioprocess = ({ inputBuffer }) => {
		const all = Array.from({ length: inputBuffer.numberOfChannels }, (_, i) => inputBuffer.getChannelData(i));
		heard(oneVoice(all, channel), context.sampleRate);
	};
	source.connect(tap);
	tap.connect(context.destination); // it plays nothing: its output is left silent
	await context.resume();
	return {
		device: track?.label ?? "",
		channels,
		close() {
			tap.onaudioprocess = null;
			source.disconnect();
			tap.disconnect();
			for (const each of stream.getTracks()) each.stop();
			void context.close();
		},
	};
}

/**
 * One microphone at a time for the frame. Opening takes a while (the person may be asked first), so a request to close
 * or to open another may come before it ends: what was asked last decides, and whatever opens too late is closed again.
 */
export function microphoneSwitch(open: typeof openMicrophone = openMicrophone) {
	let current: Microphone | undefined;
	let asked = 0;
	const close = () => {
		asked++;
		current?.close();
		current = undefined;
	};
	return {
		/** Closes what is open and opens `from`; `undefined` when another request came before it was open. */
		async open(
			from: MicrophoneFrom,
			heard: (data: Float32Array, rate: number) => void,
		): Promise<Microphone | undefined> {
			close();
			const mine = asked;
			const opened = await open(from, heard);
			if (mine !== asked) {
				opened.close();
				return undefined;
			}
			current = opened;
			return opened;
		},
		close,
	};
}
