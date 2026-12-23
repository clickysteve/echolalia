#include "PluginProcessor.h"

#include "PluginEditor.h"

using namespace echolalia;

const char* const EcholaliaProcessor::extraIds[] = {"catch", "hold", "find", "longest", "beat", "listen", "when", "source", "gap", "sens", "which", "every", "bars", "onbeat", "chance", "lasts", "fill", "overlap"};

namespace {
constexpr int kVersion = 1;
/** in the engine's order (Params::get) */
const char* const kLaneIds[kLaneCount] = {"custom", "levels", "steps"};
/** WAITS stops the recording and starts it again later: a running track cannot. */
constexpr int kUnderChoices = 3;
/** the engine is given this much at a time */
constexpr int kPiece = 512;
constexpr int kCatches = 16;

std::unique_ptr<juce::RangedAudioParameter> make(const ParamInfo& p) {
  const juce::ParameterID id(p.id, 1);
  const auto labels = juce::StringArray::fromTokens(p.labels ? p.labels : "", "|", "");
  switch (p.kind) {
    case Kind::toggle: return std::make_unique<juce::AudioParameterBool>(id, p.name, p.def != 0);
    case Kind::integer: return std::make_unique<juce::AudioParameterInt>(id, p.name, int(p.min), int(p.max), int(p.def));
    case Kind::choice: {
      auto shown = labels;
      if (juce::String(p.id) == "original") shown.removeRange(kUnderChoices, shown.size());
      return std::make_unique<juce::AudioParameterChoice>(id, p.name, shown, int(p.def));
    }
    case Kind::number: break;
  }
  juce::NormalisableRange<float> range(float(p.min), float(p.max), 0.1f);
  // short times need as much room as long ones
  if (juce::String(p.unit) == "ms") range.setSkewForCentre(float(std::sqrt(p.min * p.max)));
  return std::make_unique<juce::AudioParameterFloat>(id, p.name, range, float(p.def), juce::AudioParameterFloatAttributes().withLabel(p.unit));
}
}  // namespace

EcholaliaProcessor::EcholaliaProcessor()
    : AudioProcessor(BusesProperties().withInput("Input", juce::AudioChannelSet::stereo()).withInput("Sidechain", juce::AudioChannelSet::stereo(), false).withOutput("Output", juce::AudioChannelSet::stereo())), Thread("Echolalia") {
  const auto add = [this](std::unique_ptr<juce::RangedAudioParameter> p) {
    auto* raw = p.get();
    addParameter(p.release());
    return raw;
  };
  using Id = juce::ParameterID;
  const auto toggle = [&](const char* id, const char* name, bool def) { return add(std::make_unique<juce::AudioParameterBool>(Id(id, 1), name, def)); };
  const auto choice = [&](const char* id, const char* name, const juce::StringArray& choices, int def) { return add(std::make_unique<juce::AudioParameterChoice>(Id(id, 1), name, choices, def)); };
  const auto percent = [&](const char* id, const char* name, float def) { return add(std::make_unique<juce::AudioParameterFloat>(Id(id, 1), name, juce::NormalisableRange<float>(0, 100, 1), def, juce::AudioParameterFloatAttributes().withLabel("%"))); };
  const auto ms = [&](const char* id, const char* name, float from, float to, float def) {
    juce::NormalisableRange<float> range(from, to, 1);
    range.setSkewForCentre(def);
    return add(std::make_unique<juce::AudioParameterFloat>(Id(id, 1), name, range, def, juce::AudioParameterFloatAttributes().withLabel("ms")));
  };
  extras[catchIt] = toggle("catch", "Catch", false);
  extras[hold] = toggle("hold", "Hold", false);
  extras[find] = choice("find", "Catch What", {"Last Word", "Last Hit", "Just Now"}, 0);
  extras[longest] = ms("longest", "Longest", 20, 2000, 240);
  extras[beat] = toggle("beat", "On The Beat", false);
  extras[listen] = toggle("listen", "Listen", true);
  extras[when] = choice("when", "When", {"Phrases", "Hits", "Bars", "By Hand"}, 2);
  extras[source] = choice("source", "Listen To", {"Track", "Sidechain"}, 0);
  extras[gap] = ms("gap", "Gap", 50, 2000, 200);
  extras[sens] = percent("sens", "Sensitivity", 50);
  extras[which] = choice("which", "Which Hits", {"All", "Kicks", "Snares", "Hats"}, 0);
  extras[every] = add(std::make_unique<juce::AudioParameterInt>(Id("every", 1), "Every", 1, 8, 1));
  extras[bars] = choice("bars", "Every Bars", {"1/4 Bar", "1/2 Bar", "1 Bar", "2 Bars", "4 Bars", "8 Bars"}, 2);
  extras[onBeat] = add(std::make_unique<juce::AudioParameterInt>(Id("onbeat", 1), "On Beat", 1, 8, 1));
  extras[chance] = percent("chance", "Chance", 100);
  extras[lasts] = choice("lasts", "Goes On", {"As Set", "Fill", "Until Sung Over"}, 2);
  extras[fill] = choice("fill", "Fill", {"1/4 Bar", "1/2 Bar", "1 Bar", "2 Bars", "4 Bars"}, 2);
  extras[overlap] = toggle("overlap", "Overlap", false);
  for (int i = 0; i < kParamCount; i++)
    if (juce::String(kParams[i].id) != "bpm") own[size_t(i)] = add(make(kParams[i]));
  extras[catchIt]->addListener(this);
  const Params start;
  for (int i = 0; i < kLaneValues; i++) lanes[size_t(i)] = start.get(kParamCount + i);

  // something to turn the knobs on until a word has been caught
  auto demo = std::make_shared<Audio>();
  demo->channels = {demoVoice(demo->sampleRate)};
  EndingFinder finder(demo->sampleRate, 1);
  const float* from[1] = {demo->channels[0].data()};
  finder.feed(from, demo->frames());
  live.setTake(demo, finder.finish().back(), "Today (demo)");
  startThread(Priority::high);
}

