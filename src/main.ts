/** ECHOLALIA: the page. Builds the screen, connects it to the App, and looks after files. */
import './ui/style.css';
import { fileName, slug } from '@slopfactory/core/export';
import { decodeSample } from '@slopfactory/core/sampler';
import { App, type Change, type Listen } from './app/app';
import { Host, type Extras } from './app/host';
import { keepSource, loadSession, saveSession, storedSource } from './app/session';
import type { ExportWhat } from './audio/protocol';
import { LivePlayer } from './audio/live';
import { Recorder } from './audio/recorder';
import { Renderer } from './audio/renderer';
import { encodeWav24, type BitDepth } from './audio/wav';
import { boot, clampFragment, DEFAULT_PARAMS, expandSteps, FACTORY_PRESETS, type Audio, type Fragment } from './engine';
import { engineBytes } from './engine/bytes';
import { demoDrums, demoVoice } from './engine/demo';
import { OutPanel, PitchPanel, ShapePanel, TimePanel } from './ui/controls';
import { alertDialog, closeDialog, dialogOpen, openDialog } from './ui/dialogs';
import { el, esc, setTip, view } from './ui/dom';
import { EchoView, type DrawMode } from './ui/echoView';
import { GemSelect } from './ui/gemSelect';
import { Palettes } from './ui/palette';
import { PresetsPanel } from './ui/presetsPanel';
import { installTooltips } from './ui/tooltip';
import { isTransportKey } from './ui/transportKey';
import { WaveView } from './ui/waveView';
import { WhenPanel } from './ui/whenPanel';
import { Button, MWindow, NumBox, typing } from './ui/widgets';

const W = 880;
/** the plugin has one more window */
const EXTRA_H = 64;
const REPO = 'https://github.com/clickysteve/echolalia';
const MB = 1024 * 1024;
const LIMITS = { maxBytes: 250 * MB, maxSeconds: 600 };
const DEMO_NAME = 'Today (demo)';
const DRUMS_NAME = 'Two bars (demo)';

await boot(engineBytes());
/** null on the web */
const host = await Host.connect();
const H = 470 + (host ? EXTRA_H : 0);
/** where the windows under WORD begin */
const BELOW = H - 297;
const GREETING = host ? 'Press play in the song. The last sound in each bar is repeated. Click one in the waveform to repeat that instead.' : 'Pick the end of a word. Press Space.';

// ------------------------------------------------------------------ screen
const palettes = new Palettes();
const stage = el('div', '', document.body);
stage.id = 'stage';
const screen = el('div', '', stage);
screen.id = 'screen';
screen.style.width = W + 'px';
screen.style.height = H + 'px';
function fit(): void {
  const s = Math.min(window.innerWidth / W, window.innerHeight / H);
  view.scale = s;
  screen.style.transform = `scale(${s})`;
  screen.style.left = Math.max(0, Math.round((window.innerWidth - W * s) / 2)) + 'px';
  screen.style.top = Math.max(0, Math.round((window.innerHeight - H * s) / 2)) + 'px';
}
window.addEventListener('resize', fit);
fit();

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
  if (app.source) saveSession({ listen: app.listen, source: sourceId, name: app.name, selection: app.selection, params: app.params, presetId: app.preset?.id ?? null });
}
window.addEventListener('pagehide', saveNow);

// ------------------------------------------------------------------ recording
let recorder: Recorder | null = null;
let recordingAsked = false;

async function record(): Promise<void> {
  if (recorder) return stopRecording();
  if (recordingAsked) return;
  recordingAsked = true;
  app.stop();
  try {
    recorder = await Recorder.start(stopRecording);
    say('Recording. Press RECORD again to stop.', 600);
  } catch (e) {
    const denied = e instanceof DOMException && e.name === 'NotAllowedError';
    fail(denied ? 'The browser was not allowed to use the microphone.' : e instanceof DOMException && e.name === 'NotFoundError' ? 'No microphone was found.' : e);
  } finally {
    recordingAsked = false;
    updateToolbar();
  }
}
function stopRecording(): void {
  const r = recorder;
  recorder = null;
  updateToolbar();
  const audio = r?.stop();
  if (!audio) return;
  const mine = ++loading;
  const now = new Date();
  const name = `Take ${now.toLocaleDateString('en-CA')} ${String(now.getHours()).padStart(2, '0')}.${String(now.getMinutes()).padStart(2, '0')}`;
  show(audio, name);
  say(`Recorded ${(audio.channels[0]!.length / audio.sampleRate).toFixed(1)} seconds.`);
  void keep(encodeWav24(audio.channels, audio.sampleRate).buffer as ArrayBuffer, `${name}.wav`, mine);
}

