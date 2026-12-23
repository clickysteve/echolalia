#include "pitch.h"

#include <algorithm>
#include <cmath>
#include <limits>

#include "maths.h"

namespace echolalia {

double semitonesToRatio(double st) { return std::pow(2.0, st / 12); }
double hzToMidi(double hz) { return 69 + 12 * std::log2(hz / 440); }

static int mod12(int n) { return ((n % 12) + 12) % 12; }
static bool minorish(Scale s) { return s == Scale::minor || s == Scale::minorPentatonic || s == Scale::blues || s == Scale::harmonicMinor || s == Scale::minorChord; }
static bool majorish(Scale s) { return s == Scale::major || s == Scale::majorPentatonic || s == Scale::majorChord; }
/** On these, UP and DOWN walk from chord tone to chord tone: an arpeggio. */
static bool chord(Scale s) { return s == Scale::majorChord || s == Scale::minorChord || s == Scale::seventhChord; }

int homeOffset(int key, Scale scale, const Tuning& t) {
  if (key == 0 || !t.note) return 0;
  int root = key - 2;
  if (key == 1) {
    if (!t.song) return 0;
    root = t.song->root;
    if (t.song->minor && majorish(scale)) root += 3;
    else if (!t.song->minor && minorish(scale)) root -= 3;
  }
  return mod12(root - int(roundHalfUp(*t.note)));
}

/** Every note of the scale within the pitch limits, low to high. */
static std::vector<int> scaleNotes(Scale scale, int home) {
  const ScaleTones& s = kScales[int(scale)];
  std::vector<int> out;
  for (int n = -kMaxSemitones; n <= kMaxSemitones; n++)
    if (std::find(s.tones, s.tones + s.count, mod12(n - home)) != s.tones + s.count) out.push_back(n);
  return out;
}

double snapToScale(double st, Scale scale, int home) {
  // so that a run of whole tones keeps moving instead of sticking on a note
  if (scale == Scale::chromatic) return st;
  double best = 0;
  double bestD = std::numeric_limits<double>::infinity();
  for (const int n : scaleNotes(scale, home)) {
    const double d = std::abs(n - st);
    if (d < bestD - 1e-9 || (std::abs(d - bestD) <= 1e-9 && std::abs(double(n)) > std::abs(best))) {
      best = n;
      bestD = d;
    }
  }
  return best;
}

/**
 * low, low + 1 ... top ... low + 1, low, low + 1 ...: a run that reaches the limit turns round
 * instead of sticking there. `n` counts from `low`.
 */
static int bounce(int n, int low, int top) {
  const int span = top - low;
  if (span <= 0) return top;
  const int k = (n - low) % (2 * span);
  return low + (k <= span ? k : 2 * span - k);
}

/**
 * `n` steps from the fragment, up (1) or down (-1), in notes of the scale. After turning round it
 * comes back as far as step `low`: 0 is the fragment's own note.
 */
static double walk(const Params& p, int home, int n, int dir, int low) {
  if (p.interval <= 0) return 0;
  if (p.scale == Scale::chromatic) return dir * p.interval * bounce(n, low, int(std::floor(kMaxSemitones / p.interval)));
  std::vector<int> way;
  for (const int st : scaleNotes(p.scale, home))
    if (st * dir > 0) way.push_back(st);
  if (dir < 0) std::reverse(way.begin(), way.end());
  const int size = std::min(int(way.size()), std::max(1, int(roundHalfUp(p.interval))));
  const int k = size * bounce(n, low, int(way.size()) / size);
  return k ? way[size_t(k - 1)] : 0;
}

/** An arpeggio in semitones: the chord tone nearest to one step further on, always a new one; it turns round at the limits. */
static std::vector<double> arpeggio(const Params& p, int home, int count) {
  std::vector<double> out(size_t(count), 0.0);
  if (p.interval == 0) return out;
  const std::vector<int> notes = scaleNotes(p.scale, home);
  int dir = p.pattern == Pattern::up ? 1 : -1;
  int at = 0;
  for (double& st : out) {
    const auto ahead = [&](int n) { return dir * (n - at) > 0; };
    if (std::none_of(notes.begin(), notes.end(), ahead)) dir = -dir;
    const double want = at + dir * p.interval;
    int best = 0;
    bool any = false;
    for (const int n : notes) {
      if (!ahead(n)) continue;
      const double d = std::abs(n - want) - std::abs(best - want);
      if (!any || d < 0 || (d == 0 && dir * (n - best) > 0)) best = n;
      any = true;
    }
    st = at = best;
  }
  return out;
}

std::vector<double> patternOffsets(const Params& p, int count, const Tuning& t) {
  const int home = homeOffset(p.key, p.scale, t);
  const int dir = p.pattern == Pattern::up ? 1 : -1;
  const bool alternate = p.pattern == Pattern::alternate;
  if (p.pattern != Pattern::custom && p.stepIn == StepIn::semitones && !alternate && chord(p.scale)) return arpeggio(p, home, count);
  std::vector<double> out;
  for (int i = 0; i < count; i++) {
    if (p.pattern == Pattern::custom) out.push_back(clamp(i < kMaxRepeats ? p.custom[i] : 0, -kMaxSemitones, kMaxSemitones));
    else if (p.stepIn == StepIn::notes) out.push_back(alternate ? walk(p, home, (i >> 1) + 1, i % 2 ? -1 : 1, 1) : walk(p, home, i + 1, dir, 0));
    else out.push_back(snapToScale(clamp(alternate ? (i % 2 ? -p.interval : p.interval) : dir * p.interval * (i + 1), -kMaxSemitones, kMaxSemitones), p.scale, home));
  }
  return out;
}

std::vector<double> harmonyNotes(const Params& p, double st, const Tuning& t) {
  std::vector<double> out;
  if (p.harmony == Harmony::none) return out;
  const auto add = [&](double n) {
    if (n <= kMaxSemitones) out.push_back(n);
  };
  if (p.harmony == Harmony::octave) {
    add(st + 12);
    return out;
  }
  // chords and pentatonics have no third on every note: harmonise in the seven-note scale around them
  const Scale seven = p.scale == Scale::harmonicMinor ? p.scale : minorish(p.scale) ? Scale::minor : Scale::major;
  const int home = homeOffset(p.key, p.scale, t);
  const std::vector<int> notes = scaleNotes(seven, home);
  const auto here = std::find(notes.begin(), notes.end(), int(snapToScale(st, seven, home)));
  // a note drawn between two of the scale keeps its distance from its neighbour
  const auto above = [&](int degrees) {
    if (notes.end() - here > degrees) add(st + here[degrees] - *here);
  };
  if (p.harmony != Harmony::fifth) above(2);
  if (p.harmony != Harmony::third) above(4);
  return out;
}

}  // namespace echolalia
