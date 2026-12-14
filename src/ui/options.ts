import { allLabels, clearLabels, countLabels, toJsonl } from '../shared/labellog.ts';
import { displayPattern, droppedNote, NO_SITE, normalizePattern, planAdd, testerHost, type ListName } from '../shared/patterns.ts';
import { tidyStoredText } from '../shared/itemText.ts';
import { decideRun, loadSecrets, loadSettings, normalizeBaseUrl, saveFailure, saveSecrets, saveSettings, type Settings } from '../shared/settings.ts';
import type { UserRule } from '../shared/userRules.ts';
import { $, ask, h, openTab, shortcutLabel, shortcutsUrl, toast } from './common.ts';

let settings: Settings;
let lastSaveError = '';

/** Saves, and says so only if it worked (N12): a full storage area is named, not swallowed. */
async function save(patch: Partial<Settings>, quiet = false): Promise<boolean> {
  try {
    settings = await saveSettings(patch);
  } catch (e) {
    lastSaveError = saveFailure(e);
    toast(`Not saved: ${lastSaveError}.`);
    settings = await loadSettings();
    return false;
  }
  await ask({ type: 'settingsChanged' }).catch(() => undefined);
  if (!quiet) toast('Saved');
  return true;
}

// ------------------------------------------------------------------ behaviour

function thresholdHint(v: number): string {
  if (v >= 0.9) return 'Only hide clear-cut ads. Fewer mistakes, more ads left visible.';
  if (v >= 0.75) return 'Hide clear ads; leave “probably an ad” visible.';
  return 'Also hide page parts the model thinks are probably ads. Catches more, with a higher chance of hiding real content.';
}

function renderBehaviour(): void {
  for (const r of document.querySelectorAll<HTMLInputElement>('input[name=mode]')) r.checked = r.value === settings.mode;
  $<HTMLInputElement>('#highlight').checked = settings.highlightOnly;
  const t = $<HTMLInputElement>('#threshold');
  // Don't move the slider under the user while a change of theirs is still being saved.
  if (thresholdPending !== null) return;
  t.value = String(settings.threshold);
  $('#threshold-value').textContent = `${Math.round(settings.threshold * 100)}%`;
  $('#threshold-hint').textContent = thresholdHint(settings.threshold);
}

for (const r of document.querySelectorAll<HTMLInputElement>('input[name=mode]')) {
  r.addEventListener('change', () => r.checked && void save({ mode: r.value === 'auto' ? 'auto' : 'manual' }).then(renderTester));
}
$<HTMLInputElement>('#highlight').addEventListener('change', (e) => void save({ highlightOnly: (e.target as HTMLInputElement).checked }));
/**
 * The confidence slider. Keyboard changes (arrows, Home/End, Page Up/Down) must stick as well
 * as drags: every `input` schedules a save (debounced), `change` and `blur` save at once, and
 * saves run one after another so an older value can never land last. While a value is
 * waiting to be saved, settings re-renders leave the slider alone.
 */
let thresholdPending: number | null = null;
let thresholdTimer: ReturnType<typeof setTimeout> | undefined;
let sentThreshold: number | null = null;
let thresholdEdit = 0;
async function saveThreshold(): Promise<void> {
  clearTimeout(thresholdTimer);
  const value = thresholdPending;
  if (value === null || sentThreshold === value) return;
  const edit = ++thresholdEdit;
  sentThreshold = value;
  // Dispatch before yielding, even if the previous reply is still in flight.
  const reply = await ask<{ ok: boolean; error?: string }>({ type: 'setThreshold', value })
    .catch(e => ({ ok: false, error: saveFailure(e) }));
  if (edit !== thresholdEdit) return;
  sentThreshold = null;
  if (thresholdPending !== value) return;
  thresholdPending = null;
  if (reply?.ok) toast('Saved');
  else {
    toast(`Not saved: ${reply?.error || saveFailure(null)}.`);
    settings = await loadSettings();
    renderBehaviour();
  }
}
const thresholdInput = $<HTMLInputElement>('#threshold');
thresholdInput.addEventListener('input', () => {
  const v = Number(thresholdInput.value);
  thresholdPending = v;
  $('#threshold-value').textContent = `${Math.round(v * 100)}%`;
  $('#threshold-hint').textContent = thresholdHint(v);
  clearTimeout(thresholdTimer);
  thresholdTimer = setTimeout(() => void saveThreshold(), 300);
});
thresholdInput.addEventListener('change', () => {
  thresholdPending = Number(thresholdInput.value);
  void saveThreshold();
});
thresholdInput.addEventListener('blur', () => void saveThreshold());
// Leaving the page right after a change: save what is pending.
addEventListener('pagehide', () => void saveThreshold());
$('#shortcut-change').addEventListener('click', () => openTab(shortcutsUrl()));

