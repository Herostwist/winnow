"""Train the label gate: "is this label a disclosure for this unit?"

Rows are (label, unit) pairs the content script described (gateX, src/content/gate.ts):
  positives  teacher verdict advert/empty on ad-site pages (corpus-results/<adsites>/judge.jsonl)
  negatives  teacher verdict not/part on ad-site pages, and EVERY label unit on the ad-free
             corpus's train split (minus the allow-list of true sponsor units, audit/adfree/allow.json)
Folds group by site. Thresholds are chosen on out-of-fold scores of the training sites only:
  adAt   lowest threshold with zero ad-free negatives above it and teacher precision >= --prec
  dropAt below this the label is ignored (labels this unlikely are not disclosures)
Held-out ad-free test and ad-site val/untouched are scored by separate evaluation runs.

usage: (cd training/train && uv run python ../gate/train_gate.py --adsites r6-adsites-train --adfree r6-adfree-base)
"""
import argparse, json, os, re, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'label'))
from classes import train_class_of  # the product's classes for training (README, docs/TRAINING.md)
from collections import Counter, defaultdict
import numpy as np
import lightgbm as lgb
from sklearn.model_selection import GroupKFold
from sklearn.metrics import roc_auc_score

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
ap = argparse.ArgumentParser()
ap.add_argument('--adsites', nargs='+', default=['r6-adsites-train', 'r6-checker5-dev', 'r6-pooltune'])
ap.add_argument('--adfree', nargs='+', default=['r6-adfree-base', 'r6-adfree-extra'])
ap.add_argument('--prec', type=float, default=0.995)
ap.add_argument('--mid', type=float, default=1.0, help='midAt: labels between midAt and adAt need the built-in model to say ad as well')
ap.add_argument('--at', type=float, default=None, help='set adAt by hand (chosen on train/tune only; see the round-6 report)')
ap.add_argument('--seed', type=int, default=7)
ap.add_argument('--empty-weight', type=float, default=1.0, help='weight of rows both judges call an empty ad slot (positives: hiding an ad slot is right filled or empty, and slots empty in a headless crawl are usually filled in a real browser)')
ap.add_argument('--may-weight', type=float, default=0.0, help='other MAY HIDE rows (house adverts in ad slots, marked affiliate boxes, standalone sponsor strips) as positives at this weight; 0 leaves them out')
ap.add_argument('--with-tune', action='store_true', help='also train on tune-split sites (round 6 did; round 7 keeps tune apart)')
ap.add_argument('--tag', default='')
# Page-level counts tell ad sites from ad-free ones, not a label from a content word: never used.
ap.add_argument('--drop', default='p_iframes,p_offsiteFrames,p_elements')
ap.add_argument('--out', default=os.path.join(REPO, 'assets', 'model', 'winnow-gate.json'))
args = ap.parse_args()

src = open(os.path.join(REPO, 'src', 'shared', 'gateNames.ts')).read()
names_block = src[src.index('export const GATE_NAMES'):]
names_block = names_block[:names_block.index('];')]
NAMES = re.findall(r"'([a-zA-Z_]+)'", names_block)
VERSION = re.search(r"GATE_VERSION = '([^']+)'", src).group(1)


def reg_domain(host):
    host = host.lower().split(':')[0]
    if host.startswith('www.'): host = host[4:]
    parts = host.split('.')
    # Wikimedia projects and similar multi-language hosts are split per host (each language edition is its own site).
    if len(parts) >= 3 and parts[-2] in ('wikipedia', 'wiktionary', 'wikisource', 'wikibooks', 'wikivoyage', 'wikiquote', 'wikinews', 'wikimedia'):
        return host
    two = {'co.uk', 'com.au', 'co.jp', 'co.in', 'com.br', 'co.nz', 'co.za', 'com.mx', 'com.tr', 'ac.uk', 'gov.uk', 'org.uk', 'or.jp', 'ne.jp', 'go.jp', 'ac.jp', 'com.ar', 'com.cn', 'com.tw', 'co.kr', 'gov.au', 'edu.au'}
    if '.'.join(parts[-2:]) in two: return '.'.join(parts[-3:])
    return '.'.join(parts[-2:])


