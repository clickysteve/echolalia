#include "PluginProcessor.h"

#include "PluginEditor.h"

using namespace echolalia;

const char* const EcholaliaProcessor::extraIds[] = {"catch", "hold", "find", "longest", "beat"};

namespace {
constexpr int kVersion = 1;
/** WAITS stops the recording and starts it again later: a running track cannot. */
constexpr int kUnderChoices = 3;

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
    : AudioProcessor(BusesProperties().withInput("Input", juce::AudioChannelSet::stereo()).withOutput("Output", juce::AudioChannelSet::stereo())), Thread("Echolalia") {
  const auto add = [this](std::unique_ptr<juce::RangedAudioParameter> p) {
    auto* raw = p.get();
    addParameter(p.release());
    return raw;
  };
  extras[catchIt] = add(std::make_unique<juce::AudioParameterBool>(juce::ParameterID("catch", 1), "Catch", false));
  extras[hold] = add(std::make_unique<juce::AudioParameterBool>(juce::ParameterID("hold", 1), "Hold", false));
  extras[find] = add(std::make_unique<juce::AudioParameterChoice>(juce::ParameterID("find", 1), "Catch What", juce::StringArray{"Last Word", "Just Now"}, 0));
  juce::NormalisableRange<float> range(20, 2000, 1);
  range.setSkewForCentre(240);
  extras[longest] = add(std::make_unique<juce::AudioParameterFloat>(juce::ParameterID("longest", 1), "Longest", range, 240.f, juce::AudioParameterFloatAttributes().withLabel("ms")));
  extras[beat] = add(std::make_unique<juce::AudioParameterBool>(juce::ParameterID("beat", 1), "On The Beat", false));
  for (int i = 0; i < kParamCount; i++)
    if (juce::String(kParams[i].id) != "bpm") own[size_t(i)] = add(make(kParams[i]));
  extras[catchIt]->addListener(this);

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
  for (int i = 0; i < kMaxRepeats; i++) s.params.custom[i] = custom(i);
  s.hold = extras[hold]->getValue() >= 0.5f;
  s.word = valueOf(extras[find]) < 0.5;
  s.longest = valueOf(extras[longest]);
  s.beat = extras[beat]->getValue() >= 0.5f;
  return s;
}

void EcholaliaProcessor::setCustom(int i, double st) { melody[size_t(i)] = juce::jlimit(-double(kMaxSemitones), double(kMaxSemitones), std::isfinite(st) ? st : 0); }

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

void EcholaliaProcessor::prepareToPlay(double sampleRate, int) { live.prepare(sampleRate, juce::jlimit(1, 2, getTotalNumInputChannels())); }

bool EcholaliaProcessor::isBusesLayoutSupported(const BusesLayout& l) const {
  const auto in = l.getMainInputChannelSet();
  const auto out = l.getMainOutputChannelSet();
  const auto mono = juce::AudioChannelSet::mono();
  const auto stereo = juce::AudioChannelSet::stereo();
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
      if (const auto t = pos->getBpm(); t && *t > 0) {
        hostBpm = *t;
        told = true;
      }
    }
  }
  hostTempo = told;
  clock.bpm = told ? hostBpm : bpm;
  if (n == 0) return;

  int catches[16];
  int count = 0;
  for (int k = pressed.exchange(0); k > 0 && count < 1; k--) catches[count++] = 0;
  for (const auto m : midi)
    if (m.getMessage().isNoteOn() && count < 16) catches[count++] = juce::jlimit(0, n - 1, m.samplePosition);

  // one channel in, or one channel out: the engine always works on two
  const int ins = getTotalNumInputChannels();
  const int outs = getTotalNumOutputChannels();
  float* L = buffer.getWritePointer(0);
  if (outs > 1) {
    float* R = buffer.getWritePointer(1);
    if (ins < 2) juce::FloatVectorOperations::copy(R, L, n);
    live.process(L, R, n, settings(), clock, catches, count, isNonRealtime());
  } else {
    float R[512];
    for (int at = 0; at < n; at += 512) {
      const int m = juce::jmin(512, n - at);
      juce::FloatVectorOperations::copy(R, L + at, m);
      int here[16];
      int c = 0;
      for (int i = 0; i < count; i++)
        if (catches[i] >= at && catches[i] < at + m) here[c++] = catches[i] - at;
      Clock then = clock;
      then.ppq += at * clock.bpm / 60 / getSampleRate();
      live.process(L + at, R, m, settings(), then, here, c, isNonRealtime());
      for (int i = 0; i < m; i++) L[at + i] = 0.5f * (L[at + i] + R[i]);
    }
  }
  for (int c = 2; c < buffer.getNumChannels(); c++) buffer.clear(c, 0, n);
  if (count) notify();
}

void EcholaliaProcessor::processBlockBypassed(juce::AudioBuffer<float>& buffer, juce::MidiBuffer& midi) {
  live.quiet();
  pressed = 0;
  AudioProcessor::processBlockBypassed(buffer, midi);
}

double EcholaliaProcessor::getTailLengthSeconds() const {
  const auto s = settings();
  // tape two octaves down plays four times as long
  return onsets(s.params, s.params.repeats)[size_t(s.params.repeats)] + (s.params.mode == Mode::tape ? 4 : 1) * kMaxFragmentSeconds / 5;
}

// ------------------------------------------------------------------ saved with the song

void EcholaliaProcessor::getStateInformation(juce::MemoryBlock& out) {
  juce::XmlElement xml("echolalia");
  xml.setAttribute("version", kVersion);
  const auto s = settings();
  for (int i = 0; i < kParamCount; i++) xml.setAttribute(kParams[i].id, s.params.get(i));
  xml.setAttribute("bpm", bpm.load());
  juce::StringArray notes;
  for (const double st : s.params.custom) notes.add(juce::String(st));
  xml.setAttribute("custom", notes.joinIntoString(" "));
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
  const auto notes = juce::StringArray::fromTokens(xml->getStringAttribute("custom"), " ", "");
  for (int i = 0; i < kMaxRepeats; i++) setCustom(i, notes[i].getDoubleValue());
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
        live.setTake(audio, {t->getIntAttribute("start"), t->getIntAttribute("end")}, t->getStringAttribute("name").toStdString());
      }
    }
  }
  ++loads;
}

juce::AudioProcessorEditor* EcholaliaProcessor::createEditor() { return new EcholaliaEditor(*this); }

juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter() { return new EcholaliaProcessor(); }
