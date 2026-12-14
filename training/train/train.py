"""Train the built-in model on teacher labels.

Training rows are the regions the classifier will actually judge in the extension: those no
never-hide (F) rule settles. Hyper-parameters and the shipping thresholds are chosen by
5-fold cross-validation grouped by SITE on the development sites only; the held-out test sites
(including every Italian and Japanese site) are scored once, at the end.

Inputs : training/data/dataset.jsonl, training/data/features.jsonl (+ features_meta.json)
Outputs: assets/model/winnow-gbm.json, assets/model/winnow-lr.json (shipped weights)
         training/results/train.json  (CV + test metrics)
         training/results/p_gbm.npy, p_lr.npy (probabilities for every dataset row, for the JS parity check)
usage  : (cd training/train && uv run python train.py [--target-precision 0.995])
"""
import argparse, datetime, json, math, os
import numpy as np
import scipy.sparse as sp
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score, average_precision_score
from sklearn.model_selection import GroupKFold
import lightgbm as lgb

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
D = lambda *p: os.path.join(REPO, 'training', *p)
ap = argparse.ArgumentParser()
ap.add_argument('--target-precision', type=float, default=0.995)
ap.add_argument('--keep-miss', type=float, default=0.03, help='max share of dev teacher-ads allowed at or below keepAt')
ap.add_argument('--seed', type=int, default=7)
ap.add_argument('--policy', choices=['auto', 'permit', 'model'], default='auto',
                help="permit: a hide needs the model's ad AND a PERMIT rule; model: the model alone; "
                     "auto: whichever has the higher cross-validated recall at the target precision")
ap.add_argument('--tag', default='', help='ablation run: write training/results/train-<tag>.json only (no weights)')
ap.add_argument('--nolabel-floor', type=float, default=0.99,
                help='lowest adAtNoLabel: the threshold for regions without a strong disclosure label')
ap.add_argument('--site-cap', type=float, default=0.05, help='per-site cap for the capped held-out score (share of rows)')
args = ap.parse_args()

rows = [json.loads(l) for l in open(D('data', 'dataset.jsonl'))]
feats = {}
for l in open(D('data', 'features.jsonl')):
    r = json.loads(l)
    feats[r['uid']] = r
meta = json.load(open(D('data', 'features_meta.json')))
NB = 1 << meta['hashBits']
rows = [r for r in rows if r['uid'] in feats]
site = np.array([r['site'] for r in rows])
split = np.array([r['split'] for r in rows])
# Folds, caps and bootstrap clusters go by BRAND (amazon.de and amazon.fr are one), so a shared
# template never sits on both sides of a fold.
grp = np.array([r.get('brand') or r['site'] for r in rows])
# Guards added after the model existed (from the audit) still settle these regions in the
# extension, but their rows stay in training as ordinary examples: dropping easy negatives
# from training changed the model and cost recall elsewhere, for nothing (F11 cost 0 ads).
TRAIN_THROUGH = {'F11'}
frule = np.array([feats[r['uid']].get('fRule', r.get('fRule')) or '' for r in rows])
fset = np.array([bool(x) and x not in TRAIN_THROUGH for x in frule])
yv = np.array([r['v'] for r in rows])
y = (yv == 'ad').astype(int)
Xd = np.array([feats[r['uid']]['dense'] for r in rows], dtype=np.float32)
ri, ci, vals = [], [], []
for i, r in enumerate(rows):
    for b, c in feats[r['uid']]['sparse']:
        ri.append(i); ci.append(b); vals.append(1.0 + math.log(c))
Xs = sp.csr_matrix((vals, (ri, ci)), shape=(len(rows), NB), dtype=np.float32)
X = sp.hstack([sp.csr_matrix(Xd), Xs]).tocsr().astype(np.float32)
nd = Xd.shape[1]

