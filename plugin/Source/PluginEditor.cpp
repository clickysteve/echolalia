#include "PluginEditor.h"

#include "EcholaliaUi.h"

using namespace echolalia;

namespace {
constexpr juce::uint32 kLetGo = 400;
constexpr int kExtras = kValueCount;
constexpr int kHostTempo = kExtras + EcholaliaProcessor::extraCount - 1;
/** a take is a few megabytes: with one on every hit, the page gets only so many */
constexpr juce::uint32 kBetweenTakes = 400;

/** What the page keeps between visits (presets, colours): one file for every host, not one in each. */
class Store {
 public:
  Store() : file(options()) {}
  juce::var all() {
    auto o = std::make_unique<juce::DynamicObject>();
    file.reload();
    for (const auto& key : file.getAllProperties().getAllKeys()) o->setProperty(key, file.getValue(key));
    return o.release();
  }
  juce::String get(const juce::String& key) { return file.getValue(key); }
  void set(const juce::String& key, const juce::var& value) {
    // another copy of the plugin may have written in the meantime
    file.reload();
    if (value.isVoid()) file.removeValue(key);
    else file.setValue(key, value.toString());
    file.saveIfNeeded();
  }

 private:
  static juce::PropertiesFile::Options options() {
    juce::PropertiesFile::Options o;
    o.applicationName = "Echolalia";
    o.filenameSuffix = ".settings";
    o.folderName = "Echolalia";
    o.osxLibrarySubFolder = "Application Support";
    return o;
  }
  juce::PropertiesFile file;
};
Store& store() {
  static Store s;
  return s;
}

/** What the window opened as last time: the page says its size only once it is there. */
const juce::String kWindow = "echolalia.window";

/** How wide a look opens: small pixels are shown larger, big drawings a little smaller. */
double openingWidth(int width) { return width <= 1000 ? width * 1.25 : width * 0.85; }

double rounded(double v) { return std::round(v * 100) / 100; }
}  // namespace

class EcholaliaEditor::Browser final : public juce::WebBrowserComponent {
 public:
  explicit Browser(const Options& o) : WebBrowserComponent(o) {}
  /** The interface is all there is to see: everything else opens in a real browser. */
  bool pageAboutToLoad(const juce::String& url) override {
    if (url.startsWith(getResourceProviderRoot()) || url == "about:blank") return true;
    if (url.startsWith("https://")) juce::URL(url).launchInDefaultBrowser();
    return false;
  }
  void newWindowAttemptingToLoad(const juce::String& url) override {
    if (url.startsWith("https://")) juce::URL(url).launchInDefaultBrowser();
  }
};

EcholaliaEditor::EcholaliaEditor(EcholaliaProcessor& p) : AudioProcessorEditor(p), processor(p) {
  zipped = std::make_unique<juce::MemoryInputStream>(EcholaliaUi::ui_zip, size_t(EcholaliaUi::ui_zipSize), false);
  ui = std::make_unique<juce::ZipFile>(*zipped);
  const auto o = options();
  if (juce::WebBrowserComponent::areOptionsSupported(o)) {
    browser = std::make_unique<Browser>(o);
    addAndMakeVisible(*browser);
    setResizable(true, true);
    const auto last = store().get(kWindow);
    shape(last.upToFirstOccurrenceOf("x", false, false).getIntValue(), last.fromFirstOccurrenceOf("x", false, false).getIntValue());
    if (naturalWidth == 0) shape(1440, 930);
    browser->goToURL(juce::WebBrowserComponent::getResourceProviderRoot());
    startTimerHz(40);
  } else {
    plain = std::make_unique<juce::GenericAudioProcessorEditor>(p);
    addAndMakeVisible(*plain);
    setSize(480, 640);
  }
}

EcholaliaEditor::~EcholaliaEditor() {
  stopTimer();
  processor.watched = false;
  processor.live.stop();
  for (const Held& h : hands) h.p->endChangeGesture();
}

void EcholaliaEditor::resized() {
  if (browser) browser->setBounds(getLocalBounds());
  if (plain) plain->setBounds(getLocalBounds().withTrimmedTop(44));
}

