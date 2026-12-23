/**
 * The engine as WebAssembly: plain functions over numbers and memory. src/engine/index.ts is the
 * only caller and the other half of every layout here. Settings travel as kValueCount numbers in
 * the order of Params::get.
 */
#include <limits>

#include "../src/engine.h"

using namespace echolalia;

#define API(name) extern "C" __attribute__((export_name(#name), used))

namespace {
Params paramsFrom(const double* v) {
  Params p;
  for (int i = 0; i < kValueCount; i++) p.set(i, v[i]);
  return p;
}
constexpr double kNothing = std::numeric_limits<double>::quiet_NaN();
/** A key travels as 0..11 for C to B major, 12..23 for minor, and -1 for none; a note as NaN for none. */
std::optional<Key> keyFrom(int v) { return v < 0 ? std::nullopt : std::optional<Key>({v % 12, v >= 12}); }
int keyTo(std::optional<Key> k) { return k ? k->root + 12 * k->minor : -1; }
Tuning tuningFrom(double note, int song) { return {std::isnan(note) ? std::nullopt : std::optional<double>(note), keyFrom(song)}; }

/** fragment, wet range, total, duck, then counted lists of repetitions and dry segments */
void writePlan(const Plan& p, double* o) {
  *o++ = p.fragment.start;
  *o++ = p.fragment.end;
  *o++ = p.wetStart;
  *o++ = p.wetEnd;
  *o++ = p.total;
  *o++ = p.duck.has_value();
  const Duck d = p.duck.value_or(Duck{0, 0, 1, 1});
  *o++ = d.from;
  *o++ = d.to;
  *o++ = d.gain;
  *o++ = d.fade;
  *o++ = double(p.reps.size());
  for (const Repetition& r : p.reps) {
    *o++ = r.start;
    *o++ = r.length;
    *o++ = r.semitones;
    *o++ = r.detune;
    *o++ = double(r.harmony.size());
    for (size_t i = 0; i < 2; i++) *o++ = i < r.harmony.size() ? r.harmony[i] : 0;
    *o++ = r.gain;
    *o++ = int(r.step);
    *o++ = r.hold;
    *o++ = r.pan;
    *o++ = r.reversed;
  }
  *o++ = double(p.dry.size());
  for (const DrySegment& s : p.dry) {
    *o++ = s.at;
    *o++ = s.src;
    *o++ = s.length;
    *o++ = s.fadeIn;
    *o++ = s.fadeOut;
  }
}

struct Voices {
  std::shared_ptr<FragmentVoices> v;
  std::shared_ptr<const Channels> last;
};
struct Finder {
  EndingFinder f;
  std::vector<Fragment> found;
};
struct Player {
  ProgramPlayer p;
  std::shared_ptr<Audio> audio;
};
}  // namespace

API(alloc) void* alloc(int bytes) { return ::operator new(size_t(bytes)); }
API(release) void release(void* p) { ::operator delete(p); }
API(paramTable) const char* paramTable() {
  static const std::string s = describe();
  return s.c_str();
}

// ---------------------------------------------------------------- pitch and time
API(ratioOf) double ratioOf(double st) { return semitonesToRatio(st); }
API(pattern) void pattern(const double* p, int count, double note, int song, double* out) {
  for (const double st : patternOffsets(paramsFrom(p), count, tuningFrom(note, song))) *out++ = st;
}
API(home) int home(int key, int scale, double note, int song) { return homeOffset(key, Scale(scale), tuningFrom(note, song)); }
API(snap) double snap(double st, int scale, int home) { return snapToScale(st, Scale(scale), home); }
/** How many: at most 2. */
API(harmony) int harmony(const double* p, double st, double note, int song, double* out) {
  const std::vector<double> notes = harmonyNotes(paramsFrom(p), st, tuningFrom(note, song));
  for (const double n : notes) *out++ = n;
  return int(notes.size());
}
API(levels) void levels(const double* p, int count, double* out) {
  for (const double g : levelsOf(paramsFrom(p), count)) *out++ = g;
}
API(step) double step(const double* p) { return stepSeconds(paramsFrom(p)); }
API(onsetsOf) void onsetsOf(const double* p, int count, double* out) {
  for (const double t : onsets(paramsFrom(p), count)) *out++ = t;
}
API(clampTo) void clampTo(double start, double end, int frames, double sampleRate, double* out) {
  const Fragment f = clampFragment(start, end, frames, sampleRate);
  out[0] = f.start;
  out[1] = f.end;
}
API(plan) void plan(const double* p, int frames, double sampleRate, int start, int end, double note, int song, double* out) {
  writePlan(planCascade(frames, sampleRate, {start, end}, paramsFrom(p), tuningFrom(note, song)), out);
}
API(mixOf) void mixOf(double mix, double* out) { mixGains(mix, out[0], out[1]); }
API(panOf) void panOf(double pan, double* out) { panGains(pan, out[0], out[1]); }
API(envelope) double envelope(int i, int length, double attack, double release) { return envelopeAt(i, length, attack, release); }

