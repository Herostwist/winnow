"""Banner and link-block recall on a crawled set judged with `judge.mjs --what banners`.

usage: python3 training/gate/banner_recall.py corpus-results/<name> [--review audit/review-<name>.json]

Population: unlabelled regions of kind banner, iframe (both "banner") and link-block, hidden
or not. The teacher judges a per-page sample; on each page the judged hidden regions stand
for all its hidden regions of that group, and the judged kept/unsure ones for the rest.
Recall is reported two ways (training/label/classes.py): on MUST HIDE (filled adverts) and on all
hideable ad slots (filled adverts + empty slots, what a user with a real browser sees, since a
slot empty in a headless crawl is usually filled there). House adverts and other MAY HIDE units
count in neither. Intervals: bootstrap over sites.
"""
import argparse, json, os, random
from collections import defaultdict

ap = argparse.ArgumentParser()
ap.add_argument('dir')
ap.add_argument('--review', default=None)
a = ap.parse_args()

pages = []
for l in open(os.path.join(a.dir, 'pages.jsonl')):
    try: pages.append(json.loads(l))
    except Exception: pass
J = {}
for l in open(os.path.join(a.dir, 'judge.jsonl')):
    try: r = json.loads(l); J[r['key']] = r['v']
    except Exception: pass
R = json.load(open(a.review)) if a.review and os.path.exists(a.review) else {}

def group(r):
    return 'banner' if r.get('kind') in ('banner', 'iframe') else 'link-block' if r.get('kind') == 'link-block' else None

# per site -> list of per-page cells: cells[(group, state)] = [n, judged, adverts, empties]
sites = defaultdict(list)
unsure = defaultdict(lambda: [0, 0])  # group -> [judged unsure, adverts among them]
for p in pages:
    if p.get('skipped'): continue
    site = (p.get('finalUrl') or p['url']).split('/')[2].removeprefix('www.')
    cells = defaultdict(lambda: [0, 0, 0, 0])
    regs = [(r, 'hidden') for r in p.get('hides', []) if not r.get('gateLabel')] + [(r, 'kept') for r in p.get('others', [])]
    for r, st in regs:
        g = group(r)
        if not g: continue
        c = cells[(g, st)]; c[0] += 1
        key = f"{p['idx']}-{r['i']}"
        v = R.get(key, J.get(key))
        if v is None: continue
        c[1] += 1
        if v == 'advert': c[2] += 1
        if v == 'empty': c[3] += 1
        if st == 'kept' and r.get('action') == 'unsure':
            unsure[g][0] += 1; unsure[g][1] += v == 'advert'
    sites[site].append(dict(cells))

def est(rows, g, slots=False):
    hid = kept = 0.0
    for cells in rows:
        for st in ('hidden', 'kept'):
            n, k, ad, em = cells.get((g, st), [0, 0, 0, 0])
            if not k: continue
            e = n * (ad + (em if slots else 0)) / k
            if st == 'hidden': hid += e
            else: kept += e
    return hid, kept

out = {}
S = list(sites.values()); rnd = random.Random(7)
for g in ('banner', 'link-block'):
    rows = [c for s in S for c in s]
    hid, kept = est(rows, g)
    boots = []
    for _ in range(2000):
        smp = [c for _ in S for c in S[rnd.randrange(len(S))]]
        h, k = est(smp, g)
        if h + k: boots.append(h / (h + k))
    boots.sort()
    tot = defaultdict(int)
    for c in rows:
        for st in ('hidden', 'kept'):
            n, k, ad, em = c.get((g, st), [0, 0, 0, 0])
            tot[st + '_n'] += n; tot[st + '_judged'] += k; tot[st + '_advert'] += ad; tot[st + '_empty'] += em
    hs, ks = est(rows, g, slots=True)
    us = unsure[g]
    out[g] = {'recall': round(hid / (hid + kept), 3) if hid + kept else None,
              'ci95': [round(boots[int(0.025 * len(boots))], 3), round(boots[int(0.975 * len(boots)) - 1], 3)] if boots else None,
              'recallHideableSlots': round(hs / (hs + ks), 3) if hs + ks else None,
              'estAdvertsHidden': round(hid, 1), 'estAdvertsKept': round(kept, 1), **tot,
              'unsureJudged': us[0], 'unsureAdverts': us[1], 'unsureAdvertShare': round(us[1] / us[0], 3) if us[0] else None}
out['pages'] = sum(len(s) for s in S); out['sites'] = len(S); out['judged'] = sum(1 for _ in J)
print(json.dumps(out, indent=1))
json.dump(out, open(os.path.join(a.dir, 'banner-recall.json'), 'w'), indent=1)
