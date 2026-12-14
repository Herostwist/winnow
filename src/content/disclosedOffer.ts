import { labelVeto } from './placement.ts';

// A button has no destination with which to establish commercial intent.
// Require a stand-alone disclosure, a price offer and one shopping action
// accounting for the entire visible document. No wording leaves the frame.
const SALE = /(?:\b[1-9]\d?\s*%\s*off\b|\bsave\s+(?:[1-9]\d?\s*%|[£€$]\s*\d)|\b(?:from|only|now)\s*[£€$]\s*\d)/i;
const BUY = /^(?:shop|buy|order)(?:\s+[\p{L}\p{N}'’-]+){0,4}[!›»→]?$/iu;
const compact = (s: string) => s.trim().replace(/\s+/g, ' ');

export function disclosedOffer(body: HTMLElement, text: string): boolean {
  if (text.length > 200 || !/^advertisement\s/i.test(text) || !SALE.test(text)) return false;
  const nodes = body.querySelectorAll('*');
  if (nodes.length > 36) return false;
  for (const n of nodes) {
    if (n.shadowRoot || !n.matches('div,main,section,small,strong,b,span,p,h1,h2,h3,h4,button,output,style,script') ||
        n.matches('[role],[aria-busy],[aria-live],[aria-haspopup],[aria-controls],[aria-labelledby],[contenteditable],[tabindex],:disabled,[disabled],[aria-disabled=true],[hidden],[inert]') ||
        (n.hasAttribute('onclick') && n.tagName !== 'BUTTON')) return false;
  }
  const buttons = body.querySelectorAll('button');
  if (buttons.length !== 1) return false;
  const button = buttons[0]!;
  const name = compact(button.innerText);
  if (!BUY.test(name) || /\b(?:hours|opening|directions|map|details|location|contact|history|status|tracking)\b/i.test(name) ||
      ['aria-label', 'title'].some(k => button.hasAttribute(k) && compact(button.getAttribute(k)!) !== name)) return false;
  const panel = button.parentElement!;
  const parts = [...panel.children].filter(e => !e.matches('script,style') && !(e.matches('output') && !e.textContent?.trim()));
  if (parts.length !== 3 && parts.length !== 4) return false;
  const label = parts[0]!;
  const claim = parts.at(-2)!;
  if (!label.matches('small,strong,b,span,div,p') || !/^advertisement$/i.test(compact(label.textContent ?? '')) ||
      labelVeto(label, panel, 'advertisement') || parts.at(-1) !== button ||
      (parts.length === 4 && !parts[1]!.matches('h1,h2,h3,h4,strong,b')) ||
      !claim.matches('p,span,div') || !SALE.test(claim.textContent ?? '')) return false;
  // Neither a hidden badge nor text from outside the offer is evidence.
  const words: string[] = [];
  for (const part of parts) {
    const r = part.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth ||
        !part.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    const copy = compact((part as HTMLElement).innerText);
    if (!copy || copy !== compact(part.textContent ?? '')) return false;
    words.push(copy);
  }
  return words.join(' ') === text;
}
