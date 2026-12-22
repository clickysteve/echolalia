/** Pitch arithmetic: semitones, ratios, keys and the melodic patterns. */
#pragma once
#include <optional>
#include <vector>

#include "params.h"

namespace echolalia {

double semitonesToRatio(double st);
double hzToMidi(double hz);

/** The fragment's own note (MIDI, cents as a fraction), or nothing when it has no clear one. */
using Sung = std::optional<double>;

/** The scale in use: with a key set, the key says major or minor and `scale` only how many notes. */
Scale scaleOf(Scale scale, int key);

/**
 * Every note of the scale within reach, as semitones from the fragment, lowest first; nothing for
 * chromatic. Without a key, or when the fragment has no clear note, the scale is built on the
 * fragment itself.
 */
using Notes = std::optional<std::vector<int>>;
Notes scaleNotes(Scale scale, int key, Sung sung);

/** The nearest of `notes` (none: any). A tie goes away from the fragment. */
double snapToNotes(double st, const Notes& notes);

/** The pitch of the first `count` repetitions (the original itself is always 0 semitones). */
std::vector<double> patternOffsets(const Params& p, int count, Sung sung);

}  // namespace echolalia