void EcholaliaEditor::shape(int width, int height) {
  if (!browser || width < 400 || height < 200 || width > 4000 || height > 4000) return;
  if (width == naturalWidth && height == naturalHeight) return;
  // as much larger or smaller as the last one was made by hand
  const double by = naturalWidth > 0 ? getWidth() / openingWidth(naturalWidth) : 1.0;
  naturalWidth = width;
  naturalHeight = height;
  const double ratio = double(width) / height;
  const int w = juce::jlimit(660, 2640, juce::roundToInt(openingWidth(width) * by));
  // the old ratio must not bend the new size
  getConstrainer()->setFixedAspectRatio(0);
  setResizeLimits(660, juce::roundToInt(660 / ratio), 2640, juce::roundToInt(2640 / ratio));
  setSize(w, juce::roundToInt(w / ratio));
  getConstrainer()->setFixedAspectRatio(ratio);
}

void EcholaliaEditor::paint(juce::Graphics& g) {
  g.fillAll(juce::Colours::white);
  g.setColour(juce::Colours::black);
  if (plain) g.drawFittedText("Echolalia's own window needs a web view (on Windows: the WebView2 runtime, on Linux: webkit2gtk). It works without.", getLocalBounds().removeFromTop(44).reduced(8), juce::Justification::centredLeft, 2);
}

juce::WebBrowserComponent::Options EcholaliaEditor::options() {
  using Options = juce::WebBrowserComponent::Options;
  return Options()
#if JUCE_WINDOWS
      .withBackend(Options::Backend::webview2)
#endif
      .withWinWebView2Options(Options::WinWebView2().withUserDataFolder(juce::File::getSpecialLocation(juce::File::tempDirectory).getChildFile("Echolalia")).withStatusBarDisabled().withBackgroundColour(juce::Colours::white))
      .withKeepPageLoadedWhenBrowserIsHidden()
      .withNativeIntegrationEnabled()
      .withEventListener("ui", [this](const juce::var& m) { receive(m); })
      .withResourceProvider([this](const auto& path) { return resource(path); });
}

std::optional<juce::WebBrowserComponent::Resource> EcholaliaEditor::resource(const juce::String& path) {
  const auto name = path == "/" ? juce::String("index.html") : path.fromFirstOccurrenceOf("/", false, false).upToFirstOccurrenceOf("?", false, false);
  juce::WebBrowserComponent::Resource r;
  if (name.startsWith("take/")) {
    // the audio of a take: its channels one after the other, as 32-bit floats
    const Take t = processor.live.take();
    if (!t.audio || t.id != name.fromFirstOccurrenceOf("/", false, false).getIntValue()) return std::nullopt;
    for (const auto& c : t.audio->channels) {
      const auto* bytes = reinterpret_cast<const std::byte*>(c.data());
      r.data.insert(r.data.end(), bytes, bytes + c.size() * sizeof(float));
    }
    r.mimeType = "application/octet-stream";
    return r;
  }
  const int index = ui->getIndexOfFileName(name) >= 0 ? ui->getIndexOfFileName(name) : ui->getIndexOfFileName("./" + name);
  const std::unique_ptr<juce::InputStream> in(index >= 0 ? ui->createStreamForEntry(index) : nullptr);
  if (!in) return std::nullopt;
  juce::MemoryBlock b;
  in->readIntoMemoryBlock(b);
  const auto* bytes = static_cast<const std::byte*>(b.getData());
  r.data.assign(bytes, bytes + b.getSize());
  r.mimeType = name.endsWith(".html") ? "text/html" : name.endsWith(".js") ? "text/javascript" : name.endsWith(".css") ? "text/css" : name.endsWith(".woff2") ? "font/woff2" : name.endsWith(".woff") ? "font/woff" : "application/octet-stream";
  return r;
}

// ------------------------------------------------------------------ from the page

/** Set a parameter with the host watching: consecutive changes are one movement of a hand. */
void EcholaliaEditor::press(juce::RangedAudioParameter* p, double value) {
  const float v = p->convertTo0to1(float(value));
  const auto until = juce::Time::getMillisecondCounter() + kLetGo;
  const auto h = std::find_if(hands.begin(), hands.end(), [p](const Held& x) { return x.p == p; });
  if (h != hands.end()) h->until = until;
  if (juce::exactlyEqual(p->getValue(), v)) return;
  if (h == hands.end()) {
    p->beginChangeGesture();
    hands.push_back({p, until});
  }
  p->setValueNotifyingHost(v);
}