def pages(name):
    if not os.path.exists(os.path.join(REPO, 'corpus-results', name, 'pages.jsonl')): return
    for l in open(os.path.join(REPO, 'corpus-results', name, 'pages.jsonl')):
        try: yield json.loads(l)
        except Exception: pass


def judge(name):
    p = os.path.join(REPO, 'corpus-results', name, os.environ.get('JUDGE_FILE', 'judge.jsonl'))
    out = {}
    if not os.path.exists(os.path.join(REPO, 'corpus-results', name, 'pages.jsonl')): return out
    if os.path.exists(p):
        for l in open(p):
            r = json.loads(l); out[r['key']] = r['v']
    return out


def entries(p):
    seen = set()
    for e in (p.get('hides') or []) + (p.get('labels') or []):
        if e.get('gateX') and e['i'] not in seen:
            seen.add(e['i']); yield e


split_of = json.load(open(os.path.join(REPO, 'audit', 'adsites', 'sites-split.json')))
adfree_train = {reg_domain(u.split('/')[2]) for u in open(os.path.join(REPO, 'audit', 'adfree', 'train.txt')).read().split() if u}
adfree_test = {reg_domain(u.split('/')[2]) for u in open(os.path.join(REPO, 'audit', 'adfree', 'test.txt')).read().split() if u}
# Extra ad-free pages of the kinds the checker's pages imitate (collections, job boards, topic
# lists); a page on a test-split site never trains.
_extra = os.path.join(REPO, 'audit', 'adfree', 'extra-train.txt')
if os.path.exists(_extra):
    adfree_train |= {reg_domain(u.split('/')[2]) for u in open(_extra).read().split() if u} - adfree_test
allow_p = os.path.join(REPO, 'audit', 'adfree', 'allow.json')
ALLOW = json.load(open(allow_p))['units'] if os.path.exists(allow_p) else []
def allowed(url, e):
    return any(re.search(u['urlRe'], url) and re.search(u['textRe'], e.get('text') or '') and (not u.get('rule') or u['rule'] == e.get('rule')) and (not u.get('maxW') or e['w'] <= u['maxW']) for u in ALLOW)

X, y, grp, kind, keys = [], [], [], [], []
skipped = Counter()
for name in args.adsites:
    J = judge(name)
    for p in pages(name):
        site = reg_domain((p.get('finalUrl') or p['url']).split('/')[2])
        sp = split_of.get(reg_domain(p['url'].split('/')[2]))
        # Val and untouched sites never train; the checker's dev pages train unless they are on such a site.
        if sp in ('val', 'untouched') or (sp is None and not name.startswith(('r6-checker5', 'r6-pooltune'))): skipped['adsite-not-train-split'] += 1; continue
        if sp == 'tune' and not args.with_tune: skipped['tune'] += 1; continue
        for e in entries(p):
            v = J.get(f"{p['idx']}-{e['i']}")
            if v is None: skipped['unjudged'] += 1; continue
            if v in ('unsure', 'disputed'): skipped[v] += 1; continue
            c = train_class_of(v)
            if c is None: skipped[v] += 1; continue
            if c == 'may' and args.may_weight <= 0: skipped['may'] += 1; continue
            k_ = 'may' if c == 'may' else 'empty' if v == 'empty' else 'adsite'
            X.append(e['gateX']); y.append(1 if c in ('hide', 'may') else 0); grp.append(site); kind.append(k_); keys.append(f"{name}:{p['idx']}-{e['i']}")
for name in args.adfree:
    for p in pages(name):
        site = reg_domain(p['url'].split('/')[2])
        if site not in adfree_train: continue
        for e in entries(p):
            k = f"{name}:{p['idx']}-{e['i']}"
            if allowed(p['url'], e): skipped['allow'] += 1; continue
            X.append(e['gateX']); y.append(0); grp.append(site); kind.append('adfree'); keys.append(k)

