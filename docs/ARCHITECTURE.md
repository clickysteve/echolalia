# Architecture

One engine in C++, one interface in TypeScript, two products: the website and the plugin.

```
engine/       the effect. Standard C++17, no dependencies.
  src/          pitch, time, DSP, rendering, playback; live.* is what only the plugin uses
  wasm/         the same code as a WebAssembly module, for the website
  test/         the live side, on two real threads
src/engine/   the engine as the interface sees it: types, presets, and calls into the module.
src/audio/    the browser's part: render worker, playback and capture worklets, WAV.
src/app/      state, undo, transport (app.ts); what survives a reload (session.ts); the plugin's
              side in place of the browser's (host.ts). No DOM.
src/ui/       the looks and their controls (soft/ has the three mouths). main.ts puts them together.
plugin/       the engine and the built website in a JUCE plugin. See PLUGIN.md.
test/         unit tests, and test/e2e for the whole app in a browser.
```

In `src/`, each layer uses only the ones above it in this list. `src/ui` may use all of them.

## Keeping the two in step

There is nothing to synchronise: a change to the engine or the interface is a change to both.

- **The engine.** After a change in `engine/`, run `npm run engine` (it needs Emscripten; the script says
  which). It compiles `src/engine/echolalia.wasm`, which is committed, so that nobody else needs a C++
  compiler for the website. A test fails if you forget.
- **The settings.** `engine/src/params.cpp` is the table that the plugin makes its host parameters from;
  `src/engine/params.ts` is the interface's. A test fails if they differ in anything.
- **The interface.** The plugin contains `dist/`, the very files that the website serves. At the start
  `main.ts` asks whether there is a plugin around it (`Host.connect`). If so, `host.ts` takes the place of
  the render worker and the AudioWorklet (`audio/sides.ts` says what that takes), and the few controls
  that make no sense there are left out.
- **The version** of both is the one in `package.json`.

Every push runs the website's tests, and builds and validates the plugin on macOS, Windows and Linux.

## Four looks, one app

A `Look` (`src/ui/look.ts`) builds an interface in an empty element and returns a `View`: what to do when
something changed, and what to draw in every frame. It is given a `Desk`, which has the `App` and
everything a button may ask for. No look keeps any state of its own, so changing it is throwing one view
away and building the next: the sound does not notice.

What all of them share is written once: names, explanations and ranges (`settings.ts`), the preset list
(`presets.ts`), and drawing a melody by hand or keyboard (`melody.ts`). `classic.ts` is Pixels. The three in
`soft/` get their controls from `kit.ts` and their lips from `lips.ts`.

To add one: write a `Look`, put it in `looks.ts` (the first there is what a new visitor sees), and add it to
`test/e2e/looks.spec.ts`, which checks that nothing is missing, cut off or covered.

## From a setting to a sound

```
EchoParams ─► planCascade ─► Plan ─► FragmentVoices ─► renderCascade ─► Program ─► readProgram
 (settings)    (arithmetic)          (re-pitched audio)                             ├─► worklet
                                                                                    └─► export
```

- **`EchoParams`** (`src/engine/params.ts`, and `Params` in C++): every setting, flat and serialisable, with a table of ranges.
  `repairParams` makes a valid set out of anything, so old or damaged presets still load.
- **`Plan`** (`schedule`): when, how long, what pitch, how loud, where. Only arithmetic. The
  interface draws it.
- **`Tuning`** (`pitch`): the fragment's note and the song's key, which `listen` finds. Without it, scales
  start on the fragment.
- **`FragmentVoices`** (`voice`): one fragment at any pitch, cached. Changing the decay does
  no DSP; changing one note re-pitches one note.
- **`Program`** (`program`): the finished cascade, and which parts of the original play when.
  `readProgram` gives any block from any position. **Playback and export both call it**, so the file is
  what you heard.

Rendering runs in a worker. While one render runs, newer settings replace each other, so a dragged
slider never builds a queue. Playback is an AudioWorklet around the engine's `ProgramPlayer`; any change
(settings, loop, seek, stop) is a 512-frame crossfade, so it never clicks and never stops. The
AudioContext runs at the recording's own sample rate, so nothing is resampled on the way to an export.

The original is only ever read.

## Live, in the plugin

`Live` (`engine/src/live.h`) has three sides, each on its own thread:

- **The audio thread** writes what it hears into a ring of 12 seconds and mixes what is ready. It never waits
  and never allocates. It also follows phrases, hits and bar lines (`triggers.h`: `PhraseEar`, `HitEar`), in steps of 3 ms
  counted in samples, so the host's buffer size makes no difference. On a catch, its own or a finger's, it only leaves a
  note of when, and with which settings.
- **A background thread** picks up the note, copies the last 6 seconds, finds the word, plans the cascade and
  hands it over *before* it is rendered. Then it renders one repetition at a time, always the one that is
  due first (`Cascade::ready` says how much is finished). So the first note only waits for itself.
- **The interface** reads the current take and a `Picture` of its cascade, and never touches the audio.

When a repetition is not ready in time it fades in late, or is left out, and the rest stays in rhythm. In a
bounce the audio thread does the rendering itself, so nothing is ever late. Both give the same samples, and
a test holds them to it. With HOLD the cascade is rendered beforehand, whenever a setting changes.
The background thread also counts the notes of what it hears, two seconds at a time, for the key of the song.

## What comes from Slop Factory Core

`@slopfactory/core`, pinned to a commit (it has no release tags):

| Used | For |
|---|---|
| `decodeSample` | Opening files |
| `snapToZeroCrossing` | SNAP |
| `IndexedDbSampleStore`, `sampleFromBytes` | Keeping the last recording |
| `encodeWav16`, `fileName`, `slug` | Export |
| palette module | Colours, shared with the other apps. `ui/palettes.ts` adds a role for each window and for low and high notes, and the palettes that use them |

CHARACTER is Core's output FX, ported to C++ (`engine/src/character.cpp`); a test compares the two.

Not in Core, so made here. These could move there one day:

- **Pitch shifting without a change of length.** Core's stretching sits inside a sample transform that
  also adds fades and matches levels, and is not exported alone. Neither PSOLA nor formant control
  exists there.
- **A 24-bit WAV encoder** (`audio/wav.ts`).
- **The interface parts.** Core has no shared ones; these are copies from The Breakery.

Other run-time dependencies: the fonts. For development: Vite, TypeScript, Vitest, Playwright.

## Left for later

Several cascades on one recording, preset files. In the plugin: a held MIDI key as a repetition
(`pitched(semitones, …)` does not care where a pitch comes from).
