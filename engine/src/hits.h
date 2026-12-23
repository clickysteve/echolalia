/**
 * Where are the drums? Finds the sharp onsets in a recording, offers each hit as a fragment, and
 * guesses what kind of drum it is. The counterpart of endings.h for things that are struck.
 */
#pragma once
#include <vector>

#include "schedule.h"

namespace echolalia {

enum class Drum { kick, snare, hat };
struct Hit {
  Fragment f;
  Drum drum;
};

/** Level over time, in steps of 3 ms: of the whole, and of the top end only (a hat over a ringing kick shows in that). */
class HopLevels {
 public:
  static constexpr double kSeconds = 0.003;
  explicit HopLevels(double sampleRate = 44100);
  /** True when a step is complete: then `full` and `top` are its levels in dB. */
  bool feed(double v);
  int hop;
  float full = -100, top = -100;

 private:
  int n = 0;
  double e = 0, h = 0, last = 0, last2 = 0;
};

/** `x`: eight steps, the newest last. How far the level jumps at the newest but one. Nothing under `gate` is a jump. */
double riseOf(const float* x, double gate);

std::vector<Hit> findHits(const float* const* audio, int channels, int frames, double sampleRate);

}  // namespace echolalia
