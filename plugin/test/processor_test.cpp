/** The plugin without a host: parameters, triggers, tempo, saving, and buffers of any size. */
#include "PluginEditor.h"

#include <csignal>

using namespace echolalia;

namespace {
int failures = 0;
void check(bool ok, const char* what) {
  if (!ok) failures++;
  std::printf("%s  %s\n", ok ? "ok    " : "FAILED", what);
}

struct Head final : juce::AudioPlayHead {
  double bpm = 90, ppq = 0;
  juce::Optional<PositionInfo> getPosition() const override {
    PositionInfo p;
    p.setBpm(bpm);
    p.setPpqPosition(ppq);
    p.setIsPlaying(true);
    return p;
  }
};

void set(EcholaliaProcessor& p, EcholaliaProcessor::Extra e, double v) { p.extra(e)->setValueNotifyingHost(p.extra(e)->convertTo0to1(float(v))); }

/** Plays the demo voice into it and returns how much louder it became after `from` seconds. */
double added(EcholaliaProcessor& p, int channels, int block, double from, const std::function<void(double, juce::MidiBuffer&)>& each) {
  const double sr = 48000;
  p.setPlayConfigDetails(channels, channels, sr, block);
  p.setNonRealtime(true);
  p.prepareToPlay(sr, block);
  Buffer x = demoVoice(sr);
  x.resize(size_t(sr * 6), 0.f);
  double e = 0;
  for (int at = 0; at + block <= int(x.size()); at += block) {
    juce::AudioBuffer<float> b(channels, block);
    for (int c = 0; c < channels; c++) b.copyFrom(c, 0, x.data() + at, block);
    juce::MidiBuffer midi;
    each(at / sr, midi);
    p.processBlock(b, midi);
    for (int i = 0; i < block; i++)
      if (at / sr >= from) e += double(b.getSample(0, i) - x[size_t(at + i)]) * (b.getSample(0, i) - x[size_t(at + i)]);
  }
  return e;
}
}  // namespace

