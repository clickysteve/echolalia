/**
 * ECHOLALIA on a running track (the plugin). It always remembers the last few seconds. "Catch"
 * takes the end of the word that was just sung, and its cascade follows in time, mixed with the
 * track as it goes on. A finger can say when, or it finds the moment by itself (triggers.h).
 *
 * Three sides, each on its own thread:
 *   the audio thread      process(): never waits, never allocates
 *   a background thread   work(): catches and renders, the most urgent repetition first
 *   the interface         everything else
 */
#pragma once
#include <atomic>
#include <cstdint>
#include <functional>
#include <mutex>
#include <string>

#include "listen.h"
#include "player.h"
#include "triggers.h"

namespace echolalia {

/** One writer, one reader, no waiting. */
template <class T, unsigned N>
class Queue {
 public:
  bool push(T v) {
    const unsigned w = written.load(std::memory_order_relaxed);
    if (w - taken.load(std::memory_order_acquire) == N) return false;
    slots[w % N] = std::move(v);
    written.store(w + 1, std::memory_order_release);
    return true;
  }
  bool pop(T& v) {
    const unsigned r = taken.load(std::memory_order_relaxed);
    if (r == written.load(std::memory_order_acquire)) return false;
    v = std::move(slots[r % N]);
    slots[r % N] = T();
    taken.store(r + 1, std::memory_order_release);
    return true;
  }
  bool empty() const { return taken.load(std::memory_order_acquire) == written.load(std::memory_order_acquire); }

 private:
  T slots[N];
  std::atomic<unsigned> written{0}, taken{0};
};

struct LiveSettings {
  Params params;
  /** say the same fragment every time, instead of catching a new one */
  bool hold = false;
  /** the held end of the last word, the last drum hit, or whatever came just before */
  Find find = Find::word;
  /** ms: the longest fragment to catch */
  double longest = 240;
  /** the first repetition waits for the host's grid */
  bool beat = false;

  /** catch by itself, `when` says */
  bool listen = false;
  When when = When::phrases;
  /** listen to the sidechain instead of the track */
  bool side = false;
  /** PHRASES: ms of quiet that end one */
  double gap = 200;
  /** 0..100: how quiet a sound still counts */
  double sens = 50;
  /** HITS: which ones */
  Which which = Which::any;
  /** PHRASES and HITS: only every so many */
  int every = 1;
  /** BARS: how often (index into kBars), and on which beat, from 1 */
  int bars = 2;
  int on = 1;
  /** %: how many of those moments it takes */
  double chance = 100;

  Lasts lasts = Lasts::asSet;
  /** FILL: for how long (index into kBars) */
  int fill = 2;
  /** a new cascade leaves the old one alone */
  bool overlap = false;
};

/** Where the host is at the start of a block. */
struct Clock {
  bool playing = false;
  /** quarter notes */
  double ppq = 0;
  double bpm = 120;
  /** where the current bar began, and how long bars and beats are, in quarter notes */
  double barAt = 0;
  double bar = 4;
  double beat = 1;
};

/** Where in the song a take is from. */
struct Place {
  /** quarter notes, of its first frame */
  double ppq = 0;
  double bpm = 120;
  double barAt = 0, bar = 4, beat = 1;
};

/** What has been caught (or restored, or the demo). */
struct Take {
  std::shared_ptr<const Audio> audio;
  Fragment selection;
  std::string name;
  /** changes with every new take */
  int id = 0;
  /** the key of the song it is from, once somebody has worked that out */
  std::optional<Key> song;
  bool songKnown = false;
  std::optional<Place> place;
  /** BARS catches a moment before the bar line: the very last of it follows */
  bool whole = true;
};

/** The cascade of the current take with the current settings: for the picture, for PLAY and for HOLD. */
struct Picture {
  std::shared_ptr<const Cascade> cascade;
  std::shared_ptr<const Audio> audio;
  /** empty when nobody is looking */
  std::vector<float> shapes;
  int take = 0;
  /** the last `ask` it answers */
  int serial = 0;
};

class Live {
 public:
  /** Before audio starts, and never while it runs. The take survives. */
  void prepare(double sampleRate, int channels);
  double sampleRate() const { return rate; }

