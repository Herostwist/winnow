// Runs entirely in the throwaway page. Keep the experimental candidates,
// discovery baseline and fixture answer key separate until scoring.
import { classifyLabel, setPageLanguage } from '../../src/shared/labels.ts';
import { sameSite } from '../../src/shared/patterns.ts';
import { discover } from '../../src/content/discover.ts';
import { rank } from './rank.mjs';

const tidy = t => t.replace(/\s+/g, ' ').trim();
const round = n => Math.round(n * 10) / 10;
function rect(el) {
  const r = el.getBoundingClientRect();
  return { x: round(r.left + scrollX), y: round(r.top + scrollY), w: round(r.width), h: round(r.height) };
}
function visible(el) {
  if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false;
  const r = el.getBoundingClientRect();
  return r.width >= 3 && r.height >= 3 && r.right > 0 && r.bottom > 0;
}
const context = 'nav,footer,form,button,select,table,dl,code,pre,blockquote,h1,h2,h3,h4,h5,h6,[role=navigation],[role=menu],[role=tab]';

function findLabels() {
  const found = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
  for (let el = walker.nextNode(); el; el = walker.nextNode()) {
    if (!(el instanceof HTMLElement) || el.matches('script,style,template,noscript,textarea,option')) continue;
    const lang = el.closest('[lang]')?.lang || document.documentElement.lang;
    // Prefer the smallest text-bearing element. Also handle direct text
    // beside a child link, split lettering, and generated CSS badges.
    const direct = tidy([...el.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(' '));
    let raw = direct;
    let source = 'text';
    let match = classifyLabel(raw, lang);
    if (!match && el.childElementCount >= 2 && el.childElementCount <= 16 &&
        [...el.children].every(c => !c.childElementCount && c.textContent.trim().length <= 3)) {
      raw = tidy(el.innerText);
      source = 'split';
      match = classifyLabel(raw, lang);
    }
    if (!match && !direct && el.childElementCount <= 3) {
      for (const pseudo of ['::before', '::after']) {
        const cs = getComputedStyle(el, pseudo);
        if (cs.display === 'none' || cs.visibility !== 'visible' || !Number(cs.opacity)) continue;
        raw = cs.content.match(/^"([^"]+)"$/)?.[1] ?? '';
        match = classifyLabel(raw, lang);
        if (match) { source = pseudo; break; }
      }
    }
    if (!match || !visible(el) || parseFloat(getComputedStyle(el).fontSize) < 4) continue;
    const link = el.closest('a[href]');
    found.push({ el, raw, ...match, lang, source, protected: !!el.closest(context) ||
      !!(link && !link.querySelector('img')), inline: !!el.closest('p') && tidy(el.closest('p').innerText) !== raw });
  }
  return found;
}

export async function scan(expected = [], observe) {
  setPageLanguage(document.documentElement.lang);
  const seeds = findLabels();
  const ids = new Map();
  const idOf = el => {
    if (!ids.has(el)) ids.set(el, 'b' + ids.size);
    return ids.get(el);
  };
  const boxes = {};
  function describe(el) {
    const id = idOf(el);
    if (boxes[id]) return id;
    const all = sel => [...(el.matches(sel) ? [el] : []), ...el.querySelectorAll(sel)].filter(visible);
    const text = tidy(el.innerText ?? '');
    const links = all('a[href]').map(a => URL.parse(a.href, document.baseURI)).filter(u => u && /^https?:$/.test(u.protocol));
    const pictures = all('img').filter(img => rect(img).w >= 50 && rect(img).h >= 35);
    boxes[id] = {
      tag: el.localName, role: el.getAttribute('role'), rect: rect(el), visible: visible(el),
      text: text.slice(0, 320), chars: text.length, children: el.childElementCount,
      labels: seeds.filter(l => el.contains(l.el)).length, links: links.length,
      hosts: [...new Set(links.map(u => u.hostname))].slice(0, 8),
      destinations: new Set(links.map(u => u.origin + u.pathname + u.search)).size,
      offsite: links.filter(u => !sameSite(location.hostname, u.hostname)).length,
      pictures: pictures.length, linkedPictures: pictures.filter(i => i.closest('a[href]')).length,
      frames: all('iframe').filter(f => rect(f).w >= 90 && rect(f).h >= 40).length,
      headings: all('h1,h2,h3,h4,h5,h6').length,
      controls: all('input,button,textarea,select,[contenteditable=true],video,audio').length,
      sections: all('main,nav,form,table,dl').length,
      price: /(?:[$£€¥₹]\s*\d|\d\s*[€£¥円₹])/.test(text),
    };
    return id;
  }

  const labels = seeds.slice(0, 50).map(({ el, ...seed }) => {
    const chain = [];
    for (let e = el; e && e !== document.body && chain.length < 10; e = e.parentElement) {
      const id = describe(e);
      const siblings = [];
      let peers = 0;
      for (const side of ['previous', 'next']) {
        let s = e;
        for (let n = 1; n <= 2; n++) {
          s = s[side + 'ElementSibling'];
          if (!s) break;
          const other = boxes[describe(s)];
          const r = boxes[id].rect;
          const similar = other.visible && other.tag === e.localName &&
            Math.abs(other.rect.w - r.w) <= r.w * 0.25 && Math.abs(other.rect.h - r.h) <= r.h * 0.45;
          if (similar) peers++;
          siblings.push({ side, n, id: idOf(s), similar });
        }
      }
      chain.push({ id, depth: chain.length, peers, siblings });
      if (e.matches('main,nav,footer') || boxes[id].chars > 1800) break;
    }
    const label = { ...seed, id: idOf(el), chain };
    return { ...label, ranked: rank(label, boxes) };
  });

  const regions = await discover(document.body, { sliceMs: 1e9, cancelled: () => false, isKnown: () => false });
  const current = regions.map(f => ({
    id: idOf(f.el), kind: f.kind, rect: rect(f.el), label: f.label?.el ? idOf(f.label.el) : null,
    text: f.label?.text ?? null, unit: !!f.labelUnit,
  }));
  const truth = expected.map(([selector, target]) => {
    const one = s => {
      const matches = document.querySelectorAll(s);
      if (matches.length !== 1) throw Error('Expected exactly one element for ' + s);
      return matches[0];
    };
    return { label: idOf(one(selector)), target: target ? idOf(one(target)) : null, rect: target ? rect(one(target)) : null };
  });
  // Optional rendered-pilot instrumentation only, after both proposal sets are fixed.
  const extra = observe?.({ ids, boxes, seeds, describe, visible, rect });
  return { ...extra, width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight,
    totalLabels: seeds.length, labels, boxes, current, truth };
}