# PERMIT rule holds (the server-path precheck left the region for the model: rule is null).
permit = np.array([bool(feats[r['uid']].get('permit')) if 'permit' in feats[r['uid']] else r.get('rule') is None for r in rows])
dev = (split == 'dev') & ~fset & (yv != 'unsure')
dev_idx = np.nonzero(dev)[0]
folds = list(GroupKFold(n_splits=5).split(dev_idx, y[dev_idx], grp[dev_idx]))
test = (split == 'test') & (frule == '')  # scored as the extension runs: every F-rule applies
# Sites first crawled for this round: never consulted while the rules were tuned.
fresh = np.array([bool(r.get('fresh')) for r in rows])
# Regions that carry a strong disclosure label. Without one, the model's confidence carries
# over to unseen sites less well (round 4: cross-validated precision 1.0 at 0.97 on unlabelled
# dev rows, but 7 wrong hides at 0.97 on held-out sites), so they get their own, higher
# threshold: above every unlabelled out-of-fold keep, and at least --nolabel-floor (the adAt
# the previous release shipped with). NOTE: the floor was set after seeing round 4's
# held-out results, so held-out precision is no longer a clean estimate for unlabelled rows.
strong = np.array([((r['desc'].get('label') or {}).get('strength') == 'strong') for r in rows])


def nolabel_at(p_oof, adAt, gate=None):
    g = np.ones(len(rows), bool) if gate is None else gate
    keeps = p_oof[dev & ~strong & (y == 0) & g]
    t0 = float(keeps.max()) + 1e-6 if keeps.size else adAt
    return round(min(0.999, max(adAt, args.nolabel_floor, t0)), 5)


def effective(p, adAt, nl):
    """Scores as the extension decides: an unlabelled region below adAtNoLabel is not hidden."""
    return np.where(strong | (p >= nl), p, np.minimum(p, adAt - 1e-6))


def oof(make, Xm):
    p = np.zeros(len(rows))
    for tr, va in folds:
        m = make().fit(Xm[dev_idx[tr]], y[dev_idx[tr]])
        p[dev_idx[va]] = m.predict_proba(Xm[dev_idx[va]])[:, 1]
    return p


def thresholds(p, gate=None):
    """adAt: the lowest threshold at which out-of-fold precision of the HIDES is >= target for
    that threshold AND every higher one (so the operating point is not a lucky dip). With a gate,
    a region can only be hidden when the gate holds (the PERMIT rules). Returns adAt, keepAt and
    the out-of-fold recall at adAt."""
    pv, yt = p[dev_idx], y[dev_idx]
    g = np.ones(len(pv), bool) if gate is None else gate[dev_idx]
    hv = np.where(g, pv, -1.0)
    order = np.argsort(-hv)
    tp = np.cumsum(yt[order]); fp = np.cumsum(1 - yt[order])
    prec = tp / np.maximum(1, tp + fp)
    ok = prec >= args.target_precision
    last = -1
    for i in range(len(order)):
        if not ok[i] or hv[order][i] < 0:
            break
        last = i
    adAt = float(hv[order][last]) if last >= 0 else 0.999
    adAt = max(adAt, 0.5)
    rec = float(((hv >= adAt) & (yt == 1)).sum() / max(1, yt.sum()))
    ads = np.sort(pv[yt == 1])
    keepAt = float(ads[int(args.keep_miss * len(ads))]) if len(ads) else 0.05
    return adAt, min(keepAt, adAt * 0.5), rec


def wilson(k, n, z=1.96):
    if n == 0:
        return [None, None]
    p = k / n; den = 1 + z * z / n
    c = (p + z * z / (2 * n)) / den; h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / den
    return [round(c - h, 4), round(c + h, 4)]


