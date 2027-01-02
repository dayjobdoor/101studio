# 101 Studio

**A whole music studio in one window, for the Mac.** Make a song, DJ, play a synth, warm up your voice, run a radio show and cut the video, without leaving it. It was made for reggae and dancehall, and plays anything.

It runs in a browser or as a Mac app, and as a plugin of [Pi Roam](https://pi.dev), where an AI agent can work the studio with you. In English and Japanese. [日本語](README.ja.md)

[![101 Studio, sped up. Press it for the film with sound (1 minute)](docs/images/demo.en.webp)](https://cdn.jsdelivr.net/gh/dayjobdoor/101studio@main/docs/demo.en.mp4)

▶ [The film with sound (1 minute)](https://cdn.jsdelivr.net/gh/dayjobdoor/101studio@main/docs/demo.en.mp4)

- **A song in one press.** It writes a reggae song and plays it. Every note, drum and word is yours to change.
- **Instruments to play at once.** An electronic keyboard with drums and bass that play along, and a synthesizer with a vocoder and 128 sounds of its own.
- **From the first word to the video.** Lyrics, takes, mix, mastering and fourteen scenes that hear each drum.

## Start

Every way needs a Mac, and all of them give you the same studio.

| Way | For | Needs |
| --- | --- | --- |
| [The browser](#in-the-browser) | a first look | [Node.js](https://nodejs.org) 26.15.1 or later |
| [The Mac app](#as-a-mac-app) | everyday use | that, macOS 15 or later, and the Xcode Command Line Tools |
| [Pi Roam](#in-pi-roam) | working with an AI agent | Pi Roam 1.10 or later, running on a Mac |

### In the browser

```sh
node --version                 # must say v26.15.1 or later
git clone https://github.com/dayjobdoor/101studio.git
cd 101studio
node bin/101.mjs studio        # opens the studio in your browser
```

There is no `npm install`. Ctrl+C in the terminal ends it. If no page opens, paste the address the terminal shows, `http://127.0.0.1:4101/#key=…`, with its key. If another program uses that port, choose one with `--port 4200`.

### As a Mac app

In the folder you got above:

```sh
xcode-select --install         # unless you have the Xcode Command Line Tools
node standalone/app/build.mjs  # makes dist/101 Studio.app
open "dist/101 Studio.app"
```

Move the app to your Applications folder if you like. It answers the media keys and the Control Center, and opens songs from the Finder or dropped on its icon in the Dock. Make it with a Node.js from nodejs.org, mise, fnm or nvm: Homebrew's can't be put into an app. The app is signed for the Mac it was made on; for another Mac, make it there.

### In Pi Roam

[Pi Roam](https://pi.dev)'s server has to run on a Mac, and you have to be an owner of that Pi.

1. Press ⌘K, open "Plugins", and press **Add plugin**.
2. Enter this as the source, and press **Look up**:
   ```
   git:github.com/dayjobdoor/101studio
   ```
3. It shows "101 Studio". Press **Install**. A plugin runs on your Mac with access to all of your Pi's data; [docs/architecture.md](docs/architecture.md) says what this one does.
4. Open "Coding" on Home, and press "101 Studio" in the list on the left. In any session, write `@101 Studio` to ask Pi for something.

With the `pi-roam` command, a terminal does it too:

```sh
pi-roam plugin install git:github.com/dayjobdoor/101studio          # can be updated to newer versions
pi-roam plugin install git:github.com/dayjobdoor/101studio@v0.2.1   # stays on this version
```

### Updating and removing

| | Update | Remove |
| --- | --- | --- |
| The browser | `git pull` in the folder | delete the folder |
| The Mac app | `git pull`, then make it again | delete the app |
| Pi Roam | **Check now** on the Plugins page, or `pi-roam plugin update` | **Remove** in 101 Studio's view on the Plugins page |

Your songs and settings stay. The browser's and the app's project is in `~/Library/Application Support/101 Studio`; sound files you added and recordings are in that browser or app.

## What is in it

![The DAW](docs/images/daw.en.jpg)

| | |
| --- | --- |
| **DJ** | Two decks with sync, key lock, slip, hot cues, loops and effects; stems; songs from any folder or USB drive; playlists, cues and beat grids from rekordbox; previews on another output |
| **DAW** | Songs composed from a few words, a band to jam with, piano roll, chords, automation, EQ and compressor, a dub desk, auto mastering, MIDI in and out, earlier versions of a song |
| **Sampler** | 32 pads, four patterns that chain, rolls and chance, chopping at the hits, resampling, keeping what you just played |
| **Voice** | A lyric book that counts syllables and finds Japanese rhymes, takes, note by note pitch editing, harmonies, melodies sung by VOICEVOX, harmonica practice with sheet music |
| **Voice training** | A rehearsal room's whiteboard: lines of syllables, ten times each, to a beat. It hears which one is missing, weak or late |
| **Synths** | A synthesizer of two timbres, which can exchange its sounds with a KORG microKORG, and an electronic keyboard with a backing; a Casiotone MT-40 can be recorded |
| **Radio** | Internet radio, an MC that talks between songs, live streaming and recording |
| **Visuals** | Fourteen scenes, 3D lyrics, music videos wide, tall or square |
| **Gear** | DDJ and other MIDI controllers, control records (DVS), a mix for each output, an interface's sockets and mixer |
| **Speakers** | Loudspeaker design: drivers, cabinet, crossover, cutting plan; JBL and ALTEC cabinets and Nagaoka's back-loaded horns to start from |

![The synthesizer](docs/images/synthesizer.en.jpg)

| Voice training | Speaker design |
| --- | --- |
| ![Voice training](docs/images/training.en.jpg) | ![Speaker design](docs/images/speaker.en.jpg) |

![The scene "Sound system"](docs/images/soundsystem.jpg)

![The other scenes](docs/images/scenes.jpg)

How to use it: [docs/guide.md](docs/guide.md). What changed: [CHANGELOG.md](CHANGELOG.md).

## Not tried on real gear yet

These were made from documents and from what others found, and tested against stand-ins only. They may not work, and reports are welcome:

- the mixers of Universal Audio, MOTU and Focusrite interfaces
- control records (DVS), whose reading was written anew
- sending and loading sounds with a real microKORG, and recording a real MT-40
- playlists from a real rekordbox export

## More with these

| Program | Adds | Install |
| --- | --- | --- |
| mpv | previews on another output, radio, the spare player | `brew install mpv` |
| ffmpeg | MP3, FLAC and other exports, videos, more file formats | `brew install ffmpeg` |
| yt-dlp | playing and fetching by URL or song name | `brew install yt-dlp` |
| Xcode Command Line Tools | controllers, interfaces and control records | `xcode-select --install` |
| [VOICEVOX](https://voicevox.hiroshiba.jp/) | melodies sung with a real singing voice | its own installer |
| [pi](https://pi.dev) | "Ask Pi" without Pi Roam | see its page |
| uv | natural Japanese voices for the MC (about 380 MB, added from the radio page's voice list) | `brew install uv` |

## Your files stay yours

Songs, recordings and projects stay on your Mac and in your browser. The studio reaches out only for radio, for songs and sheet music you ask for by URL or name, for the tags, covers and lyrics you look up, for a search on YouTube, for the name of a song you hear, for what you ask Pi, for a stream you start and for voices you add, and each only when you start it. A search sends the words to look for, and your token where a service needs one. More than that goes out in three cases: what you ask Pi or another agent goes, with what it looks up in the studio, to the provider of its model; a stream sends its sound, and its picture if you choose, to the server you name; and when a song you hear is none of yours, up to 12 seconds of the sound go to AudD. The studio asks before the first time, each time it is opened. [Where it goes](docs/architecture.md#what-goes-out) is listed. Stream keys are never saved. Tokens for Discogs and AudD lie on this Mac in a file only you can read. Your song files change only when you press "Write to file too" (or "Write to the song files too" for loudness), and then only their tags. Fetch only your own songs, or ones you are allowed to save.

## With Pi, a terminal, or another agent

- **Pi Roam**: name `@101 Studio` in any session, and Pi knows what plays and can pick songs, compose, edit, run the show and export. The music goes on while you work elsewhere.
- **A terminal**: `node bin/101.mjs help` lists what works.
- **Other agents** get the same tools over MCP: for Claude Code, `claude mcp add 101studio -- node <path>/bin/101.mjs mcp`.

## Working on it

[CONTRIBUTING.md](CONTRIBUTING.md) has the commands and the map of the code, [docs/architecture.md](docs/architecture.md) how the parts work together and who may do what. Report a vulnerability as [SECURITY.md](SECURITY.md) says.

## License

[MIT](LICENSE), by 101. The bundled track "123" (`assets/123.mp3`) is a song of 101's own and under the same license. What comes from others is named in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). The programs and voices you add have licenses of their own.

Casio, Casiotone, KORG, microKORG, JBL, ALTEC, FOSTEX, YAMAHA, Serato, rekordbox, Pioneer DJ, RME, Universal Audio, MOTU, Focusrite and other names belong to their owners. This project is not affiliated with any of them, nor endorsed by them.