  /** In place. `catches`: frames in this block at which to catch. `wait`: a bounce, so render at once. `side`: the sidechain, if any. */
  void process(float* L, float* R, int n, const LiveSettings& s, const Clock& clock, const int* catches, int count, bool wait, const float* side = nullptr);
  /** Silence everything that is sounding. Audio thread. */
  void quiet();

  /** For the background thread. One piece of work. True when there may be more. `settings` is asked for the newest. */
  bool work(const std::function<LiveSettings()>& settings, bool watched);
  bool wanted() const { return !asks.empty(); }

  // ---- the interface
  Take take() const;
  /** `id` guards against choosing in a take that has just been replaced; 0 for any. */
  void select(Fragment f, int id = 0);
  /** `song`: its key, if that is known already (even as "not sure"). */
  void setTake(std::shared_ptr<const Audio> audio, Fragment selection, std::string name, std::optional<std::optional<Key>> song = std::nullopt, std::optional<Place> place = std::nullopt);
  /** What has been heard of the song's notes: one voice by itself, then mixtures. Saved with the song. */
  using Heard = std::array<NoteCount, 2>;
  Heard heard() const;
  void setHeard(const Heard& h);
  /** Ask for a Picture; its `serial` says when it is the one. */
  void ask(int serial) { serialWanted.store(serial); }
  std::shared_ptr<const Picture> picture() const;

  void play(std::shared_ptr<const Program> program, std::shared_ptr<const Audio> audio, int from, Loop loop);
  void update(std::shared_ptr<const Program> program, Loop loop);
  void setLoop(Loop loop);
  void stop();
  std::atomic<float> monitor{0.8f};

  // ---- what to show
  std::atomic<bool> playing{false};
  std::atomic<int> position{0};
  /** output frame of the plan of the take that is sounding on the track, or -1, and which take */
  std::atomic<int> sounding{-1};
  std::atomic<int> soundingTake{0};
  std::atomic<float> level{0};
  /** it hears something: a phrase, or just now a hit, or a bar line */
  std::atomic<bool> hears{false};

 private:
  struct Trigger {
    int64_t at = 0;
    LiveSettings s;
    Clock clock;
    /** by itself: when there is nothing to catch, it lets it be */
    bool own = false;
    /** the moment that set it off (a hit is caught only when it is over) */
    int64_t cause = 0;
    /** exactly this much, if given */
    int64_t from = -1, to = -1;
    /** the phrase ended here, and what was caught must be no older than this */
    int64_t end = -1, since = INT64_MIN;
    /** when the first repetition should come, if not in the rhythm of what was caught; `exact`: then or at once */
    int64_t natural = -1;
    bool exact = false;
    /** BARS: the take is this much of the track, whatever is caught in it */
    int64_t loopFrom = -1, loopTo = -1;
  };
  struct Sounding {
    std::shared_ptr<const Cascade> cascade;
    /** when its first repetition starts */
    int64_t at = 0;
    int take = 0;
    int64_t stopAt = INT64_MAX;
    int64_t cause = 0;
    Lasts lasts = Lasts::asSet;
    bool overlap = false;
    /** FILL: the next round has been started */
    bool followed = false;
    /** stops in an instant, where TAILS are cut */
    bool sharp = false;
    float gate = 0, lastL = 0, lastR = 0;
  };
  struct Job {
    std::shared_ptr<Cascade> cascade;
    int64_t at;
    int take;
    bool whole = true;
  };
  struct Command {
    enum Type { none, play, update, loop, stop } type = none;
    std::shared_ptr<const Program> program;
    std::shared_ptr<const Audio> audio;
    int from = 0;
    Loop range;
  };
  struct Held {
    std::shared_ptr<const Cascade> cascade;
    int take = 0;
    /** where in the song its first repetition belongs, in quarter notes */
    std::optional<double> at;
    /** the track makes room this many frames before that */
    int lead = 0;
  };

