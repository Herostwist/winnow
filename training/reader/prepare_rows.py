"""Round 9: training rows and pick sets for the reader, with ad-free train hosts split in two.

  python3 training/reader/prepare_rows.py

In:  corpus-results/reader/rows-r9.jsonl (make_rows.mjs), corpus-results/cloud/focus-{grok,codex}.jsonl
     (both judges' answers to the band and veto units make_rows left unlabelled),
     training/data/reader-eval/adfree-train.jsonl (label units on ad-free *train* hosts).
Out: corpus-results/reader/train-r9.jsonl            rows to train on
     training/data/reader-eval/adfree-pick.jsonl     ad-free train hosts the reader never trained on

Half of the ad-free train hosts (by a hash of the name) go into training, the other half chooses
the thresholds. A threshold chosen on texts the model was trained on would be too low.
"""
import collections, hashlib, json, os
from urllib.parse import urlparse
from eval_reader import band, veto
REPO = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
P = lambda *a: os.path.join(REPO, *a)
read = lambda f: [json.loads(l) for l in open(f) if l.strip()]
base = lambda h: '.'.join(h.lower().split('.')[-2:])
held = lambda h: int(hashlib.sha256(base(h).encode()).hexdigest(), 16) % 2 == 1

hosts = {}
def host_of(r):
    if r['set'] not in hosts:
        hosts[r['set']] = {}
        for l in open(P('corpus-results', r['set'], 'pages.jsonl')):
            try: p = json.loads(l)
            except ValueError: continue
            hosts[r['set']][str(p.get('idx'))] = urlparse(p['url']).hostname
    return hosts[r['set']][r['key'].rsplit('-', 1)[0]]

CLS = {'advert': 1, 'empty': 1, 'not': 0, 'part': 0}
g, c = ({r['cid']: r['v'] for r in read(P('corpus-results', 'cloud', f'focus-{j}.jsonl'))} for j in ('grok', 'codex'))
out, n = [], collections.Counter()
for r in read(P('corpus-results', 'reader', 'rows-r9.jsonl')):
    if r.get('adfree') and held(host_of(r)): n['ad-free held'] += 1; continue
    if r.get('focus') and r.get('y') is None:
        a, b = CLS.get(g.get(r['cid'])), CLS.get(c.get(r['cid']))
        if a is None or a != b: n['focus without an agreed label'] += 1; continue
        r['y'] = a; n[f'focus judged {a}'] += 1
    if r.get('y') in (0, 1): out.append(r)
pick = []
for r in read(P('training', 'data', 'reader-eval', 'adfree-train.jsonl')):
    if held(r['host']): pick.append(r); continue
    f = 'band' if band(r) else 'veto' if veto(r) else None
    out.append({'cid': r['cid'], 'set': r['set'], 'key': r['cid'], 'split': 'seen', 'text': r['text'], 'y': 0, 'adfree': True, **({'focus': f} if f else {})})
# The same text with the same answer counts once or twice, not fifty times (lists of look-alikes).
seen, rows = collections.Counter(), []
for r in out:
    k = (r['split'], r['text'], r['y'])
    seen[k] += 1
    if r['split'] == 'tune' or seen[k] <= 2: rows.append(r)
open(P('corpus-results', 'reader', 'train-r9.jsonl'), 'w').write('\n'.join(map(json.dumps, rows)) + '\n')
open(P('training', 'data', 'reader-eval', 'adfree-pick.jsonl'), 'w').write('\n'.join(map(json.dumps, pick)) + '\n')
print(dict(n)); print(len(rows), collections.Counter((r['split'], r.get('focus'), r['y']) for r in rows))
print('pick', len(pick), 'units,', len({r['host'] for r in pick}), 'hosts; band', sum(map(band, pick)), 'veto', sum(map(veto, pick)))
