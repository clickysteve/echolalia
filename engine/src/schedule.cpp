#include "schedule.h"

#include <algorithm>
#include <cmath>
#include <cstdint>

#include "maths.h"

namespace echolalia {

double stepSeconds(const Params& p) { return p.sync ? (60 / p.bpm) * kDivisions[p.division] : p.ms / 1000; }

double firstGap(const Params& p) {
  const int first = kRhythms[p.rhythm].steps[0];
  return stepSeconds(p) * (first + (first % 2 ? p.swing / 200 : 0));
}

std::vector<double> onsets(const Params& p, int count) {
  std::vector<double> out;
  const RhythmSteps& r = kRhythms[p.rhythm];
  const int first = p.anchor == Anchor::end ? 0 : 1;
  double gap = stepSeconds(p);
  int step = first ? r.steps[0] : 0;
  double t = gap * step;
  for (int i = 0; i <= count; i++) {
    // where the original carries on is never swung
    out.push_back(step % 2 && i < count ? t + (p.swing / 200) * gap : t);
    if (p.anchor == Anchor::start || i > 0) gap *= 1 - p.rush / 100;
    // the floor keeps a long accelerando rhythmic instead of collapsing into one lump
    gap = std::max(0.01, gap);
    const int n = r.steps[(i + first) % r.count];
    step += n;
    t += gap * n;
  }
  return out;
}

std::vector<double> levelsOf(const Params& p, int count) {
  const double keep = 1 - p.decay / 100;
  const double middle = (count - 1) / 2.0;
  const int rhythm = kRhythms[p.rhythm].count;
  const bool triplets = p.sync && (p.division == 3 || p.division == 6 || p.division == 9 || p.division == 11);
  // straight notes are felt in fours, triplets in threes, a rhythm once each time round
  const int group = rhythm > 1 ? rhythm : triplets ? 3 : 4;
  std::vector<double> out;
  for (int i = 0; i < count; i++) {
    const double away = std::floor(std::abs(i - middle));
    switch (p.volume) {
      case Volume::fade: out.push_back(std::pow(keep, i)); break;
      case Volume::grow: out.push_back(std::pow(keep, count - 1 - i)); break;
      case Volume::swell: out.push_back(std::pow(keep, away)); break;
      case Volume::dip: out.push_back(std::pow(keep, std::floor(middle) - away)); break;
      // counted from the fragment, which has the first beat (unless the count starts at its end)
      case Volume::accent: out.push_back((i + (p.anchor == Anchor::end ? 0 : 1)) % group ? std::pow(keep, 3) : 1); break;
      case Volume::draw: out.push_back((i < kMaxRepeats ? p.levels[i] : 100) / 100); break;
    }
  }
  return out;
}

/** -1..1, always the same for the same repetition: HUMAN is uneven, but not different every time. */
static double wobble(int i, uint32_t salt) {
  uint32_t h = (uint32_t(i + 1) * 0x9e3779b1u) ^ (salt * 0x85ebca6bu);
  h = (h ^ (h >> 15)) * 0x2c1b3c6du;
  h = (h ^ (h >> 12)) * 0x297a2d39u;
  return (h ^ (h >> 15)) / 2147483648.0 - 1;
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

Plan planCascade(int sourceFrames, double sampleRate, Fragment selection, const Params& p, const Tuning& tuning) {
  Plan plan;
  plan.sampleRate = sampleRate;
  plan.tuning = tuning;
  const Fragment fragment = plan.fragment = clampFragment(selection.start, selection.end, sourceFrames, sampleRate);
  const int natural = fragment.length();
  const int anchor = p.anchor == Anchor::end ? fragment.end : fragment.start;
  // rounded from exact times, so rounding never accumulates into drift
  const std::vector<double> times = onsets(p, p.repeats);
  const double human = p.human / 100;
  std::vector<int> at;
  for (int i = 0; i <= p.repeats; i++) {
    const double t = std::min(kMaxCascadeSeconds, times[size_t(i)]);
    // never so far that two change places, and never the point where the original carries on
    const double loose = i < p.repeats ? human * wobble(i, 1) * std::min(0.03, 0.2 * std::max(0.0, times[size_t(i) + 1] - t)) : 0;
    at.push_back(anchor + int(roundHalfUp((p.anchor == Anchor::end ? std::max(0.0, t + loose) : t + loose) * sampleRate)));
  }
  const std::vector<double> gains = levelsOf(p, p.repeats);
  const std::vector<double> pitches = patternOffsets(p, p.repeats, tuning);
  const int longest = int(roundHalfUp(kMaxFragmentSeconds * sampleRate));
  const bool tape = p.mode == Mode::tape;
  for (int i = 0; i < p.repeats; i++) {
    Repetition r;
    r.start = at[size_t(i)];
    r.semitones = pitches[size_t(i)];
    r.detune = human * wobble(i, 2) * 0.2;
    r.harmony = harmonyNotes(p, r.semitones, tuning);
    r.step = p.steps[i];
    // the last step that it is held through (its own, when it is not)
    int to = i;
    while (r.step == Step::note && to + 1 < p.repeats && p.steps[to + 1] == Step::hold) to++;
    // tape has no way to make a sound longer: held, it only rings on
    r.hold = tape ? 0 : std::min(longest, at[size_t(to)] - r.start);
    const int full = tape ? std::max(1, int(roundHalfUp(natural / semitonesToRatio(r.semitones + r.detune)))) : natural + r.hold;
    r.length = p.tails == Tails::cut && to < p.repeats - 1 ? std::min(full, at[size_t(to) + 1] - r.start) : full;
    r.gain = r.step == Step::note && times[size_t(i)] <= kMaxCascadeSeconds ? gains[size_t(i)] * (1 - human * 0.2 * (1 + wobble(i, 3))) : 0;
    r.pan = panAt(p, i, p.repeats);
    r.reversed = p.reverse == Reverse::all || (p.reverse == Reverse::alternate && i % 2 == 0);
    plan.reps.push_back(std::move(r));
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
