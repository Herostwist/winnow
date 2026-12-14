/**
 * Strict validation of model output.
 *
 * Accepted shapes (in order of preference):
 *   {"ad":["c2"],"likely":[],"unsure":["c5"]}       – what we ask for; unlisted ids = keep
 *   {"c1":"ad","c2":"keep"}                         – per-id grades (servers ignoring the schema)
 *   {"c1":{"verdict":"ad","p":0.9}}                 – common model drift
 *   {"verdicts":{...}} / {"results":[...]}          – wrapped
 *   [{"id":"c1","verdict":"ad"}]                    – array form
 * wrapped in optional prose / ```json fences when the server ignored response_format.
 *
 * Rules: ids must be ones we sent; any unknown id, duplicate id or invalid value
 * rejects the whole answer (the model is confused, so trust none of it). Ids the
 * model left out simply get no verdict, so those regions stay visible.
 */
import { GRADES, GRADE_TO_JUDGEMENT, IMPLICIT_KEEP, LISTS, LIST_TO_JUDGEMENT, SINGLE_TO_JUDGEMENT, VERDICTS, type Grade, type ListName, type SingleVerdict } from './prompt.ts';
import type { Judgement } from './types.ts';

export type ValidationResult =
  | { ok: true; verdicts: Record<string, Judgement>; missing: string[] }
  | { ok: false; reason: string };

const VERDICT_ALIASES: Record<string, Grade> = {
  ad: 'ad',
  advert: 'ad',
  advertisement: 'ad',
  likely_ad: 'likely_ad',
  'likely-ad': 'likely_ad',
  'likely ad': 'likely_ad',
  unsure: 'unsure',
  likely_keep: 'likely_keep',
  'likely-keep': 'likely_keep',
  'likely keep': 'likely_keep',
  keep: 'keep',
};

/** Extract the first balanced JSON object/array from free text. */
export function extractJson(text: string): unknown {
  // Reasoning is never an answer: drop closed <think> blocks, and everything after an
  // unclosed one (a reply cut off mid-thought must not be mined for JSON).
  const t = text.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/<think>[\s\S]*$/, '').trim();
  if (!t) return undefined;
  try {
    return JSON.parse(t);
  } catch {
    /* fall through */
  }
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(t);
  if (fence?.[1]) {
    try {
      return JSON.parse(fence[1]);
    } catch {
      /* fall through */
    }
  }
  for (let start = 0; start < t.length; start++) {
    const ch = t[start];
    if (ch !== '{' && ch !== '[') continue;
    const end = matchBracket(t, start);
    if (end < 0) continue;
    try {
      return JSON.parse(t.slice(start, end + 1));
    } catch {
      /* try next */
    }
  }
  return undefined;
}

function matchBracket(s: string, start: number): number {
  const stack: string[] = [];
  let inStr = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i]!;
    if (inStr) {
      if (c === '\\') i++;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{' || c === '[') stack.push(c === '{' ? '}' : ']');
    else if (c === '}' || c === ']') {
      if (stack.pop() !== c) return -1;
      if (stack.length === 0) return i;
    }
  }
  return -1;
}

/** The list shape: an object whose keys are a subset of LISTS (plus aliases), each an array. */
function asLists(parsed: unknown): Record<ListName, unknown[]> | null {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const o = parsed as Record<string, unknown>;
  const keys = Object.keys(o);
  if (!keys.length) return { ad: [], likely: [], unsure: [] };
  const alias: Record<string, ListName | 'keep'> = { ad: 'ad', ads: 'ad', likely: 'likely', likely_ad: 'likely', likely_ads: 'likely', unsure: 'unsure', keep: 'keep', not_ad: 'keep', not_ads: 'keep' };
  if (!keys.every((k) => k in alias && Array.isArray(o[k]))) return null;
  const out: Record<ListName, unknown[]> = { ad: [], likely: [], unsure: [] };
  // A "keep" list (models that list everything) is allowed and ignored: unlisted ids are keep anyway.
  for (const k of keys) if (alias[k] !== 'keep') out[alias[k] as ListName].push(...(o[k] as unknown[]));
  return out;
}

