/**
 * Where do the words end? Finds sung or spoken syllables and offers the held vowel at the end of
 * each as a fragment, so a cascade is one click away. A suggestion, never a constraint.
 */
#pragma once
#include <vector>

#include "schedule.h"

namespace echolalia {

/** Takes a recording in pieces: a long one need not be in memory whole. */
class EndingFinder {
 public:
  EndingFinder(double sampleRate, int channels);
  void feed(const float* const* audio, int n);
  std::vector<Fragment> finish() const;

 private:
  double sampleRate;
  int channels;
  int hop;
  int inHop = 0;
  double energy = 0;
  int crossings = 0;
  double last = 0;
  std::vector<float> db;
  std::vector<char> vowel;
};

}  // namespace echolalia
