/**
 * From settings to a plan: when each repetition starts, how long it sounds, its pitch, level and
 * place, and what the original recording does meanwhile. Pure arithmetic in frames; no audio.
 */
#pragma once
#include <optional>
#include <vector>

#include "params.h"
#include "pitch.h"

namespace echolalia {

/** A half-open range of frames in the source. */
struct Fragment {
  int start = 0;
  int end = 0;
  int length() const { return end - start; }
};

struct Repetition {
  /** output frame */
  int start;
  /** frames it sounds for */
  int length;
  double semitones;
  double gain;
  /** -1 left .. 1 right */
  double pan;
  bool reversed;
};

/** A stretch of the source placed on the output timeline. */
struct DrySegment {
  int at;
  int src;
  int length;
  int fadeIn;
  int fadeOut;
};

/** the original turned down while the cascade plays */
struct Duck {
  int from;
  int to;
  double gain;
  int fade;
};

struct Plan {
  double sampleRate = 44100;
  Fragment fragment;
  Sung sung;
  std::vector<Repetition> reps;
  std::vector<DrySegment> dry;
  std::optional<Duck> duck;
  /** output range the repetitions occupy */
  int wetStart = 0;
  int wetEnd = 0;
  /** output length */
  int total = 0;
};

/** The gap between repetitions, in seconds. */
double stepSeconds(const Params& p);
/** Onsets of `count` repetitions in seconds after the anchor, plus the one after the last. */
std::vector<double> onsets(const Params& p, int count);
/** Clamp a selection to the source and to the allowed fragment length. */
Fragment clampFragment(double start, double end, int frames, double sampleRate);
double panAt(const Params& p, int i, int count);
Plan planCascade(int sourceFrames, double sampleRate, Fragment selection, const Params& p, Sung sung);

}  // namespace echolalia
