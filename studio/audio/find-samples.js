// Finds what is worth sampling in a song: its repeating drum, bass and chord patterns, loops, breaks and single hits.

// `beats`: the time of every beat. Steps are sixteenths. Riddims repeat, so each step is decided from all its repeats.
function findSamples(buffer, beats, cents = 0) {
	const samples = buffer.getChannelData(0);
	const sampleRate = buffer.sampleRate;
	const beatCount = beats.length - 1;
	const stepCount = beatCount * 4;
	const stepTime = (step) => {
		const i = Math.min(beatCount - 1, step >> 2);
		return beats[i] + ((beats[i + 1] - beats[i]) * (step - i * 4)) / 4;
	};
	const half = decimate(samples, 2);
	const halfRate = sampleRate / 2;
	const big = createFft(4096);
	const chr = [];
	const harm = new Float32Array(stepCount);
	const kicks = new Float32Array(stepCount);
	const snares = new Float32Array(stepCount);
	const hats = new Float32Array(stepCount);
	const lev = new Float32Array(stepCount);
	const small = createFft(512);
	const bandSum = (magnitudes, lowHz, highHz) => {
		let sum = 0;
		for (
			let k = Math.max(1, Math.round((lowHz / halfRate) * 512)),
				lastBin = Math.min(255, Math.round((highHz / halfRate) * 512));
			k <= lastBin;
			k++
		)
			sum += magnitudes[k] * magnitudes[k];
		return Math.sqrt(sum);
	};
	for (let step = 0; step < stepCount; step++) {
		const stepStart = stepTime(step) * halfRate;
		const bandsAt = (position) => {
			const magnitudes = small(half, Math.round(position));
			return [
				bandSum(magnitudes, 40, 130),
				bandSum(magnitudes, 180, 900),
				bandSum(magnitudes, 1500, 5200),
				bandSum(magnitudes, 7000, 10800),
			];
		};
		const pre = bandsAt(stepStart - 0.034 * halfRate);
		const up = [0, 0, 0, 0];
		for (const delay of [-0.008, 0.004, 0.016]) {
			const bandLevels = bandsAt(stepStart + delay * halfRate);
			for (let i = 0; i < 4; i++) up[i] = Math.max(up[i], bandLevels[i] - pre[i]);
		}
		const a40 = bandsAt(stepStart + 0.045 * halfRate);
		const a90 = bandsAt(stepStart + 0.1 * halfRate); // A snare's noise lasts longer than a kick's click; a kick decays below a held bass note.
		kicks[step] = up[0] * clamp(1.25 - a90[0] / (up[0] + pre[0] + 1e-6), 0.12, 1);
		snares[step] = Math.max(0, Math.min(up[2], (a40[2] - pre[2]) * 2.2));
		hats[step] = up[3];
		const magnitudes = big(half, Math.round(stepStart + 0.02 * halfRate));
		let tot = 1e-9;
		let peak = 0;
		const chroma = new Float32Array(12);
		for (let k = Math.round((150 / halfRate) * 4096); k < Math.round((2600 / halfRate) * 4096); k++) {
			const x = magnitudes[k];
			tot += x;
			if (x > magnitudes[k - 1] && x >= magnitudes[k + 1] && x > 1.6 * (magnitudes[k - 3] + magnitudes[k + 3])) {
				peak += magnitudes[k - 1] + x + magnitudes[k + 1];
				const peakOffset =
					(0.5 * (magnitudes[k - 1] - magnitudes[k + 1])) / (magnitudes[k - 1] - 2 * x + magnitudes[k + 1] || 1);
				const midi = Math.round(69 + 12 * Math.log2(((k + peakOffset) * halfRate) / 4096 / 440) - cents / 100);
				chroma[mod(midi, 12)] += Math.sqrt(x);
			}
		}
		harm[step] = peak / tot;
		chr.push(chroma);
		let energy = 0;
		let count = 0;
		for (
			let i = Math.round(stepTime(step) * sampleRate), end = Math.round(stepTime(step + 1) * sampleRate);
			i < end && i < samples.length;
			i += 4
		) {
			energy += samples[i] * samples[i];
			count++;
		}
		lev[step] = Math.sqrt(energy / (count || 1));
	}
	const quantile = (values, portion) => {
		const x = Array.from(values).sort((left, right) => left - right);
		return x[Math.min(x.length - 1, Math.floor(x.length * portion))] || 1e-9;
	};
	for (const a of [kicks, snares, hats]) {
		const ceiling = quantile(a, 0.93);
		for (let i = 0; i < a.length; i++) a[i] = clamp(a[i] / ceiling, 0, 1.4);
	}
	// The bass line: monophonic, tracked by the wave's own period (YIN) below 330 Hz.
	const factor = 8;
	const lowRate = sampleRate / factor;
	const low = decimate(samples, factor);
	const sub = new Float32Array(low.length);
	{
		let smoothed = 0;
		let bassOnly = 0;
		let rumble = 0;
		let rumbleLeft = 0;
		const lowPass = 1 - Math.exp((-2 * Math.PI * 420) / lowRate);
		const highPass = 1 - Math.exp((-2 * Math.PI * 62) / lowRate);
		for (let i = 0; i < low.length; i++) {
			smoothed += lowPass * (low[i] - smoothed);
			bassOnly += lowPass * (smoothed - bassOnly);
			sub[i] = bassOnly;
			rumble += highPass * (bassOnly - rumble);
			rumbleLeft += highPass * (bassOnly - rumble - rumbleLeft);
			low[i] = bassOnly - rumble - rumbleLeft;
		}
	} // Sub frequencies are removed: the kick lives there, and the bass can be tracked without them.
	const bass = new Int16Array(stepCount).fill(-1);
	const sure = new Float32Array(stepCount);
	const dfs = new Array(stepCount);
	const windowSize = Math.round(lowRate * 0.08);
	const Lmin = Math.floor(lowRate / 260);
	const Lmax = Math.ceil(lowRate / 36);
	const loud = quantile(lev, 0.8);
	const lagOfPitch = (difference) => {
		let best = -1;
		let bestValue = 1;
		for (let lag = Lmin; lag <= Lmax; lag++)
			if (
				difference[lag] < 0.2 &&
				difference[lag] <= difference[lag - 1] &&
				difference[lag] <= difference[lag + 1]
			) {
				best = lag;
				bestValue = difference[lag];
				break;
			}
		if (best < 0) {
			for (let lag = Lmin; lag <= Lmax; lag++)
				if (difference[lag] < bestValue) {
					bestValue = difference[lag];
					best = lag;
				}
			if (bestValue > 0.5) return null;
		}
		const left = difference[best - 1];
		const right = difference[best + 1];
		const peakOffset = clamp((0.5 * (left - right)) / (left - 2 * difference[best] + right || 1), -1, 1);
		return [Math.round(69 + 12 * Math.log2(lowRate / (best + peakOffset) / 440) - cents / 100), 1 - bestValue];
	};
	for (let step = 0; step < stepCount; step++) {
		const start = Math.round(
			(stepTime(step) + Math.min(0.06, (stepTime(step + 1) - stepTime(step)) * 0.35)) * lowRate,
		);
		if (start + windowSize + Lmax + 2 >= low.length) break;
		let energy = 0;
		for (let i = 0; i < windowSize; i++) energy += sub[start + i] ** 2;
		if (Math.sqrt(energy / windowSize) < loud * 0.1) continue;
		let run = 0;
		const difference = new Float32Array(Lmax + 2);
		for (let lag = 1; lag <= Lmax + 1; lag++) {
			let squares = 0;
			for (let i = 0; i < windowSize; i++) {
				const x = low[start + i] - low[start + i + lag];
				squares += x * x;
			}
			run += squares;
			difference[lag] = (squares * lag) / (run || 1);
		}
		dfs[step] = difference;
		const found = lagOfPitch(difference);
		if (found && found[1] > 0.55) {
			bass[step] = found[0];
			sure[step] = found[1];
		}
	}
	// The bar starts where bass and chords change most.
	const barScores = [0, 1, 2, 3].map((downbeat) => {
		let total = 0;
		let count = 0;
		for (let beat = downbeat + 4; beat + 1 < beatCount; beat += 4) {
			const x = beat * 4;
			let dot = 0;
			let energyA = 0;
			let energyB = 0;
			for (let i = 0; i < 12; i++) {
				let beforeBar = 0;
				let afterBar = 0;
				for (let k = 0; k < 4; k++) {
					beforeBar += chr[x - 1 - k]?.[i] || 0;
					afterBar += chr[x + k]?.[i] || 0;
				}
				dot += beforeBar * afterBar;
				energyA += beforeBar * beforeBar;
				energyB += afterBar * afterBar;
			}
			total += 1 - dot / Math.sqrt(energyA * energyB || 1);
			const current = bass[x];
			const before = bass[x - 1];
			if (current > 0 && before > 0 && current !== before) total += 0.12;
			count++;
		}
		return total / (count || 1);
	});
	const bar0 = Math.max(...barScores) - barScores[0] > 0.035 ? barScores.indexOf(Math.max(...barScores)) : 0;
	const nBar = Math.floor((beatCount - bar0) / 4);
	const firstStepOf = (bar) => bar0 * 4 + bar * 16;
	// Pattern length: the shortest one whose repeats agree as well as any longer one's.
	const feat = [];
	for (let bar = 0; bar < nBar; bar++) {
		const features = [];
		for (let step = firstStepOf(bar); step < firstStepOf(bar) + 16; step++) {
			features.push(kicks[step], snares[step], hats[step] * 0.6);
			for (let i = 0; i < 12; i++) features.push(bass[step] > 0 && mod(bass[step], 12) === i ? 1.1 : 0);
		}
		for (let half = 0; half < 2; half++)
			for (let i = 0; i < 12; i++) {
				let sum = 0;
				for (let k = 0; k < 8; k++) sum += chr[firstStepOf(bar) + half * 8 + k][i];
				features.push(sum * 0.35);
			}
		let norm = 0;
		for (const x of features) norm += x * x;
		norm = Math.sqrt(norm) || 1;
		feat.push(features.map((x) => x / norm));
	}
	const barLikeness = (barA, barB) => {
		let sum = 0;
		for (let i = 0; i < feat[barA].length; i++) sum += feat[barA][i] * feat[barB][i];
		return sum;
	};
	const agree = [1, 2, 4, 8].map((bars) => {
		let sum = 0;
		let count = 0;
		for (let bar = 0; bar + bars < nBar; bar++) {
			sum += barLikeness(bar, bar + bars);
			count++;
		}
		return count > bars ? sum / count : 0;
	});
	const top = Math.max(...agree);
	const loopBars = [1, 2, 4, 8][agree.findIndex((x) => x >= top - 0.012)] || 4;
	// The most typical stretch: bars similar to the others weigh more.
	const mean = Array.from({ length: loopBars }, (_, place) => {
		const sum = new Float64Array(feat[0]?.length || 0);
		for (let bar = place; bar < nBar; bar += loopBars) feat[bar].forEach((x, i) => (sum[i] += x));
		return sum;
	});
	const fits = feat.map((features, bar) => {
		let dot = 0;
		let x = 0;
		const average = mean[bar % loopBars];
		features.forEach((v, i) => {
			dot += v * average[i];
			x += average[i] * average[i];
		});
		return dot / Math.sqrt(x || 1);
	});
	const leastFit = quantile(fits, 0.3); // Once: sorted anew for every step of every bar, an hour's mix took minutes.
	const fitsPattern = (bar) => fits[bar] > leastFit;
	const vote = (strengths, threshold) =>
		Array.from({ length: loopBars * 16 }, (_, i) => {
			let sum = 0;
			let count = 0;
			for (let bar = Math.floor(i / 16); bar < nBar; bar += loopBars)
				if (fitsPattern(bar)) {
					sum += strengths[firstStepOf(bar) + (i % 16)];
					count++;
				}
			return count && sum / count > threshold ? "x" : ".";
		}).join("");
	const drums = { kick: vote(kicks, 0.42), snare: vote(snares, 0.42), hat: vote(hats, 0.36) };
	const line = [];
	for (let i = 0; i < loopBars * 16; i++) {
		const sum = new Float32Array(Lmax + 2);
		let count = 0;
		let heard = 0;
		let on = 0;
		for (let bar = Math.floor(i / 16); bar < nBar; bar += loopBars)
			if (fitsPattern(bar)) {
				const step = firstStepOf(bar) + (i % 16);
				count++;
				on += Math.max(0, kicks[step]);
				if (dfs[step]) {
					heard++;
					for (let lag = 0; lag < sum.length; lag++) sum[lag] += Math.min(1.2, dfs[step][lag]);
				}
			}
		const found = heard > count * 0.35 ? lagOfPitch(sum.map((x) => x / heard)) : null;
		line.push([found && found[1] > 0.5 ? found[0] : -1, on / (count || 1), found ? found[1] : 0]);
	}
	const notes = [];
	for (let i = 0; i < line.length; i++) {
		const [midi, on] = line[i];
		const previous = notes.at(-1);
		if (midi < 0) continue;
		if (previous && previous[2] === midi && previous[0] + previous[1] === i && !(on > 0.5 && i % 2 === 0))
			previous[1]++;
		else notes.push([i, 1, midi]);
	}
	const chords = [];
	for (let i = 0; i < loopBars * 2; i++) {
		const chroma = new Float64Array(12);
		for (let bar = Math.floor(i / 2); bar < nBar; bar += loopBars)
			if (fitsPattern(bar))
				for (let k = 0; k < 8; k++) {
					const x = chr[firstStepOf(bar) + (i % 2) * 8 + k];
					for (let pitchClass = 0; pitchClass < 12; pitchClass++) chroma[pitchClass] += x[pitchClass];
				}
		let best = -1;
		let who = null;
		for (let candidateRoot = 0; candidateRoot < 12; candidateRoot++)
			for (const [quality, intervals] of [
				["", [0, 4, 7]],
				["m", [0, 3, 7]],
			]) {
				let sum = 0;
				for (let pitchClass = 0; pitchClass < 12; pitchClass++)
					sum += chroma[pitchClass] * (intervals.includes(mod(pitchClass - candidateRoot, 12)) ? 1 : -0.42);
				const bassHits = line
					.slice(i * 8, i * 8 + 8)
					.filter((x) => x[0] > 0 && mod(x[0], 12) === candidateRoot).length;
				sum *= 1 + bassHits * 0.05;
				if (sum > best) {
					best = sum;
					who = [candidateRoot, quality, intervals];
				}
			}
		if (who) {
			const [root, quality, intervals] = who;
			const name = NOTE_NAMES[root] + quality;
			const previous = chords.at(-1);
			if (previous && previous.name === name) previous.len += 8;
			else
				chords.push({
					step: i * 8,
					len: 8,
					name,
					notes: intervals.map((x) => 48 + mod(root + x, 12) + (mod(root + x, 12) < mod(root, 12) ? 12 : 0)),
				});
		}
	}
	// Loops, breaks and single hits.
	const barOf = (bar) => ({
		a: stepTime(firstStepOf(bar)),
		b: stepTime(firstStepOf(bar) + 16),
	});
	const barAverage = (strengths, bar) => {
		let sum = 0;
		for (let k = 0; k < 16; k++) sum += strengths[firstStepOf(bar) + k] || 0;
		return sum / 16;
	};
	const harmonies = [];
	const drumLevels = [];
	const levels = [];
	for (let bar = 0; bar < nBar; bar++) {
		harmonies.push(barAverage(harm, bar));
		let bassPresence = 0;
		for (let k = 0; k < 16; k++) if (bass[firstStepOf(bar) + k] > 0) bassPresence += sure[firstStepOf(bar) + k] / 16;
		harmonies[bar] += bassPresence * 0.12;
		drumLevels.push(barAverage(kicks, bar) + barAverage(snares, bar) + barAverage(hats, bar) * 0.6);
		levels.push(barAverage(lev, bar));
	}
	const medianHarmony = quantile(harmonies, 0.5);
	const medianDrums = quantile(drumLevels, 0.5);
	const typicalLevel = quantile(levels, 0.6);
	const breaks = [];
	for (let bar = 0; bar < nBar; bar++) {
		const bare = (medianHarmony - harmonies[bar]) / (medianHarmony || 1);
		if (bare > 0.16 && drumLevels[bar] > medianDrums * 0.3 && levels[bar] > typicalLevel * 0.2)
			breaks.push({ q: bar, score: bare * 2.5 + Math.min(1.5, drumLevels[bar]) * 0.12 });
	}
	const runs = [];
	for (const x of breaks) {
		const previous = runs.at(-1);
		if (previous && previous.q + previous.n === x.q && previous.n < 4) {
			previous.n++;
			previous.score += x.score;
		} else runs.push({ q: x.q, n: 1, score: x.score });
	}
	const span = (bar, bars) => ({
		a: +barOf(bar).a.toFixed(4),
		b: +barOf(bar + bars - 1).b.toFixed(4),
		beats: bars * 4,
	});
	const out = runs
		.map((run) => ({ ...span(run.q, run.n === 3 ? 2 : run.n), score: run.score / run.n }))
		.sort((x, y) => y.score - x.score)
		.slice(0, 6);
	const loops = [];
	for (const bars of [...new Set([loopBars, Math.min(4, loopBars * 2), 2])].filter((length) => length <= 8))
		for (let bar = 0; bar + bars * 2 <= nBar; bar++) {
			let sum = 0;
			let norm = 0;
			for (let k = 0; k < bars; k++) {
				sum += barLikeness(bar + k, bar + bars + k);
				norm += levels[bar + k];
			}
			sum /= bars;
			norm /= bars;
			loops.push({
				q: bar,
				n: bars,
				score: sum + Math.min(0.25, (norm / typicalLevel) * 0.2) + (bar % loopBars === 0 ? 0.03 : 0),
			});
		}
	loops.sort((x, y) => y.score - x.score);
	const pick = [];
	for (const loop of loops) {
		if (pick.length >= 6) break;
		if (
			pick.some(
				(chosen) =>
					(chosen.n === loop.n &&
						(Math.abs(chosen.q - loop.q) < loop.n || barLikeness(chosen.q, loop.q) > 0.965)) ||
					(chosen.q < loop.q + loop.n && loop.q < chosen.q + chosen.n),
			)
		)
			continue;
		pick.push(loop);
	}
	// Single hits: little left of the previous sound, and long enough to ring out.
	const hits = [];
	const on = detectOnsets(buffer);
	for (let i = 0; i < on.length; i++) {
		const start = on[i];
		const end = Math.min(on[i + 1] ?? start + 0.5, start + 0.5);
		const len = end - start;
		if (len < 0.07 || start < 0.05) continue;
		const magnitudes = small(half, Math.round((start + 0.004) * halfRate));
		const x = [
			bandSum(magnitudes, 40, 130),
			bandSum(magnitudes, 180, 900),
			bandSum(magnitudes, 1500, 5200),
			bandSum(magnitudes, 7000, 10800),
		];
		const before = small(half, Math.round((start - 0.03) * halfRate));
		const y = bandSum(before, 40, 130) + bandSum(before, 180, 900) + bandSum(before, 1500, 5200);
		const energy = x[0] + x[1] + x[2] + x[3];
		if (energy < 1e-3) continue;
		const clear = 1 - clamp(y / energy, 0, 1);
		const kind =
			x[0] > energy * 0.42
				? "kick"
				: x[3] > energy * 0.3 && x[0] < energy * 0.15
					? "hat"
					: x[2] + x[3] * 0.7 > energy * 0.4
						? "snare"
						: null;
		if (!kind) continue;
		hits.push({
			kind,
			a: +start.toFixed(4),
			b: +(start + Math.min(len - 0.004, kind === "hat" ? 0.18 : 0.42)).toFixed(4),
			score: clear + Math.min(0.3, len) + Math.min(0.4, energy / 40) * 0.5,
		});
	}
	const shots = ["kick", "snare", "hat"].flatMap((kind) =>
		hits
			.filter((x) => x.kind === kind)
			.sort((x, y) => y.score - x.score)
			.slice(0, 3),
	);
	return {
		bars: loopBars,
		agree: +top.toFixed(2),
		down: bar0,
		drums,
		bass: notes,
		bassSure: +(
			line.reduce((sum, x) => sum + (x[0] > 0 ? x[2] : 0), 0) / (line.filter((x) => x[0] > 0).length || 1)
		).toFixed(2),
		chords,
		breaks: out,
		loops: pick.map((loop) => ({ ...span(loop.q, loop.n), score: loop.score })),
		shots,
	};
}
