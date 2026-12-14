"""Refit the shipped family on exactly the same four-class rows as the encoders."""

import numpy as np
import scipy.sparse as sp
from common import CACHE, CLASSES, read_rows, save_scores
from lightgbm import LGBMClassifier

rows = read_rows()
triples = [(i, k, 1 + np.log(c)) for i, r in enumerate(rows) for k, c in r["sparse"]]
i, k, v = zip(*triples)
sparse = sp.csr_matrix((v, (i, k)), shape=(len(rows), 2**18), dtype=np.float32)
dense = sp.csr_matrix([r["features"] for r in rows], dtype=np.float32)
x = sp.hstack([dense, sparse], format="csr")
y = np.array([CLASSES.index(r["cls"]) for r in rows])
tr = np.array([r["group"] == "train" for r in rows])
model = LGBMClassifier(
    n_estimators=600,
    learning_rate=0.05,
    num_leaves=31,
    min_child_samples=10,
    subsample=0.8,
    subsample_freq=1,
    colsample_bytree=0.5,
    reg_lambda=1.0,
    random_state=7,
    n_jobs=3,
    verbosity=-1,
    force_col_wise=True,
)
model.fit(x[tr], y[tr], sample_weight=1 / np.sqrt(np.bincount(y[tr])[y[tr]] / tr.sum()))
CACHE.mkdir(parents=True, exist_ok=True)
model.booster_.save_model(str(CACHE / "trees.txt"))
save_scores(
    "trees", [r for r in rows if r["group"] != "train"], model.predict_proba(x[~tr])
)
