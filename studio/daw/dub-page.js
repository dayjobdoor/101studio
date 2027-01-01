// The dub desk page.

/** What a key of the desk was set to last: by a hand that still holds it, else by the recorded moves up to where the song is. */
const lastDubValue = (key) => {
	if (dubState.held.has(key)) return key[0] === "g" ? 0 : 1;
	if (!daw.playing) return null;
	const position = dawPosition();
	let value = null;
	for (const [beat, moveKey, moveValue] of project.dubrec?.ev || [])
		if (moveKey === key && beat <= position) value = moveValue;
	return value;
};

function renderDubState() {
	for (const button of document.querySelectorAll("[data-g]")) {
		const off = lastDubValue("g:" + button.dataset.g) === 0;
		button.classList.toggle("off", off);
		button.setAttribute("aria-pressed", off);
		button.firstChild.textContent = off ? "OUT" : "DROP";
	}
	// The desk is drawn anew only for what changes its parts; a fader follows its track's volume here, unless a hand is on one.
	if (!daw.fading)
		for (const fader of document.querySelectorAll("#dDub [data-vol]")) {
			const volume = project["trk:" + fader.dataset.vol]?.vol ?? 0.8;
			if (+fader.value !== volume) fader.value = volume;
		}
	const button = $("dubR");
	if (button) setPressed(button, dubState.rec);
}

