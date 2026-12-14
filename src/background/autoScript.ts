/**
 * Keeps one tiny registered content script (auto.js) in step with the mode, the site lists and
 * the user's "Not an ad" rules, so a page knows at document start that Automatic runs there.
 * Where that cannot be said exactly with match patterns, the page is left out: it then waits
 * for the worker's answer, as before. Never the other way round.
 */
import type { Settings } from '../shared/settings.ts';
import type { UserRule } from '../shared/userRules.ts';

const ID = 'winnow-auto';
const ALL = ['http://*/*', 'https://*/*'];

/** Chrome match patterns for a host and its subdomains. */
function forHost(host: string): string[] {
  if (/^\d+(\.\d+){3}$/.test(host) || host.startsWith('[')) return [`*://${host}/*`];
  return [`*://*.${host}/*`];
}

export function autoPatterns(s: Pick<Settings, 'mode' | 'alwaysRun' | 'neverRun' | 'highlightOnly'>, rules: Pick<UserRule, 'site' | 'action' | 'expires'>[], now = Date.now()): { matches: string[]; excludeMatches: string[] } | null {
  if (s.highlightOnly) return null;
  const exclude = new Set<string>();
  for (const p of s.neverRun) {
    // "*.example.com" also leaves out example.com itself here: only slower, never wrong.
    const host = p.startsWith('*.') ? p.slice(2) : p;
    if (!host || host.includes('*')) return null;
    for (const m of forHost(host)) exclude.add(m);
  }
  // A "Not an ad" rule is checked before hiding, and only the worker has the rules.
  for (const r of rules) if (r.action === 'keep' && r.expires > now) for (const m of forHost(r.site)) exclude.add(m);
  const matches = new Set<string>();
  if (s.mode === 'auto' || s.alwaysRun.includes('*')) for (const m of ALL) matches.add(m);
  else for (const p of s.alwaysRun) if (!p.includes('*')) for (const m of forHost(p)) matches.add(m);
  if (!matches.size) return null;
  return { matches: [...matches].sort(), excludeMatches: [...exclude].sort() };
}

let chain: Promise<void> = Promise.resolve();

/** Bring the registration in line; calls run one after another, each reading the state anew. */
export function syncAutoScript(read: () => Promise<[Settings, UserRule[]]>): Promise<void> {
  chain = chain.then(async () => {
    try {
      const want = autoPatterns(...(await read()));
      const [have] = await chrome.scripting.getRegisteredContentScripts({ ids: [ID] });
      const same = (a: string[] | undefined, b: string[]) => [...(a ?? [])].sort().join() === b.join();
      if (want && have && same(have.matches, want.matches) && same(have.excludeMatches, want.excludeMatches)) return;
      if (have) await chrome.scripting.unregisterContentScripts({ ids: [ID] });
      if (want)
        await chrome.scripting.registerContentScripts([{ id: ID, js: ['auto.js'], matches: want.matches, ...(want.excludeMatches.length ? { excludeMatches: want.excludeMatches } : {}), runAt: 'document_start', allFrames: false }]);
    } catch (e) {
      // Not registered: pages wait for the worker's answer, as before.
      console.warn('[winnow] early start not registered', e);
    }
  });
  return chain;
}
