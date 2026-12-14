"""Train the frame model (round 7): "is this frame region an ad slot?"

Rows are frame regions (training/frames/featurize.mjs runs src/shared/frameModel.ts over the crawl):
  positives  teacher verdict advert/empty on ad-site pages of the TRAIN split
  negatives  teacher verdict not/part there, and every frame region on the ad-free train split
Folds group by site. The hide threshold `at` is chosen on the TUNE split (teacher-judged): the
lowest threshold with no wrong L4 hide on tune and no out-of-fold L4 hide on ad-free pages.
Val and untouched sites are never read here.

usage: (cd training/train && uv run python ../frames/train_frames.py)
"""
import argparse, json, os, subprocess, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'label'))
from classes import train_class_of  # the product's classes for training (README, docs/TRAINING.md)
from collections import Counter
import numpy as np
import lightgbm as lgb
from sklearn.model_selection import GroupKFold
from sklearn.metrics import roc_auc_score

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
sys.path.insert(0, os.path.join(REPO, 'training', 'gate'))
ap = argparse.ArgumentParser()
ap.add_argument('--train', nargs='+', default=['r7-frames-train'])
ap.add_argument('--tune', nargs='+', default=['r7-frames-tune'])
ap.add_argument('--adfree', nargs='+', default=['r7-adfree-train'])
ap.add_argument('--embeds', nargs='+', default=['r7-embeds-train'], help='crawls of the purpose-built ad-free embed list; a frame region is a negative only when both cloud judges call it MUST STAY')
ap.add_argument('--embed-weight', type=float, default=1.0)
ap.add_argument('--tag', default='', help='write training/results/frames-<tag>.json only; leave the shipped model alone')
ap.add_argument('--seed', type=int, default=7)
ap.add_argument('--empty-weight', type=float, default=1.0, help='weight of rows both judges call an empty ad slot (positives)')
ap.add_argument('--may-weight', type=float, default=0.0, help='other MAY HIDE rows (house adverts in ad slots) as positives at this weight; 0 leaves them out of training. On tune they are never a wrong hide and not counted in recall')
ap.add_argument('--at', type=float, default=None)
ap.add_argument('--out', default=os.path.join(REPO, 'assets', 'model', 'winnow-frame.json'))
args = ap.parse_args()


def reg_domain(host):
    host = host.lower().split(':')[0]
    if host.startswith('www.'): host = host[4:]
    parts = host.split('.')
    two = {'co.uk', 'com.au', 'co.jp', 'co.in', 'com.br', 'co.nz', 'co.za', 'com.mx', 'com.tr', 'ac.uk', 'gov.uk', 'org.uk', 'or.jp', 'ne.jp', 'go.jp', 'ac.jp', 'com.ar', 'com.cn', 'com.tw', 'co.kr', 'gov.au', 'edu.au'}
    if '.'.join(parts[-2:]) in two: return '.'.join(parts[-3:])
    return '.'.join(parts[-2:])


def featurize(names):
    out = subprocess.run(['node', '--experimental-strip-types', os.path.join(HERE, 'featurize.mjs'), *names], capture_output=True, text=True, cwd=REPO, check=True).stdout
    return [json.loads(l) for l in out.split('\n') if l.strip()]


def judged(name):
    p = os.path.join(REPO, 'corpus-results', name, os.environ.get('JUDGE_FILE', 'judge.jsonl'))
    J = {}
    if os.path.exists(p):
        for l in open(p):
            r = json.loads(l); J[r['key']] = r['v']
    return J


ts = open(os.path.join(REPO, 'src', 'shared', 'frameModel.ts')).read()
import re
VERSION = re.search(r"FRAME_VERSION = '([^']+)'", ts).group(1)
NAMES = json.loads(subprocess.run(['node', '--experimental-strip-types', '-e', "import('./src/shared/frameModel.ts').then(m=>console.log(JSON.stringify(m.FRAME_NAMES)))"], capture_output=True, text=True, cwd=REPO, check=True).stdout)

split_of = json.load(open(os.path.join(REPO, 'audit', 'adsites', 'sites-split.json')))
adfree_train = set()
for f in ('train.txt', 'extra-train.txt'):
    p = os.path.join(REPO, 'audit', 'adfree', f)
    if os.path.exists(p): adfree_train |= {reg_domain(u.split('/')[2]) for u in open(p).read().split() if u}