function toJudgement(v: unknown): Judgement | null {
  if (typeof v === 'string') {
    const g = VERDICT_ALIASES[v.trim().toLowerCase()];
    return g ? { ...GRADE_TO_JUDGEMENT[g] } : null;
  }
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const o = v as Record<string, unknown>;
    const raw = o.verdict ?? o.v ?? o.grade ?? o.label;
    const base = toJudgement(raw);
    if (!base) return null;
    const p = o.p ?? o.confidence;
    if (p !== undefined) {
      if (typeof p !== 'number' || !Number.isFinite(p) || p < 0 || p > 1) return null;
      // A numeric confidence may only lower the grade's confidence, never raise it
      // beyond what the grade allows.
      base.p = Math.min(base.p, Math.max(0.5, p));
    }
    return base;
  }
  return null;
}

/** Count `"id":` occurrences in the raw text to catch duplicate keys JSON.parse hides. */
function duplicateKeys(raw: string, ids: readonly string[]): string[] {
  const dups: string[] = [];
  for (const id of ids) {
    const re = new RegExp(`"${id}"\\s*:`, 'g');
    if ((raw.match(re)?.length ?? 0) > 1) dups.push(id);
  }
  return dups;
}

export function validateOutput(raw: string, expectedIds: readonly string[]): ValidationResult {
  if (typeof raw !== 'string' || !raw.trim()) return { ok: false, reason: 'empty output' };
  if (raw.length > 20000) return { ok: false, reason: 'output too long' };
  const parsed = extractJson(raw);
  if (parsed === undefined) return { ok: false, reason: 'no JSON found' };
  const expected = new Set(expectedIds);
  const lists = asLists(parsed);
  if (lists) {
    const verdicts: Record<string, Judgement> = {};
    for (const name of LISTS) {
      for (const id of lists[name]) {
        if (typeof id !== 'string' || !expected.has(id)) return { ok: false, reason: `unknown id ${JSON.stringify(id).slice(0, 20)}` };
        if (id in verdicts) return { ok: false, reason: `duplicate id ${id}` };
        verdicts[id] = { ...LIST_TO_JUDGEMENT[name] };
      }
    }
    for (const id of expectedIds) if (!(id in verdicts)) verdicts[id] = { ...IMPLICIT_KEEP };
    return { ok: true, verdicts, missing: [] };
  }
  const entries: [string, unknown][] = [];

  const collectArray = (arr: unknown[]): boolean => {
    for (const item of arr) {
      if (!item || typeof item !== 'object') return false;
      const o = item as Record<string, unknown>;
      if (typeof o.id !== 'string') return false;
      entries.push([o.id, o]);
    }
    return true;
  };

  if (Array.isArray(parsed)) {
    if (!collectArray(parsed)) return { ok: false, reason: 'malformed array entries' };
  } else if (parsed && typeof parsed === 'object') {
    let obj = parsed as Record<string, unknown>;
    const keys = Object.keys(obj);
    if (keys.length === 1 && !expected.has(keys[0]!)) {
      const inner = obj[keys[0]!];
      if (Array.isArray(inner)) {
        if (!collectArray(inner)) return { ok: false, reason: 'malformed array entries' };
        obj = {};
      } else if (inner && typeof inner === 'object') {
        obj = inner as Record<string, unknown>;
      }
    }
    for (const [k, v] of Object.entries(obj)) entries.push([k, v]);
  } else {
    return { ok: false, reason: 'output is not an object' };
  }

  const verdicts: Record<string, Judgement> = {};
  for (const [id, v] of entries) {
    if (!expected.has(id)) return { ok: false, reason: `unknown id ${JSON.stringify(id).slice(0, 20)}` };
    if (id in verdicts) return { ok: false, reason: `duplicate id ${id}` };
    const j = toJudgement(v);
    if (!j) return { ok: false, reason: `invalid verdict for ${id}` };
    verdicts[id] = j;
  }
  const dups = duplicateKeys(raw, expectedIds);
  if (dups.length) return { ok: false, reason: `duplicate id ${dups[0]}` };
  const missing = expectedIds.filter((id) => !(id in verdicts));
  if (missing.length === expectedIds.length) return { ok: false, reason: 'no verdicts' };
  return { ok: true, verdicts, missing };
}

