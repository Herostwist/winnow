"""Count training rows (teacher positives / negatives) matching a feature condition, e.g.
   uv run python ../gate/probe.py "x['g_inHeading']>=1 and x['pl_fieldWords']>=0.5" """
import json, re, sys, os
REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
src = open(REPO + '/src/shared/gateNames.ts').read(); nb = src[src.index('export const GATE_NAMES'):]; N = re.findall(r"'([a-zA-Z_]+)'", nb[:nb.index('];')])
R = json.load(open(REPO + '/training/results/gate_rows.json')); lab = dict(zip(R['keys'], R['y']))
cond = sys.argv[1]; show = len(sys.argv) > 2
c = {0: 0, 1: 0}
for name in {k.split(':')[0] for k in R['keys']}:
    for l in open(f'{REPO}/corpus-results/{name}/pages.jsonl'):
        try: p = json.loads(l)
        except Exception: continue
        for e in p['hides'] + p['labels']:
            k = f"{name}:{p['idx']}-{e['i']}"
            if k not in lab or not e.get('gateX'): continue
            x = dict(zip(N, e['gateX']))
            if eval(cond):
                c[lab[k]] += 1
                if show and lab[k] == int(sys.argv[2]): print(p['url'][:70], e['gateLabel']['text'], e['w'], e['h'], e.get('crop'))
print(cond, '→ positives', c[1], 'negatives', c[0])