// ------------------------------------------------------------------ sites

type ListKey = 'alwaysRun' | 'neverRun';
const LISTS: { key: ListKey; name: ListName; root: string; input: string; err: string }[] = [
  { key: 'alwaysRun', name: 'Always run on', root: '#always-list', input: '#always-input', err: '#always-err' },
  { key: 'neverRun', name: 'Never run on', root: '#never-list', input: '#never-input', err: '#never-err' },
];
const otherOf = (k: ListKey) => LISTS.find((l) => l.key !== k)!;

/** `*` changes Winnow on every site: ask first, in words that say what happens (M11). */
function confirmEverySite(key: ListKey): boolean {
  return confirm(
    key === 'neverRun'
      ? 'Add “*” to Never run on?\n\nIt matches every site, so Winnow would be switched off everywhere until you remove it.'
      : 'Add “*” to Always run on?\n\nIt matches every site, so Winnow would run automatically on every page, even in Manual mode.',
  );
}

function renderLists(): void {
  for (const l of LISTS) {
    const chips = $(`${l.root} .chips`);
    chips.replaceChildren();
    const items = settings[l.key];
    if (!items.length) chips.append(h('span', { class: 'empty', text: 'No sites yet' }));
    for (const p of items) {
      // Stored in the matcher's form (punycode); shown as the user reads it (münchen.de).
      const shown = displayPattern(p);
      const btn = h('button', { type: 'button', 'aria-label': `Remove ${shown}`, title: 'Remove' }, '×');
      btn.addEventListener('click', () => {
        void save({ [l.key]: settings[l.key].filter((x) => x !== p) } as Partial<Settings>).then(() => {
          // The list changed: a "Saved as …" note about an earlier entry no longer describes it.
          clearFeedback();
          renderLists();
          renderTester();
          $<HTMLInputElement>(l.input).focus();
        });
      });
      chips.append(h('span', { class: 'chip', role: 'listitem', title: shown !== p ? p : undefined }, shown, btn));
    }
  }
}

/** The list whose message is about what is being typed now, not the answer to an earlier action. */
let typing: ListKey | null = null;

/** Drop the answers under both site lists (a live check of what is being typed stays). */
function clearFeedback(): void {
  for (const l of LISTS) {
    if (typing === l.key && $<HTMLInputElement>(l.input).value.trim()) continue;
    $(l.err).textContent = '';
    $(l.input).removeAttribute('aria-invalid');
  }
}

for (const l of LISTS) {
  const input = $<HTMLInputElement>(l.input);
  const err = $(l.err);
  input.addEventListener('input', () => {
    typing = l.key;
    if (!input.value.trim()) {
      err.textContent = '';
      input.removeAttribute('aria-invalid');
      return;
    }
    const plan = planAdd(input.value, settings[l.key], settings[otherOf(l.key).key], otherOf(l.key).name);
    const bad = plan.errors.length > 0;
    let text = plan.errors.join(' ');
    if (!bad && plan.add.length > 1) text = `Will add ${plan.add.length} sites: ${plan.add.map(displayPattern).join(', ')}.`;
    else if (!bad && plan.add.length === 1) {
      const r = normalizePattern(input.value);
      const shown = displayPattern(plan.add[0]!);
      text = droppedNote(r) || (shown !== input.value.trim().toLowerCase() && shown !== input.value.trim() ? `Will be saved as ${shown}` : '');
    } else if (!bad) text = plan.already.join(' ');
    err.textContent = text;
    err.style.color = bad ? '' : 'var(--muted)';
    input.setAttribute('aria-invalid', String(bad));
  });
  input.form!.addEventListener('submit', (e) => {
    e.preventDefault();
    // One site, or a pasted list (commas, spaces, new lines). Everything that happens is said:
    // a move from the other list, a duplicate, a whole ending like "com", a refusal (M11).
    const other = otherOf(l.key);
    const plan = planAdd(input.value, settings[l.key], settings[other.key], other.name);
    let add = plan.add;
    const said: string[] = [];
    if (plan.everySite && !confirmEverySite(l.key)) {
      add = add.filter((x) => x !== '*');
      said.push('“*” was not added.');
    }
    // An answer from now on: one message at a time, under the list that was used (F25).
    typing = null;
    clearFeedback();
    if (!add.length) {
      if (said.length && !plan.errors.length) input.value = '';
      err.textContent = [...plan.errors, ...plan.already, ...said].join(' ') || NO_SITE;
      err.style.color = plan.errors.length ? '' : 'var(--muted)';
      input.setAttribute('aria-invalid', String(plan.errors.length > 0));
      return;
    }
    const patch: Partial<Settings> = { [l.key]: [...new Set([...settings[l.key], ...add])] };
    const moved = plan.moved.filter((x) => add.includes(x));
    if (moved.length) patch[other.key] = settings[other.key].filter((x) => !moved.includes(x));
    const typed = input.value;
    // "Added x." already names the saved form: a "Saved as x." note beside it says it twice (M11).
    const notes = plan.notes.map((n) => n.replace(/^Saved as \S+\. ?/, '')).filter(Boolean);
    void save(patch).then((ok) => {
      if (ok) {
        input.value = '';
        // Keep saying what happened after saving: what was added, moved, dropped or refused.
        err.textContent = [`Added ${add.map(displayPattern).join(', ')}.`, ...notes, ...plan.already, ...plan.errors, ...said].join(' ');
        err.style.color = plan.errors.length ? '' : 'var(--muted)';
        if (plan.errors.length) input.setAttribute('aria-invalid', 'true');
      } else {
        input.value = typed;
        err.textContent = `Not added: ${lastSaveError}.`;
        err.style.color = '';
        input.setAttribute('aria-invalid', 'true');
      }
      renderLists();
      renderTester();
    });
  });
}

