/**
 * Backend for any OpenAI-compatible local server (oMLX, LM Studio, Ollama,
 * llama.cpp server, vLLM…).
 *
 * Every request asks for thinking to be off, through every harmless switch we know:
 *   chat_template_kwargs.enable_thinking=false   oMLX, llama.cpp (--jinja), vLLM, SGLang
 *   enable_thinking=false (top level)            oMLX, some vLLM front-ends
 *   reasoning_effort="none"                      Ollama's /v1 endpoint (its qwen3 thinks by default)
 *   think=false                                  Ollama-style servers that read it
 * Servers that don't know a field ignore it. If a server rejects one (HTTP 400/422 naming
 * the field), only that field is dropped. Structured output steps down json_schema →
 * json_object → none only when the server rejects the format itself, and a step is kept
 * only after the lower level actually worked. A rejection caused by the content of one
 * request (bad characters, context too long) never changes the level.
 *
 * The working shape is remembered per base URL + model (chrome.storage.local, so it
 * survives service-worker restarts) and re-probed after a day.
 *
 * If a reply has no content because the model spent its budget reasoning (LM Studio and
 * some templates ignore the switches), the request is retried once with a larger budget
 * and the Qwen3 soft switch "/no_think"; if that fails too the error says what to change.
 */
import { wellFormed } from '../../shared/descriptor.ts';
import {
  buildSingleMessage,
  buildUserMessage,
  outputSchema,
  SINGLE_SYSTEM_PROMPT,
  singleSchema,
  SYSTEM_PROMPT,
} from '../../shared/prompt.ts';
import { adProbability, validateOutput, validateSingle } from '../../shared/validate.ts';
import type { Judgement, JudgeBatch } from '../../shared/types.ts';
import { BackendError, type BackendInfo, type BackendStatus, type JudgeOutcome, type ModelBackend } from './types.ts';

export interface ServerConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
  timeoutMs: number;
}

export type Format = 'schema' | 'object' | 'none';

/** What this server accepts. Persisted per base URL + model. */
export interface Compat {
  format: Format;
  /** Optional fields the server rejected. */
  dropped: string[];
  /** When this was learned (ms since epoch). */
  at: number;
}

export interface CompatStore {
  get(key: string): Promise<Compat | undefined>;
  set(key: string, value: Compat): Promise<void>;
}

/** Remembered for one day, then the full request shape is tried again. */
const COMPAT_TTL = 24 * 3600_000;
const FULL: Compat = { format: 'schema', dropped: [], at: 0 };
/** Optional request fields, in the order we give them up when a server rejects an unnamed one. */
const OPTIONAL_FIELDS = ['think', 'reasoning_effort', 'enable_thinking', 'logprobs', 'top_logprobs', 'chat_template_kwargs'] as const;
const memoryCompat = new Map<string, Compat>();

export interface ModelInfo {
  id: string;
}

interface Message {
  role: string;
  content: string;
}

interface Completion {
  content: string;
  logprobs?: unknown;
}

export class ServerBackend implements ModelBackend {
  readonly kind = 'server';
  private readonly cfg: ServerConfig;
  private readonly store?: CompatStore;
  private warmedAt = 0;

  constructor(cfg: ServerConfig, store?: CompatStore) {
    this.cfg = cfg;
    this.store = store;
  }

  info(): BackendInfo {
    return { kind: 'server', model: this.cfg.model, timeoutMs: this.cfg.timeoutMs, where: this.cfg.baseUrl };
  }

