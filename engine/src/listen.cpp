#include "listen.h"

#include <algorithm>

#include "dsp.h"

namespace echolalia {

/** enough to know, and quick on a long recording */
static constexpr double kListen = 60;
using Twelve = std::array<double, 12>;
static size_t mod12(double n) { return size_t(((int(n) % 12) + 12) % 12); }

static Buffer monoAt(const float* const* audio, int channels, int frames, double sampleRate, double rate, double seconds, double& sr) {
  const int dec = std::max(1, int(std::floor(sampleRate / rate)));
  const int n = int(std::floor(std::min(double(frames), seconds * sampleRate) / dec));
  Buffer y(size_t(n), 0.f);
  for (int c = 0; c < channels; c++) {
    for (int i = 0; i < n; i++) {
      double s = 0;
      for (int k = 0; k < dec; k++) s += audio[c][i * dec + k];
      y[size_t(i)] = float(y[size_t(i)] + s / dec / channels);
    }
  }
  sr = sampleRate / dec;
  return y;
}

// how well each note belongs in a key (Krumhansl and Kessler, 1982)
static const double kMajor[12] = {6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88};
static const double kMinor[12] = {6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17};

static double correlation(const Twelve& a, const double* b, int shift) {
  double ma = 0;
  double mb = 0;
  for (size_t i = 0; i < 12; i++) {
    ma += a[i] / 12;
    mb += b[i] / 12;
  }
  double ab = 0;
  double aa = 0;
  double bb = 0;
  for (int i = 0; i < 12; i++) {
    const double x = a[size_t((i + shift) % 12)] - ma;
    const double y = b[i] - mb;
    ab += x * y;
    aa += x * x;
    bb += y * y;
  }
  return ab / std::sqrt(aa * bb + 1e-12);
}

/** Time spent on each note by a single voice or instrument, or nothing if there is more than one. */
static std::optional<Twelve> sungNotes(const Buffer& y, double sr) {
  const PeriodTrack track = trackPeriods(y, sr);
  if (track.voiced < 0.6) return std::nullopt;
  Twelve out{};
  const size_t count = track.periods.size();
  Buffer loud(count), midi(count);
  float most = 0;
  for (size_t f = 0; f < count; f++) {
    double e = 0;
    for (int i = 0; i < track.hop; i++) {
      const double v = at(y, (long long)(f)*track.hop + i);
      e += v * v;
    }
    loud[f] = float(std::sqrt(e / track.hop));
    most = std::max(most, loud[f]);
    midi[f] = float(hzToMidi(sr / track.periods[f]));
  }
  const double gate = 0.04 * most;
  double sum = 0;
  for (size_t f = 5; f + 5 < count; f++) {
    // held notes only: a slide (or speech, which is all slides) passes through notes it does not mean
    if (loud[f] <= gate || std::abs(double(midi[f - 5]) - midi[f]) >= 0.35 || std::abs(double(midi[f + 5]) - midi[f]) >= 0.35) continue;
    out[mod12(roundHalfUp(midi[f]))]++;
    sum++;
  }
  // under half a second of held notes is not a tune
  return sum * track.hop > 0.5 * sr ? out : Twelve{};
}

/** How much of each note there is in a mixture: spectral peaks, without the overtones. */
static Twelve heardNotes(const Buffer& y, double sr) {
  constexpr int N = 1024;
  Twelve chroma{};
  std::vector<double> re(N), im(N), mag(N / 2);
  struct Peak {
    double hz, m;
  };
  std::vector<Peak> peaks;
  for (size_t from = 0; from + N <= y.size(); from += N / 2) {
    double energy = 0;
    for (size_t i = 0; i < N; i++) {
      const double v = y[from + i];
      energy += v * v;
      re[i] = v * (0.5 - 0.5 * std::cos((2 * kPi * double(i)) / N));
      im[i] = 0;
    }
    if (energy / N < 1e-7) continue;
    fft(re.data(), im.data(), N);
    for (size_t k = 0; k < N / 2; k++) mag[k] = std::hypot(re[k], im[k]);
    Twelve here{};
    double sum = 0;
    // peaks only, placed between bins; a noise has them everywhere and so says nothing
    peaks.clear();
    double top = 0;
    for (size_t k = size_t(std::ceil((90 * N) / sr)); double(k) < (1300 * N) / sr && k < N / 2 - 1; k++) {
      const double m = mag[k];
      if (m <= mag[k - 1] || m < mag[k + 1]) continue;
      const double d = (mag[k + 1] - mag[k - 1]) / (2 * (2 * m - mag[k - 1] - mag[k + 1]) + 1e-12);
      peaks.push_back({((double(k) + d) * sr) / N, m});
      top = std::max(top, m);
    }
    for (const Peak& p : peaks) {
      // the third harmonic of a note is a fifth above it, and the fifth a third: not notes anybody sang
      bool overtone = false;
      for (const Peak& q : peaks)
        for (int h = 2; h <= 6 && !overtone; h++) overtone = q.m > 0.02 * top && std::abs((q.hz * h) / p.hz - 1) < 0.02;
      const double w = overtone ? 0.1 * p.m : p.m;
      here[mod12(roundHalfUp(hzToMidi(p.hz)))] += w;
      sum += w;
    }
    // a loud note counts for more, but not in proportion
    if (sum > 0)
      for (size_t i = 0; i < 12; i++) chroma[i] += (here[i] / sum) * std::sqrt(sum);
  }
  return chroma;
}

NoteCount countNotes(const float* const* audio, int channels, int frames, double sampleRate) {
  double sr;
  const Buffer voice = monoAt(audio, channels, frames, sampleRate, 11025, kListen / 2, sr);
  if (const auto sung = sungNotes(voice, sr)) return {*sung, true};
  const Buffer mix = monoAt(audio, channels, frames, sampleRate, 5500, kListen, sr);
  return {heardNotes(mix, sr), false};
}

std::optional<Key> keyOf(const Twelve& notes) {
  Twelve chroma{};
  double total = 0;
  // whether a note is there at all says more about the key than how long it was held
  for (size_t i = 0; i < 12; i++) total += chroma[i] = std::sqrt(notes[i]);
  if (total == 0) return std::nullopt;
  Key best;
  double bestR = 0;
  double bestScore = -1e9;
  for (int root = 0; root < 12; root++) {
    for (const bool minor : {false, true}) {
      const double r = correlation(chroma, minor ? kMinor : kMajor, root);
      // the profiles forgive a wrong note that is short; what matters here is that the notes fit
      const ScaleTones& s = kScales[int(minor ? Scale::minor : Scale::major)];
      double outside = 0;
      for (int i = 0; i < 12; i++)
        if (std::find(s.tones, s.tones + s.count, i) == s.tones + s.count) outside += chroma[size_t((root + i) % 12)] / total;
      const double score = r - 2 * outside;
      if (score > bestScore) {
        best = {root, minor};
        bestR = r;
        bestScore = score;
      }
    }
  }
  return bestR > 0.5 && bestScore > 0 ? std::optional<Key>(best) : std::nullopt;
}

std::optional<Key> findKey(const float* const* audio, int channels, int frames, double sampleRate) { return keyOf(countNotes(audio, channels, frames, sampleRate).notes); }

std::optional<double> findTempo(const float* const* audio, int channels, int frames, double sampleRate) {
  double sr;
  const Buffer y = monoAt(audio, channels, frames, sampleRate, 11025, kListen, sr);
  const int hop = int(roundHalfUp(sr * 0.005));
  const double rate = sr / hop;
  const int n = int(y.size()) / hop;
  if (n < 3 * rate) return std::nullopt;
  // how suddenly it gets louder, in the whole and in the top end
  Buffer novelty(size_t(n), 0.f);
  double wasE = 0;
  double wasH = 0;
  double last = 0;
  for (int f = 0; f < n; f++) {
    double e = 0;
    double h = 0;
    for (int i = f * hop; i < (f + 1) * hop; i++) {
      const double v = y[size_t(i)];
      e += v * v;
      h += (v - last) * (v - last);
      last = v;
    }
    const double nowE = std::log(1e-4 + std::sqrt(e / hop));
    const double nowH = std::log(1e-4 + std::sqrt(h / hop));
    if (f) novelty[size_t(f)] = float(std::max(0.0, nowE - wasE) + std::max(0.0, nowH - wasH));
    wasE = nowE;
    wasH = nowH;
  }
  double mean = 0;
  for (const float v : novelty) mean += v;
  mean /= n;
  // a little wider, so that a played beat still lines up with itself
  Buffer x(size_t(n), 0.f);
  for (int i = 0; i < n; i++) x[size_t(i)] = float((double(at(novelty, i - 1)) + 2 * double(novelty[size_t(i)]) + double(at(novelty, i + 1))) / 4 - mean);
  const int reach = std::min(n - 1, int(std::ceil(rate * 8)));
  Buffer ac(size_t(reach) + 1);
  for (int lag = 0; lag <= reach; lag++) {
    double s = 0;
    for (int i = lag; i < n; i++) s += double(x[size_t(i)]) * x[size_t(i - lag)];
    ac[size_t(lag)] = float(s / (n - lag));
  }
  if (ac[0] <= 0) return std::nullopt;
  const auto read = [&](double lag) {
    const int i = int(lag);
    return i + 1 > reach ? 0 : (ac[size_t(i)] + (double(ac[size_t(i) + 1]) - ac[size_t(i)]) * (lag - i)) / ac[0];
  };
  // how well beats at this tempo line up, over as many as fit in what was compared (at most 8)
  const auto fit = [&](double bpm) {
    const double beat = (60 / bpm) * rate;
    const int beats = std::min(8, int(std::floor((std::min(double(reach), n * 0.75) - 1) / beat)));
    double s = 0;
    for (int k = 1; k <= beats; k++) s += read(k * beat);
    return beats > 0 ? s / beats : 0;
  };
  double best = 0;
  double bestScore = 0;
  for (double bpm = 70; bpm <= 180; bpm += 0.1) {
    // people tap near 120 when either half or double would do
    const double far = std::log2(bpm / 120) / 0.7;
    const double score = fit(bpm) * std::exp(-0.5 * far * far);
    if (score > bestScore) {
      bestScore = score;
      best = bpm;
    }
  }
  if (best == 0 || fit(best) < 0.15) return std::nullopt;
  // most music made to a click is at a whole number
  const double whole = roundHalfUp(best);
  return std::abs(whole - best) < 0.35 && fit(whole) > 0.93 * fit(best) ? whole : roundHalfUp(best * 10) / 10;
}

}  // namespace echolalia
