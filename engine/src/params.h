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
/** Gaps that keep growing would soon be hours: repetitions that would start later than this are silent. */
constexpr double kMaxCascadeSeconds = 120;

enum class Anchor { start, end };
enum class Pattern { down, up, alternate, custom };
/** what `interval` counts */
enum class StepIn { notes, semitones };
enum class Scale { chromatic, major, minor, majorPentatonic, minorPentatonic, blues, harmonicMinor, majorChord, minorChord, seventhChord };
/** other voices on every repetition, in the scale */
enum class Harmony { none, third, fifth, octave, triad };
/** how the level moves over the cascade; draw = `levels` */
enum class Volume { fade, grow, swell, dip, accent, draw };
/** what a repetition does: sounds, lets the note before it go on instead, or keeps quiet */
enum class Step { note, hold, rest };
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
  /** index into kRhythms */
  int rhythm = 0;
  /** how late every second step comes: 0 = even, 67 = triplets, 100 = dotted */
  double swing = 0;
  /** 0..100: small, repeatable unevenness of time, level and pitch */
  double human = 0;
  Anchor anchor = Anchor::start;
  Pattern pattern = Pattern::down;
  /** from one repetition to the next, in `stepIn`; a chromatic scale's notes are semitones */
  double interval = 1;
  StepIn stepIn = StepIn::notes;
  Scale scale = Scale::major;
  /** where the scale starts: 0 = the fragment's own note, 1 = the key of the recording, 2..13 = C to B */
  int key = 1;
  Harmony harmony = Harmony::none;
  Mode mode = Mode::stretch;
  Method method = Method::automatic;
  /** STRETCH: 0 = formants move with the pitch, 100 = they stay (the same mouth sings) */
  double formant = 60;
  Volume volume = Volume::fade;
  /** % of level between one repetition and the next (how strong the accents are, for accent) */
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
  /** %, used when volume is draw; 0 is a rest */
  double levels[kMaxRepeats];
  Step steps[kMaxRepeats] = {};

  Params() {
    for (double& v : levels) v = 100;
  }
  /** By number: the settings of the table, then `custom`, `levels` and `steps`. kValueCount in all. */
  double get(int index) const;
  /** Clamped to what is allowed; anything that is not a number is ignored. */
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

constexpr int kParamCount = 30;
constexpr int kLaneCount = 3;
constexpr int kValueCount = kParamCount + kLaneCount * kMaxRepeats;
extern const ParamInfo kParams[kParamCount];
/** -1 when there is none */
int paramIndex(const char* id);

constexpr int kDivisionCount = 13;
/** Rhythmic divisions, in quarter-note beats. */
extern const double kDivisions[kDivisionCount];

struct ScaleTones {
  int count;
  int tones[12];
};
extern const ScaleTones kScales[10];

/** The gaps between repetitions, in steps, round and round. */
struct RhythmSteps {
  int count;
  int steps[5];
};
constexpr int kRhythmCount = 7;
extern const RhythmSteps kRhythms[kRhythmCount];

/** The table as JSON. */
std::string describe();

}  // namespace echolalia
