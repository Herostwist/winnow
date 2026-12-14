/**
 * Content script for child frames (round 10). Most child frames are small: they only describe
 * themselves to their parent (frameSelf.ts), so they get this small script instead of the whole
 * one. A frame large enough to be scanned itself asks the service worker for content.js. In the
 * top frame, which already has content.js, this does nothing.
 */
import { FrameRelay } from './frameSelf.ts';
import { smallFrame } from './frameSize.ts';
import type { ContentToSw } from '../shared/types.ts';

declare const __BUILD_ID__: string;
const BUILD = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';
const w = window as unknown as { __winnowLoaded?: string | boolean };

function send(msg: ContentToSw): Promise<unknown> {
  try {
    if (!chrome.runtime?.id) return Promise.resolve(undefined);
    return chrome.runtime.sendMessage(msg).catch(() => undefined);
  } catch {
    return Promise.resolve(undefined);
  }
}

if (window !== window.top && w.__winnowLoaded !== BUILD && /html/i.test(document.contentType)) {
  if (smallFrame()) {
    w.__winnowLoaded = BUILD;
    new FrameRelay(send).start();
    // Esc in a frame that holds focus closes the top frame's picker, if it is open (round 9).
    addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && e.isTrusted) void send({ type: 'pickerEsc' });
    }, true);
  } else void send({ type: 'frameFull' });
}
