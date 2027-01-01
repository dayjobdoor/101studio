// Renders one mixed file from many songs. The tempo glides through each transition and the bass is swapped in its middle.
// Songs are rendered and handed over one at a time, so memory use does not grow with the mix's length.

let activeMix = null;
const MIX_SAMPLE_RATE = 44100;

async function makeMix(
	songs,
	{ beats = 32, cut = "full", mc: withMc = false, format = "mp3", name = "ミックス" } = {},
	tell = () => {},
) {
	if (!pi.desk) throw new Error("Pi のプラグイン版だけで使えます");
	if (activeMix) throw new Error("前のミックスを作っています");
	if (songs.length < 1) throw new Error("曲がありません");
	const job = (activeMix = { stop: false });
	const id = "set" + createId();
	const marks = [];
	let sent = 0;
	let pend = [new Float32Array(0), new Float32Array(0)];
	let base = 0;
	const check = () => {
		if (job.stop) throw new Error("止めました");
	};
	const flush = async (upto) => {
		const length = clamp(Math.round(upto) - base, 0, pend[0].length);
		if (!length) return;
		const pcm = new Int16Array(length * 2);
		for (let i = 0; i < length; i++)
			for (const side of [0, 1]) pcm[i * 2 + side] = clamp(pend[side][i] * 0.7, -1, 1) * 32767;
		pend = pend.map((x) => x.slice(length));
		base += length;
		for (let a = 0; a < pcm.byteLength; a += 8e6) {
			check();
			const piece = new Blob([pcm.buffer.slice(a, Math.min(pcm.byteLength, a + 8e6))]);
			await pi.deskTake(id, piece, sent);
			sent += piece.size;
		}
	};
	const add = (chs, at) => {
		const offset = Math.round(at) - base;
		const need = offset + chs[0].length;
		if (need > pend[0].length)
			pend = pend.map((x) => {
				const y = new Float32Array(need);
				y.set(x);
				return y;
			});
		for (const side of [0, 1]) {
			const x = chs[side] ?? chs[0];
			const y = pend[side];
			for (let i = Math.max(0, -offset); i < x.length; i++) y[offset + i] += x[i];
		}
	};
	// How long the first `beat` beats take while the tempo glides from one to the other over `glideBeats`.
	const glideSeconds = (fromBpm, toBpm, glideBeats, beat) =>
		Math.abs(toBpm - fromBpm) < 1e-3
			? (beat * 60) / fromBpm
			: ((60 * glideBeats) / (toBpm - fromBpm)) * Math.log(1 + ((toBpm - fromBpm) * beat) / (glideBeats * fromBpm));
	/** A song with the stretch of it that is played: from the start of a bar to the end of one. */
	const partOf = async (song) => {
		// One song that can't be read ends the whole mix: the person has to know which it was.
		const grid = await prepareSong(song).catch((error) => {
			throw new Error(`「${song.name}」を読み込めませんでした。` + (error?.message ?? ""));
		});
		const gridBeats = beatTimes(grid);
		const unit = grid.grid === 4 ? 4 : 1;
		const firstDown = firstBarBeat(grid, gridBeats);
		let firstBeat = 0;
		while (firstBeat < gridBeats.length - 1 && gridBeats[firstBeat] < (grid.head || 0) - 0.05) firstBeat++;
		if (unit === 4) while (mod(firstBeat - firstDown, 4) && firstBeat < gridBeats.length - 1) firstBeat++;
		let lastBeat = gridBeats.length - 1;
		while (lastBeat > firstBeat + 8 && gridBeats[lastBeat] > (grid.tail || grid.buffer.duration) - 0.02) lastBeat--;
		if (cut === "short") lastBeat = Math.min(lastBeat, firstBeat + Math.round((150 * grid.bpm) / 60 / 16) * 16);
		lastBeat -= (lastBeat - firstBeat) % unit;
		return { grid, gridBeats, firstBeat, lastBeat };
	};
	try {
		const info = [];
		let prev = null;
		for (const song of songs) {
			// A song's tempo is counted already, or was set by hand: counted again, a join would run at half or twice the speed.
			const bpm = song.bpm || songFacts(song).bpm || 100;
			let multiple = 1;
			if (prev)
				multiple = [0.5, 1, 2].sort(
					(x, y) => Math.abs(Math.log2((bpm * x) / prev)) - Math.abs(Math.log2((bpm * y) / prev)),
				)[0];
			const mixBpm = bpm * multiple;
			info.push({ t: song, k: multiple, T: mixBpm, near: prev ? Math.abs(mixBpm / prev - 1) <= 0.14 : false });
			prev = mixBpm;
		}
		/** How many beats of the mix song `i` and the next can share: a short song needs some of its beats for itself. */
		const joinBeats = (i, ...both) => {
			const room = both.map(({ firstBeat, lastBeat }, k) => {
				const { k: multiple, near } = info[i + k];
				const wanted = ((near ? beats : 0) + (info[i + k + 1]?.near ? beats : 0)) / multiple;
				const length = lastBeat - firstBeat;
				const own = length < wanted + 16 ? Math.max(4, Math.floor((length - 8) / 2 / 4) * 4) : Infinity;
				return own * multiple;
			});
			return Math.min(beats, ...room);
		};
		let next = null;
		let lout = 0;
		let start = 0;
		for (let i = 0; i < songs.length; i++) {
			check();
			const { t: song, k: multiple } = info[i];
			tell(`${i + 1} / ${songs.length} 曲目「${song.name.slice(0, 30)}」`, (i / songs.length) * 0.9);
			const part = next ?? (await partOf(song));
			// The next song says how long the join can be: both glide through the same beats.
			next = songs[i + 1] ? await partOf(songs[i + 1]) : null;
			const { grid, gridBeats, firstBeat, lastBeat } = part;
			const buffer = grid.buffer;
			const sampleRate = buffer.sampleRate;
			const mixBpm = grid.bpm * multiple;
			info[i].T = mixBpm;
			const lin = lout;
			lout = next && info[i + 1].near ? joinBeats(i, part, next) : 0;
			const nextT =
				i < songs.length - 1 ? (songs[i + 1].bpm || songFacts(songs[i + 1]).bpm || 100) * info[i + 1].k : mixBpm;
			const prevT = i ? info[i - 1].T : mixBpm;
			if (info[i + 1]) info[i + 1].plan = nextT;
			const beatCount = (lastBeat - firstBeat) * multiple;
			const secondsAtBeat = (beat) => {
				const glidingIn = lin ? glideSeconds(prevT, info[i].plan ?? mixBpm, lin, Math.min(beat, lin)) : 0;
				const mid = (Math.max(0, Math.min(beat, beatCount - lout) - lin) * 60) / mixBpm;
				const gliding = beat > beatCount - lout ? glideSeconds(mixBpm, nextT, lout, beat - (beatCount - lout)) : 0;
				return glidingIn + mid + gliding;
			};
			const inT = [];
			const outT = [];
			for (let q = firstBeat; q <= lastBeat; q++) {
				inT.push(gridBeats[q] - gridBeats[firstBeat]);
				outT.push(secondsAtBeat((q - firstBeat) * multiple));
			}
			const firstSample = Math.round(gridBeats[firstBeat] * sampleRate);
			const lastSample = Math.min(buffer.length, Math.round(gridBeats[lastBeat] * sampleRate));
			const raw = [0, Math.min(1, buffer.numberOfChannels - 1)].map((c) =>
				buffer.getChannelData(c).slice(firstSample, lastSample),
			);
			let chs = (await runInWorker({ kind: "warp", chs: raw, sr: sampleRate, inT, outT })).chs;
			check();
			if (sampleRate !== MIX_SAMPLE_RATE)
				chs = chs.map((x) => {
					const length = Math.round((x.length * MIX_SAMPLE_RATE) / sampleRate);
					const y = new Float32Array(length);
					const ratio = sampleRate / MIX_SAMPLE_RATE;
					for (let j = 0; j < length; j++) {
						const position = j * ratio;
						const whole = position | 0;
						y[j] = (x[whole] || 0) * (1 - position + whole) + (x[whole + 1] || 0) * (position - whole);
					}
					return y;
				});
			const length = chs[0].length;
			const tin = lin ? secondsAtBeat(lin) * MIX_SAMPLE_RATE : 0;
			const tout = lout ? (secondsAtBeat(beatCount) - secondsAtBeat(beatCount - lout)) * MIX_SAMPLE_RATE : 0;
			const gain = songGain(song, grid.gain, buffer.numberOfChannels) * 0.86;
			const beat = (60 / mixBpm) * MIX_SAMPLE_RATE;
			const lowFactor = 1 - Math.exp((-2 * Math.PI * 170) / MIX_SAMPLE_RATE);
			for (const x of chs) {
				let lowStage = 0;
				let lowPassed = 0;
				for (let j = 0; j < length; j++) {
					let value = x[j];
					let amplitude = 1;
					let cutLow = 0;
					if (j < tin) {
						const share = j / tin;
						amplitude = Math.sin((Math.min(1, share * 1.15) * Math.PI) / 2);
						cutLow = 1 - clamp((j - tin / 2) / beat + 0.5, 0, 1);
					}
					if (j > length - tout) {
						const share = (j - length + tout) / tout;
						amplitude *= Math.cos((clamp(share * 1.15 - 0.15, 0, 1) * Math.PI) / 2);
						cutLow = Math.max(cutLow, clamp((j - (length - tout / 2)) / beat + 0.5, 0, 1));
					}
					lowStage += lowFactor * (value - lowStage);
					lowPassed += lowFactor * (lowStage - lowPassed);
					if (cutLow) value -= lowPassed * cutLow;
					x[j] = value * amplitude * gain;
				}
				const fadeLength = Math.min(length, Math.round(MIX_SAMPLE_RATE * 0.012));
				if (!lin) for (let j = 0; j < fadeLength; j++) x[j] *= j / fadeLength;
				if (!lout) {
					const fadeLength = Math.min(length, Math.round(i === songs.length - 1 ? MIX_SAMPLE_RATE * 4 : beat * 2));
					for (let j = 0; j < fadeLength; j++) x[length - 1 - j] *= j / fadeLength;
				}
			}
			if (i) start -= tin;
			marks.push({
				at: +((start + tin * 0.5) / MIX_SAMPLE_RATE).toFixed(2),
				title: song.name.slice(0, 390),
				artist: (song.artist || "").slice(0, 390),
			});
			add(chs, start);
			// Tempos too far apart to overlap: the old song leaves with an echo.
			if (!lout && i < songs.length - 1) {
				const echoLength = Math.round(beat * 2);
				const echoDelay = Math.round(beat * 0.75);
				for (let r = 1; r < 6; r++)
					add(
						chs.map((x) => {
							const y = new Float32Array(echoLength);
							for (let j = 0; j < echoLength; j++)
								y[j] =
									(x[(length - echoLength - beat * 2 + j) | 0] || 0) *
									0.5 ** r *
									Math.sin((Math.PI * j) / echoLength);
							return y;
						}),
						start + length - echoLength * 0.5 + echoDelay * r,
					);
			}
			if (withMc)
				try {
					const words = introFor(song, songs[i + 1], songs[i - 1]);
					mcState.count++;
					const buffer = await synthesizeMc(words, mixBpm);
					const x = buffer.getChannelData(0);
					const ratio = buffer.sampleRate / MIX_SAMPLE_RATE;
					const length = Math.floor(x.length / ratio);
					const at = Math.round(start + tin + (i ? beat * 4 : 0));
					const y = Float32Array.from({ length: length }, (_, j) => {
						const position = j * ratio;
						const whole = position | 0;
						return (
							((x[whole] || 0) * (1 - position + whole) + (x[whole + 1] || 0) * (position - whole)) *
							mcSettings().vol *
							0.95
						);
					});
					const low = 10 ** (mcSettings().duck / 20);
					const offset = at - base;
					const edge = Math.round(MIX_SAMPLE_RATE * 0.2);
					for (const channel of pend)
						for (let j = -edge; j < length + edge * 2; j++) {
							const index = offset + j;
							if (index < 0 || index >= channel.length) continue;
							const share = j < 0 ? 1 + j / edge : j < length ? 1 : Math.max(0, 1 - (j - length) / (edge * 2));
							channel[index] *= 1 - (1 - low) * share;
						}
					add([y, y], at);
				} catch (error) {
					if (i === 0) showToast("MC の声は入れられませんでした。" + explainMacError(error.message), true);
				}
			start += length;
			await flush(i < songs.length - 1 ? start - tout - MIX_SAMPLE_RATE * 0.5 : start + MIX_SAMPLE_RATE * 2);
		}
		await flush(1e12);
		tell("Mac で仕上げています…", 0.92);
		macState.mine = await callMac("mixWrite", {
			id,
			name: name.slice(0, 300),
			format,
			rate: MIX_SAMPLE_RATE,
			artist: mcSettings().name.slice(0, 200),
			chapters: marks,
		});
		return { ...(await macJobDone(macState.mine, check)), marks };
	} finally {
		activeMix = null;
	}
}