  private headers(): HeadersInit {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.cfg.apiKey) h.Authorization = `Bearer ${this.cfg.apiKey}`;
    return h;
  }

  private url(path: string): string {
    return `${this.cfg.baseUrl.replace(/\/+$/, '')}${path}`;
  }

  private get compatKey(): string {
    return `${this.cfg.baseUrl}|${this.cfg.model}`;
  }

  private async loadCompat(): Promise<Compat> {
    let c = memoryCompat.get(this.compatKey);
    if (!c && this.store) {
      c = await this.store.get(this.compatKey).catch(() => undefined);
      if (c) memoryCompat.set(this.compatKey, c);
    }
    if (!c || Date.now() - c.at > COMPAT_TTL) return { ...FULL, dropped: [] };
    return { ...c, dropped: [...c.dropped] };
  }

  private async saveCompat(c: Compat): Promise<void> {
    const prev = memoryCompat.get(this.compatKey);
    const next = { ...c, at: Date.now() };
    memoryCompat.set(this.compatKey, next);
    if (prev && prev.format === c.format && prev.dropped.join() === c.dropped.join() && Date.now() - prev.at < COMPAT_TTL / 2) return;
    await this.store?.set(this.compatKey, next).catch(() => undefined);
  }

  /** The request shape currently in use (for tests and the debug panel). */
  async compat(): Promise<Compat> {
    return this.loadCompat();
  }

  async listModels(signal?: AbortSignal): Promise<ModelInfo[]> {
    let res: Response;
    try {
      res = await fetch(this.url('/models'), { headers: this.headers(), signal, credentials: 'omit', redirect: 'error', cache: 'no-store' });
    } catch (e) {
      throw this.networkError(e, signal);
    }
    if (res.status === 401 || res.status === 403) throw new BackendError('auth', `Server refused the API key (HTTP ${res.status}).`);
    if (!res.ok) throw new BackendError('server-error', `GET /models returned HTTP ${res.status}.`);
    const body = (await res.json().catch(() => null)) as { data?: { id?: unknown }[] } | null;
    const list = Array.isArray(body?.data) ? body!.data : [];
    return list.filter((m) => typeof m?.id === 'string').map((m) => ({ id: m.id as string }));
  }

  async status(signal?: AbortSignal): Promise<BackendStatus> {
    if (!this.cfg.model) return { ready: false, error: 'not-configured', detail: 'No model selected' };
    try {
      const models = await this.listModels(signal);
      if (models.length && !models.some((m) => m.id === this.cfg.model)) {
        return { ready: false, error: 'model-missing', detail: `Model “${this.cfg.model}” is not on the server`, model: this.cfg.model };
      }
      return { ready: true, detail: 'Connected', model: this.cfg.model };
    } catch (e) {
      const err = e instanceof BackendError ? e : new BackendError('unreachable', String(e));
      return { ready: false, error: err.code, detail: err.message, model: this.cfg.model };
    }
  }

  /** Load weights and fill the prompt-prefix cache with the system prompt. */
  async warmup(): Promise<void> {
    if (!this.cfg.model || Date.now() - this.warmedAt < 5 * 60_000) return;
    this.warmedAt = Date.now();
    try {
      await this.judge(
        {
          candidates: [{ id: 'c1', d: { kind: 'card', tag: 'div', w: 300, h: 100, pos: 'top-left', fixed: false, text: 'Warm-up', label: null, links: { total: 0, offsite: 0, hosts: [] }, frame: null, images: 0, alts: [], tokens: [], context: '' } }],
          context: { host: 'warmup.invalid', title: '', lang: '' },
        },
        AbortSignal.timeout(60_000),
      );
    } catch {
      this.warmedAt = 0;
    }
  }

  async judge(batch: JudgeBatch, signal: AbortSignal): Promise<JudgeOutcome> {
    if (!this.cfg.model) throw new BackendError('not-configured', 'No model selected. Choose one in Settings → Model.');
    const started = performance.now();
    if (batch.candidates.length === 1) {
      const c = batch.candidates[0]!;
      const out = await this.complete(
        [
          { role: 'system', content: SINGLE_SYSTEM_PROMPT },
          { role: 'user', content: buildSingleMessage(c, batch.context) },
        ],
        { schema: singleSchema(), maxTokens: 32, logprobs: true },
        signal,
      );
      const v = validateSingle(out.content);
      if (!v.ok) throw new BackendError('bad-output', `Model output rejected: ${v.reason}`);
      let j: Judgement = v.judgement;
      // Where the server returns token logprobs, the confidence is a real probability.
      const p = adProbability((out.logprobs as { content?: [] } | undefined)?.content);
      if (p !== null) j = p >= 0.5 ? { verdict: 'ad', p } : j.verdict === 'ad' ? { verdict: 'unsure', p: 0.5 } : j;
      this.warmedAt = Date.now();
      return { verdicts: { [c.id]: j }, model: this.cfg.model, ms: performance.now() - started };
    }
    const ids = batch.candidates.map((c) => c.id);
    const out = await this.complete(
      [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: buildUserMessage(batch.candidates, batch.context) },
      ],
      { schema: outputSchema(ids), maxTokens: 40 + ids.length * 6, logprobs: false },
      signal,
    );
    const v = validateOutput(out.content, ids);
    if (!v.ok) throw new BackendError('bad-output', `Model output rejected: ${v.reason}`);
    this.warmedAt = Date.now();
    return { verdicts: v.verdicts, model: this.cfg.model, ms: performance.now() - started };
  }

  /** Build the request body for a compatibility state. Exported shape is unit-tested. */
  static body(model: string, messages: Message[], o: { schema: Record<string, unknown>; maxTokens: number; logprobs: boolean }, c: Compat): Record<string, unknown> {
    const body: Record<string, unknown> = {
      model,
      messages: messages.map((m) => ({ role: m.role, content: wellFormed(m.content) })),
      temperature: 0,
      max_tokens: o.maxTokens,
      stream: false,
      chat_template_kwargs: { enable_thinking: false },
      enable_thinking: false,
      reasoning_effort: 'none',
      think: false,
    };
    if (o.logprobs) {
      body.logprobs = true;
      body.top_logprobs = 5;
    }
    if (c.format === 'schema') body.response_format = { type: 'json_schema', json_schema: { name: 'verdicts', strict: true, schema: o.schema } };
    else if (c.format === 'object') body.response_format = { type: 'json_object' };
    for (const f of c.dropped) delete body[f];
    return body;
  }

  /** One chat completion, adapting to what the server accepts. */
  async complete(messages: Message[], o: { schema: Record<string, unknown>; maxTokens: number; logprobs: boolean }, signal: AbortSignal): Promise<Completion> {
    const compat = await this.loadCompat();
    let changed = false;
    let retriedThinking = false;
    let msgs = messages;
    let maxTokens = o.maxTokens;
    for (let attempt = 0; attempt < 8; attempt++) {
      const body = ServerBackend.body(this.cfg.model, msgs, { ...o, maxTokens }, compat);
      let res: Response;
      try {
        res = await fetch(this.url('/chat/completions'), {
          method: 'POST',
          headers: this.headers(),
          body: JSON.stringify(body),
          signal,
          credentials: 'omit',
          redirect: 'error',
          cache: 'no-store',
        });
      } catch (e) {
        throw this.networkError(e, signal);
      }
      if (res.status === 400 || res.status === 422) {
        const text = (await res.text().catch(() => '')).slice(0, 500);
        if (/model/i.test(text) && /not (found|exist|loaded)|unknown model|no such model/i.test(text)) {
          throw new BackendError('model-missing', `The server does not have model “${this.cfg.model}”.`);
        }
        // Problems with this request's content: report, never downgrade.
        if (/surrogate|unicode|utf-?8|encod|context (length|window)|too (long|many tokens)|maximum context|exceeds/i.test(text)) {
          throw new BackendError('server-error', `The server rejected this request (HTTP ${res.status}): ${text.slice(0, 160)}`);
        }
        const named = OPTIONAL_FIELDS.find((f) => !compat.dropped.includes(f) && new RegExp(`\\b${f}\\b`).test(text));
        if (named) {
          compat.dropped.push(named);
          if (named === 'logprobs') compat.dropped.push('top_logprobs');
        } else if (/response_format|json_schema|schema|grammar|format/i.test(text) && compat.format !== 'none') {
          compat.format = compat.format === 'schema' ? 'object' : 'none';
        } else {
          const next = OPTIONAL_FIELDS.find((f) => !compat.dropped.includes(f));
          if (next) compat.dropped.push(next);
          else if (compat.format !== 'none') compat.format = compat.format === 'schema' ? 'object' : 'none';
          else throw new BackendError('server-error', `Server rejected the request (HTTP ${res.status})${text ? `: ${text.slice(0, 160)}` : ''}`);
        }
        changed = true;
        continue;
      }
      if (res.status === 401 || res.status === 403) throw new BackendError('auth', `Server refused the API key (HTTP ${res.status}).`);
      if (res.status === 404) {
        const text = await res.text().catch(() => '');
        if (/model/i.test(text)) throw new BackendError('model-missing', `The server does not have model “${this.cfg.model}”.`);
        throw new BackendError('server-error', 'No /chat/completions endpoint at this URL. Is the base URL right (usually ends in /v1)?');
      }
      if (!res.ok) {
        const text = (await res.text().catch(() => '')).slice(0, 200);
        if (/model/i.test(text) && /not (found|exist|loaded)|unknown/i.test(text)) {
          throw new BackendError('model-missing', `The server does not have model “${this.cfg.model}”.`);
        }
        throw new BackendError('server-error', `Server error HTTP ${res.status}${text ? `: ${text}` : ''}`);
      }
      const json = (await res.json().catch(() => null)) as {
        choices?: { message?: { content?: unknown; reasoning_content?: unknown; reasoning?: unknown }; finish_reason?: string; logprobs?: unknown }[];
      } | null;
      const choice = json?.choices?.[0];
      const content = typeof choice?.message?.content === 'string' ? choice.message.content : '';
      const visible = content.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/<think>[\s\S]*$/, '').trim();
      if (!visible) {
        const reasoned = !!choice?.message?.reasoning_content || !!choice?.message?.reasoning || /<think>/.test(content) || choice?.finish_reason === 'length';
        if (!retriedThinking) {
          // The model thought instead of answering. Retry once: bigger budget, soft switch.
          retriedThinking = true;
          maxTokens = Math.max(512, o.maxTokens * 4);
          msgs = msgs.map((m, i) => (i === msgs.length - 1 ? { ...m, content: `${m.content} /no_think` } : m));
          continue;
        }
        if (reasoned) {
          throw new BackendError(
            'thinking',
            'The model spends its answer on reasoning (“thinking”) and returns no verdict. Turn thinking off for this model in your server, or choose a non-thinking model.',
          );
        }
        throw new BackendError('bad-output', 'Server reply had no message content.');
      }
      if (changed) await this.saveCompat(compat);
      else if (!memoryCompat.has(this.compatKey)) memoryCompat.set(this.compatKey, { ...compat, at: Date.now() });
      return { content, logprobs: choice?.logprobs };
    }
    throw new BackendError('server-error', 'The server rejected every request shape Winnow knows.');
  }

  private networkError(e: unknown, signal?: AbortSignal): BackendError {
    if (signal?.aborted) {
      const reason = signal.reason;
      if (reason instanceof BackendError) return reason;
      return new BackendError('timeout', 'The model took too long to answer.');
    }
    if (e instanceof DOMException && (e.name === 'AbortError' || e.name === 'TimeoutError')) return new BackendError('timeout', 'The model took too long to answer.');
    return new BackendError('unreachable', `Can't reach the model server at ${this.cfg.baseUrl}. Is it running?`);
  }
}

/** Test hook: forget remembered request shapes. */
export function resetCompatMemory(): void {
  memoryCompat.clear();
}
