/**
 * Registered by the service worker at document start, only on sites where Automatic runs
 * (background/autoScript.ts). It carries no data: that it ran is the message, so the content
 * script knows the mode at once instead of after a round trip to the worker, and a labelled
 * advert can be hidden before it is first drawn. The worker's answer stays the authority.
 * Both names live in the extension's isolated world; the page cannot see or set them.
 */
export {};
const w = window as unknown as { __winnowAuto?: boolean; __winnowEarly?: () => void };
w.__winnowAuto = true;
w.__winnowEarly?.();
