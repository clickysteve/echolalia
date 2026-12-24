/** ECHOLALIA: the page. Builds the screen, connects it to the App, and looks after files. */
import './ui/style.css';
import { fileName, slug } from '@slopfactory/core/export';
import { decodeSample } from '@slopfactory/core/sampler';
import { App, type Change, type Listen } from './app/app';
import { Host } from './app/host';
import { keepSource, loadSession, saveSession, storedSource } from './app/session';
import type { ExportWhat } from './audio/protocol';
import { LivePlayer } from './audio/live';
import { Recorder } from './audio/recorder';
import { Renderer } from './audio/renderer';
import { encodeWav24, type BitDepth } from './audio/wav';
import { boot, clampFragment, DEFAULT_PARAMS, expandSteps, FACTORY_PRESETS, type Audio, type Fragment } from './engine';
import { engineBytes } from './engine/bytes';
import { demoDrums, demoVoice } from './engine/demo';
import { alertDialog, closeDialog, dialogOpen, openDialog } from './ui/dialogs';
import { el, esc, setTip, view } from './ui/dom';
import type { Desk, Look, News, View } from './ui/look';
import { chosenLook, keepLook, LOOKS } from './ui/looks';
import { Palettes } from './ui/palette';
import { Presets } from './ui/presets';
import { Tapper } from './ui/settings';
import { installTooltips } from './ui/tooltip';
import { isTransportKey } from './ui/transportKey';
import type { WaveHands } from './ui/waveView';
import { deaf } from './ui/when';
import { Button, typing } from './ui/widgets';

const REPO = 'https://github.com/clickysteve/echolalia';
const MB = 1024 * 1024;
const LIMITS = { maxBytes: 250 * MB, maxSeconds: 600 };
const DEMO_NAME = 'Today (demo)';
const DRUMS_NAME = 'Two bars (demo)';

await boot(engineBytes());
/** null on the web */
const host = await Host.connect();
const GREETING = host ? 'Press play in the song. The last sound in each bar is repeated. Click one in the waveform to repeat that instead.' : 'Pick the end of a word. Press Space.';

// ------------------------------------------------------------------ screen
const palettes = new Palettes();
const stage = el('div', '', document.body);
stage.id = 'stage';
const screen = el('div', '', stage);
screen.id = 'screen';
let look: Look = chosenLook();
let shown: View | null = null;
palettes.onChange = () => shown?.repaint?.();
const tall = (): number => (host && look.hosted) || look.h;
function fit(): void {
  const { w } = look;
  const h = tall();
  const s = Math.min(window.innerWidth / w, window.innerHeight / h);
  view.scale = s;
  screen.style.transform = `scale(${s})`;
  screen.style.left = Math.max(0, Math.round((window.innerWidth - w * s) / 2)) + 'px';
  screen.style.top = Math.max(0, Math.round((window.innerHeight - h * s) / 2)) + 'px';
}
window.addEventListener('resize', fit);

const menubar = el('div', '', screen);
menubar.id = 'menubar';

const saved = host ? null : loadSession();
const app = new App(
  saved?.params ?? DEFAULT_PARAMS,
  (onPlayback, onRender, onError) => {
    if (!host) return { live: new LivePlayer(onPlayback), renderer: new Renderer(onRender, onError) };
    Object.assign(host, { onPlayback, onRender });
    return { live: host, renderer: host };
  },
  !host,
);
app.listen = saved?.listen ?? 'words';
app.trim = saved?.trim ?? false;

// ------------------------------------------------------------------ status
let statusTimer: number | undefined;
function say(text: string, seconds = 6): void {
  statusEl.textContent = text;
  setTip(statusEl, text);
  window.clearTimeout(statusTimer);
  statusTimer = window.setTimeout(() => {
    statusEl.textContent = GREETING;
    setTip(statusEl, GREETING);
  }, seconds * 1000);
}
const fail = (e: unknown): void => void alertDialog(screen, esc(e instanceof Error ? e.message : String(e)));

// ------------------------------------------------------------------ files
/** id of the stored recording, null for the demo */
let sourceId: string | null = null;
/** only the latest of several loads counts */
let loading = 0;

