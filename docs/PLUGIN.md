# The plugin

ECHOLALIA as an insert effect: **AU, VST3 and CLAP**, for macOS (12 or later, Apple silicon and Intel),
Windows and Linux. It is the same engine and the same window as the website, on a running track.

## Use it

Put it on a track and press play in the song. As it comes, it goes round with the bars: **WORD** shows the last
bar, with its beats and sixteenths, and the last sound in it is repeated from the next bar line on.

To repeat something else, **click it** in the waveform, or drag across it. That sound is kept (**HOLD** goes on)
and repeated in every bar, right after the place where it is. Trim it, step through the others with ◀ ▶, change
the preset: it goes on meanwhile. Turn **HOLD** off, and it listens for the last sound again. A kept sound is
saved with the song.

### WHEN: what sets it off

In Pixels this is a window of its own; in the other looks, press the **WHEN** button.

| | |
|---|---|
| **BARS** | Round and round with the song, while it plays. **EVERY** is how long a round is, from 1/4 bar to 8 bars; **ON BEAT**, where it begins. **LAST SOUND** is a held syllable or a hit, whichever comes last; **LAST HIT** is a drum, and WHEN says which (only the **SNARES**, say); **THE END** is exactly the end of the round. Where there was nothing, it keeps quiet. **ON LINE**: a sound that you keep is repeated from the bar line on, instead of from its own place. |
| **PHRASES** | The singer stops. It answers once it has been quiet for **GAP** (200 ms as it comes). |
| **HITS** | Drum hits as they fall: all of them, or only **KICKS**, **SNARES** or **HATS**, so it works on a whole kit too. Each hit is repeated, from one step (the note length in TIME) after it. |
| **BY HAND** | Only CATCH. |

To hear the repetitions without the track under them, set **UNDER** to STOPS.

**CATCH** works in all of them. Press it, automate **Catch**, or send the plugin any **MIDI note**. (Logic
gives MIDI to audio effects only through automation, so automate there.)

| Control | What it does |
|---|---|
| **LISTEN** | Off: nothing happens by itself. Automate it to have cascades in the chorus only. The square next to it is lit while something is heard. |
| **EVERY**, **CHANCE** | Only every second phrase, every fourth hit... or only some of them. The dice belong to the place in the song, so a bounce is the same as what you heard. |
| **LISTEN TO: SIDECHAIN** | It waits for the phrases or hits of another track, and repeats this one. |
| **SENS** | How quiet a sound still counts. |
| **GOES ON** | **ALL ITS REPEATS**: as set in TIME. **TO FILL**: round and round for 1/4 bar to 4 bars, ending on the grid. **UNTIL SUNG OVER**: all its repeats, but it makes room as soon as the singer is back (on a drum track: until the next hit). In BARS the song does not stop for it: a new round takes over. |
| **OVERLAP** | On: a new cascade leaves the one before it alone. Off: it takes its place. |

### Some ways to use it

- **A roll on every snare.** On the drums: HITS, SNARES, and a drum preset such as Snare Roll or Press Roll.
- **The snare makes the voice stutter.** On the voice: HITS, LISTEN TO: SIDECHAIN, SNARES, JUST NOW. Send the
  snare to the plugin's sidechain input (in Logic: the *Side Chain* menu at the top right of the plugin's window).
- **Fills.** BARS, EVERY 4 BARS, ON BEAT 4, TO FILL 1/4 BAR.
- **One word, every other bar.** BARS, EVERY 2 BARS, and click the word.
- **Now and then.** PHRASES with CHANCE at 30%.

### What is caught

| Control | What it does |
|---|---|
| **LAST WORD / LAST HIT / JUST NOW** | LAST WORD listens back up to 3 seconds for the last held syllable, so a late press still catches it, in rhythm. LAST HIT does the same with drums. JUST NOW takes exactly what came before. (HITS on this track always takes the hit itself.) |
| **UP TO** | The longest piece that is taken. A hit is also cut where the next one falls, and to leave room for its own first repetition. |
| **ON BEAT** (in WORD) | The first repetition waits for the song's grid. Off: it keeps the rhythm of the word. |
| **LEVEL** | How loud PLAY and HEAR IT are. The track does not change. |

For the repetitions alone, on a bus with effects of their own, use a send and turn **MIX** fully right.

Every setting can be automated except what is drawn: melody, volume and rhythm (they are saved with the song). Presets, the
**Look** and its colours are shared by every host on the computer. Each look has a window of its own shape.

### What differs from the website, and why

- The **tempo** is the host's.
- The song's **KEY** is found by listening as it plays: after a few seconds, and better after more. What was heard is
  saved with the song.
- No **WAITS**: a running track cannot pause for the cascade. Presets that use it get STOPS.
- No LOAD, RECORD or EXPORT: the host does those.
- A cascade keeps the settings it was caught with. MIX is the exception: it acts at once.
- The first repetition comes at least 5 ms after CATCH. If its moment in the rhythm has already passed,
  the cascade starts one step later. HOLD has no such limit, and BARS knows beforehand.
- With catches in quick succession (every hit of a fast pattern), the window shows about two a second. All are heard.

## Install it

From [Releases](https://github.com/clickysteve/echolalia/releases): the macOS `.pkg` is signed and
notarised. The Windows and Linux zips hold a `.vst3` and a `.clap` to copy into your plugin folders.
The window needs WebView2 (part of Windows 11) or webkit2gtk 4.1 (Linux). Without it the plugin still
works, with plain controls.

## Build it

You need CMake 3.22, a C++17 compiler (Xcode, Visual Studio 2022, GCC or Clang), Node.js, and JUCE:

```bash
git clone --depth 1 --branch 8.0.12 https://github.com/juce-framework/JUCE.git plugin/JUCE
```

```bash
npm install
```

```bash
npm run plugin
```

That builds the interface, then the plugins, and copies them into your own plugin folders. There is also
a standalone app in `plugin/build/Echolalia_artefacts`, useful for trying things out. On Windows,
JUCE also needs the WebView2 package (CMake says how to get it); on Linux, the packages listed in
[plugin.yml](../.github/workflows/plugin.yml).

## Release it

The website publishes itself from `main`. The plugin is released with a tag:

1. Set `"version"` in `package.json`. It is the only place: the plugin reads it from there.
2. Tag that commit with the same number and push the tag: `v0.2.0`, or `v0.2.0-beta.1` for a pre-release.

[release.yml](../.github/workflows/release.yml) then builds everything, signs and notarises the macOS
installer, and publishes a GitHub release. Run it by hand without a tag to get an installer without
publishing.

It needs these repository secrets, the same as Grid Theory's (*Settings ▸ Secrets and variables ▸
Actions*):

| Secret | |
|---|---|
| `MACOS_CERTS_P12`, `MACOS_CERTS_PASSWORD` | "Developer ID Application" and "Developer ID Installer" with their keys, as one base64 `.p12` |
| `NOTARY_KEY_P8`, `NOTARY_KEY_ID`, `NOTARY_ISSUER_ID` | an App Store Connect API key |
| or `NOTARY_APPLE_ID`, `NOTARY_APP_PASSWORD`, `NOTARY_TEAM_ID` | an Apple ID with an app-specific password |

On your own Mac, with the certificates in the keychain and a stored `notarytool` profile:

```bash
ECHO_NOTARY_PROFILE=your-profile tools/package-macos.sh
```

## Licence

ECHOLALIA's own code is MIT. The plugin contains [JUCE 8](https://juce.com), which is AGPLv3 unless you
hold a JUCE licence: a plugin that you distribute without one is under the AGPLv3 as a whole (its source is
all here). The website contains no JUCE.
