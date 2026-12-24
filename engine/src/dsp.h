/** The signal processing the repetitions are made with. docs/DSP.md says why these methods. */
#pragma once
#include <map>
#include <memory>
#include <vector>

#include "maths.h"

namespace echolalia {

/** In-place radix-2 complex FFT of a power-of-two size. `inverse` includes the 1/N scale. */
void fft(double* re, double* im, int n, bool inverse = false);

/**
 * Band-limited interpolation: a Kaiser-windowed sinc read from a table. Reading faster than
 * normal (`rate` > 1, pitching up) lowers the cutoff to the new Nyquist, so nothing aliases.
 * Samples outside the buffer are silence.
 */
class SincReader {
 public:
  explicit SincReader(double rate = 1, int zeros = 16);
  double operator()(const Buffer& x, double pos) const;

 private:
  double cut, half, scale;
  const float* tab;
};

/** `length` samples of `x` read from `start` at `rate` input samples per output sample. */
Buffer resample(const Buffer& x, double start, double rate, int length);

/** Pitch over time, for the VOICE stretcher. */
struct PeriodTrack {
  /** frames between estimates */
  int hop = 1;
  /** period in frames at each hop (gaps filled from the neighbours) */
  Buffer periods;
  /** 0..1: how much of the sound (by energy) has one clear pitch */
  double voiced = 0;
  /** period at a (fractional) frame */
  double at(double frame) const;
};
/** YIN (de Cheveigne and Kawahara, 2002) on a decimated mono copy. */
PeriodTrack trackPeriods(const Buffer& x, double sampleRate);

/** Where the voice's cycles are. */
struct Cycles {
  PeriodTrack track;
  std::vector<double> marks;
};
/** One mark per cycle, found by following the waveform outwards from its loudest point. */
std::vector<double> pitchMarks(const Buffer& x, const PeriodTrack& track);
/** Evenly spaced marks that take no notice of the signal (the GRAIN texture). */
Cycles fixedGrid(int frames, double period);

/**
 * Holding a note `extra` frames longer. It is sung up to `turn`, back and forth over the stretch
 * before it, and then to its end: nothing slows down, so a vibrato keeps its speed, and nothing
 * jumps. Gives the frame of the fragment to sing at each frame of the output.
 */
class HoldMap {
 public:
  HoldMap(int length, int extra, double turn);
  double operator()(double frame) const;

 private:
  double extra, turn, width, speed;
};

/**
 * The VOICE stretcher: time-domain pitch-synchronous overlap-add (Moulines and Charpentier, 1990).
 *
 * The fragment is cut into two-period grains, one per vocal cycle, and laid down again closer
 * together (higher) or further apart (lower), repeating or skipping cycles so that the length
 * stays the same. Each grain can also be resampled: by the pitch ratio, the formants move with
 * the pitch (a smaller or larger mouth); by 1, they stay where they were; anything between.
 * `held`: what to read where, and nothing for the same place. The duration is always `length`.
 */
Channels psola(const Channels& channels, int start, int length, double ratio, double formantRatio, const Cycles& cycles, const HoldMap* held = nullptr);

/**
 * The spectral envelopes of some audio, on a fixed grid of a quarter frame. They belong to the
 * source and not to the pitch it is moved to, so one set serves every repetition; finding them is
 * most of the work of holding formants.
 */
class Envelopes {
 public:
  Envelopes(const Channels& channels, double sampleRate);
  /** The log envelope of the frame that begins at sample `at`, into `out`. */
  void read(int channel, int at, std::vector<double>& out);

 private:
  const std::vector<double>& grid(int channel, int index);
  const Channels& channels;
  double sampleRate;
  int n, hop;
  std::vector<double> win;
  std::vector<std::map<int, std::vector<double>>> known;
};

/**
 * The CHORD stretcher: a phase vocoder with identity phase locking (Laroche and Dolson, 1999) and
 * phase reset on transients. It lengthens the sound by the pitch ratio without changing its
 * pitch; resampling it back to the original length then moves the pitch. Handles anything with
 * more than one pitch (chords, whole mixes, noise), where PSOLA has no cycles to follow.
 */
Channels vocoder(const Channels& channels, int start, int length, double sampleRate, double ratio, double formantRatio, Envelopes& envelopes, const HoldMap* held = nullptr);

}  // namespace echolalia
