/**
 * Opt-in, local-only label log (IndexedDB, extension origin).
 *
 * Each judged candidate becomes one record: the descriptor the model saw, its
 * verdict, and any later user correction. Export is JSONL from the options page.
 * It never leaves the machine unless the user exports and shares the file.
 */
import type { CandidateDescriptor, Judgement } from './types.ts';

export interface LabelRecord {
  id: string;
  ts: number;
  host: string;
  model: string;
  promptVersion: string;
  descriptor: CandidateDescriptor;
  /** The model's raw verdict and confidence. */
  verdict: Judgement['verdict'];
  p: number;
  /** Probability of 'ad' (built-in model). */
  pAd?: number;
  /** builtin | server | user (a user correction or a "Hide this" pick with no model verdict). */
  source?: Judgement['source'];
  /** Final outcome after the evidence policy (src/shared/policy.ts). */
  decision?: 'hide' | 'unsure' | 'keep';
  /** Policy rule that decided (P1…P4, F1…F6, model, threshold, no-evidence) and why. */
  rule?: string;
  reason?: string;
  /** Actually hidden on the page (false in highlight-only mode). */
  hidden: boolean;
  correction?: 'not-ad' | 'hide-again';
  correctedAt?: number;
}

const DB = 'winnow-labels';
const STORE = 'labels';
const MAX_RECORDS = 50_000;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const s = db.createObjectStore(STORE, { keyPath: 'id' });
        s.createIndex('ts', 'ts');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function addLabels(records: LabelRecord[]): Promise<void> {
  if (!records.length) return;
  const db = await open();
  const tx = db.transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  for (const r of records) store.put(r);
  await done(tx);
  db.close();
  void trim();
}

export async function correctLabels(ids: string[], correction: 'not-ad' | 'hide-again'): Promise<void> {
  if (!ids.length) return;
  const db = await open();
  const tx = db.transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  for (const id of ids) {
    const req = store.get(id);
    req.onsuccess = () => {
      const r = req.result as LabelRecord | undefined;
      if (r) store.put({ ...r, correction, correctedAt: Date.now() });
    };
  }
  await done(tx);
  db.close();
}

export async function countLabels(): Promise<number> {
  const db = await open();
  const tx = db.transaction(STORE, 'readonly');
  const req = tx.objectStore(STORE).count();
  const n = await new Promise<number>((res, rej) => {
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
  db.close();
  return n;
}

export async function allLabels(): Promise<LabelRecord[]> {
  const db = await open();
  const tx = db.transaction(STORE, 'readonly');
  const req = tx.objectStore(STORE).index('ts').getAll();
  const rows = await new Promise<LabelRecord[]>((res, rej) => {
    req.onsuccess = () => res(req.result as LabelRecord[]);
    req.onerror = () => rej(req.error);
  });
  db.close();
  return rows;
}

export async function clearLabels(): Promise<void> {
  const db = await open();
  const tx = db.transaction(STORE, 'readwrite');
  tx.objectStore(STORE).clear();
  await done(tx);
  db.close();
}

async function trim(): Promise<void> {
  const n = await countLabels();
  if (n <= MAX_RECORDS) return;
  const db = await open();
  const tx = db.transaction(STORE, 'readwrite');
  const cursorReq = tx.objectStore(STORE).index('ts').openCursor();
  let toDelete = n - MAX_RECORDS;
  cursorReq.onsuccess = () => {
    const c = cursorReq.result;
    if (!c || toDelete <= 0) return;
    c.delete();
    toDelete--;
    c.continue();
  };
  await done(tx);
  db.close();
}

export function toJsonl(rows: LabelRecord[]): string {
  return rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : '');
}
