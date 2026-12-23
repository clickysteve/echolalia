#include <algorithm>

#include "dsp.h"

namespace echolalia {

using Doubles = std::vector<double>;

static double wrap(double p) { return p - 2 * kPi * roundHalfUp(p / (2 * kPi)); }

/**
 * Spectral envelope of a half spectrum of log magnitudes: the "true envelope" (Roebel and Rodet,
 * 2005). Smoothing by cepstrum alone runs through the middle of the harmonics; repeating it on the
 * larger of the spectrum and the last result makes it rest on their peaks.
 */
static Doubles envelope(const Doubles& logMag, int n, int keep) {
  Doubles re(size_t(n), 0.0);
  Doubles im(size_t(n), 0.0);
  Doubles target = logMag;
  const int half = n / 2;
  for (int pass = 0; pass < 8; pass++) {
    for (int k = 0; k <= half && pass; k++) target[size_t(k)] = std::max(logMag[size_t(k)], re[size_t(k)]);
    for (int k = 0; k <= half; k++) {
      re[size_t(k)] = target[size_t(k)];
      if (k > 0 && k < half) re[size_t(n - k)] = target[size_t(k)];
    }
    std::fill(im.begin(), im.end(), 0.0);
    fft(re.data(), im.data(), n, true);
    for (int i = 1; i < n; i++) {
      const int q = std::min(i, n - i);
      if (q >= keep) re[size_t(i)] = 0;
      else if (q > keep / 2.0) re[size_t(i)] *= 0.5 + 0.5 * std::cos(kPi * ((2.0 * q) / keep - 1));
    }
    std::fill(im.begin(), im.end(), 0.0);
    fft(re.data(), im.data(), n);
  }
  re.resize(size_t(half) + 1);
  return re;
}

static int frameSize(double sampleRate) {
  int n = 1024;
  while (n < sampleRate * 0.045) n *= 2;
  return n;
}
static Doubles hann(int n) {
  Doubles w;
  for (int i = 0; i < n; i++) w.push_back(0.5 - 0.5 * std::cos((2 * kPi * i) / n));
  return w;
}
static int floorDiv(int a, int b) { return int(std::floor(double(a) / b)); }

Envelopes::Envelopes(const Channels& c, double sr) : channels(c), sampleRate(sr), n(frameSize(sr)), hop(n / 4), win(hann(n)), known(c.size()) {}

const Doubles& Envelopes::grid(int channel, int index) {
  Doubles& e = known[size_t(channel)][index];
  if (e.empty()) {
    const Buffer& x = channels[size_t(channel)];
    Doubles re(size_t(n), 0.0);
    Doubles im(size_t(n), 0.0);
    for (int i = 0; i < n; i++) re[size_t(i)] = at(x, (long long)(index)*hop + i) * win[size_t(i)];
    fft(re.data(), im.data(), n);
    Doubles logMag(size_t(n / 2) + 1);
    for (size_t k = 0; k < logMag.size(); k++) logMag[k] = std::log(std::hypot(re[k], im[k]) + 1e-9);
    e = envelope(logMag, n, int(roundHalfUp(sampleRate * 0.0035)));
  }
  return e;
}

void Envelopes::read(int channel, int from, Doubles& out) {
  const int i = floorDiv(from, hop);
  const double f = double(from) / hop - i;
  const Doubles& a = grid(channel, i);
  const Doubles& b = f != 0 ? grid(channel, i + 1) : a;
  for (size_t k = 0; k < out.size(); k++) out[k] = a[k] + (b[k] - a[k]) * f;
}

Channels vocoder(const Channels& channels, int start, int length, double sampleRate, double ratio, double formantRatio, Envelopes& envelopes, const HoldMap* held) {
  const int n = frameSize(sampleRate);
  const int half = n / 2;
  const Doubles win = hann(n);
  // never more than a quarter frame on either side
  const int hopOut = std::max(1, int(std::floor((n / 4) * std::min(1.0, ratio))));
  const int outLen = int(std::ceil(length * ratio)) + 1;
  // lead-in and lead-out frames: the overlap is already complete at both edges
  const int lead = int(std::ceil(double(n) / hopOut));
  const int frames = int(std::ceil(double(outLen) / hopOut)) + 2 * lead;
  const bool holding = std::abs(formantRatio / ratio - 1) > 1e-3;
  const auto readPos = [&](int m) {
    const double t = ((m - lead) * double(hopOut)) / ratio;
    return start + int(roundHalfUp(held ? (*held)(t) : t)) - half;
  };
  // a held note is read back and forth, so the frame before is not the sound just before: look there
  const int back = std::max(1, int(roundHalfUp(hopOut / ratio)));
  const size_t bins = size_t(half) + 1;

  // transients are decided once, on the sum, so that every channel resets together
  std::vector<char> reset(size_t(frames), 0);
  {
    Doubles re(size_t(n), 0.0), im(size_t(n), 0.0);
    Doubles prev(bins, 0.0), mag(bins, 0.0);
    Doubles flux(size_t(frames), 0.0), level(size_t(frames), 0.0);
    for (int m = 0; m < frames; m++) {
      const int from = readPos(m);
      std::fill(re.begin(), re.end(), 0.0);
      std::fill(im.begin(), im.end(), 0.0);
      for (const Buffer& ch : channels)
        for (int i = 0; i < n; i++) re[size_t(i)] += at(ch, from + i) * win[size_t(i)];
      fft(re.data(), im.data(), n);
      for (size_t k = 0; k < bins; k++) {
        mag[k] = std::hypot(re[k], im[k]);
        flux[size_t(m)] += std::max(0.0, mag[k] - prev[k]);
        level[size_t(m)] += mag[k];
      }
      prev.swap(mag);
    }
    for (size_t m = 1; m < size_t(frames); m++)
      if (flux[m] > 0.45 * level[m] && flux[m] >= flux[m - 1]) reset[m] = 1;
  }

  Channels out;
  for (size_t channel = 0; channel < channels.size(); channel++) {
    const Buffer& ch = channels[channel];
    Doubles acc(size_t(frames) * size_t(hopOut) + size_t(n), 0.0);
    Doubles weight(acc.size(), 0.0);
    Doubles re(size_t(n), 0.0), im(size_t(n), 0.0);
    Doubles mag(bins, 0.0), phase(bins, 0.0), lastPhase(bins, 0.0), synth(bins, 0.0), env(bins, 0.0);
    const auto m0 = [&](int k) { return k >= 0 && k <= half ? mag[size_t(k)] : 0.0; };
    for (int m = 0; m < frames; m++) {
      const int from = readPos(m);
      const int step = held ? back : m ? from - readPos(m - 1) : 0;
      if (held && m) {
        for (int i = 0; i < n; i++) {
          re[size_t(i)] = at(ch, from - back + i) * win[size_t(i)];
          im[size_t(i)] = 0;
        }
        fft(re.data(), im.data(), n);
        for (size_t k = 0; k < bins; k++) lastPhase[k] = std::atan2(im[k], re[k]);
      }
      for (int i = 0; i < n; i++) {
        re[size_t(i)] = at(ch, from + i) * win[size_t(i)];
        im[size_t(i)] = 0;
      }
      fft(re.data(), im.data(), n);
      for (size_t k = 0; k < bins; k++) {
        mag[k] = std::hypot(re[k], im[k]);
        phase[k] = std::atan2(im[k], re[k]);
      }
      if (m == 0 || reset[size_t(m)]) synth = phase;
      else {
        // advance the peaks at their true frequency; the bins around each peak keep their
        // phase relation to it (that relation is what keeps the sound focused)
        int begin = 0;
        int peak = -1;
        const auto lock = [&](int pk, int to) {
          const size_t p = size_t(pk);
          const double omega = (2 * kPi * pk) / n;
          const double freq = omega + wrap(phase[p] - lastPhase[p] - omega * step) / std::max(1, step);
          const double turn = synth[p] + freq * hopOut - phase[p];
          for (int k = begin; k < to; k++) synth[size_t(k)] = phase[size_t(k)] + turn;
          begin = to;
        };
        for (int k = 0; k <= half; k++) {
          const double v = mag[size_t(k)];
          if (v < m0(k - 1) || v < m0(k - 2) || v <= m0(k + 1) || v <= m0(k + 2)) continue;
          if (peak >= 0) {
            int valley = peak;
            for (int j = peak; j <= k; j++)
              if (mag[size_t(j)] < mag[size_t(valley)]) valley = j;
            lock(peak, valley);
          }
          peak = k;
        }
        if (peak >= 0) lock(peak, half + 1);
        else synth = phase;
      }
      lastPhase = phase;
      if (holding) {
        envelopes.read(int(channel), from, env);
        const double warp = ratio / formantRatio;
        for (int k = 0; k <= half; k++) {
          const double q = std::min(double(half), k * warp);
          const int i = int(q);
          const double e = env[size_t(i)] + (env[size_t(std::min(half, i + 1))] - env[size_t(i)]) * (q - i);
          mag[size_t(k)] *= std::exp(clamp(e - env[size_t(k)], -3, 3));
        }
      }
      for (int k = 0; k <= half; k++) {
        re[size_t(k)] = mag[size_t(k)] * std::cos(synth[size_t(k)]);
        im[size_t(k)] = k == 0 || k == half ? 0 : mag[size_t(k)] * std::sin(synth[size_t(k)]);
        if (k > 0 && k < half) {
          re[size_t(n - k)] = re[size_t(k)];
          im[size_t(n - k)] = -im[size_t(k)];
        }
      }
      fft(re.data(), im.data(), n, true);
      const size_t to = size_t(m) * size_t(hopOut);
      for (size_t i = 0; i < size_t(n); i++) {
        acc[to + i] += re[i] * win[i];
        weight[to + i] += win[i] * win[i];
      }
    }
    Buffer stretched(acc.size());
    for (size_t i = 0; i < acc.size(); i++) stretched[i] = weight[i] > 1e-3 ? float(acc[i] / weight[i]) : 0.f;
    // frame `lead` is centred on the fragment's first sample
    out.push_back(resample(stretched, lead * hopOut + half, ratio, length));
  }
  return out;
}

}  // namespace echolalia
