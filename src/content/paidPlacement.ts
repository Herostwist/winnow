/** Extra evidence for a label too uncertain to use by itself. These checks
 * retain a candidate for the model. They never make the hide decision. */
import { box } from './dom.ts';
import type { LabelInfo } from '../shared/types.ts';

const CALL_TO_ACTION = /\b(?:get (?:the )?(?:deal|offer)|shop now|buy now|start (?:your )?(?:free )?trial|claim \d+(?=%)|sign up|try (?:it )?free)\b/i;

export function paidPlacement(unit: Element, label: Element, info: LabelInfo, text: string, peers: number): boolean {
  if (info.strength !== 'strong' || text.length > 360 || unit === label || !unit.contains(label) ||
      unit.closest('nav, table, dl, code, pre, [role=navigation]') ||
      unit.querySelector('iframe, video, audio, form, input, button, [role=button], nav, table, blockquote')) return false;
  const links = [...unit.querySelectorAll<HTMLAnchorElement>('a[href]')];
  if (!links.length || links.length > 2 || links.some(a => !(a instanceof HTMLAnchorElement) || !/^https?:$/.test(a.protocol) || !a.getClientRects().length)) return false;
  const [first, last] = links;
  if (!first) return false;
  const images = [...unit.querySelectorAll('img'), ...(unit.shadowRoot?.querySelectorAll('img') ?? [])];
  const picture = images.length === 1 ? box(images[0]!) : null;
  const word = info.text;
  if (!['own', 'aria', 'pseudo'].includes(info.source) || label.closest('a, h1, h2, h3, h4, h5, h6, [role=heading]')) return false;
  const lb = box(label);
  const ub = box(unit);
  // An attribution naming the broker beside a linked creative. Both the
  // picture and copy must lead to exactly the same address.
  if (last && first.href === last.href && picture && first.contains(images[0]!) &&
      picture.w >= 60 && picture.h >= 60 &&
      /^ads? (?:via|by) \S+/i.test(word) && last.innerText.trim().length >= 24 &&
      label.textContent?.trim().toLowerCase() === word && lb.h >= 6 && lb.h <= 22) return true;
  if (lb.h < 4 || lb.h > 26 || lb.y > ub.y + 40) return false;
  // A one-line disclosure can sit on the baseline beside the link.
  // Keep the top-of-card check for pictures and multi-link placements.
  const nearTop = lb.y + lb.h <= ub.y + ub.h * 0.65;
  if (!nearTop && (picture || last)) return false;

  // A labelled post with a profile and handle, followed by an outgoing
  // offer whose destination is explicitly printed on the action link.
  if (last && peers >= 3 && /^(?:sponsored|promoted|ad)$/i.test(word) &&
      /(?:^|\s)@[\w.]{2,40}\b/.test(text.slice(0, 85)) &&
      first.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING &&
      label.compareDocumentPosition(last) & Node.DOCUMENT_POSITION_FOLLOWING &&
      last.innerText.toLowerCase().includes(last.hostname.replace(/^www\./, '')) &&
      CALL_TO_ACTION.test(last.innerText)) {
    return images.some(img => {
      const b = box(img);
      return b.w >= 18 && b.w <= 80 && Math.abs(b.w - b.h) <= 4 && b.y <= ub.y + 32;
    });
  }

  if (last || !/^(?:ad|advertisement|sponsored|promoted|patrocinado|sponsorisé|anzeige|pr)$/i.test(word) ||
      label.textContent?.trim().toLowerCase() !== word || parseFloat(getComputedStyle(label).fontSize) > 14 ||
      !(label.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING)) return false;
  // A small standalone discount offer. Match the merchant named in the
  // offer to the link. News about discounts and affiliate links within
  // editorial copy are insufficient. Keep the gate and model in charge.
  if (images.length === 0 && unit.firstElementChild === label && unit.lastElementChild === first &&
      unit.childElementCount === 2 && !label.childElementCount && !first.childElementCount &&
      !unit.shadowRoot && !label.shadowRoot && !first.shadowRoot && text.length <= 220 &&
      !unit.querySelector('[role], [tabindex], [aria-live], [onclick], [contenteditable]') &&
      !unit.matches('[role], [tabindex], [aria-live], [onclick], [contenteditable]')) {
    const merchant = first.hostname.toLowerCase().replace(/^www\./, '').split('.')[0]!;
    if (/^[a-z0-9]{4,32}$/.test(merchant)) {
      const copy = first.innerText.trim().toLowerCase();
      // Ignore indentation, never prose surrounding a reported offer.
      if (word === 'promoted' && copy.startsWith(merchant + ' ') &&
          !!new URL(first.href).searchParams.get('utm_source') &&
          /\b[1-9]\d?% off(?:[.!]?$| (?:for|with|your|today|all|when)\b)/.test(copy) &&
          [...unit.childNodes].every(n => n.nodeType !== Node.TEXT_NODE || !n.textContent?.trim())) return true;
      const intro = /^sponsored\s*[·|•]\s*(?:this section is brought to you by|paid for by) (\w+)\.\s+try\b/i.exec(text);
      if (nearTop && word === 'sponsored' && intro?.[1]?.toLowerCase() === merchant &&
          /[.!]\s+use code [a-z0-9-]{4,18} for [1-9]\d?% off[.!]?$/i.test(text)) return true;
    }
  }
  if (!nearTop) return false;
  if (picture && picture.w >= 90 && picture.h >= 60) {
    // Keep ambiguous labels such as PR away from public relations directories.
    // A localised price offer needs both a currency amount and a sales cue.
    const priced = /(?:[$£€¥]\s?\d|\d\s*(?:€|万円|円))/.test(text);
    const offer = priced && /(?:\bsparen\b|\bdesde\b|\bal mes\b|\boff\b|無料|節約)/i.test(text);
    if (word === 'pr') return /[ぁ-んァ-ヶ一-龠]/u.test(text) && offer;
    return offer ||
      !!(label.assignedSlot && first.assignedSlot && label.assignedSlot !== first.assignedSlot && unit.shadowRoot);
  }
  // A text creative in its own box, with a small separate first line and a
  // campaign link whose destination is also printed in the creative.
  return /^(?:ad|advertisement)$/i.test(word) && unit.firstElementChild === label &&
    /[?&](?:utm_)?campaign=[^&]+/i.test(first.search) &&
    !!first.querySelector('strong, b') && text.toLowerCase().includes(first.hostname.replace(/^www\./, ''));
}

