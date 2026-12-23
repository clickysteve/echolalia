/**
 * When to catch, without a finger on the button: at the end of a phrase, on a drum hit, or on the
 * bars of the song. These listen sample by sample on the audio thread, so nothing here allocates.
 */
#pragma once
#include <cstdint>

#include "hits.h"

namespace echolalia {

/** what sets a cascade off. CATCH does in all of them. */
enum class When { phrases, hits, bars, byHand };
/** which drum HITS waits for */
enum class Which { any, kick, snare, hat };
/** what is caught */
enum class Find { word, hit, now };
/** how long a cascade goes on: all its repetitions; round and round for a while; until the singer comes back */
enum class Lasts { asSet, fill, untilSung };

/** Lengths in bars: for BARS (all six) and for FILL (the first five). */
constexpr int kBarCount = 6;
constexpr double kBars[kBarCount] = {0.25, 0.5, 1, 2, 4, 8};

/** Follows a voice: when a phrase begins, and when it has been over for a while. */
class PhraseEar {
 public:
  void prepare(double sampleRate);
  enum Event { nothing, began, ended };
  /** `db`: the level of a step that ended at frame `end`. `sens`: 0..100. `gap`: frames of quiet that end a phrase. */
  Event hear(double db, int64_t end, double sens, int64_t gap);
  /** something sounds now */
  bool on = false;
  int64_t beganAt = 0;
  /** the last frame that was not quiet */
  int64_t lastOn = 0;

 private:
  int hop = 1;
  double fall = 0, level = -100, loud = -40;
  bool open = false;
  int run = 0, sounded = 0;
};

/** Drum hits as they happen: findHits (hits.h) without knowing what comes next. */
class HitEar {
 public:
  void prepare(double sampleRate);
  void feed(double v);
  /** After `feed` has completed a step (see HopLevels) that ended at frame `end`. True for a new hit: `start` is where. */
  bool hear(double full, double top, int64_t end, double sens);
  /** long enough after a hit to say what it was */
  int64_t knowsAt() const { return start + know; }
  Drum kind() const;
  int64_t start = 0;

 private:
  struct Filter {
    double b0 = 0, b1 = 0, b2 = 0, a1 = 0, a2 = 0, x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    void set(double sampleRate, double hz, double q, bool high);
    double operator()(double x);
  };
  static constexpr int kRecent = 4096;
  static constexpr int kSteps = 32;
  double rate = 44100;
  int hop = 1;
  int64_t know = 0, last = 0;
  float fulls[8], tops[8];
  double peakFull = 0, peakTop = 0, fall = 0;
  Filter low[2], high[2];
  double sum[3] = {};
  /** energy of each step: all, low, high */
  double steps[kSteps][3] = {};
  int64_t count = 0, startStep = 0;
  float recent[kRecent] = {};
  int64_t heard = 0;
};

/** 0..1, always the same for the same place: a bounce rolls the dice as playback did. */
double diceAt(int64_t place);

}  // namespace echolalia