function show(audio: Audio, name: string, selection?: Fragment): void {
  app.load(audio, name, selection, !!host);
  document.title = `${name} · ECHOLALIA`;
}

async function open(bytes: ArrayBuffer, name: string): Promise<void> {
  const mine = ++loading;
  say(`Listening to ${name}…`, 60);
  try {
    const s = await decodeSample(bytes, name, LIMITS);
    if (mine !== loading) return;
    show({ sampleRate: s.sampleRate, channels: s.channels.slice(0, 2) }, name.replace(/\.[^.]+$/, ''));
    say(s.warnings[0] ?? (app.endings.length ? `${name}: found ${app.endings.length} place${app.endings.length === 1 ? '' : 's'} to repeat. Step through them with [ and ].` : `${name}: drag across the part to repeat.`), 10);
    await keep(bytes, name, mine);
  } catch (e) {
    if (mine !== loading) return;
    say(GREETING);
    fail(e);
  }
}

async function keep(bytes: ArrayBuffer, name: string, mine: number): Promise<void> {
  sourceId = null;
  try {
    const id = await keepSource(bytes, name);
    if (mine === loading) sourceId = id;
  } catch {
    if (mine === loading) say('This browser would not store the recording: it will not be here after a reload.', 10);
  }
  save();
}

function demo(): void {
  loading++;
  sourceId = null;
  app.listen = 'words';
  show(demoVoice(), DEMO_NAME);
  save();
}

function drumDemo(): void {
  loading++;
  sourceId = null;
  app.listen = 'snare';
  show(demoDrums(), DRUMS_NAME);
  app.set({ sync: true, bpm: 100 });
  say('Two bars of drums, with the last snare picked. Try the presets marked DRUMS.', 10);
  save();
}

function chooseFile(): void {
  const input = el('input');
  input.type = 'file';
  input.accept = 'audio/*,.wav,.aif,.aiff,.mp3,.m4a,.flac,.ogg,.opus,.webm';
  input.addEventListener('change', () => {
    const f = input.files?.[0];
    if (f) void f.arrayBuffer().then((b) => open(b, f.name), fail);
  });
  input.click();
}

let saving: number | undefined;
function save(): void {
  window.clearTimeout(saving);
  saving = window.setTimeout(saveNow, 300);
}
function saveNow(): void {
  window.clearTimeout(saving);
  // the host keeps everything else, with the song
  if (host) return host.keep(app.preset?.id ?? '');
  if (app.source) saveSession({ listen: app.listen, source: sourceId, name: app.name, selection: app.selection, params: app.params, presetId: app.preset?.id ?? null, trim: app.trim });
}
window.addEventListener('pagehide', saveNow);

// ------------------------------------------------------------------ recording
let recorder: Recorder | null = null;
let recordingAsked = false;
/** seconds of warning before a take starts */
const COUNT_IN = 3;
/** while counting in: when the take starts (ms), and the timer that shows it */
let countIn: { at: number; timer: number; el: HTMLElement; beeps: AudioContext } | null = null;

function endCountIn(): void {
  if (!countIn) return;
  window.clearInterval(countIn.timer);
  countIn.el.remove();
  void countIn.beeps.close();
  countIn = null;
}

/**
 * A short beep on each number, none on the start: the last has a second to die away before the take
 * begins, so the microphone does not keep it.
 */
function countBeeps(): AudioContext {
  const ctx = new AudioContext();
  for (let i = 0; i < COUNT_IN; i++) {
    const t = ctx.currentTime + i;
    const [tone, gain] = [ctx.createOscillator(), ctx.createGain()];
    tone.frequency.value = 880;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.25, t + 0.005);
    gain.gain.setValueAtTime(0.25, t + 0.07);
    gain.gain.linearRampToValueAtTime(0, t + 0.09);
    tone.connect(gain).connect(ctx.destination);
    tone.start(t);
    tone.stop(t + 0.1);
  }
  void ctx.resume();
  return ctx;
}

