# Third-party notices

101 Studio is under the [MIT license](LICENSE). No library is bundled with it, but some short pieces of code follow other people's, and some facts come from their work. They are named here with thanks.

## Data with a license of its own

**Channel maps of audio interfaces** (`studio/gear/known-interfaces.js`, the entries marked `A`) follow [alsa-ucm-conf](https://github.com/alsa-project/alsa-ucm-conf), under the BSD 3-Clause License:

> BSD 3-Clause License
>
> Copyright (c) 2019, Advanced Linux Sound Architecture (ALSA) project
> All rights reserved.
>
> Redistribution and use in source and binary forms, with or without
> modification, are permitted provided that the following conditions are met:
>
> 1. Redistributions of source code must retain the above copyright notice, this
>    list of conditions and the following disclaimer.
>
> 2. Redistributions in binary form must reproduce the above copyright notice,
>    this list of conditions and the following disclaimer in the documentation
>    and/or other materials provided with the distribution.
>
> 3. Neither the name of the copyright holder nor the names of its
>    contributors may be used to endorse or promote products derived from
>    this software without specific prior written permission.
>
> THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
> AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
> IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
> DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
> FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
> DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
> SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
> CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
> OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
> OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

## Code that follows others

| Part | Source | Notice |
| --- | --- | --- |
| The loudness filter (`studio/audio/loudness.js`) | [libebur128](https://github.com/jiixyj/libebur128) | Copyright (c) 2011 Jan Kokemüller, MIT |
| The tones of a film (`studio/visuals/post-shaders.js`) | [Minimal AgX](https://iolite-engine.com/blog_posts/minimal_agx_implementation), after Troy Sobotka's AgX | Copyright (c) 2024 Missing Deadlines (Benjamin Wrensch), MIT |
| The curve between points (`post-shaders.js`, `scenes/whirl.js`, `scenes/sound-system.js`) | [Catmull-Rom in nine looks](https://gist.github.com/TheRealMJP/c83b8c0f46b63f3a88a5986f4fa982b1) | Copyright (c) 2019 MJP, MIT |
| Smooth edges (`post-shaders.js`) | [glsl-fxaa](https://github.com/mattdesl/glsl-fxaa) | Copyright (c) 2014 Matt DesLauriers, MIT; Copyright (c) 2011 Armin Ronacher, BSD 3-Clause (below) |
| Fine detail (`post-shaders.js`) | [FidelityFX CAS](https://github.com/GPUOpen-Effects/FidelityFX-CAS) | Copyright (c) 2020 Advanced Micro Devices, Inc., MIT |
| Noise with its slopes, distances to solid shapes and the smooth joining of them (`studio/visuals/scenes/`) | [Inigo Quilez](https://iquilezles.org/articles/) | Copyright (c) 2017 Inigo Quilez, MIT |
| The light of the beam (`scenes/oscilloscope.js`) | [woscope](https://github.com/m1el/woscope) | Copyright (c) 2015 Igor Null, Chad von Nau, MIT |
| The filters that halve a rate (`studio/korg/mk-engine.js`) | [HIIR](https://github.com/iPlug2/iPlug2/blob/master/IPlug/Extras/HIIR/PolyphaseIIR2Designer.cpp) | Copyright (c) 2005 Laurent de Soras, WTFPL 2 |
| Three icons (`studio/shell/controls.js`) | [Tabler Icons](https://github.com/tabler/tabler-icons), [Lucide](https://github.com/lucide-icons/lucide) | Copyright (c) 2020-2026 Paweł Kuna, MIT; Lucide, ISC (below) |

### The MIT license, for everything marked MIT in this file

> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.

### The BSD 3-Clause license of the smooth edges

> Copyright (c) 2011 by Armin Ronacher.
>
> Some rights reserved.
>
> Redistribution and use in source and binary forms, with or without
> modification, are permitted provided that the following conditions are
> met:
>
> * Redistributions of source code must retain the above copyright
> notice, this list of conditions and the following disclaimer.
>
> * Redistributions in binary form must reproduce the above
> copyright notice, this list of conditions and the following
> disclaimer in the documentation and/or other materials provided
> with the distribution.
>
> * The names of the contributors may not be used to endorse or
> promote products derived from this software without specific
> prior written permission.
>
> THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
> "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
> LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
> A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
> OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
> SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
> LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
> DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
> THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
> (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
> OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

### The ISC license of Lucide

> Copyright (c) 2026 Lucide Icons and Contributors
>
> Permission to use, copy, modify, and/or distribute this software for any
> purpose with or without fee is hereby granted, provided that the above
> copyright notice and this permission notice appear in all copies.
>
> THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
> WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
> MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
> ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
> WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
> ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
> OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

## Protocols learned from others

The makers of these interfaces don't document how their mixers are spoken to. What is known was found and written down by others; the code here is our own.

| Mixer | Source | License |
| --- | --- | --- |
| Universal Audio (`mac/gear/desk-ua.ts`) | uad-console-mcp, Copyright (c) 2026 Phil Woolley | MIT |
| MOTU CueMix 5 (`mac/gear/desk-cuemix.ts`) | motu-volume-controller, Copyright (c) 2026 sho | MIT |
| | motu-monitor-control, Copyright (c) 2026 licanccc | MIT |
| | CueMix-Bridge, Copyright (c) 2026 RadekPilich | MIT |
| | ultralite-mk5-lib (facts only) | none given |
| MOTU AVB (`mac/gear/desk-motu.ts`) | MOTU's "AVB Datastore API"; motu_server, Copyright (c) 2024 Chris Johnston | MIT (motu_server) |
| Focusrite (`mac/gear/desk-focusrite.ts`) | scarlett-midi-remote, Copyright (c) 2026 Scarlett MIDI Control contributors | MIT |
| | companion-module-focusrite-clarett, Copyright (c) 2026 Linus Wileryd | MIT |
| | Focusrite-Midi-Control (Radu Varga), Focusrite-Control-API (Mathieu2301), facts only | |

## Instruments and loudspeakers

- **The electronic keyboard** (`studio/casio/`), after the Casiotone MT-40: the levels of its partials, its envelopes and its rhythms were measured from recordings of a real one that Henrik Tronslin Seip published as [CasioMT40ForBitwig](https://github.com/seiporangen/CasioMT40ForBitwig). That repository names no license, so nothing of it is copied here: no recording, no part of one and no preset. What is here are numbers measured from them, and the sound is computed from those numbers. What its switches do follows photographs, Casio's flier of 1981 and the notes at [Table Hooters](http://weltenschule.de/TableHooters/). Its service manual, as quoted there, and Casio's patent US 4561338 were used to check the result. The "rock" rhythm is the pattern Hiroko Okuda wrote; Casio says that the rhythms and tones of its keyboards [may be used for recordings](https://casiosupport.zendesk.com/hc/en-us/articles/360004424492--Does-Casio-own-the-copyrights-to-rhythm-or-tone-presets-). The name, the badge and the colours are our own.
- **The synthesizer** (`studio/korg/`) exchanges its sounds with a KORG microKORG: parameters, ranges and messages follow KORG's published owner's manual and "microKORG MIDI Implementation" 1.4. Its sound engine, its waves, its programs, its name and its colours are this project's own.
- **Loudspeaker units and cabinets** (`studio/speaker/`): figures from the makers' data sheets and from the catalogs written down at [audio-heritage.jp](https://audio-heritage.jp/). No drawing is copied. The rules for back-loaded horns are Tetsuo Nagaoka's, as quoted at minor-audio.com, kanon5d.web.fc2.com and audifill.hatenablog.com, and from FOSTEX's sheets. The figures of ALTEC's 409-8D are from its Technical Letter 267B, by way of alteclansingunofficial.nlenet.net. Cables and amplifiers are from the pages of CANARE, FOSTEX, DENON, Yamaha and Crown.

## Other sources

- **Names of sockets** not marked `A`: the manuals and help pages of RME, Focusrite, MOTU, Universal Audio, Audient, Arturia, TASCAM, Roland and PreSonus.
- **TotalMix FX**: RME's table of OSC commands, version 1.96, and its formula for the faders.
- **rekordbox**: AlphaTheta's published list of its XML format.
- **Harmonica tunes**: melodies in the public domain, checked against scores on Wikipedia and Wikimedia Commons, and one phrase of our own.
- **Methods**: the key profiles of Krumhansl and Kessler (1982), Paul Kellet's pink noise filter, Daniel Ellis' beat tracking, Jos Stam's fluids, the model of Gray and Scott, Jorge Jimenez' interleaved noise, and Chris Wellons' integer hash (in the public domain).

## Public web APIs queried at runtime

Track metadata, artwork, lyrics, audio recognition, and radio directory searches optionally query public endpoints (iTunes Search API, MusicBrainz / Cover Art Archive, Discogs API with user-supplied token, LRCLIB, lyrics.ovh, AudD API, Radio Browser) over HTTPS. None of their data or code is bundled in this repository; each service is subject to its own terms of use.

## Programs you may add

mpv, ffmpeg, yt-dlp, VOICEVOX, AivisSpeech, uv and the Kokoro voices are not part of this repository. Each has its own license, and so has each voice.

The Mac app made by `standalone/app/build.mjs` holds a copy of the Node.js it was made with, which has a [license of its own](https://github.com/nodejs/node/blob/main/LICENSE). Whoever hands the app on has to add that license.

## Trademarks

Casio, Casiotone, KORG, microKORG, JBL, ALTEC, FOSTEX, YAMAHA, Serato, rekordbox, Pioneer DJ, DDJ, RME, TotalMix, Universal Audio, Apollo, MOTU, CueMix, Focusrite, Scarlett, Clarett, VOICEVOX and other names belong to their owners. They are used to say what works with what. This project is not affiliated with, or endorsed by, any of them.