def site_scores(p, mask, adAt, gate=None, cap=None, reps=2000):
    """Held-out precision/recall with no site over `cap` of the rows (each site's rows are
    subsampled deterministically down to the cap), and 95% CIs from a bootstrap that resamples
    whole SITES, so one large site cannot narrow the interval."""
    idx = np.nonzero(mask & (yv != 'unsure'))[0]
    if cap:
        lim = max(1, int(math.ceil(cap * len(idx))))
        rng = np.random.default_rng(11)
        keep = []
        for s_ in sorted(set(grp[idx])):
            ii = idx[grp[idx] == s_]
            keep.extend(ii if len(ii) <= lim else rng.choice(ii, lim, replace=False))
        idx = np.array(sorted(keep))
    gg = np.ones(len(rows), bool) if gate is None else gate
    hide = (p >= adAt) & gg
    sites_ = sorted(set(grp[idx]))
    per = {s_: idx[grp[idx] == s_] for s_ in sites_}
    tp_s = np.array([int((hide[per[s_]] & (y[per[s_]] == 1)).sum()) for s_ in sites_])
    fp_s = np.array([int((hide[per[s_]] & (y[per[s_]] == 0)).sum()) for s_ in sites_])
    pos_s = np.array([int((y[per[s_]] == 1).sum()) for s_ in sites_])
    def pr(t, f, n):
        return (t / (t + f) if t + f else float('nan')), (t / n if n else float('nan'))
    P, R = pr(tp_s.sum(), fp_s.sum(), pos_s.sum())
    rng = np.random.default_rng(5)
    bp, br = [], []
    for _ in range(reps):
        k = rng.integers(0, len(sites_), len(sites_))
        a, b = pr(tp_s[k].sum(), fp_s[k].sum(), pos_s[k].sum())
        bp.append(a); br.append(b)
    q = lambda v: [round(float(np.nanpercentile(v, 2.5)), 4), round(float(np.nanpercentile(v, 97.5)), 4)]
    return {'rows': int(len(idx)), 'sites': len(sites_), 'cap_rows': (max(1, int(math.ceil(cap * mask.sum()))) if cap else None),
            'tp': int(tp_s.sum()), 'fp': int(fp_s.sum()), 'fn': int(pos_s.sum() - tp_s.sum()),
            'precision': round(float(P), 4), 'precision_ci_site': q(bp), 'recall': round(float(R), 4), 'recall_ci_site': q(br)}


def metrics(p, mask, adAt, keepAt, gate=None):
    pp, vv = p[mask], yv[mask]
    gg = np.ones(len(pp), bool) if gate is None else gate[mask]
    dec = vv != 'unsure'; yt = (vv[dec] == 'ad').astype(int); pd = pp[dec]
    out = {'n': int(mask.sum()), 'teacher_ad': int(yt.sum()), 'teacher_keep': int((yt == 0).sum()), 'teacher_unsure': int((~dec).sum())}
    if 0 < yt.sum() < len(yt):
        out['auc'] = float(roc_auc_score(yt, pd)); out['ap'] = float(average_precision_score(yt, pd))
    pr = (pd >= adAt) & gg[dec]
    tp = int((pr & (yt == 1)).sum()); fp = int((pr & (yt == 0)).sum()); fn = int((~pr & (yt == 1)).sum())
    out['at_ship'] = {'threshold': round(adAt, 4), 'tp': tp, 'fp': fp, 'fn': fn,
                      'precision': round(tp / (tp + fp), 4) if tp + fp else None, 'precision_ci': wilson(tp, tp + fp),
                      'recall': round(tp / (tp + fn), 4) if tp + fn else None, 'recall_ci': wilson(tp, tp + fn)}
    v3 = np.where(pp >= adAt, 'ad', np.where(pp <= keepAt, 'keep', 'unsure'))
    out['verdicts'] = {k: int((v3 == k).sum()) for k in ('ad', 'keep', 'unsure')}
    out['verdict_x_teacher'] = {f'{a}|{b}': int(((v3 == a) & (vv == b)).sum()) for a in ('ad', 'keep', 'unsure') for b in ('ad', 'keep', 'unsure')}
    return out


results = {}
os.makedirs(D('results'), exist_ok=True)
os.makedirs(os.path.join(REPO, 'assets', 'model'), exist_ok=True)
stamp = datetime.date.today().isoformat()
TOKEN_OPTS = meta.get('tokenOpts', {'cls': 'all', 'hosts': True})
# An ablation run writes its weights beside the shipped ones (git-ignored names), never over them.
if args.tag:
    os.makedirs(D('results', 'ablation'), exist_ok=True)