/** The microphone is already open; what it hears until the count is over is thrown away. */
function startCountIn(): void {
  const box = el('div', 'countin', screen, undefined, String(COUNT_IN));
  box.setAttribute('role', 'timer');
  const at = performance.now() + COUNT_IN * 1000;
  const timer = window.setInterval(() => {
    const left = Math.ceil((at - performance.now()) / 1000);
    if (left > 0) return void (box.textContent = String(left));
    endCountIn();
    recorder?.restart();
    say('Recording. Press RECORD again to stop.', 600);
    tell('recording');
  }, 50);
  countIn = { at, timer, el: box, beeps: countBeeps() };
  say('Get ready. Press RECORD again to cancel.', 10);
}

async function record(): Promise<void> {
  if (recorder) return stopRecording();
  if (recordingAsked) return;
  recordingAsked = true;
  app.stop();
  try {
    recorder = await Recorder.start(stopRecording);
    startCountIn();
  } catch (e) {
    const denied = e instanceof DOMException && e.name === 'NotAllowedError';
    fail(denied ? 'The browser was not allowed to use the microphone.' : e instanceof DOMException && e.name === 'NotFoundError' ? 'No microphone was found.' : e);
  } finally {
    recordingAsked = false;
    tell('recording');
  }
}
function stopRecording(): void {
  const r = recorder;
  recorder = null;
  const cancelled = countIn !== null;
  endCountIn();
  tell('recording');
  const audio = r?.stop();
  if (cancelled) return say('Not recorded.');
  if (!audio) return;
  const mine = ++loading;
  const now = new Date();
  const name = `Take ${now.toLocaleDateString('en-CA')} ${String(now.getHours()).padStart(2, '0')}.${String(now.getMinutes()).padStart(2, '0')}`;
  show(audio, name);
  say(`Recorded ${(audio.channels[0]!.length / audio.sampleRate).toFixed(1)} seconds.`);
  void keep(encodeWav24(audio.channels, audio.sampleRate).buffer as ArrayBuffer, `${name}.wav`, mine);
}

// ------------------------------------------------------------------ export
const exportChoice: { what: ExportWhat; bits: BitDepth; trim: boolean; bars: boolean } = { what: 'mix', bits: 24, trim: false, bars: false };

async function exportDialog(): Promise<void> {
  if (!app.source) return;
  exportChoice.trim = app.trim;
  const ok = await openDialog(
    screen,
    '<b>Export a WAV file</b>',
    [
      { label: 'Cancel', value: false },
      { label: 'Export', value: true, isDefault: true },
    ],
    false,
    (box) => {
      const row = <K extends keyof typeof exportChoice>(key: K, name: string, options: [(typeof exportChoice)[K], string][]): void => {
        const r = el('div', 'row', box);
        el('div', 'lbl', r, undefined, name);
        const all = options.map(([value, text]) => {
          const b = new Button(r, [0, 0], text, {
            onPress: () => {
              exportChoice[key] = value;
              all.forEach((o, i) => (o.on = options[i]![0] === value));
            },
          });
          b.on = exportChoice[key] === value;
          return b;
        });
      };
      row('what', 'Sound', [
        ['mix', 'EVERYTHING'],
        ['cascade', 'REPETITIONS ONLY'],
        ['stem', 'REPETITIONS, IN PLACE'],
      ]);
      row('trim', 'Start', [
        [false, 'AS IT IS'],
        [true, 'TRIM SILENCE'],
      ]);
      // FREE has no tempo, so no bars
      if (app.params.sync)
        row('bars', 'Length', [
          [false, 'AS IT IS'],
          [true, 'WHOLE BARS'],
        ]);
      row('bits', 'Quality', [
        [16, '16 BIT'],
        [24, '24 BIT'],
      ]);
      el('div', 'fine', box, undefined, 'REPETITIONS ONLY starts at the first repetition. IN PLACE has the silence before it too, so it lines up with the recording on a track of its own. TRIM SILENCE starts at the first sound, here and in LOOP (not IN PLACE). WHOLE BARS makes a loop at the BPM, on the beat, with what rings on brought round to the start (not IN PLACE). All at the sample rate of the recording.');
    },
    396,
  );
  if (!ok) return;
  app.setTrim(exportChoice.trim);
  save();
  await doExport();
}