X = np.array(X, dtype=np.float32)
for n in filter(None, args.drop.split(',')): X[:, NAMES.index(n)] = 0
X = X; y = np.array(y); grp = np.array(grp); kind = np.array(kind)
assert X.shape[1] == len(NAMES), (X.shape, len(NAMES))
print(f"rows {len(y)}: adsite pos {int(((kind=='adsite')&(y==1)).sum())} (+ {int((kind=='empty').sum())} empty slots at weight {args.empty_weight}) neg {int(((kind=='adsite')&(y==0)).sum())}, adfree neg {int((kind=='adfree').sum())}; sites {len(set(grp))}; skipped {dict(skipped)}")

PARAMS = dict(objective='binary', n_estimators=300, learning_rate=0.05, num_leaves=15, min_child_samples=10,
              subsample=0.8, subsample_freq=1, colsample_bytree=0.7, reg_lambda=1.0, random_state=args.seed, verbose=-1)
# Ad-free negatives are many and easy; weight classes so the positives still shape the trees.
w = np.where(kind == 'may', args.may_weight, np.where(kind == 'empty', args.empty_weight, np.where(y == 1, 1.0, np.where(kind == 'adfree', 0.5, 1.0))))
oof = np.zeros(len(y))
for tr, te in GroupKFold(n_splits=5).split(X, y, grp):
    m = lgb.LGBMClassifier(**PARAMS).fit(X[tr], y[tr], sample_weight=w[tr])
    oof[te] = m.predict_proba(X[te])[:, 1]
print('OOF AUC', round(roc_auc_score(y, oof), 4))


def at_threshold(t):
    hid = oof >= t
    tp = int((hid & (y == 1)).sum()); fp_ad = int((hid & (y == 0) & (kind == 'adsite')).sum()); fp_free = int((hid & (kind == 'adfree')).sum())
    return tp, fp_ad, fp_free


curve = []
for t in sorted(set(np.round(oof, 4))):
    tp, fpa, fpf = at_threshold(t)
    curve.append((float(t), tp, fpa, fpf))
P = int((y == 1).sum())
adAt = None
for t, tp, fpa, fpf in curve:
    if fpf == 0 and tp and tp / (tp + fpa) >= args.prec:
        adAt = t; break
if adAt is None: adAt = 0.999
if args.at is not None: adAt = args.at
tp, fpa, fpf = at_threshold(adAt)
print(f"adAt {adAt:.4f}: recall {tp}/{P} = {tp/max(1,P):.3f}, adsite FP {fpa}, adfree FP {fpf}")
print('out-of-fold ad-free hides at adAt:', [(keys[i], round(float(oof[i]), 4)) for i in np.where((oof >= adAt) & (kind == 'adfree'))[0]])
# Trade-off curve, for the report.
pts = []
for q in (0.5, 0.6, 0.7, 0.8, 0.9, 0.95, 0.98, 0.99):
    tp_, fpa_, fpf_ = at_threshold(q); pts.append({'t': q, 'recall': round(tp_ / max(1, P), 4), 'adsiteFP': fpa_, 'adfreeFP': fpf_})
for r in pts: print(r)
dropAt = 0.05

model = lgb.LGBMClassifier(**PARAMS).fit(X, y, sample_weight=w)

