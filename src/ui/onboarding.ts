import { loadSecrets, loadSettings, normalizeBaseUrl, saveFailure, saveSecrets, saveSettings, type Settings } from '../shared/settings.ts';

/** A save that failed is said (N12), never followed by a message that it worked. */
async function trySave(patch: Partial<Settings>): Promise<boolean> {
  try {
    await saveSettings(patch);
    return true;
  } catch (e) {
    toast(`Not saved: ${saveFailure(e)}.`);
    return false;
  }
}
import { $, ask, h, shortcutLabel, toast } from './common.ts';
import { detectBrowser, isMac, PIN_ROUTES, pinPlan, type BrowserId } from './browser.ts';

// ------------------------------------------------------------------ pinning steps, this browser first
function showPinRoutes(): void {
  let arc = false;
  try {
    arc = getComputedStyle(document.documentElement).getPropertyValue('--arc-palette-title').trim() !== '';
  } catch {}
  const plan = pinPlan(detectBrowser(navigator as never, arc), isMac(navigator as never));
  const item = (r: BrowserId | 'dia') => {
    const [name, steps] = PIN_ROUTES[r];
    return h('li', { 'data-browser': r }, h('strong', {}, `${name}:`), ` ${steps}`);
  };
  $('#pin-here').replaceChildren(...plan.first.map(item));
  $('#pin-other-list').replaceChildren(...plan.other.map(item));
  $('#pin-other').hidden = false;
}
showPinRoutes();

const PRESETS = [
  { name: 'oMLX', url: 'http://127.0.0.1:8000/v1' },
  { name: 'LM Studio', url: 'http://127.0.0.1:1234/v1' },
  { name: 'Ollama', url: 'http://127.0.0.1:11434/v1' },
  { name: 'llama.cpp', url: 'http://127.0.0.1:8080/v1' },
];

const url = $<HTMLInputElement>('#ob-url');
const key = $<HTMLInputElement>('#ob-key');
let keyAddress = '';
let editedKey = false;
function serverChanged(): void {
  const base = normalizeBaseUrl(url.value);
  if (base === keyAddress) return;
  key.value = '';
  keyAddress = base;
  editedKey = false;
}
url.addEventListener('change', serverChanged);
key.addEventListener('input', () => {
  keyAddress = normalizeBaseUrl(url.value);
  editedKey = true;
});
const model = $<HTMLSelectElement>('#ob-model');
const test = $<HTMLButtonElement>('#ob-test');
const result = $('#ob-result');

function show(tone: 'ok' | 'warn' | 'bad' | '', text: string, spinner = false): void {
  result.replaceChildren(
    h('span', { class: `pill ${tone}` }, spinner ? h('span', { class: 'spinner', 'aria-hidden': 'true' }) : h('span', { class: 'dot', 'aria-hidden': 'true' }), text),
  );
}

// ------------------------------------------------------------------ tabs (WAI-ARIA tabs pattern)
const tabs = [...document.querySelectorAll<HTMLButtonElement>('[role=tab]')];
function select(tab: HTMLButtonElement, focus = false): void {
  for (const t of tabs) {
    const on = t === tab;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    $(`#${t.getAttribute('aria-controls')}`).hidden = !on;
  }
  if (focus) tab.focus();
  const preset = PRESETS.find((p) => p.name === tab.textContent?.trim());
  if (preset && (!url.value || PRESETS.some((p) => p.url === url.value))) {
    url.value = preset.url;
    serverChanged();
  }
}
for (const t of tabs) {
  t.addEventListener('click', () => select(t));
  t.addEventListener('keydown', (e) => {
    const i = tabs.indexOf(t);
    if (e.key === 'ArrowRight') select(tabs[(i + 1) % tabs.length]!, true);
    else if (e.key === 'ArrowLeft') select(tabs[(i - 1 + tabs.length) % tabs.length]!, true);
    else if (e.key === 'Home') select(tabs[0]!, true);
    else if (e.key === 'End') select(tabs[tabs.length - 1]!, true);
    else return;
    e.preventDefault();
  });
}

