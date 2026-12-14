"""Why unlabelled banners and link blocks on val were missed, and recall at other bars.
usage: python3 -I training/eval/val_misses.py corpus-results/r9f-val
Judged regions (training/eval/val_items.mjs: at most 2 per page, group and state) stand for their cell: weight n/judged."""
import json, sys, os
from collections import defaultdict, Counter
D = sys.argv[1]; J = {}
for l in open(D + '/judge.jsonl'): r = json.loads(l); J[r['key']] = r['v']
G = lambda r: 'banner' if r.get('kind') in ('banner', 'iframe') else 'link-block' if r.get('kind') == 'link-block' else None
rows = []
for l in open(D + '/pages.jsonl'):
    p = json.loads(l)
    if p.get('skipped'): continue
    cells = defaultdict(list)
    for lst, st in ((p.get('hides') or [], 'hidden'), (p.get('others') or [], 'kept')):
        for r in lst:
            if st == 'hidden' and r.get('gateLabel'): continue
            if G(r): cells[(G(r), st)].append(r)
    for (g, st), rs in cells.items():
        j = [r for r in rs if f"{p['idx']}-{r['i']}" in J]
        for r in j: rows.append(dict(g=g, st=st, w=len(rs) / len(j), v=J[f"{p['idx']}-{r['i']}"], r=r, host=(p.get('finalUrl') or p['url']).split('/')[2]))
for g in ('banner', 'link-block'):
    R = [x for x in rows if x['g'] == g]
    W = lambda c: sum(x['w'] for x in R if c(x))
    ad = lambda x: x['v'] == 'advert'
    print(f"\n== {g}: judged {len(R)}; adverts est. {W(ad):.0f}, hidden {W(lambda x: ad(x) and x['st']=='hidden'):.0f}; empty slots est. {W(lambda x: x['v']=='empty'):.0f}, hidden {W(lambda x: x['v']=='empty' and x['st']=='hidden'):.0f}")
    print('  verdicts of hidden:', dict(Counter(x['v'] for x in R if x['st'] == 'hidden')))
    miss = [x for x in R if x['st'] == 'kept' and ad(x)]; C = defaultdict(lambda: [0, 0.0])
    def why(r):
        if r['p'] is None: return 'guard ' + str(r['rule'])
        if r['action'] == 'unsure' and r['rule'] not in ('model', 'frame'): return 'guard ' + str(r['rule']) + ' (model said ad)'
        if r['rule'] == 'frame': return 'bar for unnamed frames 0.998'
        return f"first-stage bar 0.9975: p {'0.95-0.9975' if r['p']>=.95 else '0.5-0.95' if r['p']>=.5 else '0.013-0.5' if r['p']>.0132 else '<0.013 (keep)'}"
    for x in miss: C[why(x['r'])][0] += 1; C[why(x['r'])][1] += x['w']
    T = sum(c[1] for c in C.values())
    for k, (n, w) in sorted(C.items(), key=lambda a: -a[1][1]): print(f'  {k}: judged {n}, est. {w:.0f} ({w/T:.0%})')
    print('  miss sites:', Counter(x['host'] for x in miss).most_common(8))
    print('  curve (first-stage p, regions no guard stops):')
    for t in (.9975, .99, .98, .95, .9, .8, .7, .5, .3):
        new = lambda x: x['st'] == 'kept' and x['r']['p'] is not None and x['r']['p'] >= t and not (x['r']['action'] == 'unsure' and x['r']['rule'] not in ('model', 'frame'))
        h = lambda x: x['st'] == 'hidden' or new(x)
        bad = lambda x: new(x) and x['v'] in ('not', 'part')
        print(f"   {t}: adverts {W(lambda x: ad(x) and h(x))/W(ad):.1%}, with empty slots {W(lambda x: x['v'] in ('advert','empty') and h(x))/W(lambda x: x['v'] in ('advert','empty')):.1%}; new hides est. {W(new):.0f}, of them not adverts judged {sum(bad(x) for x in R)} est. {W(bad):.0f}")
