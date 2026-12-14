import { isOffsite } from './dom.ts';

// Responsive paid links can oscillate between full and ellipsized copy as a
// hidden row loses its width. Never equate a recycled card, changed
// destination, changed control, or a different headline with that resize.
interface Run {
  parent: Element;
  text: string;
  external: boolean;
}
export interface RowCopy {
  elements: Element[];
  attrs: string[];
  runs: Run[];
}

export function rowCopy(root: Element): RowCopy | undefined {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  const elements: Element[] = [], attrs: string[] = [], runs: Run[] = [];
  let chars = 0;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (elements.length + runs.length >= 600) return;
    if (n instanceof Element) {
      if (n.shadowRoot || n.localName.includes('-') || n.matches('iframe,frame,object,embed,form')) return;
      elements.push(n);
      attrs.push(JSON.stringify(['href','src','alt','title','aria-label','aria-labelledby','role','tabindex'].map(k => n.getAttribute(k))));
      continue;
    }
    const text = n.textContent?.trim();
    if (!text || !n.parentElement) continue;
    chars += text.length;
    if (chars > 12000) return;
    const parent = n.parentElement;
    const link = parent.closest('a[href]');
    const external = link instanceof HTMLAnchorElement && /^https?:$/.test(link.protocol) && isOffsite(link.hostname);
    runs.push({parent,text,external});
  }
  return {elements,attrs,runs};
}

export function onlyClipping(a: RowCopy, b: RowCopy): boolean {
  if (a.runs.length !== b.runs.length || a.elements.length !== b.elements.length) return false;
  if (a.elements.some((node,i) => b.elements[i] !== node || a.attrs[i] !== b.attrs[i])) return false;
  let clipped = false;
  for (const [i,old] of a.runs.entries()) {
    const now = b.runs[i]!;
    if (now.parent !== old.parent || now.external !== old.external) return false;
    if (now.text === old.text) continue;
    if (!old.external || !/(?:…|\.{2,})$/.test(old.text) && !/(?:…|\.{2,})$/.test(now.text)) return false;
    const x = old.text.replace(/(?:…|\.{2,})$/, '').trimEnd();
    const y = now.text.replace(/(?:…|\.{2,})$/, '').trimEnd();
    if (Math.min(x.length,y.length) < 24 || !(x.startsWith(y) || y.startsWith(x))) return false;
    clipped = true;
  }
  return clipped;
}