EcholaliaProcessor::~EcholaliaProcessor() {
  extras[catchIt]->removeListener(this);
  stopThread(5000);
}

// ------------------------------------------------------------------ settings

LiveSettings EcholaliaProcessor::settings() const {
  LiveSettings s;
  for (int i = 0; i < kParamCount; i++)
    if (own[size_t(i)]) s.params.set(i, valueOf(own[size_t(i)]));
  s.params.bpm = juce::jlimit(30.0, 300.0, hostTempo ? hostBpm.load() : bpm.load());
  for (int i = 0; i < kLaneValues; i++) s.params.set(kParamCount + i, lane(i));
  const auto number = [this](Extra e) { return juce::roundToInt(valueOf(extras[size_t(e)])); };
  s.hold = extras[hold]->getValue() >= 0.5f;
  s.find = Find(number(find));
  s.longest = valueOf(extras[longest]);
  s.beat = extras[beat]->getValue() >= 0.5f;
  s.listen = extras[listen]->getValue() >= 0.5f;
  s.when = When(number(when));
  s.side = number(source) == 1;
  s.gap = valueOf(extras[gap]);
  s.sens = valueOf(extras[sens]);
  s.which = Which(number(which));
  s.every = number(every);
  s.bars = number(bars);
  s.on = number(onBeat);
  s.chance = valueOf(extras[chance]);
  s.lasts = Lasts(number(lasts));
  s.fill = number(fill);
  s.overlap = extras[overlap]->getValue() >= 0.5f;
  return s;
}

void EcholaliaProcessor::setLane(int i, double v) {
  // the engine knows what is allowed
  Params p;
  p.set(kParamCount + i, v);
  lanes[size_t(i)] = p.get(kParamCount + i);
}

/** CATCH works like a push button: going down is what counts. */
void EcholaliaProcessor::parameterValueChanged(int, float v) {
  const bool on = v >= 0.5f;
  if (on != down.exchange(on) && on) ++pressed;
}

// ------------------------------------------------------------------ audio

void EcholaliaProcessor::run() {
  while (!threadShouldExit()) {
    while (!threadShouldExit() && live.work([this] { return settings(); }, watched)) {
    }
    wait(live.wanted() ? 0 : 10);
  }
}

