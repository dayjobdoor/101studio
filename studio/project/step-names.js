// What a step of the history did, said from the keys it changed, so that undo can say what it takes back.

/** What the project's other keys hold, as a step names it. The first that a step changed names it. */
const STEP_THINGS = [
	["seq:", "パターン"],
	["seqlen", "パターンの長さ"],
	["swing", "スイング"],
	["chain", "パターンの順番"],
	["sfx", "サンプラーのエフェクト"],
	["marks", "目印"],
	["dubrec", "DUB の録音"],
	["dub", "DUB の設定"],
	["mst", "マスター"],
	["vkey", "曲のキー"],
	["bpm", "テンポ"],
	["track:", "パターンの曲"],
	["lyric:", "歌詞"],
	["idea:", "メモ"],
	["memo:", "ボイスメモ"],
	["list:", "プレイリスト"],
	["dir:", "フォルダ"],
	["tag:", "曲のタグ"],
	["stat:", "曲の評価"],
	["sheet:", "楽譜"],
	["spk:", "スピーカーの設計"],
	["vlook:", "映像の見た目"],
	["mc", "番組"],
	["routing", "ルーティング"],
];

/** `before`: the values the step found; `after`: those it set, null for a key it took away. */
function stepName(before, after) {
	const changed = Object.keys(after).filter(
		(key) => JSON.stringify(before[key] ?? null) !== JSON.stringify(after[key] ?? null),
	);
	const of = (prefix) => {
		const keys = changed.filter((key) => (prefix.endsWith(":") ? key.startsWith(prefix) : key === prefix));
		return {
			keys,
			added: keys.filter((key) => before[key] == null),
			gone: keys.filter((key) => after[key] == null),
		};
	};
	const nameOf = (key) => `「${String((after[key] ?? before[key]).name || "名前なし").slice(0, 20)}」`;
	const differs = (key, fields) =>
		fields.some((field) => JSON.stringify(before[key][field]) !== JSON.stringify(after[key][field]));

	const tracks = of("trk:");
	const clips = of("clip:");
	if (tracks.gone.length === 1) return `トラック${nameOf(tracks.gone[0])}を消す`;
	if (clips.added.length === 1) {
		const [key] = clips.added;
		const cut = clips.keys.length === 2 && clips.keys.find((other) => before[other] && after[other]);
		if (cut && after[cut].at + after[cut].len === after[key].at) return `${nameOf(cut)}を分ける`;
		return `${nameOf(key)}を置く`;
	}
	if (clips.added.length) return `${clips.added.length} 個のクリップを置く`;
	if (clips.keys.length && clips.gone.length === clips.keys.length)
		return clips.gone.length === 1 ? `${nameOf(clips.gone[0])}を消す` : `${clips.gone.length} 個のクリップを消す`;
	if (clips.keys.length > 1) return `${clips.keys.length} 個のクリップを変える`;
	if (clips.keys.length) {
		const [key] = clips.keys;
		if (differs(key, ["len", "off"])) return `${nameOf(key)}の長さを変える`;
		if (differs(key, ["at", "trk"])) return `${nameOf(key)}を動かす`;
		if (differs(key, ["src"])) return `${nameOf(key)}の音を変える`;
		if (differs(key, ["g", "fi", "fo"])) return `${nameOf(key)}の音量を変える`;
		return `${nameOf(key)}の設定を変える`;
	}
	if (tracks.added.length) return `トラック${nameOf(tracks.added[0])}を足す`;
	if (tracks.keys.length === 1) return `トラック${nameOf(tracks.keys[0])}の設定を変える`;
	if (tracks.keys.length) return "トラックを変える";

	const pads = of("pad:").keys;
	if (pads.length > 1) return `${pads.length} 個のパッドを変える`;
	if (pads.length) return `パッド ${+pads[0].slice(4) + 1} を変える`;
	for (const [prefix, thing] of STEP_THINGS) {
		const { keys, added, gone } = of(prefix);
		if (!keys.length) continue;
		if (gone.length === keys.length) return `${thing}を消す`;
		return added.length === keys.length && prefix.endsWith(":") && prefix !== "seq:"
			? `${thing}を足す`
			: `${thing}を変える`;
	}
	return "設定を変える";
}
