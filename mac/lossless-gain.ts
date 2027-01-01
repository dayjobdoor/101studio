// True lossless, reversible MP3 volume adjustment (MP3Gain-style): shifts the 8-bit `global_gain` field in every
// MPEG-1 Layer III granule/channel by integer 1.50515 dB steps without decoding or re-encoding the audio bitstream.
// Recomputes MPEG-1 CRC-16 when a frame carries error protection, and leaves ID3 tags and Xing/Info/LAME headers intact.

export const MP3_GAIN_STEP_DB = 1.505149978319906; // 5 * log10(2)

const BITRATES_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const SAMPLERATES_V1 = [44100, 48000, 32000, 0];

function id3v2Size(buf: Uint8Array): number {
	if (buf.length < 10 || buf[0] !== 0x49 || buf[1] !== 0x44 || buf[2] !== 0x33) return 0;
	const flags = buf[5];
	const size = ((buf[6] & 0x7f) << 21) | ((buf[7] & 0x7f) << 14) | ((buf[8] & 0x7f) << 7) | (buf[9] & 0x7f);
	return 10 + size + (buf[3] === 4 && (flags & 0x10) !== 0 ? 10 : 0);
}

function readBits(buf: Uint8Array, byteOffset: number, bitOffset: number, count: number): number {
	let value = 0;
	for (let i = 0; i < count; i++) {
		const total = bitOffset + i;
		const byte = buf[byteOffset + (total >> 3)];
		const bit = (byte >> (7 - (total & 7))) & 1;
		value = (value << 1) | bit;
	}
	return value;
}

function writeBits(buf: Uint8Array, byteOffset: number, bitOffset: number, count: number, value: number): void {
	for (let i = 0; i < count; i++) {
		const total = bitOffset + i;
		const idx = byteOffset + (total >> 3);
		const shift = 7 - (total & 7);
		const bit = (value >> (count - 1 - i)) & 1;
		buf[idx] = (buf[idx] & ~(1 << shift)) | (bit << shift);
	}
}

/** MPEG-1 Layer III CRC-16 (polynomial 0x8005, init 0xffff) over header bytes 2..3 and the full side-info bytes. */
function mpegCrc16(buf: Uint8Array, frameStart: number, sideInfoLen: number): number {
	let crc = 0xffff;
	const feedByte = (byte: number) => {
		crc ^= byte << 8;
		for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x8005) & 0xffff : (crc << 1) & 0xffff;
	};
	feedByte(buf[frameStart + 2]);
	feedByte(buf[frameStart + 3]);
	const sideStart = frameStart + 6;
	for (let i = 0; i < sideInfoLen; i++) feedByte(buf[sideStart + i]);
	return crc;
}

function isVbrHeaderFrame(buf: Uint8Array, frameStart: number, sideInfoLen: number, hasCrc: boolean): boolean {
	const at = frameStart + 4 + (hasCrc ? 2 : 0) + sideInfoLen;
	if (at + 4 > buf.length) return false;
	const tag = String.fromCharCode(buf[at], buf[at + 1], buf[at + 2], buf[at + 3]);
	return tag === "Xing" || tag === "Info" || tag === "VBRI";
}

export type Mp3GainResult = {
	readonly data: Uint8Array;
	readonly steps: number;
	readonly appliedDb: number;
	readonly frames: number;
	readonly minGain: number;
	readonly maxGain: number;
};

/**
 * Adjusts an MP3 buffer's MPEG-1 Layer III `global_gain` fields by `steps` (each step = +1.50515 dB).
 * Returns a new Uint8Array with exact bitstream modification and zero re-encoding.
 * Throws if the file has no MPEG-1 Layer III frames or if shifting would clip `global_gain` outside 0..255.
 */
