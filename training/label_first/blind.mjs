// Read only the redacted packets, never paired predictions or the lookup key.
// No arguments beyond the directory prints a compact contact index.
// Supply packet tokens for geometry in screenshot pixels.
import { readFileSync, readdirSync } from 'node:fs';
const [root, ...tokens] = process.argv.slice(2);
if (!/^logs\/label-first\/(rendered|sunday)-\d+$/.test(root)) throw Error('Expected a rendered pilot directory');
const folder = root + '/blind/';
const names = readdirSync(folder).filter(n => n.endsWith('.json')).map(n => n.slice(0, -5));
for (const token of tokens.length ? tokens : names) {
  if (!names.includes(token)) throw Error('Unknown review packet');
  const { id, clip, raw, boxes, chain, changed } = JSON.parse(readFileSync(folder + token + '.json'));
  function pos(b) {
    const r = b.rect;
    return [r.x - clip.x, r.y - clip.y, r.w, r.h].map(n => Math.round(n * clip.scale)).join(',');
  }
  const path = chain.map(c => boxes[c.id]);
  const example = path.find(b => b.loaded && b.chars > raw.length && b.rect.h < 900 && b.rect.w < 950) ??
    path.find(b => b.chars > raw.length);
  console.log(token, raw, id, pos(boxes[id]), changed.includes(id) ? 'MOVED' : '', example?.loaded ?? '-', example?.text.slice(0, 72));
  if (tokens.length) {
    for (const c of chain) {
      const b = boxes[c.id];
      console.log(' ', c.id, b.tag, pos(b), changed.includes(c.id) ? 'MOVED' : '', 'links/images', b.links, b.loaded, b.text.slice(0, 115));
      for (const s of c.siblings.filter(s => s.n === 1)) {
        const a = boxes[s.id];
        if (a.visible && (a.chars || a.pictures || a.frames)) console.log('   ', s.side, s.id, pos(a), a.text.slice(0, 44));
      }
    }
  }
}