# Round 7: the tune sites, never trained on, scored with the evaluation labels of judge-cloud.jsonl
# (MUST HIDE = filled advert as the screenshot judge sees it; hideable = advert or empty slot;
# MUST STAY = part/not; house adverts and rows marked for review are in neither count).
tune_eval = None
if os.environ.get('JUDGE_FILE', 'judge.jsonl') == 'judge-cloud.jsonl':
    TX, TV, TS = [], [], []
    for name in args.adsites:
        p_ = os.path.join(REPO, 'corpus-results', name, 'judge-cloud.jsonl')
        if not os.path.exists(p_): continue
        EV = {}
        for l in open(p_):
            r = json.loads(l)
            if r.get('split') == 'tune' and isinstance(r.get('eval'), dict) and 'v' in r['eval']: EV[r['key']] = r['eval']['v']
        for pg in pages(name):
            if split_of.get(reg_domain(pg['url'].split('/')[2])) != 'tune': continue
            for e in entries(pg):
                v = EV.get(f"{pg['idx']}-{e['i']}")
                if v is None or v == 'house': continue
                TX.append(e['gateX']); TV.append(v); TS.append(reg_domain(pg['url'].split('/')[2]))
    if TX:
        TXa = np.array(TX, dtype=np.float32)
        for n_ in filter(None, args.drop.split(',')): TXa[:, NAMES.index(n_)] = 0
        pt = model.predict_proba(TXa)[:, 1]; TV = np.array(TV)
        must = TV == 'advert'; hideable = np.isin(TV, ['advert', 'empty']); stay = np.isin(TV, ['part', 'not'])
        def tune_at(t):
            hid = pt >= t
            nh = int((hid & (must | stay)).sum())  # hides that count (empty slots are neither right nor wrong)
            wrong = int((hid & stay).sum())
            return {'t': round(float(t), 4), 'recallMustHide': round(float((hid & must).sum() / max(1, must.sum())), 4), 'recallHideable': round(float((hid & hideable).sum() / max(1, hideable.sum())), 4),
                    'wrong': wrong, 'wrongPer1000': round(1000 * wrong / max(1, nh), 1), 'hides': int(hid.sum())}
        cuts = sorted(set([0.5, 0.7, 0.8, 0.85, 0.9, 0.93, 0.95, 0.96, 0.97, 0.98, 0.9813, 0.99, 0.995, adAt]))
        tune_eval = {'rows': len(TV), 'mustHide': int(must.sum()), 'empty': int((TV == 'empty').sum()), 'stay': int(stay.sum()), 'sites': len(set(TS)), 'curve': [tune_at(t) for t in cuts]}
        print('tune', {k: v for k, v in tune_eval.items() if k != 'curve'})
        for c in tune_eval['curve']: print('  tune', c)


def slim(node):
    if 'leaf_value' in node: return [round(node['leaf_value'], 7)]
    return [node['split_feature'], float(node['threshold']), 1 if node.get('default_left') else 0, slim(node['left_child']), slim(node['right_child'])]


dump = model.booster_.dump_model()
gain = model.booster_.feature_importance(importance_type='gain')
top = sorted(zip(NAMES, map(float, gain)), key=lambda x: -x[1])[:20]
print('top features', [(n, round(g)) for n, g in top])
weights = {'type': 'gate', 'version': VERSION, 'names': NAMES, 'base': 0, 'trees': [slim(t['tree_structure']) for t in dump['tree_info']],
           'adAt': round(adAt, 4), 'midAt': round(min(args.mid, adAt), 4), 'dropAt': dropAt,
           'meta': {'rows': int(len(y)), 'pos': P, 'sites': int(len(set(grp))), 'oofAuc': round(float(roc_auc_score(y, oof)), 4)}}
res = {'counts': {'rows': int(len(y)), 'pos': P}, 'adAt': adAt, 'tune': tune_eval, 'emptyWeight': args.empty_weight, 'curve': pts, 'top': top, 'oofRecall': tp / max(1, P), 'oofAdsiteFP': fpa, 'oofAdfreeFP': fpf}
os.makedirs(os.path.join(REPO, 'training', 'results'), exist_ok=True)
json.dump(res, open(os.path.join(REPO, 'training', 'results', f"gate{'-' + args.tag if args.tag else ''}.json"), 'w'), indent=1)
np.save(os.path.join(REPO, 'training', 'results', 'gate_oof.npy'), oof)
json.dump({'keys': keys, 'y': y.tolist(), 'kind': kind.tolist()}, open(os.path.join(REPO, 'training', 'results', 'gate_rows.json'), 'w'))
# Parity sample for tests/unit/gate.test.ts: the shipped JS scorer must give LightGBM's numbers.
par = np.random.RandomState(1).choice(len(y), size=min(300, len(y)), replace=False)
if not args.tag:
    json.dump({'x': X[par].tolist(), 'p': model.predict_proba(X[par])[:, 1].tolist()}, open(os.path.join(REPO, 'assets', 'model', 'winnow-gate-parity.json'), 'w'))
    json.dump(weights, open(args.out, 'w'), separators=(',', ':'))
    print('wrote', args.out, os.path.getsize(args.out), 'bytes')