async function doExport(): Promise<void> {
  say('Exporting…', 60);
  try {
    const { what, bits } = exportChoice;
    const { sync, bpm } = app.params;
    const bars = exportChoice.bars && sync && what !== 'stem';
    const { bytes, seconds } = await app.export(what, bits, bars);
    const count = Math.round((seconds * bpm) / 240);
    const loop = bars ? `${count}bar-${Math.round(bpm * 10) / 10}bpm` : '';
    const name = fileName([slug(app.name) || 'recording', 'echolalia', slug(app.preset?.name ?? ''), what === 'cascade' ? 'repeats' : what === 'stem' ? 'repeats-in-place' : '', loop], 'wav');
    const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'audio/wav' }));
    const a = el('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    say(`Exported ${name} (${seconds.toFixed(2)} s).`, 10);
  } catch (e) {
    say(GREETING);
    fail(e);
  }
}

// ------------------------------------------------------------------ the look
const presets = new Presets(screen, app, (m) => say(m, 10));
const tapper = new Tapper(app, () => !!host?.hostTempo);
const hands: WaveHands = { snap: { on: true }, ...(host ? { picks: pick, place: () => host.place, around: () => (host.extras.when === 'bars' ? host.around : -1) } : {}) };
/** V goes through what a hand can draw */
const NEXT_PEN = { pitch: 'level', level: 'step', step: 'pitch' } as const;
const desk: Desk = {
  app,
  host,
  presets,
  tapper,
  hands,
  pen: { mode: 'pitch' },
  maxSeconds: LIMITS.maxSeconds,
  recorded: () => (countIn ? (performance.now() - countIn.at) / 1000 : (recorder?.seconds ?? null)),
  chooseFile,
  record: () => void record(),
  demo: () => (app.name === DEMO_NAME ? drumDemo() : demo()),
  listenFor,
  findTempo: host ? null : () => void findTempo(),
  draw(what) {
    desk.pen.mode = what;
    tell('pen');
  },
  exportDialog: () => void exportDialog(),
  step,
  audition,
  press: (e) => host && press(host, e),
  toggleHold: () => host?.setExtra('hold', !host.extras.hold),
  toggleTrim() {
    app.setTrim(!app.trim);
    save();
    if (!app.trim) return;
    const cut = app.trimStart / app.sampleRate;
    say(cut ? `Trimmed: ${cut.toFixed(2)} s of silence at the start is skipped. Your recording is not changed.` : 'No silence before the sound: nothing to trim.', 10);
  },
  toggleSnap() {
    hands.snap.on = !hands.snap.on;
    tell('snap');
  },
};
const tell = (what: News): void => shown?.update(what);

function listenFor(what: Listen): void {
  const n = app.setListen(what);
  shown?.wave.reveal();
  say(n ? `Found ${n}. Step through them with [ and ].${what === 'words' ? '' : ' The presets marked DRUMS are made for them.'}` : 'None of those in this recording.', 10);
}
async function findTempo(): Promise<void> {
  try {
    const bpm = await app.findTempo();
    say(bpm === null ? 'No steady beat found. Tap it in with T.' : `${bpm} BPM. If that is half or double what you feel, tap it in with T.`, 10);
  } catch (e) {
    fail(e);
  }
}
/** In the plugin, a click takes the word or hit that is there or right next to it; where there is none, what follows the click. */
function pick(frame: number): void {
  const longest = Math.round((host!.extras.longest / 1000) * app.sampleRate);
  const far = (f: Fragment): number => Math.max(f.start - frame, frame - f.end, 0);
  const nearest = (all: Fragment[]): Fragment | undefined => [...all].sort((a, b) => far(a) - far(b))[0];
  const listed = nearest(app.endings);
  const hit = nearest(app.allHits().map((h) => ({ start: h.start, end: Math.min(h.end, h.start + longest) })));
  const best = listed && (!hit || far(listed) <= far(hit)) ? listed : hit;
  if (best && far(best) < 0.12 * app.sampleRate) app.select(best);
  else app.select({ start: frame, end: frame + longest });
}

