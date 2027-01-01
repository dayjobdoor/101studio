# How 101 Studio is built

How to build and test it: [CONTRIBUTING.md](../CONTRIBUTING.md).

## Who does what

- **The studio's page** makes and mixes all sound, analyses songs and draws everything. It is one HTML file in a sandboxed frame.
- **The view around the frame**, a part of Pi's page, passes the frame's messages on, keeps its files, and holds the frame alive while music plays and its session is out of sight.
- **The server** keeps the project and runs the Mac's programs.
- **The workers** of Pi's sessions give their agents the studio's tools.

A Pi has one studio (kind `hotmilk.dj.studio`), seeded at Global, so that every session reaches the same one.

## Without Pi

`standalone/` runs the same studio without Pi. `start.mjs` is a server for this Mac only, and `page.ts` the page around the frame, in the place of `server.ts` and `view/studio-view.tsx`. All else is shared. The shared files import Pi's packages by name, and two small files answer to those names there: `base.ts` for `@earendil-works/pi-roam/v1`, `plugin-files.ts` for Chord's `pluginFile`. A shared file that begins to use more of Pi needs it in `base.ts` too; the tests start the studio without Pi and tell.

The server listens on 127.0.0.1. Other people of the Mac and other pages of the browser can reach that, so the project and every call ask for a key, new at every start (`key`, 0600). The page gets it behind the `#` of its address and sends it in a header: a cookie would go to every port of the Mac. A browser's calls must come from the page's own origin, and other host names are refused. The folder's `owner` names the server that may save: one that hung and wakes up later can't write over the newer one's project. A copy of the project is made at every start (`project.json.bak`) and used when the project can't be read.

"Ask Pi" goes to the person's own `pi` program (`pi.ts`), found as their shell finds it and run in its RPC mode with one extension, `pi-tools.mjs`: the studio's tools through the socket, marked as an agent's, so that files play only from the Music folder. Its own tools, extensions, skills and MCP servers are off. A request only fills the box beside the frame (`talk.ts`) and leaves the keyboard with the studio; nothing in the frame can send it, nor have the person's next Enter do so.

`app/` is a window for that page (`main.swift`) and the server's Node.js in one app. The server ends when the app's end of a pipe closes, so also after a crash. The page's title tells the app what a quit or a reload would cut off, and it asks first: ▶ while something plays, ● while the Mac records, streams or writes a file, which the server tells the page. Ending, the server first closes a show that is being recorded, so that the file can be opened.

## Where data lives

| Data | Kept by |
| --- | --- |
| The project: songs made by Pi, DAW tracks and clips, pads, beat grids, cues, lyrics, notes, the queue. `studio/project/keys.js` lists every key, what it holds, and whose it is | the server, as one set of keys, shown live to everyone who has the studio open |
| Without Pi: the project, the key and the port | `~/Library/Application Support/101 Studio`, in `project.json` (its copy `project.json.bak`; one that could not be read as `project broken <time>.json`), `key`, `port`, `owner`, and `open.html`, which leads the browser to the page |
| Audio files people add, recordings, sung phrases | the browser they were made in (IndexedDB); another browser says that such a clip has no audio |
| What was worked out about songs: tempo, key and length, how loud they are, their covers in small, the prints they are recognized by | the browser that worked it out (IndexedDB); another one does so again. Projects from before still hold some of it, which is read as well |
| The songs that are not in work, a copy of the one that is, and their earlier versions | the browser they were made in; the server keeps the list of them. A song is written there a few seconds after its last change, and before another takes its place (`studio/home/saved-songs.js`) |
| Songs of a linked folder | the Mac's Music folder (`XDG_MUSIC_DIR`, else `~/Music`) or a folder a person chose elsewhere, read in place |
| Which folders outside Music may be read | the server, in `~/Library/Application Support/101 Studio/folders.json` (0600). Pi's studio and the one without Pi share it |
| Tags as they were before the studio wrote them | `~/Library/Application Support/101 Studio/tags` |
| Mixes, videos, recorded shows, converted copies and fetched songs | new files in `101 Studio` in the Music folder, never over another |
| The natural voices and the program for devices | `~/Library/Application Support/101 Studio`, in `voice` and `gear` |
| Tokens for Discogs and AudD | `~/Library/Application Support/101 Studio/lookup-keys.json` (0600), or the environment |
| Without Pi: the folder the person's `pi` runs in, and the language chosen | `~/Library/Application Support/101 Studio/pi`; the browser (localStorage) |
| Stream keys | nobody: they are used while the stream runs |

A project file hands a song on: the song in work and the pattern songs its clips play. The person's speaker designs, looks of the visuals and sheet music go along. Lyrics, the radio show, stars, playlists, settings, cues and beat grids stay out, and opening a file changes none of them. Audio is not in it.

A file of the browser reaches the server only when the Mac's programs need it: a song heard on another output, a mix to write, a file no browser opens. It lies in a temporary folder, which goes when Pi ends, or the studio without Pi.

## The frame

The frame has an origin of its own and no network. It reaches the project, the kept files, the Mac's programs and downloads only through the messages of `view/bridge.ts`, each checked there. Copying is the one thing it does itself, while a press is handled. What it may load is set in `view/frame.ts`.

## Folders outside Music

A DJ's songs may be on any drive. Only the Mac's own window for choosing a folder adds one (`mac/chosen-folders.ts`): the server opens it with `osascript`, and no method takes a path. The page around the frame passes the wish on only while the browser says that a person has just pressed something, and agents have no tool for it. Exactly the chosen folder is allowed; one that holds a person's whole home, all drives or the whole Mac is refused.

