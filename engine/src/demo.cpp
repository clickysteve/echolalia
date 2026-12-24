#include "demo.h"

#include <algorithm>
#include <cstdint>

namespace echolalia {

namespace {
struct Vowel {
  double f[5];
  double a[5];
};
const Vowel OO{{320, 870, 2240, 3200, 4100}, {1, 0.32, 0.1, 0.05, 0.02}};
const Vowel EH{{560, 1840, 2480, 3350, 4200}, {1, 0.5, 0.35, 0.16, 0.06}};
const Vowel EE{{330, 2150, 2850, 3500, 4300}, {1, 0.4, 0.34, 0.18, 0.06}};
const Vowel AH{{740, 1180, 2560, 3300, 4200}, {1, 0.62, 0.22, 0.12, 0.05}};
const double kWidths[5] = {70, 95, 130, 190, 260};

struct Note {
  double t, dur;
  int midi;
  const Vowel& from;
  const Vowel& to;
  /** when in the note (0..1) the vowel reaches `to` */
  double glide;
  /** consonant burst before it: loudness and brightness (Hz) */
  double level, hz;
};
const Note kPhrase[] = {
    {0.1, 0.2, 57, OO, OO, 1, 0.5, 5200}, {0.36, 0.62, 64, EH, EE, 0.75, 0.3, 3600}, {1.6, 0.2, 57, OO, OO, 1, 0.5, 5200}, {1.86, 0.2, 62, AH, AH, 1, 0.3, 3600}, {2.12, 0.78, 61, EH, EE, 0.8, 0.3, 3600},
};
constexpr double kSeconds = 4;
}  // namespace

Buffer demoVoice(double sr) {
  const int n = int(roundHalfUp(kSeconds * sr));
  Buffer out(size_t(n), 0.f);
  const auto add = [&](int i, double v) {
    if (i >= 0 && i < n) out[size_t(i)] = float(out[size_t(i)] + v);
  };
  uint32_t seed = 0x1a2b3c;
  const auto noise = [&seed]() {
    seed ^= seed << 13;
    seed ^= seed >> 17;
    seed ^= seed << 5;
    return seed / 2147483648.0 - 1;
  };
  for (const Note& note : kPhrase) {
    const int at = int(roundHalfUp(note.t * sr));
    const int len = int(roundHalfUp(note.dur * sr));
    double y1[5] = {}, y2[5] = {};
    double phase = 0;
    double lp = 0;
    const int tail = int(roundHalfUp(0.05 * sr));
    for (int i = 0; i < len + tail; i++) {
      const double s = i / sr;
      const double x = std::min(1.0, double(i) / len / note.glide);
      const double k = x * x * (3 - 2 * x);
      // a scoop into the note, then a vibrato that takes a moment to arrive
      const double cents = -90 * std::exp(-s / 0.035) + 22 * std::min(1.0, std::max(0.0, (s - 0.18) / 0.25)) * std::sin(2 * kPi * 5.4 * s);
      const double f0 = 440 * std::pow(2.0, (note.midi - 69) / 12.0 + cents / 1200);
      phase += f0 / sr;
      if (phase >= 1) phase -= 1;
      // Rosenberg-style glottal flow, differentiated, plus a little breath
      const double flow = phase < 0.42 ? 0.5 - 0.5 * std::cos((kPi * phase) / 0.42) : phase < 0.6 ? std::cos((kPi * (phase - 0.42)) / 0.36) : 0;
      const double env = std::min(1.0, s / 0.02) * std::min(1.0, std::max(0.0, (len + tail - i) / (0.09 * sr)));
      const double breath = noise() * 0.012 * (0.4 + flow);
      const double pulse = flow - lp + breath;
      lp = flow;
      double v = 0;
      for (int j = 0; j < 5; j++) {
        const double f = note.from.f[j] + (note.to.f[j] - note.from.f[j]) * k;
        const double a = note.from.a[j] + (note.to.a[j] - note.from.a[j]) * k;
        const double r = std::exp((-kPi * kWidths[j]) / sr);
        const double w = (2 * kPi * f) / sr;
        const double y = pulse * (1 - r) * 4 + 2 * r * std::cos(w) * y1[j] - r * r * y2[j];
        y2[j] = y1[j];
        y1[j] = y;
        v += y * a * (j % 2 ? -1 : 1);
      }
      add(at + i, v * env);
    }
    const int m = int(roundHalfUp(0.035 * sr));
    double b1 = 0;
    double b2 = 0;
    const double r = 0.93;
    const double c = 2 * r * std::cos((2 * kPi * note.hz) / sr);
    for (int i = 0; i < m; i++) {
      const double y = noise() * 0.12 + c * b1 - r * r * b2;
      b2 = b1;
      b1 = y;
      add(at - m + i, y * note.level * 0.16 * std::exp(-i / (0.3 * m)) * std::min(1.0, i / 30.0));
    }
  }
  float peak = 0;
  for (const float v : out) peak = std::max(peak, std::abs(v));
  for (float& v : out) v = float((double(v) / peak) * 0.6);
  return out;
}

/** Same generator as the singer's consonants, so the same drums everywhere. */
Buffer demoDrums(double sr) {
  const double step = 60.0 / 100 / 4;
  Buffer out(size_t(roundHalfUp(33 * step * sr)), 0.f);
  uint32_t seed = 0x51ab3;
  const auto noise = [&seed]() {
    seed ^= seed << 13;
    seed ^= seed >> 17;
    seed ^= seed << 5;
    return seed / 2147483648.0 - 1;
  };
  const auto hit = [&](int at, double seconds, double level, auto sound) {
    const size_t from = size_t(roundHalfUp(at * step * sr));
    for (size_t i = 0; double(i) < seconds * sr && from + i < out.size(); i++) out[from + i] = float(out[from + i] + level * sound(double(i) / sr));
  };
  const auto kick = [&](int at, double level) {
    hit(at, 0.32, level, [](double s) { return std::sin(2 * kPi * (48 * s + 3.2 * (1 - std::exp(-s / 0.022)))) * std::exp(-s / 0.09); });
  };
  const auto snare = [&](int at) {
    double a = 0;
    double b = 0;
    hit(at, 0.24, 0.8, [&](double s) {
      // rattle: noise around 2 kHz; body: two notes of the skin
      const double y = noise() * 0.42 + 1.55 * a - 0.68 * b;
      b = a;
      a = y;
      return y * 0.42 * std::exp(-s / 0.055) + (std::sin(2 * kPi * 188 * s) + 0.6 * std::sin(2 * kPi * 331 * s)) * 0.5 * std::exp(-s / 0.035);
    });
  };
  const auto hat = [&](int at) {
    double a = 0;
    double b = 0;
    hit(at, 0.06, 0.2, [&](double s) {
      const double x = noise();
      const double y = x - 2 * a + b;
      b = a;
      a = x;
      return y * std::exp(-s / 0.012);
    });
  };
  for (const int bar : {0, 16}) {
    for (const int s : {0, 7, 10}) kick(bar + s, s == 7 ? 0.7 : 1);
    snare(bar + 4);
    // the last snare is left ringing: everything after it is yours
    snare(bar + 12);
    for (int s = 2; s < (bar ? 12 : 16); s += 4) hat(bar + s);
  }
  float peak = 0;
  for (const float v : out) peak = std::max(peak, std::abs(v));
  for (float& v : out) v = float((double(v) / peak) * 0.8);
  return out;
}

}  // namespace echolalia
