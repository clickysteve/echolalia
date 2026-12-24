# ECHOLALIA

**Pick the end of a word and it sings on.** A melodic syllable repeater, in the browser and as a plugin
(AU, VST3, CLAP), from the Slop Factory.

*Echolalia: saying again what was just said.*

"Today" becomes "today-ay-ay-ay", each "ay" a step lower, or higher, or on whatever note you draw.
Not a delay: every repetition has its own pitch, time, level and place, and each one is made from
the original recording, never from the repetition before it. The tenth is as clean as the first.
It works on voices, and on anything else you put in.

In the browser: <https://clickysteve.github.io/echolalia/>. In your DAW, on a running track:
[docs/PLUGIN.md](docs/PLUGIN.md).

![ECHOLALIA](docs/screenshot.png)

## Use it

1. **LOAD**, **RECORD** (it counts you in from three, with a beep for each), or drop in a recording. (A built-in singer is there when you first open it.)
   ECHOLALIA listens for held syllables and picks one. For drums, change **WORDS** to **SNARES**,
   **KICKS**, **HATS** or **ALL HITS**.
2. Not the right one? Step through the others with **◀ ▶**, or drag across the waveform.
   Drag an edge to trim. **HEAR IT** plays just that piece.
3. Press **Space**. It loops while you work, and you hear every change as you make it.
4. Click through the presets, then drag the mouths (or teeth, or lips) up and down to write a melody.
   **DRAW VOLUME** and **DRAW RHYTHM** do the same for how loud each one is, and for holds and rests.
5. **EXPORT** a WAV: everything; the repetitions only, starting at the first one; or the repetitions
   in place, with the silence before them, to line up with the original. **TRIM** (by the recording,
   in the Play menu, or there) starts LOOP and the export at the first sound.
   **WHOLE BARS** exports a loop of exact 4/4 bars at the BPM, for a DAW or sampler: the repetitions on
   the beat, and what rings on past the end brought round to the start.

Your recording is never changed, and nothing leaves your browser. The last recording, the settings
and your own presets are still there when you come back.

### Four looks

The **Look** menu changes the whole interface, even while it plays. All four have the same controls.

| | |
|---|---|
| ![Long Tongue](docs/screenshot.png) **Long Tongue**: every repetition is a mouth on the tongue. | ![The Big Gob](docs/look-gob.png) **The Big Gob**: the upper teeth are the notes, the lower teeth the knobs. |
| ![Down the Throat](docs/look-throat.png) **Down the Throat**: each repetition is one mouth further in. | ![Pixels](docs/look-pixels.png) **Pixels**: the original windows, in the colours you like. |

In the first three the mouths open with the sound, and the big one is a button: press it to play (in the
plugin: to catch). They keep still if your system asks for less movement.

### What everything does

The names are those of the windows in Pixels; the other looks use the same words.

| Window | What it does |
|---|---|
| **WORD** | The recording and the fragment. The bars underneath are suggestions (syllable endings, or drum hits); the ticks above are where repetitions land. |
| **ECHO** | The cascade: time across, pitch up and down, left and right along the bottom. Paler is quieter. **DRAW PITCH**: drag to write a melody; Shift for tenths of a semitone; double-click to reset a note. **DRAW VOLUME**: drag to write the levels; all the way down is a rest. **DRAW RHYTHM**: click a repetition to make it a hold (the note before it goes on), then a rest, then a note again; drag to do several. |
| **PRESETS** | Different ideas, some of them for drums, and yours. A preset does not change the tempo, the key or the stretch method, which belong to the recording. |
| **PITCH** | **TAPE** (pitch and speed together) or **STRETCH** (pitch alone). DOWN, UP, ALTERNATE or CUSTOM; how many notes of the scale each step is; a scale, or a chord to make an arpeggio. **KEY** is where the scale starts: SONG listens for the key of the recording, so the notes fit it. **HARMONY** adds a third, fifth, octave or triad. FLIP, DICE, ZERO and IN KEY work on a custom melody. **MOUTH**: does the same mouth sing every note, or does it shrink and grow? |
| **TIME** | How many, how far apart (note lengths at a tempo, or milliseconds). **FIND** listens for the tempo. **RHYTHM** (tresillo, son clave…) and **SWING**, **RUSH** to speed up or slow down, and whether to count from the start of the fragment (keeps its rhythm) or its end. |
| **SHAPE** | Volume (FADES, GROWS, SWELLS, DIPS, ACCENTS or DRAWN), stereo spread, attack and release, overlapping or cut tails, reverse. **HUMAN** makes time, level and pitch a little uneven. |
| **OUT LOUD** | Play, loop, export, and the mix. **UNDER** is what the original does meanwhile: GOES ON, DUCKS, STOPS, or WAITS (the song pauses for the cascade, then carries on). **CHARACTER** ages or crushes the repetitions only. LEVEL is for your ears and does not change the export. |