void EcholaliaProcessor::prepareToPlay(double sampleRate, int) { live.prepare(sampleRate, juce::jlimit(1, 2, getMainBusNumInputChannels())); }

bool EcholaliaProcessor::isBusesLayoutSupported(const BusesLayout& l) const {
  const auto in = l.getMainInputChannelSet();
  const auto out = l.getMainOutputChannelSet();
  const auto mono = juce::AudioChannelSet::mono();
  const auto stereo = juce::AudioChannelSet::stereo();
  const auto side = l.inputBuses.size() > 1 ? l.getChannelSet(true, 1) : juce::AudioChannelSet::disabled();
  if (!side.isDisabled() && side != mono && side != stereo) return false;
  return (in == mono || in == stereo) && (out == stereo || (out == mono && in == mono));
}

void EcholaliaProcessor::processBlock(juce::AudioBuffer<float>& buffer, juce::MidiBuffer& midi) {
  const juce::ScopedNoDenormals noDenormals;
  const int n = buffer.getNumSamples();
  Clock clock;
  bool told = false;
  if (auto* head = getPlayHead()) {
    if (const auto pos = head->getPosition()) {
      clock.playing = pos->getIsPlaying() && pos->getPpqPosition().hasValue();
      clock.ppq = pos->getPpqPosition().orFallback(0);
      if (const auto m = pos->getTimeSignature(); m && m->numerator > 0 && m->denominator > 0) {
        clock.beat = 4.0 / m->denominator;
        clock.bar = clock.beat * m->numerator;
      }
      clock.barAt = pos->getPpqPositionOfLastBarStart().orFallback(std::floor(clock.ppq / clock.bar) * clock.bar);
      if (const auto t = pos->getBpm(); t && *t > 0) {
        hostBpm = *t;
        told = true;
      }
    }
  }
  hostTempo = told;
  songAt = clock.playing ? clock.ppq : std::nan("");
  songBar = clock.bar;
  clock.bpm = told ? hostBpm : bpm;
  if (n == 0) return;

  int catches[kCatches];
  int count = 0;
  for (int k = pressed.exchange(0); k > 0 && count < 1; k--) catches[count++] = 0;
  for (const auto m : midi)
    if (m.getMessage().isNoteOn() && count < kCatches) catches[count++] = juce::jlimit(0, n - 1, m.samplePosition);

  // the engine always works on two channels, whatever there are; the sidechain is anywhere in the buffer, so it is read first
  const int ins = getMainBusNumInputChannels();
  const int outs = getMainBusNumOutputChannels();
  const auto* bus = getBus(true, 1);
  // as a CLAP it is there without ever having been enabled: whatever comes after the main input
  const int sides = juce::jlimit(0, 2, bus && bus->isEnabled() ? bus->getNumberOfChannels() : buffer.getNumChannels() - juce::jmax(ins, outs));
  sideThere = sides > 0;
  const LiveSettings s = settings();
  const bool bounce = isNonRealtime();
  float* L = buffer.getWritePointer(0);
  for (int at = 0; at < n; at += kPiece) {
    const int m = juce::jmin(kPiece, n - at);
    float side[kPiece], second[kPiece];
    for (int c = 0; c < sides; c++) {
      const float* from = buffer.getReadPointer(ins + c) + at;
      if (c == 0) juce::FloatVectorOperations::copyWithMultiply(side, from, 1.f / float(sides), m);
      else juce::FloatVectorOperations::addWithMultiply(side, from, 1.f / float(sides), m);
    }
    juce::FloatVectorOperations::copy(second, buffer.getReadPointer(ins > 1 ? 1 : 0) + at, m);
    float* R = second;
    if (outs > 1) {
      R = buffer.getWritePointer(1) + at;
      juce::FloatVectorOperations::copy(R, second, m);
    }
    int here[kCatches];
    int c = 0;
    for (int i = 0; i < count; i++)
      if (catches[i] >= at && catches[i] < at + m) here[c++] = catches[i] - at;
    Clock then = clock;
    then.ppq += at * clock.bpm / 60 / getSampleRate();
    live.process(L + at, R, m, s, then, here, c, bounce, sides ? side : nullptr);
    if (outs < 2)
      for (int i = 0; i < m; i++) L[at + i] = 0.5f * (L[at + i] + R[i]);
  }
  // (what comes after the outputs may be the host's own copy of the sidechain: not ours to clear)
  if (live.wanted()) notify();
}

