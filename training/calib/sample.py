"""Build the judge-calibration set (round 7): regions whose truth is set by eye.

  audit/calib/items.jsonl  one row per region: {cid, group, set, key, crop, host, title, w, h, desc, label}
Groups (fixed seed, at most one region per page and two per site):
  r6review   the 59 doubtful round-6 untouched hides already checked by eye (truth in audit/review-r6-untouched-g4.json)
  r6spot     the 24 random teacher advert/empty hides checked by eye in round 6
  hide       hides on the round-6 untouched crawl (other pages)
  kept       banners, frames and link blocks left visible on the round-6 val crawl
  label      label candidates (a disclosure word was found; not hidden) on the round-6 train crawl
  frame      frame regions on the round-7 frame crawl
usage: python3 training/calib/sample.py
"""
import json, os, random, sys
REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
sys.path.insert(0, os.path.join(REPO, 'training', 'gate'))
random.seed(11)


def pages(name):
    for l in open(os.path.join(REPO, 'corpus-results', name, 'pages.jsonl')):
        try: yield json.loads(l)
        except Exception: pass


def host(p):
    try: return (p.get('finalUrl') or p['url']).split('/')[2].replace('www.', '')
    except Exception: return ''


def row(group, name, p, r):
    return {'group': group, 'set': name, 'key': f"{p['idx']}-{r['i']}", 'crop': f"corpus-results/{name}/crops/{r['crop']}", 'host': host(p), 'title': (p.get('title') or '')[:120],
            'w': r.get('w'), 'h': r.get('h'), 'desc': r.get('desc'), 'label': (r.get('gateLabel') or r.get('label') or {}).get('text') if isinstance(r.get('gateLabel') or r.get('label'), dict) else None,
            'rule': r.get('rule'), 'action': r.get('action')}


out = []
review = json.load(open(os.path.join(REPO, 'audit', 'review-r6-untouched-g4.json')))
spot = json.load(open(os.path.join(REPO, 'audit', 'review-r6-untouched-g4-spot.json')))['keys']
byk = {}
for p in pages('r6-untouched-g4'):
    for r in p.get('hides') or []:
        if r.get('crop'): byk[f"{p['idx']}-{r['i']}"] = (p, r)
for k in review:
    if k in byk: out.append(row('r6review', 'r6-untouched-g4', *byk[k]))
for k in spot:
    if k in byk: out.append(row('r6spot', 'r6-untouched-g4', *byk[k]))
used_pages = {('r6-untouched-g4', k.split('-')[0]) for k in list(review) + spot}


def draw(group, name, pick, n):
    cands = []
    for p in pages(name):
        if (name, str(p['idx'])) in used_pages: continue
        rs = [r for r in pick(p) if r.get('crop') and os.path.exists(os.path.join(REPO, 'corpus-results', name, 'crops', r['crop']))]
        if rs: cands.append((p, random.choice(rs)))
    random.shuffle(cands)
    per_site = {}
    got = 0
    for p, r in cands:
        h = host(p)
        if per_site.get(h, 0) >= 2: continue
        per_site[h] = per_site.get(h, 0) + 1
        out.append(row(group, name, p, r)); got += 1
        if got >= n: break


draw('hide', 'r6-untouched-g4', lambda p: p.get('hides') or [], 40)
draw('kept', 'r6-val-g4', lambda p: [r for r in (p.get('others') or []) if r.get('kind') in ('banner', 'iframe', 'link-block')], 40)
draw('label', 'r6-adsites-train', lambda p: p.get('labels') or [], 40)
draw('frame', 'r7-frames-train', lambda p: p.get('frames') or [], 30)
for i, r in enumerate(out): r['cid'] = f"c{i:03d}"
with open(os.path.join(REPO, 'audit', 'calib', 'items.jsonl'), 'w') as f:
    for r in out: f.write(json.dumps(r) + '\n')
from collections import Counter
print(len(out), Counter(r['group'] for r in out))
