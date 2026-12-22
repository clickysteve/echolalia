#include "pitch.h"

#include <algorithm>
#include <cmath>
#include <limits>

#include "maths.h"

namespace echolalia {

double semitonesToRatio(double st) { return std::pow(2.0, st / 12); }
double hzToMidi(double hz) { return 69 + 12 * std::log2(hz / 440); }

static int mod(int a, int n) { return ((a % n) + n) % n; }

Scale scaleOf(Scale scale, int key) {
  if (scale == Scale::chromatic || key == 0) return scale;
  const bool five = scale == Scale::majorPentatonic || scale == Scale::minorPentatonic;
  if (key > 12) return five ? Scale::minorPentatonic : Scale::minor;
  return five ? Scale::majorPentatonic : Scale::major;
}

Notes scaleNotes(Scale wanted, int key, Sung sung) {
  const Scale scale = scaleOf(wanted, key);
  if (scale == Scale::chromatic) return std::nullopt;
  const ScaleTones& s = kScales[int(scale)];
  const int above = key == 0 || !sung ? 0 : int(roundHalfUp(*sung)) - (key - 1) % 12;
  std::vector<int> out;
  for (int st = -kMaxSemitones; st <= kMaxSemitones; st++) {
    const int tone = mod(st + above, 12);
    if (std::find(s.tones, s.tones + s.count, tone) != s.tones + s.count) out.push_back(st);
  }
  return out;
}

double snapToNotes(double st, const Notes& notes) {
  if (!notes) return st;
  double best = 0;
  double bestD = std::numeric_limits<double>::infinity();
  for (const int n : *notes) {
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
 * `n` steps away from the fragment, up (1) or down (-1). After turning round it comes back as far
 * as step `low`: 0 is the fragment's own note.
 */
static double walk(int n, int dir, int low, double interval, const Notes& notes) {
  if (interval <= 0) return 0;
  if (!notes) return dir * interval * bounce(n, low, int(std::floor(kMaxSemitones / interval)));
  std::vector<int> way;
  for (const int st : *notes)
    if (st * dir > 0) way.push_back(st);
  std::sort(way.begin(), way.end(), [dir](int a, int b) { return dir * (a - b) < 0; });
  const int size = std::min(int(way.size()), std::max(1, int(roundHalfUp(interval))));
  const int k = size * bounce(n, low, int(way.size()) / size);
  return k ? way[size_t(k - 1)] : 0;
}

std::vector<double> patternOffsets(const Params& p, int count, Sung sung) {
  const Notes notes = scaleNotes(p.scale, p.key, sung);
  std::vector<double> out;
  for (int i = 0; i < count; i++) {
    switch (p.pattern) {
      case Pattern::custom: out.push_back(clamp(i < kMaxRepeats ? p.custom[i] : 0, -kMaxSemitones, kMaxSemitones)); break;
      case Pattern::up: out.push_back(walk(i + 1, 1, 0, p.interval, notes)); break;
      case Pattern::alternate: out.push_back(walk((i >> 1) + 1, i % 2 ? -1 : 1, 1, p.interval, notes)); break;
      case Pattern::down: out.push_back(walk(i + 1, -1, 0, p.interval, notes)); break;
    }
  }
  return out;
}

}  // namespace echolalia
