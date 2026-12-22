#include "schedule.h"

#include <algorithm>
#include <cmath>

#include "maths.h"

namespace echolalia {

double stepSeconds(const Params& p) { return p.sync ? (60 / p.bpm) * kDivisions[p.division] : p.ms / 1000; }

std::vector<double> onsets(const Params& p, int count) {
  std::vector<double> out;
  double gap = stepSeconds(p);
  double t = p.anchor == Anchor::end ? 0 : gap;
  for (int i = 0; i <= count; i++) {
    out.push_back(t);
    if (p.anchor == Anchor::start || i > 0) gap *= 1 - p.rush / 100;
    // the floor keeps a long accelerando rhythmic instead of collapsing into one lump
    gap = std::max(0.01, gap);
    t += gap;
  }
  return out;
}

Fragment clampFragment(double from, double to, int frames, double sampleRate) {
  const double min = std::min(double(frames), std::max(1.0, roundHalfUp(kMinFragmentSeconds * sampleRate)));
  const double max = roundHalfUp(kMaxFragmentSeconds * sampleRate);
  const double a = roundHalfUp(std::min(from, to));
  const double b = roundHalfUp(std::max(from, to));
  const double start = clamp(a, 0, frames - min);
  return {int(start), int(clamp(b, start + min, std::min(double(frames), start + max)))};
}

double panAt(const Params& p, int i, int count) {
  const double amount = p.spread / 100;
  const double side = i % 2 ? 1 : -1;
  if (p.spreadShape == SpreadShape::sweep) return count > 1 ? amount * ((2.0 * i) / (count - 1) - 1) : 0;
  if (p.spreadShape == SpreadShape::widen) return side * amount * (double(i + 1) / count);
  return side * amount;
}

Plan planCascade(int sourceFrames, double sampleRate, Fragment selection, const Params& p, Sung sung) {
  Plan plan;
  plan.sampleRate = sampleRate;
  plan.sung = sung;
  const Fragment fragment = plan.fragment = clampFragment(selection.start, selection.end, sourceFrames, sampleRate);
  const int natural = fragment.length();
  const int anchor = p.anchor == Anchor::end ? fragment.end : fragment.start;
  // rounded from exact times, so rounding never accumulates into drift
  std::vector<int> at;
  for (const double t : onsets(p, p.repeats)) at.push_back(anchor + int(roundHalfUp(t * sampleRate)));
  const std::vector<double> pitches = patternOffsets(p, p.repeats, sung);
  for (int i = 0; i < p.repeats; i++) {
    const int start = at[size_t(i)];
    const double st = pitches[size_t(i)];
    const int full = p.mode == Mode::tape ? std::max(1, int(roundHalfUp(natural / semitonesToRatio(st)))) : natural;
    const bool last = i == p.repeats - 1;
    plan.reps.push_back({start, p.tails == Tails::cut && !last ? std::min(full, at[size_t(i) + 1] - start) : full, st, std::pow(1 - p.decay / 100, i), panAt(p, i, p.repeats),
                         p.reverse == Reverse::all || (p.reverse == Reverse::alternate && i % 2 == 0)});
  }
  plan.wetStart = plan.reps[0].start;
  for (const Repetition& r : plan.reps) plan.wetEnd = std::max(plan.wetEnd, r.start + r.length);
  const int resume = at[size_t(p.repeats)];
  const int fade = int(roundHalfUp(0.006 * sampleRate));

  plan.dry = {{0, 0, sourceFrames, 0, 0}};
  if (p.original == Original::insert) {
    // open a gap after the fragment, on the grid, and carry on afterwards
    const int cut = fragment.end;
    if (resume > cut) {
      plan.dry = {{0, 0, cut, 0, std::min(fade, cut)}};
      const int rest = sourceFrames - cut;
      if (rest > 0) plan.dry.push_back({resume, cut, rest, std::min(fade, rest), 0});
    }
  } else if (p.original != Original::mix) {
    plan.duck = Duck{plan.wetStart, resume, p.original == Original::cut ? 0 : std::pow(10.0, -12.0 / 20), fade};
  }
  const DrySegment& lastDry = plan.dry.back();
  plan.total = std::max(lastDry.at + lastDry.length, plan.wetEnd);
  return plan;
}

}  // namespace echolalia
