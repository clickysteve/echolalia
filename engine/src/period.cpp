#include <algorithm>
#include <limits>

#include "dsp.h"

namespace echolalia {

static constexpr double kLowest = 65;
static constexpr double kHighest = 1100;
/** YIN's aperiodicity below which a frame counts as pitched */
static constexpr double kClear = 0.18;
/** below this, check that the fundamental is really there */
static constexpr double kLow = 150;

/**
 * Notes of a chord share a common period too, two octaves down: a pitch that nobody is singing. A
 * voice that low has energy in its first two harmonics; a chord has none there.
 */
static bool hasFundamental(const Buffer& y, int from, int length, double hz, double sr) {
  double total = 0;
  double re[2] = {0, 0};
  double im[2] = {0, 0};
  for (int i = 0; i < length; i++) {
    const double v = at(y, from + i) * (0.5 - 0.5 * std::cos((2 * kPi * i) / length));
    total += v * v;
    for (int h = 0; h < 2; h++) {
      const double a = (2 * kPi * hz * (h + 1) * i) / sr;
      re[h] += v * std::cos(a);
      im[h] += v * std::sin(a);
    }
  }
  // a lone sine scores 1
  const double share = (re[0] * re[0] + im[0] * im[0] + re[1] * re[1] + im[1] * im[1]) / (total * length * (1.0 / 3) + 1e-12);
  return share > 0.02;
}

/** Replace zeros with the nearest known values (interpolated between two). */
static void fillGaps(Buffer& p, double fallback) {
  int prev = -1;
  const int n = int(p.size());
  for (int i = 0; i <= n; i++) {
    if (i < n && p[size_t(i)] == 0) continue;
    for (int k = prev + 1; k < i; k++) {
      const double a = prev >= 0 ? p[size_t(prev)] : i < n ? p[size_t(i)] : fallback;
      const double b = i < n ? p[size_t(i)] : a;
      p[size_t(k)] = float(a + ((b - a) * (k - prev)) / (i - prev));
    }
    prev = i;
  }
}

PeriodTrack trackPeriods(const Buffer& x, double sampleRate) {
  const int dec = std::max(1, int(std::floor(sampleRate / 11025)));
  const int n = int(x.size()) / dec;
  const double sr = sampleRate / dec;
  const int lagMin = std::max(2, int(std::floor(sr / kHighest)));
  const int lagMax = int(std::ceil(sr / kLowest));
  const int win = lagMax;
  const int hop = std::max(1, int(roundHalfUp(sr * 0.008)));
  // silence after the end, so that a short sound can be searched like a long one
  Buffer y(size_t(n + 2 * (win + lagMax) + 4));
  for (int i = 0; i < n; i++) {
    double s = 0;
    for (int k = 0; k < dec; k++) s += x[size_t(i * dec + k)];
    y[size_t(i)] = float(s / dec);
  }
  const int count = std::max(1, std::max(0, n - 1) / hop + 1);
  PeriodTrack out;
  out.periods.resize(size_t(count));
  Buffer d(size_t(lagMax) + 2);
  double energy = 0;
  double clear = 0;
  for (int f = 0; f < count; f++) {
    const int from = std::max(0, std::min(n - win - lagMax - 2, f * hop - ((win + lagMax) >> 1)));
    const float* q = y.data() + from;
    double e = 0;
    for (int i = 0; i < win; i++) e += double(q[i]) * q[i];
    double running = 0;
    d[0] = 1;
    for (int lag = 1; lag <= lagMax + 1; lag++) {
      double s = 0;
      for (int i = 0; i < win; i++) {
        const double v = double(q[i]) - q[i + lag];
        s += v * v;
      }
      running += s;
      d[size_t(lag)] = float(running > 0 ? (s * lag) / running : 1);
    }
    // the shortest lag that is nearly as good as the best one: the best alone is often a multiple
    double least = std::numeric_limits<double>::infinity();
    for (int lag = lagMin; lag <= lagMax; lag++) least = std::min(least, double(d[size_t(lag)]));
    int best = -1;
    if (least < kClear) {
      best = lagMin;
      while (best <= lagMax && !(d[size_t(best)] <= least + 0.1 && d[size_t(best)] <= d[size_t(best) + 1])) best++;
      // still falling at the longest lag: the pitch is below what is looked for (a kick drum)
      if (best > lagMax) best = -1;
    }
    if (best > sr / kLow && !hasFundamental(y, from, 2 * win, sr / best, sr)) best = -1;
    energy += e;
    if (best > 0 && e > 1e-7) {
      clear += e;
      const double a = d[size_t(best) - 1];
      const double b = d[size_t(best)];
      const double c = d[size_t(best) + 1];
      const double den = a - 2 * b + c;
      out.periods[size_t(f)] = float((best + (den > 1e-9 ? (a - c) / (2 * den) : 0)) * dec);
    }
  }
  fillGaps(out.periods, sampleRate / 200);
  out.hop = hop * dec;
  out.voiced = energy > 0 ? clear / energy : 0;
  return out;
}

double PeriodTrack::at(double frame) const {
  const int last = int(periods.size()) - 1;
  const double f = std::max(0.0, std::min(double(last), frame / hop));
  const int i = int(f);
  const double a = periods[size_t(i)];
  const double b = periods[size_t(std::min(last, i + 1))];
  return a + (b - a) * (f - i);
}

}  // namespace echolalia
