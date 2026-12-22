# Architecture

```
src/engine/   the effect. Plain TypeScript: no DOM, no Web Audio, no Core, no dependencies.
src/audio/    the browser's part: render worker, playback and capture worklets, WAV, CHARACTER.
src/app/      state, undo, transport (app.ts); what survives a reload (session.ts). No DOM.
src/ui/       windows, canvases and controls. main.ts puts them together.
test/         unit tests, and test/e2e for the whole app in a browser.
```

Each layer uses only the ones above it in this list. `src/ui` may use all of them.

## From a setting to a sound

```
EchoParams ─► planCascade ─► Plan ─► FragmentVoices ─► renderCascade ─► Program ─► readProgram
 (settings)    (arithmetic)          (re-pitched audio)                             ├─► worklet
                                                                                    └─► export
```

- **`EchoParams`** (`engine/params.ts`): every setting, flat and serialisable, with a table of ranges.
  `repairParams` makes a valid set out of anything, so old or damaged presets still load.
- **`Plan`** (`engine/schedule.ts`): when, how long, what pitch, how loud, where. Only arithmetic. The
  ECHO window draws it.
- **`Tuning`** (`engine/pitch.ts`): the fragment's note and the song's key, found by the worker and given to
  the plan. Without it, scales start on the fragment.
- **`FragmentVoices`** (`engine/voice.ts`): one fragment at any pitch, cached. Changing the decay does
  no DSP; changing one note re-pitches one note.
- **`Program`** (`engine/program.ts`): the finished cascade, and which parts of the original play when.
  `readProgram` gives any block from any position. **Playback and export both call it**, so the file is
  what you heard.

Rendering runs in a worker. While one render runs, newer settings replace each other, so a dragged
slider never builds a queue. Playback is an AudioWorklet around `engine/player.ts`; any change
(settings, loop, seek, stop) is a 512-frame crossfade, so it never clicks and never stops. The
AudioContext runs at the recording's own sample rate, so nothing is resampled on the way to an export.

The original is only ever read.

## What comes from Slop Factory Core

`@slopfactory/core`, pinned to a commit (it has no release tags):

| Used | For |
|---|---|
| `decodeSample` | Opening files |
| `snapToZeroCrossing` | SNAP |
| `IndexedDbSampleStore`, `sampleFromBytes` | Keeping the last recording |
| `encodeWav16`, `fileName`, `slug` | Export |
| `FX_PRESETS`, `processBuffers` | CHARACTER |
| palette module | Colours, shared with the other apps. `ui/palettes.ts` adds a role for each window and for low and high notes, and the palettes that use them |

Not in Core, so made here. These could move there one day:

- **Pitch shifting without a change of length.** Core's stretching sits inside a sample transform that
  also adds fades and matches levels, and is not exported alone. Neither PSOLA nor formant control
  exists there.
- **A 24-bit WAV encoder** (`audio/wav.ts`).
- **The interface parts.** Core has no shared ones; these are copies from The Breakery.

Other run-time dependencies: the two fonts. For development: Vite, TypeScript, Vitest, Playwright.

## Later versions

None of these exist yet. This is why they are not blocked.

- **A live effect.** `FragmentVoices` takes any audio and any range. A capture worklet writing a
  rolling buffer, and a "that bit, now" button, would hand it the last syllable. VOICE on a short
  fragment takes a few milliseconds a note, but the first repetition would still have to start before
  the last is rendered: render note by note, which `mixRepetition` allows.
- **MIDI.** `pitched(semitones, …)` and `mixRepetition` do not care where a pitch or an onset came
  from. A held key can be a repetition.
- **VST3 / AU.** The engine is arithmetic on float arrays, with flat parameters that have ids, ranges
  and defaults. It can be ported to C++ or Rust file by file, with the tests as the specification. It
  allocates memory as it renders, so a port keeps the same split: render in the background, read
  blocks on the audio thread.

Also left for later: several cascades on one recording, preset files.
