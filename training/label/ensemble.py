"""Round 7: labels from agreement between judges.

  python3 training/label/ensemble.py <corpus-name> [--judges judge.jsonl,judge-q35.jsonl] [--adjudicator judge-luna.jsonl]

Reads each judge's verdicts for corpus-results/<name>/ (key -> v) and writes judge-ens.jsonl:
  - all judges that answered agree on the class (training/label/classes.py: advert = MUST HIDE,
    empty/house = MAY HIDE, not/part = MUST STAY)
    -> that verdict (the first judge's wording), w = 1;
  - they disagree and an adjudicator (a stronger cloud judge, small jobs only) answered
    -> the adjudicator's verdict, w = 0.5, disputed = true;
  - they disagree and no adjudicator -> v = 'disputed' (training skips it; evaluation sets are
    looked at by eye instead).
Train with JUDGE_FILE=judge-ens.jsonl."""
import argparse, json, os, sys, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from classes import class_of
REPO = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
ap = argparse.ArgumentParser()
ap.add_argument('name')
ap.add_argument('--judges', default='judge.jsonl,judge-q35.jsonl')
ap.add_argument('--adjudicator', default='judge-luna.jsonl')
a = ap.parse_args()
D = os.path.join(REPO, 'corpus-results', a.name)
def load(f):
    p = os.path.join(D, f); out = {}
    if os.path.exists(p):
        for l in open(p):
            try: r = json.loads(l); out[r['key']] = r['v']
            except Exception: pass
    return out
J = [load(f) for f in a.judges.split(',')]
adj = load(a.adjudicator)
cls = class_of
keys = set().union(*J)
c = collections.Counter()
with open(os.path.join(D, 'judge-ens.jsonl'), 'w') as out:
    for k in sorted(keys):
        vs = [j[k] for j in J if k in j and cls(j[k])]
        if not vs: c['unsure'] += 1; continue
        if len(vs) == 1 and len(J) > 1: c['single'] += 1
        if len({cls(v) for v in vs}) == 1:
            out.write(json.dumps({'key': k, 'v': vs[0], 'w': 1}) + '\n'); c['agree'] += 1
        elif k in adj and cls(adj[k]):
            out.write(json.dumps({'key': k, 'v': adj[k], 'w': 0.5, 'disputed': True}) + '\n'); c['adjudicated'] += 1
        else:
            out.write(json.dumps({'key': k, 'v': 'disputed', 'w': 0}) + '\n'); c['disputed'] += 1
print(a.name, dict(c))
