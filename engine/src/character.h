/**
 * CHARACTER: a finish for the cascade, never for the original. The same chains and arithmetic as
 * Slop Factory Core's output FX (which are The Good Bits'; both MIT, same author), and
 * test/audio.test.ts holds the two together.
 */
#pragma once
#include <memory>

#include "params.h"

namespace echolalia {

/** Runs over a stereo signal piece by piece. The noise is seeded: same settings, same sound. */
class CharacterChain {
 public:
  struct Stage {
    virtual ~Stage() = default;
    virtual void process(float* L, float* R, int n) = 0;
  };
  CharacterChain(Character character, double sampleRate);
  ~CharacterChain();
  void process(float* L, float* R, int n);

 private:
  std::unique_ptr<Stage> stages[3];
};

}  // namespace echolalia
