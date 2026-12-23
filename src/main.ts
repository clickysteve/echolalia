/** ECHOLALIA: the page. Builds the screen, connects it to the App, and looks after files. */
import './ui/style.css';
import { fileName, slug } from '@slopfactory/core/export';
import { decodeSample } from '@slopfactory/core/sampler';
import { App, type Change } from './app/app';
import { Host } from './app/host';
import { keepSource, loadSession, saveSession, storedSource } from './app/session';
import type { ExportWhat } from './audio/protocol';
import { LivePlayer } from './audio/live';
import { Recorder } from './audio/recorder';
import { Renderer } from './audio/renderer';
import { encodeWav24, type BitDepth } from './audio/wav';
import { boot, clampFragment, DEFAULT_PARAMS, FACTORY_PRESETS, type Audio, type Fragment } from './engine';
import { engineBytes } from './engine/bytes';
import { demoVoice } from './engine/demo';
import { alertDialog, closeDialog, dialogOpen, openDialog } from './ui/dialogs';
import { el, esc, setTip, view } from './ui/dom';
import type { Desk, Look, News, View } from './ui/look';
import { chosenLook, keepLook, LOOKS } from './ui/looks';
import { Presets } from './ui/presets';
import { Tapper } from './ui/settings';
import { installTooltips } from './ui/tooltip';
import { isTransportKey } from './ui/transportKey';
import { Button, typing } from './ui/widgets';

const REPO = 'https://github.com/clickysteve/echolalia';
const MB = 1024 * 1024;
const LIMITS = { maxBytes: 250 * MB, maxSeconds: 600 };
const DEMO_NAME = 'Today (demo)';

await boot(engineBytes());
/** null on the web */
const host = await Host.connect();
const GREETING = host ? 'Sing. Press CATCH at the end of a word.' : 'Pick the end of a word. Press Space.';

// ------------------------------------------------------------------ screen
const stage = el('div', '', document.body);
stage.id = 'stage';
const screen = el('div', '', stage);
screen.id = 'screen';
let look: Look = chosenLook();
let shown: View | null = null;
function fit(): void {
  const { w, h } = look;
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
  app.load(audio, name, selection);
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
  show(demoVoice(), DEMO_NAME);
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
  if (app.source) saveSession({ source: sourceId, name: app.name, selection: app.selection, params: app.params, presetId: app.preset?.id ?? null });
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
    tell('recording');
  }
}
function stopRecording(): void {
  const r = recorder;
  recorder = null;
  tell('recording');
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
      ]);
      row('bits', 'Quality', [
        [16, '16 BIT'],
        [24, '24 BIT'],
      ]);
      el('div', 'fine', box, undefined, 'At the sample rate of the recording. Both start where the recording starts, so REPETITIONS ONLY lines up on a track of its own.');
    },
  );
  if (ok) await doExport();
}