/** Put on another look. Everything else, playback included, carries on. */
function wear(next: Look): void {
  typing.active?.cancel();
  shown = null;
  root?.remove();
  palettes.close();
  look = next;
  view.big = look.big;
  document.documentElement.dataset.look = look.id;
  screen.style.width = `${look.w}px`;
  screen.style.height = `${tall()}px`;
  fit();
  root = el('div', '', null);
  root.id = 'desk';
  menubar.after(root);
  shown = look.build(root, desk, screen);
  if (app.source) tell('source');
  for (const what of ['selection', 'params', 'transport', 'pen', 'extras'] as const) tell(what);
  // the plugin's window takes its shape
  host?.shape(look.w, tall());
}
let root: HTMLElement | null = null;
function choose(next: Look): void {
  if (next === look) return;
  wear(next);
  if (!keepLook(next)) say('This browser would not remember the look.');
}

/** Down and up again, like the button it is: the host may be recording it. */
function press(h: Host, e?: PointerEvent): void {
  h.catch(true);
  const up = (): void => h.catch(false);
  if (e?.isTrusted) window.addEventListener('pointerup', up, { once: true });
  else setTimeout(up, 80);
}
function step(dir: 1 | -1): void {
  if (app.stepEnding(dir)) shown?.wave.reveal();
  else say(app.endings.length ? 'That was the last one.' : 'Nothing of that kind found in this one: drag across the part to repeat.');
}
function audition(): void {
  if (app.live.playing && app.auditioning) app.stop();
  else void app.audition();
}

app.onError = fail;
app.onChange = (what: Change) => {
  tell(what);
  if (what !== 'rendered' && what !== 'transport') save();
};

// ------------------------------------------------------------------ menus
interface Item {
  label?: string;
  key?: string;
  action?: () => void;
  checked?: boolean;
  /** a row of colours in place of a key */
  chips?: string[];
  disabled?: boolean;
}
const SEP: Item = {};
const mac = /Mac|iPhone|iPad/.test(navigator.platform);
const cmd = mac ? '⌘' : 'Ctrl+';
const MENUS: { title: string; items: () => Item[] }[] = [
  { title: 'ECHOLALIA', items: () => [{ label: 'About ECHOLALIA…', action: about }] },
  {
    title: host ? 'Word' : 'File',
    items: () => host ? [
      { label: host.extras.hold ? 'Say it' : 'Catch', key: 'C', action: () => press(host) },
      { label: 'Hold this word', key: 'H', checked: host.extras.hold, action: () => host.setExtra('hold', !host.extras.hold) },
      SEP,
      { label: 'Save settings as a preset…', action: () => void presets.save() },
      { label: 'Delete this preset…', action: () => void presets.remove(), disabled: !presets.removable },
    ] : [
      { label: 'Load a recording…', key: 'O', action: chooseFile },
      { label: recorder ? 'Stop recording' : 'Record', key: 'R', action: () => void record() },
      { label: 'Load the demo singer', action: demo },
      { label: 'Load the demo drums', action: drumDemo },
      SEP,
      { label: 'Export WAV…', key: 'E', action: () => void exportDialog() },
      { label: 'Save settings as a preset…', action: () => void presets.save() },
      { label: 'Delete this preset…', action: () => void presets.remove(), disabled: !presets.removable },
    ],
  },
  {
    title: 'Edit',
    items: () => [
      { label: 'Undo', key: `${cmd}Z`, action: undo, disabled: !app.canUndo },
      { label: 'Redo', key: `${cmd}⇧Z`, action: redo, disabled: !app.canRedo },
      SEP,
      { label: 'Next place', key: ']', action: () => step(1) },
      { label: 'Previous place', key: '[', action: () => step(-1) },
      { label: 'Clear holds and rests', disabled: app.params.steps.every((s) => s === 'note'), action: () => app.set({ steps: expandSteps([]) }) },
      { label: 'Select everything', action: () => app.select({ start: 0, end: app.frames }) },
      SEP,
      { label: 'Zoom to the fragment', key: 'Z', action: () => shown?.wave.focusSelection() },
      { label: 'Zoom out to everything', key: '⇧Z', action: () => shown?.wave.fit() },
    ],
  },
  {
    title: 'Play',
    items: () => [
      { label: app.live.playing && !app.auditioning ? 'Stop' : 'Play', key: 'Space', action: () => app.toggle() },
      { label: 'Hear the fragment', key: 'A', action: audition },
      { label: 'Loop the cascade', key: 'L', checked: app.looping, action: () => app.setLooping(!app.looping) },
      ...(host ? [] : [{ label: 'Trim silence at the start', checked: app.trim, action: () => desk.toggleTrim() }]),
      { label: 'Tap the tempo', key: 'T', action: () => tapper.tap(), disabled: !!host?.hostTempo },
      { label: 'Find the tempo', action: () => void findTempo(), disabled: !!host },
    ],
  },
  {
    title: 'Look',
    items: () => [
      ...LOOKS.map((l) => ({ label: l.name, checked: l === look, action: () => choose(l) })),
    ],
  },
  {
    title: 'Colours',
    items: () => [
      ...palettes.lib.all().map((p) => ({ label: p.name, checked: p.id === palettes.lib.selectedId, chips: palettes.chips(p.id), action: () => palettes.select(p.id) })),
      SEP,
      { label: 'Next palette', ...(host ? {} : { key: 'C' }), action: nextPalette },
      { label: 'Customise…', action: () => palettes.customise(screen) },
    ],
  },
  { title: 'Help', items: () => [{ label: 'How to…', key: '?', action: help }, { label: 'Keys…', action: keys }, { label: 'Source code', action: () => window.open(REPO, '_blank', 'noopener') }] },
];
function nextPalette(): void {
  // the mouths come in their own
  if (!shown?.repaint) return;
  say(`Colours: ${palettes.next()}.`);
}
function undo(): void {
  if (!app.undo()) say('Nothing to undo.');
}
function redo(): void {
  if (!app.redo()) say('Nothing to redo.');
}