// ------------------------------------------------------------------ export
const exportChoice: { what: ExportWhat; bits: BitDepth } = { what: 'mix', bits: 24 };

async function exportDialog(): Promise<void> {
  if (!app.source) return;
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
      row('bits', 'Quality', [
        [16, '16 BIT'],
        [24, '24 BIT'],
      ]);
      const note = el('div', '', box, undefined, 'REPETITIONS ONLY starts at the first repetition. IN PLACE has the silence before it too, so it lines up with the recording on a track of its own. All at the sample rate of the recording.');
      note.style.fontSize = '9px';
    },
    396,
  );
  if (ok) await doExport();
}

async function doExport(): Promise<void> {
  say('Exporting…', 60);
  try {
    const { what, bits } = exportChoice;
    const { bytes, seconds } = await app.export(what, bits);
    const name = fileName([slug(app.name) || 'recording', 'echolalia', slug(app.preset?.name ?? ''), what === 'cascade' ? 'repeats' : what === 'stem' ? 'repeats-in-place' : ''], 'wav');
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

// ------------------------------------------------------------------ WORD
const word = new MWindow(screen, { title: 'WORD', role: 'word', x: 4, y: 19, w: 872, h: 150 });
const wave = new WaveView(word.body, [5, 24, 860, 104], app, { zoomed: () => {}, ...(host ? { picks: pick, place: () => host.place, around: () => (host.extras.when === 'bars' ? host.around : -1) } : {}) });
const tool = (x: number, w: number, text: string, tip: string, onPress: (ev: PointerEvent) => void, cls = 'small'): Button => new Button(word.body, [x, 4, w, 16], text, { tip, cls, onPress });
const ms = (frames: number): number => (frames / app.sampleRate) * 1000;
const fromMs = (v: number): number => Math.round((v / 1000) * app.sampleRate);

let recordButton: Button | null = null;
/** the plugin's own controls, following the host */
let updateExtras = (): void => {};
if (host) catchControls(host);
else {
  tool(5, 52, 'LOAD…', 'Open a recording: WAV, AIFF, MP3, FLAC, OGG, M4A… or drop one anywhere. It is never changed. Key: O', chooseFile);
  recordButton = tool(60, 74, 'RECORD', 'Record from the microphone. Press again to stop. Key: R', () => void record(), 'small rec');
  tool(137, 42, 'DEMO', 'The built-in singer. Again: the built-in drummer.', () => (app.name === DEMO_NAME ? drumDemo() : demo()));
}
/** Where the page loads and records, the plugin catches. */
function catchControls(h: Host): void {
  let wasDeaf = false;
  const catchButton = tool(5, 70, 'CATCH', 'Take the end of the word that was just sung, and set its cascade off. The host can press it too: automate CATCH, or send any MIDI note. Key: C', (e) => press(h, e));
  const hold = tool(78, 40, 'HOLD', 'Keep this word: from now on every CATCH says it again, at once. It is saved with the song. Key: H', () => h.setExtra('hold', !h.extras.hold));
  const what = new GemSelect(word.body, [121, 4, 70, 16], {
    label: 'What to catch',
    tip: 'LAST WORD listens back for the last held syllable, so a late finger still catches it. LAST HIT does that with drums. JUST NOW takes exactly what came before. In BARS: the last sound of any kind in each round, the last drum hit (WHEN says which drum), or exactly the end.',
    options: [
      { value: 'word', label: 'LAST WORD' },
      { value: 'hit', label: 'LAST HIT' },
      { value: 'now', label: 'JUST NOW' },
    ],
    onChange: (v) => h.setExtra('find', v as Extras['find']),
  });
  el('div', 'label', word.body, [620, 8], 'UP TO');
  const longest = new NumBox(word.body, [647, 4, 46, 16], { label: 'Longest catch', tip: 'The longest piece that CATCH takes, in milliseconds. Drag or type.', min: 20, max: 2000, pxPerUnit: 1, get: () => Math.round(h.extras.longest), set: (v) => h.setExtra('longest', v), format: (v) => `${v} ms` });
  const beat = tool(697, 44, 'ON BEAT', 'The first repetition waits for the grid of the song (the note length in TIME). Off: it keeps the rhythm of the word. In BARS, for a sound that you keep: it is repeated from the bar line on. Off: from where it is in the bar.', () => h.setExtra('beat', !h.extras.beat));
  updateExtras = () => {
    const { extras } = h;
    catchButton.text = extras.hold ? 'SAY IT' : 'CATCH';
    hold.on = extras.hold;
    const round = extras.listen && extras.when === 'bars';
    what.setOptions([
      { value: 'word', label: round ? 'LAST SOUND' : 'LAST WORD' },
      { value: 'hit', label: 'LAST HIT' },
      { value: 'now', label: round ? 'THE END' : 'JUST NOW' },
    ]);
    what.value = extras.find;
    // a hit on this track is itself what is caught
    what.el.classList.toggle('off', extras.hold || (extras.listen && extras.when === 'hits' && extras.source === 'track'));
    longest.update();
    // in BARS what it finds comes back on the line in any case; what one keeps, where it was
    beat.text = round ? 'ON LINE' : 'ON BEAT';
    beat.on = extras.beat || (round && !extras.hold);
    beat.el.classList.toggle('off', round && !extras.hold);
    time.update();
    when?.update();
    const deaf = extras.listen && extras.source === 'side' && (extras.when === 'phrases' || extras.when === 'hits') && !h.sidechain;
    if (deaf && !wasDeaf) say('Nothing is connected to the sidechain yet: choose a track for it in the host.', 12);
    wasDeaf = deaf;
  };
}
/** Down and up again, like the button it is: the host may be recording it. */
function press(h: Host, e?: PointerEvent): void {
  h.catch(true);
  const up = (): void => h.catch(false);
  if (e?.isTrusted) window.addEventListener('pointerup', up, { once: true });
  else setTimeout(up, 80);
}
tool(196, 18, '◀', 'The previous one. Key: [', () => step(-1));
const listenFor = new GemSelect(word.body, [213, 4, 56, 16], {
  label: 'Listen for',
  tip: 'What ECHOLALIA looks for in the recording. WORDS: the held end of each syllable. HITS: every drum hit. Or only the KICKS, SNARES (claps and rims too) or HATS.',
  options: [
    { value: 'words', label: 'WORDS' },
    { value: 'hits', label: 'ALL HITS' },
    { value: 'kick', label: 'KICKS' },
    { value: 'snare', label: 'SNARES' },
    { value: 'hat', label: 'HATS' },
  ],
  onChange: (v) => {
    const n = app.setListen(v as Listen);
    wave.reveal();
    say(n ? `Found ${n}. Step through them with [ and ].${v === 'words' ? '' : ' The presets marked DRUMS are made for them.'}` : 'None of those in this recording.', 10);
  },
});
tool(268, 18, '▶', 'The next one. Key: ]', () => step(1));
el('div', 'label', word.body, [293, 8], 'START');
const startBox = new NumBox(word.body, [319, 4, 54, 16], { label: 'Fragment start', tip: 'Where the fragment starts, in milliseconds. Drag or type.', min: 0, max: LIMITS.maxSeconds * 1000, pxPerUnit: 1, get: () => Math.round(ms(app.selection.start)), set: (v) => moveStart(fromMs(v)), format: (v) => `${v} ms` });
el('div', 'label', word.body, [382, 8], 'LENGTH');
const lengthBox = new NumBox(word.body, [414, 4, 54, 16], { label: 'Fragment length', tip: 'How long the fragment is, in milliseconds. Drag or type.', min: 10, max: 10_000, pxPerUnit: 1, get: () => Math.round(ms(app.selection.end - app.selection.start)), set: (v) => app.select({ start: app.selection.start, end: app.selection.start + fromMs(v) }), format: (v) => `${v} ms` });
const snapButton = tool(477, 40, 'SNAP', 'Cut at zero crossings, for cleaner edges.', () => {
  wave.snap = !wave.snap;
  updateToolbar();
});
const hear = tool(534, 78, 'HEAR IT', 'Play the fragment by itself. Key: A', () => audition());
tool(746, 20, '−', 'Zoom out', () => wave.zoom(1 / 0.6));
tool(765, 20, '+', 'Zoom in', () => wave.zoom(0.6));
tool(788, 40, 'ZOOM', 'Zoom in on the fragment. Key: Z', () => wave.focusSelection());
tool(827, 38, 'ALL', 'Show the whole recording. Shift + Z', () => wave.fit());
const nameLabel = el('div', 'label', word.body, [622, 8], '');
Object.assign(nameLabel.style, { width: '118px', overflow: 'hidden', textOverflow: 'ellipsis' });
nameLabel.classList.toggle('hidden', !!host);

function moveStart(start: number): void {
  const len = app.selection.end - app.selection.start;
  const s = Math.max(0, Math.min(app.frames - len, start));
  app.select({ start: s, end: s + len });
}
/** In the plugin, a click takes the word or hit that is there or right next to it; where there is none, what follows the click. */
function pick(frame: number): void {
  const longest = fromMs(host!.extras.longest);
  const far = (f: Fragment): number => Math.max(f.start - frame, frame - f.end, 0);
  const nearest = (all: Fragment[]): Fragment | undefined => [...all].sort((a, b) => far(a) - far(b))[0];
  const listed = nearest(app.endings);
  const hit = nearest(app.allHits().map((h) => ({ start: h.start, end: Math.min(h.end, h.start + longest) })));
  const best = listed && (!hit || far(listed) <= far(hit)) ? listed : hit;
  if (best && far(best) < fromMs(120)) app.select(best);
  else app.select({ start: frame, end: frame + longest });
}
function step(dir: 1 | -1): void {
  if (app.stepEnding(dir)) wave.reveal();
  else say(app.endings.length ? 'That was the last one.' : 'Nothing of that kind found in this one: drag across the part to repeat.');
}
function audition(): void {
  if (app.live.playing && app.auditioning) app.stop();
  else void app.audition();
}

// ------------------------------------------------------------------ the other windows
const when = host && new WhenPanel(screen, [4, 173, 872, 60], host);
const echoWin = new MWindow(screen, { title: 'ECHO', role: 'cascade', x: 4, y: BELOW, w: 640, h: 158 });
const facts = el('div', 'facts', echoWin.el);
const echo = new EchoView(echoWin.body, [1, 1, 636, 138], app, facts);
const modes = ([
  ['pitch', 'DRAW PITCH', 'Dragging in ECHO changes the notes. Key: V'],
  ['level', 'DRAW VOLUME', 'Dragging in ECHO changes how loud each repetition is. All the way down is a rest. Key: V'],
  ['step', 'DRAW RHYTHM', 'Clicking in ECHO turns a note into a hold (the note before it goes on), then a rest, then a note again. Drag to do several. Key: V'],
] as const).map(([mode, text, tip], i) => ({ mode, button: new Button(echoWin.el, [66 + i * 61, 2, 62, 12], text, { tip, cls: 'drawmode', onPress: () => draw(mode) }) }));
function draw(mode: DrawMode): void {
  echo.mode = mode;
  for (const m of modes) m.button.on = m.mode === mode;
}
draw('pitch');
const presets = new PresetsPanel(screen, [648, BELOW, 228, 158], app, (m) => say(m, 10));
const time = new TimePanel(screen, [222, H - 135, 206, 131], app, { findTempo: host ? null : () => void findTempo(), hostTempo: () => !!host?.hostTempo });
const pitch = new PitchPanel(screen, [4, H - 135, 214, 131], app);
const out = new OutPanel(screen, [648, H - 135, 228, 131], app, { exportDialog: host ? null : () => void exportDialog() });
const panels = [pitch, time, new ShapePanel(screen, [432, H - 135, 212, 131], app), out];
palettes.onChange = () => {
  for (const v of [wave, echo, out]) v.repaint();
};

async function findTempo(): Promise<void> {
  try {
    const bpm = await app.findTempo();
    say(bpm === null ? 'No steady beat found. Tap it in with T.' : `${bpm} BPM. If that is half or double what you feel, tap it in with T.`, 10);
  } catch (e) {
    fail(e);
  }
}

function updateToolbar(): void {
  startBox.update();
  lengthBox.update();
  listenFor.value = app.listen;
  snapButton.on = wave.snap;
  hear.on = app.live.playing && app.auditioning;
  if (recordButton) {
    recordButton.on = !!recorder;
    if (!recorder) recordButton.text = 'RECORD';
  }
  if (nameLabel.textContent !== app.name) {
    nameLabel.textContent = app.name;
    setTip(nameLabel, app.name);
  }
}

app.onError = fail;
app.onChange = (what: Change) => {
  if (what === 'source') wave.loaded();
  if (what === 'source' || what === 'params' || what === 'preset') {
    for (const p of panels) p.update();
    presets.update();
  }
  if (what === 'source' || what === 'selection' || what === 'transport') updateToolbar();
  if (what === 'transport' || what === 'source') out.transport();
  if (what === 'rendered') pitch.retune();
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
    ] : [
      { label: 'Load a recording…', key: 'O', action: chooseFile },
      { label: recorder ? 'Stop recording' : 'Record', key: 'R', action: () => void record() },
      { label: 'Load the demo singer', action: demo },
      { label: 'Load the demo drums', action: drumDemo },
      SEP,
      { label: 'Export WAV…', key: 'E', action: () => void exportDialog() },
      { label: 'Save settings as a preset…', action: () => void presets.save() },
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
    ],
  },
  {
    title: 'Play',
    items: () => [
      { label: app.live.playing && !app.auditioning ? 'Stop' : 'Play', key: 'Space', action: () => app.toggle() },
      { label: 'Hear the fragment', key: 'A', action: audition },
      { label: 'Loop the cascade', key: 'L', checked: app.looping, action: () => app.setLooping(!app.looping) },
      { label: 'Tap the tempo', key: 'T', action: () => time.tap(), disabled: !!host?.hostTempo },
      { label: 'Find the tempo', action: () => void findTempo(), disabled: !!host },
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
  const me = el('div', 'menu' + (i ? '' : ' logo'), menubar, undefined, m.title);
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
    1. Play the song. WORD shows the last bar, and the last sound in it is repeated from the next bar line on.<br>
    2. Click another sound in the waveform, or drag across it: that one is kept, and repeated in every bar. HOLD off: it listens for the last one again. WHEN says how long a round is. It can also wait for the end of PHRASES, for drum HITS, or only for you, BY HAND. CATCH works in all of them. So do its automation, and any MIDI note.<br>
    3. A snare can set off the voice: put the plugin on the voice, send the snare to its sidechain, choose HITS and LISTEN TO: SIDECHAIN.<br>
    4. What HOLD keeps is saved with the song. UNDER: STOPS silences the track under the repetitions.<br>
    5. Try the presets, then drag the shapes in ECHO up and down to write your own melody.<br><br>
    The tempo comes from the host. KEY is found by listening for a while, or set it yourself.<br>
    For the repetitions alone, on a bus of their own, turn MIX all the way to the right.`;
function help(): void {
  void openDialog(
    screen,
    host ? HOW_TO_CATCH : `<b>How to</b><br>
    1. LOAD, RECORD or drop in a recording. ECHOLALIA listens for held syllables and picks one.<br>
    2. Not the right one? Step through them with ◀ ▶, or drag across the waveform. HEAR IT plays just that piece.<br>
    3. Press Space. It loops while you work, and every change is heard at once.<br>
    4. Try the presets, then drag the shapes in ECHO up and down to write your own melody. DRAW VOLUME does the same for loudness; DRAW RHYTHM holds notes and makes rests.<br>
    5. Drums? Change WORDS to SNARES (or KICKS, HATS), press FIND for the tempo, and try the presets marked DRUMS.<br>
    6. EXPORT. The cascade may run on past the end of the recording: so does the file.<br><br>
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
    ['V', 'Draw pitch, volume or rhythm in ECHO'],
    ...(host ? [] : [['C', 'Next colours'] as [string, string]]),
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
  t: () => time.tap(),
  v: () => draw(({ pitch: 'level', level: 'step', step: 'pitch' } as const)[echo.mode]),
  z: () => wave.focusSelection(),
  Z: () => wave.fit(),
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
if (host) {
  app.onSelect = () => {
    // what somebody picks is what they want to hear, and not the next thing that comes along
    const { extras } = host;
    if (extras.hold || !extras.listen || extras.when === 'hand') return;
    host.setExtra('hold', true);
    say(extras.when === 'bars' ? 'Kept: this sound comes back in every round. HOLD off: it listens for the last one again.' : 'Kept: this is what it says from now on. HOLD off: it listens again.', 12);
  };
  host.start({
    params: (p) => app.adopt(p),
    take: (audio, name, selection) => {
      show(audio, name, clampFragment(selection, audio.channels[0]!.length, audio.sampleRate));
      if (name !== DEMO_NAME && !(host.extras.listen && host.extras.when !== 'hand')) say('Caught. Change what you like, then press PLAY; HOLD keeps this word.', 8);
    },
    extras: () => updateExtras(),
    session: (id) => {
      app.preset = presets.find(id) ?? null;
      app.onChange('preset');
    },
  });
  updateExtras();
} else void restore();
updateToolbar();
out.transport();
// the canvases draw text: draw again once the fonts are here (the loop below does)
void Promise.all([document.fonts.load('10px Tiny5'), document.fonts.load('7px Silkscreen')]);

function frame(): void {
  wave.draw();
  echo.draw();
  out.draw();
  when?.draw();
  if (recorder && recordButton) recordButton.text = `STOP ${recorder.seconds.toFixed(1)}`;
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
