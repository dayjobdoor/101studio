# Changelog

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
