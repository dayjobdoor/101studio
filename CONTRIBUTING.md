# Working on 101 Studio

What the parts do and who may use them: [docs/architecture.md](docs/architecture.md).

The repository is `101studio`; the plugin's own name stays `hotmilk.dj`, because the data of every studio is kept under it.

## Commands

Node 26.15.1 or later.

```sh
npm install --ignore-scripts   # Pi Roam and what the tests need; the studio itself needs nothing
npm run build        # studio/ -> studio.generated.ts; run it after every change below studio/
npm run check        # generated file current, names, types, Biome, pi-roam plugin check
npm start            # the studio without Pi, in the browser; STUDIO101_HOME=<folder> keeps the project elsewhere
npm run app          # the same as a Mac app: dist/101 Studio.app
npm run format       # Biome, writing its changes
```

Then Apply on Pi's Plugins page. It loads the page anew: not while a show is on.

## Tests

Take the first of these that can see the failure. A test in a browser is slow; it is for looks, real input, reloads and live sound.

```sh
npm run test:sound   # what the studio hears and computes, against known answers
WEBAUDIO=<folder with node-web-audio-api>/ npm run test:page   # the page's rules and offline sound, in jsdom
npm test             # the server, the view around the frame and the Mac's programs
npm run test:view    # the parts in Pi's own page, on a real Pi, in Chromium
npm run test:studio  # the page in WebKit (what the Mac app shows), then Chromium
npm run test:look    # every page and panel at five sizes, in Japanese and in English
WEBAUDIO=<folder>/ npm run test:quick   # `npm test`, sound and page together: before every change goes in
node scripts/test.mjs studio library    # only the files whose names have the word
```

- The browsers come with `npx playwright-core install webkit chromium`.
- `npm run test:view` finds no plugin in a folder whose path has a name that begins with a dot.
- A new test file goes into a suite of `scripts/test.mjs`, which stops when one is in none.
- `node-web-audio-api` is not a dependency of the repository: install it in a folder of its own (`npm install --prefix /tmp/webaudio node-web-audio-api`) and name that folder in `WEBAUDIO`, with the slash at the end (`/tmp/webaudio/`).
- `npm test` uses mpv, ffmpeg, the Mac's voices and Swift where they are installed, and passes over what is missing.
- Every test in `studio/test/` that drives a page has one of its own, so nothing needs putting back at its end; only `look.test.mjs` goes through all sizes on one. It fails on an error of the page too.
- A new page or panel goes into the lists of `look.test.mjs`.
- Where time is what a test is about, use the sound's clock (`session.sounds`) or one turned by hand (`testClock`, `heldThrough`), not a wait.
- A studio that is open on the same Mac sees the tests' MIDI port. The port has a name no controller map knows, and sends a control that works nothing there; keep it so.

## Texts

The page is written in Japanese. The build makes the English one from it, putting `studio/i18n/en.json` in the place of every Japanese text. A text without its English, or an English no text uses, stops the build. `null` keeps a text Japanese on purpose (what the MC says in Japanese). Texts outside the page are in `messages.ts`.

The guide is in both languages with the same sections: [docs/guide.md](docs/guide.md), [docs/guide.ja.md](docs/guide.ja.md). It names buttons as the page does.

## Where things are

| Path | What |
| --- | --- |
| `server.ts`, `web.tsx`, `worker.ts` | the plugin's facets: the server, Pi's page, and the workers of Pi's sessions |
| `contract.ts`, `project.ts`, `messages.ts`, `plugin.ts`, `pi-names.ts` | the kind and its versions; changes to the project; texts; names |
| `mac/` | what runs on the Mac: the player, ffmpeg and yt-dlp jobs, the Music folder, radio stations, voices, singing, live streaming |
| `mac/gear/` | MIDI and sound devices and control records (a Swift program compiled on first use), the mixers of audio interfaces |
| `agents/` | the tools for terminals and agents, the hub to the open page, the socket |
| `view/` | the view around the studio's frame, its messages and files, and the title bar and other parts in Pi |
| `standalone/` | the studio without Pi: its server, the page around the frame, what stands for Pi's packages, and the Mac app (`app/`) |
| `bin/101.mjs` | the `101` command |
| `studio/` | the studio's page, joined into one HTML file per language by `studio/build.mjs` |

Within `studio/`, a folder holds a feature's scripts and its HTML:

| Folder | What |
| --- | --- |
| `audio/` | analysis, synthesis and processing; most of it also runs in a worker |
| `dj/`, `daw/`, `sampler/`, `voice/`, `radio/`, `visuals/`, `home/` | the pages, with their fine settings; `home/` also keeps songs and their versions |
| `gear/` | controllers, outputs and headphones, routing, records, audio interfaces and their mixers |
| `harp/` | the harmonica: its notes, sheet music, practice and import |
| `casio/`, `korg/` | the electronic keyboard and the synthesizer, named after the real instruments they talk with (MT-40, microKORG): their sound, live and in clips, their pages, and the talk with real ones |
| `speaker/` | speaker design: drivers, cabinets, crossovers, graphs, drawings |
| `library/`, `project/` | songs, shelves and tags; the project and its keys, undo, project files, and turning clips into sound |
| `mac/`, `pi/` | the panels for the Mac's programs; requests, remote actions and the title bar |
| `shell/` | the page's frame: controls, keyboard, finder, styles, start-up, dialogs |
| `i18n/` | the English catalog and how the build applies it |
| `parts.mjs` | the order in which the scripts are joined |

The scripts share one scope instead of importing each other. What the page has in common with the view around it is a module in `view/` that `studio/parts.mjs` names in `SHARED`; the build joins it to the scripts without its `export`s. `studio/check-names.mjs` (part of `npm run check`) reports names that are undefined, defined twice or unused.

The pictures of the README are taken by `scripts/screenshots.mjs`.

After changing a scene of the visuals, renew its thumbnail: `npm run build && GPU=1 node studio/visuals/make-thumbnails.mjs && npm run build`.

Tests of the plugin lie beside what they test; those of the page are in `studio/test/`.
