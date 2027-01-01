// Renders the DAW's mix to a deck or a WAV download.

async function mixToDeck(deck) {
	if (!clips().length) {
		showToast("まだクリップがありません。", true);
		return;
	}
	showToast("ミックスを書き出しています…");
	try {
		const buffer = await mixdown();
		const number =
			1 + Math.max(0, ...localSongs.map((song) => +/^(?:ミックス|Mix) (\d+)$/.exec(song.name)?.[1] || 0));
		const song = { id: "mix" + createId(), name: "ミックス " + number, buffer: buffer, bpm: projectBpm() };
		localSongs.unshift(song);
		if (pi.files) {
			const wav = encodeWav(buffer);
			const key = `ミックス ${number}.wav|${wav.size}`;
			// A mix of the same length under the same number may have been here before: nothing of that one is this one's.
			commit(
				{
					...Object.fromEntries(["cue:", "stat:", "loud:", "tag:"].map((kind) => [kind + key, null])),
					["fix:" + key]: { bpm: projectBpm(), off: 0, grid: 4, sure: true },
				},
				false,
			);
			forgetLoudness(key);
			keepAnalysis(key, { bpm: projectBpm(), off: 0, sure: true, dur: Math.round(buffer.duration) });
			pi.files.put({ id: song.id, name: `ミックス ${number}.wav`, type: "audio/wav", use: "library" }, wav).then(
				() => {
					song.kept = true;
					renderSongList();
				},
				() => showToast("ミックスをこの端末に保存できませんでした。", true),
			);
		}
		renderSongList();
		renderSongSelect();
		await loadDeck(deck, song);
	} catch (error) {
		showToast("ミックスを書き出せませんでした。" + error.message, true);
	}
}

function encodeWav(buffer, bits = 16) {
	const length = buffer.length;
	const left = buffer.getChannelData(0);
	const right = buffer.getChannelData(buffer.numberOfChannels - 1);
	const bytesPerSample = bits === 24 ? 3 : 2;
	const frameBytes = bytesPerSample * 2;
	const dataBytes = length * frameBytes;
	const bytes = new Uint8Array(44 + dataBytes);
	const view = new DataView(bytes.buffer);
	const writeText = (offset, text) => [...text].forEach((char, i) => view.setUint8(offset + i, char.charCodeAt(0)));
	writeText(0, "RIFF");
	view.setUint32(4, 36 + dataBytes, true);
	writeText(8, "WAVEfmt ");
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true);
	view.setUint16(22, 2, true);
	view.setUint32(24, buffer.sampleRate, true);
	view.setUint32(28, buffer.sampleRate * frameBytes, true);
	view.setUint16(32, frameBytes, true);
	view.setUint16(34, bits === 24 ? 24 : 16, true);
	writeText(36, "data");
	view.setUint32(40, dataBytes, true);
	if (bits === 24) {
		for (let i = 0; i < length; i++) {
			const at = 44 + i * 6;
			const l = Math.round(clamp(left[i], -1, 1) * 8388607);
			const r = Math.round(clamp(right[i], -1, 1) * 8388607);
			bytes[at] = l & 255;
			bytes[at + 1] = (l >> 8) & 255;
			bytes[at + 2] = (l >> 16) & 255;
			bytes[at + 3] = r & 255;
			bytes[at + 4] = (r >> 8) & 255;
			bytes[at + 5] = (r >> 16) & 255;
		}
	} else {
		for (let i = 0; i < length; i++) {
			view.setInt16(44 + i * 4, clamp(left[i], -1, 1) * 32767, true);
			view.setInt16(46 + i * 4, clamp(right[i], -1, 1) * 32767, true);
		}
	}
	return new Blob([bytes], { type: "audio/wav" });
}

const timestamp = () => {
	const date = new Date();
	const twoDigits = (number) => String(number).padStart(2, "0");
	return `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())} ${twoDigits(date.getHours())}${twoDigits(date.getMinutes())}`;
};

$("dWav").onclick = async () => {
	if (!clips().length) {
		showToast("まだクリップがありません。", true);
		return;
	}
	$("dWav").disabled = true;
	showToast("WAV を書き出しています…");
	try {
		await pi.save(`${songFileName()}.wav`, encodeWav(await mixdown({ tail: 3 })));
		showToast("WAV をダウンロードしました。");
	} catch (error) {
		showToast("WAV を書き出せませんでした。" + error.message, true);
	}
	$("dWav").disabled = false;
};
