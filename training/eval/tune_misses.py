"""Round 7: break the tune-site MUST HIDE misses down by kind of unit and by cause.

Units of a crawl of tune pages (default corpus-results/r7u-tune-e2e, the build under test) get
the cloud judges' evaluation label of the matching unit in the round-6 crawl of the same pages
(corpus-results/r6-adsites-train, judge-cloud.jsonl, split 'tune'): same page, same label word,
same size within 15 %, and the same first 40 characters of text. Units with no match are listed
for judging (--unmatched FILE) and counted apart.

Cause of a MUST HIDE unit (judged 'advert') that is not hidden whole:
  hidden only in part   a smaller unit inside it was hidden, or it sits inside one only partly
  guard <Fx>            kept or left unsure by a policy guard (named)
  under the cut         the label gate dropped its label, or the model was unsure
  split / merged        it is inside a hidden region that was refused, or merged wrongly
'Never discovered' cannot be seen here (the crawl lists only Winnow's own candidates); it is
estimated from the whole-page judging (training/calib/pagejudge.mjs).
"""
import json, os, sys, collections, argparse
ap = argparse.ArgumentParser()
ap.add_argument('--crawl', default='r7u-tune-e2e')
ap.add_argument('--ref', default='r6-adsites-train')
ap.add_argument('--labels', default=None, help='extra judge-cloud.jsonl for the crawl itself (keys of --crawl)')
ap.add_argument('--unmatched', default=None)
ap.add_argument('--out', default='training/results/tune-misses.json')
a = ap.parse_args()
R = 'corpus-results'

def units(p):
    seen = set()
    for e in (p.get('hides') or []) + (p.get('labels') or []):
        if e['i'] in seen: continue
        seen.add(e['i']); yield e

def lab(e): return ((e.get('gateLabel') or e.get('label') or {}).get('text') or '').strip().lower()
def txt(e): return ' '.join((e.get('text') or '').split())[:40].lower()

ref_ev = {}
for l in open(f'{R}/{a.ref}/judge-cloud.jsonl'):
    r = json.loads(l)
    if isinstance(r.get('eval'), dict) and 'v' in r['eval']: ref_ev[r['key']] = (r['eval']['v'], r.get('split'))
ref = collections.defaultdict(list)
for l in open(f'{R}/{a.ref}/pages.jsonl'):
    try: p = json.loads(l)
    except Exception: continue
    for e in units(p):
        v = ref_ev.get(f"{p['idx']}-{e['i']}")
        if v and v[1] == 'tune': ref[p['url']].append((e, v[0]))
own = {}
if a.labels and os.path.exists(a.labels):
    for l in open(a.labels):
        r = json.loads(l)
        if isinstance(r.get('eval'), dict) and 'v' in r['eval']: own[r['key']] = r['eval']['v']

def match(url, e):
    for o, v in ref.get(url, []):
        if lab(o) != lab(e): continue
        if abs(o.get('w', 0) - e.get('w', 0)) > 0.15 * max(1, o.get('w', 0)) or abs(o.get('h', 0) - e.get('h', 0)) > 0.15 * max(1, o.get('h', 0)): continue
        ro, re_ = o.get('rect') or {}, e.get('rect') or {}
        near = abs(ro.get('x', -999) - re_.get('x', 999)) <= 60 and abs(ro.get('y', -999) - re_.get('y', 999)) <= 200
        if txt(o) != txt(e) and not near: continue
        return v
    return None

def kind(e):
    d = e.get('desc') or {}; f = d.get('facts') or {}
    if d.get('fixed'): return 'sticky'
    if f.get('player') or f.get('playerInAd'): return 'video'
    if e.get('kind') == 'iframe' or d.get('frame') or e.get('placement') == 'frame': return 'display frame'
    if f.get('linkList') or (e.get('kind') or '').startswith('list'): return 'link block'
    if (d.get('images') or 0) >= 3 and (e.get('w') or 0) > 2 * (e.get('h') or 1): return 'carousel'
    if f.get('inArticle') and (d.get('images') or 0) == 0: return 'in-content text ad'
    if (e.get('h') or 0) <= 120 and (e.get('w') or 0) >= 600: return 'banner strip'
    if d.get('label') or e.get('gateLabel') or f.get('gateLabel'): return 'labelled card'
    return 'unlabelled unit'

def cause(e, page_units):
    if e.get('hidden') in ('hide', 'hold'): return None
    act, rule = e.get('action'), e.get('rule') or ''
    r = e.get('rect') or {}
    # Part: a hidden unit inside it, or a hidden unit it sits inside.
    for o in page_units:
        if o is e or o.get('hidden') not in ('hide', 'hold'): continue
        orr = o.get('rect') or {}
        if not orr.get('w') or not r.get('w'): continue
        inside = orr['x'] >= r['x'] - 2 and orr['y'] >= r['y'] - 2 and orr['x'] + orr['w'] <= r['x'] + r['w'] + 2 and orr['y'] + orr['h'] <= r['y'] + r['h'] + 2
        if inside: return 'hidden only in part'
    # The label goes first: a label the gate or a veto dropped leaves the unit to the guards
    # for unlabelled units (F6 "unlabelled item among labelled ones", F8…), which then keep it.
    drop = ((e.get('desc') or {}).get('facts') or {}).get('labelDrop')
    if drop == 'gate': return 'under the cut (label gate)'
    if drop: return f'label vetoed ({drop.replace("veto: ", "")})'
    if rule.startswith('F'): return f'guard {rule}'
    if rule in ('model', 'threshold', 'no-evidence', 'frame'): return 'under the cut (model)'
    if rule in ('merged', 'protected') or 'protect' in (e.get('reason') or ''): return 'split / merged'
    return f'other ({act}/{rule})'

tab = collections.Counter(); kinds = collections.Counter(); causes = collections.Counter()
tot = collections.Counter(); unmatched = []; examples = collections.defaultdict(list)
for l in open(f'{R}/{a.crawl}/pages.jsonl'):
    try: p = json.loads(l)
    except Exception: continue
    us = list(units(p))
    for e in us:
        key = f"{p['idx']}-{e['i']}"
        v = own.get(key) or match(p['url'], e)
        if v is None:
            unmatched.append({'url': p['url'], 'key': key}); continue
        if v != 'advert': 
            tot['stay' if v in ('part', 'not') else v] += 1
            if v in ('part', 'not') and e.get('hidden') in ('hide', 'hold'): tot['wrong hides'] += 1
            continue
        tot['must hide'] += 1
        k = kind(e); c = cause(e, us)
        if c is None: tot['hidden whole'] += 1; continue
        tab[(k, c)] += 1; kinds[k] += 1; causes[c] += 1
        if len(examples[c]) < 6: examples[c].append({'url': p['url'][:90], 'kind': k, 'rule': e.get('rule'), 'reason': (e.get('reason') or '')[:80], 'text': (e.get('text') or '')[:60], 'gate': ((e.get('desc') or {}).get('facts') or {}).get('gate')})
res = {'crawl': a.crawl, 'totals': dict(tot), 'unmatched': len(unmatched), 'byCause': dict(causes.most_common()), 'byKind': dict(kinds.most_common()), 'table': {f'{k} | {c}': n for (k, c), n in tab.most_common()}, 'examples': examples}
os.makedirs(os.path.dirname(a.out), exist_ok=True)
json.dump(res, open(a.out, 'w'), indent=1)
if a.unmatched: open(a.unmatched, 'w').write(''.join(json.dumps(u) + '\n' for u in unmatched))
print(json.dumps({k: v for k, v in res.items() if k != 'examples'}, indent=1))
