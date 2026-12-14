/**
 * Round 7: the reader model (a small multilingual encoder over readerInput() text, see
 * docs/READER.md), run in an offscreen document (src/reader/offscreen.ts). It ships only when
 * the build finds a trained model (assets/model/reader/); otherwise READER_ON is false and
 * nothing here runs. Whenever it is unavailable, slow or fails, readerScore() returns
 * undefined and the decision stays with the gate and the built-in model.
 */
declare const __READER__: boolean;
export const READER_ON = typeof __READER__ !== 'undefined' && __READER__;
/** The thresholds the trained reader ships with (assets/model/reader/thresholds.json): band and veto cases. */
declare const __READER_AT__: { atBand?: number; atVeto?: number } | null;
export const READER_AT: { atBand?: number; atVeto?: number } = (typeof __READER_AT__ !== 'undefined' && __READER_AT__) || {};
const DOC = 'reader.html';
const TIMEOUT_MS = 4000;
let creating: Promise<void> | null = null;
let broken = 0; // time of the last failure: wait a minute before trying again

async function ensureDoc(): Promise<void> {
  const url = chrome.runtime.getURL(DOC);
  const have = await chrome.runtime.getContexts?.({ contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT], documentUrls: [url] });
  if (have?.length) return;
  creating ??= chrome.offscreen
    .createDocument({ url: DOC, reasons: [chrome.offscreen.Reason.WORKERS], justification: 'Runs the bundled reader model (WASM threads) on short page-region descriptions.' })
    .finally(() => (creating = null));
  await creating;
}

/** P(advert) for each text, or undefined when the reader can't answer in time. */
export async function readerScore(texts: string[]): Promise<{ p: number[]; ms: number } | undefined> {
  if (!READER_ON || !texts.length || Date.now() - broken < 60_000) return undefined;
  try {
    await ensureDoc();
    const res = (await Promise.race([
      chrome.runtime.sendMessage({ target: 'reader', type: 'score', texts: texts.slice(0, 64) }),
      new Promise((r) => setTimeout(() => r(undefined), TIMEOUT_MS)),
    ])) as { p?: number[]; ms?: number; error?: string } | undefined;
    if (!res?.p || res.p.length !== Math.min(64, texts.length)) throw new Error(res?.error ?? 'no answer');
    return { p: res.p, ms: res.ms ?? 0 };
  } catch {
    broken = Date.now();
    return undefined;
  }
}
