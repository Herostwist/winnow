/**
 * Service worker: settings, site rules, run decisions, batching, the model
 * backend, stale-answer rejection, the label log, and the toolbar badge.
 * It is the only context that talks to a model.
 */
import { addLabels, correctLabels, type LabelRecord } from '../shared/labellog.ts';
import { firstMatch, matchPattern, sameSite, siteKey } from '../shared/patterns.ts';
import { PROMPT_VERSION } from '../shared/prompt.ts';
import { decideRun, loadSettings, saveFailure, saveSettings, STORAGE_KEYS, type Settings } from '../shared/settings.ts';
import { Ring } from '../shared/stats.ts';
import { BADGE_COLORS, BADGE_TEXT_COLOR, badgeFor } from '../shared/badge.ts';
import type {
  BackendErrorCode,
  BatchTag,
  Judgement,
  ContentToSw,
  FrameReport,
  HelloResponse,
  JudgeResponse,
  PopupToSw,
  SwToContent,
  TabSummary,
} from '../shared/types.ts';
import { getBackend, getServerBackend, serverConfigured } from './backends/index.ts';
import { hybridEligible } from '../shared/policy.ts';
import { cleanSelf, mergeSelf, type StoredSelf } from '../shared/frameSelf.ts';
import { decide } from '../shared/policy.ts';
import { BackendError } from './backends/types.ts';
import { Scheduler } from './scheduler.ts';
import { syncAutoScript } from './autoScript.ts';
import { forSite, loadRules, newRule, saveRules, upsert, USER_RULES_KEY, type UserRule } from '../shared/userRules.ts';
import { testConnection } from './testConnection.ts';

// ------------------------------------------------------------------ state

interface FrameState extends FrameReport {
  docId: string;
  /** When this report arrived. */
  at?: number;
}
interface TabState {
  url: string;
  frames: Map<number, FrameState>;
  /** URL of every frame that said hello (also frames that don't run), for per-frame settings. */
  frameUrls?: Map<number, string>;
  lastError?: { code: BackendErrorCode; message: string; at: number };
  /**
   * A top-level navigation (or same-document URL change) started and no new top document has
   * reported since. Settled by the next frame-0 report or by probeTab().
   */
  pending?: boolean;
  /** The top document when the pending navigation started. */
  navDoc?: string;
  /** docIds of documents this tab has left: their late reports are ignored. */
  retired?: Set<string>;
  /** The page in the tab can't run Winnow (browser page, store, PDF, image…): "Not available". */
  blocked?: boolean;
  /** URL the last probe was for (probing is skipped while it still applies). */
  probedUrl?: string;
  /** The top document's first scan has started: child frames may describe themselves (M6). */
  framesGo?: boolean;
}

const tabs = new Map<number, TabState>();
const modelMs = new Ring(300);
const visibleToVerdictMs = new Ring(300);
let settingsCache: Settings | null = null;
let activeTabId: number | undefined;

async function settings(): Promise<Settings> {
  settingsCache ??= await loadSettings();
  return settingsCache;
}

/** Queue for model-server requests (the built-in model needs none: it answers in microseconds). */
const scheduler = new Scheduler({
  run: async (batch, signal) => (await getServerBackend(await settings())).judge(batch, signal),
  deadlineMs: () => settingsCache?.backend.server.timeoutMs ?? 20000,
  maxConcurrent: () => settingsCache?.concurrency ?? 4,
  activeTab: () => activeTabId,
});

function tabState(tabId: number, url = ''): TabState {
  let t = tabs.get(tabId);
  if (!t) {
    t = { url, frames: new Map() };
    tabs.set(tabId, t);
  }
  return t;
}

/** Forget everything reported for the tab's old document(s). */
function resetTab(t: TabState, url: string): void {
  t.retired ??= new Set();
  for (const f of t.frames.values()) t.retired.add(f.docId);
  if (t.retired.size > 50) t.retired = new Set([...t.retired].slice(-20));
  t.frames.clear();
  t.frameUrls?.clear();
  t.url = url;
  t.lastError = undefined;
  t.framesGo = false;
}

/** Pages a content script can run on at all (decideRun also allows file:). */
const isPageUrl = (url: string) => /^(https?|file):/i.test(url);

/**
 * Look at the document in the tab's top frame: is Winnow's content script running there
 * ('live'), is it an ordinary page it could be injected into ('page'), or neither ('none':
 * a PDF or image viewer, the Web Store, file: without access, an error page…)?
 * executeScript runs in the extension's isolated world, the same one as the content script.
 */
async function probeTab(tabId: number): Promise<'live' | 'page' | 'none'> {
  try {
    const [r] = await chrome.scripting.executeScript({
      target: { tabId, frameIds: [0] },
      func: () => ({ live: !!(window as unknown as { __winnowLoaded?: unknown }).__winnowLoaded, type: document.contentType }),
    });
    const v = r?.result as { live: boolean; type: string } | undefined;
    // The content script does load into the PDF viewer's document (application/pdf); that
    // is still not a page Winnow can do anything on.
    if (!v || !/html/i.test(v.type)) return 'none';
    return v.live ? 'live' : 'page';
  } catch {
    return 'none';
  }
}

