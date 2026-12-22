#include <algorithm>
#include <map>
#include <mutex>

#include "dsp.h"

namespace echolalia {

static constexpr int kSteps = 512;

static double bessel0(double x) {
  double sum = 1;
  double term = 1;
  for (int k = 1; k < 30; k++) {
    const double f = x / (2 * k);
    term *= f * f;
    sum += term;
  }
  return sum;
}

static const Buffer& tableFor(int zeros) {
  static std::mutex lock;
  static std::map<int, Buffer> all;
  const std::lock_guard<std::mutex> hold(lock);
  Buffer& t = all[zeros];
  if (t.empty()) {
    const int n = zeros * kSteps;
    t.resize(size_t(n) + 2);
    const double beta = 8;
    const double norm = bessel0(beta);
    for (int i = 0; i <= n; i++) {
      const double x = double(i) / kSteps;
      const double s = i == 0 ? 1 : std::sin(kPi * x) / (kPi * x);
      const double r = double(i) / n;
      t[size_t(i)] = float((s * bessel0(beta * std::sqrt(std::max(0.0, 1 - r * r)))) / norm);
    }
  }
  return t;
}

SincReader::SincReader(double rate, int zeros)
    // a little below Nyquist when lowering it, for the window's transition band
    : cut(rate > 1 ? 0.96 / rate : 1), half(zeros / cut), scale(cut * kSteps), tab(tableFor(zeros).data()) {}

double SincReader::operator()(const Buffer& x, double pos) const {
  const double first = std::max(0.0, std::ceil(pos - half));
  const double last = std::min(double(x.size()) - 1, std::floor(pos + half));
  double acc = 0;
  for (int k = int(first); k <= last; k++) {
    const double d = std::abs(pos - k) * scale;
    const int i = int(d);
    const double a = tab[i];
    acc += x[size_t(k)] * (a + (tab[i + 1] - a) * (d - i));
  }
  return acc * cut;
}

Buffer resample(const Buffer& x, double start, double rate, int length) {
  Buffer out(size_t(std::max(0, length)));
  if (rate == 1 && start == std::floor(start)) {
    for (int i = 0; i < length; i++) out[size_t(i)] = at(x, (long long)(start) + i);
    return out;
  }
  const SincReader read(rate);
  for (int i = 0; i < length; i++) out[size_t(i)] = float(read(x, start + i * rate));
  return out;
}

}  // namespace echolalia
