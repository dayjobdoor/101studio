// The "Get ready" dialog: test tone, output delay measurement, and the songs' analysis state.

function renderPrepare() {
	const own = [...localSongs, ...folderSongs].filter((song) => song.file);
	const done = own.filter((song) => songFacts(song).v === ANALYSIS_VERSION || songFacts(song).bpm).length;
	const safe = own.filter((song) => song.kept).length;
	$("pLat").value = Math.round(outputLag() * 1000);
	$("pLatV").textContent = `${Math.round(outputLag() * 1000)} ミリ秒${project.lat == null ? "（自動）" : ""}`;
	$("pSongs").textContent = own.length
		? `${own.length} 曲。保存済み ${safe}、解析済み ${done}${studying ? "（解析中）" : ""}。`
		: "まだ自分の曲がありません。DJ 画面の「追加」から入れられます。";
}

$("prepB").onclick = () => {
	renderPrepare();
	showDialog($("prep"));
};

$("prepX").onclick = () => {
	stopLatencyRun();
	$("prep").close();
};

$("prep").onclose = () => stopLatencyRun();

function scheduleClick(time, frequency = 1200, volume = 0.5) {
	const oscillator = audioCtx.createOscillator();
	const gain = audioCtx.createGain();
	oscillator.frequency.value = frequency;
	gain.gain.setValueAtTime(volume, time);
	gain.gain.exponentialRampToValueAtTime(0.001, time + 0.07);
	oscillator.connect(gain).connect(masterGain);
	oscillator.start(time);
	oscillator.stop(time + 0.08);
	return oscillator;
}

$("pTest").onclick = () => {
	ensureAudio();
	const time = now() + 0.05;
	[523, 659, 784, 1047].forEach((pitch, i) => scheduleClick(time + i * 0.16, pitch, 0.4));
};

$("pLat").oninput = (event) => {
	$("pLatV").textContent = `${event.target.value} ミリ秒`;
};

$("pLat").onchange = (event) => commit({ lat: +event.target.value }, false).then(renderPrepare);
$("pAuto").onclick = () => commit({ lat: null }, false).then(renderPrepare);
let latencyRun = null;

function stopLatencyRun() {
	if (!latencyRun) return;
	for (const oscillator of latencyRun.o)
		try {
			oscillator.stop();
		} catch {}
	latencyRun = null;
	$("pTap").textContent = "測る";
}

$("pTap").onpointerdown = $("pTap").onkeydown = (event) => {
	if (event.type === "keydown" && (event.repeat || (event.key !== " " && event.key !== "Enter"))) return;
	event.preventDefault();
	ensureAudio();
	// The clicks are over: a tap now begins a new measurement, it is not one more against the silence.
	if (latencyRun && now() > latencyRun.t + latencyRun.o.length * 0.7) stopLatencyRun();
	if (!latencyRun) {
		if (isAnythingPlaying()) {
			showToast("曲を止めてから測ってください。", true);
			return;
		}
		const time = now() + 0.6;
		latencyRun = {
			t: time,
			o: Array.from({ length: 24 }, (_, i) => scheduleClick(time + i * 0.7, i % 4 ? 1000 : 1500)),
			d: [],
		};
		$("pTap").textContent = "聞こえた音に合わせて叩く";
		return;
	}
	const time = now() - latencyRun.t + 0.1;
	const late = mod(time, 0.7) - 0.1;
	if (time < 0.7 * 3) return;
	latencyRun.d.push(late);
	const tapCount = latencyRun.d.length;
	$("pTap").textContent = tapCount < 8 ? `あと ${8 - tapCount} 回` : "完了";
	if (tapCount >= 8) {
		const sorted = latencyRun.d.toSorted((a, b) => a - b);
		const median = (sorted[3] + sorted[4]) / 2;
		const wide = sorted[6] - sorted[1];
		stopLatencyRun();
		if (wide > 0.12) {
			showToast("ばらつきが大きいので、もう一度測ってください。", true);
			return;
		}
		commit({ lat: Math.max(0, Math.round(median * 1000)) }, false).then(() => {
			renderPrepare();
			showToast(`遅れを ${Math.round(Math.max(0, median) * 1000)} ミリ秒に合わせました。`);
		});
	}
};
