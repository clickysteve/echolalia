#include <map>
#include <mutex>
#include <utility>

#include "dsp.h"

namespace echolalia {

namespace {
struct Tables {
  std::vector<unsigned> rev;
  std::vector<double> cos, sin;
};
/** Made once for each size and never changed or moved, so any thread may keep the reference. */
const Tables& tablesFor(int n) {
  static std::mutex lock;
  static std::map<int, Tables> all;
  const std::lock_guard<std::mutex> hold(lock);
  Tables& t = all[n];
  if (t.rev.empty()) {
    t.rev.resize(size_t(n));
    for (size_t i = 0; i < size_t(n); i++) t.rev[i] = (t.rev[i >> 1] >> 1) | (i & 1 ? unsigned(n) >> 1 : 0);
    for (int i = 0; i < n / 2; i++) {
      t.cos.push_back(std::cos((2 * kPi * i) / n));
      t.sin.push_back(std::sin((2 * kPi * i) / n));
    }
  }
  return t;
}
}  // namespace

void fft(double* re, double* im, int n, bool inverse) {
  const Tables& t = tablesFor(n);
  for (int i = 0; i < n; i++) {
    const int j = int(t.rev[size_t(i)]);
    if (j > i) {
      std::swap(re[i], re[j]);
      std::swap(im[i], im[j]);
    }
  }
  const double sign = inverse ? 1 : -1;
  const double* cos = t.cos.data();
  const double* sin = t.sin.data();
  for (int size = 2; size <= n; size <<= 1) {
    const int half = size >> 1;
    const int step = n / size;
    for (int i = 0; i < n; i += size) {
      for (int k = 0; k < half; k++) {
        const double wr = cos[k * step];
        const double wi = sign * sin[k * step];
        const int a = i + k;
        const int b = a + half;
        const double xr = re[b] * wr - im[b] * wi;
        const double xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
      }
    }
  }
  if (inverse) {
    for (int i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

}  // namespace echolalia
