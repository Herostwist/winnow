/**
 * Backend factory.
 *  getBackend()        the backend that judges regions: the built-in model (default) or a
 *                      local model server, from Settings → Model.
 *  getServerBackend()  the configured model server, whatever the main backend is: used by
 *                      "Test connection", the optional hybrid mode and the screenshot second look.
 */
import { loadSecrets, loadSettings, type Settings } from '../../shared/settings.ts';
import { BuiltinBackend } from './builtin.ts';
import { ServerBackend, type Compat, type CompatStore } from './server.ts';
import type { ModelBackend } from './types.ts';

let cached: { key: string; backend: ModelBackend } | null = null;

/** Remembers what each server accepts, across service-worker restarts. */
const compatStore: CompatStore = {
  async get(key) {
    const got = await chrome.storage.local.get('compat');
    return (got.compat as Record<string, Compat> | undefined)?.[key];
  },
  async set(key, value) {
    const got = await chrome.storage.local.get('compat');
    const all = { ...((got.compat as Record<string, Compat> | undefined) ?? {}), [key]: value };
    // Keep the newest few entries only.
    const entries = Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, 12);
    await chrome.storage.local.set({ compat: Object.fromEntries(entries) });
  },
};

const builtin = new BuiltinBackend();

export async function getBackend(settings?: Settings): Promise<ModelBackend> {
  const s = settings ?? (await loadSettings());
  if (s.backend.kind === 'builtin') return builtin;
  return getServerBackend(s);
}

export async function getServerBackend(settings?: Settings): Promise<ServerBackend> {
  const s = settings ?? (await loadSettings());
  const { apiKey } = await loadSecrets(s.backend.server.baseUrl);
  const cfg = { ...s.backend.server, apiKey };
  const key = JSON.stringify(['server', cfg.baseUrl, cfg.model, cfg.timeoutMs, apiKey.length, hashKey(apiKey)]);
  if (cached?.key === key) return cached.backend as ServerBackend;
  const backend = new ServerBackend(cfg, compatStore);
  cached = { key, backend };
  return backend;
}

/** Is a server usable as a second opinion (hybrid / second look)? */
export function serverConfigured(s: Settings): boolean {
  return !!s.backend.server.model && !!s.backend.server.baseUrl;
}

function hashKey(k: string): number {
  let h = 7;
  for (let i = 0; i < k.length; i++) h = (h * 31 + k.charCodeAt(i)) | 0;
  return h;
}