void EcholaliaProcessor::processBlockBypassed(juce::AudioBuffer<float>& buffer, juce::MidiBuffer& midi) {
  live.quiet();
  pressed = 0;
  AudioProcessor::processBlockBypassed(buffer, midi);
}

double EcholaliaProcessor::getTailLengthSeconds() const {
  const auto s = settings();
  // tape two octaves down plays four times as long
  const double once = onsets(s.params, s.params.repeats)[size_t(s.params.repeats)] + (s.params.mode == Mode::tape ? 4 : 1) * kMaxFragmentSeconds / 5;
  // FILL goes round for longer, in bars of six beats at the most
  return s.lasts == Lasts::fill ? once + 1.5 * kBars[s.fill] * 6 * 60 / s.params.bpm : once;
}

// ------------------------------------------------------------------ saved with the song

void EcholaliaProcessor::getStateInformation(juce::MemoryBlock& out) {
  juce::XmlElement xml("echolalia");
  xml.setAttribute("version", kVersion);
  const auto s = settings();
  for (int i = 0; i < kParamCount; i++) xml.setAttribute(kParams[i].id, s.params.get(i));
  xml.setAttribute("bpm", bpm.load());
  for (int l = 0; l < kLaneCount; l++) {
    juce::StringArray values;
    for (int i = 0; i < kMaxRepeats; i++) values.add(juce::String(lane(l * kMaxRepeats + i)));
    xml.setAttribute(kLaneIds[l], values.joinIntoString(" "));
  }
  juce::StringArray heard;
  for (const auto& kind : live.heard())
    for (const double v : kind.notes) heard.add(juce::String(v, 3));
  xml.setAttribute("heard", heard.joinIntoString(" "));
  for (int i = 0; i < extraCount; i++) xml.setAttribute(extraIds[i], valueOf(extras[size_t(i)]));
  xml.setAttribute("monitor", live.monitor.load());
  xml.setAttribute("session", session);

  // a held word belongs to the song
  if (const Take take = live.take(); s.hold && take.audio) {
    const Audio& a = *take.audio;
    float peak = 1;
    for (const auto& c : a.channels)
      for (const float v : c) peak = std::max(peak, std::abs(v));
    juce::AudioBuffer<float> b(int(a.channels.size()), a.frames());
    for (int c = 0; c < b.getNumChannels(); c++) juce::FloatVectorOperations::copyWithMultiply(b.getWritePointer(c), a.channels[size_t(c)].data(), 1 / peak, a.frames());
    juce::MemoryBlock flac;
    juce::FlacAudioFormat format;
    std::unique_ptr<juce::OutputStream> stream = std::make_unique<juce::MemoryOutputStream>(flac, false);
    auto writer = format.createWriterFor(stream, juce::AudioFormatWriterOptions().withSampleRate(a.sampleRate).withNumChannels(b.getNumChannels()).withBitsPerSample(24));
    if (writer && writer->writeFromAudioSampleBuffer(b, 0, b.getNumSamples())) {
      writer = nullptr;
      auto* t = xml.createNewChildElement("take");
      t->setAttribute("name", juce::String(take.name));
      t->setAttribute("start", take.selection.start);
      t->setAttribute("end", take.selection.end);
      t->setAttribute("peak", peak);
      // the key of the song it was caught in: -1 when that was not clear
      if (take.songKnown) t->setAttribute("song", take.song ? take.song->root + (take.song->minor ? 12 : 0) : -1);
      if (const auto& p = take.place) {
        t->setAttribute("ppq", p->ppq);
        t->setAttribute("bpm", p->bpm);
        t->setAttribute("barAt", p->barAt);
        t->setAttribute("bar", p->bar);
        t->setAttribute("beat", p->beat);
      }
      t->addTextElement(flac.toBase64Encoding());
    }
  }
  copyXmlToBinary(xml, out);
}

