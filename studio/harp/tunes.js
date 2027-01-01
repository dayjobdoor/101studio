// The tunes that come with the studio: melodies in the public domain, each checked note by note against published notation
// (Wikipedia's and Wikimedia Commons' scores), and one phrase of the studio's own. In ABC, in the key they are usually
// written in.

const HARP_TUNES = [
	{
		id: "twinkle",
		title: "きらきら星",
		by: "フランスの伝承曲",
		abc: `M:4/4
L:1/4
Q:1/4=88
K:C
CCGG|AAG2|FFEE|DDC2|GGFF|EED2|GGFF|EED2|CCGG|AAG2|FFEE|DDC2|]`,
	},
	{
		id: "frere",
		title: "フレール・ジャック",
		by: "フランスの伝承曲",
		abc: `M:4/4
L:1/4
Q:1/4=96
K:F
FGAF|FGAF|ABc2|ABc2|c/d/c/B/AF|c/d/c/B/AF|FCF2|FCF2|]`,
	},
	{
		id: "ode",
		title: "歓喜の歌",
		by: "ベートーヴェン（1824年）",
		abc: `M:4/4
L:1/8
Q:1/4=104
K:G
B2B2c2d2|d2c2B2A2|G2G2A2B2|B3AA4|B2B2c2d2|d2c2B2A2|G2G2A2B2|A3GG4|
A2A2B2G2|A2BcB2G2|A2BcB2A2|G2A2D2B2-|B2B2c2d2|d2c2B2A2|G2G2A2B2|A3GG4|]`,
	},
	{
		id: "saints",
		title: "聖者の行進",
		by: "アメリカの伝承曲",
		abc: `M:4/4
L:1/4
Q:1/4=132
K:G
GBc|d3z|zGBc|d3z|zGBc|d2B2|G2B2|A3z|zBBA|G3G|B2d2|dc3|z2Bc|d2B2|G2A2|G3|]`,
	},
	{
		id: "susanna",
		title: "おおスザンナ",
		by: "フォスター（1848年）",
		abc: `M:2/4
L:1/16
Q:1/4=88
K:G
GA|B2d2d3e|d2B2G3A|B2B2A2G2|A6GA|B2d2d3e|d2B2G3A|B2B2A2A2|G4z4|
c4c4|e2e4e2|d2d2B2G2|A6GA|B2d2d3e|d2B2G3A|B2B2A2A2|G6|]`,
	},
	{
		id: "redriver",
		title: "レッド・リバー・バレー",
		by: "北アメリカの民謡",
		abc: `M:4/4
L:1/8
Q:1/4=96
K:G
DG|B2BBB2AB|A2G4BB|B2GBd2cB|A6dc|B2BAG2AB|d2c4EE|D2FGA2BA|G6|]`,
	},
	{
		id: "auld",
		title: "蛍の光",
		by: "スコットランド民謡",
		abc: `M:4/4
L:1/8
Q:1/4=92
K:F
C2|F3FF2A2|G3FG2A2|F3FA2c2|d6d2|c3AA2F2|G3FG2A2|F3DD2C2|F6d2|
c3AA2F2|G3FG2d2|c3AA2c2|d6d2|c3AA2F2|G3FG2A2|F3DD2C2|F6|]`,
	},
	{
		id: "amazing",
		title: "アメイジング・グレイス",
		by: "アメリカの讃美歌（19世紀）",
		abc: `M:3/4
L:1/8
Q:1/4=80
K:G
D2|G4BG|B4A2|G4E2|D4D2|G4BG|B4A2|d4B2|d3BdB|G4D2|E3GGE|D4D2|G4BG|B4A2|G4|]`,
	},
	{
		id: "silent",
		title: "きよしこの夜",
		by: "グルーバー（1818年）",
		abc: `M:6/8
L:1/16
Q:3/8=44
K:C
G3AG2E6|G3AG2E6|d4d2B6|c4c2G6|A4A2c3BA2|G3AG2E6|A4A2c3BA2|G3AG2E6|d4d2f3dB2|c6e4z2|c3GE2G3FD2|C10z2|]`,
	},
	{
		id: "home",
		title: "埴生の宿",
		by: "ビショップ（1823年）",
		abc: `M:4/4
L:1/8
Q:1/4=84
K:C
C2|E3FF3G|G4E2G2|F3EF3D|E4z2C2|E3FF3G|G4E2G2|F3EF2D2|C4z2G2|c3BA3G|G4E2G2|F3EF2D2|E4z2G2|
c3BA3G|G4E2G2|F4F2D2|C6z2|G8|F4D4|C4D4|E4z2G2|c3BA3G|G4E2G2|G2A2F2D2|C6|]`,
	},
	{
		id: "sakura",
		title: "さくらさくら",
		by: "日本の伝承曲",
		abc: `M:4/4
L:1/8
Q:1/4=76
K:Am
A2A2B4|A2A2B4|A2B2c2B2|A2BAF4|E2C2E2F2|E2ECB,4|A2B2c2B2|A2BAF4|E2C2E2F2|E2ECB,4|A2A2B4|A2A2B4|E2F2BAF2|E8|]`,
	},
	{
		id: "londonderry",
		title: "ロンドンデリーの歌",
		by: "アイルランド民謡",
		abc: `M:4/4
L:1/8
Q:1/4=66
K:Eb
DEF|G3FGcBG|FEC2zEGA|B3cBGEG|F4zDEF|G3FGcBG|FEC=B,CDEF|G3AGFEF|E4zBcd|
e3ddcBG|BGE2zBcd|e3ddcBG|F4zBBB|g3ffece|BGE2zDEF|GcBGFECD|E5|]`,
	},
	{
		id: "dusk",
		title: "夕暮れのダブ",
		by: "101 Studio のオリジナル",
		abc: `M:4/4
L:1/8
Q:1/4=76
K:Ddor
zd2fg2a2|a2gfd4|zd2fg2f2|d6z2|za2c'a2g2|f2g2a4|zg2fd2c2|d6z2|]`,
	},
];
