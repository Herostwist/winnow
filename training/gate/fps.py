"""List the highest-scoring negatives (out-of-fold) of the last gate training run, for review."""
import json, os, sys
import numpy as np
REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
R = json.load(open(os.path.join(REPO, 'training/results/gate_rows.json'))); o = np.load(os.path.join(REPO, 'training/results/gate_oof.npy'))
at = float(sys.argv[1]) if len(sys.argv) > 1 else 0.8
want_pos = len(sys.argv) > 2 and sys.argv[2] == 'pos'
pg, J = {}, {}
for name in {k.split(':')[0] for k in R['keys']}:
    for l in open(os.path.join(REPO, 'corpus-results', name, 'pages.jsonl')):
        try: r = json.loads(l)
        except Exception: continue
        pg[(name, r['idx'])] = r
    jp = os.path.join(REPO, 'corpus-results', name, 'judge.jsonl')
    if os.path.exists(jp):
        for l in open(jp): x = json.loads(l); J[(name, x['key'])] = x['v']
idx = [i for i in range(len(o)) if (R['y'][i] == 1 and o[i] < at) if want_pos] if want_pos else [i for i in range(len(o)) if R['y'][i] == 0 and o[i] > at]
for i in sorted(idx, key=lambda i: -o[i]):
    name, k = R['keys'][i].split(':'); pi, ei = map(int, k.split('-'))
    p = pg[(name, pi)]; e = [x for x in p['hides'] + p['labels'] if x['i'] == ei][0]
    print(round(float(o[i]), 3), name[3:12], J.get((name, k)), p['url'][:70], e['rule'], e['gateLabel']['text'], e['w'], e['h'], (e.get('text') or '')[:60].replace('\n', ' '), f"{name}/crops/{e.get('crop')}")
