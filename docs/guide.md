# Using 101 Studio

[日本語](guide.ja.md)

## One song, from start to finish

New here? Press "Make a song and play it" on Home. A reggae song is made on the spot and plays from its chorus; 1, 2 and 3 beside it are the two others made with it. "Keep working" takes it to the DAW.

The numbers under "Finishing the song" on Home are the steps. Start anywhere, go back whenever you like.

1. **Lyrics**: "Voice", then "Lyrics". The number at the left of a line counts what is sung. "Find rhymes" lists Japanese words that end like the line the cursor is in.
2. **Beat**: build one in the "Sampler" and press "To DAW". A one drop or steppers chosen under "Beat" starts at the tempo of its music. For a riddim you own, a song's "⋯" on the DJ page splits it in three.
3. **Melody and chords**: Tell "Compose" what you want, such as "sad night one drop, BPM 75", and choose one of three songs. One part of it can be made anew later. To build your own, "Add", "Chords" in the DAW places a progression with its bass. Humming becomes notes with "To MIDI" under "Voice", "Memos".
4. **Vocals**: "Voice" in the DAW counts to four and records over the backing. Wear headphones, so that the backing stays out of the voice. Below the timeline stand the words of the song's lyric, how loud you are, and a warning when it distorts. "Stop" plays the take back at once, and "Again" records from the same place. Pick the clip and press "Edit the voice" to change it note by note. "Fine" has pitch correction for all of it, and harmonies. Recording over the same place makes takes: swipe over the parts to use. "Guide vocal" on a melody clip sings your Japanese lyrics to try them out. "Polish the voice" cleans noise, pitch, level and tone in one go.
5. **Mix**: press a track's name under "Mix" for its exact values. "DUB" lets you drop parts and throw echoes live, and records the moves.
6. **Mastering**: press the automatic button in the master strip of "Mix".
7. **Export**: "Export" offers the formats. Files carry the song's name, which you change by pressing it at the left of the DAW's bar, and land in Music, "101 Studio". When one is written you can listen to it, show it in Finder or make a video.
8. **Video**: press "Visuals" at the top right. Pick a scene, colors and words, then "Video".

What you make is kept by itself with every change, and listed under "Your songs" on Home: ▶ plays a song right there, its name opens it in the DAW.

## Bringing your songs in

Press "Add" above the song list.

- **Choose a folder**: a window opens on the Mac for any folder, on a USB drive too. The songs are read in place, with those in the folders below it, and nothing is copied. The studio reads that folder and nothing above it, and changes no file there. "Remove" in the same window ends that.
- **A drive that is unplugged** loses nothing: its songs stay in the list, marked, with their cues and playlists, and play again once it is back. A song that is on a deck plays on.
- **Files** are copied into the studio. Drag them, or a whole folder, from Finder onto the page. In Chrome a dragged folder can't be read: choose it under "Add".
- **From rekordbox**: export the collection there in xml format, then choose that file under "Add" (or drag it onto the page). Playlists, cues, beat grids, stars and play counts come over for the songs the studio has; link their folder first. What you set in the studio is never written over. A saved loop becomes a cue where it begins. Where the tempo changes within a song, the studio follows the beats itself.

## Playing out

- **Drag a song** onto a deck, onto "Up next", onto a playlist, or to a place within one. Several marked songs go together. By the keyboard: arrows and Enter, or the buttons in the row.
- Nothing that sounds is replaced by accident. While both decks play, a double-click lines the song up, and it goes on the first deck that is free.
- Cmd+Z on this page takes back cues, beat grids and changes of playlists.

- "⋯" at the top right, then "Before you go on", checks the sound's delay and the analysis of your songs. Bluetooth speakers lag: always measure.
- "⋯" above the list, "Preview in this Mac's player", plays the next song on **another output** (V).
- "STEM" on the pads splits a song in about a minute while it plays. Do it ahead for the songs you plan to play.
- Close heavy apps.
- While a show, a broadcast or "Auto DJ" runs, a strip at the top says so, with the next song and the time until it.
- "Goes with this" above the songs shows only those near the playing song in tempo and key.

## DJ controllers and audio interfaces

