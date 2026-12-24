/**
 * One repetition as audio: the original fragment, re-pitched, with its envelope. Always made from
 * the original fragment, never from the previous repetition, so the tenth is as clean as the first.
 */
#pragma once
#include <list>
#include <memory>
#include <optional>

#include "dsp.h"
#include "params.h"
#include "pitch.h"
#include "schedule.h"

namespace echolalia {

/** The method a fragment gets. */
enum class Resolved { tape, voice, chord, grain };

/** A fragment of a source, ready to be re-pitched any number of times. Not for two threads at once. */
class FragmentVoices {
 public:
  /** `source` holds the audio from frame `offset` of the recording; what is outside it is silence. */
  FragmentVoices(const float* const* source, int channels, int frames, int offset, double sampleRate, Fragment fragment);

  const Fragment fragment;
  const double sampleRate;

  /** How much of the fragment has one clear pitch, 0..1. */
  double voiced() { return cycles(false).track.voiced; }
  /** The note it is on, as a MIDI number with its fraction, or nothing if it has no one clear pitch. */
  std::optional<double> note();
  Resolved method(const Params& p);
  /** The whole fragment at a pitch, held `hold` frames longer (not on tape), without envelope. */
  std::shared_ptr<const Channels> pitched(double semitones, bool reversed, const Params& p, int hold = 0);

 private:
  struct Pitched {
    Resolved how;
    double semitones;
    bool reversed;
    double formant;
    int hold;
    size_t bytes;
    std::shared_ptr<const Channels> audio;
  };
  const Cycles& cycles(bool reversed);
  Channels render(double semitones, bool reversed, Resolved how, double formant, int hold);
  double turn(bool reversed);
  double levelThrough(const HoldMap& at, int length, bool reversed) const;

  const int length;
  const int pad;
  Channels sides[2];  // forwards, backwards
  double level;
  std::unique_ptr<Cycles> tracks[2];
  std::unique_ptr<Envelopes> envelopes[2];
  std::optional<double> turns[2];
  /** latest last */
  std::list<Pitched> cache;
  size_t cached = 0;
};

/**
 * Raised-cosine attack and release over `length` frames. They shrink in proportion when the sound
 * is too short for both, so both ends always reach silence.
 */
double envelopeAt(int i, int length, double attack, double release);
/** Equal-power pan, unity in the centre. */
void panGains(double pan, double& left, double& right);
/** Add one voice of a repetition into a stereo buffer that begins at output frame `origin`. */
void mixRepetition(const Repetition& rep, double gain, const Channels& audio, const Params& p, double sampleRate, Buffer& L, Buffer& R, int origin);

}  // namespace echolalia
