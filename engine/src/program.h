/**
 * A Program is everything needed to produce the output: the original's segments and the rendered
 * cascade. `readProgram` produces any block of it, from any position. The browser's playback, its
 * export, and PLAY in the plugin all call it, so what you export is what you heard.
 */
#pragma once
#include <atomic>
#include <memory>

#include "character.h"
#include "voice.h"

namespace echolalia {

struct Program {
  int total = 0;
  std::vector<DrySegment> dry;
  std::optional<Duck> duck;
  double dryGain = 1;
  double wetGain = 0;
  int wetAt = 0;
  Buffer wet[2];
};

/** MIX as two gains: both full in the middle, one fades out towards each end. */
void mixGains(double mix, double& dry, double& wet);
/** Leaves everything under the knee alone and bends the rest so that it never reaches full scale. */
double softLimit(double x);
/** Gain of the original at an output frame. */
double duckGain(const Duck& d, long long frame);

/** Write `n` output frames starting at `from` into L and R. `left` and `right` hold the source from frame `offset`. */
void readProgram(const Program& prog, const float* left, const float* right, int offset, int from, float* L, float* R, int n);
/** The source frames that reading those output frames needs (empty when none). */
Fragment sourceWindow(const Program& prog, int from, int n);

/**
 * A cascade, rendered one repetition at a time. Sound before `ready` is finished and never changes
 * again, so it can be played while the rest is still being made: that is how the plugin answers
 * within milliseconds. The browser renders it whole.
 */
class Cascade {
 public:
  Cascade(std::shared_ptr<FragmentVoices> voices, int sourceFrames, const Params& p, std::optional<Key> song);

  const Params params;
  const Plan plan;
  const Resolved method;
  /** frames from the first repetition to where it could start again */
  const int round;
  Program program;

  /** frames of `program.wet` that are finished */
  std::atomic<int> ready{0};
  bool finished() const { return next == plan.reps.size(); }
  /** Adds the next repetition, or leaves it out. */
  void step(bool skip = false);
  void render() {
    while (!finished()) step();
  }
  size_t nextIndex() const { return next; }
  int nextStart() const { return plan.reps[next].start; }

 private:
  std::shared_ptr<FragmentVoices> voices;
  size_t next = 0;
  int processed = 0;
  CharacterChain character;
};

constexpr int kShapeBins = 64;
/** For the picture: each repetition's outline (peaks, 0..1 of the fragment's own peak), then the fragment's. */
std::vector<float> outlines(FragmentVoices& voices, const Plan& plan, const Params& p);

}  // namespace echolalia