adfree_train -= {reg_domain(u.split('/')[2]) for u in open(os.path.join(REPO, 'audit', 'adfree', 'test.txt')).read().split() if u}


def labelled(names, want_split):
    rows = []
    skipped = Counter()
    for name in names:
        J = judged(name)
        for r in featurize([name]):
            site = reg_domain(r['url'].split('/')[2])
            if split_of.get(site) != want_split: skipped['split'] += 1; continue
            v = J.get(r['key'])
            if v is None: skipped['unjudged'] += 1; continue
            if v in ('unsure', 'disputed'): skipped[v] += 1; continue
            c = train_class_of(v)
            if c is None: skipped[v] += 1; continue
            r['y'] = 1 if c in ('hide', 'may') else 0; r['may'] = c == 'may'; r['v'] = v; r['site'] = site; r['kind'] = 'adsite'
            rows.append(r)
    return rows, skipped


train, sk = labelled(args.train, 'seen')
print('train adsite rows', len(train), dict(sk))
free = []
for r in featurize(args.adfree):
    site = reg_domain(r['url'].split('/')[2])
    if site not in adfree_train: continue
    r['y'] = 0; r['v'] = 'adfree'; r['site'] = site; r['kind'] = 'adfree'
    free.append(r)
print('adfree frame rows', len(free))
emb, sk_e = [], Counter()
for name in args.embeds:
    if not os.path.exists(os.path.join(REPO, 'corpus-results', name, 'pages.jsonl')): sk_e['no crawl'] += 1; continue
    p_ = os.path.join(REPO, 'corpus-results', name, 'judge-cloud.jsonl')
    C = {json.loads(l)['key']: json.loads(l).get('cls') for l in open(p_)} if os.path.exists(p_) else {}
    for r in featurize([name]):
        c = C.get(r['key'])
        if c != 'stay': sk_e[c or 'unjudged'] += 1; continue
        r['y'] = 0; r['v'] = 'embed'; r['site'] = reg_domain(r['url'].split('/')[2]); r['kind'] = 'embed'
        emb.append(r)
print('embed negatives (both judges MUST STAY)', len(emb), 'on', len({r['site'] for r in emb}), 'sites; skipped', dict(sk_e))
free += emb
may_n = sum(r['may'] for r in train)
if args.may_weight <= 0: train = [r for r in train if not r['may']]
print(f"MAY HIDE rows in train: {may_n} ({'left out' if args.may_weight <= 0 else f'weight {args.may_weight}'})")
rows = train + free
X = np.array([r['x'] for r in rows], dtype=np.float32)
y = np.array([r['y'] for r in rows]); grp = np.array([r['site'] for r in rows]); kind = np.array([r['kind'] for r in rows])
elig = np.array([bool(r['elig']) for r in rows])
assert X.shape[1] == len(NAMES), (X.shape, len(NAMES))
print(f"rows {len(y)}: pos {int(y.sum())} (filled {sum(r['v']=='advert' for r in rows)}, empty {sum(r['v']=='empty' for r in rows)}), adsite neg {int(((kind=='adsite')&(y==0)).sum())}, adfree {int((kind=='adfree').sum())}, embed {int((kind=='embed').sum())}; sites {len(set(grp))}")

PARAMS = dict(objective='binary', n_estimators=200, learning_rate=0.05, num_leaves=15, min_child_samples=8,
              subsample=0.8, subsample_freq=1, colsample_bytree=0.8, reg_lambda=1.0, random_state=args.seed, verbose=-1)
w = np.where(kind == 'adfree', 0.5, np.where(kind == 'embed', args.embed_weight, 1.0)) * np.array([args.may_weight if r.get('may') else args.empty_weight if r['v'] == 'empty' else 1.0 for r in rows])
oof = np.zeros(len(y))
for tr, te in GroupKFold(n_splits=5).split(X, y, grp):
    m = lgb.LGBMClassifier(**PARAMS).fit(X[tr], y[tr], sample_weight=w[tr])
    oof[te] = m.predict_proba(X[te])[:, 1]
