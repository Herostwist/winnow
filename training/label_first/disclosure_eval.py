"""Offline paired diagnostics. No hidden state, CSS changes or policy decisions."""
from collections import Counter
from pathlib import Path
import hashlib
import json
import sys

import numpy as np
from scipy.optimize import minimize
from scipy.special import expit

from learn_boundaries import close, features, overlaps, train


def read_samples(root):
    doc = json.loads((root / 'summary.json').read_text())
    annotated = b''.join((root / name).read_bytes() for name in ['provisional.jsonl', 'neighbours.jsonl'])
    assert hashlib.sha256(annotated).hexdigest() == doc['summary']['annotationSha256']
    samples = []
    for row in doc['results']:
        if row['decision'] not in ('unit', 'none'):
            continue
        page = json.loads((root / 'paired' / f"{row['index']}.json").read_text())
        label = next(l for l in page['labels'] if l['id'] == row['id'])
        samples.append((row['site'], row['token'], label, page, row['target']))
    return samples


def validity(l, boxes):
    # Assess the use of a word in context, independently of any selected box.
    chain = [boxes[c['id']] for c in l['chain']]
    local = [b for b in chain if b['chars'] <= 480 and b['rect']['h'] <= 950]
    tags = {b['tag'] for b in chain}
    return [
        1, l['strength'] == 'strong', l['protected'], l['inline'],
        chain[0]['tag'] == 'a', bool(tags & {'footer', 'nav', 'header'}),
        bool(tags & {'table', 'tr', 'td', 'dl', 'button', 'form'}),
        any(b['links'] for b in local), any(b['price'] for b in local),
        any(b['pictures'] == 1 for b in local), any(b['labels'] > 1 for b in local),
        any(b['controls'] for b in local), any(b['headings'] for b in local),
        any(b['offsite'] for b in local), any(b['linkedPictures'] for b in local),
        any(b['chars'] > len(l['raw'])+12 and b['links'] and b['labels']==1 for b in local),
    ]


def fit(rows):
    counts = Counter(site for site, *_ in rows)
    weights = np.array([len(rows) / (len(counts)*counts[site]) for site, *_ in rows])
    x = np.array([validity(l, p['boxes']) for _, _, l, p, _ in rows], dtype=float)
    y = np.array([int(bool(t)) for *_, t in rows])
    assert set(y) == {0, 1}

    def objective(w):
        z = x @ w
        return (0.5*w@w + weights @ (np.logaddexp(0,z)-y*z),
                w + x.T @ (weights * (expit(z)-y)))

    gate = minimize(objective, np.zeros(x.shape[1]), method='L-BFGS-B', jac=True)
    if not gate.success:
        raise RuntimeError(gate.message)
    # Fit the existing selector on confirmed placements only. Retain abstention.
    positives = []
    for site, _, label, page, target in rows:
        if target:
            ids = [None] + [b['id'] for b in label['chain']]
            if target in ids:
                positives.append((site, features(label, page['boxes']), ids.index(target)))
    return gate.x, train(positives)


def outcome(ids, target, boxes):
    if not ids:
        return 'abstain'
    if not target:
        return 'controlProposal'
    if target in ids:
        return 'exact'
    for candidate in ids:
        if candidate not in boxes:
            continue
        b, t = boxes[candidate], boxes[target]
        if close(b['rect'], t['rect']) and all(b[k] == t[k] for k in (
            'links','destinations','pictures','controls','labels','chars','frames')):
            return 'equivalent'
    return 'different'


def refine(label, boxes, pick):
    """Post-hoc structural diagnostic only. Strong standalone badges on single linked cards."""
    if not pick or label['protected'] or label['inline'] or label['strength'] != 'strong':
        return None
    ids = [c['id'] for c in label['chain']]
    if len(ids) < 2 or len(label['raw'].strip()) <= 2:
        return None
    parent = boxes[ids[1]]
    # A highlighted word in prose often has one child (the highlighted word)
    # embedded in a much longer text node. A priced result row has other children.
    if parent['children'] == 1 and parent['chars'] > len(label['raw']) + 1:
        return None
    box = boxes[pick]
    k = ids.index(pick)
    if not box['links'] and k + 1 < len(ids):
        outer = boxes[ids[k + 1]]
        if (outer['tag'] == 'a' and outer['children'] == 1 and
                close(box['rect'], outer['rect']) and
                all(box[f] == outer[f] for f in ('chars','controls','pictures','frames','labels','headings'))):
            pick, box = ids[k + 1], outer
    if (box['links'] != 1 or box['controls'] or box['sections'] or
            box['frames'] or box['pictures'] > 1 or box['headings'] > 1):
        return None
    return pick