// ---------------------------------------------------------------- voices and cascades
API(voicesNew) Voices* voicesNew(const float* l, const float* r, int frames, int offset, double sampleRate, int start, int end) {
  const float* ch[2] = {l, r};
  return new Voices{std::make_shared<FragmentVoices>(ch, r ? 2 : 1, frames, offset, sampleRate, Fragment{start, end}), nullptr};
}
API(voicesFree) void voicesFree(Voices* v) { delete v; }
API(voicesVoiced) double voicesVoiced(Voices* v) { return v->v->voiced(); }
API(voicesNote) double voicesNote(Voices* v) { return v->v->note().value_or(kNothing); }
API(voicesMethod) int voicesMethod(Voices* v, const double* p) { return int(v->v->method(paramsFrom(p))); }
/** Frames; the audio is at voicesAudio until the next call. */
API(voicesPitched) int voicesPitched(Voices* v, double st, int reversed, const double* p, int hold) {
  v->last = v->v->pitched(st, reversed != 0, paramsFrom(p), hold);
  return int((*v->last)[0].size());
}
API(voicesAudio) const float* voicesAudio(Voices* v, int channel) { return (*v->last)[size_t(channel)].data(); }

API(cascadeNew) Cascade* cascadeNew(Voices* v, int frames, const double* p, int song) {
  auto* c = new Cascade(v->v, frames, paramsFrom(p), keyFrom(song));
  c->render();
  return c;
}
API(cascadeFree) void cascadeFree(Cascade* c) { delete c; }
API(cascadePlan) void cascadePlan(Cascade* c, double* out) { writePlan(c->plan, out); }
API(cascadeMethod) int cascadeMethod(Cascade* c) { return int(c->method); }
API(cascadeWet) const float* cascadeWet(Cascade* c, int side) { return c->program.wet[side].data(); }
/** (repetitions + 1) times kShapeBins numbers */
API(cascadeShapes) void cascadeShapes(Cascade* c, Voices* v, float* out) {
  for (const float s : outlines(*v->v, c->plan, c->params)) *out++ = s;
}
API(finish) void finish(int character, double sampleRate, float* l, float* r, int n) { CharacterChain(Character(character), sampleRate).process(l, r, n); }

// ---------------------------------------------------------------- programs and playback
/** total, dry gain, wet gain, wet position, duck (as in a plan), segments (as in a plan) */
API(programNew) std::shared_ptr<Program>* programNew(const double* v, int wetFrames) {
  auto p = std::make_shared<Program>();
  p->total = int(v[0]);
  p->dryGain = v[1];
  p->wetGain = v[2];
  p->wetAt = int(v[3]);
  if (v[4] != 0) p->duck = Duck{int(v[5]), int(v[6]), v[7], int(v[8])};
  const int count = int(v[9]);
  v += 10;
  for (int i = 0; i < count; i++, v += 5) p->dry.push_back({int(v[0]), int(v[1]), int(v[2]), int(v[3]), int(v[4])});
  for (Buffer& w : p->wet) w.resize(size_t(wetFrames));
  return new std::shared_ptr<Program>(std::move(p));
}
API(programFree) void programFree(std::shared_ptr<Program>* p) { delete p; }
API(programWet) float* programWet(std::shared_ptr<Program>* p, int side) { return (*p)->wet[side].data(); }
API(programWindow) void programWindow(std::shared_ptr<Program>* p, int from, int n, double* out) {
  const Fragment w = sourceWindow(**p, from, n);
  out[0] = w.start;
  out[1] = w.end;
}
API(programRead) void programRead(std::shared_ptr<Program>* p, const float* l, const float* r, int offset, int from, float* L, float* R, int n) { readProgram(**p, l, r, offset, from, L, R, n); }

