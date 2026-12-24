/**
 * The window: the website's own interface in the system's web view, fed from memory (nothing is
 * downloaded). src/app/host.ts is the other end of every message here.
 */
#pragma once
#include "PluginProcessor.h"

class EcholaliaEditor final : public juce::AudioProcessorEditor, private juce::Timer {
 public:
  explicit EcholaliaEditor(EcholaliaProcessor&);
  ~EcholaliaEditor() override;
  void resized() override;
  void paint(juce::Graphics&) override;
  /** The size of the interface it shows, in its own pixels: each look has another. */
  void shape(int width, int height);

 private:
  class Browser;
  juce::WebBrowserComponent::Options options();
  std::optional<juce::WebBrowserComponent::Resource> resource(const juce::String& path);
  /** a message from the page */
  void receive(const juce::var&);
  void render(const juce::var&);
  void change(int index, double value);
  std::vector<double> current() const;
  void press(juce::RangedAudioParameter*, double value);
  /** tell the page what has changed since the last time */
  void timerCallback() override;
  void send(const juce::DynamicObject::Ptr&);

  EcholaliaProcessor& processor;
  std::unique_ptr<juce::MemoryInputStream> zipped;
  std::unique_ptr<juce::ZipFile> ui;
  std::unique_ptr<Browser> browser;
  /** where there is no web view: plain controls */
  std::unique_ptr<juce::AudioProcessorEditor> plain;

  /** of the look, in its own pixels */
  int naturalWidth = 0;
  int naturalHeight = 0;

  /** the page is there and listening */
  bool ready = false;
  // what it knows
  std::vector<double> known;
  int knownLoads = 0;
  int knownTake = 0;
  juce::uint32 tookAt = 0;
  std::shared_ptr<const echolalia::Picture> knownPicture;
  juce::String knownTransport;

  struct Held {
    juce::RangedAudioParameter* p;
    juce::uint32 until;
  };
  /** parameters being moved: hosts want to know when a hand is on one */
  std::vector<Held> hands;

  JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(EcholaliaEditor)
};