- **The DDJ series**: connect one by USB and play. Its name shows under Devices at the top right, with a light for every touch. The first use takes a few seconds (and needs the Mac's developer tools).
- **Other MIDI devices**: under "Change assignments" choose an action, press Teach, and move a control. Keys without an assignment play the DAW's instrument while the DAW is open; while the Sampler is open, the sixteen notes from 36 play its pads.
- **The next song on headphones**: press the headphones under a fader. The first time you choose there how they are connected; Devices has the rest. With a DDJ or an interface choose Own outputs (on a Fireface UCX its front PH 7/8 is found by itself), with one output a splitter cable.
- **Recording input**: choose the device and channel under Devices, and check that sound comes in.

### An interface's sockets and mixer

"Interface" behind the plug at the top right. Any model that sounds on the Mac shows here, whoever made it.

1. When you connect one, "Play here" appears. It switches the output, the recording input and the headphones at once.
2. The sockets are on the left. For each output choose Speakers or Headphones, for an input "Record from". Where the model is known, the names are those printed on it; else those of its driver, or numbers.
3. The mixer is on the right. "Device controls" are the levels, gains, mutes and clocks the driver offers the Mac. A model that offers none is worked by its own knobs.

Makers' mixers can be worked from here too. 48 V is only shown, to be safe.

- **RME**: in TotalMix FX under Options → Settings → OSC choose 1, switch on In Use and Send Peak Level, and set port incoming 7001, port outgoing 9001 and the remote's IP 127.0.0.1; then Options → Enable MIDI / OSC Control.
- **Universal Audio Apollo**: nothing to set up once the UAD software is installed.
- **MOTU**: the UltraLite mk5 and, in part, the 828 (2024) of CueMix 5 show by themselves; for an AVB model enter its address.
- **Focusrite**: for a Scarlett (1st to 3rd generation) or Clarett that uses Focusrite Control, allow 101 Studio under Settings. Focusrite Control 2 of the 4th generation can't be reached yet.

## Playing with records (DVS)

Switch on "Play with records (DVS)" under Devices, and choose the device and an input for each deck. Once a record is read, its speed is shown. Records with a tone of 1 kHz work, as Serato's have.

- **Turntables** go to the inputs through a phono preamp; on a Fireface UCX to 5/6 and 7/8 at the back.
- The deck follows only how the record moves. Where the needle is set down is not read: go to another place in the song with the waveform or a cue.
- If no sound comes in, switch on Pi Roam under Privacy & Security → Microphone on the Mac. Without Pi Roam that is 101 Studio for the app, and Terminal for the studio in a browser.
- A Rane SL3 works if its Mac driver runs on your macOS, so that its name shows under Devices.

## Routing, as in TotalMix

The plug at the top right opens the mixer. Press an output's name in the lower row, and the faders above become the mix for that output alone.

- **Matrix**: every send at a glance; press for on and off.
- **Recording and stream**: the same as the speakers until a fader is moved there. Raise "Input" and switch it on to speak on a stream.
- **Talkback**: while held, the microphone goes to the headphones and the other outputs, and the speakers are turned down.
- **Snapshots**: press Keep and a number to save, a number alone to recall.

## Tags, ratings and loudness

- **Tags**: press a song's "⋯", then "Look up tags online", and choose an answer: it fills in the fields and the cover. "Save" keeps them in the studio alone. "Write to file too" also writes them into an MP3 or FLAC file; the sound stays as it is. For a song in a folder, "Restore the file's tags" takes the writing back; pressed again, it brings back the tags from before the studio wrote any (up to 2 GB of them are kept).
- **Discogs too**: press "Discogs" and enter a token of your own, made at Discogs. It stays on this Mac, in a file only you can read. The environment variable `DISCOGS_TOKEN` works as well.
- **Another format**: "Convert losslessly" under a song's "⋯" makes a copy as FLAC, ALAC, AIFF or WAV in "101 Studio" in your Music folder. The song's own file stays as it is. "Lossless MP3 Gain Copy" makes a copy of an MP3 brought near the "Target loudness" of "Even loudness", in steps of 1.5 dB and without encoding it anew. The song's loudness must have been measured first.
- **What is playing?**: open "⋯" above the song list, "Find out what is playing", and press "Listen via Mic (8s)". Your own songs are searched first. If none matches, and after asking you, up to 12 seconds of the sound go to AudD. It can be tried without a token. "Search YouTube" then looks for the song that was found.
- **Ratings**: press the stars and the heart in the list. A play is counted once half of a song, or thirty seconds of it, was heard; "⋯" lets you correct it.
- **Several at once**: Cmd-press songs (Shift for a row of them), and change tags, ratings and playlists in the bar that appears.
- **Columns**: "⋯" above the list, then "List columns", chooses them. Press a heading to sort.
- **Even loudness**: "⋯" above the list. Only the volume of each whole song goes up or down, so nothing is compressed. "Loudest level no song clips at" makes all of them exactly equal.

## Playing with a band

Open "Band Session" on Home, or "Session" in the DAW, choose a genre and press "Start session". Drums, bass, chords and lead can each be muted, play lighter or hotter, and change their instrument. Play along on the keys below, or on the computer's row from A. "Send to DAW" lays the four players as tracks of four bars that you can change. What you played yourself is not among them.

## Playing on the whole screen

Press "Play" beside "Keys" at the top of the DAW. In a narrow window it is "Add", then "Keyboard mode".

- **Piano** has two manuals, from Z and from Q; **Scale** only the notes of the key; **Chord** a chord on every key.
- Space holds the notes, Enter plays the backing, Shift + Enter records.
- **Arpeggio** plays the held notes in turn, on the beat while the song plays.
- **Step entry** puts what you play one after another; → is a rest, Backspace goes back.
- Choose a melody clip and play the song: its notes fall onto the keys, and turn green when you hit them.

## Voice training

"Voice", then "Voice training" shows the whiteboard of a rehearsal room.

1. "All, from the top" goes down its lines, ten times each: じゃじじゅじぇじょ, ぎゃぎぎゅげぎょ, びゃびびゅべびょ, the rows from ら to ぱ, and 生むぎ 生ごめ 生たまご. Press a line to practise only that one.
2. The syllable to say lights up on the beat. In the first two rounds the Mac's voice speaks along.
3. With a microphone it hears which syllables are missing, weak, early or late, scores each round and says which one to mind. It can't tell whether a sound was pronounced right. し and す are often only breath, and may count as missing.

The speed is 2 to 9 syllables a second, and "Faster and faster" adds a little each round. "Rewrite" makes the lines and how often your own. "Pitch" has scales, long tones and the measuring of your range.

## Harmonica and sheet music

Press "Play the harmonica" on Home, or "Harmonica" under "Voice", and choose your harmonica and its key. A tune is moved to where it is easiest to play and gets tabs under its notes.

- "+4" is hole 4 blown, "−4" drawn, and each "'" a half-step bend.
- "Wait" goes on only when the right note sounds; "In time" scores you against a click.
- "Import sheet music" adds files or addresses of music you may use. Transposing, harmonicas that suit the tune, and saving are under "Sheet".

## Playing the electronic keyboard, and connecting a real one

Open "Devices" at the upper right, then "Electronic Keyboard": small keys with a backing that plays along.

![The electronic keyboard](images/keyboard.en.jpg)

**The simulator**

- "Dancehall" starts the rock rhythm and its bass at 84 BPM.
- The rhythm and the tone memory are slide switches, the orange button is synchro / fill-in, the grey one start / stop. "rhythm / bass volume" is for both, rhythm and bass.
- On the computer's keys, A to ; is the keyboard, 1 to 0 the bass, Space starts and stops. On a MIDI keyboard the keys from 48 up are the keyboard, those below the bass.
- Choose a tone from the 22 below. To choose on the keys, switch "mode" to set and press the white key under a name; held a little longer, it is heard. A black key chooses silence. Each of the four memories holds one tone.
- "synchro / fill-in", while nothing runs, waits for the next bass key, and the bass then plays by itself. With start / stop it does so only while "Bass plays along" is on. While the rhythm runs, it breaks it up until the bar ends, with the bass drum and the snare in turn.
- While the bass plays by itself, a held bass button repeats the first bar; let go, the second answers it.
- Switched off and on again by "power", its memories are as they were built.
- "LINE OUT (RCA)" below passes on the sound as it was measured of a real one. All else there is seasoning: "Built-in 10cm Speaker", "Drive", "Dub Echo" and "Spring" are set by ear, not measured. "Pitch Trim" also moves what is sounding.
- "Switches some owners add" are functions that only instruments with a switch added inside have.
- "Lay this backing in the DAW" turns drums and bass into notes you can change. "Play this tone in the DAW" lets you play and record it. The DAW's list of sounds has the same ones; the "rhythm bass" dies away by itself, however long the note is.

**A real one**: Casio's Casiotone MT-40 can be connected. One that had a MIDI OUT added becomes a keyboard for the simulator, and for the DAW's instruments, once it is connected to a MIDI interface. If it sounds at another height, press "Match the keys" and then its lowest key. For its sound, connect LINE OUT (RCA) to a line input of the audio interface, choose the input and press record. Stopped, it is on the timeline, and an empty song can take its tempo. As it left the factory an MT-40 has no MIDI, and the studio can't play it.

The sound is computed from numbers measured in recordings of an MT-40, [CasioMT40ForBitwig](https://github.com/seiporangen/CasioMT40ForBitwig). No recording is in here. It is no product of Casio's, nor affiliated with it. How long sustain rings and the vibrato don't show in those recordings and are guesses.

## Playing and programming the synthesizer, and connecting a real one

Open "Devices" at the upper right, then "Synthesizer".

![The synthesizer](images/synthesizer.en.jpg)

**Front panel**: a synthesizer of two timbres, with a vocoder and an arpeggiator.

- **Choosing a sound**: the dial "PROGRAM SELECT", "SIDE" and the keys 1 to 8 of "PROGRAM NUMBER" choose one of 128. The sounds are this studio's own. To choose by name, use the list under the panel.
- **Changing it**: right after that the five knobs are CUTOFF, RESONANCE, EG ATTACK, EG RELEASE and TEMPO. Turn an "EDIT SELECT" dial, or press a line of the tables, and they are the five of that line. The blue display shows the value; "ORIGINAL VALUE" lights where it is the stored one.
- **Layers**: "TIMBRE SELECT" chooses the timbre to edit. Held for two seconds, both are edited as one.
- **Saving**: press "WRITE", choose a place, press "WRITE" again. "SHIFT" cancels.
- **The arpeggiator**: "ON/OFF" starts it. While "ARPEG. A" or "ARPEG. B" is chosen, the keys 1 to 8 switch its steps.
- **The vocoder**: press "Use the microphone" and speak while you play. "FORMANT HOLD" freezes the voice as it is. Use headphones.

Press "SHIFT" and then another key for these. A key that blinks carries it out; "SHIFT" cancels.

| Then press | What it does |
| --- | --- |
| 1 | copies a timbre from another sound (of a vocoder: puts the levels of its eight bands back) |
| 2 | swaps the two timbres (of a vocoder: puts its bands back to the middle) |
| 3 | begins anew |
| 4 | which kinds of MIDI are sent and heard |
| 5 | the MIDI number of a knob |
| 6 | sends this sound to a real one (1Pg), or writes all 128 (Prg), the settings of the whole instrument (gLb) or both (ALL) into a file |
| 7 | brings the sounds back that it came with |
| 8 | forbids writing |
| UP or DOWN | moves a value by one. UP and DOWN in quick turn bring back what it was |
| TIMBRE SELECT | lets one timbre be heard alone |
| SIDE | changes to the other EDIT SELECT |
| ARPEGGIATOR | plays demo songs |

**Every dial**: the same sound with all its dials in sight. A double click puts one back.

On the computer's keys, A to ; is the keyboard, Z and X shift the octave. A MIDI keyboard works too. "Keep this sound" puts it on the list. "Play this sound in the DAW" lays a clip with it; its arpeggio and echo follow the song's tempo.

**A real one**: KORG's microKORG can be connected. Connect both MIDI IN and OUT. Its keys, wheels and knobs then work the simulator. "Load all its 128 sounds" puts yours into the 128 places here. A sound you send with "Send this sound to it" stays only once WRITE is pressed twice on the instrument. SysEx files (.syx) can be loaded and saved.

So that sounds can be exchanged, the dials' ranges and the MIDI follow the microKORG's published papers. The sound engine, the waves and the 128 sounds are this studio's own, so it does not sound like the real one. It is no product of KORG's, nor affiliated with it. The knobs move by themselves to the value they stand for, and AUDIO IN is one microphone.

## Designing a speaker

Press "Build a speaker" on Home, or "Speaker design" under "⋯" at the top right: an example is already there.

1. Under "Drivers", press "Choose a unit" and take one from the list of FOSTEX, JBL and YAMAHA. For another, give "Read a page" the address of its maker's page or PDF, or put its specifications into "Paste". With a unit for the bass, the cabinet's size, tuning and port are fitted to it too.
2. Under "Cabinet", choose a kind of box and press a suggestion. A port can be round, oblong or a slot, and "Make it wide enough to be quiet" finds its width. Its length allows for the box's depth and shape, the port's place in it and the nearness of the back; "How the length was worked out" shows it line by line. For the wadding you enter how much of the box it fills and read its weight and thickness.
3. Under "Crossover", set the crossover frequency.
4. "Results" lists what to check, a second working-out by other ways, what to buy, amplifier and cable, and the exports.

**Start from a JBL or ALTEC cabinet**: "+" (new design) offers the first ones for the home (C34, C36, C38, C40), those for stage and theater (4507, 4508, 4518, 4520, 4530) and the 43 series (4311A, 4331A, 4333A, 4341, 4343, 4344, 4345, 4350B, 4355), and ALTEC's DIG and DIG mkII. They hold the outer measures, volume, tuning and crossovers that were published and are no copies of drawings. What was never published is worked out, and where a driver of the time has no published figures, a close one takes its place: "The cabinet it began as" under "Results" says which. Vented ones may come out shallower than the real ones, as the depth follows from the volume (362 mm for the 4343's 435). The DIG's driver, the 409B, is worked out as the later 409-8D: by ALTEC's figures it rises around 110 Hz and makes about 91 dB, not the 100 of the catalog. Back-loaded horns are a rough calculation.

**Start by Nagaoka's rules**: press "+" (new design), choose a driver in the lower part and press "Back-loaded horn" or "Resonance pipe". That makes the cabinet, its boards and the cutting plan from boards of 1820×910 mm. The measures come from Tetsuo Nagaoka's published formulas; they are not his own drawings. The guides differ on some values, so it starts in the middle of their range. The numbers in the section and "The way through the ducts" under "Size" let you check each duct.

**Amplifier and cable**: from "How loud you listen" and "Listening distance", "Results" works out the watts needed and names amplifiers that fit. The cable starts as 3 m of CANARE 4S8; change its length and you read whether it is enough or which size to take. Nothing has to be filled in. "Matrix connection" is the wiring for two drivers that play only what left and right differ by.

The list has what the makers publish. Figures with a dashed edge are not published: they are worked out from others, or estimated. YAMAHA's single units come from old catalogs that give Qts only, so their Qes and Qms are estimates. For a box that matters, work with measured figures.

The tuning and crossover lines in the graph can be dragged, and "Keep line" lets you compare with what you had before. All values are calculated: try on a small scale first, and measure impedance and sound once it is built. Scoops, front horns and lines are estimates. Back-loaded horns and resonance pipes are worked out duct by duct, but without wadding and the boards' own sound.

Before you cut any wood, read "Things to check" under "Results". If you set all three sides yourself, see in the design sheet that "Volume of the design" and "Volume as built" agree. After you switch on or change the baffle step correction, press "Match levels" again. If the design sheet lists a subsonic filter under "What the results take for granted", put it before the amplifier: without it the cone may move too far.

## Going back to an earlier version

Undo (Cmd+Z) says what it took back, and stays within the song that is open. "Versions" goes further back.

While you change a song, a version is kept every ten minutes. "Versions" on Home lists them; press one to go back. The song as it was is kept too. Press Cmd+S at moments that matter and give the version a name: named versions are never removed by themselves.

## Visuals

Press "Visuals" at the top right. Pick a scene from the row below, and colors, motion and quality under "Look". "Save this look" keeps them under a name. "Auto" changes the scene every few bars; the round marks in the row choose which scenes take part.

Keys: `,` `.` scenes, `/` auto, `L` next look, `F` full screen, `H` hide the controls, `Esc` close.

## Planned sets and mixes

"⋯" above the song list, then "Pick songs automatically", picks and orders songs for a length and a curve. Change the order by hand. "Play in this order" starts at once; "Make one mix" writes a file, with a track list and a CUE file beside it. An hour takes some minutes.

## Going live

"Go live" on the Radio page. Try "To a file (rehearsal)" first. For YouTube and others, enter the server's address and the stream key; the key is never saved. Streaming other people's songs needs permission from the rights holders.

## A natural voice for the MC

Choose "Add natural voices" in the voice list of the Radio page. It fetches about 380 MB, and from then on works on the Mac alone.

## A real singing voice (VOICEVOX)

Open the free [VOICEVOX](https://voicevox.hiroshiba.jp/) app and choose a singer in the editor of a sung melody. Changing a note has only its phrase sung again. The vibrato is the singer's own; the knob adds to it. Publishing a song needs the credit "VOICEVOX:singer's name", and each singer has terms of use.

## Lyrics in time

"Sing" shows the words large, and "Record a voice" there records you as in the DAW. "Follow the song" plays the DAW's song: press Space as each line begins. The timing lights up the lyrics as you sing, and is used on the visuals and in LRC files. A line written later has no time; the view says how many there are, and "Time it again" gives them one.

## Finding things

Cmd+K, or "Find" at the top, looks through pages, actions, songs, notes and the help, by name or by words such as "record my voice"; Enter opens one. What is not found can be asked of Pi.

## Keys on every page

- **Cmd+1 to Cmd+6** change pages. A browser keeps these for its tabs: press Ctrl+1 to Ctrl+6 there.
- **Space** plays and stops what the page is about. On the DJ page it pauses the decks that play, and plays them on.
- **Cmd+S** keeps a version of the song.

## Knobs and numbers

Shift makes any knob 10 times finer. Press its name, or right-click, to type a number. Double-click for the default.

## With Pi

- Press "Ask Pi", write what you want, and "Hand to Pi": it goes into Pi's message box, where you can still change it. Beside a conversation, it goes into that one.
- In any session, `@101 Studio` tells Pi what is playing and lets it work the studio: "@101 Studio play some dub", "make a one drop in A minor", "write the MC's script for tonight".
- Leave the studio while it plays: the song stays in Pi's title bar with pause and next. Press its name to come back. A silent studio is closed after two minutes out of sight, but not while it records or makes a file.
- Agents never have more than you give them. To keep a session's agents away from the studio, change their role on 101 Studio in its Share.

## Without Pi Roam

The studio runs by itself in a browser or as a Mac app ([how to start it](../README.md#start)). Everything on its pages works. What differs:

- **Ask Pi** works here too, without Pi Roam. It uses the `pi` program of this Mac ([pi.dev](https://pi.dev)) with your sign-in and your usual model, so your usual costs apply. Your request goes into the box beside the studio; press Send (or click the box and press Enter), and Pi works the studio and answers there. ✕ closes the talk, and the small "Pi" at the right edge opens it again. Pi gets the studio's tools only: no files, no terminal. The talk is forgotten when the studio ends, and when Pi stops by itself: the talk then says that Pi begins anew.
- **Only in the Mac app**: the media keys, a headphone's button and the Control Center play, pause, stop and skip. Songs come in by "Open With" in the Finder, dropped on the icon in the Dock, or by File, "Open Songs…" (⌘O). Exports go to Downloads; File, "Show Last Export in Finder" leads there.
- **One person, one window.** Nobody else can open it. A second one asks before it takes the studio from the first.
- **Quitting ends the music.** The app asks first while something plays, while you record in the page, while the Mac records or streams a show, and while a file is made (an export, a mix, a video). Reload asks the same. A show that is being recorded to a file is written to its end as the studio quits (it waits up to 20 seconds). A recording in the page is lost when you quit: stop it first.
- **On a Mac that others use too, use the app.** What a browser keeps (your songs and recordings) belongs to the studio's address, not to its key: while the studio is off, a program of another person of that Mac on the same port could read it when you open that address.
- **Songs are not shared with Pi's studio.** To hand one on, export the project there and open the file here. Sound files are not in it: add those again. Folders of the Mac's Music work in both once linked.
- **The browser and the app share the project in work.** Sound files you add, recordings and the contents of your songs stay in the one you added them in.
- **In Safari, use the app instead**, or another browser: Safari may delete what a page keeps, your songs and recordings too, when you have not opened it for a week of using Safari.
- After the studio in a terminal was ended and started again, use the page it opens. The old one no longer works.
- `?lang=en` or `?lang=ja` after the address chooses the language in a browser.

Run only one of the two while you use a controller or an interface: both would act on it.

## When something is wrong

| What happens | What to check |
| --- | --- |
| No controller shows, or the MC is silent | After logging in to the Mac again, quit Pi completely and open it again |
| Can't record a voice | System Settings, Privacy & Security, Microphone: turn Pi Roam on (without it: 101 Studio, or your browser) |
| The sound breaks up | Close heavy apps. For the visuals, lower "Quality limit" in their settings |
| No export, no radio | Are mpv and ffmpeg installed? |
| YouTube won't open | YouTube sometimes asks for a sign-in. It differs by song |
| No sound for a song on another Mac | Audio stays in the browser it was added in. Export WAV or FLAC and move that |
