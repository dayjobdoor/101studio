# 101 Studio

**Mac の画面ひとつに、音楽スタジオがまるごと入っています。** 曲を作る、DJ をする、シンセを弾く、喉と口をあたためる、ラジオ番組を流す、動画に仕上げる。ぜんぶ、画面を離れずにできます。レゲエとダンスホールのために作り、どんな音楽にも使えます。

ブラウザでも、Mac アプリでも動きます。[Pi Roam](https://pi.dev) のプラグインとして入れると、AI エージェントが一緒にスタジオを動かします。日本語と英語に対応しています。[English](README.md)

[![101 Studio の早回し。押すと、音つきの動画（1分）が開きます](docs/images/demo.ja.webp)](https://cdn.jsdelivr.net/gh/dayjobdoor/101studio@main/docs/demo.ja.mp4)

▶ [音つきの動画（1分）](https://cdn.jsdelivr.net/gh/dayjobdoor/101studio@main/docs/demo.ja.mp4)

- **1回押すと、1曲できる。** レゲエの曲をその場で作って流します。音符もドラムも言葉も、あとから全部直せます。
- **すぐ弾ける楽器。** 電子キーボードは、ドラムとベースの伴奏が一緒に鳴ります。シンセサイザーには、自作の128個の音とボコーダーがあります。
- **最初の一言から、動画まで。** 歌詞、録音、ミックス、マスタリング、ドラムを聴き分けて動く14の映像。

## はじめる

どの方法でも Mac が要ります。動くのは同じスタジオです。

| 方法 | 向いている人 | 要るもの |
| --- | --- | --- |
| [ブラウザ](#ブラウザで使う) | まず試したい | [Node.js](https://nodejs.org) 26.15.1 以降 |
| [Mac アプリ](#mac-アプリにする) | ふだん使いたい | 上に加えて、macOS 15 以降と Xcode Command Line Tools |
| [Pi Roam](#pi-roam-に入れる) | AI エージェントと一緒に使いたい | Mac で動く Pi Roam 1.10 以降 |

### ブラウザで使う

```sh
node --version                 # v26.15.1 以降と出ることを確かめる
git clone https://github.com/dayjobdoor/101studio.git
cd 101studio
node bin/101.mjs studio        # ブラウザでスタジオが開く
```

`npm install` は要りません。終わるときは、ターミナルで Ctrl+C を押します。ページが開かないときは、ターミナルに出た `http://127.0.0.1:4101/#key=…` を、鍵ごとブラウザに貼ります。ほかのプログラムがその番号を使っているときは、`--port 4200` のように変えられます。

### Mac アプリにする

上の手順で取得したフォルダで、次を実行します。

```sh
xcode-select --install         # Xcode Command Line Tools がまだないとき
node standalone/app/build.mjs  # dist/101 Studio.app ができる
open "dist/101 Studio.app"
```

できたアプリは「アプリケーション」フォルダへ移せます。メディアキーとコントロールセンターで再生を操作でき、曲は Finder や Dock のアイコンからも開けます。作るときの Node.js は、nodejs.org、mise、fnm、nvm のどれかで入れたものを使います。Homebrew の Node.js はアプリに入れられません。署名は、作った Mac で使うためのものです。ほかの Mac では、その Mac で作り直してください。

### Pi Roam に入れる

[Pi Roam](https://pi.dev) のサーバーが Mac で動いていて、自分がその Pi のオーナーであることが条件です。

1. ⌘K を押して「プラグイン」を開き、**プラグインを追加**を押します。
2. 「ソース」に次を入力して、**確認**を押します。
   ```
   git:github.com/dayjobdoor/101studio
   ```
3. 「101 Studio」と出たら、**インストール**を押します。プラグインは、この Mac で、Pi のデータに触れられる権限で動きます。何をするかは [docs/architecture.md](docs/architecture.md) にあります。
4. ホームの「コーディング」を開き、左の一覧の「101 Studio」を押します。どの会話でも `@101 Studio` と書けば、Pi に頼めます。

`pi-roam` コマンドがあるなら、ターミナルからも入れられます。

```sh
pi-roam plugin install git:github.com/dayjobdoor/101studio          # 新しい版が出たら更新できる
pi-roam plugin install git:github.com/dayjobdoor/101studio@v0.2.0   # この版のまま使う
```

### 更新と削除

| | 更新 | 削除 |
| --- | --- | --- |
| ブラウザ | フォルダで `git pull` | フォルダを消す |
| Mac アプリ | `git pull` のあと、作り直す | アプリを消す |
| Pi Roam | 「プラグイン」のページで**今すぐ確認**を押す。または `pi-roam plugin update` | 「プラグイン」のページで 101 Studio を開き、**削除** |

削除しても、曲や設定は残ります。ブラウザとアプリのプロジェクトは `~/Library/Application Support/101 Studio` に、入れた音声ファイルと録音は、そのブラウザかアプリの中にあります。

## 入っているもの

![DTM](docs/images/daw.ja.jpg)

| | |
| --- | --- |
| **DJ** | シンク、キーロック、スリップ、ホットキュー、ループ、エフェクトのある2デッキ、ステム、どこのフォルダや USB ドライブの曲も使用、rekordbox からのプレイリスト・キュー・拍の引き継ぎ、別の出口での試し聴き |
| **DTM** | 言葉で頼む作曲、一緒に弾けるバンド、ピアノロール、コード、オートメーション、EQ とコンプ、DUB 卓、自動マスタリング、MIDI の読み書き、曲の前の版 |
| **サンプラー** | 32パッド、つながる4パターン、連打と確率、音の頭での分割、再サンプリング、直前の演奏を残す |
| **声** | 音数を数えて韻を探す作詞帳、テイク、1音ずつの音程編集、ハモリ、VOICEVOX の歌声、楽譜つきのハーモニカ練習 |
| **ボイトレ** | けいこ場のホワイトボード。「じゃじじゅじぇじょ」を10回、拍に合わせて。抜けた音、弱い音、遅れた音を聞き取ります |
| **シンセ** | 2つの音色を重ねられるシンセサイザーと、伴奏つきの電子キーボード。KORG microKORG と音のデータをやりとりし、Casiotone MT-40 を録音できます |
| **ラジオ** | ネットラジオ、曲の合間に話す MC、配信と録音 |
| **映像** | 14の場面、立体の歌詞、横・縦・正方形のミュージックビデオ |
| **機器** | DDJ などの MIDI コントローラー、レコードでの操作（DVS）、出口ごとのミックス、インターフェースの端子とミキサー |
| **スピーカー** | ユニット、箱、ネットワーク、板取りまでの設計。JBL と ALTEC の箱や、長岡式のバックロードホーンから始められます |

![シンセサイザー](docs/images/synthesizer.ja.jpg)

| ボイトレ | スピーカー設計 |
| --- | --- |
| ![ボイトレ](docs/images/training.ja.jpg) | ![スピーカー設計](docs/images/speaker.ja.jpg) |

![映像「サウンドシステム」](docs/images/soundsystem.jpg)

![そのほかの場面](docs/images/scenes.jpg)

使い方は [docs/guide.ja.md](docs/guide.ja.md)、変更点は [CHANGELOG.md](CHANGELOG.md) にあります。

## 実機ではまだ試していないもの

次のものは、資料とほかの人の調べをもとに作り、代わりのプログラムでだけ確かめました。動かないことがあります。試した結果を教えてもらえると助かります。

- Universal Audio、MOTU、Focusrite のインターフェースのミキサー
- レコードでの操作（DVS）。読み取りを書き直しました
- 実機の microKORG との音のやりとりと、実機の MT-40 の録音
- 実際の rekordbox が書き出したプレイリスト

## あると増える機能

| 道具 | 使えるようになること | 入れ方 |
| --- | --- | --- |
| mpv | 別の出口での試し聴き、ラジオ、予備プレイヤー | `brew install mpv` |
| ffmpeg | MP3・FLAC などでの書き出し、動画、読める形式の追加 | `brew install ffmpeg` |
| yt-dlp | URL や曲名からの再生と取り込み | `brew install yt-dlp` |
| Xcode Command Line Tools | コントローラー、オーディオインターフェース、レコードでの操作 | `xcode-select --install` |
| [VOICEVOX](https://voicevox.hiroshiba.jp/) | メロディを本物の歌声で歌わせる | 公式のインストーラー |
| [pi](https://pi.dev) | Pi Roam なしでの「Pi に頼む」 | 公式ページの手順 |
| uv | 自然な MC の声（約380MB、ラジオ画面の声の選択から追加） | `brew install uv` |

## ファイルは手元に残ります

曲、録音、プロジェクトは、あなたの Mac とブラウザの中に残ります。外へつなぐのは、ラジオの検索と再生、URL や曲名での再生と取り込み、楽譜の取得、曲のタグ、ジャケット、歌詞の検索、YouTube の検索、曲名を調べること、「Pi に頼む」、自分で始めた配信、声の追加だけです。どれも、あなたが始めたときだけ動きます。検索で送るのは、探す言葉と、必要なサービスへのトークンだけです。それより多くを送るのは、次の3つです。「Pi に頼む」やほかの AI では、依頼と、AI がスタジオで調べたことが、そのモデルの提供元に届きます。配信では、音と、選んだときは映像が、指定した配信先に届きます。曲名の認識では、手持ちの曲に一致しないとき、聴いた音を最長12秒、AudD に送ります。送る前の確認は、スタジオを開くごとに、最初の1回だけ出ます。行き先は[一覧](docs/architecture.md#what-goes-out)にあります。配信のキーは保存しません。Discogs と AudD のトークンは、この Mac の、あなただけが読めるファイルに置きます。曲のファイルを書き換えるのは「ファイルにも書く」（音量は「曲のファイルにも書く」）を押したときだけで、変えるのはタグだけです。取り込みは、自分の曲か、保存が許可された曲に使ってください。

## Pi、端末、ほかの AI から使う

- **Pi Roam**: どの会話でも `@101 Studio` と書けば、Pi は今の様子を知ったうえで、選曲、作曲、編集、番組、書き出しまで操作できます。別の会話へ移っても、音楽は鳴り続けます。
- **端末**: `node bin/101.mjs help` で一覧が出ます。
- **ほかの AI エージェント**は、MCP で同じ道具を使えます。Claude Code なら `claude mcp add 101studio -- node <パス>/bin/101.mjs mcp` です。

## 開発する

手順とコードの地図は [CONTRIBUTING.md](CONTRIBUTING.md)、仕組みと権限は [docs/architecture.md](docs/architecture.md)、脆弱性の知らせ方は [SECURITY.md](SECURITY.md) にあります（どれも英語）。

## ライセンス

[MIT](LICENSE) です。作者は 101。同梱曲「123」（`assets/123.mp3`）も 101 の自作で、同じライセンスです。ほかの人の仕事をもとにした部分は [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) に書きました。後から追加する道具や声には、それぞれのライセンスがあります。

Casio、Casiotone、KORG、microKORG、JBL、ALTEC、FOSTEX、YAMAHA、Serato、rekordbox、Pioneer DJ、RME、Universal Audio、MOTU、Focusrite などの名前は、それぞれの持ち主のものです。このプロジェクトは、どの会社とも関係がなく、承認も受けていません。