void EcholaliaProcessor::setStateInformation(const void* data, int size) {
  const auto xml = getXmlFromBinary(data, size);
  if (!xml || !xml->hasTagName("echolalia")) return;
  const auto set = [](juce::RangedAudioParameter* p, double v) { p->setValueNotifyingHost(p->convertTo0to1(float(v))); };
  for (int i = 0; i < kParamCount; i++)
    if (auto* p = own[size_t(i)]) set(p, xml->getDoubleAttribute(kParams[i].id, kParams[i].def));
  bpm = juce::jlimit(30.0, 300.0, xml->getDoubleAttribute("bpm", 120));
  const Params start;
  for (int l = 0; l < kLaneCount; l++) {
    const auto values = juce::StringArray::fromTokens(xml->getStringAttribute(kLaneIds[l]), " ", "");
    for (int i = l * kMaxRepeats, k = 0; k < kMaxRepeats; i++, k++) setLane(i, k < values.size() ? values[k].getDoubleValue() : start.get(kParamCount + i));
  }
  const auto heard = juce::StringArray::fromTokens(xml->getStringAttribute("heard"), " ", "");
  Live::Heard notes;
  for (int i = 0; i < 24; i++) {
    const double v = heard[i].getDoubleValue();
    notes[size_t(i / 12)].notes[size_t(i % 12)] = std::isfinite(v) ? std::max(0.0, v) : 0;
  }
  live.setHeard(notes);
  // CATCH too, but being told that it is down is not a press
  down = xml->getDoubleAttribute(extraIds[catchIt]) >= 0.5;
  for (int i = 0; i < extraCount; i++)
    if (xml->hasAttribute(extraIds[i])) set(extras[size_t(i)], xml->getDoubleAttribute(extraIds[i]));
  live.monitor = float(juce::jlimit(0.0, 1.0, xml->getDoubleAttribute("monitor", 0.8)));
  session = xml->getStringAttribute("session");

  if (const auto* t = xml->getChildByName("take")) {
    juce::MemoryBlock flac;
    if (flac.fromBase64Encoding(t->getAllSubText().trim())) {
      juce::FlacAudioFormat format;
      if (const std::unique_ptr<juce::AudioFormatReader> reader{format.createReaderFor(new juce::MemoryInputStream(flac, false), true)}) {
        const int n = int(juce::jmin<juce::int64>(reader->lengthInSamples, juce::int64(reader->sampleRate * 60)));
        juce::AudioBuffer<float> b(juce::jlimit(1, 2, int(reader->numChannels)), n);
        reader->read(&b, 0, n, 0, true, true);
        const float peak = float(t->getDoubleAttribute("peak", 1));
        auto audio = std::make_shared<Audio>();
        audio->sampleRate = reader->sampleRate;
        for (int c = 0; c < b.getNumChannels(); c++) {
          Buffer x(b.getReadPointer(c), b.getReadPointer(c) + n);
          for (float& v : x) v *= peak;
          audio->channels.push_back(std::move(x));
        }
        std::optional<std::optional<Key>> song;
        if (t->hasAttribute("song")) {
          const int k = t->getIntAttribute("song");
          song = k < 0 || k > 23 ? std::optional<Key>() : Key{k % 12, k >= 12};
        }
        std::optional<Place> place;
        if (t->hasAttribute("ppq")) {
          const Place p{t->getDoubleAttribute("ppq"), t->getDoubleAttribute("bpm"), t->getDoubleAttribute("barAt"), t->getDoubleAttribute("bar"), t->getDoubleAttribute("beat")};
          if (std::isfinite(p.ppq) && std::isfinite(p.barAt) && p.bpm > 1 && p.bpm < 2000 && p.bar > 0.01 && p.bar < 1000 && p.beat > 0.01 && p.beat < 1000) place = p;
        }
        live.setTake(audio, {t->getIntAttribute("start"), t->getIntAttribute("end")}, t->getStringAttribute("name").toStdString(), song, place);
      }
    }
  }
  ++loads;
}

juce::AudioProcessorEditor* EcholaliaProcessor::createEditor() { return new EcholaliaEditor(*this); }

juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter() { return new EcholaliaProcessor(); }