function renderTester(): void {
  const input = $<HTMLInputElement>('#tester-input');
  const out = $('#tester-out');
  const raw = input.value.trim();
  if (!raw) {
    out.textContent = 'Type an address to see what Winnow would do there.';
    out.className = 'muted';
    return;
  }
  // "not a url", "mailto:a@b.c" and "chrome://extensions" are not web addresses (L10).
  const t = testerHost(raw);
  const d = 'url' in t ? decideRun(settings, t.url) : null;
  const host = 'host' in t ? displayPattern(t.host) : '';
  out.className = '';
  if (!d || d.reason === 'unsupported' || !host) {
    out.textContent = 'error' in t ? t.error : `“${raw}” is not a web address.`;
    out.className = 'err';
  } else if (d.reason === 'never-rule') out.textContent = `${host}: never runs (matches “${displayPattern(d.rule ?? '')}” in Never run on).`;
  else if (d.reason === 'always-rule') out.textContent = `${host}: runs automatically (matches “${displayPattern(d.rule ?? '')}” in Always run on).`;
  else if (d.reason === 'auto-mode') out.textContent = `${host}: no rule matches — runs automatically because the mode is Automatic.`;
  else out.textContent = `${host}: no rule matches — runs only when you press Hide ads (Manual mode).`;
}
$('#tester-input').addEventListener('input', renderTester);

// ------------------------------------------------------------------ model

let apiKey = '';

let serverListed = false;
const serverChosen = () => settings.backend.kind === 'server' || settings.backend.hybrid;

/**
 * Backend choice and the server box. (A "built-in + server when unsure" hybrid and a
 * screenshot "second look" were built and measured, and are not offered: with a 4B server
 * model they added nearly as many wrong hides as right ones. See docs/ARCHITECTURE.md §6.)
 */
function renderBackend(): void {
  const kind = settings.backend.kind;
  // "Runs entirely on your computer" is true of the built-in model only (tester, Chrome).
  const local = kind === 'builtin' && !settings.backend.hybrid;
  $('#version').textContent = `Version ${chrome.runtime.getManifest().version} · MIT licence · ${local ? 'The built-in model runs entirely on your computer.' : `Page descriptions go to the model server at ${settings.backend.server.baseUrl}.`}`;
  for (const r of document.querySelectorAll<HTMLInputElement>('input[name=backend]')) r.checked = r.value === kind;
  const hasServer = !!settings.backend.server.model;
  // The built-in model has its own trained thresholds; this slider only applies to a server model.
  $('#threshold-field').hidden = kind === 'builtin' && !settings.backend.hybrid;
  // "Questions at once" and "How long to wait" apply only to a model server (L6).
  $('#server-advanced').hidden = kind === 'builtin' && !settings.backend.hybrid;
  const box = $<HTMLDetailsElement>('#server-box');
  if (kind === 'server') box.open = true;
  $('#server-summary').textContent = hasServer ? `· ${settings.backend.server.model}` : '· not set up';
  // The server is asked for its models only once the user has chosen it (or presses Refresh):
  // looking into this box with the built-in model chosen makes no request (round 9, F23).
  if (!serverChosen()) {
    if (!hasServer && !serverListed) $('#model-select').replaceChildren(h('option', { value: '', text: 'Press “Refresh list” to see the server’s models' }));
  } else if (!serverListed) {
    serverListed = true;
    void refreshModels(true);
  }
}

