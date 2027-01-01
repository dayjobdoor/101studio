// Plays the microKORG simulator at once. Its sound is computed sample by sample: the frame's rules let no audio worklet load in
// the Mac's browser engine, so it runs in a ScriptProcessor, as scratching does.

const MK_BUFFER = 512;
// Seconds of silence after which it stops computing: longer than there can be between two echoes.
const MK_REST = 4;
const MK_SILENT = 1e-4; // -80 dB

/** A simulator that sounds into `destination`. `voice`: a node whose sound the vocoder hears. */
function createMkPlayer(context, destination, voice = null) {
	const synth = new MicroKorg(context.sampleRate);
	const node = context.createScriptProcessor(MK_BUFFER, 1, 2);
	const player = { synth, node, level: 0, peak: 0, quiet: 0, heard: 0 };
	voice?.connect(node);
	node.onaudioprocess = ({ inputBuffer, outputBuffer }) => {
		const [left, right] = [outputBuffer.getChannelData(0), outputBuffer.getChannelData(1)];
		if (voice) {
			let loudest = 0;
			const input = inputBuffer.getChannelData(0);
			for (let i = 0; i < input.length; i += 4) loudest = Math.max(loudest, Math.abs(input[i]));
			player.heard = Math.max(loudest, player.heard * 0.9);
		}
		const hears = synth.program.mode === "vocoder" || synth.program.one.wave1 === 7 || synth.program.two?.wave1 === 7;
		if (synth.isSilent && player.peak < MK_SILENT && !(hears && voice)) {
			player.quiet += MK_BUFFER / context.sampleRate;
			if (player.quiet > MK_REST) {
				left.fill(0);
				right.fill(0);
				player.level = 0;
				return;
			}
		} else player.quiet = 0;
		synth.process(left, right, hears && voice ? inputBuffer.getChannelData(0) : null);
		let peak = 0;
		for (let i = 0; i < left.length; i += 2) peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
		player.peak = peak;
		player.level = Math.max(peak, player.level * 0.8);
	};
	node.connect(destination);
	player.close = () => {
		node.onaudioprocess = null;
		node.disconnect();
		voice?.disconnect(node);
	};
	return player;
}

// In the DAW a clip's program plays from a simulator of its own; the few used last are kept.
const mkPlayers = new Map();

/** Starts a note of a melody clip's program, as `startVoice` does. */
function startMkVoice(context, destination, { sound, p: own, midi, velocity, when, seconds, level }) {
	const key = `${sound} ${sound === "microkorg" ? JSON.stringify(own) : ""}`;
	let kept = mkPlayers.get(key);
	if (kept && (kept.context !== context || kept.destination !== destination)) {
		kept.player.close();
		mkPlayers.delete(key);
		kept = null;
	}
	if (!kept) {
		const player = createMkPlayer(context, destination);
		player.synth.setProgram({ ...mkProgramFor(sound, own), tempo: clamp(Math.round(projectBpm()), 20, 300) });
		kept = { context, destination, player };
	}
	mkPlayers.delete(key);
	mkPlayers.set(key, kept);
	if (mkPlayers.size > 4) {
		const [oldest, { player }] = mkPlayers.entries().next().value;
		player.close();
		mkPlayers.delete(oldest);
	}
	const { synth } = kept.player;
	const later = (time, act) =>
		time - context.currentTime > 0.004 ? setTimeout(act, (time - context.currentTime) * 1000) : act();
	later(when, () => synth.noteOn(midi, clamp(Math.round(velocity * level), 1, 127)));
	const voice = {
		stop: (at) => {
			if (voice.ended) return;
			voice.ended = true;
			later(at, () => synth.noteOff(midi));
		},
	};
	if (seconds != null) voice.stop(when + seconds);
	return voice;
}
