/** A product card and the paid video of that very product, side by side.
 * Never join an unrelated player to a card on the strength of proximity. */
export function withPaidVideo(card: Element, label: Element): Element {
  const row = card.parentElement;
  if (!row || row.childElementCount !== 2 || !/^sponsored$/i.test(label.textContent?.trim() ?? '')) return card;
  const side = card.previousElementSibling ?? card.nextElementSibling;
  const clip = side?.querySelector('video[aria-label]');
  const name = clip?.getAttribute('aria-label')?.trim() ?? '';
  if (!clip || !side || !/^sponsored video\b/i.test(name) || !clip.closest('a[href]')) return card;
  const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const product = words(name).replace(/^sponsored video\s*/, '');
  const matches = [...card.querySelectorAll('img[alt], a[href]')].some((e) => {
    const title = words(e.getAttribute('alt') || e.textContent || '');
    return title.length >= 24 && product.includes(title);
  });
  if (!matches || side.querySelectorAll('video').length !== 1 || side.querySelectorAll('a[href]').length !== 1 ||
      side.querySelector('iframe, audio, input, select, textarea, form, [role=link], [role=heading], [role=tab], h1,h2,h3,h4,h5,h6')) return card;
  if ((side as HTMLElement).innerText.trim() || [...row.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim())) return card;
  for (const control of side.querySelectorAll('button,[role=button]')) {
    if (!/^(?:play|pause|mute|unmute|display captions|hide captions)(?: sponsored video)?$/i.test(control.getAttribute('aria-label') ?? '')) return card;
  }
  return row;
}

/** Keep the label's original card as the input for the disclosure classifier. */
export function pairedProduct(row: Element, label: Element): Element | null {
  if (row.childElementCount !== 2 || !row.querySelector('video[aria-label]')) return null;
  const card = [...row.children].find((c) => c.contains(label));
  return card && withPaidVideo(card, label) === row ? card : null;
}