for (const p of PRESETS) {
  const b = h('button', { type: 'button', class: 'btn sm ghost', text: `${p.name} · ${p.url.replace('http://', '')}` });
  b.addEventListener('click', () => {
    url.value = p.url;
    serverChanged();
    void detect();
  });
  $('#ob-presets').append(b);
}

async function persist(): Promise<boolean> {
  const base = normalizeBaseUrl(url.value);
  if (!base) {
    show('bad', 'Enter an address like http://127.0.0.1:8000/v1');
    url.setAttribute('aria-invalid', 'true');
    return false;
  }
  url.removeAttribute('aria-invalid');
  url.value = base;
  serverChanged();
  const entered = editedKey ? key.value : undefined;
  const s = await loadSettings();
  try {
    await saveSettings({ backend: { ...s.backend, server: { ...s.backend.server, baseUrl: base, model: model.value || s.backend.server.model } } });
    if (entered !== undefined) await saveSecrets({ apiKey: entered }, base);
    if (keyAddress === base && !editedKey) key.value = (await loadSecrets(base)).apiKey;
  } catch (e) {
    show('bad', `Not saved: ${saveFailure(e)}.`);
    return false;
  }
  await ask({ type: 'settingsChanged' });
  return true;
}

async function detect(): Promise<void> {
  if (!(await persist())) return;
  show('', 'Looking for models…', true);
  const r = await ask<{ ok: boolean; models?: string[]; message?: string; error?: string }>({ type: 'listModels' });
  if (!r?.ok || !r.models) {
    model.disabled = true;
    test.disabled = true;
    const label = r?.error === 'auth' ? 'Authentication failed. ' : r?.error === 'unreachable' ? 'Server unreachable. ' : '';
    show('bad', `${label}${r?.message ?? 'No answer.'}`);
    ($('#ob-trouble') as HTMLDetailsElement).open = true;
    return;
  }
  const s = await loadSettings();
  model.replaceChildren();
  if (!r.models.length) model.append(h('option', { value: '', text: 'The server has no models loaded' }));
  // Prefer small models for speed when nothing is chosen yet.
  const sorted = [...r.models];
  const current = s.backend.server.model && r.models.includes(s.backend.server.model) ? s.backend.server.model : pickDefault(sorted);
  for (const m of sorted) model.append(h('option', { value: m, text: m }));
  model.value = current;
  model.disabled = !r.models.length;
  test.disabled = !r.models.length;
  if (current) await saveSettings({ backend: { ...s.backend, server: { ...s.backend.server, model: current } } });
  show('ok', `Found ${r.models.length} model${r.models.length === 1 ? '' : 's'}. Press “Test it”.`);
  $('#step-server').classList.add('done');
  test.focus();
}

function pickDefault(models: string[]): string {
  const size = (m: string) => Number(/(\d+(?:\.\d+)?)\s*b\b/i.exec(m)?.[1] ?? 999);
  return [...models].sort((a, b) => size(a) - size(b))[0] ?? '';
}

$('#ob-detect').addEventListener('click', () => void detect());
url.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') void detect();
});
model.addEventListener('change', async () => {
  const s = await loadSettings();
  await saveSettings({ backend: { ...s.backend, server: { ...s.backend.server, model: model.value } } });
  await ask({ type: 'settingsChanged' });
});
test.addEventListener('click', async () => {
  test.disabled = true;
  // The first request can take a while (the server may be loading the model into memory),
  // so show that something is happening and for how long.
  const t0 = Date.now();
  const tick = () => {
    const sec = Math.round((Date.now() - t0) / 1000);
    show('', sec < 4 ? 'Asking the model to judge four sample page parts…' : `Waiting for the model… ${sec} s (the first request loads it into memory and can take up to a minute)`, true);
  };
  tick();
  const timer = setInterval(tick, 1000);
  try {
    const r = await ask<{ ok: boolean; message: string; code?: string }>({ type: 'testConnection' });
    clearInterval(timer);
    show(r.ok ? (/wrong/.test(r.message) ? 'warn' : 'ok') : 'bad', r.message);
    if (r.ok) {
      $('#step-connect').classList.add('done');
      $('#ob-use').hidden = false;
    } else ($('#ob-trouble') as HTMLDetailsElement).open = true;
  } finally {
    clearInterval(timer);
    test.disabled = false;
  }
});