for (const r of document.querySelectorAll<HTMLInputElement>('input[name=backend]')) {
  r.addEventListener('change', () => {
    if (!r.checked) return;
    const kind = r.value === 'server' ? 'server' : 'builtin';
    void save({ backend: { ...settings.backend, kind } }).then(renderBackend);
  });
}
$<HTMLDetailsElement>('#server-box').addEventListener('toggle', () => renderBackend());

async function renderModel(): Promise<void> {
  $<HTMLInputElement>('#base-url').value = settings.backend.server.baseUrl;
  showRemoteWarning(settings.backend.server.baseUrl);
  $<HTMLInputElement>('#api-key').value = apiKey;
  setModelOptions(settings.backend.server.model ? [settings.backend.server.model] : [], settings.backend.server.model);
  renderBackend();
}

// ------------------------------------------------------------------ corrections

let allRules: UserRule[] = [];

async function loadRulesList(): Promise<void> {
  const r = await ask<{ ok: boolean; rules: UserRule[] }>({ type: 'listRules' }).catch(() => null);
  allRules = r?.rules ?? [];
  renderRules();
}

function renderRules(): void {
  const list = $('#rules-list');
  const q = $<HTMLInputElement>('#rules-filter').value.trim().toLowerCase();
  const rows = allRules.filter((r) => !q || r.site.includes(q)).sort((a, b) => a.site.localeCompare(b.site) || b.created - a.created);
  list.replaceChildren();
  $<HTMLButtonElement>('#rules-clear').disabled = allRules.length === 0;
  if (!rows.length) {
    list.append(h('li', { class: 'empty' }, h('span', { class: 'muted', text: allRules.length ? 'No corrections for that site.' : 'None yet. Use “Not an ad” on a hidden item, or “Hide something Winnow missed” in Winnow’s popup.' })));
    return;
  }
  for (const r of rows) {
    const days = Math.max(0, Math.round((r.expires - Date.now()) / 86400_000));
    const btn = h('button', { class: 'btn sm', type: 'button', 'aria-label': `Remove the correction for ${r.site}: ${r.text}` }, 'Remove');
    btn.addEventListener('click', async () => {
      const res = (await ask({ type: 'removeRule', id: r.id })) as { ok?: boolean; message?: string } | undefined;
      toast(res?.ok === false ? `Not removed: ${res.message ?? 'the change could not be saved'}.` : 'Removed');
      void loadRulesList();
    });
    list.append(
      h(
        'li',
        {},
        h('span', { class: `pill ${r.action}`, text: r.action === 'hide' ? 'Hidden by you' : 'Not an ad' }),
        h('div', { class: 'grow' }, h('span', { text: `${r.site} · ${r.text ? tidyStoredText(r.text, 90) : '(no text)'}` }), h('small', { text: `Added ${new Date(r.created).toLocaleDateString()} · expires in ${days} days` })),
        btn,
      ),
    );
  }
}
$('#rules-filter').addEventListener('input', renderRules);
$('#rules-clear').addEventListener('click', async () => {
  if (!confirm('Remove every correction on every site? Winnow will go back to deciding on its own.')) return;
  const res = (await ask({ type: 'removeRule', id: 'all' })) as { ok?: boolean; message?: string } | undefined;
  toast(res?.ok === false ? `Not removed: ${res.message ?? 'the change could not be saved'}.` : 'All corrections removed');
  void loadRulesList();
});

function setModelOptions(models: string[], selected: string): void {
  const sel = $<HTMLSelectElement>('#model-select');
  sel.replaceChildren();
  if (!models.length) sel.append(h('option', { value: '', text: 'No models found — check the server, then Refresh' }));
  else if (!selected) sel.append(h('option', { value: '', text: 'Choose a model…' }));
  const all = selected && !models.includes(selected) ? [selected, ...models] : models;
  for (const m of all) sel.append(h('option', { value: m, text: models.includes(m) || !models.length ? m : `${m} (not on server)` }));
  sel.value = selected;
}