/** Settle a tab whose top document hasn't reported since its last navigation. */
async function settleTab(tabId: number, t: TabState): Promise<void> {
  const url = t.url;
  const r = await probeTab(tabId);
  if (t.url !== url) return; // navigated again meanwhile
  t.probedUrl = url;
  t.pending = false;
  if (r === 'live') {
    t.blocked = false; // same document (SPA/hash change), or its hello is on the way
    // The badge was blanked while the navigation was pending, and a document whose counts did not
    // change sends no new report: without this the number stayed away (round 9).
    void updateBadge(tabId);
    return;
  }
  resetTab(t, url);
  t.blocked = r === 'none';
  void updateBadge(tabId);
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

let rulesCache: UserRule[] | null = null;
async function rules(): Promise<UserRule[]> {
  rulesCache ??= await loadRules();
  return rulesCache;
}

async function helloFor(url: string, frameUrl?: string): Promise<HelloResponse> {
  const s = await settings();
  const host = hostOf(url);
  let run = decideRun(s, url);
  // Child frames run only when they belong to the page's own site. Large cross-site frames
  // are embeds (players, maps, comment widgets); Winnow judges them from the outside and
  // never edits their insides.
  if (run.enabled && frameUrl && !sameSite(hostOf(frameUrl), hostOf(url))) run = { enabled: false, auto: false, reason: 'cross-site-frame' };
  return {
    run,
    threshold: s.threshold,
    highlightOnly: s.highlightOnly,
    debug: s.debug,
    maxCandidates: s.maxCandidates,
    backend: s.backend.kind,
    hybrid: s.backend.kind === 'builtin' && s.backend.hybrid && serverConfigured(s),
    userRules: host ? forSite(await rules(), siteKey(host)) : undefined,
  };
}

// ------------------------------------------------------------------ badge

/**
 * One badge update at a time per tab, each reading the tab's state when it runs (N10: two updates
 * that overlapped could leave the count of one and the tooltip of the other, "9" beside "5 ads
 * hidden so far"). The title is set first, together with the text, so they never disagree for
 * longer than one call.
 */
const badgeChains = new Map<number, Promise<void>>();
function updateBadge(tabId: number): Promise<void> {
  const next = (badgeChains.get(tabId) ?? Promise.resolve()).then(() => paintBadge(tabId));
  badgeChains.set(tabId, next);
  void next.then(() => {
    if (badgeChains.get(tabId) === next) badgeChains.delete(tabId);
  });
  return next;
}

async function paintBadge(tabId: number): Promise<void> {
  const t = tabs.get(tabId);
  if (!t) return;
  // A same-site load can still be the old document changing routes. Retain
  // its reports for settleTab, but don't repaint its count on the new page.
  const sum = summarize(tabId, t, !!t.pending);
  const badge = badgeFor(sum);
  try {
    await Promise.all([chrome.action.setTitle({ tabId, title: badge.title }), chrome.action.setBadgeText({ tabId, text: badge.text })]);
    await chrome.action.setBadgeBackgroundColor({ tabId, color: badge.color });
    await chrome.action.setBadgeTextColor?.({ tabId, color: badge.textColor });
    const off = !sum.run.enabled;
    await chrome.action.setIcon({
      tabId,
      path: off
        ? { 16: 'icons/icon-off-16.png', 32: 'icons/icon-off-32.png' }
        : { 16: 'icons/icon-16.png', 32: 'icons/icon-32.png' },
    });
  } catch {
    /* tab closed */
  }
}

function summarize(tabId: number, t: TabState, suppressReports = false): TabSummary {
  const s = settingsCache;
  const run = s ? decideRun(s, t.url) : { enabled: false, auto: false, reason: 'unsupported' as const };
  let hidden = 0;
  let judged = 0;
  let candidates = 0;
  let unsure = 0;
  let failed = 0;
  let limited = false;
  let revealed = false;
  let reviewing = 0;
  let empty = 0;
  let byYou = 0;
  let scanned = false;
  let contested = 0;
  let stopped = false;
  const popups = new Set<string>();
  const popupsShown = new Set<string>();
  const popupsSkipped = new Set<string>();
  let reportedAt = 0;
  let phase: FrameReport['phase'] = 'idle';
  let error: string | undefined;
  let errorCode: BackendErrorCode | undefined;
  const rank: Record<FrameReport['phase'], number> = { off: 0, idle: 1, done: 2, scanning: 3, error: 4 };
  // A page Winnow can't run on shows nothing from whatever the tab showed before.
  for (const f of t.blocked || suppressReports ? [] : t.frames.values()) {
    hidden += f.hidden;
    empty += f.empty ?? 0;
    byYou += f.byYou ?? 0;
    scanned ||= f.scanned ?? f.phase !== 'idle';
    judged += f.judged;
    candidates += f.candidates;
    unsure += f.unsure;
    failed += f.failed ?? 0;
    limited ||= !!f.limited;
    contested += f.contested ?? 0;
    revealed ||= f.revealed;
    if (f.revealed) reviewing += Math.min(f.hidden, f.reviewing ?? f.hidden);
    stopped ||= !!f.stopped;
    for (const id of f.popups ?? []) popups.add(id);
    for (const id of f.popupsShown ?? []) popupsShown.add(id);
    for (const id of f.popupsSkipped ?? []) popupsSkipped.add(id);
    reportedAt = Math.max(reportedAt, f.at ?? 0);
    const now = f.again ? 'done' : f.phase;
    if (rank[now] > rank[phase]) phase = now;
    if (f.error) {
      error = f.error;
      errorCode = f.errorCode;
    }
  }
  if (phase === 'error' && !error && t.lastError) {
    error = t.lastError.message;
    errorCode = t.lastError.code;
  }
  return {
    tabId,
    url: t.url,
    host: hostOf(t.url),
    supported: run.reason !== 'unsupported' && !t.blocked,
    run,
    phase: run.enabled ? phase : 'off',
    hidden,
    empty,
    byYou,
    scanned,
    judged,
    candidates,
    unsure,
    revealed,
    ...(revealed ? { reviewing } : {}),
    error,
    errorCode,
    ...(stopped ? { stopped } : {}),
    ...(popups.size ? { popups: [...popups] } : {}),
    ...(popupsShown.size ? { popupsShown: [...popupsShown] } : {}),
    ...(popupsSkipped.size ? { popupsSkipped: [...popupsSkipped] } : {}),
    failed,
    limited,
    contested,
    connected: t.frames.has(0),
    reportedAt,
  };
}

// --------------------------------------------------------- content messages

/**
 * Round 7: child frames' self-descriptions, per tab, by the random token each frame chose.
 * Memory only (a few hundred bytes each); a tab's entries go when its top document changes
 * or the tab closes. Only a content script of the same tab can read them.
 */
const frameSelves = new Map<number, Map<string, StoredSelf & { at: number }>>();
const FRAME_SELF_CAP = 400;
let noticeWrites = Promise.resolve();

async function onContentMessage(msg: ContentToSw, sender: chrome.runtime.MessageSender): Promise<unknown> {
  const tabId = sender.tab?.id;
  const frameId = sender.frameId ?? 0;
  if (tabId === undefined || tabId < 0) return undefined;
  const topUrl = sender.tab?.url ?? '';
  switch (msg.type) {
    case 'ruleTold': {
      // Once per rule, not once per visit (F6).
      const got = ((await chrome.storage.local.get('toldRules')).toldRules as string[] | undefined) ?? [];
      if (got.includes(msg.id)) return { told: true };
      await chrome.storage.local.set({ toldRules: [...got, msg.id].slice(-500) }).catch(() => undefined);
      return { told: false };
    }
    case 'ruleApplied': {
      // Serialize read-modify-write across tabs. The content script returns
      // one slot only if it claimed it and subsequently restored the pop-up.
      const update = noticeWrites.then(async () => {
        const live = new Set((await rules()).map((r) => r.id));
        if (!live.has(msg.id)) return { n: 0 };
        const seen = ((await chrome.storage.local.get('appliedRules')).appliedRules as Record<string, number> | undefined) ?? {};
        const count = seen[msg.id] ?? 0;
        if (!msg.reversed && count >= 3) return { n: 0 };
        const n = msg.reversed ? Math.max(0, count - 1) : count + 1;
        const kept = Object.fromEntries(Object.entries(seen).filter(([id]) => live.has(id)));
        await chrome.storage.local.set({ appliedRules: { ...kept, [msg.id]: n } });
        return { n };
      });
      noticeWrites = update.then(() => {}, () => {});
      return update.catch(() => ({ n: 0 }));
    }
    case 'pickerEsc':
      // Esc in a frame that had focus while the picker was open in the top frame.
      if (frameId !== 0) await sendToTab(tabId, { type: 'pickerEsc' }, 0);
      return undefined;
    case 'hello': {
      const t = tabState(tabId, topUrl);
      if (frameId === 0) {
        t.url = msg.url;
        // A new top document invalidates every frame of the old one.
        for (const id of [...t.frames.keys()]) if (id !== 0 || t.frames.get(0)?.docId !== msg.docId) t.frames.delete(id);
        t.frameUrls?.clear();
        // Child frames' self-reports are not dropped here: a child of this document can report
        // before the top document's (document_idle) hello arrives. The old document's reports
        // go on its pagehide ('bye'), and the store is capped per tab.
        scheduler.dropFramesExcept(tabId, 0, msg.docId);
        t.lastError = undefined;
      } else if (topUrl) {
        t.url ||= topUrl;
      }
      t.retired?.delete(msg.docId);
      (t.frameUrls ??= new Map()).set(frameId, msg.url);
      scheduler.register(tabId, frameId, msg.docId, 0);
      const hello = frameId === 0 ? await helloFor(msg.url) : await helloFor(t.url || topUrl, msg.url);
      if (frameId !== 0 && !hello.run.enabled) return hello; // not tracked: it never scans
      t.frames.set(frameId, { docId: msg.docId, phase: hello.run.enabled ? 'idle' : 'off', hidden: 0, judged: 0, candidates: 0, unsure: 0, failed: 0, limited: false, revealed: false });
      void updateBadge(tabId);
      return hello;
    }
    case 'frameFull': {
      // A child frame large enough to be scanned itself (content/frames.ts).
      if (frameId === 0) return undefined;
      try {
        await chrome.scripting.executeScript({ target: sender.documentId ? { tabId, documentIds: [sender.documentId] } : { tabId, frameIds: [frameId] }, files: ['content.js'] });
      } catch {
        /* the frame has gone */
      }
      return undefined;
    }
    case 'playerWatch': {
      // Only the top document can request a watch. Always allow teardown,
      // including when the reader has just paused this site.
      if (frameId !== 0 || (msg.index !== null && !decideRun(await settings(), topUrl).enabled)) return;
      return sendToTab(tabId, msg);
    }
    case 'playerSignal': {
      if (frameId === 0 || !decideRun(await settings(), topUrl).enabled) return false;
      return sendToTab(tabId, msg, 0);
    }
    case 'frameCheck': {
      // Does Winnow run on the page this child frame is in? (Frames follow their page.) In
      // Manual mode, not until the page's own scan has started (M6: "nothing runs until you
      // ask" holds in frames too): the frame waits for a 'frameGo'.
      if (frameId === 0) return { ok: false };
      const s = await settings();
      const run = decideRun(s, topUrl);
      if (!run.enabled) return { ok: false };
      if (run.auto || tabs.get(tabId)?.framesGo) return { ok: true };
      return { ok: false, wait: true };
    }
    case 'frameSelf': {
      if (frameId === 0 || typeof msg.token !== 'string' || !/^[a-z0-9]{8,40}$/.test(msg.token)) return undefined;
      const self = cleanSelf(msg.self);
      if (!self) return undefined;
      if (!decideRun(await settings(), topUrl).enabled) return undefined; // never stored where Winnow doesn't run
      let m = frameSelves.get(tabId);
      if (!m) frameSelves.set(tabId, (m = new Map()));
      if (m.size >= FRAME_SELF_CAP) {
        const old = [...m.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, FRAME_SELF_CAP / 4);
        for (const [k] of old) m.delete(k);
      }
      const kids = (Array.isArray(msg.kids) ? msg.kids : []).slice(0, 24).flatMap((k) => {
        const [token, share] = String(k).split(':');
        return /^[a-z0-9]{8,40}$/.test(token ?? '') ? [{ token, share: Math.max(0, Math.min(1, Number(share) || 0)) }] : [];
      });
      m.set(msg.token, { self, kids, at: Date.now() });
      return { ok: true };
    }
    case 'frameSelfGet': {
      const m = frameSelves.get(tabId);
      const out: Record<string, unknown> = {};
      if (m && Array.isArray(msg.tokens)) for (const t of msg.tokens.slice(0, 200)) {
        const merged = typeof t === 'string' ? mergeSelf(t, (x) => m.get(x)) : undefined;
        if (merged) out[t] = merged;
      }
      return out;
    }
    case 'bye': {
      // The top document is going away. Its counts stop describing the tab now, not when
      // the next page's first scan reports (tester, Chrome: "3 hidden" lingered on the next site).
      const t = tabs.get(tabId);
      if (frameId !== 0 || !t || t.frames.get(0)?.docId !== msg.docId) return undefined;
      resetTab(t, t.url);
      frameSelves.delete(tabId);
      t.pending = true;
      t.navDoc = undefined;
      void updateBadge(tabId);
      return undefined;
    }
    case 'navigated': {
      scheduler.register(tabId, frameId, msg.docId, msg.generation);
      return { ok: true };
    }
    case 'judge': {
      const tag: BatchTag = { tabId, frameId, docId: msg.docId, generation: msg.generation, batchId: msg.batchId };
      return handleJudge(tag, msg, topUrl);
    }
    case 'report': {
      const t = tabState(tabId, topUrl);
      const prev = t.frames.get(frameId);
      if (prev && prev.docId !== msg.docId) return undefined;
      if (t.retired?.has(msg.docId)) return undefined; // a document the tab has left
      if (frameId === 0) {
        // A new top document reporting settles a navigation (the old one keeps `pending` set
        // until probeTab() sees it is still there: same-document URL changes).
        if (t.pending && msg.docId !== t.navDoc) t.pending = false;
        t.blocked = false;
        // Round 7 (M6): the page's first scan has started: child frames that were waiting may
        // now describe themselves (in Manual mode they stay silent until then).
        if (msg.state.scanned && !t.framesGo) {
          t.framesGo = true;
          void chrome.tabs.sendMessage(tabId, { type: 'frameGo' }).catch(() => undefined);
        }
      }
      const { latencies, ...rest } = msg.state;
      if (latencies?.length) visibleToVerdictMs.push(...latencies);
      t.frames.set(frameId, { ...rest, docId: msg.docId, at: Date.now() });
      void updateBadge(tabId);
      void persistTabs();
      return undefined;
    }
    case 'correction': {
      const s = await settings();
      if (s.labelLog) await correctLabels(msg.logIds, msg.correction).catch(() => undefined);
      return undefined;
    }
    case 'userRule':
      return onUserRule(msg, tabState(tabId, topUrl).url || topUrl);
  }
  return undefined;
}

/**
 * Judge a message's regions.
 *  - Built-in model: every region is scored at once, in the service worker (microseconds).
 *    With the hybrid option on, regions it is unsure about are listed in `escalate`; the content
 *    script sends those back with stage 'server' (so the built-in hides are never held up).
 *  - Model server (backend 'server', or stage 'server'): one request per region, all through
 *    the scheduler (which caps concurrency). One region failing never fails the others.
 */
async function handleJudge(tag: BatchTag, msg: Extract<ContentToSw, { type: 'judge' }>, topUrl: string): Promise<JudgeResponse> {
  const s = await settings();
  const batch = msg.batch;
  const run = decideRun(s, tabState(tag.tabId).url || topUrl);
  if (!run.enabled) return { ok: false, error: 'stale', message: 'Paused on this site', stale: true };
  const useServer = s.backend.kind === 'server' || msg.stage === 'server';
  if (msg.stage === 'server' && !(s.backend.hybrid && serverConfigured(s))) return { ok: false, error: 'stale', message: 'Hybrid mode is off', stale: true };
  const started = performance.now();
  const t = tabs.get(tag.tabId);
  const verdicts: Record<string, Judgement> = {};
  const errors: Record<string, { code: BackendErrorCode; message: string }> = {};
  let model = '';
  let escalate: string[] | undefined;
  let candidates = batch.candidates;
  if (!useServer) {
    candidates = batch.candidates.slice(0, 64);
    try {
      const out = await (await getBackend(s)).judge({ candidates, context: batch.context }, AbortSignal.timeout(5000));
      Object.assign(verdicts, out.verdicts);
      model = out.model;
      modelMs.push(out.ms);
    } catch (e) {
      const err = e instanceof BackendError ? e : new BackendError('server-error', String(e));
      return { ok: false, error: err.code, message: err.message };
    }
    if (s.backend.hybrid && serverConfigured(s)) {
      escalate = candidates.filter((c) => verdicts[c.id]?.verdict === 'unsure' && hybridEligible(c.d)).map((c) => c.id);
      if (!escalate.length) escalate = undefined;
    }
  } else {
    candidates = batch.candidates.slice(0, 8);
    const results = await Promise.all(candidates.map((c) => scheduler.submit(tag, { candidates: [c], context: batch.context })));
    let stale = 0;
    candidates.forEach((c, i) => {
      const r = results[i]!;
      if (r.ok) {
        const v = r.outcome.verdicts[c.id];
        if (v) verdicts[c.id] = { ...v, source: 'server' };
        else errors[c.id] = { code: 'bad-output', message: 'No verdict for this page part' };
        model = r.outcome.model;
        modelMs.push(r.outcome.ms);
      } else if (r.stale) {
        stale++;
      } else {
        errors[c.id] = { code: r.error.code, message: r.error.message };
      }
    });
    if (stale === candidates.length) return { ok: false, error: 'stale', message: 'Document changed', stale: true };
  }
  const firstErr = Object.values(errors)[0];
  if (t && !(msg.stage === 'server' && !firstErr)) t.lastError = firstErr ? { ...firstErr, at: Date.now() } : undefined;
  if (s.debug && firstErr) console.debug('[winnow] region failed', firstErr.code, firstErr.message);
  const logIds: Record<string, string> = {};
  if (s.labelLog) {
    const records: LabelRecord[] = [];
    const host = hostOf(t?.url || topUrl);
    for (const c of candidates) {
      const v = verdicts[c.id];
      if (!v) continue;
      const id = crypto.randomUUID();
      logIds[c.id] = id;
      // Log the final outcome (after the evidence policy), not only the raw model verdict.
      const d = decide(c.d, v, s.threshold);
      records.push({
        id,
        ts: Date.now(),
        host,
        model,
        promptVersion: v.source === 'builtin' ? model : PROMPT_VERSION,
        descriptor: c.d,
        verdict: v.verdict,
        p: v.p,
        pAd: v.pAd,
        source: v.source,
        decision: d.action,
        rule: d.rule,
        reason: d.reason,
        hidden: d.action === 'hide' && !s.highlightOnly,
      });
    }
    void addLabels(records).catch((e) => console.warn('[winnow] label log write failed', e));
  }
  return { ok: true, verdicts, errors, logIds, ms: performance.now() - started, model, escalate };
}

/**
 * The user's own decision on a region, remembered for the site (src/shared/userRules.ts) and,
 * when the label log is on, recorded there as a user label.
 */
async function onUserRule(msg: Extract<ContentToSw, { type: 'userRule' }>, pageUrl: string): Promise<{ ok: boolean; id?: string; message?: string }> {
  const host = hostOf(pageUrl);
  if (!host) return { ok: false };
  const site = siteKey(host);
  let all = await rules();
  let id: string | undefined;
  if (msg.forget) all = all.filter((r) => r.id !== msg.forget);
  if (msg.action === 'unkeep') {
    all = all.filter((r) => !(r.site === site && r.action === 'keep' && ((!!r.sig && r.sig === msg.rule.sig) || (!!r.path && r.path === msg.rule.path && r.shape === msg.rule.shape))));
  } else if (msg.action !== 'forget') {
    const rule = newRule(site, msg.action, msg.rule);
    id = rule.id;
    all = upsert(all, rule);
  }
  try {
    await saveRules(all);
  } catch (e) {
    // Not saved (N12): keep the stored list as it was and say why.
    rulesCache = null;
    return { ok: false, message: saveFailure(e) };
  }
  rulesCache = all;
  // Every open tab of the site applies the new list at once (N7).
  void broadcastSettings();
  const s = await settings();
  if (s.labelLog && msg.action !== 'forget') {
    const correction = msg.action === 'keep' ? 'not-ad' : msg.action === 'unkeep' ? 'hide-again' : undefined;
    if (correction && msg.logIds?.length) await correctLabels(msg.logIds, correction).catch(() => undefined);
    // A user decision with no model record behind it becomes a user-labelled record.
    if (msg.descriptor && (msg.action === 'hide' || !msg.logIds?.length)) {
      await addLabels([
        {
          id: crypto.randomUUID(),
          ts: Date.now(),
          host,
          model: 'user',
          promptVersion: '',
          descriptor: msg.descriptor,
          verdict: msg.action === 'hide' ? 'ad' : 'keep',
          p: 1,
          source: 'user',
          decision: msg.action === 'hide' ? 'hide' : 'keep',
          rule: 'user',
          reason: msg.action === 'hide' ? 'you hid this ("Hide this")' : 'you marked this “Not an ad”',
          hidden: msg.action === 'hide',
          correction: correction ?? undefined,
          correctedAt: Date.now(),
        },
      ]).catch(() => undefined);
    }
  }
  return { ok: true, id };
}

// ---------------------------------------------------------- popup messages

async function sendToTab(tabId: number, msg: SwToContent, frameId?: number): Promise<unknown> {
  try {
    return await chrome.tabs.sendMessage(tabId, msg, frameId === undefined ? undefined : { frameId });
  } catch {
    return undefined;
  }
}

/** Content scripts are only declared for new page loads; inject into tabs opened before install. */
async function ensureInjected(tabId: number): Promise<boolean> {
  // Always ping: after an extension update, open tabs hold an orphaned copy that can't answer.
  const pong = await sendToTab(tabId, { type: 'getState' }, 0);
  if (pong) return true;
  try {
    await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ['content.js'] });
    await chrome.scripting.insertCSS({ target: { tabId, allFrames: true }, files: ['content.css'] });
    await new Promise((r) => setTimeout(r, 150));
    return true;
  } catch {
    return false;
  }
}

