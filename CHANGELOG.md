# Changelog

## [0.2.1] - 2027-01-02

*In English: work is no longer lost when exports, saves or song changes overlap; mono recordings and files are as loud as stereo ones, so the balance of songs that use them can change; drums read from MIDI files keep their swing. Many smaller fixes.*

### Changed

- **DTM: モノラルの録音やファイルを使った曲は、音量バランスが変わることがある。** 同じ音のステレオより 3 dB 小さかったのを、同じ大きさにした。左右いっぱいに振ったものは、最大で 6 dB 大きくなる。気になる曲は、トラックの音量を下げるか「おまかせ」をかけ直す。内蔵の音源の大きさは変わらない。
- サンプラー: パッドのモノラルの音が、左右に少し振るだけで 3 dB 下がらなくなった。

### Fixed

- DTM: MIDI ファイルから読んだドラムが、スイングを失い、50% 以上では裏の音が次のステップにずれた。
- 書き出しの途中で Pi からもう一度書き出すと、先の曲が途中で切れたまま「保存しました」と出た。
- 保存がほぼ同時に重なると、最後の1つしか残らなかった（Mac アプリ）。
- DTM: 長い音声のテンポを調べている間に別の曲を開くと、その曲に置かれた。1拍より短いクリップを「拍をグリッドに」すると消えた。音のない曲に「おまかせ」をかけると、音量が +20 dB で保存された。
- DTM: 1つのトラックに全楽器が入った MIDI ファイルで、ドラムまで音程のある音になった。
- サンプラー: スイングが 50% を超えると、録音した裏の音が次のステップに入った。
- DJ: 1/4 拍などの短いループを抜けたあと、キーロックと半音の上げ下げが外れたままになった。
- 曲の一覧: Björk や Édith Piaf のような名前が文字化けすることがあった。外したドライブの曲を含むプレイリストで、並べ替えた位置がずれた。
- 曲名を調べる: 50 分を超えるミックスで、一致した位置が誤って出た。
- ラジオ: MC の声が失敗するか途中で曲が替わると、台本の行が読まれずに消えた。一時停止中に「止める」が効かなかった。Mac が忙しいと、流れている曲が「開いています…」のままになった。終わったキューに曲を足すと、前の曲の名前が記号になった。

## [0.2.0] - 2027-01-02

*In English: the Mac app answers the media keys and the Control Center, opens songs from the Finder and the Dock, and has the menus a Mac app has. Control records keep their speed when the input's sample rate changes.*

### Added

- Mac アプリ: キーボードのメディアキー、ヘッドホンのボタン、コントロールセンターで、再生、一時停止、停止、次へ。流れている曲の名前も出る。
- Mac アプリ: 曲を Finder の「このアプリケーションで開く」、Dock のアイコンへのドラッグ、「ファイル」→「曲を開く…」（⌘O）で追加できる。
- Mac アプリ: 録音、配信、書き出しの間は、Dock のアイコンに印が付く。書き出しが終わると Dock が知らせ、「ファイル」からその場所を開ける。
- Mac アプリ: 「再生」「ヘルプ」のメニューと、Dock のメニュー。

### Fixed

- Mac アプリ: 画面が続けて落ちると、読み込み直しを繰り返した。本体が固まると、アプリを終了できなかった。
- Pi Roam なしのスタジオ: 録音中に別の画面へ移すと、元の画面に録音中の印が残り、アプリを終了するたびに確認が出た。
- レコードで操作（DVS）: 使っている間に入力のサンプルレートが変わると、速さの読み取りがずれた（実機では未確認）。

## [0.1.0] - 2027-01-02

The first public release. 最初の公開版です。