let openMenu: { el: HTMLDivElement; drop: HTMLDivElement } | null = null;
function closeMenu(): void {
  openMenu?.el.classList.remove('open');
  openMenu?.drop.remove();
  openMenu = null;
}
for (const [i, m] of MENUS.entries()) {
  const me = el('div', `menu ${i ? m.title.toLowerCase() : 'logo'}`, menubar, undefined, m.title);
  const drop = (): void => {
    closeMenu();
    me.classList.add('open');
    const d = el('div', 'dropdown', me);
    d.setAttribute('role', 'menu');
    d.addEventListener('pointerdown', (e) => e.stopPropagation());
    for (const it of m.items()) {
      if (!it.label) {
        el('div', 'sep', d);
        continue;
      }
      const row = el('div', `item${it.checked ? ' checked' : ''}${it.disabled ? ' disabled' : ''}`, d);
      row.setAttribute('role', 'menuitem');
      el('span', '', row, undefined, it.label);
      if (it.chips) {
        const chips = el('span', 'chips', row);
        for (const c of it.chips) el('i', '', chips).style.background = c;
      }
      if (it.key) el('span', 'key', row, undefined, it.key);
      row.addEventListener('pointerup', (e) => {
        e.stopPropagation();
        if (it.disabled) return;
        closeMenu();
        it.action?.();
      });
    }
    openMenu = { el: me, drop: d };
  };
  me.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    if (openMenu?.el === me) closeMenu();
    else drop();
  });
  me.addEventListener('pointerenter', () => openMenu && openMenu.el !== me && drop());
}
const statusEl = el('div', 'status', menubar, undefined, GREETING);
statusEl.setAttribute('role', 'status');
window.addEventListener('pointerdown', () => closeMenu());
installTooltips(screen, () => view.scale);

function about(): void {
  void alertDialog(
    screen,
    `<b>ECHOLALIA</b>${host ? ` ${host.version}` : ''}<br>Echolalia: saying again what was just said. Pick the end of a word and it sings on: falling, climbing, or whatever you draw.<br><br>Every repetition is made from the original fragment, never from the repetition before it. ${host ? 'Nothing leaves this computer.' : 'Your recording is never changed, and nothing leaves this browser.'}<br><br>From the Slop Factory. <a href="${REPO}" target="_blank" rel="noopener">Source code</a>`,
  );
}
const HOW_TO_CATCH = `<b>How to</b><br>
    1. Play the song. The waveform shows the last bar, and the last sound in it is repeated from the next bar line on.<br>
    2. Click another sound in the waveform, or drag across it: that one is kept, and repeated in every bar. HOLD off: it listens for the last one again. WHEN says how long a round is. It can also wait for the end of PHRASES, for drum HITS, or only for you, BY HAND. CATCH works in all of them. So do its automation, and any MIDI note.<br>
    3. A snare can set off the voice: put the plugin on the voice, send the snare to its sidechain, choose HITS and LISTEN TO: SIDECHAIN.<br>
    4. What HOLD keeps is saved with the song. UNDER: STOPS silences the track under the repetitions.<br>
    5. Try the presets, then drag the repetitions up and down to write your own melody.<br>
    6. Tired of this face? There are others under Look.<br><br>
    The tempo comes from the host. KEY is found by listening for a while, or set it yourself.<br>
    For the repetitions alone, on a bus of their own, turn MIX all the way to the right.`;
