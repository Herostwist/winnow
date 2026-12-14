/**
 * The model backend interface. Every backend (local OpenAI-compatible server
 * now; built-in offscreen model next milestone) implements exactly this.
 *
 * Backends return *raw validated* verdicts; they never touch tabs, the DOM or
 * settings beyond their own config, and they must honour `signal` (the per-batch
 * deadline and stale-batch cancellation both abort through it).
 */
import type { BackendErrorCode, JudgeBatch, Judgement } from '../../shared/types.ts';

export interface JudgeOutcome {
  verdicts: Record<string, Judgement>;
  /** Model identifier actually used (for the label log and debug panel). */
  model: string;
  /** Wall time spent in the backend. */
  ms: number;
}

export interface BackendStatus {
  ready: boolean;
  /** Human readable, short. */
  detail: string;
  error?: BackendErrorCode;
  model?: string;
}

export interface BackendInfo {
  kind: string;
  /** Model identifier ('' when none is chosen). */
  model: string;
  /** Per-request deadline the scheduler applies. */
  timeoutMs: number;
  /** Human-readable location, e.g. the server URL. */
  where: string;
}

/**
 * Every backend implements this. A batch usually holds ONE candidate (one region per
 * request); backends may also accept larger batches (the server backend uses its list
 * prompt for those, for comparison runs).
 */
export interface ModelBackend {
  readonly kind: string;
  /** Static description, used by "Test connection" and the UI. */
  info(): BackendInfo;
  /** Models the backend can use, when it can list them (servers can; a built-in model may not). */
  listModels?(signal?: AbortSignal): Promise<{ id: string }[]>;
  judge(batch: JudgeBatch, signal: AbortSignal): Promise<JudgeOutcome>;
  status(signal?: AbortSignal): Promise<BackendStatus>;
  /** Make the next judge() fast (load weights, fill prompt cache). Must be cheap to call repeatedly. */
  warmup(): Promise<void>;
}

export class BackendError extends Error {
  readonly code: BackendErrorCode;
  constructor(code: BackendErrorCode, message: string) {
    super(message);
    this.code = code;
    this.name = 'BackendError';
  }
}
