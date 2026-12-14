// Which Chromium browser the welcome page is open in, for showing its pinning steps first.
// Only signals that browsers document or reliably expose are used:
//  - Brave: navigator.brave (and a "Brave" brand in navigator.userAgentData.brands);
//  - Edge: the "Microsoft Edge" brand;
//  - Arc: no brand of its own; it sets --arc-palette-* custom properties on pages it renders,
//    which a caller may pass in (arcPalette) but which Arc does not document;
//  - Chrome: the "Google Chrome" brand. Arc reports Chrome's brands as well.
//  - Dia has no brand or user-agent token of its own, so it is never detected as such. In
//    round-7 testing it reached the page as "chromium" (no "Google Chrome" brand). On a Mac,
//    "chromium" and "chrome" therefore both show Dia's steps side by side with their own,
//    with no disclosure in between: Dia's first for "chromium", Chrome's first for "chrome".
export type BrowserId = 'chrome' | 'edge' | 'brave' | 'arc' | 'chromium';

export interface NavLike {
  brave?: unknown;
  userAgentData?: { brands?: { brand: string }[]; platform?: string };
  platform?: string;
}

export function detectBrowser(nav: NavLike, arcPalette = false): BrowserId {
  const brands = (nav.userAgentData?.brands ?? []).map((b) => b.brand);
  if (nav.brave || brands.includes('Brave')) return 'brave';
  if (brands.includes('Microsoft Edge')) return 'edge';
  if (arcPalette) return 'arc';
  if (brands.includes('Google Chrome')) return 'chrome';
  return 'chromium';
}

export function isMac(nav: NavLike): boolean {
  return /mac/i.test(nav.userAgentData?.platform ?? nav.platform ?? '');
}

/**
 * Pinning steps, as [browser name, steps]. "dia" is a route, not a detection result.
 * README.md and the INSTALL.txt template (scripts/package.mjs) say the same; a unit test
 * (tests/unit/release-docs.test.ts) keeps them in step.
 */
export const PIN_ROUTES: Record<BrowserId | 'dia', [string, string]> = {
  chrome: ['Chrome', 'the puzzle-piece (Extensions) button → the pin next to Winnow.'],
  brave: ['Brave', 'the puzzle-piece (Extensions) button → the pin next to Winnow.'],
  edge: ['Edge', 'the puzzle-piece (Extensions) button → the eye (Show in toolbar) next to Winnow.'],
  // Not checked on a real Arc (reviewer, interim 7, M8): said so rather than guessed.
  arc: ['Arc', 'not yet checked in Arc: look for an Extensions (puzzle-piece) button at the top of the sidebar and pin Winnow there.'],
  dia: ['Dia', 'in the macOS menu bar, Extensions → Pin Extensions…, tick Winnow, then Save. (Extensions → Manage Extensions… opens the extensions page.)'],
  chromium: ['Other Chromium browsers', 'open the browser’s Extensions menu (usually a puzzle-piece button) and pin Winnow.'],
};

/** Routes to show first, and the rest for the "Using a different browser?" disclosure. */
export function pinPlan(id: BrowserId, mac: boolean): { first: (BrowserId | 'dia')[]; other: (BrowserId | 'dia')[] } {
  // On a Mac, "chromium" (how Dia reaches the page) and "chrome" may both be Dia: show Dia's
  // (different) steps side by side with the detected browser's.
  const first: (BrowserId | 'dia')[] = mac && id === 'chromium' ? ['dia', 'chromium'] : mac && id === 'chrome' ? ['chrome', 'dia'] : [id];
  const all: (BrowserId | 'dia')[] = ['chrome', 'edge', 'brave', 'arc', 'dia', 'chromium'];
  return { first, other: all.filter((r) => !first.includes(r)) };
}