async function doExport(): Promise<void> {
  say('Exporting…', 60);
  try {
    const { what, bits } = exportChoice;
    const { bytes, seconds } = await app.export(what, bits);
    const name = fileName([slug(app.name) || 'recording', 'echolalia', slug(app.preset?.name ?? ''), what === 'cascade' ? 'repeats' : ''], 'wav');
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
const snap = { on: true };
const desk: Desk = {
  app,
  host,
  presets,
  tapper,
  snap,
  maxSeconds: LIMITS.maxSeconds,
  recorded: () => recorder?.seconds ?? null,
  chooseFile,
  record: () => void record(),
  demo,
  exportDialog: () => void exportDialog(),
  step,
  audition,
  press: (e) => host && press(host, e),
  toggleHold: () => host?.setExtra('hold', !host.extras.hold),
  toggleSnap() {
    snap.on = !snap.on;
    tell('snap');
  },
};
const tell = (what: News): void => shown?.update(what);

/** Put on another look. Everything else, playback included, carries on. */
function wear(next: Look): void {
  typing.active?.cancel();
  shown = null;
  root?.remove();
  look = next;
  view.big = look.big;
  document.documentElement.dataset.look = look.id;
  screen.style.width = `${look.w}px`;
  screen.style.height = `${look.h}px`;
  fit();
  root = el('div', '', null);
  root.id = 'desk';
  menubar.after(root);
  shown = look.build(root, desk, screen);
  if (app.source) tell('source');
  for (const what of ['selection', 'params', 'transport', 'extras'] as const) tell(what);
  // the plugin's window takes its shape
  host?.shape(look.w, look.h);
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
  else say(app.endings.length ? 'That was the last one.' : 'No clear endings found in this one: drag across the part to repeat.');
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
      { label: 'Load the demo', action: demo },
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
      { label: 'Next ending', key: ']', action: () => step(1) },
      { label: 'Previous ending', key: '[', action: () => step(-1) },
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
      { label: 'Tap the tempo', key: 'T', action: () => tapper.tap(), disabled: !!host?.hostTempo },
    ],
  },
  {
    title: 'Look',
    items: () => [
      ...LOOKS.map((l) => ({ label: l.name, checked: l === look, action: () => choose(l) })),
      SEP,
      { label: 'Colours of Pixels…', action: () => shown?.colours?.(), disabled: !shown?.colours },
    ],
  },
  { title: 'Help', items: () => [{ label: 'How to…', key: '?', action: help }, { label: 'Keys…', action: keys }, { label: 'Source code', action: () => window.open(REPO, '_blank', 'noopener') }] },
];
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
    1. Play the track. At the end of a word, press CATCH: its last vowel is taken, and the cascade follows in time.<br>
    2. The host can press it for you: automate CATCH, or send the plugin any MIDI note.<br>
    3. The word stays here to work on. Press PLAY to loop it while you change things, step through ◀ ENDINGS ▶, or drag across the waveform.<br>
    4. HOLD keeps this word. Every CATCH then says it again at once, and it is saved with the song.<br>
    5. Try the presets, then drag the repetitions up and down to write your own melody.<br>
    6. Tired of this face? There are others under Look.<br><br>
    Set KEY to the key of the song and the scales stay in it, whichever note was sung. The tempo comes from the host.<br>
    For the repetitions alone, on a bus of their own, turn MIX all the way to the right.`;
function help(): void {
  void openDialog(
    screen,
    host ? HOW_TO_CATCH : `<b>How to</b><br>
    1. LOAD, RECORD or drop in a recording. ECHOLALIA listens for held syllables and picks one.<br>
    2. Not the right one? Step through them with ◀ ENDINGS ▶, or drag across the waveform. HEAR IT plays just that piece.<br>
    3. Press Space. It loops while you work, and every change is heard at once.<br>
    4. Try the presets, then drag the repetitions up and down to write your own melody.<br>
    5. EXPORT. The cascade may run on past the end of the recording: so does the file.<br>
    6. Tired of this face? There are others under Look.<br><br>
    Set KEY to the key of the song and the scales stay in it, whichever note was sung.<br>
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
    ['[ and ]', 'Previous, next ending'],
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
window.addEventListener('pointerdown', () => app.beginGesture(), true);
for (const event of ['pointerup', 'pointercancel']) window.addEventListener(event, () => setTimeout(() => app.endGesture(), 0), true);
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
  ...(host ? { c: () => press(host), h: () => host.setExtra('hold', !host.extras.hold) } : { o: chooseFile, r: () => void record(), e: () => void exportDialog() }),
  l: () => app.setLooping(!app.looping),
  t: () => tapper.tap(),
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
  show(demoVoice(), DEMO_NAME, saved?.selection);
}
wear(look);
if (host) {
  host.start({
    params: (p) => app.adopt(p),
    take: (audio, name, selection) => {
      show(audio, name, clampFragment(selection, audio.channels[0]!.length, audio.sampleRate));
      if (name !== DEMO_NAME) say('Caught. Change what you like, then press PLAY; HOLD keeps this word.', 8);
    },
    extras: () => tell('extras'),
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
