// Accept only a single placement with an identifiable boundary. No IDs, site,
// URL, class names, classifier output or discovery diagnostics enter the score.
export function rank(label, boxes) {
  if (label.strength !== 'strong' || label.protected || label.inline) return [];
  const scored = [];
  for (const { id, depth, peers } of label.chain) {
    const b = boxes[id];
    if (!b.visible || b.rect.w < 90 || b.rect.h < 48 || b.rect.h > 800 ||
        b.chars > 360 || b.labels !== 1 || b.controls || b.sections ||
        b.destinations > 1 || b.frames + b.pictures !== 1 || b.headings > 1 ||
        ['main', 'nav', 'header', 'footer', 'body'].includes(b.tag)) continue;
    // A frame caption must be alone with the frame. A commercial card
    // needs either an outgoing link or a price and look-alike neighbours.
    const frame = b.frames === 1 && !b.links && b.chars <= label.raw.length + 2;
    const outgoing = b.links && b.offsite === b.links && b.linkedPictures === 1;
    const product = peers > 0 && b.price && b.linkedPictures === 1;
    if (!frame && !outgoing && !product) continue;
    // Don't take a nested tile that leaves a price/title or a neighbour
    // behind. On a repeated row require evidence on the item itself.
    const outerItem = label.chain.slice(depth + 1).find(l => l.peers && boxes[l.id].labels === 1);
    if (outerItem && boxes[outerItem.id].pictures + boxes[outerItem.id].frames === 1 &&
        boxes[outerItem.id].chars > b.chars) continue;
    const score = (frame ? 6 : outgoing ? 4 : 3) + (peers ? 3 : 0) +
      (['li', 'article', 'figure'].includes(b.tag) ? 1 : 0) - depth * 0.1;
    scored.push({ id, score, evidence: frame ? 'frame' : outgoing ? 'outgoing' : 'product' });
  }
  // A caption and a separate frame can be siblings in a stream.
  // Propose just that frame when taking the parent would take neighbours.
  if (!scored.length) {
    const start = label.chain[0];
    const caption = boxes[start.id];
    const next = start.siblings?.find(s => s.side === 'next' && s.n === 1);
    const frame = next && boxes[next.id];
    if (frame?.tag === 'iframe' && frame.frames === 1 && caption.chars === label.raw.length &&
        !caption.links && !caption.controls && !caption.pictures && caption.rect.h <= 36) {
      const gap = frame.rect.y - caption.rect.y - caption.rect.h;
      if (gap >= -1 && gap <= 10 && Math.abs(frame.rect.x - caption.rect.x) <= 8 &&
          Math.abs(frame.rect.w - caption.rect.w) <= 0.15 * frame.rect.w) {
        scored.push({ id: next.id, score: 2, evidence: 'adjacent-frame' });
      }
    }
  }
  return scored.sort((a, b) => b.score - a.score);
}
