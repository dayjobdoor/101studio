// Exercises for each kind of harmonica, written as tablature: "+4:2" is hole 4 blown for two beats (one when no number is
// given), "z" a rest, "|" only parts what belongs together. The bars follow from the meter.

/** Bars from written tablature, for this harmonica's key; `shift`, in semitones from the harmonica's lowest note, and `mode` say which key the sheet shows. */
function scoreFromTabs(text, kind, key, { title = "", bpm = 80, meter = [4, 4], shift = 0, mode = "major" } = {}) {
	const notes = harpNotes(kind, key);
	const fifths = mod((harpLowest(key) + shift) * 7 + MODE_FIFTHS[mode] + 5, 12) - 5;
	const size = barTicks(meter);
	const bars = [{ len: size, notes: [] }];
	let at = 0;
	for (const word of text.split(/[\s|]+/).filter(Boolean)) {
		const [tab, beats = "1"] = word.split(":");
		const found = tab === "z" ? null : noteOfTab(notes, tab);
		let left = Math.round(+beats * TICKS);
		while (left > 0) {
			if (at === size) {
				bars.push({ len: size, notes: [] });
				at = 0;
			}
			const len = Math.min(left, size - at);
			const note = { at, len, midi: null };
			if (found) {
				note.midi = found.chord ? Math.max(...found.chord) : found.midi;
				Object.assign(note, spellMidi(note.midi, fifths), { tab });
				if (found.chord) note.chord = found.chord;
				if (len < left) note.tie = true;
			}
			bars.at(-1).notes.push(note);
			at += len;
			left -= len;
		}
	}
	if (at < size) bars.at(-1).notes.push({ at, len: size - at, midi: null });
	return emptyScore({ title, bpm, meter, fifths, mode, bars });
}