In Pixels, the **Colours** menu has the palettes (**C** steps through them). *Customise…* changes any colour, one
for each window and more, and imports and exports palettes, also those of the other Slop Factory apps.
*Atari* is the original black and white.

Keys are listed under *Help ▸ Keys*. Any number can be dragged, typed or stepped with the arrows.

## Run it

You need [Node.js](https://nodejs.org/) 22.12 or newer.

```bash
npm install
```

```bash
npm run dev
```

Then open <http://localhost:5214>. `npm run build` makes a static site in `dist/` that works at any
address. Recording needs https or localhost. Every push to `main` that passes the tests is published to
GitHub Pages.

```bash
npm test
```

```bash
npm run test:e2e
```

The second builds the app and drives it in Chromium (`npx playwright install chromium` once, or set
`CHROMIUM` to the path of one you have).

The engine is C++, in `engine/`. The website uses a compiled copy that is in the repository, so you only
need a C++ compiler to change the engine (`npm run engine`) or to build the plugin
([how](docs/PLUGIN.md#build-it)).

If npm stops with `Cannot read properties of null (reading 'edgesOut')` when you add a package, that
is a bug in npm 10: use `npx npm@11 install …`.

## More

- [docs/DSP.md](docs/DSP.md): how the repetitions are made, why those methods, and where they fail.
- [docs/PLUGIN.md](docs/PLUGIN.md): the plugin: how to use, install, build and release it.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how the code is arranged, how the website and the plugin
  stay the same, and what comes from Slop Factory Core.

## Known limitations

- One cascade at a time. For more, export and load the result.
- STRETCH is cleanest within about an octave. Further is an effect, not a disguise. More in
  [docs/DSP.md](docs/DSP.md#where-it-fails).
- TAPE cannot make a sound longer: there, a held note only rings on to its own end.
- CHORD is the slow method: a long fragment with many different notes can take a few seconds the
  first time. ECHO says WORKING IT OUT. Playback carries on with the old settings meanwhile.
- Recordings up to 10 minutes and 250 MB; fragments from 10 ms to 10 seconds; the first two channels.
- Compressed files (MP3, M4A, OGG) are decoded by the browser at 44.1 kHz. WAV and AIFF keep their
  own sample rate, and so does the export.
- FIND needs something with a beat, between 70 and 180 BPM, that keeps time. It can answer half or
  double.
- The key is a good guess from what is in the recording, for the first minute of it. Speech has none.
- The kind of drum is a guess too: a low tom counts as a kick, and hits at the same moment are one hit.
- Tested in Chromium only. Drawn for a computer screen: it fits on a phone, but small.

## Licence

MIT (the plugin also contains JUCE, which has [terms of its own](docs/PLUGIN.md#licence)). The interface parts (`src/ui`: windows, buttons, menus, dialogs, tooltips, styles) began as
[The Breakery](https://github.com/clickysteve/the-breakery)'s. Fonts: Tiny5, Silkscreen, Modak, Jost,
Rubik, Rubik Mono One, Shrikhand and Outfit (SIL Open Font License).