// The Settings document can disappear during a write. Keep the ordered
// read/modify/write here and let the storage listener notify running tabs.
// A slow tab must not hold up the next keyboard change.
let thresholdWrites = Promise.resolve();

async function onPopupMessage(msg: PopupToSw): Promise<unknown> {
  switch (msg.type) {
    case 'popupState': {
      const tab = await chrome.tabs.get(msg.tabId).catch(() => undefined);
      await settings();
      // The browser gives no URL for its own pages (chrome://, the new-tab page…).
      const url = tab?.url ?? '';
      const t = tabState(msg.tabId, url);
      if (!isPageUrl(url)) {
        if (t.url !== url || t.frames.size) resetTab(t, url);
        t.blocked = true;
        t.pending = false;
      } else if (hostOf(url) !== hostOf(t.url) || t.url.startsWith('file:') !== url.startsWith('file:')) {
        resetTab(t, url);
        t.blocked = false;
        t.pending = true;
        t.navDoc = undefined;
      } else if (!t.frames.has(0)) {
        t.url = url;
      }
      // No content script has reported for what the tab shows now: find out what it is.
      if (isPageUrl(url) && tab?.status === 'complete' && (t.pending || (!t.frames.has(0) && t.probedUrl !== url))) await settleTab(msg.tabId, t);
      const s = await settings();
      // The first hides may already be on screen during the content
      // script's 150 ms reporting window. The first Tab after Run must
      // be able to reach Review. Never block the panel on a busy tab.
      const top = t.frames.get(0);
      if (msg.opening && top && !top.hidden && !t.pending && !t.blocked && top.phase !== 'off') {
        const live = await Promise.race([
          sendToTab(msg.tabId, { type: 'getState', forDocument: top.docId }, 0),
          new Promise<undefined>(resolve => setTimeout(resolve, 120)),
        ]) as FrameReport | undefined;
        if (live?.hidden && t.frames.get(0) === top && !t.pending && !t.blocked) {
          t.frames.set(0, { ...live, docId: top.docId, at: top.at });
        }
      }
      const sum = summarize(msg.tabId, t);
      const host = sum.host;
      return {
        summary: { ...sum, ...(tab?.status === 'loading' ? { loading: true } : {}) },
        settings: {
          mode: s.mode,
          highlightOnly: s.highlightOnly,
          debug: s.debug,
          model: s.backend.server.model,
          baseUrl: s.backend.server.baseUrl,
          backend: s.backend.kind,
          hybrid: s.backend.kind === 'builtin' && s.backend.hybrid && serverConfigured(s),
          migrated: s.migrated ?? null,
        },
        rules: {
          never: host ? s.neverRun.filter((p) => matchPattern(p, host)) : [],
          always: host ? s.alwaysRun.filter((p) => matchPattern(p, host)) : [],
          siteKey: host ? siteKey(host) : '',
        },
        lastError: t.lastError ?? null,
        stats: s.debug ? { model: modelMs.summary(), visible: visibleToVerdictMs.summary() } : null,
      };
    }
    case 'runTab': {
      // Show at once that a scan was asked for (injecting waits for a loading page); the page's
      // first report replaces this.
      await chrome.action.setBadgeText({ tabId: msg.tabId, text: '…' }).catch(() => undefined);
      await chrome.action.setBadgeBackgroundColor({ tabId: msg.tabId, color: BADGE_COLORS.scanning }).catch(() => undefined);
      await chrome.action.setBadgeTextColor?.({ tabId: msg.tabId, color: BADGE_TEXT_COLOR })?.catch(() => undefined);
      const ok = await ensureInjected(msg.tabId);
      if (!ok) {
        void updateBadge(msg.tabId);
        return { ok: false, message: 'Winnow can’t run on this page.' };
      }
      void getBackend(await settings()).then((b) => b.warmup());
      await sendToTab(msg.tabId, { type: 'run', via: msg.via });
      return { ok: true };
    }
    case 'pickTab': {
      const ok = await ensureInjected(msg.tabId);
      if (!ok) return { ok: false, message: 'Winnow can’t run on this page.' };
      // The picker is driven by keys as well as the mouse: bring the page's window forward first.
      await chrome.tabs.get(msg.tabId).then((t) => chrome.windows.update(t.windowId, { focused: true })).catch(() => undefined);
      const r = (await sendToTab(msg.tabId, { type: 'pick' }, 0)) as { ok?: boolean } | undefined;
      return r?.ok ? { ok: true } : { ok: false, message: 'Winnow is paused on this site.' };
    }
    case 'showPopupTab':
      await sendToTab(msg.tabId, { type: 'showPopup' });
      return { ok: true };
    case 'haltTab':
      await sendToTab(msg.tabId, { type: 'halt' });
      return { ok: true };
    case 'listRules':
      return { ok: true, rules: await rules() };
    case 'removeRule': {
      const all = msg.id === 'all' ? [] : (await rules()).filter((r) => r.id !== msg.id);
      try {
        await saveRules(all);
      } catch (e) {
        rulesCache = null;
        return { ok: false, message: saveFailure(e) };
      }
      rulesCache = all;
      await broadcastSettings();
      return { ok: true };
    }
    case 'dismissMigration':
      try {
        settingsCache = await saveSettings({ migrated: null });
      } catch (e) {
        return { ok: false, message: saveFailure(e) };
      }
      return { ok: true };
    case 'revealTab': {
      await sendToTab(msg.tabId, { type: 'reveal', on: msg.on });
      return { ok: true };
    }
    case 'siteRule': {
      const tab = await chrome.tabs.get(msg.tabId).catch(() => undefined);
      const host = hostOf(tab?.url ?? '');
      if (!host) return { ok: false };
      const s = await settings();
      const key = siteKey(host);
      let never = [...s.neverRun];
      let always = [...s.alwaysRun];
      if (msg.action === 'pause') {
        always = always.filter((p) => p !== key && p !== host);
        if (!firstMatch(never, host)) never.push(key);
      } else if (msg.action === 'resume') {
        never = never.filter((p) => !matchPattern(p, host));
      } else if (msg.action === 'always') {
        never = never.filter((p) => !matchPattern(p, host));
        if (!firstMatch(always, host)) always.push(key);
      } else if (msg.action === 'unalways') {
        always = always.filter((p) => !matchPattern(p, host));
      }
      try {
        settingsCache = await saveSettings({ neverRun: never, alwaysRun: always });
      } catch (e) {
        settingsCache = null;
        return { ok: false, message: saveFailure(e) };
      }
      await broadcastSettings();
      return { ok: true };
    }
    case 'testConnection':
      // The button lives in the model-server section: it always tests the server.
      return testConnection(await getServerBackend(await loadSettings()));
    case 'listModels': {
      try {
        const b = await getServerBackend(await loadSettings());
        if (!b.listModels) return { ok: true, models: [] };
        const models = await b.listModels(AbortSignal.timeout(8000));
        return { ok: true, models: models.map((m) => m.id) };
      } catch (e) {
        const err = e instanceof BackendError ? e : new BackendError('unreachable', String(e));
        return { ok: false, error: err.code, message: err.message };
      }
    }
    case 'backendStatus':
      return (await getBackend(await settings())).status(AbortSignal.timeout(5000));
    case 'setThreshold': {
      const value = msg.value;
      if (!Number.isFinite(value) || value < 0.6 || value > 0.95) return { ok: false };
      const write = thresholdWrites.then(() => saveSettings({ threshold: value }));
      thresholdWrites = write.then(() => undefined, () => undefined);
      return write.then(() => ({ ok: true }), e => ({ ok: false, error: saveFailure(e) }));
    }
    case 'settingsChanged':
      settingsCache = await loadSettings();
      await broadcastSettings();
      return { ok: true };
    case 'stats':
      return { model: modelMs.summary(), visible: visibleToVerdictMs.summary(), pending: scheduler.pending };
  }
  return undefined;
}

