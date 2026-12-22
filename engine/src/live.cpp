#include "live.h"

#include <algorithm>

#include "endings.h"

namespace echolalia {

/** what is remembered, and what a catch keeps to look at and to change your mind in */
static constexpr double kMemory = 12;
static constexpr double kTake = 6;
/** how far back to look for the last word: far enough for a late finger */
static constexpr double kListen = 3;
/** the earliest that the first repetition of a new catch can come: time to render it */
static constexpr double kLead = 0.005;
static constexpr double kSlew = 0.003;

static bool operator==(const Params& a, const Params& b) {
  for (int i = 0; i < kParamCount; i++)
    if (a.get(i) != b.get(i)) return false;
  return a.pattern != Pattern::custom || std::equal(a.custom, a.custom + kMaxRepeats, b.custom);
}
static bool operator==(const Fragment& a, const Fragment& b) { return a.start == b.start && a.end == b.end; }
static float towards(float v, float to, float step) { return v < to ? std::min(to, v + step) : std::max(to, v - step); }

namespace {
struct Urgent {
  std::atomic<int>& n;
  explicit Urgent(std::atomic<int>& a) : n(a) { n++; }
  ~Urgent() { n--; }
};
}  // namespace

template <class T>
std::shared_ptr<T> Live::keep(std::shared_ptr<T> p) {
  const std::lock_guard<std::mutex> l(keepLock);
  kept.erase(std::remove_if(kept.begin(), kept.end(), [](const auto& k) { return k.use_count() == 1; }), kept.end());
  if (p) kept.push_back(p);
  return p;
}

void Live::prepare(double sampleRate, int ch) {
  const Urgent u(urgent);
  const std::lock_guard<std::mutex> w(working);
  size_t size = 1;
  while (size < kMemory * sampleRate) size <<= 1;
  for (Buffer& r : ring) r.assign(size, 0.f);
  mask = int64_t(size) - 1;
  channels = ch;
  now = 0;
  Trigger t;
  while (asks.pop(t)) {
  }
  Sounding s;
  while (starts.pop(s)) {
  }
  jobs.clear();
  quiet();
  player.setSource(nullptr);
  playerAudio = nullptr;
  if (sampleRate == rate) return;

  const double ratio = rate / sampleRate;
  rate = sampleRate;
  voices = nullptr;
  held = {};
  const std::lock_guard<std::mutex> l(state);
  latest = nullptr;
  if (!current.audio) return;
  auto audio = std::make_shared<Audio>();
  audio->sampleRate = sampleRate;
  const int n = int(roundHalfUp(current.audio->frames() / ratio));
  for (const Buffer& c : current.audio->channels) audio->channels.push_back(resample(c, 0, ratio, n));
  current.selection = clampFragment(current.selection.start / ratio, current.selection.end / ratio, n, sampleRate);
  current.audio = audio;
  current.id++;
}

// ------------------------------------------------------------------ audio thread

/**
 * When the first repetition comes. The rhythm of the word is kept: when its natural moment has
 * already passed, the first one that has not.
 */
int64_t Live::onset(const Trigger& t, int64_t natural, bool lead) const {
  const int64_t earliest = t.at + (lead ? int64_t(kLead * rate) : 0);
  if (t.s.beat && t.clock.playing) {
    const double beat = (60 / t.clock.bpm) * rate;
    const double grid = t.s.params.sync ? kDivisions[t.s.params.division] : 0.25;
    const double k = std::ceil((t.clock.ppq + double(earliest - t.at) / beat) / grid - 1e-6);
    return std::max(earliest, t.at + int64_t(roundHalfUp((k * grid - t.clock.ppq) * beat)));
  }
  if (natural >= earliest) return natural;
  const double gap = stepSeconds(t.s.params) * rate;
  return natural + int64_t(roundHalfUp(std::ceil(double(earliest - natural) / gap) * gap));
}

void Live::start(Sounding s) {
  Sounding* free = nullptr;
  const bool cut = s.cascade->params.tails == Tails::cut;
  for (Sounding& o : slots) {
    if (!o.cascade) free = &o;
    else if (cut) o.stopAt = std::min(o.stopAt, s.at);
  }
  if (free) *free = std::move(s);
}

void Live::trigger(const Trigger& t) {
  if (t.s.hold && !heldLock.test_and_set(std::memory_order_acquire)) {
    Held h = held;
    heldLock.clear(std::memory_order_release);
    // rendered beforehand: no waiting at all
    if (h.cascade && h.cascade->params == t.s.params) return start({std::move(h.cascade), onset(t, t.at, false), h.take});
  }
  asks.push(t);
}

void Live::quiet() {
  for (Sounding& s : slots) s = {};
  sounding = -1;
}

void Live::process(float* L, float* R, int n, const LiveSettings& s, const Clock& clock, const int* catches, int count, bool wait) {
  Command c;
  while (commands.pop(c)) {
    if (c.type == Command::play) {
      if (playerAudio != c.audio) player.setSource(c.audio);
      playerAudio = std::move(c.audio);
      player.play(std::move(c.program), c.from, c.range);
    } else if (c.type == Command::update) player.update(std::move(c.program), c.range);
    else if (c.type == Command::loop) player.setLoop(c.range);
    else player.stop();
  }
  float peak = 0;
  const double perFrame = clock.bpm / 60 / rate;
  for (int done = 0; done < n;) {
    const int m = std::min(kChunk, n - done);
    float* l = L + done;
    float* r = R + done;
    const int64_t at = now.load(std::memory_order_relaxed);
    for (int i = 0; i < m; i++) {
      ring[0][size_t((at + i) & mask)] = l[i];
      ring[1][size_t((at + i) & mask)] = r[i];
    }
    for (int k = 0; k < count; k++)
      if (catches[k] >= done && catches[k] < done + m) trigger({at + catches[k] - done, s, {clock.playing, clock.ppq + catches[k] * perFrame, clock.bpm}});
    // the ring holds everything up to here, for whoever catches
    now.store(at + m, std::memory_order_release);
    if (wait) {
      const Urgent u(urgent);
      const std::lock_guard<std::mutex> w(working);
      const auto same = [&s] { return s; };
      while (step(same, false)) {
      }
    }
    Sounding next;
    while (starts.pop(next)) start(std::move(next));
    mix(l, r, m, s);
    for (int i = 0; i < m; i++) peak = std::max({peak, std::abs(l[i]), std::abs(r[i])});
    done += m;
  }
  playing = player.playing();
  position = player.position();
  level = std::max(peak, level.load() * 0.9f);
}

void Live::mix(float* L, float* R, int n, const LiveSettings& s) {
  const int64_t from = now.load(std::memory_order_relaxed) - n;
  const float step = float(1 / (kSlew * rate));
  double dryTo, wetTo;
  mixGains(s.params.mix, dryTo, wetTo);
  float wl[kChunk] = {}, wr[kChunk] = {}, under[kChunk];
  std::fill(under, under + n, 1.f);
  bool any = false;
  int show = -1;
  int64_t newest = -1;

  for (Sounding& o : slots) {
    if (!o.cascade) continue;
    const Cascade& c = *o.cascade;
    const Program& p = c.program;
    const int ready = c.ready.load(std::memory_order_acquire);
    const int64_t size = int64_t(p.wet[0].size());
    const int64_t end = p.duck ? std::max(size, int64_t(p.duck->to) + p.duck->fade - p.wetAt) : size;
    for (int i = 0; i < n; i++) {
      const int64_t k = from + i - o.at;
      const bool stopped = from + i >= o.stopAt;
      const bool there = k >= 0 && k < ready;
      if (there) {
        // it fades in only when it arrives late or stops early: a repetition has an attack of its own
        o.gate = stopped ? towards(o.gate, 0, step) : k == 0 ? 1.f : towards(o.gate, 1, step);
        o.lastL = p.wet[0][size_t(k)] * o.gate;
        o.lastR = p.wet[1][size_t(k)] * o.gate;
      } else {
        o.gate = 0;
        o.lastL *= 0.95f;
        o.lastR *= 0.95f;
      }
      wl[i] += o.lastL;
      wr[i] += o.lastR;
      if (p.duck && !stopped) under[i] = std::min(under[i], float(duckGain(*p.duck, p.wetAt + k)));
    }
    const int64_t reached = from + n - o.at;
    if (reached > 0) any = true;
    if (reached >= 0 && reached < size && o.at > newest) {
      newest = o.at;
      show = p.wetAt + int(reached);
      soundingTake = o.take;
    }
    if (reached >= end || (from + n >= o.stopAt && o.gate == 0)) o = {};
  }
  sounding = show;

  float pl[kChunk], pr[kChunk];
  const bool more = player.process(pl, pr, n);
  const float monitorTo = monitor.load();
  for (int i = 0; i < n; i++) {
    dry = towards(dry, float(dryTo), step);
    wet = towards(wet, float(wetTo), step);
    duck = towards(duck, under[i], step);
    // the track is only ever limited while a cascade is added to it
    limit = towards(limit, any ? 1.f : 0.f, step);
    const float l = L[i] * dry * duck + wl[i] * wet;
    const float r = R[i] * dry * duck + wr[i] * wet;
    L[i] = l + (float(softLimit(l)) - l) * limit;
    R[i] = r + (float(softLimit(r)) - r) * limit;
    if (more) {
      monitorNow = towards(monitorNow, monitorTo, step);
      L[i] += pl[i] * monitorNow;
      R[i] += pr[i] * monitorNow;
    }
  }
}

// ------------------------------------------------------------------ background

/** The last seconds before the trigger become the take. */
bool Live::capture(const Trigger& t) {
  const int n = int(std::min(int64_t(kTake * rate), t.at));
  if (n < int(kMinFragmentSeconds * rate) + 1) return false;
  auto audio = std::make_shared<Audio>();
  audio->sampleRate = rate;
  for (int c = 0; c < channels; c++) {
    Buffer b(size_t(n), 0.f);
    for (int i = 0; i < n; i++) b[size_t(i)] = ring[c][size_t((t.at - n + i) & mask)];
    audio->channels.push_back(std::move(b));
  }
  const int longest = int(roundHalfUp((t.s.longest / 1000) * rate));
  Fragment f{n - longest, n};
  if (t.s.word) {
    const int heard = std::min(n, int(kListen * rate));
    const float* from[2] = {audio->channels[0].data() + n - heard, audio->channels.back().data() + n - heard};
    EndingFinder finder(rate, channels);
    finder.feed(from, heard);
    const std::vector<Fragment> found = finder.finish();
    if (!found.empty()) {
      f.end = n - heard + found.back().end;
      f.start = std::max(n - heard + found.back().start, f.end - longest);
    }
  }
  f = clampFragment(std::max(0, f.start), f.end, n, rate);
  const std::lock_guard<std::mutex> l(state);
  current = {std::move(audio), f, "Caught", current.id + 1};
  return true;
}

void Live::needVoices() {
  const Take t = take();
  if (!t.audio) {
    voices = nullptr;
    return;
  }
  if (voices && voicesTake == t.id && voices->fragment == t.selection) return;
  const Channels& c = t.audio->channels;
  const float* source[2] = {c[0].data(), c.back().data()};
  voices = std::make_shared<FragmentVoices>(source, int(c.size()), t.audio->frames(), 0, rate, t.selection);
  voicesTake = t.id;
}

void Live::begin(const Trigger& t) {
  if (!t.s.hold && !capture(t)) return;
  needVoices();
  if (!voices) return;
  const int frames = take().audio->frames();
  auto cascade = keep(std::make_shared<Cascade>(voices, frames, t.s.params));
  const int64_t natural = t.s.hold ? t.at : t.at - frames + cascade->plan.wetStart;
  const int64_t at = onset(t, natural, !t.s.hold);
  // before it is rendered: the track can duck already, and each repetition plays as soon as it is ready
  if (starts.push({cascade, at, voicesTake})) jobs.push_back({std::move(cascade), at, voicesTake});
}

void Live::publish(Picture p) {
  Held next{p.cascade, p.take};
  while (heldLock.test_and_set(std::memory_order_acquire)) {
  }
  std::swap(held, next);
  heldLock.clear(std::memory_order_release);
  auto made = std::make_shared<const Picture>(std::move(p));
  const std::lock_guard<std::mutex> l(state);
  latest = std::move(made);
}

void Live::finish(const Job& j, bool watched) {
  const Take t = take();
  // overtaken by another catch or another selection
  if (!j.whole || j.take != t.id || !(j.cascade->plan.fragment == t.selection) || !voices) return;
  const auto before = picture();
  publish({j.cascade, t.audio, watched ? outlines(*voices, j.cascade->plan, j.cascade->params) : std::vector<float>(), t.id, before ? before->serial : 0});
}

bool Live::work(const std::function<LiveSettings()>& settings, bool watched) {
  if (urgent.load()) return false;
  const std::lock_guard<std::mutex> w(working);
  return step(settings, watched);
}

bool Live::step(const std::function<LiveSettings()>& settings, bool watched) {
  Trigger t;
  if (asks.pop(t)) {
    begin(t);
    return true;
  }
  if (!jobs.empty()) {
    const auto due = [](const Job& j) { return j.at == INT64_MAX ? j.at : j.at + j.cascade->nextStart() - j.cascade->plan.wetStart; };
    const auto j = std::min_element(jobs.begin(), jobs.end(), [&](const Job& a, const Job& b) { return due(a) < due(b); });
    // half of it is over already: better to be in time with the next
    const Repetition& r = j->cascade->plan.reps[j->cascade->nextIndex()];
    const bool late = j->at != INT64_MAX && due(*j) + r.length / 2 < now.load(std::memory_order_acquire);
    j->cascade->step(late);
    if (late) j->whole = false;
    if (j->cascade->finished()) {
      const Job done = *j;
      jobs.erase(j);
      finish(done, watched);
    }
    return true;
  }
  // nothing urgent: is the picture still true? (the serial first, so that it never claims too much)
  const int serial = serialWanted.load();
  const LiveSettings s = settings();
  if (!watched && !s.hold) return false;
  const Take own = take();
  if (!own.audio) return false;
  const auto p = picture();
  if (p && p->take == own.id && p->cascade->plan.fragment == own.selection && p->cascade->params == s.params) {
    if (p->serial == serial && (!watched || !p->shapes.empty())) return false;
    Picture again = *p;
    again.serial = serial;
    if (watched && again.shapes.empty()) {
      needVoices();
      again.shapes = outlines(*voices, again.cascade->plan, again.cascade->params);
    }
    publish(std::move(again));
    return false;
  }
  needVoices();
  auto cascade = keep(std::make_shared<Cascade>(voices, own.audio->frames(), s.params));
  jobs.push_back({std::move(cascade), INT64_MAX, voicesTake});
  return true;
}

// ------------------------------------------------------------------ interface

Take Live::take() const {
  const std::lock_guard<std::mutex> l(state);
  return current;
}

void Live::select(Fragment f, int id) {
  const std::lock_guard<std::mutex> l(state);
  if (!current.audio || (id && id != current.id)) return;
  current.selection = clampFragment(f.start, f.end, current.audio->frames(), rate);
}

void Live::setTake(std::shared_ptr<const Audio> audio, Fragment f, std::string name) {
  if (!audio || audio->frames() < 1) return;
  if (audio->sampleRate != rate) {
    const double ratio = audio->sampleRate / rate;
    auto a = std::make_shared<Audio>();
    a->sampleRate = rate;
    for (const Buffer& c : audio->channels) a->channels.push_back(resample(c, 0, ratio, int(roundHalfUp(audio->frames() / ratio))));
    f = {int(roundHalfUp(f.start / ratio)), int(roundHalfUp(f.end / ratio))};
    audio = a;
  }
  const std::lock_guard<std::mutex> l(state);
  f = clampFragment(f.start, f.end, audio->frames(), rate);
  current = {std::move(audio), f, std::move(name), current.id + 1};
}

std::shared_ptr<const Picture> Live::picture() const {
  const std::lock_guard<std::mutex> l(state);
  return latest;
}

void Live::play(std::shared_ptr<const Program> program, std::shared_ptr<const Audio> audio, int from, Loop loop) { commands.push({Command::play, keep(std::move(program)), keep(std::move(audio)), from, loop}); }
void Live::update(std::shared_ptr<const Program> program, Loop loop) { commands.push({Command::update, keep(std::move(program)), nullptr, 0, loop}); }
void Live::setLoop(Loop loop) { commands.push({Command::loop, nullptr, nullptr, 0, loop}); }
void Live::stop() { commands.push({Command::stop, nullptr, nullptr, 0, {}}); }

}  // namespace echolalia
