// Microphone input. The view around the frame captures it and passes the samples in.

// `name`: the input that is open, as the Mac calls it, "" when it doesn't say.
const microphone = { on: false, name: "", rate: 48000, users: new Set(), settled: Promise.resolve() };

pi.onMic?.((data, rate) => {
	microphone.rate = rate;
	for (const listener of microphone.users) listener(data, rate);
});

/**
 * Opens or closes the input as its listeners need it by then. One request at a time, each after the answer to the one
 * before: a microphone told to close while it was still opening would stay open.
 */
function settleMic() {
	const settle = async () => {
		const wanted = microphone.users.size > 0;
		if (wanted === microphone.on) return;
		if (!wanted) {
			microphone.on = false;
			await pi.mic(false);
			return;
		}
		const { device = "", channel = "all" } = project.mic || {};
		const heard = await pi.mic(true, { device, input: channel === "all" ? wholeInput(device) : channel });
		microphone.on = true;
		microphone.name = heard?.device ?? "";
		if (device && heard?.device && !heard.device.startsWith(device))
			showToast(`「${device}」が見つからないので、${heard.device} で録ります。`, true);
	};
	microphone.settled = microphone.settled.then(settle, settle);
	return microphone.settled;
}

/** All channels of an input but those that carry the computer's own sound: a voice must not be recorded with the song. */
function wholeInput(name) {
	const { devices = [], input } = gearLine.now ?? {};
	const device = devices.find((one) => (name ? one.name === name && one.ins : one.id === input));
	const { loopback = [] } = device ? socketsOf(device) : {};
	return loopback.length
		? Array.from({ length: device.ins }, (_, i) => i).filter((i) => !loopback.includes(i))
		: "all";
}

async function openMic(listener) {
	if (!pi.mic) throw new Error("マイクは、Pi のプラグイン版だけで使えます");
	microphone.users.add(listener);
	try {
		await settleMic();
	} catch (error) {
		microphone.users.delete(listener);
		throw new Error(
			/denied|NotAllowed/i.test(error.message)
				? `マイクが許可されていません。Mac の「システム設定」→「プライバシーとセキュリティ」→「マイク」で ${LISTENING_APP} をオンにしてください`
				: /no microphone here/.test(error.message)
					? "この画面ではマイクを使えません。"
					: error.message,
		);
	}
}

function closeMic(listener) {
	if (microphone.users.delete(listener)) settleMic().catch(() => {});
}

async function startPitchWatch(sec) {
	const got = [];
	let received = 0;
	return new Promise((ok, no) => {
		const collect = (samples, rate) => {
			got.push(samples);
			received += samples.length;
			if (received >= sec * rate) {
				closeMic(collect);
				const x = new Float32Array(received);
				let position = 0;
				for (const piece of got) {
					x.set(piece, position);
					position += piece.length;
				}
				ok({ data: x, rate: rate });
			}
		};
		openMic(collect).catch(no);
	});
}