  bool step(const std::function<LiveSettings()>& settings, bool watched);
  int64_t onset(const Trigger& t, int64_t natural, bool lead) const;
  Sounding arrange(const Trigger& t, std::shared_ptr<const Cascade> c, int64_t natural, bool lead, int take) const;
  void listen(const float* l, const float* r, const float* side, int n, int64_t at, const LiveSettings& s, const Clock& clock);
  void onBars(int n, int64_t at, const LiveSettings& s, const Clock& clock);
  void onHit(int64_t start, int64_t moment, const LiveSettings& s, const Clock& clock);
  bool chosen(const LiveSettings& s, const Clock& clock, int64_t back);
  void returned(int64_t at);
  bool overhear();
  void trigger(const Trigger& t);
  void start(Sounding s);
  void mix(float* L, float* R, int n, const LiveSettings& s);
  void begin(const Trigger& t);
  bool capture(const Trigger& t);
  bool complete();
  std::shared_ptr<Audio> remembered(int64_t from, int64_t to, int64_t upTo) const;
  void needVoices();
  void finish(const Job& j, bool watched);
  void publish(Picture p);
  template <class T>
  std::shared_ptr<T> keep(std::shared_ptr<T> p);

  static constexpr int kChunk = 256;
  static constexpr int kSlots = 16;

  double rate = 44100;
  int channels = 2;

  // the last few seconds
  Buffer ring[2];
  int64_t mask = 0;
  std::atomic<int64_t> now{0};

  Queue<Trigger, 32> asks;
  Queue<Sounding, 32> starts;
  Queue<Command, 32> commands;

  // audio thread
  Sounding slots[kSlots];
  ProgramPlayer player;
  std::shared_ptr<const Audio> playerAudio;
  HopLevels trackSteps, sideSteps;
  PhraseEar trackPhrase, sidePhrase;
  HitEar hits;
  struct Hit {
    bool there = false, known = false;
    int64_t start = 0;
  } hit;
  int64_t hitAt = INT64_MIN / 2;
  /** which phrase or hit this is, since the song started */
  int turn = 0;
  double nextPpq = 0, lastBar = -1e18;
  bool rolling = false;
  /** the last bar line that was dealt with */
  int64_t lineAt = INT64_MIN / 2;
  /** what is known of `held`, without its cascade */
  std::optional<double> heldAt;
  int heldLead = 0;
  /** the singer came back, or the next hit fell */
  int64_t returnedAt = INT64_MIN;
  float dry = 1, wet = 1, duck = 1, limit = 0, monitorNow = 0;

  // the audio thread only tries this one
  mutable std::atomic_flag heldLock = ATOMIC_FLAG_INIT;
  Held held;

  // background
  std::mutex working;
  /** somebody needs `working` now: the background thread would otherwise take it again at once, for ever */
  std::atomic<int> urgent{0};
  std::shared_ptr<FragmentVoices> voices;
  int voicesTake = 0;
  std::optional<Key> voicesSong;
  /** the song's key has been listened for up to here */
  int64_t overheard = 0;
  std::vector<Job> jobs;
  std::mutex keepLock;
  /** everything the audio thread may hold stays here until it has let go */
  std::vector<std::shared_ptr<const void>> kept;

  mutable std::mutex state;
  Take current;
  /** the one before: somebody may have been choosing in it just when the next one came */
  Take previous;
  int made = 0;
  /** BARS: what the end of the current take is still waiting for */
  struct Rest {
    int take = 0;
    int64_t from = 0, to = 0;
  } rest;
  /** when somebody last chose a fragment by hand */
  std::atomic<int64_t> chosenAt{INT64_MIN};
  Heard notes;
  std::shared_ptr<const Picture> latest;
  std::atomic<int> serialWanted{0};
};

}  // namespace echolalia
