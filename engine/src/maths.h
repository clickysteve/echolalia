#pragma once
#include <cmath>
#include <vector>

namespace echolalia {

constexpr double kPi = 3.14159265358979323846;
/** One channel of audio. */
using Buffer = std::vector<float>;
using Channels = std::vector<Buffer>;

inline double clamp(double v, double lo, double hi) { return v < lo ? lo : v > hi ? hi : v; }
/** Halves go up, whatever the sign, so that times and grids land alike everywhere. */
inline double roundHalfUp(double v) { return std::floor(v + 0.5); }
/** A sample, or silence outside the buffer. */
inline float at(const Buffer& x, long long i) { return i >= 0 && i < (long long)x.size() ? x[size_t(i)] : 0.f; }

}  // namespace echolalia