/**
 * Push the new run decision/settings to every frame we know about. Each frame gets the hello
 * for its own URL: a cross-site child frame must stay off (Winnow never edits its insides),
 * so it can't be sent the top frame's hello (reviewer round 2, N5).
 */
async function broadcastSettings(): Promise<void> {
  for (const [tabId, t] of tabs) {
    await sendToTab(tabId, { type: 'settings', hello: await helloFor(t.url) }, 0);
    for (const [frameId, url] of t.frameUrls ?? []) {
      if (frameId !== 0) await sendToTab(tabId, { type: 'settings', hello: await helloFor(t.url, url) }, frameId);
    }
    void updateBadge(tabId);
  }
}

// ---------------------------------------------------------------- wiring

chrome.runtime.onMessage.addListener((msg: { type?: string }, sender, sendResponse) => {
  const fromContent = !!sender.tab && sender.id === chrome.runtime.id && !sender.url?.startsWith(`chrome-extension://${chrome.runtime.id}/`);
  if (sender.id !== chrome.runtime.id) return false;
  const p = fromContent ? onContentMessage(msg as ContentToSw, sender) : onPopupMessage(msg as PopupToSw);
  p.then(sendResponse, (e) => {
    console.warn('[winnow] message handler failed', msg.type, e);
    sendResponse(undefined);
  });
  return true;
});

