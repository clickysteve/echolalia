/**
 * The plugin around the engine's live side: host parameters, tempo, MIDI, the background thread,
 * and what is saved with a song. The interface (PluginEditor) talks to the public part.
 */
#pragma once
#include <juce_audio_utils/juce_audio_utils.h>
#include <juce_gui_extra/juce_gui_extra.h>

#include "engine.h"

class EcholaliaProcessor final : public juce::AudioProcessor, private juce::AudioProcessorParameter::Listener, private juce::Thread {
 public:
  EcholaliaProcessor();
  ~EcholaliaProcessor() override;

  /** The plugin's own settings, next to the engine's. */
  enum Extra { catchIt, hold, find, longest, beat, extraCount };
  static const char* const extraIds[extraCount];

  echolalia::Live live;

  /** Any thread: the settings as they are now. */
  echolalia::LiveSettings settings() const;
  /** null for the tempo, which is the host's */
  juce::RangedAudioParameter* param(int index) const { return own[size_t(index)]; }
  juce::RangedAudioParameter* extra(int index) const { return extras[size_t(index)]; }
  static double valueOf(const juce::RangedAudioParameter* p) { return p->convertFrom0to1(p->getValue()); }
  double custom(int i) const { return melody[size_t(i)].load(); }
  void setCustom(int i, double st);
  /** False when the host does not say: then the interface may set it. */
  std::atomic<bool> hostTempo{false};
  /** its own, for when the host has none */
  std::atomic<double> bpm{120};
  std::atomic<double> hostBpm{120};
  /** somebody is looking: render the picture */
  std::atomic<bool> watched{false};
  /** what the interface wants to find again (which preset was chosen) */
  juce::String session;
  /** changes when a song's settings are loaded */
  std::atomic<int> loads{0};

  void prepareToPlay(double sampleRate, int blockSize) override;
  void releaseResources() override {}
  void reset() override {}
  bool isBusesLayoutSupported(const BusesLayout&) const override;
  void processBlock(juce::AudioBuffer<float>&, juce::MidiBuffer&) override;
  void processBlockBypassed(juce::AudioBuffer<float>&, juce::MidiBuffer&) override;

  juce::AudioProcessorEditor* createEditor() override;
  bool hasEditor() const override { return true; }
  const juce::String getName() const override { return JucePlugin_Name; }
  bool acceptsMidi() const override { return true; }
  bool producesMidi() const override { return false; }
  double getTailLengthSeconds() const override;
  int getNumPrograms() override { return 1; }
  int getCurrentProgram() override { return 0; }
  void setCurrentProgram(int) override {}
  const juce::String getProgramName(int) override { return {}; }
  void changeProgramName(int, const juce::String&) override {}
  void getStateInformation(juce::MemoryBlock&) override;
  void setStateInformation(const void*, int) override;

 private:
  void parameterValueChanged(int, float) override;
  void parameterGestureChanged(int, bool) override {}
  void run() override;

  std::array<juce::RangedAudioParameter*, echolalia::kParamCount> own{};
  std::array<juce::RangedAudioParameter*, extraCount> extras{};
  std::array<std::atomic<double>, echolalia::kMaxRepeats> melody{};
  std::atomic<int> pressed{0};
  std::atomic<bool> down{false};

  JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(EcholaliaProcessor)
};
