/**
 * Every setting of the effect. One flat struct, and one table (`kParams`) that describes it: the
 * plugin makes its host parameters from the table, and test/engine.test.ts checks that the
 * interface's own copy (src/engine/params.ts) says the same.
 */
#pragma once
#include <string>

namespace echolalia {

constexpr int kMaxRepeats = 32;
/** Pitch limit either way, in semitones (tape at -24 is quarter speed). */
constexpr int kMaxSemitones = 24;
constexpr double kMinFragmentSeconds = 0.01;
constexpr double kMaxFragmentSeconds = 10;

enum class Anchor { start, end };
enum class Pattern { down, up, alternate, custom };
enum class Scale { chromatic, major, minor, majorPentatonic, minorPentatonic };
enum class Mode { tape, stretch };
/** STRETCH algorithm; automatic = voice when the fragment has a clear single pitch, else chord */
enum class Method { automatic, voice, chord, grain };
enum class SpreadShape { pingpong, sweep, widen };
enum class Tails { ring, cut };
enum class Reverse { off, alternate, all };
/** what the original does under the cascade */
enum class Original { mix, duck, cut, insert };
enum class Character { clean, bits12, bitcrush, rate, drive, cassette, vinyl, radio };

struct Params {
  int repeats = 6;
  bool sync = true;
  double bpm = 120;
  /** index into kDivisions */
  int division = 5;
  /** free spacing, ms */
  double ms = 250;
  /** each gap is this % shorter (+) or longer (-) than the last */
  double rush = 0;
  Anchor anchor = Anchor::start;
  Pattern pattern = Pattern::down;
  /** from one step to the next: notes of the scale, or semitones when the scale is chromatic */
  double interval = 1;
  Scale scale = Scale::major;
  /** 0 = not known (the note of the fragment is the tonic), 1..12 C to B major, 13..24 C to B minor */
  int key = 0;
  Mode mode = Mode::stretch;
  Method method = Method::automatic;
  /** STRETCH: 0 = formants move with the pitch, 100 = they stay (the same mouth sings) */
  double formant = 60;
  /** % quieter each repetition is than the last */
  double decay = 14;
  double spread = 40;
  SpreadShape spreadShape = SpreadShape::pingpong;
  double attack = 6;
  double release = 60;
  Tails tails = Tails::ring;
  Reverse reverse = Reverse::off;
  /** 0 = original only, 50 = both at full level, 100 = cascade only */
  double mix = 50;
  Original original = Original::mix;
  Character character = Character::clean;
  /** semitones, used when pattern is custom */
  double custom[kMaxRepeats] = {};

  double get(int index) const;
  /** Clamped to what the table allows; anything that is not a number is ignored. */
  void set(int index, double value);
};

enum class Kind { number, integer, toggle, choice };

struct ParamInfo {
  const char* id;
  /** what a host shows */
  const char* name;
  Kind kind;
  double min, max, def;
  const char* unit;
  /** choices separated by '|': as saved, and as shown */
  const char* choices;
  const char* labels;
};

constexpr int kParamCount = 24;
extern const ParamInfo kParams[kParamCount];
/** -1 when there is none */
int paramIndex(const char* id);

constexpr int kDivisionCount = 11;
/** Rhythmic divisions, in quarter-note beats. */
extern const double kDivisions[kDivisionCount];

struct ScaleTones {
  int count;
  int tones[12];
};
extern const ScaleTones kScales[5];

/** The table as JSON. */
std::string describe();

}  // namespace echolalia
