/** Pixels: the 1-bit windows of the Slop Factory, in any palette. */
import { EchoView } from './echoView';
import { el, setTip } from './dom';
import { GemSelect } from './gemSelect';
import { OutPanel, PitchPanel, ShapePanel, TimePanel } from './controls';
import type { Extras } from '../app/host';
import type { Listen } from '../app/app';
import { fragmentNumbers, LISTEN_FOR, TIPS, type Desk, type Look, type News, type View } from './look';
import { DRAW } from './melody';
import { PresetsPanel } from './presetsPanel';
import { WaveView } from './waveView';
import { WHEN_TIPS, whenNow } from './when';
import { WhenPanel } from './whenPanel';
import { Button, MWindow, NumBox } from './widgets';

export const classic: Look = { id: 'pixels', name: 'Pixels', about: 'The 1-bit windows, in the colours you choose.', w: 880, h: 470, hosted: 534, big: 1, build };

function build(root: HTMLElement, desk: Desk): View {
  const { app, host } = desk;
  const H = host ? classic.hosted! : classic.h;
  /** where the windows under WORD begin (the plugin has one more) */
  const BELOW = H - 297;

  // ---------------------------------------------------------------- WORD
  const word = new MWindow(root, { title: 'WORD', role: 'word', x: 4, y: 19, w: 872, h: 150 });
  const wave = new WaveView(word.body, [5, 24, 860, 104], app, desk.hands);
  const tool = (x: number, w: number, text: string, tip: string, onPress: (ev: PointerEvent) => void, cls = 'small'): Button => new Button(word.body, [x, 4, w, 16], text, { tip, cls, onPress });

  let recordButton: Button | null = null;
  /** the plugin's own controls, following the host */
  let updateExtras = (): void => {};
  if (host) {
    // where the page loads and records, the plugin catches
    const catchButton = tool(5, 70, 'CATCH', TIPS.catch, (e) => desk.press(e));
    const hold = tool(78, 40, 'HOLD', TIPS.hold, desk.toggleHold);
    const what = new GemSelect(word.body, [121, 4, 70, 16], { label: 'What to catch', tip: WHEN_TIPS.find, onChange: (v) => host.setExtra('find', v as Extras['find']) });
    el('div', 'label', word.body, [620, 8], 'UP TO');
    const longest = new NumBox(word.body, [647, 4, 46, 16], { label: 'Longest catch', tip: TIPS.longest, min: 20, max: 2000, pxPerUnit: 1, get: () => Math.round(host.extras.longest), set: (v) => host.setExtra('longest', v), format: (v) => `${v} ms` });
    const beat = tool(697, 44, 'ON BEAT', WHEN_TIPS.beat, () => host.setExtra('beat', !host.extras.beat));
    updateExtras = () => {
      const { extras } = host;
      const now = whenNow(extras);
      catchButton.text = extras.hold ? 'SAY IT' : 'CATCH';
      hold.on = extras.hold;
      what.setOptions(now.find);
      what.value = extras.find;
      what.el.classList.toggle('off', now.findOff);
      longest.update();
      beat.text = now.beat.text;
      beat.on = now.beat.on;
      beat.el.classList.toggle('off', now.beat.off);
      when?.update();
      time.update();
    };
  } else {
    tool(5, 52, 'LOAD…', TIPS.load, desk.chooseFile);
    recordButton = tool(60, 74, 'RECORD', TIPS.record, desk.record, 'small rec');
    tool(137, 42, 'DEMO', TIPS.demo, desk.demo);
  }
  tool(196, 18, '◀', TIPS.previous, () => desk.step(-1));
  const listenFor = new GemSelect(word.body, [213, 4, 56, 16], { label: 'Listen for', tip: TIPS.listen, options: LISTEN_FOR, onChange: (v) => desk.listenFor(v as Listen) });
  tool(268, 18, '▶', TIPS.next, () => desk.step(1));
  const numbers = fragmentNumbers(app, desk.maxSeconds);
  el('div', 'label', word.body, [293, 8], 'START');
  const startBox = new NumBox(word.body, [319, 4, 54, 16], numbers.start);
  el('div', 'label', word.body, [382, 8], 'LENGTH');
  const lengthBox = new NumBox(word.body, [414, 4, 54, 16], numbers.length);
  const snapButton = tool(477, 40, 'SNAP', TIPS.snap, desk.toggleSnap);
  const trimButton = host ? null : tool(520, 38, 'TRIM', TIPS.trim, desk.toggleTrim);
  const hear = tool(host ? 534 : 561, 78, 'HEAR IT', TIPS.hear, desk.audition);
  tool(746, 20, '−', 'Zoom out', () => wave.zoom(1 / 0.6));
  tool(765, 20, '+', 'Zoom in', () => wave.zoom(0.6));
  tool(788, 40, 'ZOOM', 'Zoom in on the fragment. Key: Z', () => wave.focusSelection());
  tool(827, 38, 'ALL', 'Show the whole recording. Shift + Z', () => wave.fit());
  const nameLabel = el('div', 'label', word.body, [host ? 622 : 643, 8], '');
  Object.assign(nameLabel.style, { width: host ? '118px' : '98px', overflow: 'hidden', textOverflow: 'ellipsis' });
  nameLabel.classList.toggle('hidden', !!host);

  // ---------------------------------------------------------------- the other windows
  const when = host && new WhenPanel(root, [4, 173, 872, 60], host);
  const echoWin = new MWindow(root, { title: 'ECHO', role: 'cascade', x: 4, y: BELOW, w: 640, h: 158 });
  const facts = el('div', 'facts', echoWin.el);
  const echo = new EchoView(echoWin.body, [1, 1, 636, 138], app, desk.pen, facts);
  const pens = DRAW.map(({ value, label, tip }, i) => ({ value, button: new Button(echoWin.el, [66 + i * 61, 2, 62, 12], `DRAW ${label}`, { tip, cls: 'drawmode', onPress: () => desk.draw(value) }) }));
  const presets = new PresetsPanel(root, [648, BELOW, 228, 158], app, desk.presets);
  const pitch = new PitchPanel(root, [4, H - 135, 214, 131], app);
  const time = new TimePanel(root, [222, H - 135, 206, 131], app, desk.tapper, desk.findTempo);
  const shape = new ShapePanel(root, [432, H - 135, 212, 131], app);
  const out = new OutPanel(root, [648, H - 135, 228, 131], app, { exportDialog: host ? null : desk.exportDialog });
  const panels = [pitch, time, shape, out];

  function toolbar(): void {
    startBox.update();
    lengthBox.update();
    listenFor.value = app.listen;
    snapButton.on = desk.hands.snap.on;
    if (trimButton) trimButton.on = app.trim;
    hear.on = app.live.playing && app.auditioning;
    if (recordButton) {
      recordButton.on = desk.recorded() !== null;
      if (desk.recorded() === null) recordButton.text = 'RECORD';
    }
    if (nameLabel.textContent !== app.name) {
      nameLabel.textContent = app.name;
      setTip(nameLabel, app.name);
    }
  }

  return {
    wave,
    update(what: News) {
      if (what === 'source') wave.loaded();
      if (what === 'source' || what === 'params' || what === 'preset') {
        for (const p of panels) p.update();
        presets.update();
      }
      // what was heard is known once it is rendered
      if (what === 'rendered') pitch.retune();
      if (what === 'pen') {
        for (const p of pens) p.button.on = p.value === desk.pen.mode;
        echo.penned();
      }
      if (what !== 'rendered' && what !== 'params' && what !== 'preset') toolbar();
      if (what === 'transport' || what === 'source') out.transport();
      if (what === 'extras') updateExtras();
    },
    draw() {
      wave.draw();
      echo.draw();
      out.draw();
      when?.draw();
      const s = desk.recorded();
      if (s !== null && recordButton) recordButton.text = s < 0 ? `IN ${Math.ceil(-s)}` : `STOP ${s.toFixed(1)}`;
    },
    repaint: () => [wave, echo, out].forEach((v) => v.repaint()),
  };
}