const syncAuto = () => syncAutoScript(() => Promise.all([loadSettings(), loadRules()]));

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes[STORAGE_KEYS.SETTINGS_KEY] || changes[USER_RULES_KEY])) void syncAuto();
  // Rules written elsewhere (Settings, another worker instance): read them again on next use.
  if (area === 'local' && changes[USER_RULES_KEY]) rulesCache = null;
  if (area === 'local' && (changes[STORAGE_KEYS.SETTINGS_KEY] || changes[STORAGE_KEYS.SECRETS_KEY])) {
    void loadSettings().then((s) => {
      const prev = settingsCache;
      settingsCache = s;
      const relevant =
        !prev ||
        prev.mode !== s.mode ||
        prev.threshold !== s.threshold ||
        prev.highlightOnly !== s.highlightOnly ||
        prev.debug !== s.debug ||
        prev.alwaysRun.join() !== s.alwaysRun.join() ||
        prev.neverRun.join() !== s.neverRun.join();
      if (relevant) void broadcastSettings();
    });
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  tabs.delete(tabId);
  frameSelves.delete(tabId);
  scheduler.dropTab(tabId);
  void persistTabs();
});

/**
 * Tab state belongs to one navigation. `loading` fires for new documents and also for
 * same-document URL changes (pushState, hash), which the content script keeps handling, so
 * state is only dropped at once when the tab leaves for another site or for a page no
 * content script runs on (the browser gives no URL for its own pages). Otherwise the
 * navigation stays `pending` until the new document reports or, once loaded, probeTab()
 * finds out what the tab shows (a PDF on the same site reports nothing at all).
 */
chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  const t = tabs.get(tabId);
  if (!t) return;
  if (info.status === 'loading') {
    const url = info.url ?? tab.url ?? '';
    if (!isPageUrl(url)) {
      resetTab(t, url);
      t.blocked = true;
      t.pending = false;
    } else {
      if (hostOf(url) !== hostOf(t.url)) resetTab(t, url);
      else t.url = url;
      t.navDoc = t.frames.get(0)?.docId;
      t.blocked = false;
      t.pending = true;
      t.probedUrl = undefined;
    }
    void updateBadge(tabId);
  } else if (info.url && isPageUrl(info.url) && hostOf(info.url) !== hostOf(t.url)) {
    // The URL of a navigation can arrive after its 'loading' event (which still carried the
    // old address): a different site means the old counts are gone.
    resetTab(t, info.url);
    t.navDoc = undefined;
    t.blocked = false;
    t.pending = true;
    t.probedUrl = undefined;
    void updateBadge(tabId);
  } else if (info.status === 'complete' && isPageUrl(tab.url ?? '')) {
    // Give a new document's content script a moment to say hello first. The badge is drawn again
    // either way: the browser clears it on a navigation, quick route changes overlap, and counts
    // that did not change bring no new report (round 10: the number could stay away).
    setTimeout(() => {
      if (tabs.get(tabId) !== t) return;
      if (t.pending) void settleTab(tabId, t);
      else void updateBadge(tabId);
    }, 600);
  }
});