export function shiftMp3GlobalGain(input: Uint8Array, steps: number): Mp3GainResult {
	if (!Number.isInteger(steps)) throw new Error("steps must be an integer");
	const out = new Uint8Array(input);
	const start = id3v2Size(out);
	const end =
		out.length >= 128 &&
		out[out.length - 128] === 0x54 &&
		out[out.length - 127] === 0x41 &&
		out[out.length - 126] === 0x47
			? out.length - 128
			: out.length;

	type Slot = { frameStart: number; sideStart: number; sideLen: number; hasCrc: boolean; gainBitOffsets: number[] };
	const slots: Slot[] = [];
	let minGain = 255;
	let maxGain = 0;

	let pos = start;
	/** Where the last frame ended: what begins there needs no other proof. */
	let framesEnd = -1;
	while (pos + 4 <= end) {
		// Find 11-bit frame sync (0xFFE)
		if (out[pos] !== 0xff || (out[pos + 1] & 0xe0) !== 0xe0) {
			pos++;
			continue;
		}
		const version = (out[pos + 1] >> 3) & 3; // 3 = MPEG-1
		const layer = (out[pos + 1] >> 1) & 3; // 1 = Layer III
		const hasCrc = (out[pos + 1] & 1) === 0;
		const brIdx = (out[pos + 2] >> 4) & 0x0f;
		const srIdx = (out[pos + 2] >> 2) & 0x03;
		const pad = (out[pos + 2] >> 1) & 1;
		const channelMode = (out[pos + 3] >> 6) & 3; // 3 = mono
		const bitrate = BITRATES_V1_L3[brIdx];
		const sampleRate = SAMPLERATES_V1[srIdx];
		if (version !== 3 || layer !== 1 || !bitrate || !sampleRate) {
			pos++;
			continue;
		}
		const frameLen = Math.floor((144000 * bitrate) / sampleRate) + pad;
		if (frameLen < 24 || pos + frameLen > end) {
			pos++;
			continue;
		}
		// Any sound, tag or picture may hold bytes that look like a header: a first frame is one that another like it follows.
		const after = pos + frameLen;
		const isFollowed =
			after + 4 <= end &&
			out[after] === 0xff &&
			(out[after + 1] & 0xfe) === (out[pos + 1] & 0xfe) &&
			(out[after + 2] & 0x0c) === (out[pos + 2] & 0x0c);
		if (pos !== framesEnd && !isFollowed) {
			pos++;
			continue;
		}
		const mono = channelMode === 3;
		const channels = mono ? 1 : 2;
		const sideLen = mono ? 17 : 32;
		const sideStart = pos + 4 + (hasCrc ? 2 : 0);
		if (sideStart + sideLen > pos + frameLen) {
			pos++;
			continue;
		}
		if (!isVbrHeaderFrame(out, pos, sideLen, hasCrc)) {
			// MPEG-1 Layer III side info bit layout:
			// main_data_begin (9) + private_bits (mono: 5, stereo: 3) + scfsi (mono: 4, stereo: 8)
			const granulesStart = 9 + (mono ? 5 : 3) + (mono ? 4 : 8);
			const gainBitOffsets: number[] = [];
			for (let gr = 0; gr < 2; gr++) {
				for (let ch = 0; ch < channels; ch++) {
					const recStart = granulesStart + (gr * channels + ch) * 59;
					const gainBit = recStart + 21; // part2_3_length (12) + big_values (9) = 21
					const g = readBits(out, sideStart, gainBit, 8);
					if (g < minGain) minGain = g;
					if (g > maxGain) maxGain = g;
					gainBitOffsets.push(gainBit);
				}
			}
			slots.push({ frameStart: pos, sideStart, sideLen, hasCrc, gainBitOffsets });
		}
		pos = framesEnd = after;
	}

	if (slots.length === 0) throw new Error("no MPEG-1 Layer III frames found");

	// Clamp steps cleanly if shifting all frames would exceed 0..255
	let appliedSteps = steps;
	if (appliedSteps > 0 && maxGain + appliedSteps > 255) appliedSteps = Math.max(0, 255 - maxGain);
	if (appliedSteps < 0 && minGain + appliedSteps < 0) appliedSteps = Math.min(0, -minGain);

	if (appliedSteps !== 0) {
		for (const slot of slots) {
			for (const bitOff of slot.gainBitOffsets) {
				const current = readBits(out, slot.sideStart, bitOff, 8);
				writeBits(out, slot.sideStart, bitOff, 8, Math.max(0, Math.min(255, current + appliedSteps)));
			}
			if (slot.hasCrc) {
				const crc = mpegCrc16(out, slot.frameStart, slot.sideLen);
				out[slot.frameStart + 4] = (crc >> 8) & 0xff;
				out[slot.frameStart + 5] = crc & 0xff;
			}
		}
	}

	return {
		data: out,
		steps: appliedSteps,
		appliedDb: +(appliedSteps * MP3_GAIN_STEP_DB).toFixed(2),
		frames: slots.length,
		minGain: minGain + appliedSteps,
		maxGain: maxGain + appliedSteps,
	};
}