/** The page has new settings or a new selection, and wants a picture of them. */
void EcholaliaEditor::render(const juce::var& m) {
  if (const auto* set = m["set"].getArray())
    for (const auto& pair : *set) change(pair[0], pair[1]);
  processor.live.select({m["start"], m["end"]}, m["take"]);
  processor.live.ask(m["serial"]);
}

/** Everything the page can set has a number: the engine's settings (Params::get), then the extras. */
void EcholaliaEditor::change(int i, double value) {
  if (i < 0 || i >= kHostTempo || !std::isfinite(value)) return;
  if (i >= kExtras) press(processor.extra(i - kExtras + 1), value);
  else if (i >= kParamCount) processor.setLane(i - kParamCount, value);
  else if (auto* p = processor.param(i)) press(p, value);
  else if (!processor.hostTempo) processor.bpm = juce::jlimit(30.0, 300.0, value);
  // it knows what it has just said: an echo could arrive after its next change, and undo that
  if (!known.empty()) known[size_t(i)] = current()[size_t(i)];
}

std::vector<double> EcholaliaEditor::current() const {
  const auto s = processor.settings();
  std::vector<double> v;
  for (int i = 0; i < kValueCount; i++) v.push_back(rounded(s.params.get(i)));
  for (int i = EcholaliaProcessor::hold; i < EcholaliaProcessor::extraCount; i++) v.push_back(rounded(EcholaliaProcessor::valueOf(processor.extra(i))));
  v.push_back(processor.hostTempo);
  v.push_back(processor.sideThere);
  return v;
}

void EcholaliaEditor::receive(const juce::var& m) {
  const auto type = m["type"].toString();
  auto& live = processor.live;
  if (type == "ready") {
    ready = true;
    known.clear();
    knownTake = 0;
    knownPicture = nullptr;
    knownTransport.clear();
    knownLoads = processor.loads;
    processor.watched = true;
    juce::DynamicObject::Ptr o = new juce::DynamicObject();
    o->setProperty("store", store().all());
    o->setProperty("session", processor.session);
    o->setProperty("monitor", live.monitor.load());
    o->setProperty("version", JucePlugin_VersionString);
    send(o);
    timerCallback();
  } else if (type == "render") render(m);
  else if (type == "set") change(m["index"], m["value"]);
  else if (type == "catch") {
    auto* p = processor.extra(EcholaliaProcessor::catchIt);
    p->beginChangeGesture();
    // still down from somewhere else: that must not swallow this press
    if (bool(m["down"]) && p->getValue() >= 0.5f) p->setValueNotifyingHost(0.f);
    p->setValueNotifyingHost(bool(m["down"]) ? 1.f : 0.f);
    p->endChangeGesture();
  } else if (type == "play" || type == "update") {
    const Loop loop{m["loopStart"], m["loopEnd"]};
    const auto p = live.picture();
    if (bool(m["cascade"])) {
      if (!p) return;
      const std::shared_ptr<const Program> program(p->cascade, &p->cascade->program);
      if (type == "play") live.play(program, p->audio, m["from"], loop);
      else live.update(program, loop);
    } else if (const Take t = live.take(); t.audio && type == "play") {
      // a piece of the take by itself
      auto program = std::make_shared<Program>();
      const int src = juce::jlimit(0, t.audio->frames(), int(m["src"]));
      const int length = juce::jlimit(0, t.audio->frames() - src, int(m["length"]));
      program->total = length;
      program->dry = {{0, src, length, int(m["fade"]), int(m["fade"])}};
      live.play(program, t.audio, m["from"], loop);
    }
  } else if (type == "loop") live.setLoop({m["loopStart"], m["loopEnd"]});
  else if (type == "stop") live.stop();
  else if (type == "monitor") live.monitor = juce::jlimit(0.f, 1.f, float(m["value"]));
  else if (type == "session") processor.session = m["value"].toString();
  else if (type == "shape") {
    shape(m["width"], m["height"]);
    const auto now = juce::String(naturalWidth) + "x" + juce::String(naturalHeight);
    if (store().get(kWindow) != now) store().set(kWindow, now);
  } else if (type == "store") {
    store().set(m["key"].toString(), m["value"]);
  }
}

// ------------------------------------------------------------------ to the page

