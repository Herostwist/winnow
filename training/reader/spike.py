"""Round 7, item 2 spike: a small multilingual text reader as a second opinion on labels the
gate is unsure of (between dropAt-ish and adAt), and on regions the built-in model leaves
"unsure".

Input text (reader_text below, mirrored in src/shared/reader.ts if adopted): the label word, the
region's kind and tag, its visible text (first 300 chars), the frame's title and the hosts its
links go to. Features: hashed character n-grams (1-4, word-boundary) and word uni/bigrams:
language-independent, no vocabulary to ship, a few hundred KB of float16 weights, pure-JS
inference in well under a millisecond (no WASM needed).

Rows: label units with teacher verdicts (corpus-results/<name>/judge.jsonl, or JUDGE_FILE).
Train on 'seen'/'tune' sites, report on 'val' (and 'untouched' as a second view).

usage: (cd training/train && OMP_NUM_THREADS=2 uv run python ../reader/spike.py)
"""
import json, os, sys, collections, re, ast
import numpy as np
from sklearn.feature_extraction.text import HashingVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score
from scipy.sparse import hstack

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
JF = os.environ.get('JUDGE_FILE', 'judge.jsonl')
split_of = json.load(open(os.path.join(REPO, 'audit', 'adsites', 'sites-split.json')))
def reg_domain(h):
    h = h.lower().split(':')[0]; h = h[4:] if h.startswith('www.') else h
    p = h.split('.'); two = {'co.uk','com.au','co.jp','co.in','com.br','co.nz','co.za','com.mx','com.tr','com.ar','co.kr'}
    return '.'.join(p[-3:]) if '.'.join(p[-2:]) in two else '.'.join(p[-2:])

def as_obj(v):
    if isinstance(v, (dict, list)) or v is None: return v
    try: return json.loads(v)
    except Exception:
        try: return ast.literal_eval(v)
        except Exception: return None

def reader_text(e):
    d = as_obj(e.get('desc')) or {}
    lab = (as_obj(e.get('gateLabel')) or as_obj(e.get('label')) or {}) or {}
    fr = d.get('frame') or {}
    links = d.get('links') or {}
    parts = [f"label: {lab.get('text','') if isinstance(lab, dict) else ''}",
             f"{d.get('kind','')} {d.get('tag','')} {d.get('pos','')}",
             (d.get('text') or '')[:300],
             f"frame: {fr.get('title','') if isinstance(fr, dict) else ''}",
             'links: ' + ' '.join((links.get('hosts') or [])[:5]) + f" off {links.get('offsite',0)}/{links.get('total',0)}",
             (d.get('context') or '')[:120]]
    return ' | '.join(parts).lower()

def rows(names):
    out = []
    for n in names:
        D = os.path.join(REPO, 'corpus-results', n)
        J = {}
        if os.path.exists(os.path.join(D, JF)):
            for l in open(os.path.join(D, JF)):
                r = json.loads(l); J[r['key']] = r['v']
        for l in open(os.path.join(D, 'pages.jsonl')):
            try: p = json.loads(l)
            except Exception: continue
            site = reg_domain(p['url'].split('/')[2]); sp = split_of.get(site)
            seen = set()
            for e in (p.get('hides') or []) + (p.get('labels') or []):
                if e['i'] in seen: continue
                seen.add(e['i'])
                v = J.get(f"{p['idx']}-{e['i']}")
                if v not in ('advert', 'empty', 'not', 'part'): continue
                g = as_obj(e.get('gateX'))
                out.append(dict(t=reader_text(e), y=int(v in ('advert', 'empty')), sp=sp or ('dev' if n.startswith(('r6-checker5','r6-pooltune')) else None), site=site, set=n, hidden=e.get('hidden'), action=e.get('action'), gate=g is not None, key=f"{n}:{p['idx']}-{e['i']}"))
    return out

def adfree_rows(names):
    # Label units on ad-free pages are negatives by construction (the owner-checked ad-free train
    # list; the ad-free TEST crawl is never read here). Sites split by hash: ~25% held out as val.
    import hashlib
    out = []
    for n in names:
        for l in open(os.path.join(REPO, 'corpus-results', n, 'pages.jsonl')):
            try: p = json.loads(l)
            except Exception: continue
            site = reg_domain(p['url'].split('/')[2])
            sp = 'val' if int(hashlib.sha1(site.encode()).hexdigest(), 16) % 4 == 0 else 'seen'
            for e in (p.get('labels') or []):
                out.append(dict(t=reader_text(e), y=0, sp=sp, site=site, set=n, hidden=e.get('hidden'), action=e.get('action'), gate=False, key=f"{n}:{p['idx']}-{e['i']}"))
    return out

R = rows(['r6-adsites-train', 'r6-checker5-dev', 'r6-pooltune', 'r6-val-g4', 'r6-untouched-g4']) + adfree_rows(['r6-adfree-train-g3', 'r6-adfree-extra'])
print('rows', len(R), collections.Counter(r['sp'] for r in R))
tr = [r for r in R if r['sp'] in ('seen', 'tune', 'dev')]
va = [r for r in R if r['sp'] == 'val']
un = [r for r in R if r['sp'] == 'untouched']
cv = HashingVectorizer(analyzer='char_wb', ngram_range=(1, 4), n_features=2**18, alternate_sign=False, norm='l2')
wv = HashingVectorizer(analyzer='word', ngram_range=(1, 2), n_features=2**16, alternate_sign=False, norm='l2', token_pattern=r'(?u)\b\w+\b')
X = lambda rs: hstack([cv.transform([r['t'] for r in rs]), wv.transform([r['t'] for r in rs])]).tocsr()
ytr = np.array([r['y'] for r in tr])
clf = LogisticRegression(C=4.0, max_iter=2000, class_weight='balanced')
clf.fit(X(tr), ytr)
res = {'train': len(tr), 'trainPos': int(ytr.sum())}
for name, rs in (('val', va), ('untouched', un)):
    if not rs: continue
    p = clf.predict_proba(X(rs))[:, 1]; y = np.array([r['y'] for r in rs])
    auc = roc_auc_score(y, p) if len(set(y)) > 1 else None
    # Precision-first thresholds: the lowest with at most k wrong (keep-truth scored above it).
    neg = np.sort(p[y == 0])[::-1]
    pts = {}
    for k in (0, 1, 2):
        at = (neg[k] + 1e-6) if len(neg) > k else 0.5
        pts[f'wrong<={k}'] = {'at': round(float(at), 4), 'recall': round(float((p[y == 1] >= at).mean()), 3)}
    # Second opinion on what the product kept: how many judged adverts it left that the reader would take, at 0 wrong.
    kept = np.array([r['action'] != 'hide' for r in rs])
    at0 = pts['wrong<=0']['at']
    res[name] = {'rows': len(rs), 'pos': int(y.sum()), 'auc': auc and round(auc, 4), 'points': pts,
                 'keptAdverts': int((kept & (y == 1)).sum()), 'readerTakesOfThoseAt0Wrong': int((kept & (y == 1) & (p >= at0)).sum())}
nz = int((np.abs(clf.coef_) > 1e-4).sum())
res['weightsNonZero'] = nz; res['sizeFloat16KB'] = round((2**18 + 2**16) * 2 / 1024)
print(json.dumps(res, indent=1))
os.makedirs(os.path.join(REPO, 'training', 'results'), exist_ok=True)
json.dump(res, open(os.path.join(REPO, 'training', 'results', 'reader-spike.json'), 'w'), indent=1)
