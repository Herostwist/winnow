import { writeFileSync } from 'node:fs';

// Blank answers only. Keep rank, baseline, and URL out of the annotation sheet.
// A static contact sheet is safe to open offline; all site strings are escaped.
const esc = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
export async function annotate(page, dir, live, data) {
  let html = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self'; style-src 'unsafe-inline'">
    <title>Label review</title><style>body{font:16px system-ui;margin:2em}section{border-top:2px solid;margin-top:2em}
    img{max-width:100%}td,th{text-align:left;padding:4px 8px;vertical-align:top}tr:nth-child(even){background:#eef}
    </style><h1>Which box belongs to each disclosure?</h1>
    <p>Copy annotations.jsonl. For each label set decision to unit and target to the smallest box ID that covers the entire placement without editorial neighbours.
    Use none for ordinary content, missing for a placement with no good box, or unsure for unclear or clipped evidence. Leave target null in those cases.
    Record any neighbour or layout issue in notes. Coordinates are document CSS pixels, x y width height.</p>`;
  const answers = [];
  for (const label of data.labels) {
    const { x, y, w, h } = data.boxes[label.id].rect;
    const left = Math.max(0, Math.floor(x + w / 2 - 520));
    const top = Math.max(0, Math.floor(y - 300));
    const clip = { x: left, y: top, width: Math.min(1040, data.width - left), height: Math.min(900, data.height - top) };
    const file = label.id + '.jpg';
    const ids = [...new Set(label.chain.flatMap(c => [c.id, ...c.siblings.map(s => s.id)]))];
    answers.push({ capture: dir.split('/').at(-1), site: live.site, label: label.id,
      choices: ids, decision: null, target: null, notes: '' });
    html += '<section><h2>' + label.id + ' · ' + esc(label.raw) + '</h2>';
    if (clip.width > 0 && clip.height > 0) {
      await page.screenshot({ path: dir + '/' + file, type: 'jpeg', quality: 78, clip, fullPage: true });
      html += `<p>Crop origin ${left}, ${top}. Label at ${round(x - left)}, ${round(y - top)} in crop.</p><img src="${file}" alt="Local context">`;
    } else html += '<p>Outside document. Mark unsure.</p>';
    html += '<table><tr><th>Box</th><th>Relation</th><th>Element</th><th>Rectangle</th><th>Text</th></tr>';
    for (const id of ids) {
      const b = data.boxes[id];
      const depth = label.chain.findIndex(c => c.id === id);
      const relation = depth === -1 ? 'sibling' : depth ? 'ancestor ' + depth : 'label';
      html += `<tr><td>${id}</td><td>${relation}</td><td>${esc(b.tag)}</td><td>${Object.values(b.rect).join(' ')}</td><td>${esc(b.text)}</td></tr>`;
    }
    html += '</table></section>';
  }
  writeFileSync(dir + '/review.html', html);
  writeFileSync(dir + '/annotations.jsonl', answers.map(a => JSON.stringify(a) + '\n').join(''));
}
const round = Math.round;
