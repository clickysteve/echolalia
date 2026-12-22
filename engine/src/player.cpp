#include "player.h"

#include <algorithm>

namespace echolalia {

void ProgramPlayer::setSource(std::shared_ptr<const Audio> audio) {
  source = std::move(audio);
  head = {};
  old = {};
  waiting = nullptr;
  fade = 0;
}

void ProgramPlayer::jump(Head to) {
  old = std::move(head);
  head = std::move(to);
  fade = kSwapFade;
}

void ProgramPlayer::play(Ref program, int from, Loop l) {
  waiting = nullptr;
  loop = l;
  jump({std::move(program), std::max(0, from)});
}

void ProgramPlayer::stop() {
  waiting = nullptr;
  if (playing()) jump({nullptr, head.pos});
}

void ProgramPlayer::update(Ref program, Loop l) {
  if (!playing()) return;
  loop = l;
  if (fade > 0) waiting = std::move(program);
  else jump({std::move(program), head.pos});
}

void ProgramPlayer::read(Head& h, float* L, float* R, int n) {
  if (h.program && source && !source->channels.empty()) {
    const Channels& ch = source->channels;
    readProgram(*h.program, ch[0].data(), ch.size() > 1 ? ch[1].data() : ch[0].data(), 0, h.pos, L, R, n);
  } else {
    std::fill(L, L + n, 0.f);
    std::fill(R, R + n, 0.f);
  }
  h.pos += n;
}

bool ProgramPlayer::process(float* L, float* R, int n) {
  for (int i = 0; i < n; i += kBlock) block(L + i, R + i, std::min(kBlock, n - i));
  return playing() || fade > 0;
}

void ProgramPlayer::block(float* L, float* R, int n) {
  if (waiting && fade <= 0) jump({std::move(waiting), head.pos});
  if (head.program && fade <= 0) {
    if (loop && head.pos >= loop.end) jump({head.program, loop.start});
    else if (!loop && head.pos >= head.program->total) head.program = nullptr;
  }
  read(head, L, R, n);
  if (fade > 0) {
    read(old, tl, tr, n);
    for (int i = 0; i < n; i++) {
      const double g = double(std::max(0, fade - i)) / kSwapFade;
      L[i] = float(L[i] * (1 - g) + tl[i] * g);
      R[i] = float(R[i] * (1 - g) + tr[i] * g);
    }
    fade -= n;
    if (fade <= 0) old.program = nullptr;
  }
}

}  // namespace echolalia
