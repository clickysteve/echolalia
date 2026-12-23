/** Pitch arithmetic: semitones, ratios, keys and the melodic patterns. */
#pragma once
#include <optional>
#include <vector>

#include "params.h"

namespace echolalia {

double semitonesToRatio(double st);
double hzToMidi(double hz);

struct Key {
  /** 0 = C .. 11 = B */
  int root = 0;
  bool minor = false;
};
inline bool operator==(const Key& a, const Key& b) { return a.root == b.root && a.minor == b.minor; }

/** What was heard in the recording: the fragment's note and the song's key, when they are clear. */
struct Tuning {
  /** MIDI note number, with its fraction */
  std::optional<double> note;
  std::optional<Key> song;
};
inline bool operator==(const Tuning& a, const Tuning& b) { return a.note == b.note && a.song == b.song; }

/**
 * The scale's first note, in semitones above the fragment's own (0..11). A minor scale on a song
 * in a major key starts on its relative minor (and the other way round), so it still fits.
 */
int homeOffset(int key, Scale scale, const Tuning& t);

/** The nearest note of a scale that starts `home` semitones above the fragment. A tie goes away from the fragment. */
double snapToScale(double st, Scale scale, int home);

/** The pitch of the first `count` repetitions (the original itself is always 0 semitones). */
std::vector<double> patternOffsets(const Params& p, int count, const Tuning& t);

/** The notes sung along with a repetition at `st`, in semitones from the fragment. */
std::vector<double> harmonyNotes(const Params& p, double st, const Tuning& t);

}  // namespace echolalia
