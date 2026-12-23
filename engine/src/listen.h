/** Listening to the whole recording: what key it is in, and how fast it goes. Both may answer "not sure". */
#pragma once
#include <array>
#include <optional>

#include "maths.h"
#include "pitch.h"

namespace echolalia {

/** How much of each note there is. Two kinds, which do not mix: time held by one voice, and strength in a mixture. */
struct NoteCount {
  std::array<double, 12> notes{};
  /** one voice or instrument by itself */
  bool alone = false;
};
NoteCount countNotes(const float* const* audio, int channels, int frames, double sampleRate);
/** The key those notes are in, or nothing when there is no clear one (speech, drums). */
std::optional<Key> keyOf(const std::array<double, 12>& notes);
std::optional<Key> findKey(const float* const* audio, int channels, int frames, double sampleRate);

/** Beats per minute, 70 to 180, or nothing when nothing keeps time. */
std::optional<double> findTempo(const float* const* audio, int channels, int frames, double sampleRate);

}  // namespace echolalia