WOUT = lambda kind: D('results', 'ablation', f'winnow-{kind}.{args.tag}.json') if args.tag else os.path.join(REPO, 'assets', 'model', f'winnow-{kind}.json')
counts = {s: {'rows': int(((split == s) & ~fset).sum()), 'sites': int(len(set(site[(split == s) & ~fset]))),
              'ad': int(((split == s) & ~fset & (yv == 'ad')).sum()), 'keep': int(((split == s) & ~fset & (yv == 'keep')).sum()),
              'unsure': int(((split == s) & ~fset & (yv == 'unsure')).sum())} for s in ('dev', 'test')}
print('classifier rows (not F-settled):', counts)


def run(name, make, Xm, grid):
    best = None
    for kw in grid:
        p = oof(lambda: make(**kw), Xm)
        a = average_precision_score(y[dev_idx], p[dev_idx])
        print(f'  {name} {kw} cv AP={a:.4f}')
        if best is None or a > best[0]:
            best = (a, kw, p)
    _, kw, p_oof = best
    choices = {'permit': thresholds(p_oof, permit), 'model': thresholds(p_oof)}
    policy = args.policy if args.policy != 'auto' else max(('permit', 'model'), key=lambda k: (round(choices[k][2], 3), k == 'permit'))
    adAt, keepAt, _ = choices[policy]
    gate = permit if policy == 'permit' else None
    m = make(**kw).fit(Xm[dev_idx], y[dev_idx])
    p_raw = m.predict_proba(Xm)[:, 1]
    nl = nolabel_at(p_oof, adAt, gate)
    p_oof = effective(p_oof, adAt, nl)
    p = effective(p_raw, adAt, nl)
    res = {'model': name, 'params': kw, 'policy': policy, 'requiresPermit': policy == 'permit', 'adAt': round(adAt, 5), 'adAtNoLabel': nl, 'keepAt': round(keepAt, 5),
           'policy_choice': {k: {'adAt': round(v[0], 5), 'cv_recall': round(v[2], 4),
                                 'cv_dev': metrics(p_oof, dev, v[0], v[1], permit if k == 'permit' else None)['at_ship'],
                                 'test': metrics(p, test, v[0], v[1], permit if k == 'permit' else None)['at_ship']} for k, v in choices.items()},
           'cv_dev': metrics(p_oof, dev, adAt, keepAt, gate), 'test': metrics(p, test, adAt, keepAt, gate),
           'test_site_ci': site_scores(p, test, adAt, gate),
           'test_capped': site_scores(p, test, adAt, gate, cap=args.site_cap),
           'fresh_site_ci': site_scores(p, test & fresh, adAt, gate) if (test & fresh).any() else None,
           'fresh_capped': site_scores(p, test & fresh, adAt, gate, cap=args.site_cap) if (test & fresh).any() else None}
    results[name] = res
    if not args.tag:
        np.save(D('results', f'p_{name}.npy'), p_raw)
        np.save(D('results', f'oof_{name}.npy'), p_oof)
    for k in ('test_site_ci', 'test_capped', 'fresh_site_ci', 'fresh_capped'):
        v = res[k]
        if v:
            print(f"  {name} {k}: P={v['precision']} {v['precision_ci_site']} R={v['recall']} {v['recall_ci_site']} (rows={v['rows']} sites={v['sites']} tp={v['tp']} fp={v['fp']} fn={v['fn']})")
    t = res['test']; s = t['at_ship']; c = res['cv_dev']['at_ship']
    for k, v in res['policy_choice'].items():
        print(f"  {name} policy {k}: adAt={v['adAt']} cv P={v['cv_dev']['precision']} R={v['cv_dev']['recall']} fp={v['cv_dev']['fp']} | test P={v['test']['precision']} R={v['test']['recall']} fp={v['test']['fp']}")
    print(f"{name} [{policy}]: test AUC={t.get('auc', 0):.4f} | ship@{adAt:.3f} (no label {nl:.3f}): P={s['precision']} {s['precision_ci']} R={s['recall']} (tp={s['tp']} fp={s['fp']} fn={s['fn']}) "
          f"unsure={t['verdicts']['unsure']}/{t['n']} [cv P={c['precision']} R={c['recall']} fp={c['fp']}]")
    return m, adAt, keepAt, policy == 'permit', nl


