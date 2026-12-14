/**
 * Settings schema, defaults and the run decision.
 *
 * Everything lives in chrome.storage.local (never sync). The API key is stored
 * under a separate key (`secrets`) that only the service worker and the options
 * page read; it is never sent to content scripts.
 */
import { firstMatch, normalizePattern } from './patterns.ts';
import type { RunDecision } from './types.ts';

export type Mode = 'manual' | 'auto';

/**
 * Backend selection.
 *  builtin  the model that ships inside the extension (default; nothing to set up)
 *  server   a local OpenAI-compatible model server (advanced)
 */
export type BackendKind = 'builtin' | 'server';

export interface ServerBackendSettings {
  baseUrl: string;
  model: string;
  /** Per-batch deadline in milliseconds. */
  timeoutMs: number;
}

export interface Settings {
  /** 1: the server-only version; 2: built-in model added (see migrate()). */
  schema: 2;
  mode: Mode;
  alwaysRun: string[];
  neverRun: string[];
  /** Model servers only: hide an `ad` verdict only when its confidence is at least this. */
  threshold: number;
  highlightOnly: boolean;
  labelLog: boolean;
  debug: boolean;
  /** Most model requests in flight at once, across all tabs. */
  concurrency: number;
  /** Most regions tracked at once per document (a live budget). */
  maxCandidates: number;
  backend: {
    kind: BackendKind;
    server: ServerBackendSettings;
    /**
     * With the built-in model: ask the model server about regions the built-in model is
     * unsure of (only when a server and model are set up). Off, and not offered in the UI:
     * measured on held-out sites with a 4B model it added 26 correct hides and 11 wrong ones
     * (docs/ARCHITECTURE.md §6). Kept, and tested, for larger models and future measurement.
     */
    hybrid: boolean;
  };
  onboarded: boolean;
  /** Set when settings from the server-only version were migrated; the popup says so once. */
  migrated?: 'from-server' | null;
}

export interface Secrets {
  apiKey: string;
}

export const DEFAULT_SETTINGS: Settings = {
  schema: 2,
  // Automatic by default since the built-in model: it is instant and needs no server.
  mode: 'auto',
  alwaysRun: [],
  neverRun: [],
  threshold: 0.7,
  highlightOnly: false,
  labelLog: false,
  debug: false,
  concurrency: 4,
  maxCandidates: 400,
  backend: {
    kind: 'builtin',
    server: { baseUrl: 'http://127.0.0.1:8000/v1', model: '', timeoutMs: 20000 },
    hybrid: false,
  },
  onboarded: false,
  migrated: null,
};

const clamp = (n: unknown, lo: number, hi: number, d: number) =>
  typeof n === 'number' && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;

function cleanList(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const item of v) {
    if (typeof item !== 'string') continue;
    const r = normalizePattern(item);
    if (r.ok && r.value && !out.includes(r.value)) out.push(r.value);
  }
  return out;
}

/**
 * Coerce anything read from storage into a valid Settings object, migrating settings saved by
 * the server-only version (schema 1, or no schema):
 *  - the built-in model becomes the backend, because it needs no server and was measured to be
 *    at least as precise; the server address, model, key and timeout are kept, so switching
 *    back is one click in Settings;
 *  - `migrated` is set when the user had a server model configured, so the popup can tell them
 *    once what changed and where their server went.
 */
export function sanitizeSettings(raw: unknown): Settings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Omit<Partial<Settings>, 'schema'> & { schema?: number };
  const d = DEFAULT_SETTINGS;
  const server = (r.backend && typeof r.backend === 'object' ? r.backend.server : undefined) ?? d.backend.server;
  const legacy = r.schema === 1; // what the server-only version always wrote
  const hadServer = legacy && typeof server?.model === 'string' && server.model.trim() !== '';
  const kind: BackendKind = legacy ? 'builtin' : r.backend?.kind === 'server' ? 'server' : 'builtin';
  return {
    schema: 2,
    mode: r.mode === 'manual' ? 'manual' : r.mode === 'auto' ? 'auto' : d.mode,
    alwaysRun: cleanList(r.alwaysRun),
    neverRun: cleanList(r.neverRun),
    threshold: clamp(r.threshold, 0.5, 0.99, d.threshold),
    highlightOnly: r.highlightOnly === true,
    labelLog: r.labelLog === true,
    debug: r.debug === true,
    concurrency: Math.round(clamp(r.concurrency, 1, 8, d.concurrency)),
    maxCandidates: Math.round(clamp(r.maxCandidates, 40, 1000, d.maxCandidates)),
    backend: {
      kind,
      hybrid: legacy ? false : r.backend?.hybrid === true,
      server: {
        baseUrl: normalizeBaseUrl(typeof server.baseUrl === 'string' ? server.baseUrl : '') || d.backend.server.baseUrl,
        model: typeof server.model === 'string' ? server.model.trim() : '',
        timeoutMs: Math.round(clamp(server.timeoutMs, 2000, 120000, d.backend.server.timeoutMs)),
      },
    },
    onboarded: r.onboarded === true,
    migrated: hadServer ? 'from-server' : r.migrated === 'from-server' ? 'from-server' : null,
  };
}

