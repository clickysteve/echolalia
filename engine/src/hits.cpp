#include "hits.h"

#include <algorithm>
#include <cmath>
#include <limits>

#include "dsp.h"

namespace echolalia {

/** a hit starts this much early, so that the shortest fade-in is over before the stick lands */
static constexpr double kPre = 0.002;
static constexpr double kLongest = 0.4;
static constexpr double kShortest = 0.03;
/** two onsets closer than this are one hit */
static constexpr double kApart = 0.05;

HopLevels::HopLevels(double sr) : hop(std::max(1, int(roundHalfUp(kSeconds * sr)))) {}

bool HopLevels::feed(double v) {
  e += v * v;
  const double bend = v - 2 * last + last2;
  h += bend * bend / 16;
  last2 = last;
  last = v;
  if (++n < hop) return false;
  full = float(10 * std::log10(e / hop + 1e-10));
  top = float(10 * std::log10(h / hop + 1e-10));
  n = 0;
  e = h = 0;
  return true;
}

double riseOf(const float* x, double gate) {
  // loudest of the hops before, floored at the gate so that noise near silence is never an onset
  const double before = *std::max_element(x, x + 5);
  const double now = std::max(x[6], x[7]);
  return now > gate ? now - std::max(before, gate - 12) : 0;
}

/** Mostly low: a kick (or a low tom). Hardly anything but high: a hat or cymbal. Otherwise a snare, clap or rim. */
template <class At>
static Drum classify(At at, int from, int to, double sr) {
  int n = 256;
  while (n < to - from) n *= 2;
  std::vector<double> re(size_t(n), 0.0);
  std::vector<double> im(size_t(n), 0.0);
  for (int i = from; i < to; i++) re[size_t(i - from)] = at(i);
  fft(re.data(), im.data(), n);
  double low = 0;
  double mid = 0;
  double high = 0;
  for (int k = 1; k < n / 2; k++) {
    const double hz = (k * sr) / n;
    const double e = re[size_t(k)] * re[size_t(k)] + im[size_t(k)] * im[size_t(k)];
    (hz < 160 ? low : hz < 3500 ? mid : high) += e;
  }
  const double all = low + mid + high + 1e-12;
  if (low / all > 0.6) return Drum::kick;
  return high / all > 0.85 ? Drum::hat : Drum::snare;
}

std::vector<Hit> findHits(const float* const* audio, int channels, int frames, double sr) {
  std::vector<Hit> out;
  const auto at = [&](int i) {
    double v = 0;
    for (int c = 0; c < channels && i >= 0 && i < frames; c++) v += audio[c][i];
    return v / channels;
  };
  HopLevels levels(sr);
  const int hop = levels.hop;
  const int count = frames / hop;
  if (count < 8) return out;
  // six steps of silence before the first and one after the last
  std::vector<float> full(6, -100.f);
  std::vector<float> top = full;
  for (int i = 0; i < count * hop; i++) {
    if (!levels.feed(at(i))) continue;
    full.push_back(levels.full);
    top.push_back(levels.top);
  }
  full.push_back(-100.f);
  top.push_back(-100.f);
  const auto level = [&](int f) { return double(full[size_t(f + 6)]); };
  const double peak = *std::max_element(full.begin(), full.end());
  if (peak < -60) return out;
  const double gateFull = peak - 36;
  const double gateTop = double(*std::max_element(top.begin(), top.end())) - 32;

  std::vector<int> starts;
  const int apart = int(roundHalfUp(kApart / HopLevels::kSeconds));
  int last = -apart;
  for (int f = 0; f < count; f++) {
    if (f - last < apart || (riseOf(&full[size_t(f)], gateFull) <= 9 && riseOf(&top[size_t(f)], gateTop) <= 11)) continue;
    last = f;
    // to the sample: where it first reaches a good part of what it is about to
    const int from = std::max(0, (f - 1) * hop);
    const int to = std::min(frames, (f + 3) * hop);
    double step = 0;
    for (int i = from + 1; i < to; i++) step = std::max(step, std::abs(at(i) - at(i - 1)));
    int i = from + 1;
    while (i < to - 1 && std::abs(at(i) - at(i - 1)) < 0.25 * step) i++;
    starts.push_back(std::max(0, i - int(roundHalfUp(kPre * sr))));
  }

  for (size_t n = 0; n < starts.size(); n++) {
    const int start = starts[n];
    int limit = std::min(frames, start + int(roundHalfUp(kLongest * sr)));
    if (n + 1 < starts.size()) limit = std::min(limit, starts[n + 1] - 1);
    double loud = -100;
    const int first = start / hop;
    int end = first;
    for (int f = first; f < limit / hop; f++) {
      loud = std::max(loud, level(f));
      if (level(f) > loud - 34) end = f + 1;
      // quiet for 30 ms: over
      else if (f - end > 10) break;
    }
    const int stop = std::min(limit, end * hop);
    if (stop - start < kShortest * sr) continue;
    out.push_back({{start, stop}, classify(at, start, std::min(stop, start + int(roundHalfUp(0.09 * sr))), sr)});
  }
  return out;
}

}  // namespace echolalia
