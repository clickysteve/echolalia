# The plugin

ECHOLALIA as an insert effect: **AU, VST3 and CLAP**, for macOS (12 or later, Apple silicon and Intel),
Windows and Linux. It is the same engine and the same window as the website, on a running track.

## Use it

Put it on a vocal track.

1. Play. At the end of a word, press **CATCH**. The last held vowel is taken, and its cascade follows
   in the rhythm of the word.
2. Let the host press it: automate **Catch**, or send the plugin any **MIDI note**. (Logic gives MIDI
   to audio effects only through automation, so automate there.)
3. The word stays in the window. **PLAY** loops it while you change things, exactly as on the website:
   other endings, a trimmed selection, presets, a melody drawn in ECHO.
4. **HOLD** keeps that word. From then on every CATCH says it again, at once. A held word is saved with
   the song.

| Control | What it does |
|---|---|
| **LAST WORD / JUST NOW** | LAST WORD listens back up to 3 seconds for the last held syllable, so a late press still catches it, in rhythm. JUST NOW takes exactly what came before the press. |
| **UP TO** | The longest piece that is taken. |
| **ON BEAT** | The first repetition waits for the song's grid. Off: it keeps the rhythm of the word. |
| **LEVEL** | How loud PLAY and HEAR IT are. The track does not change. |

For the repetitions alone, on a bus with effects of their own, use a send and turn **MIX** fully right.

Every setting can be automated except the drawn melody (that is saved with the song). Presets, the
**Look** and its colours are shared by every host on the computer. Each look has a window of its own shape.

### What differs from the website, and why

- The **tempo** is the host's.
- No **WAITS**: a running track cannot pause for the cascade. Presets that use it get STOPS.
- No LOAD, RECORD or EXPORT: the host does those.
- A cascade keeps the settings it was caught with. MIX is the exception: it acts at once.
- The first repetition comes at least 5 ms after CATCH. If its moment in the rhythm has already passed,
  the cascade starts one step later. HOLD has no such limit.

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
