#include "params.h"

#include <cmath>
#include <cstdio>
#include <cstring>

#include "maths.h"

namespace echolalia {

const double kDivisions[kDivisionCount] = {2, 1.5, 1, 2.0 / 3, 0.75, 0.5, 1.0 / 3, 0.375, 0.25, 1.0 / 6, 0.125, 1.0 / 12, 0.0625};

const ScaleTones kScales[10] = {
    {12, {0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11}},
    {7, {0, 2, 4, 5, 7, 9, 11}},
    {7, {0, 2, 3, 5, 7, 8, 10}},
    {5, {0, 2, 4, 7, 9}},
    {5, {0, 3, 5, 7, 10}},
    {6, {0, 3, 5, 6, 7, 10}},
    {7, {0, 2, 3, 5, 7, 8, 11}},
    {3, {0, 4, 7}},
    {3, {0, 3, 7}},
    {4, {0, 4, 7, 10}},
};

const RhythmSteps kRhythms[kRhythmCount] = {
    {1, {1}}, {3, {2, 1, 1}}, {3, {3, 3, 2}}, {5, {2, 1, 2, 1, 2}}, {5, {3, 3, 4, 2, 4}}, {2, {3, 5}}, {3, {1, 1, 2}},
};

const ParamInfo kParams[kParamCount] = {
    {"repeats", "Repeats", Kind::integer, 1, kMaxRepeats, 6, "", nullptr, nullptr},
    {"sync", "Sync", Kind::toggle, 0, 1, 1, "", nullptr, nullptr},
    {"bpm", "Tempo", Kind::number, 30, 300, 120, "BPM", nullptr, nullptr},
    {"division", "Note Length", Kind::choice, 0, 12, 5, "", "1/2|1/4.|1/4|1/4T|1/8.|1/8|1/8T|1/16.|1/16|1/16T|1/32|1/32T|1/64", "1/2|1/4 Dotted|1/4|1/4 Triplet|1/8 Dotted|1/8|1/8 Triplet|1/16 Dotted|1/16|1/16 Triplet|1/32|1/32 Triplet|1/64"},
    {"ms", "Spacing", Kind::number, 20, 2000, 250, "ms", nullptr, nullptr},
    {"rush", "Rush", Kind::number, -40, 40, 0, "%", nullptr, nullptr},
    {"rhythm", "Rhythm", Kind::choice, 0, 6, 0, "", "straight|gallop|tresillo|cinquillo|clave|charleston|skip", "Straight|Gallop|Tresillo|Cinquillo|Clave|Charleston|Skip"},
    {"swing", "Swing", Kind::number, 0, 100, 0, "%", nullptr, nullptr},
    {"human", "Human", Kind::number, 0, 100, 0, "%", nullptr, nullptr},
    {"anchor", "Count From", Kind::choice, 0, 1, 0, "", "start|end", "Its Start|Its End"},
    {"pattern", "Pattern", Kind::choice, 0, 3, 0, "", "down|up|alternate|custom", "Down|Up|Alternate|Custom"},
    {"interval", "Step", Kind::number, 0, 12, 1, "", nullptr, nullptr},
    {"stepIn", "Step Counts", Kind::choice, 0, 1, 0, "", "notes|semitones", "Notes Of The Scale|Semitones"},
    {"scale", "Scale", Kind::choice, 0, 9, 1, "", "chromatic|major|minor|majorPentatonic|minorPentatonic|blues|harmonicMinor|majorChord|minorChord|seventhChord",
     "Exact Semitones|Major|Minor|Major Pentatonic|Minor Pentatonic|Blues|Harmonic Minor|Major Chord|Minor Chord|Seventh Chord"},
    {"key", "Key", Kind::choice, 0, 13, 1, "", "sung|song|C|C#|D|D#|E|F|F#|G|G#|A|A#|B", "The Word's Note|The Song's Key|C|C#|D|D#|E|F|F#|G|G#|A|A#|B"},
    {"harmony", "Harmony", Kind::choice, 0, 4, 0, "", "none|third|fifth|octave|triad", "None|Third|Fifth|Octave|Triad"},
    {"mode", "Pitch Mode", Kind::choice, 0, 1, 1, "", "tape|stretch", "Tape|Stretch"},
    {"method", "Stretch Method", Kind::choice, 0, 3, 0, "", "auto|voice|chord|grain", "Auto|Voice|Chord|Grain"},
    {"formant", "Mouth", Kind::number, 0, 100, 60, "%", nullptr, nullptr},
    {"volume", "Volume", Kind::choice, 0, 5, 0, "", "fade|grow|swell|dip|accent|draw", "Fades|Grows|Swells|Dips|Accents|Drawn"},
    {"decay", "Decay", Kind::number, 0, 60, 14, "%", nullptr, nullptr},
    {"spread", "Spread", Kind::number, 0, 100, 40, "%", nullptr, nullptr},
    {"spreadShape", "Spread Shape", Kind::choice, 0, 2, 0, "", "pingpong|sweep|widen", "Ping-Pong|Sweep|Widen"},
    {"attack", "Attack", Kind::number, 1, 300, 6, "ms", nullptr, nullptr},
    {"release", "Release", Kind::number, 1, 1000, 60, "ms", nullptr, nullptr},
    {"tails", "Tails", Kind::choice, 0, 1, 0, "", "ring|cut", "Ring|Cut"},
    {"reverse", "Reverse", Kind::choice, 0, 2, 0, "", "off|alternate|all", "Forwards|Odd Ones Back|Backwards"},
    {"mix", "Mix", Kind::number, 0, 100, 50, "%", nullptr, nullptr},
    {"original", "Under", Kind::choice, 0, 3, 0, "", "mix|duck|cut|insert", "Goes On|Ducks|Stops|Waits"},
    {"character", "Character", Kind::choice, 0, 7, 0, "", "clean|12bit|bitcrush|rate|drive|cassette|vinyl|radio", "Clean|12-Bit|Bitcrush|Rate Reduce|Drive|Cassette|Vinyl|AM Radio"},
};

int paramIndex(const char* id) {
  for (int i = 0; i < kParamCount; i++)
    if (std::strcmp(kParams[i].id, id) == 0) return i;
  return -1;
}

double Params::get(int index) const {
  if (index >= kParamCount) {
    const int i = (index - kParamCount) % kMaxRepeats;
    const int lane = (index - kParamCount) / kMaxRepeats;
    return lane == 0 ? custom[i] : lane == 1 ? levels[i] : lane == 2 ? int(steps[i]) : 0;
  }
  switch (index) {
    case 0: return repeats;
    case 1: return sync;
    case 2: return bpm;
    case 3: return division;
    case 4: return ms;
    case 5: return rush;
    case 6: return rhythm;
    case 7: return swing;
    case 8: return human;
    case 9: return int(anchor);
    case 10: return int(pattern);
    case 11: return interval;
    case 12: return int(stepIn);
    case 13: return int(scale);
    case 14: return key;
    case 15: return int(harmony);
    case 16: return int(mode);
    case 17: return int(method);
    case 18: return formant;
    case 19: return int(volume);
    case 20: return decay;
    case 21: return spread;
    case 22: return int(spreadShape);
    case 23: return attack;
    case 24: return release;
    case 25: return int(tails);
    case 26: return int(reverse);
    case 27: return mix;
    case 28: return int(original);
    case 29: return int(character);
    default: return 0;
  }
}

void Params::set(int index, double v) {
  if (index < 0 || index >= kValueCount || !std::isfinite(v)) return;
  if (index >= kParamCount) {
    const int i = (index - kParamCount) % kMaxRepeats;
    const int lane = (index - kParamCount) / kMaxRepeats;
    if (lane == 0) custom[i] = clamp(v, -kMaxSemitones, kMaxSemitones);
    else if (lane == 1) levels[i] = clamp(v, 0, 100);
    else steps[i] = Step(int(clamp(std::floor(v + 0.5), 0, 2)));
    return;
  }
  const ParamInfo& p = kParams[index];
  v = clamp(v, p.min, p.max);
  if (p.kind != Kind::number) v = std::floor(v + 0.5);
  const int i = int(v);
  switch (index) {
    case 0: repeats = i; break;
    case 1: sync = i != 0; break;
    case 2: bpm = v; break;
    case 3: division = i; break;
    case 4: ms = v; break;
    case 5: rush = v; break;
    case 6: rhythm = i; break;
    case 7: swing = v; break;
    case 8: human = v; break;
    case 9: anchor = Anchor(i); break;
    case 10: pattern = Pattern(i); break;
    case 11: interval = v; break;
    case 12: stepIn = StepIn(i); break;
    case 13: scale = Scale(i); break;
    case 14: key = i; break;
    case 15: harmony = Harmony(i); break;
    case 16: mode = Mode(i); break;
    case 17: method = Method(i); break;
    case 18: formant = v; break;
    case 19: volume = Volume(i); break;
    case 20: decay = v; break;
    case 21: spread = v; break;
    case 22: spreadShape = SpreadShape(i); break;
    case 23: attack = v; break;
    case 24: release = v; break;
    case 25: tails = Tails(i); break;
    case 26: reverse = Reverse(i); break;
    case 27: mix = v; break;
    case 28: original = Original(i); break;
    case 29: character = Character(i); break;
    default: break;
  }
}

std::string describe() {
  static const char* const kinds[] = {"number", "integer", "toggle", "choice"};
  std::string s = "[";
  char n[96];
  for (const ParamInfo& p : kParams) {
    if (s.size() > 1) s += ',';
    std::snprintf(n, sizeof n, "\"min\":%g,\"max\":%g,\"def\":%g", p.min, p.max, p.def);
    s += std::string("{\"id\":\"") + p.id + "\",\"kind\":\"" + kinds[int(p.kind)] + "\"," + n + ",\"unit\":\"" + p.unit + "\",\"choices\":\"" + (p.choices ? p.choices : "") + "\"}";
  }
  return s + "]";
}

}  // namespace echolalia
