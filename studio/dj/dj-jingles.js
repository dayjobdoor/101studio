// DJ Sampler SFX soundboard and MC-style "101 (One Zero One)" jingles for the DJ and Radio screens.

const DJ_SFX_PADS = [
	["horn", "エアホーン", "var(--hot)"],
	["siren", "ダブサイレン", "var(--a)"],
	["laser", "レーザー", "var(--go)"],
	["rewind", "リワインド", "var(--cue)"],
	["sub", "サブドロップ", "var(--b)"],
	["riser", "ライザー", "#c79bff"],
	["impact", "インパクト", "var(--rec)"],
	["jingle", "101 スティング", "#7fd6c2"],
];

const MC_JINGLES = [
	{
		id: "studio",
		label: "101 スタジオ ID",
		sfx: "jingle",
		text: "101 Studio！ いい音だけ、お届けします！",
		style: "radio",
	},
	{
		id: "radio",
		label: "101 ラジオ オンエア",
		sfx: "jingle",
		text: "いま聴いてるのは、101 ラジオ！ チャンネル、そのまま！",
		style: "radio",
	},
	{
		id: "pullup",
		label: "プルアップ！",
		sfx: "rewind",
		text: "プルアップ！ セレクター、もう一回頭から！",
		style: "sound",
	},
	{
		id: "bigtune",
		label: "ビッグチューン",
		sfx: "horn",
		text: "ビッグチューン！ 101 サウンド、火ぃつけろ！",
		style: "sound",
	},
	{
		id: "handsup",
		label: "ハンズアップ！",
		sfx: "laser",
		text: "手ぇ上げろ！ 101 Studio、まだまだ行くぞ！",
		style: "sound",
	},
	{
		id: "en",
		label: "101 Live (EN)",
		sfx: "jingle",
		text: "101 Studio, live and direct! Big tune!",
		style: "english",
	},
];

const djJingleState = { open: false, vol: 0.72, echo: true };
const jingleVoiceCache = new Map();
let djSfxBus = null;

/** Dedicated full-bandwidth DJ SFX bus with independent dub echo so sub drops never hit the MC voice HPF. */
function connectDjSfxBus() {
	if (djSfxBus && djSfxBus.ctx === audioCtx) return djSfxBus;
	const dry = audioCtx.createGain();
	const send = audioCtx.createGain();
	const delay = audioCtx.createDelay(2);
	const fb = audioCtx.createGain();
	const lp = audioCtx.createBiquadFilter();
	lp.type = "lowpass";
	lp.frequency.value = 3200;
	fb.gain.value = 0.38;
	send.gain.value = 0.42;
	dry.connect(sourceInput("pads"));
	send.connect(delay).connect(lp).connect(sourceInput("pads"));
	lp.connect(fb).connect(delay);
	djSfxBus = { ctx: audioCtx, dry, send, delay };
	return djSfxBus;
}

async function triggerDjSfx(kind, button = null) {
	ensureAudio();
	const built = await ensureSource({ t: "hit", k: kind });
	const buffer = built?.buffer;
	if (!buffer) return;
	const bus = connectDjSfxBus();
	const src = audioCtx.createBufferSource();
	const gain = audioCtx.createGain();
	src.buffer = buffer;
	gain.gain.value = djJingleState.vol;
	src.connect(gain).connect(bus.dry);
	if (djJingleState.echo) {
		const beat = 60 / (deckOnAir()?.pace || projectBpm());
		bus.delay.delayTime.setTargetAtTime(clamp(beat * 0.75, 0.14, 1.5), now(), 0.02);
		gain.connect(bus.send);
	}
	src.start(now() + 0.01);
	if (button) {
		button.classList.add("lit");
		setTimeout(() => button.classList.remove("lit"), Math.min(450, Math.round(buffer.duration * 1000)));
	}
}

