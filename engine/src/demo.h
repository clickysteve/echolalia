/**
 * The built-in demo: a small synthetic singer (a glottal pulse through five formants) singing
 * "to-day-ay" twice, so there is something to repeat before anything has been loaded. Generated,
 * so there is no recording to license.
 */
#pragma once
#include "maths.h"

namespace echolalia {

Buffer demoVoice(double sampleRate);
/** And a drummer: two bars at 100 BPM, with a hole at the end to put a fill in. */
Buffer demoDrums(double sampleRate);

}  // namespace echolalia
