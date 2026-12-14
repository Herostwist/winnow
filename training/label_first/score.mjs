import assert from 'node:assert/strict';

export function score(cases) {
  const counts = { positives: 0, controls: 0, invisible: 0, visibleFound: 0, candidates: 0,
    currentExact: 0, currentTied: 0, rankedExact: 0, rankedWrong: 0,
    currentControlTied: 0, rankedControl: 0 };
  const results = [];
  for (const { name, labels, current, truth, boxes } of cases) {
    assert.deepEqual(labels.map(l => l.id), truth.map(t => t.label), name + ' disclosure enumeration');
    if (!truth.length) { counts.invisible++; continue; }
    for (const { label, target, rect } of truth) {
      const l = labels.find(l => l.id === label);
      counts.visibleFound++;
      const ranked = l.ranked[0]?.id ?? null;
      const tied = current.filter(c => c.label === label);
      const exact = current.some(c => c.id === target);
      const exactTied = tied.some(c => c.id === target);
      if (target) {
        counts.positives++;
        assert.ok(rect.w && rect.h);
        if (l.chain.some(c => c.id === target || c.siblings.some(s => s.id === target))) counts.candidates++;
        if (exact) counts.currentExact++;
        if (exactTied) counts.currentTied++;
        if (ranked === target) counts.rankedExact++;
        else if (ranked) counts.rankedWrong++;
      } else {
        counts.controls++;
        if (tied.length) counts.currentControlTied++;
        if (ranked) counts.rankedControl++;
      }
      results.push({ name, expected: target ? boxes[target]?.tag ?? 'missing' : 'none',
        current: exactTied ? 'tied' : exact ? 'box only' : tied.length ? 'other' : 'none',
        ranked: !ranked ? 'none' : ranked === target ? 'tied' : 'other' });
    }
  }
  return { counts, results };
}