int main() {
  const juce::ScopedJuceInitialiser_GUI init;
  {
    EcholaliaProcessor p;
    int count = 0;
    for (int i = 0; i < kParamCount; i++) {
      auto* q = p.param(i);
      if (!q) continue;
      count++;
      if (std::abs(EcholaliaProcessor::valueOf(q) - kParams[i].def) > 0.01) check(false, kParams[i].id);
    }
    check(count == kParamCount - 1 && p.getParameters().size() == count + EcholaliaProcessor::extraCount, "every setting but the tempo is a parameter, and starts where the website does");
  }
  for (const int channels : {1, 2})
    for (const int block : {37, 512, 4096}) {
      EcholaliaProcessor p;
      set(p, EcholaliaProcessor::listen, 0);
      check(added(p, channels, block, 0, [](double, juce::MidiBuffer&) {}) == 0, "nothing caught: the track is untouched");
      EcholaliaProcessor q;
      set(q, EcholaliaProcessor::listen, 0);
      bool on = false;
      const double e = added(q, channels, block, 2.95, [&](double t, juce::MidiBuffer&) {
        if (t >= 2.95 && !on) {
          q.extra(EcholaliaProcessor::catchIt)->setValueNotifyingHost(1);
          on = true;
        }
      });
      check(e > 10 && q.live.take().name == "Caught", "CATCH by automation");
      EcholaliaProcessor r;
      set(r, EcholaliaProcessor::listen, 0);
      bool sent = false;
      const double m = added(r, channels, block, 2.95, [&](double t, juce::MidiBuffer& midi) {
        if (t >= 2.95 && !sent) midi.addEvent(juce::MidiMessage::noteOn(1, 60, 1.f), block / 2);
        sent = sent || t >= 2.95;
      });
      check(m > 10 && r.live.take().name == "Caught", "CATCH by a MIDI note");
      EcholaliaProcessor own;
      set(own, EcholaliaProcessor::when, 0);
      check(added(own, channels, block, 0, [](double, juce::MidiBuffer&) {}) > 10 && own.live.take().id == 4 && own.live.take().name == "Caught", "PHRASES: it repeats the end of both by itself");
    }
  {
    EcholaliaProcessor p;
    Head head;
    p.setPlayHead(&head);
    added(p, 2, 512, 0, [&](double t, juce::MidiBuffer&) { head.ppq = t * 1.5; });
    check(p.hostTempo && std::abs(p.settings().params.bpm - 90) < 1e-9, "the tempo is the host's");
    const Take t = p.live.take();
    check(p.settings().when == When::bars && t.name == "Caught" && t.place && std::abs(t.audio->frames() - 128000) <= 1, "as it comes, it goes round with the bars of the song");
    ::set(p, EcholaliaProcessor::hold, 1);
    juce::MemoryBlock state;
    p.getStateInformation(state);
    EcholaliaProcessor q;
    q.prepareToPlay(48000, 512);
    q.setStateInformation(state.getData(), int(state.getSize()));
    const Take u = q.live.take();
    check(u.place && std::abs(u.place->ppq - t.place->ppq) < 1e-6 && u.place->bar == t.place->bar && u.selection.start == t.selection.start, "a kept sound knows its place in the bar when the song is opened again");
  }
  // a snare on the sidechain sets off what the track is playing
  for (const bool wide : {true, false}) {
    EcholaliaProcessor p;
    auto layout = p.getBusesLayout();
    const auto one = wide ? juce::AudioChannelSet::stereo() : juce::AudioChannelSet::mono();
    layout.inputBuses.getReference(0) = one;
    layout.inputBuses.getReference(1) = one;
    layout.outputBuses.getReference(0) = juce::AudioChannelSet::stereo();
    check(p.setBusesLayout(layout), "a sidechain can be connected");
    p.setRateAndBufferSizeDetails(48000, 700);
    p.setNonRealtime(true);
    set(p, EcholaliaProcessor::when, 1);
    set(p, EcholaliaProcessor::which, 2);
    set(p, EcholaliaProcessor::source, 1);
    set(p, EcholaliaProcessor::find, 2);
    p.prepareToPlay(48000, 700);
    const Buffer drums = demoDrums(48000);
    const Buffer voice = demoVoice(48000);
    const int width = wide ? 2 : 1;
    double e = 0;
    bool clean = true;
    for (int at = 0; at + 700 <= int(std::min(drums.size(), voice.size())); at += 700) {
      juce::AudioBuffer<float> b(juce::jmax(2, 2 * width), 700);
      for (int c = 0; c < width; c++) {
        b.copyFrom(c, 0, voice.data() + at, 700);
        b.copyFrom(width + c, 0, drums.data() + at, 700);
      }
      juce::MidiBuffer midi;
      p.processBlock(b, midi);
      // where it is not under an output, the host's own memory
      if (wide)
        for (int i = 0; i < 700; i++) clean = clean && juce::exactlyEqual(b.getSample(3, i), drums[size_t(at + i)]);
      for (int i = 0; i < 700; i++) {
        const double d = b.getSample(1, i) - voice[size_t(at + i)];
        // the first snare falls at 0.6 s
        if (at + i < 28000) clean = clean && std::abs(d) < 1e-6;
        else e += d * d;
      }
    }
    check(clean && e > 5 && p.sideThere && p.live.take().id >= 3, "and is heard only as a signal");
  }
  {
    // a song is saved and opened again
    EcholaliaProcessor a;
    bool on = false;
    added(a, 2, 512, 0, [&](double t, juce::MidiBuffer&) {
      if (t >= 2.95 && !on) {
        a.extra(EcholaliaProcessor::catchIt)->setValueNotifyingHost(1);
        on = true;
      }
    });
    const auto set = [&](const char* id, double v) { a.param(paramIndex(id))->setValueNotifyingHost(a.param(paramIndex(id))->convertTo0to1(float(v))); };
    set("decay", 33);
    set("pattern", 3);
    set("key", 13);
    a.setLane(2, -7);
    a.setLane(kMaxRepeats + 1, 55);
    a.setLane(2 * kMaxRepeats + 3, 2);
    ::set(a, EcholaliaProcessor::when, 1);
    ::set(a, EcholaliaProcessor::which, 2);
    ::set(a, EcholaliaProcessor::fill, 3);
    ::set(a, EcholaliaProcessor::chance, 70);
    a.session = "preset";
    juce::MemoryBlock without;
    a.getStateInformation(without);
    a.extra(EcholaliaProcessor::hold)->setValueNotifyingHost(1);
    juce::MemoryBlock state;
    a.getStateInformation(state);
    check(without.getSize() < 6000 && state.getSize() > 50000, "a held word is saved with the song, another one is not");
    EcholaliaProcessor b;
    b.prepareToPlay(48000, 512);
    b.setStateInformation(state.getData(), int(state.getSize()));
    const auto s = b.settings();
    check(s.params.decay == 33 && s.params.pattern == Pattern::custom && s.params.key == 13 && s.params.custom[2] == -7 && s.params.levels[0] == 100 && s.params.levels[1] == 55 && s.params.steps[3] == Step::rest && s.hold && b.session == "preset", "settings come back");
    check(s.when == When::hits && s.which == Which::snare && s.fill == 3 && std::abs(s.chance - 70) < 0.01 && b.live.heard()[0].notes[9] > 0 && std::abs(b.live.heard()[0].notes[9] - a.live.heard()[0].notes[9]) < 0.001, "and so do WHEN and what was heard of the song");
    // saved while CATCH was down: it comes back down, without catching
    EcholaliaProcessor c;
    c.prepareToPlay(48000, 512);
    ::set(c, EcholaliaProcessor::listen, 0);
    c.extra(EcholaliaProcessor::catchIt)->setValueNotifyingHost(1);
    juce::MemoryBlock pressed;
    c.getStateInformation(pressed);
    EcholaliaProcessor d;
    ::set(d, EcholaliaProcessor::listen, 0);
    const double e = added(d, 1, 512, 0, [&](double t, juce::MidiBuffer&) {
      if (t > 2.95 && d.loads == 0) d.setStateInformation(pressed.getData(), int(pressed.getSize()));
    });
    check(d.loads == 1 && d.extra(EcholaliaProcessor::catchIt)->getValue() > 0.5f && e == 0, "loading is not pressing CATCH");
    const Take t = a.live.take();
    const Take u = b.live.take();
    double worst = 1;
    if (u.audio && u.audio->frames() == t.audio->frames()) {
      worst = 0;
      for (size_t i = 0; i < t.audio->channels[0].size(); i++) worst = std::max(worst, double(std::abs(t.audio->channels[0][i] - u.audio->channels[0][i])));
    }
    check(worst < 1e-6 && u.selection.start == t.selection.start && u.selection.end == t.selection.end && u.name == "Caught", "and so does the word");
    const char junk[] = "not a state";
    b.setStateInformation(junk, sizeof junk);
    check(b.settings().params.decay == 33, "nonsense is ignored");
  }
  {
#if JUCE_LINUX
    // needs a display (xvfb-run). JUCE's browser process loads the plugin's file, which only works for a
    // library: here it ends at once, and writing to it must not end the test.
    std::signal(SIGPIPE, SIG_IGN);
#endif
    EcholaliaProcessor p;
    const std::unique_ptr<juce::AudioProcessorEditor> e(p.createEditor());
    bool web = false;
    for (auto* c : e->getChildren()) web = web || dynamic_cast<juce::WebBrowserComponent*>(c);
    check(web, "the window is the real one, not the plain controls");
    auto& window = dynamic_cast<EcholaliaEditor&>(*e);
    window.shape(880, 534);
    check(window.getWidth() == 1100 && window.getHeight() == 668, "the window has the shape of the look");
    window.shape(1440, 930);
    check(window.getWidth() == 1224 && std::abs(window.getHeight() - 790.5) < 1, "and changes with it");
    window.setSize(1836, 1186);
    window.shape(880, 534);
    check(window.getWidth() == 1650 && std::abs(window.getHeight() - 1001) < 2, "as much larger as it was made by hand");
    window.shape(0, 100000);
    check(window.getWidth() == 1650, "a size that makes no sense is ignored");
  }
  std::printf(failures ? "%d failed\n" : "processor: all good\n", failures);
  return failures ? 1 : 0;
}
