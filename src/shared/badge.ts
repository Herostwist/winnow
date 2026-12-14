// The toolbar badge and the toolbar button's tooltip, from a tab's summary (round 7, tester item:
// the count was hard to read on Dia's small toolbar icon).
//  - Text is at most three characters ("99+" above 99).
//  - Background and text colours are set together, both ways round, with a contrast ratio of at
//    least 7:1 (WCAG AAA for small text) so the count reads on any toolbar.
//  - The tooltip carries the count in words, so it can be read without the badge.
import type { TabSummary } from './types.ts';

export const BADGE_TEXT_COLOR = '#ffffff';
export const BADGE_COLORS = { hidden: '#1d4a33', scanning: '#3a4340', error: '#8f1d17' } as const;

export interface Badge {
  text: string;
  color: string;
  textColor: string;
  title: string;
}

export function badgeText(n: number): string {
  return n > 99 ? '99+' : String(n);
}

export function badgeFor(sum: TabSummary): Badge {
  let text = '';
  let color: string = BADGE_COLORS.hidden;
  if (!sum.run.enabled && sum.run.reason === 'never-rule') {
    text = '';
  } else if (sum.phase === 'error') {
    text = '!';
    color = BADGE_COLORS.error;
  } else if (sum.hidden > 0) {
    text = badgeText(sum.hidden);
  } else if (sum.phase === 'scanning') {
    text = '…';
    color = BADGE_COLORS.scanning;
  }
  // Nothing hidden after a scan: no badge at all (a "0" reads as an error or a count to act on;
  // the popup says "Nothing to hide" — reviewer 3's m10).
  return { text, color, textColor: BADGE_TEXT_COLOR, title: badgeTitle(sum) };
}

const ads = (n: number) => `${n} ${n === 1 ? 'ad' : 'ads'}`;

/** What is hidden, in words: adverts apart from what the user hid themselves. */
export function hiddenWords(s: Pick<TabSummary, 'hidden' | 'byYou'>): string {
  const mine = Math.min(s.byYou ?? 0, s.hidden);
  const theirs = s.hidden - mine;
  const you = `${mine} ${mine === 1 ? 'item' : 'items'} hidden by you`;
  if (!mine) return `${ads(theirs)} hidden`;
  if (!theirs) return you;
  return `${ads(theirs)} hidden · ${you}`;
}

export function badgeTitle(s: TabSummary): string {
  if (!s.supported) return 'Winnow — not available on this page';
  if (!s.run.enabled) return 'Winnow — paused on this site';
  if (s.phase === 'error') return `Winnow — ${s.error ?? 'model unreachable'}`;
  if (s.phase === 'scanning') return `Winnow — scanning; ${hiddenWords(s)} so far`;
  if (s.phase === 'done' && s.scanned !== false) return s.hidden ? `Winnow — ${hiddenWords(s)} on this page` : 'Winnow — no ads found';
  // Before any scan: the user's own hides still show in the badge, so the tooltip counts them too.
  if (s.hidden) return `Winnow — ${hiddenWords(s)}; click to hide ads${s.run.auto ? '' : ' (manual mode)'}`;
  return s.run.auto ? 'Winnow — ready' : 'Winnow — click to hide ads (manual mode)';
}

/** WCAG contrast ratio of two #rrggbb colours. */
export function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