/** A publisher can host its own paid articles. Require a disclosure and
 * matching destination category, followed by both a campaign and a story.
 * A section heading, a link to the category itself or a query parameter
 * mentioning it isn't evidence. No URL is retained in the descriptor. */
export function paidArticle(unit: Element, label: Element, word: string): boolean {
  if (!/^(paid|sponsored|partner) content$/i.test(word) ||
      label.textContent?.trim().toLowerCase() !== word.toLowerCase() ||
      label.closest('a, h1, h2, h3, h4, h5, h6, [role=heading]') ||
      unit.closest('nav, header, footer, [role=navigation]') ||
      unit.querySelector('iframe, audio, video, button, input, form, [role], [tabindex], [contenteditable], [aria-live], [onclick]')) return false;
  const links = unit.querySelectorAll<HTMLAnchorElement>('a[href]');
  const link = links[0];
  if (links.length !== 1 || !(link instanceof HTMLAnchorElement) ||
      link.origin !== location.origin || !link.getClientRects().length) return false;
  const [category, campaign, story] = link.pathname.toLowerCase().split('/').slice(-3);
  if (category !== word.toLowerCase().replace(' ', '-') || !campaign || !story ||
      !/^[\p{L}\p{N}_-]+$/u.test(campaign) || !/^[\p{L}\p{N}_-]+$/u.test(story)) return false;
  const pictures = unit.querySelectorAll('img');
  if (pictures.length !== 1 || !link.contains(pictures[0]!) || link.innerText.trim().length < 20) return false;
  const picture = box(pictures[0]!);
  const mark = box(label);
  if (picture.w < 90 || picture.h < 60 || mark.h < 6 || mark.h > 25) return false;
  // Include neither a byline nor a hidden/late control outside the link.
  const walk = document.createTreeWalker(unit, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    if (node.nodeType === Node.TEXT_NODE && !node.textContent?.trim()) continue;
    if (node instanceof Element && node.shadowRoot) return false;
    if (!label.contains(node) && !link.contains(node) && !node.contains(label) && !node.contains(link)) return false;
  }
  return true;
}