function renderDub() {
	const trackList = tracks();
	const dub = dubSettings();
	const box = $("dDub");
	const sig = JSON.stringify([
		trackList.map((track) => [track.id, track.name, track.color, track.hp]),
		dub,
		!!project.dubrec?.ev?.length,
	]);
	if (box.dataset.sig === sig) {
		renderDubState();
		return;
	}
	box.dataset.sig = sig;
	const setD = (changes, keep = true) => commit({ dub: { ...dubSettings(), ...changes } }, keep);
	const addKnob = (key, label, fmt, def) => {
		const x = el("input", {
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			value: dub[key],
			ariaLabel: "エコー " + label,
		});
		x.oninput = () => {
			liveDesk?.set(now(), 0.02, { ...dubSettings(), [key]: +x.value });
			if (key === "fb" && dubState.rec && daw.playing) playDubMove("fb", +x.value);
		};
		x.onchange = () => setD({ [key]: +x.value });
		x.ondblclick = () => {
			x.value = def;
			x.onchange();
		};
		const dial = createKnob(x, label, fmt);
		dial.style.setProperty("--k", "54px");
		return dial;
	};
	const chans = trackList.slice(0, 12).map((track, i) => {
		const drop = el(
			"button",
			{ className: "drop", ariaLabel: track.name + " を抜く", title: `抜く / 戻す（${i + 1}）` },
			el("b", { textContent: "DROP" }),
			el("small", { textContent: i < 9 ? String(i + 1) : "" }),
		);
		const echo = el("button", { className: "thr", textContent: "ECHO", title: "押している間、エコーに送る" });
		const tank = el("button", { className: "thr", textContent: "SPRING", title: "押している間、スプリングに送る" });
		const input = el("input", {
			type: "range",
			min: 0,
			max: BIG_KNOB_HZ.length - 1,
			step: 1,
			value: lowCutStep(track.hp),
			ariaLabel: track.name + " 低音カット",
		});
		const value = el("input", {
			type: "range",
			className: "f v",
			min: 0,
			max: 1,
			step: 0.01,
			value: track.vol ?? 0.8,
			ariaLabel: track.name + " 音量",
		});
		value.dataset.vol = track.id;
		const bar = el("i");
		bar.dataset.m = track.id;
		drop.onclick = () => {
			const isOut = lastDubValue("g:" + track.id) === 0;
			playDubMove("g:" + track.id, isOut ? 1 : 0);
			renderDubState();
		};
		drop.dataset.g = track.id;
		bindHold(
			echo,
			() => playDubMove("e:" + track.id, 1),
			() => playDubMove("e:" + track.id, 0),
		);
		bindHold(
			tank,
			() => playDubMove("r:" + track.id, 1),
			() => playDubMove("r:" + track.id, 0),
		);
		input.oninput = () => playDubMove("h:" + track.id, +input.value);
		input.onchange = () => {
			if (!(dubState.rec && daw.playing)) updateTrack(track, { hp: +input.value });
		};
		value.oninput = () => {
			daw.fading = true;
			const channel = channelStrips.get(track.id);
			// The track as it is now: it may have been muted since this desk was drawn.
			if (channel)
				glideTo(channel.v.gain, trackGain({ ...project["trk:" + track.id], vol: +value.value }, tracks()));
		};
		value.onchange = () => {
			daw.fading = false;
			updateTrack(track, { vol: +value.value });
		};
		const cutKnob = createKnob(input, "CUT", (x) => (x ? BIG_KNOB_HZ[x] + " Hz" : "OFF"));
		cutKnob.style.setProperty("--k", "38px");
		const box = el(
			"div",
			{ className: "dch" },
			el("div", { className: "dn", textContent: track.name, title: track.name }),
			drop,
			echo,
			tank,
			cutKnob,
			el("div", { className: "fad" }, value, el("span", { className: "led" }, bar)),
		);
		box.style.setProperty("--c", trackColor(track, i));
		return box;
	});
	const time = choiceButtons({ options: ECHO_TIMES, chosen: dub.time, onPick: (value) => setD({ time: value }) });
	const more = el("button", {
		textContent: "細かく",
		title: "間隔、歪み、ゆれ、スプリング、サイレンを数値で決める",
		onclick: () => openDubSettings(),
	});
	const bigK = el("input", {
		type: "range",
		min: 0,
		max: BIG_KNOB_HZ.length - 1,
		step: 1,
		value: dub.big,
		ariaLabel: "ビッグノブ 低音カット",
	});
	bigK.oninput = () => playDubMove("big", +bigK.value);
	bigK.onchange = () => {
		if (!(dubState.rec && daw.playing)) setD({ big: +bigK.value });
	};
	bigK.ondblclick = () => {
		bigK.value = 0;
		bigK.oninput();
		bigK.onchange();
	};
	const big = createKnob(bigK, "BIG KNOB", (x) => (x ? BIG_KNOB_HZ[x] + " Hz" : "OFF"));
	big.style.setProperty("--k", "104px");
	big.classList.add("bigk");
	const wild = el("button", {
		className: "thr wild",
		textContent: "暴走",
		title: "押している間、エコーが膨らみ続ける",
	});
	const slap = el("button", {
		className: "thr wild",
		textContent: "スプリングを叩く",
		title: "バネを叩いた雷のような音",
	});
	bindHold(
		wild,
		() => playDubMove("fb", 0.62),
		() => playDubMove("fb", dubSettings().fb),
	);
	bindHold(slap, () => playDubMove("slap", 1));
	const sir = el("button", { className: "thr wild", textContent: "サイレン", title: "押している間、ダブサイレン" });
	bindHold(
		sir,
		() => playDubMove("siren", 1),
		() => playDubMove("siren", 0),
	);
	const self = el("button", {
		className: "on hot",
		textContent: "おまかせDUB",
		title: "抜き差しとエコーを自動で組み立てます。気に入らなければもう一度",
		onclick: async () => {
			if (!clips().length) {
				showToast("まだクリップがありません。", true);
				return;
			}
			if (
				project.dubrec?.ev?.length &&
				!(await confirmDialog(
					"今の操作の記録を、おまかせDUBで置き換えますか？（「戻す」で戻せます）",
					"置き換える",
				))
			)
				return;
			const moves = autoDub(tracks(), clips(), projectLength(), (Math.random() * 1e9) | 0);
			await commit({ dubrec: { ev: moves } });
			showToast(`${moves.length} 個の操作を組み立てました。再生して聴いてみてください。`);
			if (!daw.playing) playDaw(0);
		},
	});
	const rec = el(
		"button",
		{
			id: "dubR",
			className: "rec",
			ariaLabel: "操作を記録",
			onclick: () => {
				dubState.rec = !dubState.rec;
				if (!dubState.rec) saveDubMoves();
				else {
					dubState.got = [];
					if (!daw.playing) playDaw();
				}
				renderDubState();
			},
		},
		createIcon("rec"),
		"操作を記録",
	);
	const wipe = el("button", {
		textContent: "記録を消す",
		disabled: !project.dubrec?.ev?.length,
		onclick: async () => {
			if (await confirmDialog("記録したミックスの操作を消しますか？", "消す")) {
				await commit({ dubrec: null });
				resetDesk();
			}
		},
	});
	const bare = el("button", {
		textContent: "ドラム＆ベースだけ",
		onclick: () => {
			const low = tracks().filter((track) =>
				/kick|snare|clap|hat|open|drum|bass|ドラム|ベース|キック|ビート/i.test(track.name),
			);
			for (const track of tracks()) playDubMove("g:" + track.id, low.includes(track) ? 1 : 0);
			renderDubState();
		},
	});
	const back = el("button", {
		textContent: "全部戻す",
		onclick: () => {
			for (const track of tracks()) playDubMove("g:" + track.id, 1);
			renderDubState();
		},
	});
	box.replaceChildren(
		el("div", { className: "dchs" }, ...(chans.length ? chans : [noTracksYet()])),
		el(
			"div",
			{ className: "dfx" },
			big,
			el(
				"div",
				{ className: "dunit" },
				el("div", { className: "sub lb", textContent: "テープエコー" }),
				time,
				el(
					"div",
					{ className: "k4" },
					addKnob("fb", "REPEAT", percent, 0.45),
					addKnob("tone", "TONE", percent, 0.55),
					addKnob("wow", "WOW", percent, 0.25),
					addKnob("ret", "ECHO", percent, 0.8),
				),
			),
			el(
				"div",
				{ className: "dunit" },
				el("div", { className: "sub lb", textContent: "演奏" }),
				el("div", { className: "bar" }, wild, slap, sir),
				el("div", { className: "bar" }, bare, back, more),
				el("div", { className: "bar" }, rec, self, wipe),
			),
			addKnob("tank", "SPRING", percent, 0.7),
		),
	);
	renderDubState();
}