print('OOF AUC', round(roc_auc_score(y, oof), 4))
model = lgb.LGBMClassifier(**PARAMS).fit(X, y, sample_weight=w)

tune, sk = labelled(args.tune, 'tune')
print('tune rows', len(tune), dict(sk))
Xt = np.array([r['x'] for r in tune], dtype=np.float32)
pt = model.predict_proba(Xt)[:, 1] if len(tune) else np.zeros(0)
yt = np.array([r['y'] for r in tune]); vt = np.array([r['v'] for r in tune]); et = np.array([bool(r['elig']) for r in tune])
already = np.array([r['action'] == 'hide' for r in tune])


def at_point(t):
    new = et & (pt >= t)
    hid = already | new
    return {
        't': round(float(t), 4),
        'filled': f"{int((hid & (vt=='advert')).sum())}/{int((vt=='advert').sum())}",
        'empty': f"{int((hid & (vt=='empty')).sum())}/{int((vt=='empty').sum())}",
        'house': f"{int((hid & (vt=='house')).sum())}/{int((vt=='house').sum())}",
        'filledRecall': round(float((hid & (vt=='advert')).sum() / max(1, (vt=='advert').sum())), 4),
        'hideableRecall': round(float((hid & np.isin(vt, ['advert', 'empty'])).sum() / max(1, np.isin(vt, ['advert', 'empty']).sum())), 4),
        'newHides': int(new.sum()), 'newWrong': int((new & (yt == 0)).sum()), 'oldWrong': int((already & (yt == 0)).sum()),
        'adfreeOOF': int((elig & (kind == 'adfree') & (oof >= t)).sum()),
        'embedOOF': int((elig & (kind == 'embed') & (oof >= t)).sum()),
    }


base = at_point(2.0)
print('tune without L4', base)
curve = [at_point(t) for t in (0.5, 0.6, 0.7, 0.8, 0.85, 0.9, 0.95, 0.97, 0.98, 0.99, 0.995)]
for c in curve: print(c)
at = args.at
if at is None:
    at = 0.999
    for t in sorted(set(np.round(pt[et], 4))):
        c = at_point(t)
        if c['newWrong'] == 0 and c['adfreeOOF'] == 0 and c['embedOOF'] == 0: at = float(t); break
print('chosen at', at, at_point(at))


def slim(node):
    if 'leaf_value' in node: return [round(node['leaf_value'], 7)]
    return [node['split_feature'], float(node['threshold']), 1 if node.get('default_left') else 0, slim(node['left_child']), slim(node['right_child'])]


dump = model.booster_.dump_model()
gain = model.booster_.feature_importance(importance_type='gain')
top = sorted(zip(NAMES, map(float, gain)), key=lambda x: -x[1])[:20]
print('top features', [(n, round(g)) for n, g in top])
weights = {'type': 'frame', 'version': VERSION, 'names': NAMES, 'base': 0, 'trees': [slim(t['tree_structure']) for t in dump['tree_info']], 'at': round(at, 4),
           'meta': {'rows': int(len(y)), 'pos': int(y.sum()), 'sites': int(len(set(grp))), 'oofAuc': round(float(roc_auc_score(y, oof)), 4)}}
os.makedirs(os.path.join(REPO, 'training', 'results'), exist_ok=True)
json.dump({'base': base, 'curve': curve, 'at': at, 'chosen': at_point(at), 'top': top, 'meta': weights['meta'], 'embedWeight': args.embed_weight, 'emptyWeight': args.empty_weight}, open(os.path.join(REPO, 'training', 'results', f"frames{'-' + args.tag if args.tag else ''}.json"), 'w'), indent=1)
if args.tag: sys.exit(0)
par = np.random.RandomState(1).choice(len(y), size=min(200, len(y)), replace=False)
json.dump({'x': X[par].tolist(), 'p': model.predict_proba(X[par])[:, 1].tolist()}, open(os.path.join(REPO, 'assets', 'model', 'winnow-frame-parity.json'), 'w'))
json.dump(weights, open(args.out, 'w'), separators=(',', ':'))
print('wrote', args.out, len(weights['trees']), 'trees')