/** Say what is running now: Winnow runs from install, before any choice is made (L5). */
function modeNow(mode: 'auto' | 'manual'): void {
  $('#ob-mode-now').textContent =
    mode === 'auto'
      ? 'Winnow is already running in Automatic mode, on every page you open unless the site is paused or your browser restricts access.'
      : 'Winnow is in Manual mode. You can change this anytime.';
}

for (const r of document.querySelectorAll<HTMLInputElement>('input[name=ob-mode]')) {
  r.addEventListener('change', async () => {
    if (!r.checked) return;
    if (!(await trySave({ mode: r.value === 'auto' ? 'auto' : 'manual' }))) {
      const s = await loadSettings();
      for (const x of document.querySelectorAll<HTMLInputElement>('input[name=ob-mode]')) x.checked = x.value === s.mode;
      return;
    }
    modeNow(r.value === 'auto' ? 'auto' : 'manual');
    await ask({ type: 'settingsChanged' });
    $('#step-mode').classList.add('done');
    toast(r.value === 'auto' ? 'Automatic mode on' : 'Manual mode on');
  });
}

for (const [id, patch, msg] of [
  ['#ob-use-server', { kind: 'server', hybrid: false }, 'Winnow will use the model server for every page part.'],
] as const) {
  $(id).addEventListener('click', async () => {
    const s = await loadSettings();
    if (!(await trySave({ backend: { ...s.backend, ...patch } }))) return;
    await ask({ type: 'settingsChanged' });
    toast(msg);
  });
}

$('#ob-done').addEventListener('click', async function finish() {
  if (!(await trySave({ onboarded: true }))) {
    $('#ob-done').addEventListener('click', finish, { once: true });
    return;
  }
  const s = await loadSettings();
  // Don't close the tab: a toast shown just before window.close() is never seen. Say what
  // happens next in the page, and let the user close it.
  const done = $('#ob-finish');
  const who =
    s.backend.kind === 'server' && s.backend.server.model
      ? `the model server (${s.backend.server.model.split('/').pop()})`
      : s.backend.hybrid && s.backend.server.model
        ? `the built-in model, asking ${s.backend.server.model.split('/').pop()} when unsure`
        : 'the built-in model';
  done.replaceChildren(
    s.backend.kind === 'server' && !s.backend.server.model
      ? h('span', { class: 'pill warn' }, h('span', { class: 'dot', 'aria-hidden': 'true' }), 'Saved. Choose a server model in Settings, or switch back to the built-in model.')
      : h('span', { class: 'pill ok' }, h('span', { class: 'dot', 'aria-hidden': 'true' }), `All set. Winnow uses ${who}. Open Winnow’s popup to change when it runs. You can close this tab.`),
  );
  // Finishing accepts the mode shown, chosen or not: both steps get their tick (L5).
  $('#step-mode').classList.add('done');
  $('#step-try').classList.add('done');
  const btn = $<HTMLButtonElement>('#ob-done');
  btn.textContent = 'Close this tab';
  btn.addEventListener('click', () => window.close(), { once: true });
}, { once: true });
$('#ob-settings').addEventListener('click', () => {
  void saveSettings({ onboarded: true });
  location.href = chrome.runtime.getURL('options.html');
});

async function main(): Promise<void> {
  const s = await loadSettings();
  url.value = s.backend.server.baseUrl;
  keyAddress = url.value;
  key.value = (await loadSecrets(keyAddress)).apiKey;
  for (const r of document.querySelectorAll<HTMLInputElement>('input[name=ob-mode]')) r.checked = r.value === s.mode;
  modeNow(s.mode);
  if (location.hash === '#server') ($('#ob-advanced') as HTMLDetailsElement).open = true;
  const sc = await shortcutLabel();
  if (sc) $('.ob-shortcut').textContent = sc;
  else $('#ob-key-hint').hidden = true;
  // Reopening the welcome page must not contact a stored server after a switch
  // back to the built-in model. Find models still works on explicit request.
  if (s.backend.server.model && (s.backend.kind === 'server' || s.backend.hybrid)) void detect();
}
void main();