The page names such a folder by an id, `/<id>/…`; paths in Music never begin with `/`. Every read finds the folder in the list anew, checks that it is where it was (not a link that leads elsewhere, not the empty folder a pulled drive leaves behind), and then follows the rules of Music: within the folder after all links, no hidden files, sound files only. Tags are not written there. Playlists and cues go by the id, which comes from the folder's path, so a folder that was taken back and chosen again has the same songs.

## The Mac's programs

Each is optional. They are looked for on the PATH, in mise's shims and in Homebrew's folder.

- **mpv** plays the next song on another output, radio, or a whole folder as a spare player.
- **ffmpeg** writes mixes (MP3, M4A, FLAC, WAV, Opus) and videos, measures them, sends live streams and opens kinds of file browsers don't.
- **yt-dlp** plays or fetches a song from an address.
- **A program of the studio's own**, compiled with the Mac's Swift on first use, passes MIDI both ways, lists and chooses sound devices, and reads control records.
- **The MC's natural voices** (Kokoro, about 380 MB) are added by a person, with uv: the voices come from GitHub, Python and the packages that speak them from where uv gets those (PyPI). They run on the Mac.
- **Data sheets** of loudspeaker units, a page or a PDF, are fetched the same way as sheet music, and the Mac's own PDFKit reads the text of a PDF.
- **Sheet music** is fetched from an https address a person enters: public hosts only, checked at every redirect, 5 MB and 15 seconds at most.
- **VOICEVOX**, **AivisSpeech** and **TotalMix FX** are spoken to on this Mac only, when they run.
- **The mixers of audio interfaces** (`mac/gear/desks.ts`) have one shape for all makers: what a driver offers through CoreAudio, UA's Mixer Engine, MOTU's proxy and Focusrite Control on this Mac, and a MOTU AVB interface at an address of the local network. Only what a person moves is written, within its range, never 48 V, and nothing again after a line broke. Focusrite Control knows the studio by a key kept in `gear`.

## What goes out

Nothing goes out but for what a person, or an agent a person lets work the studio, has started: no statistics, no look for updates. The page's frame has no network; the Mac's side asks, and only these:

| When a person | asks | and sends |
| --- | --- | --- |
| looks up a song's tags | iTunes, MusicBrainz with the Cover Art Archive, and Discogs where there is a token | title and artist |
| looks up lyrics | LRCLIB, then lyrics.ovh | title and artist. The album only sorts the answers here |
| searches YouTube, or plays a song by its name | YouTube, through yt-dlp, and its pictures from i.ytimg.com | the words. What recognized a song only fills the field in |
| has a song recognized | AudD, when no song of the person's own matches, after a question, asked once each time the studio is opened | up to 12 seconds of the sound, 16 kHz, one channel. Without a token, AudD's trial. The cover of what was found then comes from Apple |
| asks Pi, or lets another agent work the studio | whoever provides the agent's model: that of the person's own `pi`, of the session in Pi Roam, or of the agent connected with `101 mcp` | the request, and what the studio's tools answer: names of songs, the project |
| enters the address of a MOTU AVB interface | that interface, in the local network only | the mixer's settings a person moves |
| looks for a radio station | radio-browser.info | the words to look for |
| plays or fetches an address, starts a stream, adds a voice | that address, that server, GitHub and PyPI | what that takes |

The tokens for Discogs and AudD lie in `~/Library/Application Support/101 Studio/lookup-keys.json` (folder 0700, file 0600), or come from the environment: `DISCOGS_TOKEN`, `AUDD_TOKEN`. One that was typed in goes first. They are not in the project, which everybody it is shared with can read, and agents too; the page can set a token and ask where it lies, never read it.

## Terminals and agents

`bin/101.mjs` works the studio from outside, and `101 mcp` is an MCP server over stdio with the same tools (`101 tools`). The Mac's player is always there; the decks, the show and the MC, the project, a dub and an export only while a studio page is open.

They reach the plugin through a Unix socket, `~/.local/state/101studio/studio.sock` (folder 0700, socket 0600): whoever may open it is the Mac's own person. Without Pi it is `alone.sock` beside it, which `101` tries second. No port, no token. The page's part goes over the hub (`agents/hub.ts`): the page asks what is wanted (`airSync`) and answers it.

Pi's own sessions need none of that. `worker.ts` gives their agents the tools as `hotmilk__dj__studio__<tool>` in code mode, and tells them what plays when a message names `@101 Studio`. There, files play only from the Music folder, and addresses only from the open internet, not from the Mac itself or its network; redirects are followed and checked before the player gets the address. That stops an address or a plain redirect, not a server that answers the player differently or a playlist it writes.

## Who may do what

| Tick | Rung | Gives |
| --- | --- | --- |
| Open (`read`) | Viewer | the project; playing |
| Edit (`write`) | Participant | changing it |
| Read the Mac's Music folder (`music`) | Admin, people only | listing and reading sound files below the Music folder and below folders chosen on the Mac, choosing those and taking them back, never writing |
| Write tags into songs of the Music folder (`tags`) | Admin, people only | replacing the tag before the sound of an MP3 or FLAC file below the Music folder, after the person confirms; the sound is compared before and after |
| Use this Mac's mpv, ffmpeg and yt-dlp (`desk`) | Admin, people only | the player and radio, voices, MIDI and sound devices, the mixers of interfaces, streams, writing and converting songs, fetching them, looking songs, lyrics and sheet music up, having a song recognized, and setting the tokens for that |
| Work the studio and its sound (`use`) | Participant, agents only | the tools, over the open page and the player |