void EcholaliaEditor::send(const juce::DynamicObject::Ptr& o) { browser->emitEventIfBrowserIsVisible("host", juce::var(o.get())); }

void EcholaliaEditor::timerCallback() {
  const auto time = juce::Time::getMillisecondCounter();
  for (size_t i = hands.size(); i-- > 0;) {
    if (int(time - hands[i].until) < 0) continue;
    hands[i].p->endChangeGesture();
    hands.erase(hands.begin() + long(i));
  }
  if (!ready) return;
  auto& live = processor.live;
  juce::DynamicObject::Ptr o = new juce::DynamicObject();

  // settings, whoever changed them
  const auto now = current();
  juce::Array<juce::var> changed;
  for (size_t i = 0; i < now.size(); i++)
    if (known.empty() || !juce::exactlyEqual(now[i], known[i])) changed.add(juce::Array<juce::var>{int(i), now[i]});
  if (!changed.isEmpty()) o->setProperty("set", changed);
  known = now;
  if (const int loads = processor.loads; loads != knownLoads) {
    knownLoads = loads;
    o->setProperty("session", processor.session);
    o->setProperty("monitor", live.monitor.load());
  }
  const Take taken = live.take();
  if (const Take& t = taken; t.audio && t.whole && t.id != knownTake && (!knownTake || time - tookAt >= kBetweenTakes)) {
    knownTake = t.id;
    tookAt = time;
    auto* d = new juce::DynamicObject();
    d->setProperty("id", t.id);
    d->setProperty("name", juce::String(t.name));
    d->setProperty("sampleRate", t.audio->sampleRate);
    d->setProperty("channels", int(t.audio->channels.size()));
    d->setProperty("start", t.selection.start);
    d->setProperty("end", t.selection.end);
    if (const auto& p = t.place) {
      // for the lines: how long a beat is, and where in the bar this begins
      const double from = std::fmod(p->ppq - p->barAt, p->bar);
      d->setProperty("place", juce::Array<juce::var>{from < -1e-9 ? from + p->bar : std::max(0.0, from), p->bar, p->beat, 60 / p->bpm * t.audio->sampleRate});
    }
    o->setProperty("take", d);
  }
  if (const auto p = live.picture(); p && p != knownPicture && p->take == knownTake && !p->shapes.empty()) {
    knownPicture = p;
    const Plan& plan = p->cascade->plan;
    auto* d = new juce::DynamicObject();
    d->setProperty("take", p->take);
    d->setProperty("serial", p->serial);
    d->setProperty("method", int(p->cascade->method));
    d->setProperty("start", plan.fragment.start);
    d->setProperty("end", plan.fragment.end);
    d->setProperty("note", plan.tuning.note ? juce::var(*plan.tuning.note) : juce::var());
    d->setProperty("song", plan.tuning.song ? plan.tuning.song->root + (plan.tuning.song->minor ? 12 : 0) : -1);
    juce::Array<juce::var> shapes;
    for (const float v : p->shapes) shapes.add(juce::roundToInt(v * 1000));
    d->setProperty("shapes", shapes);
    o->setProperty("picture", d);
  }
  // BARS: where the song is in the loop that the window shows
  int around = -1;
  if (const double at = processor.songAt; taken.place && taken.id == knownTake && !std::isnan(at) && juce::roundToInt(EcholaliaProcessor::valueOf(processor.extra(EcholaliaProcessor::when))) == int(When::bars)) {
    const double period = kBars[juce::jlimit(0, kBarCount - 1, juce::roundToInt(EcholaliaProcessor::valueOf(processor.extra(EcholaliaProcessor::bars))))] * processor.songBar;
    const double in = std::fmod(at - taken.place->ppq, period);
    const double frame = (in < 0 ? in + period : in) * 60 / taken.place->bpm * taken.audio->sampleRate;
    if (frame < taken.audio->frames()) around = int(frame);
  }
  juce::Array<juce::var> transport{live.playing.load(), live.position.load(), rounded(live.level.load()), live.soundingTake.load() == knownTake ? live.sounding.load() : -1, live.hears.load(), around};
  if (const auto text = juce::JSON::toString(transport, true); text != knownTransport) {
    knownTransport = text;
    o->setProperty("transport", transport);
  }
  if (o->getProperties().size() > 0) send(o);
}
