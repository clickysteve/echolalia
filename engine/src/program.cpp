#include "program.h"

#include <algorithm>

namespace echolalia {

static constexpr double kKnee = 0.9;

void mixGains(double mix, double& dry, double& wet) {
  const double m = mix / 100;
  dry = std::min(1.0, 2 * (1 - m));
  wet = std::min(1.0, 2 * m);
}

double softLimit(double x) {
  const double a = std::abs(x);
  if (a <= kKnee) return x;
  const double y = kKnee + (1 - kKnee) * std::tanh((a - kKnee) / (1 - kKnee));
  return x < 0 ? -y : y;
}

double duckGain(const Duck& d, long long frame) {
  // down just before `from`, back up just after `to`
  const double fade = d.fade;
  const double inside = std::min({1.0, std::max(0.0, double(frame - (d.from - d.fade)) / fade), std::max(0.0, double(d.to + d.fade - frame) / fade)});
  return 1 + (d.gain - 1) * inside;
}

void readProgram(const Program& prog, const float* left, const float* right, int offset, int from, float* L, float* R, int n) {
  std::fill(L, L + n, 0.f);
  std::fill(R, R + n, 0.f);
  if (prog.dryGain > 0) {
    for (const DrySegment& s : prog.dry) {
      const int a = std::max(0, s.at - from);
      const int b = std::min(n, s.at + s.length - from);
      for (int i = a; i < b; i++) {
        const int k = from + i - s.at;
        double g = prog.dryGain;
        if (k < s.fadeIn) g *= double(k + 1) / (s.fadeIn + 1);
        const int rest = s.length - 1 - k;
        if (rest < s.fadeOut) g *= double(rest + 1) / (s.fadeOut + 1);
        if (prog.duck) g *= duckGain(*prog.duck, from + i);
        L[i] = float(L[i] + left[s.src + k - offset] * g);
        R[i] = float(R[i] + right[s.src + k - offset] * g);
      }
    }
  }
  if (prog.wetGain > 0) {
    const int a = std::max(0, prog.wetAt - from);
    const int b = std::min(n, prog.wetAt + int(prog.wet[0].size()) - from);
    for (int i = a; i < b; i++) {
      const size_t k = size_t(from + i - prog.wetAt);
      // limited only where the cascade sounds: the original is untouched everywhere else
      L[i] = float(softLimit(L[i] + prog.wet[0][k] * prog.wetGain));
      R[i] = float(softLimit(R[i] + prog.wet[1][k] * prog.wetGain));
    }
  }
}

Fragment sourceWindow(const Program& prog, int from, int n) {
  Fragment w{0, 0};
  if (prog.dryGain <= 0) return w;
  for (const DrySegment& s : prog.dry) {
    const int a = s.src + std::max(0, from - s.at);
    const int b = s.src + std::min(s.length, from + n - s.at);
    if (b <= a) continue;
    w = w.length() ? Fragment{std::min(w.start, a), std::max(w.end, b)} : Fragment{a, b};
  }
  return w;
}

static int roundOf(const Params& p, double sampleRate) {
  const std::vector<double> t = onsets(p, p.repeats);
  return std::max(1, int(roundHalfUp(std::min(kMaxCascadeSeconds, t.back() - t.front()) * sampleRate)));
}

Cascade::Cascade(std::shared_ptr<FragmentVoices> v, int sourceFrames, const Params& p, std::optional<Key> song)
    : params(p), plan(planCascade(sourceFrames, v->sampleRate, v->fragment, p, {v->note(), song})), method(v->method(p)), round(roundOf(p, plan.sampleRate)), voices(std::move(v)), character(p.character, plan.sampleRate) {
  program.total = plan.total;
  program.dry = plan.dry;
  program.duck = plan.duck;
  mixGains(p.mix, program.dryGain, program.wetGain);
  program.wetAt = plan.wetStart;
  for (Buffer& w : program.wet) w.resize(size_t(plan.wetEnd - plan.wetStart));
}

void Cascade::step(bool skip) {
  if (finished()) return;
  const Repetition& r = plan.reps[next++];
  if (!skip && r.gain > 0) {
    // added voices sit a little under the melody, and together they are not much louder than it
    const double share = 1 / std::sqrt(1 + 0.5 * double(r.harmony.size()));
    const auto sing = [&](double st, double gain) { mixRepetition(r, gain, *voices->pitched(st + r.detune, r.reversed, params, r.hold), params, plan.sampleRate, program.wet[0], program.wet[1], plan.wetStart); };
    sing(r.semitones, r.gain * share);
    for (const double st : r.harmony) sing(st, r.gain * share * 0.7);
  }
  // onsets only move forwards, so nothing more is added before the next one
  const int total = int(program.wet[0].size());
  const int done = finished() ? total : std::min(total, plan.reps[next].start - plan.wetStart);
  if (params.character != Character::clean && done > processed) {
    float* L = program.wet[0].data();
    float* R = program.wet[1].data();
    character.process(L + processed, R + processed, done - processed);
    // the noise of a tape or a radio fades with the cascade instead of being cut off
    const int fade = std::min(total >> 1, int(roundHalfUp(0.02 * plan.sampleRate)));
    for (int i = processed; i < done; i++) {
      const int edge = std::min(i, total - 1 - i);
      if (edge >= fade) continue;
      const double g = double(edge) / fade;
      L[i] = float(L[i] * g);
      R[i] = float(R[i] * g);
    }
  }
  processed = std::max(processed, done);
  ready.store(processed, std::memory_order_release);
}

/** `gain(i)` is asked only once for each bin. */
template <class Gain>
static void outline(const Channels& audio, int length, Gain gain, float* out) {
  const int n = std::min(length, int(audio[0].size()));
  const int stride = std::max(1, n / kShapeBins / 40);
  for (int b = 0; b < kShapeBins; b++) {
    const int from = int(((long long)b * n) / kShapeBins);
    const int to = int(((long long)(b + 1) * n) / kShapeBins);
    float p = 0;
    for (int i = from; i < to; i += stride)
      for (const Buffer& c : audio) p = std::max(p, std::abs(c[size_t(i)]));
    out[b] = float(p * gain((from + to) >> 1));
  }
}

std::vector<float> outlines(FragmentVoices& voices, const Plan& plan, const Params& p) {
  std::vector<float> out((plan.reps.size() + 1) * kShapeBins);
  Params plain;
  plain.mode = Mode::stretch;
  plain.method = Method::voice;
  // the fragment itself: 0 semitones is a plain copy
  float* own = out.data() + plan.reps.size() * kShapeBins;
  outline(*voices.pitched(0, false, plain), plan.fragment.length(), [](int) { return 1.0; }, own);
  const double top = std::max(1e-6, double(*std::max_element(own, own + kShapeBins)));
  for (size_t i = 0; i < plan.reps.size(); i++) {
    const Repetition& r = plan.reps[i];
    if (r.gain <= 0) continue;
    const double attack = (p.attack / 1000) * plan.sampleRate;
    const double release = (p.release / 1000) * plan.sampleRate;
    outline(*voices.pitched(r.semitones + r.detune, r.reversed, p, r.hold), r.length, [&](int k) { return envelopeAt(k, r.length, attack, release) / top; }, out.data() + i * kShapeBins);
  }
  for (int b = 0; b < kShapeBins; b++) own[b] = float(own[b] / top);
  return out;
}

}  // namespace echolalia