def evaluate(rows, training):
    results = []
    for site in sorted({row[0] for row in rows}):
        fold = [r for r in training if r[0] != site]
        assert all(r[0] != site for r in fold)
        gate, selector = fit(fold)
        for domain, token, label, page, target in rows:
            if site != domain:
                continue
            boxes = page['boxes']
            prob = float(expit(np.dot(validity(label, boxes), gate)))
            valid = prob >= 0.5
            choices = [None] + [b['id'] for b in label['chain']]
            pick = choices[int(np.argmax(features(label, boxes) @ selector))]
            current = [b['id'] for b in page['current'] if b['label'] == label['id']]
            revised = refine(label, boxes, pick) if valid else None
            result = dict(revised=revised, site=site, token=token, target=target, kind='paid' if target else 'control',
                          valid=bool(valid), probability=prob, candidate=pick, current=current,
                          training_sites=len({r[0] for r in fold}), training_n=len(fold))
            for method, ids in [('r11c', current), ('boundary', [pick] if pick else []),
                                ('both', [pick] if valid and pick else []),
                                ('posthoc', [revised] if revised else [])]:
                result[method] = outcome(ids, target, boxes)
            results.append(result)
    totals = {}
    for kind in ['paid','control']:
        group = [r for r in results if r['kind']==kind]
        totals[kind] = dict(n=len(group), sites=len({r['site'] for r in group}),
                            valid=sum(r['valid'] for r in group))
        for method in ['r11c','boundary','both','posthoc']:
            totals[kind][method] = dict(Counter(r[method] for r in group))
    return dict(totals=totals, rows=results)


def inventory(root, training):
    """Include proposals on unscored labels when checking independently marked neighbours."""
    annotations = json.loads((root / 'summary.json').read_text())['results']
    pages = []
    for row in map(json.loads, (root / 'pages.jsonl').read_text().splitlines()):
        if row.get('skip'):
            continue
        idx = row['index']
        page = json.loads((root / 'paired' / f'{idx}.json').read_text())
        labels = page['labels']
        records = [x for x in annotations if x['index'] == idx]
        controls = [x['target'] for x in records if x['decision'] in ('keep','unlabelled')]
        judged = {x['id'] for x in records if x['decision'] in ('none','unit')}
        boxes = page['boxes']
        scores = evaluate([(row['site'], l['id'], l, page, None) for l in labels], training)['rows']
        picks = {
            'current': [b['rect'] for b in page['current'] if b['label']],
            'both': [boxes[x['candidate']]['rect'] for x in scores if x['valid'] and x['candidate']],
            'posthoc': [boxes[x['revised']]['rect'] for x in scores if x['revised']],
        }
        pages.append(dict(index=idx, site=row['site'], labels=len(labels), marked=len(judged),
                          unmarked_picks={x['token']: x['revised'] for x in scores
                                          if x['revised'] and x['token'] not in judged},
                          controls=controls, intersect={m: [t for t in controls if any(
                              overlaps(b, boxes[t]['rect']) for b in rects)] for m,rects in picks.items()}))
    return pages


def run(root):
    pilot = Path('logs/label-first/rendered-1797113659951')
    prior, fresh = read_samples(pilot), read_samples(root)
    assert {r[0] for r in prior}.isdisjoint(r[0] for r in fresh)
    assert len({r[1] for r in fresh}) == len(fresh)
    fixtures = []
    for case in json.loads(Path('logs/sunday13/retail/cases.json').read_text()):
        truth, = case['truth']
        label, = case['labels']
        assert truth['label'] == label['id']
        fixtures.append(('shop.example', case['name'], label, case, truth['target']))
    return dict(inventory=inventory(root,prior+fresh), fixed=evaluate(fresh,prior), by_site=evaluate(fresh,prior+fresh),
                stress=evaluate(fixtures,prior+fresh))


if __name__ == '__main__':
    print(json.dumps(run(Path(sys.argv[1])), indent=2))
