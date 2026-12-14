"""Agreement of each judge with the by-eye labels (audit/calib/truth.json), by class.
   python3 training/calib/agree.py  -> prints a markdown table and writes training/results/calib.json
Classes: advert / empty / not. A judge's 'part' counts as not (hiding would remove content), its
'house' as a MAY HIDE answer;
'unsure' is reported separately (abstained)."""
import json, os, collections
R = os.path.join(os.path.dirname(__file__), '..', '..')
truth = json.load(open(os.path.join(R, 'audit/calib/truth.json')))
if isinstance(truth, list): truth = {t['cid']: t['label'] for t in truth}
truth = {k: v for k, v in truth.items() if v in ('advert', 'empty', 'not')}
judges = {}
for f in sorted(os.listdir(os.path.join(R, 'audit/calib'))):
    if f.startswith('judge-') and f.endswith('.jsonl'):
        judges[f[6:-6]] = {j['cid']: j['v'] for j in map(json.loads, open(os.path.join(R, 'audit/calib', f)))}
norm = lambda v: 'not' if v == 'part' else v
out = {}
rows = []
for name, ans in judges.items():
    by = collections.defaultdict(lambda: [0, 0, 0])  # agree, n, unsure
    conf = collections.Counter()
    for cid, t in truth.items():
        if cid not in ans: continue
        v = norm(ans[cid])
        by[t][1] += 1
        if v == 'unsure': by[t][2] += 1
        elif v == t: by[t][0] += 1
        conf[(t, v)] += 1
    n = sum(b[1] for b in by.values()); a = sum(b[0] for b in by.values())
    # Wrong-hide proxy: truth not/empty judged advert; miss: truth advert judged not/empty.
    fp = conf[('not', 'advert')]; fn = conf[('advert', 'not')] + conf[('advert', 'empty')]
    out[name] = {'n': n, 'agree': a, 'byClass': {k: {'agree': b[0], 'n': b[1], 'unsure': b[2]} for k, b in by.items()}, 'notCalledAdvert': fp, 'advertMissed': fn, 'confusion': {f'{t}->{v}': c for (t, v), c in conf.items()}}
    cell = lambda k: f"{by[k][0]}/{by[k][1]} ({100*by[k][0]/max(1,by[k][1]):.0f}%)" + (f", {by[k][2]} unsure" if by[k][2] else '')
    rows.append(f"| {name} | {n} | {100*a/max(1,n):.0f}% | {cell('advert')} | {cell('empty')} | {cell('not')} | {fp} | {fn} |")
# The product's three classes (training/label/classes.py), the view hides are scored on:
# MUST HIDE recall = by-eye adverts the judge called advert; MUST STAY kept = by-eye "not" the
# judge called not/part. By-eye MAY HIDE units (empty slots) are in neither count; a judge's
# empty/house answer is a MAY HIDE answer (on an advert: not a hide vote; on a "not": not kept).
print('\n| judge | units | must-hide recall | must-stay kept | unsure |')
print('|---|---|---|---|---|')
for name, ans in judges.items():
    tp = fn = tn = fp = un = 0
    for cid, t in truth.items():
        if cid not in ans or t == 'empty': continue
        v = norm(ans[cid])
        if v == 'unsure': un += 1; continue
        if t == 'advert': tp += v == 'advert'; fn += v != 'advert'
        else: tn += v == 'not'; fp += v != 'not'
    out[name]['threeClass'] = {'tp': tp, 'fn': fn, 'tn': tn, 'fp': fp, 'unsure': un}
    print(f"| {name} | {tp+fn+tn+fp+un} | {tp}/{tp+fn} ({100*tp/max(1,tp+fn):.0f}%) | {tn}/{tn+fp} ({100*tn/max(1,tn+fp):.0f}%) | {un} |")
# Hideable (advert or empty slot) against MUST STAY: the view that governs wrong hides. A judge's
# house answer is neither a hide vote nor a keep (it counts against "kept" on a by-eye "not").
print('\n| judge | units | hideable recall | must-stay kept | unsure |')
print('|---|---|---|---|---|')
for name, ans in judges.items():
    tp = fn = tn = fp = un = 0
    for cid, t in truth.items():
        if cid not in ans: continue
        v = norm(ans[cid])
        if v == 'unsure': un += 1; continue
        if t in ('advert', 'empty'): tp += v in ('advert', 'empty'); fn += v not in ('advert', 'empty')
        else: tn += v == 'not'; fp += v != 'not'
    out[name]['hideable'] = {'tp': tp, 'fn': fn, 'tn': tn, 'fp': fp, 'unsure': un}
    print(f"| {name} | {tp+fn+tn+fp+un} | {tp}/{tp+fn} ({100*tp/max(1,tp+fn):.0f}%) | {tn}/{tn+fp} ({100*tn/max(1,tn+fp):.0f}%) | {un} |")
print()
print('| judge | units | overall | advert | empty slot | not an advert | not→advert | advert→not/empty |')
print('|---|---|---|---|---|---|---|---|')
print('\n'.join(rows))
os.makedirs(os.path.join(R, 'training/results'), exist_ok=True)
json.dump(out, open(os.path.join(R, 'training/results/calib.json'), 'w'), indent=1)