function help(): void {
  void openDialog(
    screen,
    host ? HOW_TO_CATCH : `<b>How to</b><br>
    1. LOAD, RECORD or drop in a recording. ECHOLALIA listens for held syllables and picks one.<br>
    2. Not the right one? Step through them with ◀ ▶, or drag across the waveform. HEAR IT plays just that piece.<br>
    3. Press Space. It loops while you work, and every change is heard at once.<br>
    4. Try the presets, then drag the repetitions up and down to write your own melody. DRAW VOLUME does the same for loudness; DRAW RHYTHM holds notes and makes rests.<br>
    5. Drums? Change WORDS to SNARES (or KICKS, HATS), press FIND for the tempo, and try the presets marked DRUMS.<br>
    6. EXPORT. The cascade may run on past the end of the recording: so does the file.<br>
    7. Tired of this face? There are others under Look.<br><br>
    TAPE changes speed with pitch. STRETCH does not. For one voice or one instrument leave the method on AUTO.`,
    [{ label: 'OK', value: true, isDefault: true }],
    true,
    undefined,
    400,
  );
}
function keys(): void {
  const rows: [string, string][] = [
    ...(host ? [['C, H', 'Catch, hold'] as [string, string]] : []),
    ['Space', 'Play, stop'],
    ['A', 'Hear the fragment'],
    ['[ and ]', 'Previous, next syllable or hit'],
    ['V', 'Draw pitch, volume or rhythm'],
    ...(host || !shown?.repaint ? [] : [['C', 'Next colours'] as [string, string]]),
    ['L', 'Loop on, off'],
    ['T', 'Tap the tempo'],
    ...(host ? [] : [['O, R, E', 'Load, record, export'] as [string, string]]),
    ['Z, Shift+Z', 'Zoom to the fragment, to everything'],
    [`${cmd}Z`, 'Undo (with Shift: redo)'],
    ['Arrows', 'Move the fragment, a note or a value: whichever was clicked last'],
  ];
  void alertDialog(screen, `<b>Keys</b><table>${rows.map(([k, v]) => `<tr><td style="padding-right:12px;white-space:nowrap">${k}</td><td>${v}</td></tr>`).join('')}</table>`);
}

// ------------------------------------------------------------------ hands
// one drag is one undo step; so is a run of wheel ticks or arrow presses
let lifted: number | undefined;
/** The hand is up, and everything that answers to it has done so. */
function handUp(): void {
  if (lifted === undefined) return;
  window.clearTimeout(lifted);
  lifted = undefined;
  app.endGesture();
}
window.addEventListener('pointerdown', () => (handUp(), app.beginGesture()), true);
for (const event of ['pointerup', 'pointercancel']) window.addEventListener(event, () => (handUp(), (lifted = window.setTimeout(handUp, 0))), true);
let settle: number | undefined;
function coalesce(): void {
  if (settle === undefined) app.beginGesture();
  window.clearTimeout(settle);
  settle = window.setTimeout(settled, 600);
}
function settled(): void {
  if (settle === undefined) return;
  window.clearTimeout(settle);
  settle = undefined;
  app.endGesture();
}
const HELD = '.range, .num, canvas';
window.addEventListener('wheel', (e) => (e.target as HTMLElement).closest?.('.range, .num') && coalesce(), { capture: true, passive: true });
window.addEventListener('keydown', (e) => /^Arrow/.test(e.key) && !typing.active && (e.target as HTMLElement).closest?.(HELD) && coalesce(), true);

