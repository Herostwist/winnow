"""Wrong hides on a crawled set, from the teacher's verdicts plus the manual review.

usage: python3 training/gate/wrong_hides.py corpus-results/<name> [--review audit/review-<name>.json]

Every hide the teacher judged 'not' or 'unsure' (and 'part') is listed for review by eye; the
review file maps "idx-i" -> "advert" | "empty" | "house" | "part" | "wrong" and overrides the teacher.
Classes follow the product definition (training/label/classes.py): a hidden MAY HIDE unit
(empty slot, house advert in an ad slot, marked affiliate box, standalone sponsor strip) is never
a wrong hide; it is left out of the judged hides and reported on its own line.
Rates: wrong per 1,000 judged hides (Wilson 95% interval) and per 100 pages (cluster bootstrap
over sites, 95% percentile interval). With a sample of hides judged, per-100-pages is scaled by
the share of hides judged.
"""
import json, math, os, random, sys, argparse
from collections import defaultdict

ap = argparse.ArgumentParser()
ap.add_argument('dir')
ap.add_argument('--review', default=None)
ap.add_argument('--judge', default='judge.jsonl', help='verdict file in the corpus (e.g. judge-cloud.jsonl)')
a = ap.parse_args()
pages = []
for l in open(os.path.join(a.dir, 'pages.jsonl')):
    try: pages.append(json.loads(l))
    except Exception: pass
J = {}
jp = os.path.join(a.dir, a.judge)
if os.path.exists(jp):
    for l in open(jp):
        r = json.loads(l); J[r['key']] = r['v']
R = json.load(open(a.review)) if a.review and os.path.exists(a.review) else {}

def wilson(k, n, z=1.96):
    if n == 0: return (0.0, 1.0)
    p = k / n; d = 1 + z * z / n; c = p + z * z / (2 * n); h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    return ((c - h) / d, (c + h) / d)

measured = [p for p in pages if not p.get('skipped')]
# Per page: hides h, judged k, wrong w among the judged. A page's estimated wrong hides are
# w * h / k (the judged hides stand for the page's other hides; with --per-page 1 sampling).
site_pages = defaultdict(list)
review, verd = [], defaultdict(int)
H = J_ = W_ = 0
MAY = [0]  # hidden MAY HIDE units (judged), reported apart
for p in measured:
    site = (p.get('finalUrl') or p['url']).split('/')[2].removeprefix('www.')
    h = len(p['hides']); k = w = m = 0
    for e in p['hides']:
        key = f"{p['idx']}-{e['i']}"
        v = J.get(key)
        if v is None and key not in R: continue
        final = R.get(key, v); verd[final] += 1
        if final in ('empty', 'house', 'may'): m += 1; continue  # MAY HIDE: neither right nor wrong
        k += 1
        if v in ('not', 'unsure', 'part') and key not in R:
            review.append({'key': key, 'teacher': v, 'url': p['url'], 'rule': e.get('rule'), 'label': (e.get('label') or {}).get('text'), 'wh': f"{e['w']}x{e['h']}", 'text': (e.get('text') or '')[:100], 'crop': e.get('crop')})
        if final in ('wrong', 'not', 'part', 'unsure'):  # unreviewed doubts count as wrong until looked at
            w += 1
    h -= m; MAY[0] += m
    est = (w * h / k) if k else 0.0
    site_pages[site].append((h, k, w, est, 1 if (h and not k) else 0))
    H += h; J_ += k; W_ += w
pages_n = len(measured)
uncovered = sum(x[4] for v in site_pages.values() for x in v)
est_wrong = sum(x[3] for v in site_pages.values() for x in v)
covered_h = sum(x[0] for v in site_pages.values() for x in v if x[1])
lo, hi = wilson(W_, J_)
sites = list(site_pages.values()); rnd = random.Random(7); b1000, b100 = [], []
for _ in range(2000):
    smp = [sites[rnd.randrange(len(sites))] for _ in sites]
    rows = [x for s_ in smp for x in s_]
    ch = sum(x[0] for x in rows if x[1]); ew = sum(x[3] for x in rows)
    b1000.append(1000 * ew / max(1, ch)); b100.append(100 * ew / max(1, len(rows)))
b1000.sort(); b100.sort()
out = {'pages': pages_n, 'notMeasurable': len(pages) - pages_n, 'sites': len(site_pages), 'hides': H, 'judged': J_, 'pagesWithHidesUnjudged': uncovered,
       'verdicts': dict(verd), 'mayHideHidden': MAY[0], 'wrongJudged': W_,
       'sampleWrongPer1000_wilson': [round(1000 * W_ / max(1, J_), 2), round(1000 * lo, 2), round(1000 * hi, 2)],
       'estWrong': round(est_wrong, 1), 'per1000': round(1000 * est_wrong / max(1, covered_h), 2), 'per1000_ci': [round(b1000[50], 2), round(b1000[1949], 2)],
       'per100pages': round(100 * est_wrong / max(1, pages_n), 3), 'per100pages_ci': [round(b100[50], 3), round(b100[1949], 3)], 'toReview': len(review)}
print(json.dumps(out, indent=1))
json.dump(review, open(os.path.join(a.dir, 'review-todo.json'), 'w'), indent=1)
json.dump(out, open(os.path.join(a.dir, 'wrong-hides.json'), 'w'), indent=1)
print('review list:', os.path.join(a.dir, 'review-todo.json'))