async function refreshModels(quiet = false): Promise<void> {
  serverListed = true;
  const btn = $<HTMLButtonElement>('#model-refresh');
  btn.disabled = true;
  btn.textContent = 'Loading…';
  try {
    const r = await ask<{ ok: boolean; models?: string[]; message?: string }>({ type: 'listModels' });
    if (r?.ok && r.models) {
      const prefer = settings.backend.server.model;
      setModelOptions(r.models, prefer);
      if (!quiet) toast(`${r.models.length} model${r.models.length === 1 ? '' : 's'} found`);
    } else if (!quiet) {
      showResult('bad', r?.message ?? 'Could not list models.');
    }
  } finally {
    btn.disabled = false;
    btn.textContent = 'Refresh list';
  }
}

function showResult(tone: 'ok' | 'warn' | 'bad' | 'idle', text: string, spinner = false): void {
  const box = $('#test-result');
  box.replaceChildren();
  if (tone === 'idle' && !text) return;
  const pill = h('span', { class: `pill ${tone === 'idle' ? '' : tone}` });
  if (spinner) pill.append(h('span', { class: 'spinner', 'aria-hidden': 'true' }));
  else pill.append(h('span', { class: 'dot', 'aria-hidden': 'true' }));
  pill.append(text);
  box.append(pill);
}

/** Page descriptions go wherever the server is; say so when that isn't this computer. */
function showRemoteWarning(url: string): void {
  const warn = $('#base-url-warn');
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    /* invalid URLs are reported by the error line */
  }
  const local = !host || host === 'localhost' || host === '[::1]' || host === '::1' || /^127(?:\.\d{1,3}){3}$/.test(host);
  warn.hidden = local;
  warn.textContent = local
    ? ''
    : url.startsWith('https:')
      ? `Page descriptions will be sent to ${host}, which is not this computer.`
      : `Page descriptions will be sent to ${host}, which is not this computer, over unencrypted http.`;
}

$<HTMLInputElement>('#base-url').addEventListener('change', async (e) => {
  const input = e.target as HTMLInputElement;
  const v = normalizeBaseUrl(input.value);
  const err = $('#base-url-err');
  if (!v) {
    err.textContent = 'Enter an http:// or https:// address, e.g. http://127.0.0.1:8000/v1';
    input.setAttribute('aria-invalid', 'true');
    return;
  }
  err.textContent = '';
  input.removeAttribute('aria-invalid');
  input.value = v;
  showRemoteWarning(v);
  const keyField = $<HTMLInputElement>('#api-key');
  keyField.value = '';
  if (!(await save({ backend: { ...settings.backend, server: { ...settings.backend.server, baseUrl: v } } }))) {
    await renderModel();
    return;
  }
  const savedKey = (await loadSecrets(v)).apiKey;
  if (input.value !== v || settings.backend.server.baseUrl !== v) return;
  if (!keyField.value) keyField.value = apiKey = savedKey;
  if (serverChosen()) void refreshModels(true);
  renderBackend();
});
$<HTMLInputElement>('#api-key').addEventListener('change', async (e) => {
  apiKey = (e.target as HTMLInputElement).value.trim();
  const base = normalizeBaseUrl($<HTMLInputElement>('#base-url').value);
  if (!base) {
    toast('Enter a valid server address before saving the key.');
    return;
  }
  try {
    await saveSecrets({ apiKey }, base);
  } catch (e) {
    toast(`Not saved: ${saveFailure(e)}.`);
    return;
  }
  await ask({ type: 'settingsChanged' });
  toast('Saved');
  if (serverChosen()) void refreshModels(true);
});
$('#api-key-show').addEventListener('click', (e) => {
  const btn = e.currentTarget as HTMLButtonElement;
  const input = $<HTMLInputElement>('#api-key');
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  btn.textContent = show ? 'Hide' : 'Show';
  btn.setAttribute('aria-pressed', String(show));
});
$<HTMLSelectElement>('#model-select').addEventListener('change', (e) => {
  const model = (e.target as HTMLSelectElement).value;
  void save({ backend: { ...settings.backend, server: { ...settings.backend.server, model } } }).then(renderBackend);
});
$('#model-refresh').addEventListener('click', () => void refreshModels(false));
$('#test').addEventListener('click', async () => {
  const btn = $<HTMLButtonElement>('#test');
  btn.disabled = true;
  showResult('idle', 'Testing — running a tiny classification…', true);
  try {
    const r = await ask<{ ok: boolean; code?: string; message: string; models?: string[] }>({ type: 'testConnection' });
    if (r.models?.length) setModelOptions(r.models, settings.backend.server.model);
    const tone = r.ok ? (/wrong/.test(r.message) ? 'warn' : 'ok') : 'bad';
    const prefix: Record<string, string> = {
      unreachable: 'Server unreachable. ',
      auth: 'Authentication failed. ',
      'model-missing': 'Model missing. ',
      timeout: 'Timed out. ',
      'bad-output': 'Unusable answer. ',
      'not-configured': '',
      'server-error': 'Server error. ',
    };
    showResult(tone, `${r.ok ? '' : (prefix[r.code ?? ''] ?? '')}${r.message}`);
  } catch (e) {
    showResult('bad', String(e));
  } finally {
    btn.disabled = false;
  }
});

