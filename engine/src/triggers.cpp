#include "triggers.h"

#include <algorithm>
#include <cmath>

#include "maths.h"

namespace echolalia {

// ------------------------------------------------------------------ phrases

void PhraseEar::prepare(double sr) {
  *this = {};
  hop = HopLevels(sr).hop;
  // slow enough that a low voice does not flicker between its own pulses
  fall = 330 * hop / sr;
}

PhraseEar::Event PhraseEar::hear(double db, int64_t end, double sens, int64_t gap) {
  level = std::max(db, level - fall);
  // what counts as quiet follows the singer, slowly
  loud = std::max({level, loud - fall / 110, -40.0});
  const double gate = std::max(-30 - 0.4 * sens, loud - (18 + 0.24 * sens));
  on = level > (on ? gate - 4 : gate);
  if (on) {
    lastOn = end;
    run++;
    if (open) sounded++;
    else if (run >= 3) {
      open = true;
      sounded = run;
      beganAt = end - int64_t(run) * hop;
      return began;
    }
    return nothing;
  }
  run = 0;
  if (!open || end - lastOn < gap) return nothing;
  open = false;
  // a click or a pop is no phrase
  return sounded * HopLevels::kSeconds >= 0.07 ? ended : nothing;
}

// ------------------------------------------------------------------ hits

/** two onsets closer than this are one hit */
static constexpr double kApart = 0.05;
static constexpr double kKnow = 0.045;
/** a hit starts this much early, so that the shortest fade-in is over before the stick lands */
static constexpr double kPre = 0.002;

void HitEar::Filter::set(double sr, double hz, double q, bool isHigh) {
  *this = {};
  const double w = 2 * kPi * std::min(hz / sr, 0.45);
  const double c = std::cos(w);
  const double a = std::sin(w) / (2 * q);
  const double g = (isHigh ? 1 + c : 1 - c) / (1 + a);
  b0 = b2 = g / 2;
  b1 = isHigh ? -g : g;
  a1 = -2 * c / (1 + a);
  a2 = (1 - a) / (1 + a);
}
double HitEar::Filter::operator()(double x) {
  const double y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
  x2 = x1;
  x1 = x;
  y2 = y1;
  // (never so small that it takes long to calculate with)
  y1 = std::abs(y) < 1e-15 ? 0 : y;
  return y;
}

void HitEar::prepare(double sr) {
  *this = {};
  rate = sr;
  hop = HopLevels(sr).hop;
  know = int64_t(kKnow * sr);
  last = -int64_t(sr);
  std::fill(fulls, fulls + 8, -100.f);
  std::fill(tops, tops + 8, -100.f);
  peakFull = peakTop = -42;
  fall = 2 * hop / sr;
  // Butterworth, fourth order
  const double q[2] = {0.54119610, 1.30656296};
  for (int i = 0; i < 2; i++) {
    low[i].set(sr, 160, q[i], false);
    high[i].set(sr, 3500, q[i], true);
  }
}

void HitEar::feed(double v) {
  recent[heard++ % kRecent] = float(v);
  const double l = low[1](low[0](v));
  const double h = high[1](high[0](v));
  sum[0] += v * v;
  sum[1] += l * l;
  sum[2] += h * h;
}

bool HitEar::hear(double full, double top, int64_t end, double sens) {
  std::copy(sum, sum + 3, steps[count++ % kSteps]);
  std::fill(sum, sum + 3, 0.0);
  std::copy(fulls + 1, fulls + 8, fulls);
  std::copy(tops + 1, tops + 8, tops);
  fulls[7] = float(full);
  tops[7] = float(top);
  peakFull = std::max({full, peakFull - fall, -42.0});
  peakTop = std::max({top, peakTop - fall, -42.0});
  const double depth = 12 + 0.28 * sens;
  if (end - last < int64_t(kApart * rate)) return false;
  if (riseOf(fulls, peakFull - depth) <= 9 && riseOf(tops, peakTop - depth + 3) <= 11) return false;
  last = end;
  // to the sample: where it first reaches a good part of what it is about to
  const int reach = int(std::min<int64_t>({int64_t(3) * hop, heard - 1, kRecent - 1}));
  const auto jump = [&](int back) { return std::abs(double(recent[(heard - back) % kRecent]) - recent[(heard - back - 1) % kRecent]); };
  double step = 0;
  for (int b = reach; b >= 1; b--) step = std::max(step, jump(b));
  int b = reach;
  while (b > 1 && jump(b) < 0.25 * step) b--;
  start = std::max<int64_t>(0, end - b - int64_t(roundHalfUp(kPre * rate)));
  startStep = count - 1 - (b - 1) / hop;
  return true;
}

Drum HitEar::kind() const {
  double e[3] = {};
  for (int64_t s = std::max(startStep, count - kSteps); s < count; s++)
    for (int i = 0; i < 3; i++) e[i] += steps[s % kSteps][i];
  const double all = e[0] + 1e-12;
  if (e[1] / all > 0.6) return Drum::kick;
  return e[2] / all > 0.85 ? Drum::hat : Drum::snare;
}

double diceAt(int64_t place) {
  uint64_t x = uint64_t(place) + 0x9E3779B97F4A7C15ull;
  x = (x ^ (x >> 30)) * 0xBF58476D1CE4E5B9ull;
  x = (x ^ (x >> 27)) * 0x94D049BB133111EBull;
  return double((x ^ (x >> 31)) >> 11) / 9007199254740992.0;
}

}  // namespace echolalia