/** Trim, drop trailing slashes and a trailing "/chat/completions" someone pasted. */
export function normalizeBaseUrl(url: string): string {
  let u = url.trim().replace(/\/+$/, '');
  u = u.replace(/\/chat\/completions$/, '').replace(/\/models$/, '');
  if (!u) return '';
  try {
    const parsed = new URL(u);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return u;
  } catch {
    return '';
  }
}

/**
 * Decide what to do on a page. "Never run" always wins. In manual mode an
 * "Always run" match means automatic scanning on that site.
 */
export function decideRun(settings: Pick<Settings, 'mode' | 'alwaysRun' | 'neverRun'>, url: string): RunDecision {
  let host = '';
  let protocol = '';
  try {
    const u = new URL(url);
    host = u.hostname;
    protocol = u.protocol;
  } catch {
    return { enabled: false, auto: false, reason: 'unsupported' };
  }
  if ((protocol !== 'http:' && protocol !== 'https:' && protocol !== 'file:') || (!host && protocol !== 'file:')) {
    return { enabled: false, auto: false, reason: 'unsupported' };
  }
  const never = firstMatch(settings.neverRun, host);
  if (never) return { enabled: false, auto: false, reason: 'never-rule', rule: never };
  const always = firstMatch(settings.alwaysRun, host);
  if (always) return { enabled: true, auto: true, reason: 'always-rule', rule: always };
  return settings.mode === 'auto'
    ? { enabled: true, auto: true, reason: 'auto-mode' }
    : { enabled: true, auto: false, reason: 'manual-mode' };
}

// ------------------------------------------------------------ storage helpers

const SETTINGS_KEY = 'settings';
const SECRETS_KEY = 'secrets';

export async function loadSettings(): Promise<Settings> {
  const got = await chrome.storage.local.get(SETTINGS_KEY);
  return sanitizeSettings(got[SETTINGS_KEY]);
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const current = await loadSettings();
  const next = sanitizeSettings({ ...current, ...patch, backend: { ...current.backend, ...(patch.backend ?? {}), server: { ...current.backend.server, ...(patch.backend?.server ?? {}) } } });
  const update: Record<string, unknown> = { [SETTINGS_KEY]: next };
  if (next.backend.server.baseUrl !== current.backend.server.baseUrl) {
    // Older installations had one key with no address. Bind it to the old
    // address in the same write that changes the destination.
    const value = (await chrome.storage.local.get(SECRETS_KEY))[SECRETS_KEY] as StoredKey | undefined;
    if (value?.apiKey && !value.baseUrl) update[SECRETS_KEY] = { ...value, baseUrl: current.backend.server.baseUrl };
  }
  await chrome.storage.local.set(update);
  return next;
}

type StoredKey = Partial<Secrets> & { baseUrl?: string };

/** The caller may hold settings from a previous tab or worker request. Read
 * both values together and never pair the saved key with a different server. */
export async function loadSecrets(baseUrl: string): Promise<Secrets> {
  const got = await chrome.storage.local.get([SETTINGS_KEY, SECRETS_KEY]);
  const s = got[SECRETS_KEY] as StoredKey | undefined;
  const address = s?.baseUrl ?? sanitizeSettings(got[SETTINGS_KEY]).backend.server.baseUrl;
  return { apiKey: address === baseUrl && typeof s?.apiKey === 'string' ? s.apiKey : '' };
}

export async function saveSecrets(s: Secrets, baseUrl: string): Promise<void> {
  await chrome.storage.local.set({ [SECRETS_KEY]: { apiKey: s.apiKey.trim(), baseUrl } });
}

/**
 * Why a save failed, in words for the user (N12). The browser refuses a write when Winnow's
 * storage is full (`QUOTA_BYTES`); anything else is passed on as it came.
 */
export function saveFailure(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e ?? '');
  if (/quota/i.test(m)) return 'the browser’s storage for Winnow is full; remove some corrections in Settings → Your corrections, or clear the label log';
  return m.replace(/^Error:\s*/, '') || 'the browser refused to save it';
}

export const STORAGE_KEYS = { SETTINGS_KEY, SECRETS_KEY } as const;
