// Readings of Japanese lines and rhyme search. Readings come from the Mac's tokenizer; rhymes from the person's own lyrics and
// RHYME_WORDS.

const RHYME_WORDS =
	"愛 青空 明日 雨 朝日 遊び 頭 新しい 熱い 集まる 溢れる 歩く 嵐 ありがとう 合図 相棒 灯り 赤い 秋 諦めない 証 息 命 祈り 今 意味 色 一番 一瞬 一生 一緒 いつか 痛み 勢い 居場所 上 歌 歌う 宇宙 海 裏切り 噂 嘘 運命 動く 生まれる 笑顔 永遠 エネルギー 演奏 大人 踊る 音 音楽 男 女 思い出 重い 丘 終わり 終わらない 俺たち 限界 風 影 形 語る 悲しみ 神様 体 からっぽ 川 変わる 変わらない 頑張る 鏡 輝き 鍵 重なる 仮面 帰り道 帰る 顔 構え 季節 奇跡 傷 希望 気持ち 記憶 君 昨日 景色 切ない 切り札 着地 強烈 空 空気 雲 暗闇 繰り返し 苦しい 靴 口笛 句読点 計画 煙 蹴飛ばす 結局 決意 現実 言葉 心 声 壊れる 答え 孤独 恋 越える 今夜 混ざる 高速 行動 呼吸 魂 最高 最後 最初 探す 叫び 叫ぶ 寂しい さよなら 冷めない 作戦 桜 避ける 酒 坂道 幸せ 仕掛け 静か 静寂 時間 自由 自分 島 四六時中 信じる 真実 心臓 人生 衝動 瞬間 勝負 証明 少年 将来 太陽 太鼓 空っぽ 捨てる スピーカー 隙間 素直 進む 進化 世界 青春 正解 背中 接続 絶対 全部 線路 騒がしい そのまま 存在 創造 想像 高鳴り 高く 戦い 闘う 立ち上がる 旅 旅立ち 大地 大事 大丈夫 誰か ためらい 魂 鼓動 誓い 力 近く 小さな 違い 知らない 地図 地下鉄 挑戦 頂点 月 月明かり 続く 伝える 翼 強い 強さ 冷たい 辛い 積み重ね 手 手紙 手のひら 天才 天使 転がる 出会い 電車 伝説 時 都会 友達 届く 届け 扉 飛ぶ 止まらない 止まる 遠い 通り 共に 泥 逃亡 同情 涙 夏 名前 仲間 流れ 流れる 泣く 無くす 悩み 鳴らす 鳴り響く 何度も 並ぶ 匂い 虹 逃げる 逃げない 滲む 睨む 似合う 日常 人間 願い 眠る 眠れない 熱 熱狂 音色 残る 望み 登る 伸びる 飲み干す 喉 始まり 走る 裸足 旗 果て 果てしない 花 花火 話 離さない 羽ばたく 春 晴れ 反響 反抗 半端 光 響く 響き 人 独り 秘密 日々 一人 瞳 開く 拾う 不安 深い 吹く 冬 古い 震える 踏み出す 踏む 振り返る ふざける 変化 返事 平和 星 星空 本気 本当 炎 誇り 吠える 微笑み 方向 放浪 僕ら 待つ 街 街角 街灯 迷う 迷い 幻 守る 真夜中 まっすぐ 窓 回る 混ぜる 満足 道 未来 見える 見えない 水 耳 緑 満ちる 港 胸 向かう 向こう 夢中 無限 無駄 無敵 結ぶ 目 目覚め 巡る 巡り会い 迷路 燃える 燃やす 森 求める 戻る 戻れない 物語 問題 約束 優しい 優しさ 闇 山 止まない やがて 焼き付ける 夕日 夕焼け 勇気 雪 揺れる 許す 夢 夢見る 夜 夜明け 呼ぶ 喜び 弱い 弱さ 余韻 理由 流星 理想 リズム 隣人 履歴 両手 例外 冷静 レコード 連鎖 連発 路地 路上 ロマン 論争 若い 別れ 忘れる 忘れない 笑う 渡る 我ら 悪い ワンドロップ リディム サウンド ベース ダンス ステージ ビート メロディ マイク フロア スピード ハート スタイル ストリート チャンス ドラマ バイブス パワー ヒーロー ピース フリー フレーズ プライド ベスト ホーム ミュージック モーション ライト ラスト リアル ルール レゲエ ロード".split(
		" ",
	);

const readingCache = new Map();
const needsReading = (line) => /[一-龯々]/.test(line);
let requestReadings = null;

// Requests readings that are not known yet. A line in kana needs none.
async function readLyricLines(lines) {
	const ask = [...new Set(lines)].filter((line) => needsReading(line) && !readingCache.has(line)).slice(0, 400);
	if (!ask.length) return;
	if (!pi.desk) return;
	const answer = await callMac("readings", { lines: ask.map((line) => line.slice(0, 1000)) });
	ask.forEach((line, i) => {
		let rest = line;
		let out = "";
		for (const { word, kana } of answer[i] || []) {
			const position = rest.indexOf(word);
			if (position < 0) continue;
			out += rest.slice(0, position) + (/[一-龯々]/.test(word) ? kana : word);
			rest = rest.slice(position + word.length);
		}
		readingCache.set(line, out + rest);
	});
	if (readingCache.size > 4000)
		for (const key of readingCache.keys()) {
			readingCache.delete(key);
			if (readingCache.size < 3000) break;
		}
}