async function triggerMcJingle(jingle, button = null) {
	await triggerDjSfx(jingle.sfx, button);
	if (!pi.desk) return;
	try {
		const lang = LANG === "en" || jingle.style === "english" ? "en" : "ja";
		const settings = mcSettings();
		const voice = settings.voice || (jingle.style === "sound" ? "low" : "");
		const rate = clamp(settings.rate || 200, 120, 300);
		const cacheKey = JSON.stringify([jingle.text, voice, rate, lang]);
		let voiceBuffer = jingleVoiceCache.get(cacheKey);
		if (!voiceBuffer) {
			const base64 = await callMac("airSay", { text: jingle.text, voice, rate, lang });
			const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
			voiceBuffer = levelVoice(await decodeAudio({ arrayBuffer: async () => bytes.buffer }));
			jingleVoiceCache.set(cacheKey, voiceBuffer);
			while (jingleVoiceCache.size > 24) jingleVoiceCache.delete(jingleVoiceCache.keys().next().value);
		}
		await playMcVoice(voiceBuffer, jingle.text, { when: now() + 0.28, mark: true });
	} catch (error) {
		showToast("MC ジングルの音声を出せませんでした。" + explainMacError(error.message), true);
	}
}

function renderDjRack() {
	const sfxBox = $("djSfxPads");
	if (sfxBox && !sfxBox.children.length) {
		sfxBox.replaceChildren(
			...DJ_SFX_PADS.map(([kind, label, color]) => {
				const btn = el("button", {
					type: "button",
					className: "djsfx",
					textContent: label,
					title: `${label} を鳴らす`,
				});
				btn.style.setProperty("--c", color);
				bindPress(btn, () => triggerDjSfx(kind, btn));
				return btn;
			}),
		);
	}
	const jinBox = $("djJingles");
	if (jinBox && !jinBox.children.length) {
		jinBox.replaceChildren(
			...MC_JINGLES.map((jingle) => {
				const btn = el("button", {
					type: "button",
					className: "djjin",
					title: `${jingle.text}（101 は「ワンゼロワン」と発音）`,
					onclick: () => triggerMcJingle(jingle, btn),
				});
				btn.append(createIcon("spark"), el("span", { textContent: jingle.label }));
				return btn;
			}),
		);
	}
	const airJin = $("airJin");
	if (airJin && !airJin.children.length) {
		airJin.replaceChildren(
			...MC_JINGLES.map((jingle) => {
				const btn = el("button", {
					type: "button",
					className: "chip",
					title: jingle.text,
					onclick: () => triggerMcJingle(jingle, btn),
				});
				btn.append(createIcon("spark"), el("span", { textContent: jingle.label }));
				return btn;
			}),
		);
	}
	if ($("djRack")) $("djRack").hidden = !djJingleState.open;
	if ($("djRackB")) setPressed($("djRackB"), djJingleState.open);
	if ($("djFxEcho")) setPressed($("djFxEcho"), djJingleState.echo);
	if ($("djShowB")) {
		setPressed($("djShowB"), mcState.on);
		$("djShowB").classList.toggle("rec", mcState.on);
		$("djShowB").textContent = mcState.on ? "ON AIR 中" : "番組 ON AIR";
	}
}

if ($("djRackB"))
	$("djRackB").onclick = () => {
		djJingleState.open = !djJingleState.open;
		renderDjRack();
	};
if ($("djShowB"))
	$("djShowB").onclick = () => {
		setShow(!mcState.on);
		renderDjRack();
	};
if ($("djTalkB")) {
	const talk = (on) => {
		mcState.held = on;
		setPressed($("djTalkB"), on);
		if (on) {
			ensureAudio();
			silenceMc();
			duckMusic(now(), now() + 3600);
		} else if (audioCtx) {
			endDucking(0.18);
		}
	};
	bindPress(
		$("djTalkB"),
		() => talk(true),
		() => talk(false),
	);
}
if ($("djToAir")) $("djToAir").onclick = () => showPage("air");
if ($("djFxEcho"))
	$("djFxEcho").onclick = () => {
		djJingleState.echo = !djJingleState.echo;
		renderDjRack();
	};
if ($("djFxVol"))
	$("djFxVol").oninput = () => {
		djJingleState.vol = clamp(+$("djFxVol").value, 0, 1.2);
	};

renderDjRack();
