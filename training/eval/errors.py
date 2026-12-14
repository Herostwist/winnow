"""List the built-in model's wrong hides and highest-scoring misses (out-of-fold on dev, final on test).

    (cd training/train && uv run python ../eval/errors.py [gbm])
"""
import json, os, sys
import numpy as np
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
name = sys.argv[1] if len(sys.argv) > 1 else 'gbm'
tr = json.load(open(os.path.join(R, 'results', 'train.json')))
res = tr['results'][name]
uids = tr['uids']
p = np.load(os.path.join(R, 'results', f'p_{name}.npy')); oof = np.load(os.path.join(R, 'results', f'oof_{name}.npy'))
rows = {json.loads(l)['uid']: json.loads(l) for l in open(os.path.join(R, 'data', 'dataset.jsonl'))}
adAt = res['adAt']; gate = res['requiresPermit']
pol = {}
for l in open(os.path.join(R, 'data', 'features.jsonl')):
    f = json.loads(l)
    pol[f['uid']] = (f.get('fRule'), f.get('permit'))
out = {'wrong': [], 'missed': []}
for i, u in enumerate(uids):
    r = rows[u]
    if pol[u][0] or r['v'] == 'unsure':
        continue
    s = p[i] if r['split'] == 'test' else oof[i]
    strong = (r['desc'].get('label') or {}).get('strength') == 'strong'
    hide = s >= (adAt if strong else max(adAt, res.get('adAtNoLabel', adAt))) and (not gate or bool(pol[u][1]))
    item = {'uid': u, 'split': r['split'], 'p': round(float(s), 3), 'kind': r['desc']['kind'], 'crop': r.get('crop'), 'text': (r['desc'].get('text') or '')[:80], 'label': (r['desc'].get('label') or {}).get('text'), 'frame': (r['desc'].get('frame') or {}).get('host'), 'mode': r.get('labelMode')}
    if hide and r['v'] == 'keep':
        out['wrong'].append(item)
    elif not hide and r['v'] == 'ad':
        out['missed'].append(item)
out['missed'].sort(key=lambda x: -x['p'])
json.dump(out, open(os.path.join(R, 'results', f'errors_{name}.json'), 'w'), indent=1)
for w in out['wrong']:
    print('WRONG', w)
print(len(out['missed']), 'missed; by kind', {k: sum(1 for m in out['missed'] if m['kind'] == k) for k in sorted({m['kind'] for m in out['missed']})})
