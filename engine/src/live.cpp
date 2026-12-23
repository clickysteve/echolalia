#include "live.h"

#include <algorithm>

#include "endings.h"

namespace echolalia {

/** what is remembered, and what a catch keeps to look at and to change your mind in */
static constexpr double kMemory = 20;
static constexpr double kTake = 6;
/** BARS keeps all of the loop, up to this */
static constexpr double kLongestLoop = 18;
/** a hit this close to the end of the loop is more likely the next one, played early */
static constexpr double kTooClose = 0.05;
/** how far back to look for the last word: far enough for a late finger */
static constexpr double kListen = 3;
/** the earliest that the first repetition of a new catch can come: time to render it */
static constexpr double kLead = 0.005;
static constexpr double kSlew = 0.003;
/** how fast a cascade gets out of the way */
static constexpr double kLetGo = 0.03;
/** BARS: known beforehand, so it is caught this much early and is in time however busy the computer is */
static constexpr double kAhead = 0.03;
/** HITS: this much time to get the first repetition ready. A hit that would take longer is cut short. */
static constexpr double kReady = 0.02;
/** the song's notes are counted in pieces this long */
static constexpr double kPiece = 2;
/** quieter than this is nothing (-60 dB) */
static constexpr float kNothing = 0.001f;

static bool operator==(const Params& a, const Params& b) {
  for (int i = 0; i < kValueCount; i++)
    if (a.get(i) != b.get(i)) return false;
  return true;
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
  overheard = 0;
  trackSteps = sideSteps = HopLevels(sampleRate);
  trackPhrase.prepare(sampleRate);
  sidePhrase.prepare(sampleRate);
  hits.prepare(sampleRate);
  hit = {};
  hitAt = INT64_MIN / 2;
  returnedAt = INT64_MIN;
  rolling = false;
  lineAt = INT64_MIN / 2;
  chosenAt = INT64_MIN;
  rest = {};
  previous = {};
  turn = 0;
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
  current.whole = true;
  current.id = ++made;
}

// ------------------------------------------------------------------ audio thread

/**
 * When the first repetition comes. The rhythm of the word is kept: when its natural moment has
 * already passed, the first one that has not.
 */
int64_t Live::onset(const Trigger& t, int64_t natural, bool lead) const {
  const int64_t earliest = t.at + (lead ? int64_t(kLead * rate) : 0);
  if (t.natural >= 0) natural = t.natural;
  if (t.exact) return std::max(natural, earliest);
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

/** When it sounds, and for how long. */
Live::Sounding Live::arrange(const Trigger& t, std::shared_ptr<const Cascade> c, int64_t natural, bool lead, int take) const {
  Sounding s;
  s.at = onset(t, natural, lead);
  s.take = take;
  s.cause = t.cause;
  s.lasts = t.s.lasts;
  s.overlap = t.s.overlap;
  s.sharp = c->params.tails == Tails::cut;
  s.cascade = std::move(c);
  if (s.lasts != Lasts::fill) return s;
  // in quarter notes, and it ends on the grid of the song if there is one
  const double beat = (60 / t.clock.bpm) * rate;
  const double length = kBars[t.s.fill] * t.clock.bar;
  double last = length;
  if (t.clock.playing) {
    const double unit = std::min(length, t.clock.bar);
    const double from = t.clock.ppq + double(s.at - t.at) / beat - t.clock.barAt;
    last = roundHalfUp((from + length) / unit) * unit - from;
  }
  s.stopAt = s.at + int64_t(roundHalfUp(last * beat));
  return s;
}

void Live::start(Sounding s) {
  // the singer was back before it was ready
  if (s.lasts == Lasts::untilSung && s.cause < returnedAt) return;
  Sounding* free = nullptr;
  for (Sounding& o : slots) {
    if (!o.cascade) free = &o;
    else if ((s.sharp || !s.overlap) && s.at < o.stopAt) {
      o.stopAt = s.at;
      o.sharp = s.sharp;
    }
  }
  if (free) *free = std::move(s);
}

void Live::returned(int64_t at) {
  returnedAt = at;
  for (Sounding& o : slots)
    if (o.cascade && o.lasts == Lasts::untilSung && o.cause < at) o.stopAt = std::min(o.stopAt, at);
}

// ------------------------------------------------------------------ listening

/** Is it this one's turn, and what do the dice say? `back`: how many frames ago it happened. */
bool Live::chosen(const LiveSettings& s, const Clock& clock, int64_t back) {
  if (++turn % std::max(1, s.every)) return false;
  if (s.chance >= 100) return true;
  // the dice belong to the place in the song: to the nearest sixteenth, as nobody is late by the same amount twice
  const double ppq = clock.ppq - double(back) * clock.bpm / 60 / rate;
  return 100 * diceAt(clock.playing ? int64_t(roundHalfUp(ppq * 4)) : turn) < s.chance;
}

/** `clock` is that of frame `at`. */
void Live::listen(const float* l, const float* r, const float* side, int n, int64_t at, const LiveSettings& s, const Clock& clock) {
  const double perFrame = clock.bpm / 60 / rate;
  if (clock.playing && (!rolling || std::abs(clock.ppq - nextPpq) > 0.05)) {
    // from the start, or somewhere else in the song
    turn = 0;
    lastBar = -1e18;
  }
  rolling = clock.playing;
  nextPpq = clock.ppq + n * perFrame;

  const bool own = s.listen;
  const bool struck = own && s.when == When::hits;
  const int64_t gap = int64_t(s.gap / 1000 * rate);
  const auto then = [&](int64_t t) {
    Clock c = clock;
    c.ppq += double(t - at) * perFrame;
    return c;
  };
  for (int i = 0; i < n; i++) {
    const float v = 0.5f * (l[i] + r[i]);
    const int64_t end = at + i + 1;
    const bool step = trackSteps.feed(v);
    PhraseEar::Event event = PhraseEar::nothing;
    const PhraseEar* ear = &trackPhrase;
    if (step) event = trackPhrase.hear(trackSteps.full, end, s.sens, gap);
    // the track's own silences and beginnings count, unless its phrases are not what it waits for
    if (event == PhraseEar::began && !(struck && !s.side) && !(own && s.when == When::phrases && s.side)) returned(trackPhrase.beganAt);
    const float w = side ? side[i] : 0.f;
    const bool sideStep = s.side && sideSteps.feed(w);
    if (s.side) {
      event = sideStep ? sidePhrase.hear(sideSteps.full, end, s.sens, gap) : PhraseEar::nothing;
      ear = &sidePhrase;
      if (event == PhraseEar::began && own && s.when == When::phrases) returned(sidePhrase.beganAt);
    }
    if (own && s.when == When::phrases && event == PhraseEar::ended) {
      const Clock c = then(end);
      if (chosen(s, c, end - ear->lastOn)) {
        Trigger t{end, s, c};
        t.own = true;
        t.cause = end;
        if (!s.side) {
          t.end = ear->lastOn;
          t.since = ear->beganAt;
        }
        trigger(t);
      }
    }
    if (!struck) continue;
    hits.feed(s.side ? w : v);
    const HopLevels& steps = s.side ? sideSteps : trackSteps;
    if (s.side ? sideStep : step) {
      if (hits.hear(steps.full, steps.top, end, s.sens)) {
        // the one before is cut short by this one
        if (hit.there && hit.known) onHit(hit.start, end, s, then(end));
        hit = {true, false, hits.start};
      }
      if (hit.there && !hit.known && (s.which == Which::any || end >= hits.knowsAt())) {
        hit.known = true;
        if (s.which != Which::any && int(hits.kind()) != int(s.which) - 1) hit = {};
        else {
          hitAt = end;
          if (!s.side) returned(hit.start);
          if (!chosen(s, then(end), end - hit.start)) hit = {};
          // nothing to wait for when the hit itself is not what is repeated
          else if (s.side || s.hold) onHit(hit.start, end, s, then(end));
        }
      }
    }
    if (hit.there && hit.known) {
      // long enough, or as long as there is before its first repetition
      double length = s.longest / 1000 * rate;
      if (s.params.anchor == Anchor::start && !s.beat) length = std::min(length, std::max(0.04 * rate, (firstGap(s.params) - kReady) * rate));
      if (end >= hit.start + int64_t(length)) onHit(hit.start, end, s, then(end));
    }
  }
  if (own && s.when == When::bars) onBars(n, at, s, clock);
  if (!own) hears = false;
  else if (s.when == When::phrases) hears = (s.side ? sidePhrase : trackPhrase).on;
  else hears = at + n - hitAt < int64_t(0.1 * rate);
}

/** A drum hit, long enough to be caught. */
void Live::onHit(int64_t start, int64_t moment, const LiveSettings& s, const Clock& clock) {
  const bool next = hits.start > start;
  hit = {};
  Trigger t{moment, s, clock};
  t.own = true;
  t.cause = start;
  // one step after the hit, whatever is repeated
  t.natural = start + int64_t(roundHalfUp(firstGap(s.params) * rate));
  if (!s.side) {
    t.from = start;
    t.to = std::min({moment, start + int64_t(s.longest / 1000 * rate), next ? hits.start - 1 : moment});
    if (s.params.anchor == Anchor::end) t.natural = -1;
  }
  trigger(t);
}

/** The bar lines, or whichever beat it is, that fall in these frames. */
void Live::onBars(int n, int64_t at, const LiveSettings& s, const Clock& clock) {
  if (!clock.playing || clock.bar <= 0) return;
  const double beat = (60 / clock.bpm) * rate;
  const double period = kBars[s.bars] * clock.bar;
  if (s.hold && !heldLock.test_and_set(std::memory_order_acquire)) {
    heldAt = held.at;
    heldLead = held.lead;
    heldLock.clear(std::memory_order_release);
  }
  // a sound that is kept comes back where it was in the bar, unless it is wanted on the line
  const bool own = s.hold && !s.beat && heldAt;
  // long periods start where the song does
  const double bars = std::max(1.0, kBars[s.bars]);
  const double number = roundHalfUp(clock.barAt / clock.bar);
  const double line = clock.barAt - (number - std::floor(number / bars) * bars) * clock.bar + std::fmod((s.on - 1) * clock.beat, std::max(period, clock.beat));
  const double base = own ? *heldAt : line;
  const double grid = base + std::ceil((clock.ppq - base) / period - 1e-6) * period;
  const int64_t frame = at + int64_t(roundHalfUp((grid - clock.ppq) * beat));
  const int64_t early = std::max(at, frame - int64_t(kAhead * rate) - (own ? heldLead : 0));
  if (early >= at + n || grid <= lastBar + 1e-6) return;
  lastBar = grid;
  // the host went back to the start of its own loop: the line at its end was this very one
  if (std::abs(double(frame - lineAt)) < std::min(0.1 * rate, 0.4 * period * beat)) return;
  lineAt = frame;
  hitAt = early;
  if (s.chance < 100 && 100 * diceAt(int64_t(roundHalfUp(grid * 4))) >= s.chance) return;
  Clock c = clock;
  c.ppq += double(early - at) / beat;
  Trigger t{early, s, c};
  t.own = true;
  t.cause = early;
  t.natural = frame;
  t.exact = true;
  t.loopFrom = frame - int64_t(roundHalfUp(period * beat));
  t.loopTo = frame;
  t.since = t.loopFrom;
  // the track goes on all the time: it is the next one that takes over
  if (t.s.lasts == Lasts::untilSung) t.s.lasts = Lasts::asSet;
  trigger(t);
}

void Live::trigger(const Trigger& t) {
  if (t.s.hold && !heldLock.test_and_set(std::memory_order_acquire)) {
    Held h = held;
    heldLock.clear(std::memory_order_release);
    // rendered beforehand: no waiting at all
    if (h.cascade && h.cascade->params == t.s.params) return start(arrange(t, std::move(h.cascade), t.at, false, h.take));
  }
  asks.push(t);
}

void Live::quiet() {
  for (Sounding& s : slots) s = {};
  sounding = -1;
  hears = false;
}

void Live::process(float* L, float* R, int n, const LiveSettings& s, const Clock& clock, const int* catches, int count, bool wait, const float* side) {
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
      if (catches[k] >= done && catches[k] < done + m) {
        Trigger t{at + catches[k] - done, s, clock};
        t.clock.ppq += catches[k] * perFrame;
        t.cause = t.at;
        trigger(t);
      }
    Clock here = clock;
    here.ppq += done * perFrame;
    listen(l, r, side ? side + done : nullptr, m, at, s, here);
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
  const float letGo = float(1 / (kLetGo * rate));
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
        o.gate = stopped ? towards(o.gate, 0, o.sharp ? step : letGo) : k == 0 ? 1.f : towards(o.gate, 1, step);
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
    // FILL: round again
    if (o.lasts == Lasts::fill && !o.followed && reached > 0) {
      o.followed = true;
      if (o.at + c.round < o.stopAt)
        for (Sounding& f : slots) {
          if (f.cascade) continue;
          f = o;
          f.at = o.at + c.round;
          f.followed = false;
          f.gate = f.lastL = f.lastR = 0;
          break;
        }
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

/** The track from `from` to `to`, silent from `upTo` on. */
std::shared_ptr<Audio> Live::remembered(int64_t from, int64_t to, int64_t upTo) const {
  auto audio = std::make_shared<Audio>();
  audio->sampleRate = rate;
  for (int c = 0; c < channels; c++) {
    Buffer b(size_t(to - from), 0.f);
    for (int64_t i = from; i < std::min(to, upTo); i++) b[size_t(i - from)] = ring[c][size_t(i & mask)];
    audio->channels.push_back(std::move(b));
  }
  return audio;
}

/** The last seconds before the trigger, or the whole loop, become the take. */
bool Live::capture(const Trigger& t) {
  // somebody has chosen something else since
  if (t.own && t.at <= chosenAt.load()) return false;
  const bool loop = t.loopFrom >= 0 || t.loopTo >= 0;
  const int64_t from = std::max<int64_t>(0, loop ? std::max(t.loopFrom, t.loopTo - int64_t(kLongestLoop * rate)) : t.at - int64_t(kTake * rate));
  const int n = int(t.at - from);
  if (n < int(kMinFragmentSeconds * rate) + 1) return false;
  const std::shared_ptr<Audio> audio = remembered(from, loop ? std::max(t.at, t.loopTo) : t.at, t.at);
  const int longest = int(roundHalfUp((t.s.longest / 1000) * rate));
  // frame of the take from which on it is new enough
  const int64_t since = t.since == INT64_MIN ? INT64_MIN : t.since - from;
  Fragment f{n - longest, n};
  bool found = false;
  const int heard = std::min(n, int(kListen * rate));
  const float* tail[2] = {audio->channels[0].data() + n - heard, audio->channels.back().data() + n - heard};
  const auto word = [&] {
    EndingFinder finder(rate, channels);
    finder.feed(tail, heard);
    const std::vector<Fragment> all = finder.finish();
    if (all.empty() || n - heard + all.back().end <= since) return false;
    f.end = n - heard + all.back().end;
    f.start = std::max(n - heard + all.back().start, f.end - longest);
    return true;
  };
  const auto drum = [&] {
    const std::vector<echolalia::Hit> all = findHits(tail, channels, heard, rate);
    for (auto h = all.rbegin(); h != all.rend(); ++h) {
      if (n - heard + h->f.end <= since) return false;
      if (loop && t.s.find == Find::hit && t.s.which != Which::any && int(h->drum) != int(t.s.which) - 1) continue;
      if (loop && h->f.start > heard - int(kTooClose * rate)) continue;
      f.start = n - heard + h->f.start;
      f.end = std::min(n - heard + h->f.end, f.start + longest);
      return true;
    }
    return false;
  };
  if (t.from >= 0) {
    f = {int(std::max<int64_t>(0, t.from - from)), int(t.to - from)};
    found = f.length() > 0;
  } else if (t.s.find == Find::word) {
    found = word();
    // a loop can be of anything: a hit after the last thing that could be a word is the last sound in it
    if (loop) {
      const Fragment sung = f;
      const bool any = found;
      found = drum();
      if (any && (!found || f.start < sung.end)) {
        f = sung;
        found = true;
      }
    }
  } else if (t.s.find == Find::hit) {
    found = drum();
  } else {
    if (t.end >= 0) {
      f.end = int(t.end - from);
      f.start = f.end - longest;
    }
    for (int i = std::max(0, f.start); i < f.end && !found; i++) found = std::abs(audio->channels[0][size_t(i)]) > kNothing || std::abs(audio->channels.back()[size_t(i)]) > kNothing;
  }
  if (t.own && !found) return false;
  f = clampFragment(std::max(0, f.start), f.end, audio->frames(), rate);
  std::optional<Place> place;
  if (t.clock.playing) place = Place{t.clock.ppq - n * t.clock.bpm / 60 / rate, t.clock.bpm, t.clock.barAt, t.clock.bar, t.clock.beat};
  const bool whole = audio->frames() <= n;
  const std::lock_guard<std::mutex> l(state);
  const auto counted = [](const NoteCount& c) { return *std::max_element(c.notes.begin(), c.notes.end()) > 0; };
  previous = std::move(current);
  current = {audio, f, "Caught", ++made, keyOf(notes[counted(notes[0]) ? 0 : 1].notes), true, place, whole};
  rest = whole ? Rest() : Rest{current.id, from, from + audio->frames()};
  return true;
}

/** The end of the loop, which had not been played yet when it was caught. */
bool Live::complete() {
  Rest r;
  {
    const std::lock_guard<std::mutex> l(state);
    r = rest;
  }
  const int64_t upTo = now.load(std::memory_order_acquire);
  if (!r.take || upTo < r.to) return false;
  // unless that is so long ago that it has been written over
  std::shared_ptr<Audio> audio = upTo - r.from < mask ? remembered(r.from, r.to, r.to) : nullptr;
  const std::lock_guard<std::mutex> l(state);
  for (Take* t : {&current, &previous})
    if (t->id == r.take) {
      if (audio) t->audio = audio;
      t->whole = true;
    }
  if (rest.take == r.take) rest = {};
  return true;
}

/** Counts the notes of the next few seconds of the song, to know its key. */
bool Live::overhear() {
  const int64_t size = int64_t(kPiece * rate);
  const int64_t upTo = now.load(std::memory_order_acquire);
  if (upTo - overheard < size) return false;
  // too far behind: what is left of the memory may be written over meanwhile
  if (upTo - overheard > mask / 2) overheard = (upTo / size - 1) * size;
  Channels piece;
  float most = 0;
  for (int c = 0; c < channels; c++) {
    Buffer b(size_t(size), 0.f);
    for (int64_t i = 0; i < size; i++) most = std::max(most, std::abs(b[size_t(i)] = ring[c][size_t((overheard + i) & mask)]));
    piece.push_back(std::move(b));
  }
  overheard += size;
  if (most <= kNothing) return true;
  const float* from[2] = {piece[0].data(), piece.back().data()};
  const NoteCount count = countNotes(from, channels, int(size), rate);
  const std::lock_guard<std::mutex> l(state);
  for (size_t i = 0; i < 12; i++) notes[count.alone ? 0 : 1].notes[i] += count.notes[i];
  return true;
}

Live::Heard Live::heard() const {
  const std::lock_guard<std::mutex> l(state);
  return notes;
}
void Live::setHeard(const Heard& h) {
  const std::lock_guard<std::mutex> l(state);
  notes = h;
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
  if (voicesTake != t.id) voicesSong = t.songKnown ? t.song : findKey(source, int(c.size()), t.audio->frames(), rate);
  voicesTake = t.id;
}

void Live::begin(const Trigger& t) {
  if (!t.s.hold && !capture(t)) return;
  needVoices();
  if (!voices) return;
  const int frames = take().audio->frames();
  auto cascade = keep(std::make_shared<Cascade>(voices, frames, t.s.params, voicesSong));
  const int64_t natural = t.s.hold ? t.at : t.at - frames + cascade->plan.wetStart;
  Sounding s = arrange(t, cascade, natural, !t.s.hold, voicesTake);
  const int64_t at = s.at;
  // before it is rendered: the track can duck already, and each repetition plays as soon as it is ready
  if (starts.push(std::move(s))) jobs.push_back({std::move(cascade), at, voicesTake});
}

void Live::publish(Picture p) {
  Held next{p.cascade, p.take, std::nullopt, 0};
  const Plan& plan = p.cascade->plan;
  if (const Take t = take(); t.id == p.take && t.place) {
    // it was so far into the loop then, and the first repetition is so much later now
    const double perFrame = 1 / 60.0 / rate;
    next.at = t.place->ppq + plan.fragment.start * t.place->bpm * perFrame + (plan.wetStart - plan.fragment.start) * p.cascade->params.bpm * perFrame;
  }
  if (const auto& duck = p.cascade->program.duck) next.lead = std::max(0, plan.wetStart - int(duck->from));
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
  if (complete()) return true;
  if (overhear()) return true;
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
  auto cascade = keep(std::make_shared<Cascade>(voices, own.audio->frames(), s.params, voicesSong));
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
  Take& t = id && id == previous.id ? previous : current;
  if (!t.audio || (id && id != t.id)) return;
  f = clampFragment(f.start, f.end, t.audio->frames(), rate);
  if (f == t.selection) return;
  t.selection = f;
  chosenAt = now.load();
  // chosen in the one before, just as the next one came: it is the choice that counts
  if (&t == &previous) std::swap(previous, current);
}

void Live::setTake(std::shared_ptr<const Audio> audio, Fragment f, std::string name, std::optional<std::optional<Key>> song, std::optional<Place> place) {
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
  current = {std::move(audio), f, std::move(name), ++made, song.value_or(std::nullopt), song.has_value(), place, true};
  previous = {};
  rest = {};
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
