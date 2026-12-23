/** The live side of the engine: what is caught, when it comes back, and what the track does. */
#include <algorithm>
#include <chrono>
#include <cstdio>
#include <thread>

#include "engine.h"

using namespace echolalia;

static int failures = 0;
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

struct Run {
  Live live;
  LiveSettings s;
  double bpm = 120;
  bool rolling = true;
  Channels out;
  /** how many frames the host asks for at a time */
  int block = 480;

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
      for (const int c : catches)
        if (c >= at && c < at + n) here.push_back(c - at);
      live.process(out[0].data() + at, out[1].data() + at, n, s, {rolling, at / SR * bpm / 60, bpm}, here.data(), int(here.size()), wait);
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

int main() {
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
    Cascade c(voices, t.audio->frames(), r.s.params);
    c.render();
    double worst = 0;
    const int shift = t.selection.start + beats * gap;
    for (size_t i = 0; i < c.program.wet[0].size() && shift + i < song.size(); i++) worst = std::max(worst, std::abs(double(r.out[0][shift + i]) - softLimit(double(song[shift + i]) + c.program.wet[0][i])));
    CHECK(worst < 1e-5, "differs by %g", worst);

    // in real time, on two threads, the same samples
    for (const int block : {64, 480}) {
      Run live;
      live.block = block;
      Buffer part(song.begin(), song.begin() + ms(4600));
      live.go(part, {word}, false);
      const int late = firstDifference(live.out[0], r.out[0], 0);
      CHECK(late < 0 || late >= int(part.size()), "real time differs from a bounce at %d", late);
      const auto p = live.live.picture();
      CHECK(p && p->take == 1 && p->shapes.size() == 7 * kShapeBins, "a picture for the interface");
    }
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
    r.s.word = false;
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
    r.s.word = false;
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
  std::printf(failures ? "%d failed\n" : "live engine: all good\n", failures);
  return failures ? 1 : 0;
}