const readingOf = (line) => readingCache.get(line) ?? line;
const stripMarks = (line) => line.replace(/\[.*?\]|（.*?）|\(.*?\)/g, "").trim();

const readLyricsSoon = () => {
	clearTimeout(requestReadings);
	requestReadings = setTimeout(
		() =>
			readLyricLines($("lyB").value.split("\n").map(stripMarks))
				.then(() => renderLyricGutter())
				.catch(() => {}),
		500,
	);
};

const vowelsOf = (word) =>
	vowelEnding(word, 1) == null
		? ""
		: (() => {
				for (let k = 16; k > 0; k--) {
					const vowels = vowelEnding(word, k);
					if (vowels != null) return vowels;
				}
				return "";
			})();

let wordReading = null;

async function rhymes(word, least = 2) {
	const typed = word.trim();
	if (!typed) return [];
	wordReading ??= (async () => {
		for (let i = 0; i < RHYME_WORDS.length; i += 300) await readLyricLines(RHYME_WORDS.slice(i, i + 300));
	})().catch((error) => {
		wordReading = null;
		throw error;
	});
	await wordReading;
	await readLyricLines([typed]);
	const vowels = vowelsOf(readingOf(typed));
	if (!vowels) return [];
	const own = new Set();
	for (const lyric of lyrics())
		for (const x of (lyric.body || "").split(/[\s、。!?！？「」]+/))
			if (x && x.length <= 12 && !/^\[/.test(x)) own.add(x);
	await readLyricLines([...own]);
	const out = [];
	const seen = new Set([typed]);
	for (const [list, mine] of [
		[own, true],
		[RHYME_WORDS, false],
	])
		for (const x of list) {
			if (seen.has(x)) continue;
			seen.add(x);
			const y = vowelsOf(readingOf(x));
			let limit = 0;
			while (
				limit < vowels.length &&
				limit < y.length &&
				vowels[vowels.length - 1 - limit] === y[y.length - 1 - limit]
			)
				limit++;
			if (limit >= least) out.push({ w: x, k: limit, mine, whole: limit === vowels.length });
		}
	return out
		.sort(
			(a, b) =>
				b.k - a.k ||
				Math.abs(readingOf(a.w).length - readingOf(typed).length) -
					Math.abs(readingOf(b.w).length - readingOf(typed).length),
		)
		.slice(0, 120);
}

function rhymeTarget() {
	const area = $("lyB");
	const selected = area.value.slice(area.selectionStart, area.selectionEnd).trim();
	if (selected) return selected.slice(-20);
	const lineStart = area.value.lastIndexOf("\n", area.selectionStart - 1) + 1;
	const lineEnd = area.value.indexOf("\n", area.selectionStart);
	const line = stripMarks(area.value.slice(lineStart, lineEnd < 0 ? undefined : lineEnd));
	return (
		line
			.split(/[\s、。!?！？]+/)
			.filter(Boolean)
			.at(-1) || ""
	).slice(-12);
}

async function renderRhymes(word = rhymeTarget()) {
	const box = $("lyRh");
	$("lyRw").value = word;
	if (!word) {
		box.replaceChildren(
			el("p", {
				className: "lb",
				textContent: "行にカーソルを置くか、言葉を入れると、同じ母音で終わる言葉を探します。",
			}),
		);
		return;
	}
	box.replaceChildren(el("p", { className: "lb", textContent: "探しています…" }));
	try {
		const found = await rhymes(word, Math.min(2, Math.max(1, vowelsOf(readingOf(word)).length || 2)));
		const by = new Map();
		for (const x of found) {
			const group = by.get(x.k) || [];
			group.push(x);
			by.set(x.k, group);
		}
		box.replaceChildren(
			el("p", {
				className: "lb",
				textContent: `「${readingOf(word)}」の母音: ${vowelsOf(readingOf(word)).split("").join(" ") || "—"}`,
			}),
			...(found.length
				? [...by].map(([length, words]) =>
						el(
							"section",
							{},
							el("h3", { textContent: `${length} 音そろう` }),
							el(
								"div",
								{ className: "bar" },
								...words.slice(0, 40).map((x) => {
									const button = el("button", {
										className: "chip",
										title: readingOf(x.w) + (x.mine ? "（自分の歌詞から）" : ""),
										textContent: x.w,
										onclick: () => {
											const area = $("lyB");
											area.setRangeText(x.w, area.selectionStart, area.selectionEnd, "end");
											area.focus();
											saveLyricSoon();
										},
									});
									if (x.mine) button.classList.add("mine2");
									return button;
								}),
							),
						),
					)
				: [
						el("p", {
							className: "lb",
							textContent: "見つかりませんでした。短い言葉か、最後の2〜3音だけで試してください。",
						}),
					]),
		);
	} catch (error) {
		box.replaceChildren(
			el("p", { className: "lb", textContent: "読みを調べられませんでした。" + explainMacError(error.message) }),
		);
	}
}

$("lyRh1").onclick = () => {
	const panel = $("lyP");
	const on = panel.hidden;
	panel.hidden = !on;
	setPressed($("lyRh1"), on);
	if (on) renderRhymes();
};

$("lyRw").onkeydown = (event) => {
	if (event.key === "Enter" && !isConverting(event)) {
		event.preventDefault();
		renderRhymes(event.target.value.trim());
	}
};

$("lyRg").onclick = () => renderRhymes(rhymeTarget());
