/** The live side of the engine: what is caught, when it comes back, and what the track does. */
#include <algorithm>
#include <chrono>
#include <cstdio>
#include <thread>

#include "engine.h"

using namespace echolalia;

static std::atomic<int> failures{0};
#define CHECK(ok, ...)                                 \
  do {                                                 \
    if (!(ok)) {                                       \
      failures++;                                      \
      std::printf("FAILED line %d: %s  ", __LINE__, #ok); \
      std::printf(__VA_ARGS__);                        \
      std::printf("\n");                               \
    }                                                  \
  } while (0)

static constexpr double SR = 48000;
#if defined(__SANITIZE_THREAD__) || defined(__SANITIZE_ADDRESS__)
/** ten times as slow, so a repetition can be late in real time */
static constexpr bool kSlow = true;
#else
static constexpr bool kSlow = false;
#endif

/** The thread sanitizer is twenty times slower, and has nothing to find where there is one thread. */
#if defined(__SANITIZE_THREAD__)
static constexpr bool kThreadsOnly = true;
#elif defined(__has_feature)
#if __has_feature(thread_sanitizer)
static constexpr bool kThreadsOnly = true;
#else
static constexpr bool kThreadsOnly = false;
#endif
#else
static constexpr bool kThreadsOnly = false;
#endif

struct Run {
  Live live;
  LiveSettings s;
  double bpm = 120;
  bool rolling = true;
  Channels out;
  /** how many frames the host asks for at a time */
  int block = 480;

  /** another track, to listen to */
  Buffer side;

  explicit Run(int channels = 2) {
    live.prepare(SR, channels);
    s.params.decay = 0;
  }
  /** `wait`: like a bounce. Otherwise in real time, with a background thread. */
  void go(const Buffer& in, std::vector<int> catches, bool wait = true) {
    out = {in, in};
    std::atomic<bool> done{false};
    std::thread worker;
    if (!wait)
      worker = std::thread([&] {
        while (!done)
          if (!live.work([this] { return s; }, true)) std::this_thread::sleep_for(std::chrono::microseconds(500));
      });
    const auto t0 = std::chrono::steady_clock::now();
    for (int at = 0; at < int(in.size()); at += block) {
      const int n = std::min(block, int(in.size()) - at);
      std::vector<int> here;
      Clock clock{rolling, at / SR * bpm / 60, bpm};
      clock.barAt = std::floor(clock.ppq / 4) * 4;
      for (const int c : catches)
        if (c >= at && c < at + n) here.push_back(c - at);
      live.process(out[0].data() + at, out[1].data() + at, n, s, clock, here.data(), int(here.size()), wait, side.empty() ? nullptr : side.data() + at);
      if (!wait) std::this_thread::sleep_until(t0 + std::chrono::duration<double>((at + n) / SR));
    }
    done = true;
    if (worker.joinable()) worker.join();
  }
};

/** first frame from `from` where the two differ */
static int firstDifference(const Buffer& a, const Buffer& b, int from) {
  for (size_t i = size_t(from); i < a.size(); i++)
    if (std::abs(a[i] - b[i]) > 1e-6f) return int(i);
  return -1;
}
static double energy(const Buffer& a, int from, int to) {
  double e = 0;
  for (int i = from; i < to; i++) e += double(a[size_t(i)]) * a[size_t(i)];
  return e;
}
static int ms(double v) { return int(v * SR / 1000); }

/** Where the output differs from the input: the start and end of each stretch, in ms. Gaps under 60 ms do not count. */
static std::vector<std::pair<int, int>> heardAt(const Run& r, const Buffer& in) {
  std::vector<std::pair<int, int>> all;
  for (size_t i = 0; i < in.size(); i++) {
    if (std::abs(r.out[0][i] - in[i]) < 1e-4f && std::abs(r.out[1][i] - in[i]) < 1e-4f) continue;
    const int t = int(double(i) / SR * 1000);
    if (all.empty() || t - all.back().second > 60) all.push_back({t, t});
    all.back().second = t;
  }
  return all;
}
static std::string text(const std::vector<std::pair<int, int>>& v) {
  std::string s;
  for (const auto& [a, b] : v) s += std::to_string(a) + ".." + std::to_string(b) + " ";
  return s;
}
static Buffer joined(std::initializer_list<Buffer> parts) {
  Buffer b;
  for (const Buffer& p : parts) b.insert(b.end(), p.begin(), p.end());
  return b;
}
static Buffer quiet(double seconds) { return Buffer(size_t(seconds * SR), 0.f); }
static bool near(double a, double b, double by) { return std::abs(a - b) <= by; }

/** BARS: the song as a loop. */
static void loops() {
  {
    // the bar as a loop, of drums that never stop: the last hit in it comes back on every bar line
    const Buffer kit = demoDrums(SR);
    Buffer beat(size_t(ms(2000)), 0.f);
    std::copy(kit.begin(), kit.begin() + std::min(beat.size(), kit.size()), beat.begin());
    const Buffer on = joined({beat, beat, beat, beat, beat});
    const auto looped = [&](Which which) {
      auto r = std::make_unique<Run>();
      r->s.listen = true;
      r->s.when = When::bars;
      r->s.lasts = Lasts::untilSung;
      r->s.which = which;
      r->s.params.attack = 1;
      r->s.params.repeats = 4;
      return r;
    };
    const float* c[1] = {beat.data()};
    const auto hits = findHits(c, 1, int(beat.size()), SR);
    for (const Which which : {Which::any, Which::snare, Which::kick}) {
      if (kThreadsOnly && which != Which::any) continue;
      const auto r = looped(which);
      r->s.find = which == Which::any ? Find::word : Find::hit;
      r->go(on, {});
      const Take t = r->live.take();
      const Hit* last = nullptr;
      for (const Hit& h : hits)
        if ((which == Which::any || int(h.drum) == int(which) - 1) && h.f.start < ms(1920)) last = &h;
      CHECK(last && t.audio && t.audio->frames() == ms(2000) && near(t.selection.start, last->f.start, ms(8)), "the last one in the bar: %d, not %d", t.selection.start, last ? last->f.start : -1);
      CHECK(t.place && near(std::fmod(t.place->ppq, 4), 0, 1e-6) && t.whole, "and the take is the bar itself, all of it");
      double worst = 0;
      if (t.audio && t.audio->frames() == ms(2000))
        for (int i = 0; i < ms(2000); i++) worst = std::max(worst, std::abs(double(t.audio->channels[0][size_t(i)]) - beat[size_t(i)]));
      CHECK(worst < 1e-6, "to its very end: %g", worst);
      // all four of them, a quarter of a second apart, although the drums go on
      const auto at = firstDifference(r->out[0], on, 0);
      CHECK(near(at, ms(2000), ms(3)), "from the bar line on: %d", at);
      for (int k = 0; k < 4; k++) CHECK(firstDifference(r->out[0], on, ms(4000 + 250 * k)) < ms(4000 + 250 * k + 30), "%d is there", k);
    }
    // a sound that somebody picked: that one, in its own place, in every bar
    for (const bool line : {false, true})
      for (const bool wait : {true, false}) {
        auto r = looped(Which::any);
        r->go(joined({beat, beat}), {});
        const Take t = r->live.take();
        const int from = hits[2].f.start;
        r->live.select({from, from + ms(100)}, t.id);
        r->s.hold = true;
        r->s.beat = line;
        while (r->live.work([&] { return r->s; }, true)) {
        }
        r->live.quiet();
        const Buffer nothing(size_t(ms(wait ? 6000 : 3000)), 0.f);
        r->go(nothing, {}, wait);
        const auto at = heardAt(*r, nothing);
        // (the line that this starts on was dealt with before the sound was picked)
        const int first = line ? 2000 : int(double(from) / SR * 1000) + 250;
        CHECK(r->live.take().id == t.id && !at.empty() && near(at[0].first, first, 4), "kept, and said at %d: %s", first, text(at).c_str());
        const int second = firstDifference(r->out[0], nothing, ms(2000 + first - 20));
        if (wait) CHECK(near(second, ms(2000 + first), ms(4)), "and a bar later: %d", second);
      }
    // the host goes round one bar: each line counts once
    if (!kThreadsOnly) {
      auto r = looped(Which::any);
      int count = 0, id = 0;
      Buffer l = on, x = on;
      for (int i = 0; i < int(on.size()); i += 480) {
        Clock clock{true, (i % ms(2000)) / SR * 2, 120};
        r->live.process(l.data() + i, x.data() + i, 480, r->s, clock, nullptr, 0, true);
        if (r->live.take().id != id) count++, id = r->live.take().id;
      }
      CHECK(count == 5, "five bars, %d catches", count);
    }
    // choosing just as the next one is caught
    {
      auto r = looped(Which::any);
      r->go(joined({beat, beat}), {});
      const int before = r->live.take().id - 1;
      r->live.select({ms(500), ms(600)}, before);
      CHECK(r->live.take().id == before && r->live.take().selection.start == ms(500), "the choice counts");
    }
  }
}

/** Catching by itself. */
static void triggers() {
  // sings from 0.06 to 1.07 and from 1.6 to 3.0
  const Buffer demo = demoVoice(SR);
  const Buffer song = joined({demo, quiet(5 - double(demo.size()) / SR), demo, quiet(3)});
  const auto phrases = [](Run& r) {
    r.s.listen = true;
    r.s.params.repeats = 3;
  };
  {
    Run r;
    phrases(r);
    r.go(song, {});
    CHECK(r.live.take().id == 4, "four phrases, %d takes", r.live.take().id);
    const auto at = heardAt(r, song);
    // the word ends at 1.07, is over at 1.27, and comes back in its own rhythm within one step
    CHECK(!at.empty() && at[0].first > 1270 && at[0].first < 1530, "%s", text(at).c_str());
    // real time gives the same
    Run live;
    phrases(live);
    Buffer part(song.begin(), song.begin() + ms(2600));
    live.go(part, {}, false);
    const int late = firstDifference(live.out[0], r.out[0], 0);
    CHECK(late < 0 || late >= int(part.size()), "real time differs from a bounce at %d", late);
  }
  {
    // in blocks of any size, and until the singer is back
    Run a, b;
    phrases(a), phrases(b);
    a.s.params.repeats = b.s.params.repeats = 12;
    a.s.params.interval = b.s.params.interval = 0;
    a.s.lasts = b.s.lasts = Lasts::untilSung;
    b.block = 37;
    a.go(song, {});
    b.go(song, {});
    for (const Run* r : {&a, &b}) {
      const auto at = heardAt(*r, song);
      CHECK(at.size() >= 3 && at[0].second > 1590 && at[0].second < 1660, "gone when the next phrase starts: %s", text(at).c_str());
    }
    a.s.lasts = Lasts::asSet;
    a.live.prepare(SR, 2);
    a.go(song, {});
    CHECK(energy(a.out[0], ms(1700), ms(3000)) != energy(b.out[0], ms(1700), ms(3000)), "or goes on under it");
  }
  {
    Run r;
    phrases(r);
    r.s.every = 2;
    r.go(song, {});
    CHECK(r.live.take().id == 2, "every second phrase: %d", r.live.take().id);
    Run off;
    phrases(off);
    off.s.listen = false;
    off.go(song, {});
    CHECK(off.live.take().id == 0 && off.out[0] == song, "LISTEN is off");
    Run slow;
    phrases(slow);
    slow.s.gap = 700;
    slow.go(song, {});
    CHECK(slow.live.take().id == 2, "a longer GAP joins phrases: %d", slow.live.take().id);
    Run some, again;
    phrases(some), phrases(again);
    some.s.chance = again.s.chance = 50;
    some.go(joined({song, song, song}), {});
    again.block = 64;
    again.go(joined({song, song, song}), {});
    CHECK(some.live.take().id > 1 && some.live.take().id < 12 && again.out[0] == some.out[0], "the dice: %d of 12", some.live.take().id);
    Run word;
    phrases(word);
    word.s.find = Find::now;
    word.s.longest = 100;
    word.go(demo.size() < size_t(ms(3300)) ? joined({demo, quiet(0.4)}) : demo, {});
    CHECK(near(word.live.take().selection.end, ms(2996), ms(12)), "JUST NOW is the end of the phrase, not the silence after it: %d", word.live.take().selection.end);
  }

  const Buffer kit = demoDrums(SR);
  const Buffer bars = joined({kit, kit});
  const std::vector<echolalia::Hit> hits = [&] {
    const float* c[1] = {bars.data()};
    return findHits(c, 1, int(bars.size()), SR);
  }();
  const auto drums = [](Run& r) {
    r.bpm = r.s.params.bpm = 100;
    r.s.listen = true;
    r.s.when = When::hits;
    r.s.which = Which::snare;
    r.s.lasts = Lasts::untilSung;
    r.s.params.repeats = 3;
    r.s.params.mode = Mode::tape;
    r.s.params.attack = 1;
  };
  {
    int sixteenth = 0;
    for (int i = 0; i < kDivisionCount; i++)
      if (kDivisions[i] == 0.25) sixteenth = i;
    std::vector<int> snares;
    for (const auto& h : hits)
      if (h.drum == Drum::snare) snares.push_back(h.f.start);
    for (const bool wait : {true, false}) {
      Run r;
    drums(r);
      r.s.params.division = sixteenth;
      const Buffer in(bars.begin(), wait ? bars.end() : bars.begin() + ms(2500));
      r.go(in, {}, wait);
      const auto at = heardAt(r, in);
      size_t found = 0;
      for (const int s : snares)
        for (const auto& [a, b] : at) found += near(a, (s + SR * 0.15) / SR * 1000, 4);
      const size_t all = wait ? 8 : 2;
      CHECK(snares.size() == 8 && (found == all || (kSlow && !wait)) && r.live.take().id == int(all), "each snare rolls on from one sixteenth later: %zu of %zu, %s", found, snares.size(), text(at).c_str());
    }
    Run r;
    drums(r);
    r.s.params.division = sixteenth;
    r.go(bars, {});
    const Take t = r.live.take();
    CHECK(near(t.selection.start, t.audio->frames() - t.selection.length(), 2), "the hit itself was caught");
    // the same drums on the sidechain, and a voice to repeat
    Run s;
    drums(s);
    s.s.params.division = sixteenth;
    s.s.side = true;
    s.s.params.mode = Mode::stretch;
    Buffer voice = joined({song, song});
    voice.resize(bars.size());
    s.side = bars;
    s.go(voice, {});
    CHECK(s.live.take().id >= 6, "the snare sets off the voice: %d", s.live.take().id);
    const auto at = heardAt(s, voice);
    size_t found = 0;
    for (const auto& [a, b] : at)
      for (const int sn : snares) found += near(a, (sn + SR * 0.15) / SR * 1000, 8);
    CHECK(found >= 4, "one sixteenth after it: %s", text(at).c_str());
    Run none;
    drums(none);
    none.s.side = true;
    none.go(bars, {});
    CHECK(none.live.take().id == 0 && none.out[0] == bars, "nothing on the sidechain, nothing happens");
    // held: every snare says the same
    Run h;
    drums(h);
    h.s.params.division = sixteenth;
    h.s.hold = true;
    h.live.setTake(std::make_shared<Audio>(Audio{SR, {demo}}), {ms(2600), ms(2800)}, "demo");
    while (h.live.work([&] { return h.s; }, false)) {
    }
    h.go(bars, {});
    CHECK(h.live.take().id == 1 && energy(h.out[0], 0, int(bars.size())) > 1.2 * energy(bars, 0, int(bars.size())), "HOLD on every snare");
  }
  {
    // on the bars: 100 bpm, so one lasts 2.4 s
    const auto barred = [&](int every, int on, int block = 480) {
      auto r = std::make_unique<Run>();
      r->block = block;
      r->bpm = r->s.params.bpm = 120;
      r->s.listen = true;
      r->s.when = When::bars;
      r->s.bars = every;
      r->s.on = on;
      r->s.params.repeats = 2;
      r->s.params.attack = 1;
      r->go(song, {});
      return r;
    };
    // sung 0.06..1.07, 1.6..3.0, 5.06..6.07, 6.6..8.0; bars at 2, 4, 6, 8, 10
    for (const int block : {480, 1000}) {
      const auto r = barred(2, 1, block);
      const auto at = heardAt(*r, song);
      CHECK(r->live.take().id == 4 && !at.empty() && near(at[0].first, 2000, 2), "on the bars, where there was something: %d, %s", r->live.take().id, text(at).c_str());
    }
    const auto four = barred(2, 4);
    const auto at = heardAt(*four, song);
    CHECK(!at.empty() && near(at[0].first, 1500, 2), "on the fourth beat: %s", text(at).c_str());
    const auto two = barred(3, 1);
    CHECK(near(heardAt(*two, song)[0].first, 4000, 2), "every other bar: %s", text(heardAt(*two, song)).c_str());
    const auto beats = barred(0, 1);
    CHECK(beats->live.take().id > 10, "every beat: %d", beats->live.take().id);
  }
  {
    // FILL: round and round, to the end of the bar
    Run r;
    r.s.params.repeats = 2;
    r.s.params.interval = 0;
    r.s.lasts = Lasts::fill;
    r.s.fill = 2;
    r.go(song, {ms(2950)});
    const auto at = heardAt(r, song);
    CHECK(at.size() == 1 && at[0].first < 3300 && near(at[0].second, 6025, 25), "about a bar, to the end of one: %s", text(at).c_str());
    // a new one takes the place of the old, or does not
    Run a, b;
    for (Run* x : {&a, &b}) {
      x->s.params.repeats = 32;
      x->s.params.interval = 0;
    }
    b.s.overlap = true;
    a.go(song, {ms(1100), ms(2950)});
    b.go(song, {ms(1100), ms(2950)});
    CHECK(energy(b.out[0], ms(3500), ms(4800)) > 1.2 * energy(a.out[0], ms(3500), ms(4800)), "%g and %g", energy(b.out[0], ms(3500), ms(4800)), energy(a.out[0], ms(3500), ms(4800)));
  }
  {
    // the key of the song, from all that was heard and not from one word
    Run r;
    phrases(r);
    r.go(song, {});
    const float* c[1] = {demo.data()};
    const auto key = findKey(c, 1, int(demo.size()), SR);
    CHECK(key && r.live.take().songKnown && r.live.take().song == key, "%d and %d", key ? key->root : -1, r.live.take().song ? r.live.take().song->root : -1);
    const auto heard = r.live.heard();
    Live other;
    other.setHeard(heard);
    CHECK(other.heard()[0].notes == heard[0].notes, "and it can be kept");
  }
}

int main() {
  // most of it is waiting: some of these play in real time
  std::thread apart(triggers);
  const Buffer demo = demoVoice(SR);
  Buffer song = demo;
  song.resize(size_t(SR * 7), 0.f);
  // the last word ends at about 2.9 s
  const int word = ms(2950);

  {
    Run r;
    r.go(song, {});
    CHECK(r.out[0] == song && r.out[1] == song, "a track with nothing caught passes untouched");
  }
  {
    Run r;
    r.go(song, {word});
    const Take t = r.live.take();
    CHECK(t.id == 1 && t.audio->frames() == word, "take %d of %d frames", t.id, t.audio ? t.audio->frames() : 0);
    CHECK(t.selection.end > ms(2700) && t.selection.end <= word && t.selection.length() == ms(240), "caught %d to %d", t.selection.start, t.selection.end);
    // the track is the same up to the first repetition, which is a whole number of gaps after the word's start
    const int first = firstDifference(r.out[0], song, 0);
    const int gap = ms(250);
    const int beats = (first - t.selection.start + gap / 2) / gap;
    CHECK(first > word && std::abs(first - (t.selection.start + beats * gap)) < ms(3), "first difference at %d", first);
    CHECK(first < word + gap + ms(6), "no later than it has to be");
    // and the cascade itself is the very one that the website would render
    const auto voices = [&] {
      const float* ch[2] = {t.audio->channels[0].data(), t.audio->channels[1].data()};
      return std::make_shared<FragmentVoices>(ch, 2, t.audio->frames(), 0, SR, t.selection);
    }();
    Cascade c(voices, t.audio->frames(), r.s.params, t.song);
    c.render();
    double worst = 0;
    const int shift = t.selection.start + beats * gap;
    for (size_t i = 0; i < c.program.wet[0].size() && shift + i < song.size(); i++) worst = std::max(worst, std::abs(double(r.out[0][shift + i]) - softLimit(double(song[shift + i]) + c.program.wet[0][i])));
    CHECK(worst < 1e-5, "differs by %g", worst);

    // in real time, on two threads, the same samples
    std::vector<std::thread> both;
    for (const int block : {64, 480}) both.emplace_back([&, block] {
      Run live;
      live.block = block;
      Buffer part(song.begin(), song.begin() + ms(4600));
      live.go(part, {word}, false);
      const int late = firstDifference(live.out[0], r.out[0], 0);
      CHECK(late < 0 || late >= int(part.size()), "real time differs from a bounce at %d", late);
      const auto p = live.live.picture();
      CHECK(p && p->take == 1 && p->shapes.size() == 7 * kShapeBins, "a picture for the interface");
    });
    for (std::thread& b : both) b.join();
  }
  {
    // a late finger still catches the word, and in rhythm
    Run r;
    r.go(song, {ms(3900)});
    CHECK(r.live.take().selection.end < ms(3000), "caught until %d", r.live.take().selection.end);
    CHECK(energy(r.out[1], ms(3900), ms(4400)) > 1, "and it is heard");
  }
  {
    Run r;
    r.s.find = Find::now;
    r.s.longest = 100;
    r.go(song, {ms(2500)});
    CHECK(r.live.take().selection.start == ms(2400) && r.live.take().selection.end == ms(2500), "exactly the last 100 ms");
  }
  {
    // with the beat: eighths at 100 bpm are 300 ms apart
    Run r;
    r.bpm = r.s.params.bpm = 100;
    r.s.beat = true;
    r.go(song, {word});
    const int first = firstDifference(r.out[0], song, 0);
    CHECK(std::abs(first - ms(3000)) < ms(3), "on the grid: %d", first);
  }
  {
    // held: the same fragment at once, from the first frame
    Run r;
    r.s.hold = true;
    auto audio = std::make_shared<Audio>();
    audio->sampleRate = 44100;
    audio->channels = {demoVoice(44100)};
    r.live.setTake(audio, {93492, 93492 + 13230}, "demo");
    while (r.live.work([&] { return r.s; }, false)) {
    }
    r.s.params.attack = 1;
    while (r.live.work([&] { return r.s; }, false)) {
    }
    const Buffer silence(size_t(SR * 3), 0.f);
    r.go(silence, {ms(500), ms(1777)});
    const int first = firstDifference(r.out[0], silence, 0);
    CHECK(first >= ms(500) && first < ms(502), "answered at %d", first);
    CHECK(r.live.take().id == 1, "nothing new was caught");
    CHECK(energy(r.out[0], ms(1777), ms(1800)) > 0, "and again");
  }
  {
    // what the track does
    const Buffer tone = [] {
      Buffer b(size_t(SR * 5));
      for (size_t i = 0; i < b.size(); i++) b[i] = float(0.2 * std::sin(double(i) * 0.05));
      return b;
    }();
    Run r;
    r.s.find = Find::now;
    r.s.params.original = Original::cut;
    r.s.params.mix = 0;  // hear the track alone
    r.go(tone, {ms(1000)});
    CHECK(energy(r.out[0], ms(1100), ms(2400)) < 1e-6, "stops: %g", energy(r.out[0], ms(1100), ms(2400)));
    CHECK(energy(r.out[0], ms(3000), ms(4000)) > 100, "and comes back");
    float jump = 0;
    for (size_t i = 1; i < tone.size(); i++) jump = std::max(jump, std::abs(r.out[0][i] - r.out[0][i - 1]));
    CHECK(jump < 0.02, "without a click: %g", jump);
    Run w;
    w.s.params.mix = 100;
    w.go(tone, {});
    CHECK(energy(w.out[0], ms(100), ms(4000)) == 0, "repeats only");
  }
  {
    // a cascade with TAILS on CUT ends the one before it
    Run a, b;
    a.s.params.repeats = b.s.params.repeats = 32;
    b.s.params.tails = Tails::cut;
    a.s.overlap = true;
    Buffer once = song;
    b.go(once, {word, ms(3600)});
    a.go(once, {word, ms(3600)});
    CHECK(energy(a.out[0], ms(4000), ms(6500)) > 1.3 * energy(b.out[0], ms(4000), ms(6500)), "%g and %g", energy(a.out[0], ms(4000), ms(6500)), energy(b.out[0], ms(4000), ms(6500)));
  }
  {
    // PLAY in the plugin's window, over a silent track
    Run r;
    auto audio = std::make_shared<Audio>();
    audio->sampleRate = SR;
    audio->channels = {demo};
    r.live.setTake(audio, {ms(2600), ms(2900)}, "demo");
    r.live.ask(7);
    while (r.live.work([&] { return r.s; }, true)) {
    }
    const auto p = r.live.picture();
    CHECK(p && p->serial == 7, "asked and answered");
    r.live.play(std::shared_ptr<const Program>(p->cascade, &p->cascade->program), p->audio, 0, {});
    r.go(Buffer(size_t(SR * 3), 0.f), {});
    CHECK(energy(r.out[0], ms(2000), ms(3000)) > 10 && r.live.playing, "it plays");
    // a new sample rate keeps the take
    r.live.prepare(96000, 2);
    CHECK(std::abs(r.live.take().selection.start - 2 * ms(2600)) < 3 && r.live.take().audio->frames() == 2 * int(demo.size()), "resampled");
  }
  {
    // a host that changes its buffer size must not wait for a renderer that is never done
    Live live;
    live.prepare(SR, 1);
    live.setTake(std::make_shared<Audio>(Audio{SR, {demo}}), {ms(1000), ms(2800)}, "Demo");
    std::atomic<bool> done{false};
    std::atomic<int> steps{0};
    std::thread worker([&] {
      // no light work: long, and every one at another pitch
      LiveSettings s;
      s.params.method = Method::chord;
      s.params.repeats = 32;
      while (!done) {
        s.params.formant = steps % 90;
        if (live.work([&] { return s; }, true)) steps++;
        else std::this_thread::sleep_for(std::chrono::milliseconds(1));
      }
    });
    while (steps < 3) std::this_thread::sleep_for(std::chrono::milliseconds(1));
    double longest = 0;
    for (int i = 0; i < 5; i++) {
      const auto from = std::chrono::steady_clock::now();
      live.prepare(SR, 1);
      longest = std::max(longest, std::chrono::duration<double>(std::chrono::steady_clock::now() - from).count());
      const int before = steps;
      while (steps == before) std::this_thread::sleep_for(std::chrono::milliseconds(1));
    }
    done = true;
    worker.join();
    // one step at most (the sanitizers make that ten times as long)
    CHECK(longest < 10, "prepare waited %.2f s", longest);
  }
  // by itself: the ones above are measured against the clock
  loops();
  apart.join();
  std::printf(failures ? "%d failed\n" : "live engine: all good\n", failures.load());
  return failures ? 1 : 0;
}
