#include "endings.h"

#include <algorithm>
#include <cmath>
#include <limits>

#include "maths.h"

namespace echolalia {

static constexpr double kHop = 0.01;
/** longest suggested fragment, in hops */
static constexpr int kTail = 24;
static constexpr double kShortest = 0.07;

EndingFinder::EndingFinder(double sr, int ch) : sampleRate(sr), channels(ch), hop(std::max(1, int(roundHalfUp(kHop * sr)))) {}

void EndingFinder::feed(const float* const* audio, int n) {
  for (int i = 0; i < n; i++) {
    double v = 0;
    for (int c = 0; c < channels; c++) v += audio[c][i];
    energy += v * v;
    if (v * last < 0) crossings++;
    last = v;
    if (++inHop < hop) continue;
    db.push_back(float(10 * std::log10(energy / hop + 1e-12)));
    // mostly crossing zero at consonant rates: an s or a t, not a vowel
    vowel.push_back((double(crossings) / hop) * sampleRate < 5500);
    inHop = crossings = 0;
    energy = last = 0;
  }
}

std::vector<Fragment> EndingFinder::finish() const {
  std::vector<Fragment> out;
  const int count = int(db.size());
  if (!count) return out;
  std::vector<float> sorted = db;
  std::sort(sorted.begin(), sorted.end());
  const double loud = sorted[size_t(count * 0.97)];
  const double floor = sorted[size_t(count * 0.05)];
  if (loud < -65) return out;
  const double gate = std::max(loud - 30, std::min(floor + 8, loud - 12));
  const auto level = [&](int f) { return double(db[size_t(f)]); };

  const auto syllable = [&](int a, int b) {
    double peak = -std::numeric_limits<double>::infinity();
    for (int f = a; f < b; f++) peak = std::max(peak, level(f));
    int end = b;
    while (end > a && level(end - 1) < peak - 14) end--;
    // back from the end while it still belongs to the same held sound
    int start = end;
    while (start > a && end - start < kTail && level(start - 1) > peak - 14) start--;
    if ((end - start) * kHop < kShortest) return;
    // when the tail reaches the syllable's start, leave its attack (the consonant) out
    if (start == a) start += std::min(3, (end - start) / 4);
    out.push_back({start * hop, end * hop});
  };
  constexpr double dip = 7;
  int a = -1;
  double peak = 0;
  int low = 0;
  for (int f = 0; f <= count; f++) {
    const bool on = f < count && level(f) > gate && vowel[size_t(f)];
    if (!on) {
      if (a >= 0) syllable(a, f);
      a = -1;
      continue;
    }
    if (a < 0) {
      a = f;
      peak = level(f);
      low = f;
      continue;
    }
    if (level(f) < level(low)) low = f;
    // risen again well above a dip that was well below the peak: a new syllable began at the dip
    if (level(f) > level(low) + dip && peak > level(low) + dip) {
      syllable(a, low);
      a = low;
      peak = level(f);
      low = f;
    } else if (level(f) > peak) {
      peak = level(f);
      low = f;
    }
  }
  return out;
}

}  // namespace echolalia
