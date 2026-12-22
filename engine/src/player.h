/**
 * Real-time playback of a Program, block by block. Every discontinuity (start, stop, seek, loop,
 * new settings) is a short crossfade between two read positions, so nothing clicks while you turn
 * the knobs. `process` does not allocate; whoever calls the rest keeps old programs alive until
 * they are no longer in use if freeing them there would be a problem.
 */
#pragma once
#include <memory>

#include "program.h"

namespace echolalia {

constexpr int kSwapFade = 512;

struct Audio {
  double sampleRate = 44100;
  /** one (mono) or two channels of equal length */
  Channels channels;
  int frames() const { return channels.empty() ? 0 : int(channels[0].size()); }
};

struct Loop {
  int start = 0;
  int end = 0;
  explicit operator bool() const { return end > start; }
};

class ProgramPlayer {
 public:
  using Ref = std::shared_ptr<const Program>;
  bool playing() const { return head.program != nullptr; }
  int position() const { return head.pos; }

  void setSource(std::shared_ptr<const Audio> audio);
  void play(Ref program, int from, Loop loop);
  void stop();
  /** New settings: carry on from the same place. */
  void update(Ref program, Loop loop);
  void setLoop(Loop l) { loop = l; }
  /** Fill L and R. Returns false when there is nothing left to play. */
  bool process(float* L, float* R, int n);

 private:
  struct Head {
    Ref program;  // none = silence
    int pos = 0;
  };
  void jump(Head to);
  void read(Head& h, float* L, float* R, int n);
  void block(float* L, float* R, int n);

  static constexpr int kBlock = 512;
  std::shared_ptr<const Audio> source;
  Head head, old;
  int fade = 0;
  /** a change that arrived during a crossfade waits for it to finish */
  Ref waiting;
  Loop loop;
  float tl[kBlock], tr[kBlock];
};

}  // namespace echolalia
