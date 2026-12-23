#include <algorithm>

#include "dsp.h"

namespace echolalia {

static double similarity(const Buffer& x, int a, int b, int half) {
  double ab = 0;
  double aa = 0;
  double bb = 0;
  for (int k = -half; k <= half; k++) {
    const double p = at(x, a + k);
    const double q = at(x, b + k);
    ab += p * q;
    aa += p * p;
    bb += q * q;
  }
  return aa > 0 && bb > 0 ? ab / std::sqrt(aa * bb) : 0;
}

static std::vector<double> follow(const Buffer& x, const PeriodTrack& track, int peak, int dir) {
  std::vector<double> out;
  double m = peak;
  for (;;) {
    const double T = track.at(m);
    const int here = int(roundHalfUp(m));
    const int guess = int(roundHalfUp(m + dir * T));
    if (guess < 0 || guess >= int(x.size())) return out;
    const int reach = std::max(2, int(roundHalfUp(T * 0.15)));
    const int half = int(roundHalfUp(T * 0.5));
    Buffer s(size_t(2 * reach + 1));
    size_t best = size_t(reach);
    for (size_t k = 0; k < s.size(); k++) {
      s[k] = float(similarity(x, here, guess - reach + int(k), half));
      if (s[k] > s[best]) best = k;
    }
    double frac = 0;
    if (best > 0 && best < s.size() - 1) {
      const double den = double(s[best - 1]) - 2 * double(s[best]) + s[best + 1];
      if (den < -1e-9) frac = (double(s[best - 1]) - s[best + 1]) / (2 * den);
    }
    // silence or noise: keep the expected spacing. (m - here) carries the fraction along.
    m = s[best] > 0.3 ? guess - reach + int(best) + frac + (m - here) : m + dir * T;
    out.push_back(m);
  }
}

std::vector<double> pitchMarks(const Buffer& x, const PeriodTrack& track) {
  size_t peak = 0;
  for (size_t i = 1; i < x.size(); i++)
    if (std::abs(x[i]) > std::abs(x[peak])) peak = i;
  std::vector<double> out = follow(x, track, int(peak), -1);
  std::reverse(out.begin(), out.end());
  out.push_back(double(peak));
  const std::vector<double> after = follow(x, track, int(peak), 1);
  out.insert(out.end(), after.begin(), after.end());
  return out;
}

Cycles fixedGrid(int frames, double period) {
  Cycles c;
  for (double m = 0; m < frames; m += period) c.marks.push_back(m);
  c.track.hop = frames;
  c.track.periods = {float(period), float(period)};
  return c;
}

HoldMap::HoldMap(int length, int more, double t) : extra(more), turn(t) {
  const double rounds = std::max(1.0, roundHalfUp(extra / (0.8 * length)));
  // each way; never back past the first tenth, where the attack is
  width = std::min(extra / (2 * rounds), std::max(1.0, turn - 0.1 * length));
  speed = (2 * rounds * width) / extra;
}
double HoldMap::operator()(double t) const {
  if (t <= turn) return t;
  if (t >= turn + extra) return t - extra;
  const double k = std::fmod((t - turn) * speed, 2 * width);
  return turn - (k <= width ? k : 2 * width - k);
}

Channels psola(const Channels& channels, int start, int length, double ratio, double fr, const Cycles& cycles, const HoldMap* held) {
  const std::vector<double>& marks = cycles.marks;
  const PeriodTrack& track = cycles.track;
  Channels out(channels.size(), Buffer(size_t(length)));
  const SincReader read(fr, 8);
  size_t near = 0;
  // begin a couple of cycles early, exactly on a mark, so the first cycles are already whole
  size_t from = 0;
  while (from + 1 < marks.size() && marks[from + 1] < start) from++;
  double t = marks.empty() ? start : marks[from];
  while (t > start - 2 * track.at(start)) t -= track.at(t) / ratio;
  const int end = start + length;
  for (;;) {
    // where in the source: the same place, unless the note is held
    const double s = held ? start + (*held)(t - start) : t;
    const double T = track.at(s);
    const double half = T / fr;
    if (t - half >= end) break;
    while (near + 1 < marks.size() && std::abs(marks[near + 1] - s) <= std::abs(marks[near] - s)) near++;
    while (near > 0 && std::abs(marks[near - 1] - s) < std::abs(marks[near] - s)) near--;
    const double mark = marks.empty() ? s : marks[near];
    const int a = std::max(start, int(std::ceil(t - half)));
    const int b = std::min(end - 1, int(std::floor(t + half)));
    for (int i = a; i <= b; i++) {
      const double u = i - t;
      const double w = 0.5 + 0.5 * std::cos((kPi * u) / half);
      for (size_t c = 0; c < channels.size(); c++) {
        float& o = out[c][size_t(i - start)];
        o = float(o + w * read(channels[c], mark + u * fr));
      }
    }
    t += T / ratio;
  }
  return out;
}

}  // namespace echolalia
