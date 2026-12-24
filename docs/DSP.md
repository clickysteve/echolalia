# How the repetitions are made

Every repetition is made from the original fragment, with 60 ms of real audio around it so that
filters and windows see no artificial edge. No repetition is ever made from another one.

## TAPE

Resampling. Pitch and length change together: 12 semitones up is half as long. The interpolator
(`engine/src/sinc.cpp`) is a Kaiser-windowed sinc. When reading faster than normal its cutoff drops to the
new Nyquist frequency, so pitching up does not alias.

## STRETCH

Pitch changes, length does not. No one method does this well for every sound, so there are three.

| Method | How | For |
|---|---|---|
| **VOICE** | Pitch-synchronous overlap-add (TD-PSOLA) | One voice or one instrument |
| **CHORD** | Phase-locked vocoder, then resampling | Several notes at once, whole mixes, noise |
| **GRAIN** | Overlap-add with fixed 22 ms grains | Roughness, on purpose |

**AUTO** measures how much of the fragment (by energy) has one clear pitch. 70% or more gets VOICE,
anything less gets CHORD. The title bar of ECHO shows which.

### Why VOICE is the main one

A sung vowel is a train of pulses through a mouth. PSOLA cuts it into two-cycle grains, one per
pulse, and lays them down closer together or further apart. Each cycle is the singer's own, so there
is no phase smearing and no metallic ring, the usual faults of a phase vocoder on a solo voice. The
fragments here are short, held and pitched, which is where PSOLA is strongest.

It depends on knowing the pitch. `engine/src/period.cpp` uses YIN on a decimated mono copy, with two
additions: the shortest lag that is nearly the best (against octave errors), and a check that a very
low pitch has energy in its first two harmonics. A chord shares a common period two octaves down
that nobody is singing, and without the check AUTO took chords for voices.

### CHORD

A phase vocoder with identity phase locking: only spectral peaks have their phase advanced, and the
bins around a peak keep their phase relation to it. Phases start again on transients, so attacks stay
sharp. The result is lengthened by the pitch ratio, then resampled to its original length.

### MOUTH (formants)

Formants are the resonances that make an "ay" an "ay" and tell you the size of the head it came from.
100% holds them where they were. 0% moves them with the pitch: smaller or larger mouths, without the
change of speed.

- VOICE resamples each grain by anything between 1 and the pitch ratio.
- CHORD reshapes the spectrum by its envelope, found by iterated cepstral smoothing (the "true
  envelope"), which rests on the peaks of the harmonics instead of running through their middle.
  Envelopes belong to the source, so they are found once and shared by every repetition.

## Afterwards

1. **Loudness.** Overlapping more or fewer cycles changes the level, so each STRETCH voice is matched
   to the RMS of the fragment. DECAY then means what it says.
2. **Envelope.** Raised-cosine attack and release, always reaching silence at both ends. If the sound
   is too short for both they shrink in proportion.
3. **Pan.** Equal power. On a stereo fragment it is a balance: the far channel gets quieter, not folded over.
4. **CHARACTER.** Slop Factory Core's output FX on the finished cascade, never on the original. Its
   noise is seeded, so the same settings give the same file.
5. **Mix.** At the middle both are at full level: a cascade adds to a performance, it does not
   replace half of it.
6. **Limit.** Only where the cascade sounds, and only above 0.9 of full scale. Everywhere else the
   original goes through untouched (`test/cascade.test.ts` and the browser test compare the samples).

## Time

Onsets are computed exactly and rounded to frames at the end, so nothing drifts. RUSH shortens each
gap by a percentage. RHYTHM makes the gaps whole numbers of steps, counted from the fragment. SWING
delays every second step by up to half a step. The point where the original carries on is never swung.

HUMAN moves each repetition by up to 30 ms (never more than a fifth of the gap), 20 cents and a few dB.
The amounts come from the number of the repetition, not from chance, so playback and export agree.

## Notes

DOWN, UP and ALTERNATE walk through the notes of the scale or chord, STEP notes at a time (semitones
when there is no scale), and turn round at two octaves. Settings from before STEP counted notes carry
`stepIn: 'semitones'`: they go up in semitones and take the nearest note, as they did when they were
saved. Changing the pattern, the step or the scale moves them to notes.

Where the scale starts (KEY) matters: a major scale built on the third of a key leaves that key. So
`engine/listen.ts` looks for the key of the recording. For a single voice it uses the notes held for
80 ms or more, from the same pitch tracker as VOICE; for a mixture, spectral peaks less their overtones.
The key is the one whose profile (Krumhansl and Kessler) fits best, less a penalty for notes outside
it. A minor scale in a major key starts on the relative minor, and the other way round. If the key or
the note of the fragment is not clear, the scale starts on the fragment, as KEY: FROM THE NOTE does.

Harmony is found in the seven-note scale around the one chosen, and each voice is made from the
original fragment like everything else.

## Holds and rests

A step can be a note, a hold or a rest. Each keeps its pitch and level, so turning one off moves nothing
else. A held note is made longer from the fragment itself: it is sung up to the last loud place, back and
forth over the vowel before that, and on to its end (`holdMap` in `engine/voice.ts`). It is not slowed
down, so a vibrato keeps its speed. VOICE takes the nearest cycle at each place. CHORD finds each partial's
frequency from the sound just before the place, and not from the last frame, which may lie the other way.
If the vowel changes a lot, a long hold makes the change audible as a slow wave.

## Drums

`engine/hits.ts` looks for a sudden rise in level, or in the level of the top end alone (a hat over a
ringing kick), then finds the onset to the sample. A hit starts 2 ms early, so a 1 ms attack is over
before the stick lands. It ends at the next hit, when it has died away, or after 0.4 s. Kicks, snares and
hats are told apart by where their energy is: below 160 Hz, above 3.5 kHz, or neither.

TAPE is the method for drums: it is what a sampler does, and leaves the edge as it was.

FIND compares how suddenly the sound gets louder with itself some beats later, for every tempo from
70 to 180, over up to eight beats.

## What the tests hold it to

`test/dsp.test.ts` and `test/cascade.test.ts` measure real output: pitch in cents, formant position,
alias level, loudness, edges reaching zero, onsets to the frame, and live blocks equal to the
offline render. They use synthetic vowels, chords and noise.

## Where it fails

- **Far from home.** Beyond about an octave, VOICE repeats or drops many cycles: buzz going down,
  thinness going up.
- **Creak, breath, whisper and consonants** have no cycles to follow. If they are most of the
  fragment AUTO goes to CHORD, which blurs them. Trim to the vowel.
- **A quick slide or a wide vibrato** inside the fragment is kept, and moves with the pitch.
- **Two voices nearly in unison** can pass for one. Choose CHORD by hand.
- **CHORD softens** dense mixes and attacks a little, as every phase vocoder does.
- **MOUTH on CHORD** treats the whole sound as one mouth. It is an approximation for a mix.
- **AUTO's threshold** was set with synthetic sounds, and not yet with a large collection of real
  recordings. The METHOD menu is there for when it is wrong.

## Reading

- E. Moulines, F. Charpentier, *Pitch-synchronous waveform processing techniques for text-to-speech
  synthesis using diphones*, Speech Communication, 1990.
- A. de Cheveigné, H. Kawahara, *YIN, a fundamental frequency estimator for speech and music*, JASA,
  2002.
- J. Laroche, M. Dolson, *Improved phase vocoder time-scale modification of audio*, IEEE Transactions
  on Speech and Audio Processing, 1999.
- A. Röbel, X. Rodet, *Efficient spectral envelope estimation and its application to pitch shifting
  and envelope preservation*, DAFx, 2005.
