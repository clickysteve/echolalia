#include "params.h"

#include <cmath>
#include <cstdio>
#include <cstring>

namespace echolalia {

const double kDivisions[kDivisionCount] = {2, 1.5, 1, 2.0 / 3, 0.75, 0.5, 1.0 / 3, 0.375, 0.25, 1.0 / 6, 0.125};

const ScaleTones kScales[5] = {
    {12, {0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11}},
    {7, {0, 2, 4, 5, 7, 9, 11}},
    {7, {0, 2, 3, 5, 7, 8, 10}},
    {5, {0, 2, 4, 7, 9}},
    {5, {0, 3, 5, 7, 10}},
};

const ParamInfo kParams[kParamCount] = {
    {"repeats", "Repeats", Kind::integer, 1, kMaxRepeats, 6, "", nullptr, nullptr},
    {"sync", "Sync", Kind::toggle, 0, 1, 1, "", nullptr, nullptr},
    {"bpm", "Tempo", Kind::number, 30, 300, 120, "BPM", nullptr, nullptr},
    {"division", "Note Length", Kind::choice, 0, 10, 5, "", "1/2|1/4.|1/4|1/4T|1/8.|1/8|1/8T|1/16.|1/16|1/16T|1/32", "1/2|1/4 Dotted|1/4|1/4 Triplet|1/8 Dotted|1/8|1/8 Triplet|1/16 Dotted|1/16|1/16 Triplet|1/32"},
    {"ms", "Spacing", Kind::number, 20, 2000, 250, "ms", nullptr, nullptr},
    {"rush", "Rush", Kind::number, -40, 40, 0, "%", nullptr, nullptr},
    {"anchor", "Count From", Kind::choice, 0, 1, 0, "", "start|end", "Its Start|Its End"},
    {"pattern", "Pattern", Kind::choice, 0, 3, 0, "", "down|up|alternate|custom", "Down|Up|Alternate|Custom"},
    {"interval", "Step", Kind::number, 0, 12, 1, "", nullptr, nullptr},
    {"scale", "Scale", Kind::choice, 0, 4, 1, "", "chromatic|major|minor|majorPentatonic|minorPentatonic", "Exact Semitones|Major|Minor|Major Pentatonic|Minor Pentatonic"},
    {"key", "Key", Kind::choice, 0, 24, 0, "", "sung|C|Db|D|Eb|E|F|F#|G|Ab|A|Bb|B|Cm|C#m|Dm|Ebm|Em|Fm|F#m|Gm|G#m|Am|Bbm|Bm",
     "Not Set|C Major|Db Major|D Major|Eb Major|E Major|F Major|F# Major|G Major|Ab Major|A Major|Bb Major|B Major|C Minor|C# Minor|D Minor|Eb Minor|E Minor|F Minor|F# Minor|G Minor|G# Minor|A Minor|Bb Minor|B Minor"},
    {"mode", "Pitch Mode", Kind::choice, 0, 1, 1, "", "tape|stretch", "Tape|Stretch"},
    {"method", "Stretch Method", Kind::choice, 0, 3, 0, "", "auto|voice|chord|grain", "Auto|Voice|Chord|Grain"},
    {"formant", "Mouth", Kind::number, 0, 100, 60, "%", nullptr, nullptr},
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
  switch (index) {
    case 0: return repeats;
    case 1: return sync;
    case 2: return bpm;
    case 3: return division;
    case 4: return ms;
    case 5: return rush;
    case 6: return int(anchor);
    case 7: return int(pattern);
    case 8: return interval;
    case 9: return int(scale);
    case 10: return key;
    case 11: return int(mode);
    case 12: return int(method);
    case 13: return formant;
    case 14: return decay;
    case 15: return spread;
    case 16: return int(spreadShape);
    case 17: return attack;
    case 18: return release;
    case 19: return int(tails);
    case 20: return int(reverse);
    case 21: return mix;
    case 22: return int(original);
    case 23: return int(character);
    default: return 0;
  }
}

void Params::set(int index, double v) {
  if (index < 0 || index >= kParamCount || !std::isfinite(v)) return;
  const ParamInfo& p = kParams[index];
  v = v < p.min ? p.min : v > p.max ? p.max : v;
  if (p.kind != Kind::number) v = std::floor(v + 0.5);
  const int i = int(v);
  switch (index) {
    case 0: repeats = i; break;
    case 1: sync = i != 0; break;
    case 2: bpm = v; break;
    case 3: division = i; break;
    case 4: ms = v; break;
    case 5: rush = v; break;
    case 6: anchor = Anchor(i); break;
    case 7: pattern = Pattern(i); break;
    case 8: interval = v; break;
    case 9: scale = Scale(i); break;
    case 10: key = i; break;
    case 11: mode = Mode(i); break;
    case 12: method = Method(i); break;
    case 13: formant = v; break;
    case 14: decay = v; break;
    case 15: spread = v; break;
    case 16: spreadShape = SpreadShape(i); break;
    case 17: attack = v; break;
    case 18: release = v; break;
    case 19: tails = Tails(i); break;
    case 20: reverse = Reverse(i); break;
    case 21: mix = v; break;
    case 22: original = Original(i); break;
    case 23: character = Character(i); break;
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
