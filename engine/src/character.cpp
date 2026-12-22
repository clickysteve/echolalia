#include "character.h"

#include <algorithm>
#include <cmath>
#include <cstdint>

#include "maths.h"

namespace echolalia {

namespace {

constexpr uint32_t kSeed = 1974;
constexpr double kTurn = 2 * kPi;

struct LowPass {
  double a, y = 0;
  LowPass(double fs, double fc) : a(1 - std::exp((-2 * kPi * fc) / fs)) {}
  double operator()(double x) { return y += a * (x - y); }
};
struct HighPass {
  LowPass lp;
  HighPass(double fs, double fc) : lp(fs, fc) {}
  double operator()(double x) { return x - lp(x); }
};
/** RBJ cookbook peaking EQ, one channel */
struct Peak {
  double b0, b1, b2, a2, z1 = 0, z2 = 0;
  Peak(double fs, double freq, double Q, double gainDb) {
    const double w0 = (2 * kPi * freq) / fs;
    const double A = std::pow(10.0, gainDb / 40);
    const double alpha = std::sin(w0) / (2 * Q);
    const double d = 1 + alpha / A;
    b0 = (1 + alpha * A) / d;
    b1 = (-2 * std::cos(w0)) / d;
    b2 = (1 - alpha * A) / d;
    a2 = (1 - alpha / A) / d;
  }
  double operator()(double x) {
    const double y = b0 * x + z1;
    z1 = b1 * x - b1 * y + z2;
    z2 = b2 * x - a2 * y;
    return y;
  }
};
struct Wobble {
  float buf[128] = {};
  int size, pos = 0;
  explicit Wobble(int n) : size(n) {}
  void write(double x) {
    buf[pos] = float(x);
    pos = pos + 1 >= size ? 0 : pos + 1;
  }
  double read(double delay) const {
    double p = pos - delay;
    while (p < 0) p += size;
    const int i = int(p);
    const int j = i + 1 >= size ? 0 : i + 1;
    return buf[i] + (p - i) * (double(buf[j]) - buf[i]);
  }
};
struct Noise {
  uint32_t s = kSeed;
  uint32_t next() {
    s ^= s << 13;
    s ^= s >> 17;
    s ^= s << 5;
    return s;
  }
  double white() { return double(int32_t(next())) / 2147483648.0; }
  double uniform() { return double(next() & 0x7fffffff) / 2147483648.0; }
};

double softSat(double x, double drive) { return std::tanh(x * drive) / std::tanh(drive); }
void advance(double& phase, double hz, double fs) {
  phase += (kTurn * hz) / fs;
  if (phase > kTurn) phase -= kTurn;
}

/** An output stage at full mix: `amount` of the way from the sound to the stage's version of it. */
template <class Mode>
struct OutputStage : CharacterChain::Stage {
  Mode mode;
  double amount;
  OutputStage(double fs, double a) : mode(fs), amount(a) {}
  void process(float* L, float* R, int n) override {
    for (int i = 0; i < n; i++) {
      const double l = L[i], r = R[i];
      double x = l, y = r;
      mode(x, y);
      L[i] = float(l + (l + (x - l) * amount - l));
      R[i] = float(r + (r + (y - r) * amount - r));
    }
  }
};

struct Cassette {
  double fs;
  HighPass hpL{fs, 60}, hpR{fs, 60};
  LowPass lpL{fs, 9000}, hiss{fs, 6000};
  Wobble delay{128};
  Noise rng;
  double wow = 0, flutter = 0;
  explicit Cassette(double rate) : fs(rate) {}
  void operator()(double& l, double& r) {
    delay.write(0.5 * (l + r));
    advance(wow, 0.4, fs);
    advance(flutter, 8, fs);
    const double w = std::sin(wow) * 10;
    const double f = std::sin(flutter) * 3;
    const double jitter = rng.white() * 0.8;
    const double wobble = delay.read(std::max(1.0, 24 + w + f + jitter));
    l = 0.75 * l + 0.25 * wobble;
    r = 0.75 * r + 0.25 * wobble;
    // both channels run through the one filter of each kind, as the original does
    l = hpL(l);
    r = hpL(r);
    l = lpL(l);
    r = lpL(r);
    const double h = hiss(rng.white()) * 0.008;
    l = softSat(l + h, 1.8);
    r = softSat(r + h, 1.8);
  }
};

struct Vinyl {
  double fs;
  HighPass hp{fs, 30};
  Peak tiltL{fs, 8000, 0.7, 1.5}, tiltR{fs, 8000, 0.7, 1.5};
  Wobble delay{64};
  Noise rng;
  double phase = 0, click = 0;
  explicit Vinyl(double rate) : fs(rate) {}
  void operator()(double& l, double& r) {
    delay.write(0.5 * (l + r));
    advance(phase, 0.55, fs);
    const double wobble = delay.read(std::max(1.0, 8 + std::sin(phase) * 4));
    l = tiltL(0.88 * l + 0.12 * wobble);
    r = tiltR(0.88 * r + 0.12 * wobble);
    l = hp(l);
    r = hp(r);
    const double surface = rng.white() * 0.007;
    l += surface;
    r += surface;
    if (--click <= 0) {
      click = 1 + std::floor(rng.uniform() * fs * 0.5);
      const double amp = 0.08 + 0.22 * rng.uniform();
      const double pop = amp * (rng.uniform() < 0.5 ? -1 : 1);
      l += pop;
      r += pop;
    }
  }
};

struct Radio {
  double fs;
  HighPass hp{fs, 300};
  LowPass lp{fs, 4000}, hiss{fs, 3500};
  Noise rng;
  double env = 0, attack = std::exp(-1 / (0.001 * 8 * fs)), release = std::exp(-1 / (0.001 * 220 * fs));
  double wash = 0, target = 0, hold = 0, glide = 1 - std::exp(-1 / (0.05 * fs));
  explicit Radio(double rate) : fs(rate) {}
  static double kink(double x) { return x > 0.02 ? x - 0.01 : x < -0.02 ? x + 0.01 : x * 0.5; }
  void operator()(double& l, double& r) {
    l = hp(l);
    r = hp(r);
    l = lp(l);
    r = lp(r);
    l = kink(l);
    r = kink(r);
    const double mono = 0.5 * (l + r);
    l = 0.3 * l + 0.7 * mono;
    r = 0.3 * r + 0.7 * mono;
    const double level = std::abs(mono);
    const double a = level > env ? attack : release;
    env = a * env + (1 - a) * level;
    const double duck = 1 / (1 + 8 * env);
    if (--hold <= 0) {
      hold = std::floor(fs * (0.25 + rng.uniform() * 0.55));
      const double pick = rng.uniform();
      target = pick < 0.85 ? 0.1 + rng.uniform() * 0.25 : 0.5 + rng.uniform() * 0.5;
    }
    wash += glide * (target - wash);
    const double h = hiss(rng.white()) * ((0.0035 + 0.018 * wash) * duck);
    l += h;
    r += h;
  }
};

struct Drive : CharacterChain::Stage {
  bool tube;
  double d;
  Drive(bool t, double amount) : tube(t), d(amount) {}
  float shape(double x) const {
    const double g = 1 + d * 5;
    const double bias = tube ? 0.2 * d : 0;
    return float((1 - d) * x + d * (std::tanh((x + bias) * g) - std::tanh(bias * g)));
  }
  void process(float* L, float* R, int n) override {
    for (int i = 0; i < n; i++) {
      L[i] = shape(L[i]);
      R[i] = shape(R[i]);
    }
  }
};

/** Every n-th sample held n samples, then quantised (16 bits: left as it is). */
struct Crunch : CharacterChain::Stage {
  double step;
  int rate, index = 0;
  float l = 0, r = 0;
  Crunch(int bits, int divide) : step(bits < 16 ? 2 / std::pow(2.0, bits) : 0), rate(divide) {}
  float quantise(float v) const { return step > 0 ? float(roundHalfUp(v / step) * step) : v; }
  void process(float* L, float* R, int n) override {
    for (int i = 0; i < n; i++) {
      if (index == 0) {
        l = L[i];
        r = R[i];
      }
      if (++index == rate) index = 0;
      L[i] = quantise(l);
      R[i] = quantise(r);
    }
  }
};

struct Tone : CharacterChain::Stage {
  LowPass l, r;
  Tone(double fs, double hz) : l(fs, hz), r(fs, hz) {}
  void process(float* L, float* R, int n) override {
    for (int i = 0; i < n; i++) {
      L[i] = float(l(L[i]));
      R[i] = float(r(R[i]));
    }
  }
};

}  // namespace

CharacterChain::CharacterChain(Character character, double fs) {
  switch (character) {
    case Character::clean: break;
    case Character::bits12:
      stages[0] = std::make_unique<Drive>(false, 0.15);
      stages[1] = std::make_unique<Crunch>(12, 2);
      stages[2] = std::make_unique<Tone>(fs, 10000);
      break;
    case Character::bitcrush: stages[0] = std::make_unique<Crunch>(8, 4); break;
    case Character::rate: stages[0] = std::make_unique<Crunch>(16, 6); break;
    case Character::drive: stages[0] = std::make_unique<Drive>(true, 0.4); break;
    case Character::cassette: stages[0] = std::make_unique<OutputStage<Cassette>>(fs, 0.6); break;
    case Character::vinyl: stages[0] = std::make_unique<OutputStage<Vinyl>>(fs, 0.5); break;
    case Character::radio: stages[0] = std::make_unique<OutputStage<Radio>>(fs, 0.7); break;
  }
}
CharacterChain::~CharacterChain() = default;

void CharacterChain::process(float* L, float* R, int n) {
  for (auto& s : stages)
    if (s) s->process(L, R, n);
}

}  // namespace echolalia