LR = lambda C=1.0: LogisticRegression(C=C, max_iter=5000, solver='liblinear')
lr, a, k, rp, nl = run('lr', LR, X, [{'C': c} for c in (0.03, 0.1, 0.3, 1)])
w = lr.coef_[0]
json.dump({'type': 'lr', 'featureVersion': meta['featureVersion'], 'hashBits': meta['hashBits'], 'nDense': nd, 'bias': round(float(lr.intercept_[0]), 6),
           'wDense': [round(float(x), 6) for x in w[:nd]],
           'wSparse': {str(int(i - nd)): round(float(w[i]), 6) for i in np.nonzero(np.abs(w[nd:]) > 1e-6)[0] + nd},
           'adAt': a, 'adAtNoLabel': nl, 'keepAt': k, 'requiresPermit': rp, 'tokenOpts': TOKEN_OPTS, 'meta': {'trained': stamp, 'rows': int(len(dev_idx)), 'sites': int(len(set(site[dev_idx])))}},
          open(WOUT('lr'), 'w'), separators=(',', ':'))

GBM = lambda n_estimators=300, num_leaves=15, min_child_samples=10: lgb.LGBMClassifier(
    n_estimators=n_estimators, learning_rate=0.05, num_leaves=num_leaves, min_child_samples=min_child_samples, subsample=0.8, subsample_freq=1,
    colsample_bytree=0.5, reg_lambda=1.0, random_state=args.seed, verbose=-1)
gbm, a, k, rp, nl = run('gbm', GBM, X, [{'n_estimators': n, 'num_leaves': l, 'min_child_samples': m} for n in (300, 600) for l in (15, 31) for m in (10,)])


def slim(node):
    if 'leaf_value' in node:
        return [round(node['leaf_value'], 7)]
    return [node['split_feature'], float(node['threshold']), 1 if node.get('default_left') else 0, slim(node['left_child']), slim(node['right_child'])]


dump = gbm.booster_.dump_model()
json.dump({'type': 'gbm', 'featureVersion': meta['featureVersion'], 'hashBits': meta['hashBits'], 'nDense': nd,
           'trees': [slim(t['tree_structure']) for t in dump['tree_info']], 'adAt': a, 'adAtNoLabel': nl, 'keepAt': k, 'requiresPermit': rp, 'tokenOpts': TOKEN_OPTS,
           'meta': {'trained': stamp, 'rows': int(len(dev_idx)), 'sites': int(len(set(site[dev_idx]))), 'params': results['gbm']['params']}},
          open(WOUT('gbm'), 'w'), separators=(',', ':'))

# Feature importance (gain) of the dense features, for the report.
imp = gbm.booster_.feature_importance(importance_type='gain')
dense_imp = sorted(((meta['dense'][i], float(imp[i])) for i in range(nd)), key=lambda x: -x[1])[:25]
sparse_gain = float(imp[nd:].sum())
json.dump({'counts': counts, 'target_precision': args.target_precision, 'results': results,
           'tokenOpts': TOKEN_OPTS, 'importance': {'dense_top': dense_imp, 'sparse_total': sparse_gain, 'dense_total': float(imp[:nd].sum())},
           'uids': [r['uid'] for r in rows]},
          open(D('results', f'train-{args.tag}.json' if args.tag else 'train.json'), 'w'), indent=1)
print(f"wrote {WOUT('gbm')}, {WOUT('lr')}, training/results/{'train-' + args.tag if args.tag else 'train'}.json")