const HARP_EXERCISES = {
	richter: [
		{
			id: "single",
			group: "はじめに",
			title: "1つの穴だけを鳴らす",
			why: "となりの穴が混ざらないように、口を小さくすぼめて1音ずつ。",
			bpm: 72,
			tabs: "+4:2 z:2 | -4:2 z:2 | +5:2 z:2 | -5:2 z:2 | +6:2 z:2 | -6:2 z:2 | -5:2 z:2 | +5:2 z:2 | -4:2 z:2 | +4:4",
		},
		{
			id: "breath",
			group: "はじめに",
			title: "吹く・吸うの切りかえ",
			why: "口は動かさず、息の向きだけを変えます。",
			bpm: 76,
			tabs: "+4 -4 +4 -4 | +5 -5 +5 -5 | +6 -6 +6 -6 | +5 -5 +5 -5 | +4 -4 +4 -4 | +4:4",
		},
		{
			id: "long",
			group: "はじめに",
			title: "ロングトーン",
			why: "2小節ずつ、同じ強さと高さでのばします。",
			bpm: 66,
			tabs: "+4:7 z | -4:7 z | +5:7 z | -3:7 z",
		},
		{
			id: "first",
			group: "スケール",
			title: "1st ポジションの音階",
			why: "ハーモニカと同じキーの長音階。7番から吸う・吹くの順が入れ替わります。",
			bpm: 80,
			tabs: "+4 -4 +5 -5 | +6 -6 -7 +7 | +7 -7 -6 +6 | -5 +5 -4 +4",
		},
		{
			id: "second",
			group: "スケール",
			title: "2nd ポジションの音階",
			why: "2番の吸う音から始まる、ブルースでよく使う並び。3番は全音のベンドが入ります。",
			bpm: 72,
			shift: 7,
			mode: "mixolydian",
			tabs: "-2 -3'' -3 +4 | -4 +5 -5 +6 | +6 -5 +5 -4 | +4 -3 -3'' -2",
		},
		{
			id: "blues",
			group: "スケール",
			title: "2nd ポジションのブルース音階",
			why: "3番と4番の半音ベンドが、ブルースらしい音になります。",
			bpm: 72,
			shift: 7,
			mode: "minor",
			tabs: "-2 -3' +4 -4' | -4 -5 +6:2 | +6 -5 -4 -4' | +4 -3' -2:2",
		},
		{
			id: "third",
			group: "スケール",
			title: "3rd ポジションの音階",
			why: "4番の吸う音から始まる、短調の曲に合う並び。ベンドは要りません。",
			bpm: 80,
			shift: 2,
			mode: "dorian",
			tabs: "-4 +5 -5 +6 | -6 -7 +7 -8 | -8 +7 -7 -6 | +6 -5 +5 -4",
		},
		{
			id: "bend4",
			group: "ベンド",
			title: "4番を半音下げる",
			why: "最初に覚えやすいベンドの1つ。吸いながら、舌の奥を下げていきます。",
			bpm: 60,
			tabs: "-4:2 -4':2 | -4:2 -4':2 | -4':4 | -4:4",
		},
		{
			id: "bend1",
			group: "ベンド",
			title: "1番と6番を半音下げる",
			why: "低い穴は口の中を広く、高い穴はせまく保ちます。",
			bpm: 60,
			tabs: "-1:2 -1':2 | -1':4 | -6:2 -6':2 | -6':4",
		},
		{
			id: "bend2",
			group: "ベンド",
			title: "2番を半音と全音下げる",
			why: "半音で止めてから、さらに半音下げます。",
			bpm: 60,
			tabs: "-2:2 -2':2 | -2'':4 | -2 -2' -2'' -2' | -2:4",
		},
		{
			id: "bend3",
			group: "ベンド",
			title: "3番を3段に下げる",
			why: "半音、全音、1音半の3か所で止める、いちばん細かいベンドです。",
			bpm: 56,
			tabs: "-3:2 -3':2 | -3'':2 -3''':2 | -3 -3' -3'' -3''' | -3''':2 -3:2",
		},
		{
			id: "blowbend",
			group: "ベンド",
			title: "高い穴の吹くベンド",
			why: "8番、9番、10番は、吹きながら下げます。",
			bpm: 56,
			tabs: "+8:2 +8':2 | +9:2 +9':2 | +10:2 +10':2 | +10'':2 +10:2",
		},
		{
			id: "over",
			group: "ベンド",
			title: "オーバーブロー（上級）",
			why: "4番、5番、6番を吹いて、吸う音より半音高い音を出します。調整した楽器が要ることもあります。",
			bpm: 56,
			tabs: "-6:2 +6o:2 | +6o:4 | -5:2 +5o:2 | -4:2 +4o:2",
		},
		{
			id: "chords",
			group: "和音とリズム",
			title: "3つの穴で和音",
			why: "1番から3番までを、いっしょに鳴らします。",
			bpm: 72,
			tabs: "+123:2 -123:2 | +123:2 -123:2 | +123 +123 -123 -123 | +123:4",
		},
		{
			id: "train",
			group: "和音とリズム",
			title: "汽車のリズム",
			why: "吸う・吸う・吹く・吹くを、同じ間隔で。慣れたら少しずつ速くします。",
			bpm: 80,
			tabs: "-123:.5 -123:.5 +123:.5 +123:.5 -123:.5 -123:.5 +123:.5 +123:.5 | -123:.5 -123:.5 +123:.5 +123:.5 -123:.5 -123:.5 +123:.5 +123:.5 | -123:.5 -123:.5 +123:.5 +123:.5 -123:.5 -123:.5 +123:.5 +123:.5 | -123:4",
		},
		{
			id: "skank",
			group: "和音とリズム",
			title: "レゲエの裏打ち",
			why: "拍の裏だけに短く入れます。クリックが表、あなたが裏です。",
			bpm: 76,
			shift: 7,
			tabs: "z:.5 -234:.5 z:.5 -234:.5 z:.5 -234:.5 z:.5 -234:.5 | z:.5 -234:.5 z:.5 -234:.5 z:.5 -234:.5 z:.5 -234:.5 | z:.5 +456:.5 z:.5 +456:.5 z:.5 +456:.5 z:.5 +456:.5 | z:.5 -234:.5 z:.5 -234:.5 z:.5 -234:.5 z:.5 -234:.5",
		},
	],
	chromatic: [
		{
			id: "single",
			group: "はじめに",
			title: "1つの穴だけを鳴らす",
			why: "となりの穴が混ざらないように、1音ずつ。",
			bpm: 72,
			tabs: "+5:2 z:2 | -5:2 z:2 | +6:2 z:2 | -6:2 z:2 | +7:2 z:2 | -7:2 z:2 | -8:2 z:2 | +8:4",
		},
		{
			id: "long",
			group: "はじめに",
			title: "ロングトーン",
			why: "2小節ずつ、同じ強さと高さでのばします。",
			bpm: 66,
			tabs: "+5:7 z | -5:7 z | +6:7 z | -6:7 z",
		},
		{
			id: "slide",
			group: "はじめに",
			title: "レバーを押して半音上げる",
			why: "息はそのままで、レバーだけを動かします。",
			bpm: 72,
			tabs: "+5 +5< +5 +5< | -5 -5< -5 -5< | +7 +7< +7 +7< | -7 -7< -7 -7<",
		},
		{
			id: "first",
			group: "スケール",
			title: "ハーモニカのキーの長音階",
			why: "レバーを使わない並びです。",
			bpm: 84,
			tabs: "+5 -5 +6 -6 | +7 -7 -8 +8 | +8 -8 -7 +7 | -6 +6 -5 +5",
		},
		{
			id: "dominant",
			group: "スケール",
			title: "5度上のキーの長音階",
			why: "最後の手前の1音だけ、レバーを押します。",
			bpm: 80,
			shift: 7,
			tabs: "+3 -3 -4 +5 | -5 +6 -6< +7 | +7 -6< +6 -5 | +5 -4 -3 +3",
		},
		{
			id: "semitones",
			group: "スケール",
			title: "半音階",
			why: "1オクターブのすべての音を、低いほうから順に。",
			bpm: 72,
			tabs: "+5 +5< -5 -5< | +6 -6 -6< +7 | +7< -7 -7< -8 | +8:4",
		},
	],
	tremolo: [
		{
			id: "single",
			group: "はじめに",
			title: "上下の穴をいっしょに鳴らす",
			why: "上下の2枚のリードで音がゆれます。となりの穴に息が入らないように。",
			bpm: 72,
			tabs: "+8:2 z:2 | -9:2 z:2 | +10:2 z:2 | -11:2 z:2 | +12:2 z:2 | -13:2 z:2 | -15:2 z:2 | +14:4",
		},
		{
			id: "long",
			group: "はじめに",
			title: "ロングトーン",
			why: "2小節ずつ、同じ強さでのばします。",
			bpm: 66,
			tabs: "+8:7 z | -9:7 z | +10:7 z | -11:7 z",
		},
		{
			id: "first",
			group: "スケール",
			title: "まん中のオクターブの音階",
			why: "シとドのところで、穴の順が入れ替わります。",
			bpm: 80,
			tabs: "+8 -9 +10 -11 | +12 -13 -15 +14 | +14 -15 -13 +12 | -11 +10 -9 +8",
		},
		{
			id: "low",
			group: "スケール",
			title: "低いオクターブの音階",
			why: "低いドは2番です。1番のレは、その左にあります。",
			bpm: 76,
			tabs: "+2 -1 +4 -3 | +6 -5 -7 +8 | +8 -7 -5 +6 | -3 +4 -1 +2",
		},
	],
};