const KEYS: Record<string, () => void> = {
  a: audition,
  ...(host ? { c: () => press(host), h: () => host.setExtra('hold', !host.extras.hold) } : { c: nextPalette, o: chooseFile, r: () => void record(), e: () => void exportDialog() }),
  l: () => app.setLooping(!app.looping),
  t: () => tapper.tap(),
  v: () => desk.draw(NEXT_PEN[desk.pen.mode]),
  z: () => shown?.wave.focusSelection(),
  Z: () => shown?.wave.fit(),
  '[': () => step(-1),
  ']': () => step(1),
  '?': help,
  Escape: closeMenu,
};
window.addEventListener('keydown', (e) => {
  if (dialogOpen()) {
    if (e.key === 'Escape') closeDialog();
    return;
  }
  if (isTransportKey(e)) {
    e.preventDefault();
    if (!e.repeat) app.toggle();
    return;
  }
  if (e.target instanceof HTMLInputElement || typing.active) return;
  const k = e.key.toLowerCase();
  if ((e.metaKey || e.ctrlKey) && !e.altKey) {
    if (k !== 'z' && k !== 'y') return;
    e.preventDefault();
    settled();
    if (k === 'y' || e.shiftKey) redo();
    else undo();
    return;
  }
  if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
  const act = KEYS[e.key] ?? KEYS[k];
  if (!act) return;
  e.preventDefault();
  act();
});

// ------------------------------------------------------------------ drag and drop
let depth = 0;
window.addEventListener('dragenter', (e) => {
  e.preventDefault();
  if (host) return;
  depth++;
  screen.classList.add('dropping');
});
window.addEventListener('dragleave', () => {
  depth = Math.max(0, depth - 1);
  if (!depth) screen.classList.remove('dropping');
});
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  depth = 0;
  screen.classList.remove('dropping');
  const f = host ? null : e.dataTransfer?.files[0];
  if (f) void f.arrayBuffer().then((b) => open(b, f.name), fail);
});

// ------------------------------------------------------------------ start
async function restore(): Promise<void> {
  const mine = ++loading;
  app.preset = presets.find(saved ? saved.presetId : FACTORY_PRESETS[0]!.id);
  if (saved?.source) {
    try {
      const kept = await storedSource(saved.source);
      if (kept) {
        const s = await decodeSample(kept.bytes, kept.name, LIMITS);
        if (mine !== loading) return;
        show({ sampleRate: s.sampleRate, channels: s.channels.slice(0, 2) }, saved.name, saved.selection);
        sourceId = saved.source;
        save();
        return;
      }
    } catch {
      /* fall through to the demo */
    }
    if (mine !== loading) return;
    say('The last recording is no longer stored in this browser. Here is the demo.', 10);
    demo();
    return;
  }
  if (saved?.name === DRUMS_NAME) show(demoDrums(), DRUMS_NAME, saved.selection);
  else show(demoVoice(), DEMO_NAME, saved?.selection);
}
wear(look);
if (host) {
  app.onSelect = () => {
    // what somebody picks is what they want to hear, and not the next thing that comes along
    const { extras } = host;
    if (extras.hold || !extras.listen || extras.when === 'hand') return;
    host.setExtra('hold', true);
    say(extras.when === 'bars' ? 'Kept: this sound comes back in every round. HOLD off: it listens for the last one again.' : 'Kept: this is what it says from now on. HOLD off: it listens again.', 12);
  };
  let wasDeaf = false;
  host.start({
    params: (p) => app.adopt(p),
    take: (audio, name, selection) => {
      show(audio, name, clampFragment(selection, audio.channels[0]!.length, audio.sampleRate));
      if (name !== DEMO_NAME && !(host.extras.listen && host.extras.when !== 'hand')) say('Caught. Change what you like, then press PLAY; HOLD keeps this word.', 8);
    },
    extras: () => {
      tell('extras');
      if (deaf(host) && !wasDeaf) say('Nothing is connected to the sidechain yet: choose a track for it in the host.', 12);
      wasDeaf = deaf(host);
    },
    session: (id) => {
      app.preset = presets.find(id) ?? null;
      app.onChange('preset');
    },
  });
} else void restore();

function frame(): void {
  shown?.draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

declare global {
  interface Window {
    /** for the browser tests, and for the curious */
    echolalia: App;
  }
}
window.echolalia = app;
