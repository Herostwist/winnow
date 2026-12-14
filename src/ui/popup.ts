import { saveFailure, saveSettings } from '../shared/settings.ts';
import type { TabSummary } from '../shared/types.ts';
import { $, ask, ICONS, shortcutLabel } from './common.ts';

interface PopupState {
  summary: TabSummary;
  settings: { mode: 'manual' | 'auto'; highlightOnly: boolean; debug: boolean; model: string; baseUrl: string; backend: 'builtin' | 'server'; hybrid: boolean; migrated: string | null };
  rules: { never: string[]; always: string[]; siteKey: string };
  lastError: { code: string; message: string } | null;
  stats: { model: Stat; visible: Stat } | null;
}
interface Stat {
  n: number;
  p50: number | null;
  p95: number | null;
}

let tabId = -1;
let state: PopupState | null = null;
let busy = false;
/** The value the "Run automatically here" switch was set to while it is being saved. */
let pendingAlways: boolean | null = null;
/**
 * When "Hide ads" was pressed and the page has not reported since: the popup shows "Scanning…"
 * at once, and after NO_REPORT_MS with no report says why nothing is happening.
 */
let requestedAt: number | null = null;
const NO_REPORT_MS = 2000;

const el = {
  host: $('#host'),
  status: $('#status'),
  headline: $('#headline'),
  detail: $('#detail'),
  run: $<HTMLButtonElement>('#run'),
  reveal: $<HTMLButtonElement>('#reveal'),
  fix: $<HTMLButtonElement>('#fix'),
  shortcut: $('#shortcut'),
  siteMode: $('#site-mode'),
  siteRule: $('#site-rule'),
  siteToggle: $<HTMLButtonElement>('#site-toggle'),
  always: $<HTMLInputElement>('#always'),
  alwaysLine: $('#always-line'),
  alwaysHint: $('#always-hint'),
  modeHelp: $('#mode-help'),
  debug: $('#debug'),
  openSettings: $<HTMLButtonElement>('#open-settings'),
  fixText: $('#fix-text'),
  pick: $<HTMLButtonElement>('#pick'),
  popupRule: $('#popup-rule'),
  popupRuleText: $('#popup-rule-text'),
  popupShow: $<HTMLButtonElement>('#popup-show'),
  popupRemove: $<HTMLButtonElement>('#popup-remove'),
  migrated: $('#migrated'),
  migratedModel: $('#migrated-model'),
  announce: $('#announce'),
};

$('#open-settings').innerHTML = ICONS.gear;

let lastStatus = '';
let lastAnnounced = '';

/**
 * Update the status card. The DOM is only touched when the text actually changes (the popup
 * refreshes every 700 ms). The card is not a live region: during a slow scan its numbers
 * change on every tick. Screen readers hear #announce instead, which changes only when the
 * state does (numbers ignored while scanning): "Scanning…", then "5 ads hidden".
 */