// ------------------------------------------------------------------ label log

async function renderLog(): Promise<void> {
  $<HTMLInputElement>('#labellog').checked = settings.labelLog;
  const n = await countLabels().catch(() => 0);
  $('#labellog-count').textContent = `${settings.labelLog ? 'On' : 'Off'} · ${n.toLocaleString()} record${n === 1 ? '' : 's'} stored`;
  $<HTMLButtonElement>('#export').disabled = n === 0;
  $<HTMLButtonElement>('#clear').disabled = n === 0;
}
$<HTMLInputElement>('#labellog').addEventListener('change', (e) => void save({ labelLog: (e.target as HTMLInputElement).checked }).then(renderLog));
$('#export').addEventListener('click', async () => {
  const rows = await allLabels();
  const blob = new Blob([toJsonl(rows)], { type: 'application/x-ndjson' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `winnow-labels-${new Date().toISOString().slice(0, 10)}.jsonl` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});
$('#clear').addEventListener('click', async () => {
  if (!confirm('Delete every record in the label log? This cannot be undone.')) return;
  await clearLabels();
  toast('Label log cleared');
  void renderLog();
});

// ------------------------------------------------------------------ advanced

function renderAdvanced(): void {
  $<HTMLInputElement>('#debug').checked = settings.debug;
  $<HTMLInputElement>('#batch').value = String(settings.concurrency);
  $<HTMLInputElement>('#max').value = String(settings.maxCandidates);
  $<HTMLInputElement>('#timeout').value = String(Math.round(settings.backend.server.timeoutMs / 1000));
}
$<HTMLInputElement>('#debug').addEventListener('change', (e) => void save({ debug: (e.target as HTMLInputElement).checked }));
$<HTMLInputElement>('#batch').addEventListener('change', (e) => void save({ concurrency: Number((e.target as HTMLInputElement).value) }).then(renderAdvanced));
$<HTMLInputElement>('#max').addEventListener('change', (e) => void save({ maxCandidates: Number((e.target as HTMLInputElement).value) }).then(renderAdvanced));
$<HTMLInputElement>('#timeout').addEventListener('change', (e) =>
  void save({ backend: { ...settings.backend, server: { ...settings.backend.server, timeoutMs: Number((e.target as HTMLInputElement).value) * 1000 } } }).then(renderAdvanced),
);

// ------------------------------------------------------------------ nav highlight

function trackSections(): void {
  const links = [...document.querySelectorAll<HTMLAnchorElement>('.sidenav a')];
  const obs = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        for (const l of links) l.setAttribute('aria-current', String(l.hash === `#${e.target.id}`));
      }
    },
    { rootMargin: '-20% 0px -70% 0px' },
  );
  for (const s of document.querySelectorAll('section.panel')) obs.observe(s);
}

// ------------------------------------------------------------------ init

async function main(): Promise<void> {
  // Register before the initial reads. A write from the previous Settings
  // tab may finish while this tab is loading the model controls.
  let loading = true;
  let changed = false;
  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area !== 'local') return;
    if (changes.userRules && !loading) void loadRulesList();
    if (!changes.settings) return;
    if (loading) { changed = true; return; }
    settings = await loadSettings();
    renderBackend();
    renderBehaviour();
    renderLists();
    renderTester();
    renderAdvanced();
  });
  do {
    changed = false;
    settings = await loadSettings();
    apiKey = (await loadSecrets(settings.backend.server.baseUrl)).apiKey;
  } while (changed);
  loading = false;
  renderBehaviour();
  renderLists();
  renderTester();
  void renderModel();
  void renderLog();
  void loadRulesList();
  renderAdvanced();
  trackSections();
  $('#shortcut-now').textContent = (await shortcutLabel()) || 'not set';
}
void main();