API(playerNew) Player* playerNew() { return new Player(); }
/** Room for a recording: fill playerAudio, then call playerReady. */
API(playerSource) void playerSource(Player* p, int channels, int frames) {
  p->p.setSource(nullptr);
  p->audio = nullptr;
  p->audio = std::make_shared<Audio>();
  p->audio->channels.assign(size_t(channels), Buffer(size_t(frames)));
}
API(playerAudio) float* playerAudio(Player* p, int channel) { return p->audio->channels[size_t(channel)].data(); }
API(playerReady) void playerReady(Player* p) { p->p.setSource(p->audio); }
API(playerPlay) void playerPlay(Player* p, std::shared_ptr<Program>* prog, int from, int loopStart, int loopEnd) { p->p.play(*prog, from, {loopStart, loopEnd}); }
API(playerUpdate) void playerUpdate(Player* p, std::shared_ptr<Program>* prog, int loopStart, int loopEnd) { p->p.update(*prog, {loopStart, loopEnd}); }
API(playerLoop) void playerLoop(Player* p, int loopStart, int loopEnd) { p->p.setLoop({loopStart, loopEnd}); }
API(playerStop) void playerStop(Player* p) { p->p.stop(); }
API(playerPlaying) int playerPlaying(Player* p) { return p->p.playing(); }
API(playerPosition) int playerPosition(Player* p) { return p->p.position(); }
API(playerProcess) int playerProcess(Player* p, float* L, float* R, int n) { return p->p.process(L, R, n); }

// ---------------------------------------------------------------- endings
API(finderNew) Finder* finderNew(double sampleRate, int channels) { return new Finder{EndingFinder(sampleRate, channels), {}}; }
API(finderFeed) void finderFeed(Finder* f, const float* l, const float* r, int n) {
  const float* ch[2] = {l, r};
  f->f.feed(ch, n);
}
API(finderFinish) int finderFinish(Finder* f) {
  f->found = f->f.finish();
  return int(f->found.size());
}
/** pairs of start, end */
API(finderFound) const int* finderFound(Finder* f) { return &f->found.data()->start; }
API(finderFree) void finderFree(Finder* f) { delete f; }

// ---------------------------------------------------------------- listening (to `at`, one channel after the other)
namespace {
struct Both {
  const float* ch[2];
  Both(const float* at, int channels, int frames) : ch{at, channels > 1 ? at + frames : at} {}
};
std::vector<Hit> hits;
}  // namespace
/** How many; then `hitsFound` writes start, end and drum of each. */
API(hitsFind) int hitsFind(const float* at, int channels, int frames, double sampleRate) {
  hits = findHits(Both(at, channels, frames).ch, channels, frames, sampleRate);
  return int(hits.size());
}
API(hitsFound) void hitsFound(int* out) {
  for (const Hit& h : hits) {
    *out++ = h.f.start;
    *out++ = h.f.end;
    *out++ = int(h.drum);
  }
}
API(keyFind) int keyFind(const float* at, int channels, int frames, double sampleRate) { return keyTo(findKey(Both(at, channels, frames).ch, channels, frames, sampleRate)); }
API(tempoFind) double tempoFind(const float* at, int channels, int frames, double sampleRate) { return findTempo(Both(at, channels, frames).ch, channels, frames, sampleRate).value_or(kNothing); }

namespace {
Buffer demo;
}
/** Makes one; the audio is at demoAudio until the next. */
API(demoNew) int demoNew(int drums, double sampleRate) {
  demo = drums ? demoDrums(sampleRate) : demoVoice(sampleRate);
  return int(demo.size());
}
API(demoAudio) const float* demoAudio() { return demo.data(); }

// ---------------------------------------------------------------- the parts, for the tests
API(testFft) void testFft(double* re, double* im, int n, int inverse) { fft(re, im, n, inverse != 0); }
API(testResample) void testResample(const float* x, int n, double start, double rate, float* out, int length) {
  const Buffer b = resample(Buffer(x, x + n), start, rate, length);
  for (const float v : b) *out++ = v;
}
/** voiced, period in the middle */
API(testPeriods) void testPeriods(const float* x, int n, double sampleRate, double* out) {
  const PeriodTrack t = trackPeriods(Buffer(x, x + n), sampleRate);
  out[0] = t.voiced;
  out[1] = t.periods[t.periods.size() >> 1];
}
API(testHold) double testHold(int length, int extra, double turn, double frame) { return HoldMap(length, extra, turn)(frame); }