function setStatus(tone: 'ok' | 'warn' | 'bad' | 'idle', headline: string, detail: string, spinner = false, fix = ''): void {
  const key = JSON.stringify([tone, headline, detail, spinner, fix]);
  if (tone !== 'bad') el.status.title = '';
  if (key === lastStatus) return;
  lastStatus = key;
  const stateKey = spinner ? `${tone}|scanning` : `${tone}|${headline}`;
  if (stateKey !== lastAnnounced) {
    lastAnnounced = stateKey;
    el.announce.textContent = spinner ? 'Scanning…' : [headline, detail, fix].filter(Boolean).join('. ');
  }
  el.status.className = `card status ${tone}`;
  el.fixText.textContent = fix;
  el.headline.replaceChildren();
  if (spinner) {
    const s = document.createElement('span');
    s.className = 'spinner';
    s.setAttribute('aria-hidden', 'true');
    el.headline.append(s);
  } else if (tone !== 'idle') {
    const d = document.createElement('span');
    d.className = 'dot';
    d.setAttribute('aria-hidden', 'true');
    el.headline.append(d);
  }
  el.headline.append(headline);
  el.detail.textContent = detail;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What to do about an error, by its code. */
function fixFor(code: string | undefined, message: string): { headline: string; fix: string; settings: boolean } {
  switch (code) {
    case 'unreachable':
      return { headline: 'Model server unreachable', fix: 'Start your model server (oMLX, LM Studio, Ollama…), then press Scan again.', settings: true };
    case 'auth':
      return { headline: 'API key refused', fix: 'Enter the key your server expects in Settings → Model.', settings: true };
    case 'model-missing':
      return { headline: 'Model not found', fix: 'Pick one of the server’s models in Settings → Model.', settings: true };
    case 'not-configured':
      return { headline: 'Finish setup', fix: 'Choose a model in Settings → Model, or switch back to the built-in model.', settings: true };
    case 'timeout':
      return { headline: 'The model is too slow', fix: 'The server may be busy or loading. Scan again; if it keeps happening, use a smaller model or raise the request deadline in Settings → Advanced.', settings: false };
    case 'thinking':
      return { headline: 'The model is “thinking”', fix: 'Turn reasoning/thinking off for this model in your server, or choose a non-thinking model.', settings: true };
    case 'bad-output':
      return { headline: 'Model gave unusable answers', fix: 'Scan again. If it persists, choose an instruction-tuned model (e.g. Qwen3 4B Instruct).', settings: true };
    default:
      if (/built-in model/i.test(message)) return { headline: 'Built-in model didn’t load', fix: 'Reload the extension in your browser’s extensions page. If it keeps happening, reinstall Winnow.', settings: false };
      return { headline: /reach|running/i.test(message) ? 'Model server unreachable' : 'Model problem', fix: 'Press Scan again. If it keeps failing, check Settings → Model → Test connection.', settings: true };
  }
}

/** The rendered width of an element's text (scrollWidth never reports less than the box). */
function textWidth(e: Element): number {
  const r = document.createRange();
  r.selectNodeContents(e);
  return r.getBoundingClientRect().width;
}

/** A long name shortened in the middle, so both its start and its domain stay readable. */
function middle(t: string, max: number): string {
  if (t.length <= max) return t;
  const tail = Math.ceil((max - 1) * 0.55);
  return `${t.slice(0, max - 1 - tail)}…${t.slice(t.length - tail)}`;
}

function render(): void {
  if (!state) return;
  const { summary: s, settings, rules } = state;
  document.body.classList.toggle('unsupported', !s.supported);
  const hostName = s.supported && s.host ? s.host : 'This page';
  // Shortened in the middle until it fits its one line (the popup is 300–340 px wide).
  // A name that fits is never shortened (N9).
  let room = hostName.length;
  el.host.textContent = hostName;
  while (textWidth(el.host) > el.host.clientWidth && room > 14) el.host.textContent = middle(hostName, --room);
  el.host.title = el.host.textContent !== hostName ? hostName : '';
  const server = settings.backend === 'server';
  const serverName = settings.model ? settings.model.split('/').pop()! : 'no model chosen';
  // No footer (it pushed the popup past the browser's height limit): the model is named on the
  // settings button's tooltip.
  const modelLine = server ? serverName : settings.hybrid ? `Built-in model + ${serverName}` : 'Built-in model';
  el.openSettings.title = `Settings · ${modelLine}`;
  el.fix.hidden = true;
  el.fixText.hidden = false;
  let hintOnly = false;
  // Hidden while the model is failing: fixing that comes first, and it keeps the popup short.
  el.pick.hidden = !s.supported || !s.run.enabled || settings.highlightOnly || s.phase === 'error';
  el.pick.disabled = busy;
  el.migrated.hidden = settings.migrated !== 'from-server';
  // Someone who sees the one-time notice already uses Winnow: the mode explainer can wait, so
  // the popup stays under 560 px (M4).
  // A pop-up rule at work here, first of all: if the page is odd, this is where to look (round 10).
  const on = s.supported && s.run.enabled ? (s.popups ?? []) : [];
  const off = s.supported && s.run.enabled ? (s.popupsShown ?? []) : [];
  const skipped = s.supported && s.run.enabled ? (s.popupsSkipped ?? []) : [];
  el.popupRule.hidden = !on.length && !off.length && !skipped.length;
  const many = on.length + off.length > 1;
  el.popupRuleText.textContent = on.length
    ? many ? `You hid ${on.length + off.length} pop-ups on this site.` : 'You hid a pop-up on this site.'
    : many ? 'The pop-ups you hid are shown again for this visit.' : 'The pop-up you hid is shown again for this visit.';
  if (skipped.length) {
    const why = skipped.length === 1 ? 'Winnow skipped a saved rule to keep this page usable.' : `Winnow skipped ${skipped.length} saved rules to keep this page usable.`;
    el.popupRuleText.textContent = on.length || off.length ? el.popupRuleText.textContent + ' ' + why : why;
  }
  el.popupShow.hidden = !on.length;
  el.popupShow.textContent = many ? 'Show them again' : 'Show it again';
  el.popupRemove.textContent = on.length + off.length + skipped.length > 1 ? 'Remove rules' : 'Remove rule';
  el.popupShow.disabled = el.popupRemove.disabled = busy;
  $('#mode-help').hidden = !el.migrated.hidden || !el.popupRule.hidden;
  el.migratedModel.textContent = serverName;
  el.run.disabled = busy;
  const marked = settings.highlightOnly;
  // Empty ad slots (a caption over nothing) are counted apart from adverts: "3 ads hidden · 2
  // empty ad slots". The badge shows the total.
  const hiddenWord = (n: number) => {
    if (s.revealed && !marked) {
      const showing = Math.min(n, s.reviewing ?? n);
      return `${plural(showing, 'item')} shown for review` + (showing < n ? ` · ${n - showing} hidden` : '');
    }
    const verb = marked ? 'marked' : 'hidden';
    const mine = Math.min(s.byYou ?? 0, n);
    const ads = n - mine;
    const empty = Math.min(s.empty ?? 0, ads);
    const parts: string[] = [];
    if (ads - empty > 0 || (!empty && !mine)) parts.push(`${plural(ads - empty, 'ad')} ${verb}`);
    if (empty) parts.push(parts.length ? plural(empty, 'empty ad slot') : `${plural(empty, 'empty ad slot')} ${verb}`);
    if (mine) parts.push(parts.length ? `${mine} by you` : `${plural(mine, 'item')} hidden by you`);
    return parts.join(' · ');
  };
  const unsureNote = s.unsure ? ` · ${s.unsure} unsure, left visible` : '';

  if (!s.supported) {
    setStatus('idle', 'Not available on this page', 'Winnow works on ordinary web pages. Browser and extension pages, web stores, PDFs and other files can’t be changed by extensions.');
    el.run.disabled = true;
  } else if (server && !settings.model) {
    setStatus('warn', 'Finish setup', 'Choose a model on your model server, or switch back to the built-in model.');
    el.run.textContent = 'Model settings';
  } else if (!s.run.enabled) {
    setStatus('idle', 'Paused on this site', `Nothing runs here because of the “Never run on” rule ${rules.never.map((r) => `“${r}”`).join(', ')}.`);
    el.run.textContent = 'Resume on this site';
  } else if (requestedAt !== null && s.reportedAt < requestedAt && s.phase !== 'scanning') {
    // Asked, not yet answered: optimistic "Scanning…", then a hint if the page stays silent.
    if (Date.now() - requestedAt < NO_REPORT_MS) {
      setStatus('idle', 'Scanning…', 'Starting…', true);
    } else {
      setStatus(
        'warn',
        'Waiting for the page',
        s.connected ? 'The page hasn’t answered yet. It may still be loading; Winnow starts as soon as it can.' : 'Winnow isn’t running in this tab yet.',
        false,
        'If nothing happens, reload the page and press Hide ads again.',
      );
    }
    el.run.textContent = 'Scanning…';
    el.run.disabled = true;
  } else if (s.phase === 'error') {
    const msg = s.error || state.lastError?.message || 'The model server did not answer.';
    const f = fixFor(s.errorCode ?? state.lastError?.code, msg);
    // The fix is what to do; the server's own message goes in the tooltip (keeps the popup short).
    setStatus('bad', s.hidden ? `${hiddenWord(s.hidden)} · ${f.headline}` : f.headline, '', false, f.fix);
    el.status.title = plainError(msg);
    el.run.textContent = 'Scan again'; // one name for one action (F22)
    el.fix.hidden = !f.settings;
  } else if (s.phase === 'scanning') {
    setStatus('idle', s.hidden ? `Scanning… ${hiddenWord(s.hidden)}` : 'Scanning…', `${s.judged} of ${s.candidates} page parts checked`, true);
    // A model server can be slow: the scan can be stopped (N13). The built-in model is done
    // before a Stop could be read.
    const stoppable = server || settings.hybrid;
    el.run.textContent = stoppable ? 'Stop' : 'Scanning…';
    el.run.disabled = !stoppable || busy;
  } else if (s.phase === 'done' && s.stopped) {
    setStatus('warn', s.hidden ? `${hiddenWord(s.hidden)} · stopped` : 'Stopped', `Checked ${plural(s.judged, 'page part')} before you stopped; the rest stayed visible.`);
    el.run.textContent = 'Scan again';
  } else if (s.phase === 'done' && s.scanned !== false) {
    const partial = s.failed > 0;
    const notes: string[] = [];
    if (partial) {
      const f = fixFor(s.errorCode, s.error ?? '');
      notes.push(`${plural(s.failed, 'page part')} couldn’t be checked (${(s.error ?? 'model error').replace(/\.$/, '')}) and stayed visible. ${f.fix}`);
    }
    if (s.contested) notes.push(`This page undid ${plural(s.contested, 'hide')}; Winnow re-applies ${s.contested === 1 ? 'it' : 'them'} after a pause, so ${s.contested === 1 ? 'it' : 'they'} may show briefly.`);
    if (s.limited) notes.push('This page has more parts than Winnow checks at once; scroll on, or raise “Most page parts checked at once” in Settings → Advanced.');
    // Adverts may be among what it was unsure about: say what the user can do (round 9).
    if (s.unsure && !marked && !partial && el.migrated.hidden) {
      notes.push('An ad still showing? Use “Hide something Winnow missed”.');
      $('#mode-help').hidden = true; // keeps the popup under the browser's height limit
    }
    hintOnly = notes.length === 1 && notes[0]!.startsWith('An ad still showing?');
    const detail = `Checked ${plural(s.judged, 'page part')}${unsureNote}${marked ? ' · highlight-only mode' : ''}`;
    if (s.hidden) setStatus(partial ? 'warn' : 'ok', hiddenWord(s.hidden), detail, false, notes.join(' '));
    else setStatus(partial ? 'warn' : 'ok', partial ? 'Partly checked' : 'No ads found', detail, false, notes.join(' '));
    el.run.textContent = partial ? 'Try the rest again' : 'Scan again';
  } else {
    const mine = s.byYou ?? 0;
    if (s.run.auto) {
      // Loading (N14): the scan starts by itself as soon as the page is ready; a reload is not needed.
      if (s.loading) setStatus('idle', 'Waiting for the page', 'The page is still loading. Winnow starts scanning as soon as it can.');
      else setStatus('idle', 'Ready', s.connected ? 'Scans automatically on this site.' : 'Reload the page to start scanning automatically.');
    }
    // "Hide this" rules apply even before "Hide ads" (src/content/index.ts watchRules). Only
    // what the user hid is theirs (N4).
    else if (mine) setStatus('ok', hiddenWord(mine), el.popupRule.hidden ? 'Press Hide ads on this page (or the shortcut) to check the rest of the page.' : 'Page scan hasn’t run yet.');
    else setStatus('idle', 'Ready', 'Manual mode: Winnow checks a page only when you press Hide ads on this page (or the shortcut).');
    el.run.textContent = 'Hide ads on this page';
  }

  if (saveError) setStatus('bad', 'Not saved', '', false, saveError.replace(/^Not saved: /, '').replace(/^./, (c) => c.toUpperCase()));

  // A refresh that briefly sets hidden drops keyboard focus, even if
  // this same button is shown again within the same task.
  const reviewAvailable = s.hidden > 0 && !marked && s.run.enabled;
  if (el.reveal.hidden !== !reviewAvailable) el.reveal.hidden = !reviewAvailable;
  if (reviewAvailable) {
    el.reveal.setAttribute('aria-pressed', String(s.revealed));
    const label = s.revealed ? 'Hide them again' : `Show hidden items (${s.hidden})`;
    if (el.reveal.dataset.label !== label) {
      el.reveal.dataset.label = label;
      el.reveal.innerHTML = s.revealed ? ICONS.eyeOff : ICONS.eye;
      el.reveal.append(label);
    }
  }

  // Site rules
  const paused = !s.run.enabled && s.run.reason === 'never-rule';
  el.siteMode.textContent = paused ? 'Paused' : s.run.auto ? 'Runs automatically' : 'On request';
  // Before the rule is measured: the button's width decides the room beside it.
  el.siteToggle.textContent = paused ? 'Resume' : 'Pause on this site';
  const ruleFull = paused ? `Rule: ${rules.never.join(', ')}` : rules.always.length ? `Rule: ${rules.always.join(', ')}` : s.supported && s.host ? 'Uses default mode' : '';
  const ruleAt = (n: number) => (paused ? `Rule: ${rules.never.map((r) => middle(r, n)).join(', ')}` : rules.always.length ? `Rule: ${rules.always.map((r) => middle(r, n)).join(', ')}` : s.supported && s.host ? 'Uses default mode' : '');
  // Round 9 (F20): a name is cut only when it does not fit on two lines either, and then no
  // shorter than it must be; "www.…up.test" names no site.
  let ruleRoom = Math.max(...(paused ? rules.never : rules.always.length ? rules.always : [rules.siteKey]).map((r) => r.length), 12);
  let ruleShort = ruleFull;
  el.siteRule.textContent = ruleShort;
  el.siteRule.style.whiteSpace = 'nowrap';
  el.siteRule.style.overflowWrap = '';
  if (el.siteRule.clientWidth > 0 && textWidth(el.siteRule) > el.siteRule.clientWidth) {
    el.siteRule.style.whiteSpace = 'normal';
    el.siteRule.style.overflowWrap = 'anywhere';
    const line = parseFloat(getComputedStyle(el.siteRule).lineHeight) || 18;
    // With the one-time notice on top there is room for one line only (the popup's height, M4).
    const most = line * (el.migrated.hidden && el.popupRule.hidden ? 2.4 : 1.4);
    while (el.siteRule.getBoundingClientRect().height > most && ruleRoom > 12) el.siteRule.textContent = ruleShort = ruleAt(--ruleRoom);
  }
  el.siteRule.title = ruleShort !== ruleFull ? ruleFull : '';
  el.siteToggle.disabled = !s.supported || busy;
  el.alwaysLine.hidden = paused || !s.supported;
  // While a change is being saved, show what the user asked for, not the old state.
  el.always.checked = pendingAlways ?? rules.always.length > 0;
  el.alwaysHint.textContent = settings.mode === 'manual' ? 'Even in manual mode' : 'Keep automatic in Manual mode';
  el.always.disabled = busy;

  for (const r of document.querySelectorAll<HTMLInputElement>('input[name=mode]')) r.checked = r.value === settings.mode;
  el.modeHelp.textContent =
    settings.mode === 'manual'
      ? 'Saved hides and sites set to run automatically still apply.'
      : 'Runs on every page as it loads, except paused sites.';

  // The hint goes when there is no room for it: the popup stays within 560 px (at 300 px wide,
  // with hidden items to show; the button it names is right below).
  if (hintOnly && !saveError && document.body.scrollHeight > 560) el.fixText.hidden = true;

  if (state.stats && settings.debug) {
    const f = (x: number | null) => (x === null ? '–' : `${Math.round(x)} ms`);
    el.debug.hidden = false;
    el.debug.textContent = `debug · model p50 ${f(state.stats.model.p50)} p95 ${f(state.stats.model.p95)} (n=${state.stats.model.n}) · visible→verdict p50 ${f(state.stats.visible.p50)} p95 ${f(state.stats.visible.p95)} (n=${state.stats.visible.n})`;
  } else {
    el.debug.hidden = true;
  }
}

/** A save the service worker made (or not): a failure is said, not swallowed (N12). */
async function saved(p: Promise<unknown>): Promise<boolean> {
  const r = (await p.catch((e) => ({ ok: false, message: String(e) }))) as { ok?: boolean; message?: string } | undefined;
  if (r && r.ok === false && r.message) {
    notSaved(r.message);
    return false;
  }
  saveError = null;
  return true;
}

let saveError: string | null = null;
function notSaved(message: string): void {
  saveError = `Not saved: ${message}.`;
}

/** A server's error without its raw JSON (N18): "Server error HTTP 500: {…"message":"x"…}" → "Server error HTTP 500: x". */
function plainError(msg: string): string {
  const m = /^(.*?)(\{[\s\S]*\})\s*$/.exec(msg);
  if (!m) return msg;
  try {
    const j = JSON.parse(m[2]!) as { error?: { message?: string } | string; message?: string };
    const inner = typeof j.error === 'string' ? j.error : j.error?.message ?? j.message;
    return inner ? `${m[1]!.replace(/[:\s]+$/, '')}: ${inner}` : msg;
  } catch {
    return msg;
  }
}

async function refresh(): Promise<void> {
  if (tabId < 0) return;
  state = await ask<PopupState>({ type: 'popupState', tabId, opening: !state });
  // A report since the request (or a finished one older than ~a minute) ends the wait.
  if (requestedAt !== null && state && (state.summary.reportedAt >= requestedAt || Date.now() - requestedAt > 60_000)) requestedAt = null;
  render();
}

async function act(fn: () => Promise<unknown>): Promise<void> {
  busy = true;
  render();
  try {
    await fn();
  } finally {
    busy = false;
    await refresh();
  }
}

function openSettings(hash = ''): void {
  void chrome.tabs.create({ url: chrome.runtime.getURL(`options.html${hash}`) });
  window.close();
}

el.run.addEventListener('click', () => {
  if (!state) return;
  if (state.settings.backend === 'server' && !state.settings.model) {
    openSettings('#model');
    return;
  }
  if (!state.summary.run.enabled) {
    void act(() => saved(ask({ type: 'siteRule', tabId, action: 'resume' })));
    return;
  }
  if (state.summary.phase === 'scanning') {
    void act(() => ask({ type: 'haltTab', tabId }));
    return;
  }
  requestedAt = Date.now();
  render();
  void act(async () => {
    const r = await ask<{ ok: boolean; message?: string }>({ type: 'runTab', tabId, via: 'popup' });
    if (!r?.ok) {
      requestedAt = null;
      setStatus('bad', 'Can’t run here', r?.message ?? 'This page does not allow extensions.');
    }
  });
});
el.reveal.addEventListener('click', () => {
  if (!state) return;
  const on = !state.summary.revealed;
  void act(async () => {
    await ask({ type: 'revealTab', tabId, on });
    // The content script's report reaches the worker a moment later; don't flip back meanwhile.
    state!.summary.revealed = on;
    await new Promise((r) => setTimeout(r, 250));
  });
});
el.fix.addEventListener('click', () => openSettings('#model'));
el.pick.addEventListener('click', () => {
  void ask<{ ok: boolean; message?: string }>({ type: 'pickTab', tabId }).then((r) => {
    if (r?.ok) window.close();
    else setStatus('bad', 'Can’t pick here', r?.message ?? 'This page does not allow extensions.');
  });
});
el.popupShow.addEventListener('click', () => void act(async () => {
  await ask({ type: 'showPopupTab', tabId });
  await new Promise((r) => setTimeout(r, 250)); // the page's report reaches the worker a moment later
}));
el.popupRemove.addEventListener('click', () => {
  const ids = [...(state?.summary.popups ?? []), ...(state?.summary.popupsShown ?? []), ...(state?.summary.popupsSkipped ?? [])];
  void act(async () => {
    for (const id of ids) if (!(await saved(ask({ type: 'removeRule', id })))) return;
    await new Promise((r) => setTimeout(r, 250));
  });
});
$('#migrated-ok').addEventListener('click', () => void act(() => saved(ask({ type: 'dismissMigration' }))));
$('#migrated-settings').addEventListener('click', () => {
  void ask({ type: 'dismissMigration' });
  openSettings('#model');
});
el.siteToggle.addEventListener('click', () => {
  if (!state) return;
  const paused = !state.summary.run.enabled && state.summary.run.reason === 'never-rule';
  void act(() => saved(ask({ type: 'siteRule', tabId, action: paused ? 'resume' : 'pause' })));
});
el.always.addEventListener('change', () => {
  // Read the new value BEFORE act() re-renders (which would reset the switch to the old state).
  const want = el.always.checked;
  pendingAlways = want;
  void act(async () => {
    if (!(await saved(ask({ type: 'siteRule', tabId, action: want ? 'always' : 'unalways' })))) return;
    // A site that now runs automatically starts scanning straight away.
    if (want) await ask({ type: 'runTab', tabId });
  }).finally(() => {
    pendingAlways = null;
    render();
  });
});
for (const r of document.querySelectorAll<HTMLInputElement>('input[name=mode]')) {
  r.addEventListener('change', () => {
    if (!r.checked) return;
    void act(async () => {
      try {
        await saveSettings({ mode: r.value === 'auto' ? 'auto' : 'manual' });
        saveError = null;
      } catch (e) {
        notSaved(saveFailure(e));
        return;
      }
      await ask({ type: 'settingsChanged' });
    });
  });
}
$('#open-settings').addEventListener('click', () => openSettings());

async function main(): Promise<void> {
  // `?tab=<id>` lets tests (and pop-out windows) target a specific tab.
  const override = Number(new URLSearchParams(location.search).get('tab'));
  if (override > 0) tabId = override;
  else {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    tabId = tab?.id ?? -1;
  }
  await refresh();
  // Shortcut lookup is asynchronous. A user who has already tabbed to
  // another action should never be moved back when the lookup finishes.
  if (document.activeElement === document.body) el.run.focus();
  const sc = await shortcutLabel();
  if (sc) {
    el.shortcut.hidden = false;
    el.shortcut.replaceChildren(Object.assign(document.createElement('kbd'), { textContent: sc }));
    el.shortcut.title = `Keyboard shortcut: ${sc}`;
    el.shortcut.setAttribute('aria-label', `Shortcut ${sc}`);
  }
  // Fast while a scan is in flight, so the result shows within ~100 ms of the page finishing (M3).
  const tick = async () => {
    await refresh().catch(() => {});
    const busyNow = state?.summary.phase === 'scanning' || requestedAt !== null;
    setTimeout(() => void tick(), busyNow ? 100 : 500);
  };
  setTimeout(() => void tick(), 100);
  // Re-render between polls while waiting, so the 2-second hint appears on time.
  setInterval(() => {
    if (requestedAt !== null) render();
  }, 250);
}
void main();
