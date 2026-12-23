#include "voice.h"

#include <algorithm>

namespace echolalia {

/** Voiced share above which AUTO treats a fragment as a single voice. */
static constexpr double kVoiced = 0.7;
static constexpr double kGrainSeconds = 0.022;
/** real audio kept around the fragment, so filters and windows see no artificial edge */
static constexpr double kPadSeconds = 0.06;
/** rendered pitches kept (dragging a slider back and forth is then instant) */
static constexpr size_t kCache = 160;
static constexpr size_t kCacheBytes = size_t(200) << 20;

static double rms(const Channels& ch, int from, int length) {
  double s = 0;
  for (const Buffer& c : ch)
    for (int i = from; i < from + length; i++) {
      const double v = at(c, i);
      s += v * v;
    }
  return std::sqrt(s / std::max(1.0, double(length) * double(ch.size())));
}

FragmentVoices::FragmentVoices(const float* const* source, int channels, int frames, int offset, double sr, Fragment f)
    : fragment(f), sampleRate(sr), length(f.length()), pad(int(roundHalfUp(kPadSeconds * sr))) {
  const int from = f.start - pad;
  for (int c = 0; c < channels; c++) {
    Buffer b(size_t(length + 2 * pad));
    const int first = std::max(from, offset);
    const int last = std::min(f.end + pad, offset + frames);
    for (int i = first; i < last; i++) b[size_t(i - from)] = source[c][i - offset];
    sides[1].emplace_back(b.rbegin(), b.rend());
    sides[0].push_back(std::move(b));
  }
  level = rms(sides[0], pad, length);
}

const Cycles& FragmentVoices::cycles(bool reversed) {
  std::unique_ptr<Cycles>& t = tracks[reversed];
  if (!t) {
    const Channels& src = sides[reversed];
    Buffer mixed(src[0].size());
    if (src.size() == 1) mixed = src[0];
    else
      for (const Buffer& c : src)
        for (size_t i = 0; i < mixed.size(); i++) mixed[i] = float(mixed[i] + double(c[i]) / double(src.size()));
    t = std::make_unique<Cycles>();
    t->track = trackPeriods(mixed, sampleRate);
    t->marks = pitchMarks(mixed, t->track);
  }
  return *t;
}

std::optional<double> FragmentVoices::note() {
  const PeriodTrack& track = cycles(false).track;
  if (track.voiced < 0.5) return std::nullopt;
  // the middle value of the fragment itself: a scoop, a vibrato or the padding does not move it
  const int count = int(track.periods.size());
  const int a = std::min(count, (pad + track.hop - 1) / track.hop);
  const int b = std::min(count, (pad + length + track.hop - 1) / track.hop);
  Buffer own(track.periods.begin() + a, track.periods.begin() + std::max(a, b));
  if (own.empty()) return std::nullopt;
  std::sort(own.begin(), own.end());
  const double period = own[own.size() >> 1];
  return period > 0 ? std::optional<double>(hzToMidi(sampleRate / period)) : std::nullopt;
}

/** The loudness of the fragment read through a hold: more of its middle than of its ends. */
double FragmentVoices::levelThrough(const HoldMap& map, int frames, bool reversed) const {
  double s = 0;
  for (int t = 0; t < frames; t++) {
    const int i = pad + int(roundHalfUp(map(t)));
    for (const Buffer& c : sides[reversed]) s += double(at(c, i)) * at(c, i);
  }
  return std::sqrt(s / (double(frames) * double(sides[reversed].size())));
}

/** Where a held note turns back: the last place that is still about as loud as the loudest. */
double FragmentVoices::turn(bool reversed) {
  if (!turns[reversed]) {
    const int n = std::max(1, int(roundHalfUp(length / 24.0)));
    double loud[24];
    for (int i = 0; i < 24; i++) loud[i] = rms(sides[reversed], pad + i * n, n);
    const double most = *std::max_element(loud, loud + 24);
    int last = 23;
    while (last > 0 && loud[last] < 0.7 * most) last--;
    turns[reversed] = length * std::min(0.85, std::max(0.4, (last + 0.5) / 24));
  }
  return *turns[reversed];
}

Resolved FragmentVoices::method(const Params& p) {
  if (p.mode == Mode::tape) return Resolved::tape;
  switch (p.method) {
    case Method::voice: return Resolved::voice;
    case Method::chord: return Resolved::chord;
    case Method::grain: return Resolved::grain;
    case Method::automatic: break;
  }
  return voiced() >= kVoiced ? Resolved::voice : Resolved::chord;
}

std::shared_ptr<const Channels> FragmentVoices::pitched(double semitones, bool reversed, const Params& p, int hold) {
  const Resolved how = method(p);
  if (how == Resolved::tape) hold = 0;
  const double formant = how == Resolved::tape ? 0 : p.formant;
  for (auto it = cache.begin(); it != cache.end(); ++it) {
    if (it->how == how && it->semitones == semitones && it->reversed == reversed && it->formant == formant && it->hold == hold) {
      cache.splice(cache.end(), cache, it);
      return cache.back().audio;
    }
  }
  auto audio = std::make_shared<const Channels>(render(semitones, reversed, how, formant, hold));
  const size_t bytes = audio->size() * (*audio)[0].size() * sizeof(float);
  cache.push_back({how, semitones, reversed, formant, hold, bytes, audio});
  cached += bytes;
  while (cache.size() > 1 && (cache.size() > kCache || cached > kCacheBytes)) {
    cached -= cache.front().bytes;
    cache.pop_front();
  }
  return audio;
}

Channels FragmentVoices::render(double semitones, bool reversed, Resolved how, double formant, int hold) {
  const Channels& src = sides[reversed];
  const double ratio = semitonesToRatio(semitones);
  Channels out;
  if (how == Resolved::tape) {
    const int len = std::max(1, int(roundHalfUp(length / ratio)));
    for (const Buffer& c : src) out.push_back(resample(c, pad, ratio, len));
    return out;
  }
  if (semitones == 0 && how != Resolved::grain && !hold) {
    for (const Buffer& c : src) out.emplace_back(c.begin() + pad, c.begin() + pad + length);
    return out;
  }
  const int total = length + hold;
  std::optional<HoldMap> map;
  if (hold) map.emplace(length, hold, turn(reversed));
  const HoldMap* held = map ? &*map : nullptr;
  const double formantRatio = std::pow(ratio, 1 - formant / 100);
  if (how == Resolved::chord) {
    std::unique_ptr<Envelopes>& env = envelopes[reversed];
    if (!env) env = std::make_unique<Envelopes>(src, sampleRate);
    out = vocoder(src, pad, total, sampleRate, ratio, formantRatio, *env, held);
  } else if (how == Resolved::grain) {
    out = psola(src, pad, total, ratio, formantRatio, fixedGrid(int(src[0].size()), kGrainSeconds * sampleRate), held);
  } else {
    out = psola(src, pad, total, ratio, formantRatio, cycles(reversed), held);
  }
  // overlapping more or fewer cycles changes the level: match the fragment's own loudness
  const double now = rms(out, 0, total);
  const double g = now > 1e-6 ? std::min(4.0, (held ? levelThrough(*held, total, reversed) : level) / now) : 1;
  for (Buffer& c : out)
    for (float& v : c) v = float(v * g);
  return out;
}

double envelopeAt(int i, int length, double attack, double release) {
  const double k = std::min(1.0, length / std::max(1.0, attack + release));
  const double a = attack * k;
  const double r = release * k;
  double g = 1;
  if (i < a) g = 0.5 - 0.5 * std::cos((kPi * i) / a);
  const int left = length - 1 - i;
  if (left < r) g *= 0.5 - 0.5 * std::cos((kPi * left) / r);
  return g;
}

void panGains(double pan, double& left, double& right) {
  const double a = ((pan + 1) * kPi) / 4;
  left = std::sqrt(2.0) * std::cos(a);
  right = std::sqrt(2.0) * std::sin(a);
}

void mixRepetition(const Repetition& rep, double gain, const Channels& audio, const Params& p, double sampleRate, Buffer& L, Buffer& R, int origin) {
  const double attack = (p.attack / 1000) * sampleRate;
  const double release = (p.release / 1000) * sampleRate;
  double gl, gr;
  panGains(rep.pan, gl, gr);
  const Buffer& l = audio[0];
  const Buffer& r = audio.size() > 1 ? audio[1] : l;
  const int n = std::min(rep.length, int(l.size()));
  const int to = rep.start - origin;
  for (int i = std::max(0, -to); i < n && to + i < int(L.size()); i++) {
    const double e = envelopeAt(i, n, attack, release) * gain;
    float& a = L[size_t(to + i)];
    float& b = R[size_t(to + i)];
    a = float(a + l[size_t(i)] * e * gl);
    b = float(b + r[size_t(i)] * e * gr);
  }
}

}  // namespace echolalia