chrome.tabs.onActivated.addListener(({ tabId }) => {
  activeTabId = tabId;
});

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'hide-ads') return;
  const tabId = tab?.id ?? (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.id;
  if (tabId === undefined) return;
  await onPopupMessage({ type: 'runTab', tabId, via: 'shortcut' });
});

chrome.runtime.onInstalled.addListener(async (details) => {
  void syncAuto(); // an update drops registered scripts
  try {
    // Keep settings and the API key away from content scripts.
    await chrome.storage.local.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' });
  } catch {
    /* older Chromium: content scripts never read storage anyway */
  }
  if (details.reason === 'install') {
    // Once, on the first install: not again after an update that the browser reports as an
    // install, also when the page was closed without Finish (round 10, G12).
    const s = await loadSettings();
    const before = Object.keys(await chrome.storage.local.get(null));
    await chrome.storage.local.set({ welcomed: true }).catch(() => undefined);
    if (!s.onboarded && !before.length) await chrome.tabs.create({ url: chrome.runtime.getURL('onboarding.html') });
  }
});

// Persist the per-tab summary so the popup/badge survive a service-worker restart.
let persistTimer: ReturnType<typeof setTimeout> | undefined;
async function persistTabs(): Promise<void> {
  clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    const out: Record<string, unknown> = {};
    for (const [id, t] of tabs) out[id] = { url: t.url, frames: [...t.frames], frameUrls: [...(t.frameUrls ?? [])] };
    void chrome.storage.session.set({ tabs: out }).catch(() => undefined);
  }, 300);
}

async function restore(): Promise<void> {
  try {
    const got = await chrome.storage.session.get('tabs');
    const saved = got.tabs as Record<string, { url: string; frames: [number, FrameState][]; frameUrls?: [number, string][] }> | undefined;
    if (saved) {
      for (const [id, t] of Object.entries(saved)) {
        const tabId = Number(id);
        if (tabs.has(tabId)) continue;
        tabs.set(tabId, { url: t.url, frames: new Map(t.frames), frameUrls: new Map(t.frameUrls ?? []) });
        for (const [frameId, f] of t.frames) scheduler.register(tabId, frameId, f.docId, 0, true);
      }
    }
  } catch {
    /* ignore */
  }
  const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []);
  activeTabId = active?.id;
}
void restore();
void syncAuto();
void settings();