export { GRADES };

// ------------------------------------------------------------------ single region

export type SingleResult = { ok: true; judgement: Judgement } | { ok: false; reason: string };

/** Parse a single-region answer: {"v":"ad"} (also tolerates {"verdict":…}, a bare word, or a list answer). */
export function validateSingle(raw: string): SingleResult {
  if (typeof raw !== 'string' || !raw.trim()) return { ok: false, reason: 'empty output' };
  if (raw.length > 4000) return { ok: false, reason: 'output too long' };
  const parsed = extractJson(raw);
  if (parsed === undefined) {
    const word = raw.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/<think>[\s\S]*$/, '').trim().toLowerCase().replace(/[^a-z_ -]/g, '');
    const g = VERDICT_ALIASES[word];
    return g ? { ok: true, judgement: { ...GRADE_TO_JUDGEMENT[g] } } : { ok: false, reason: 'no JSON found' };
  }
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const o = parsed as Record<string, unknown>;
    const v = o.v ?? o.verdict ?? o.answer ?? o.label;
    if (typeof v === 'string') {
      const key = v.trim().toLowerCase() as SingleVerdict;
      if ((VERDICTS as readonly string[]).includes(key)) return { ok: true, judgement: { ...SINGLE_TO_JUDGEMENT[key] } };
      const g = VERDICT_ALIASES[key];
      if (g) return { ok: true, judgement: { ...GRADE_TO_JUDGEMENT[g] } };
      return { ok: false, reason: `invalid verdict ${JSON.stringify(v).slice(0, 20)}` };
    }
    // A list-shaped answer about the single region "r".
    const lists = asLists(parsed);
    if (lists) {
      for (const name of LISTS) if (lists[name].includes('r')) return { ok: true, judgement: { ...LIST_TO_JUDGEMENT[name] } };
      return { ok: true, judgement: { ...IMPLICIT_KEEP } };
    }
  }
  return { ok: false, reason: 'unexpected answer shape' };
}

interface TokenLogprob {
  token?: string;
  logprob?: number;
  top_logprobs?: { token?: string; logprob?: number }[];
}

/**
 * Read P(ad) from OpenAI-style token logprobs of a {"v":"…"} answer, when the server returns
 * them (llama.cpp, vLLM; oMLX and Ollama currently do not). Finds the first token of the
 * verdict value and sums the probability of alternatives that start "ad"/"likely" vs
 * "keep"/"unsure". Returns null when the logprobs can't be interpreted.
 */
export function adProbability(content: TokenLogprob[] | undefined | null): number | null {
  if (!Array.isArray(content) || !content.length) return null;
  let text = '';
  for (const tok of content) {
    const before = text;
    text += tok.token ?? '';
    // The value starts after `"v":"` (with optional spaces).
    if (!/"v"\s*:\s*"$/.test(before)) continue;
    const alts = tok.top_logprobs?.length ? tok.top_logprobs : [{ token: tok.token, logprob: tok.logprob }];
    let ad = 0;
    let total = 0;
    for (const a of alts) {
      if (typeof a.logprob !== 'number' || typeof a.token !== 'string') continue;
      const p = Math.exp(a.logprob);
      const t = a.token.trim().toLowerCase();
      if (!t) continue;
      if ('ad'.startsWith(t) || t.startsWith('ad') || 'likely'.startsWith(t) || t.startsWith('lik')) ad += p;
      if ('keep'.startsWith(t) || t.startsWith('ke') || 'unsure'.startsWith(t) || t.startsWith('un')) total += p;
    }
    total += ad;
    return total > 0.2 ? ad / total : null;
  }
  return null;
}
