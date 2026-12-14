"""Exploratory, offline site-held-out choice of a box or no box for a disclosure.

No text, host, prior model output, target identities or crop metadata as features.
One target per labelled example, including an explicit no-target alternative.
Every site contributes equal total weight. No threshold fitting or product change.
"""

import collections
import hashlib
import json
import math
import sys
from pathlib import Path

import numpy as np
from scipy.optimize import minimize
from scipy.special import logsumexp, softmax


def features(label, boxes):
    rows = []
    for link in label["chain"]:
        box = boxes[link["id"]]
        r = box["rect"]
        # Compress counts to limit the influence of article-sized ancestors.
        counts = [
            box[k]
            for k in (
                "chars",
                "links",
                "destinations",
                "pictures",
                "frames",
                "controls",
                "sections",
                "headings",
                "labels",
                "children",
            )
        ]
        rows.append(
            [
                1,
                label["strength"] == "strong",
                label["protected"],
                label["inline"],
                box["visible"],
                box["price"],
                box["tag"] in ("article", "li", "figure"),
                box["tag"] in ("nav", "header", "footer", "main"),
                box["tag"] == "a",
                box["pictures"] + box["frames"] == 1,
                box["labels"] == 1,
                box["links"] > 0,
                box["chars"] > len(label["raw"]),
                link["peers"] > 0,
                link["depth"] / 10,
                math.log1p(max(r["w"], 0)) / 7,
                math.log1p(max(r["h"], 0)) / 7,
                *[math.log1p(x) for x in counts],
            ]
        )
    x = np.asarray(rows, dtype=float)
    # Utility of abstaining is zero. It also provides a reference for the intercept.
    return np.vstack((np.zeros(x.shape[1]), x))


def train(pairs):
    counts = collections.Counter(site for site, _, _ in pairs)

    def objective(w):
        loss, grad = 0.5 * (w @ w), w.copy()
        for site, x, y in pairs:
            z = x @ w
            scale = len(pairs) / (len(counts) * counts[site])
            loss += scale * (logsumexp(z) - z[y])
            grad += scale * (softmax(z) @ x - x[y])
        return loss, grad

    fit = minimize(
        objective, np.zeros(pairs[0][1].shape[1]), method="L-BFGS-B", jac=True
    )
    if not fit.success:
        raise RuntimeError(fit.message)
    return fit.x


def close(a, b):
    return all(
        abs(a[k] - b[k]) <= 3 and abs(a[k] + a[d] - b[k] - b[d]) <= 3
        for k, d in [("x", "w"), ("y", "h")]
    )


def overlaps(a, b):
    return all(
        min(a[k] + a[d], b[k] + b[d]) > max(a[k], b[k])
        for k, d in [("x", "w"), ("y", "h")]
    )


def predict(page, weights):
    picks = {}
    for label in page["labels"]:
        ids = [None] + [b["id"] for b in label["chain"]]
        scores = features(label, page["boxes"]) @ weights
        picks[label["id"]] = ids[int(np.argmax(scores))]
    return picks


def stress_test(fixtures, weights):
    # Frozen fixtures have their own expected targets and are never used to fit.
    results = []
    for file in sorted(fixtures.glob("*.json")):
        if file.name == "summary.json":
            continue
        page = json.loads(file.read_text())
        picks = predict(page, weights)
        for answer in page["truth"]:
            target = answer["target"]
            choice = picks[answer["label"]]
            if target:
                outcome = (
                    "exact"
                    if choice == target
                    else ("different" if choice else "abstain")
                )
            else:
                outcome = "controlProposal" if choice else "clear"
            results.append(
                {
                    "case": file.stem,
                    "target": target,
                    "choice": choice,
                    "outcome": outcome,
                }
            )
    return {
        "totals": dict(collections.Counter(r["outcome"] for r in results)),
        "cases": results,
    }


def replay(root, fixtures):
    summary = json.loads((root / "summary.json").read_text())
    digest = hashlib.sha256(
        (root / "provisional.jsonl").read_bytes()
        + (root / "neighbours.jsonl").read_bytes()
    ).hexdigest()
    assert digest == summary["summary"]["annotationSha256"]
    samples = summary["results"]
    assert all(r["site"] for r in samples)
    loaded = {
        r["index"]: r["site"]
        for r in map(json.loads, (root / "pages.jsonl").read_text().splitlines())
        if not r.get("skip")
    }
    assert all(loaded[r["index"]] == r["site"] for r in samples)
    pages = {i: json.loads((root / "paired" / f"{i}.json").read_text()) for i in loaded}
    examples = []
    for r in samples:
        if r["decision"] not in ("unit", "none"):
            continue
        page = pages[r["index"]]
        label = next(l for l in page["labels"] if l["id"] == r["id"])
        ids = [None] + [b["id"] for b in label["chain"]]
        assert r["target"] in ids
        examples.append(
            (r["site"], features(label, page["boxes"]), ids.index(r["target"]))
        )
    details = []
    folds = {}
    inventory = collections.Counter()
    for site in sorted(set(loaded.values())):
        training = [p for p in examples if p[0] != site]
        assert site not in {p[0] for p in training}
        weights = train(training)
        folds[site] = {
            "examples": len(training),
            "domains": len({p[0] for p in training}),
        }
        for idx in sorted(i for i, domain in loaded.items() if domain == site):
            page = pages[idx]
            boxes = page["boxes"]
            picks = predict(page, weights)
            scored = {
                r.get("id")
                for r in samples
                if r["index"] == idx and r["decision"] in ("unit", "none")
            }
            for key, choice in picks.items():
                if key not in scored:
                    inventory["unscored"] += 1
                    if choice:
                        inventory["unscored_picks"] += 1
            for r in samples:
                if r["index"] != idx or r["decision"] == "unsure":
                    continue
                pred = picks.get(r.get("id"))
                target = r["target"]
                result = {
                    "site": site,
                    "index": idx,
                    "token": r["token"],
                    "decision": r["decision"],
                    "target": target,
                    "label": r.get("id"),
                    "prediction": pred,
                }
                if r["decision"] in ("keep", "unlabelled"):
                    rect = boxes[target]["rect"]
                    intersections = [
                        b
                        for b in set(picks.values())
                        if b and overlaps(boxes[b]["rect"], rect)
                    ]
                    result["outcome"] = "overlap" if intersections else "clear"
                    result["intersections"] = sorted(intersections)
                elif not pred:
                    result["outcome"] = "abstain"
                elif not target:
                    result["outcome"] = "controlProposal"
                elif pred == target:
                    result["outcome"] = "exact"
                elif close(boxes[pred]["rect"], boxes[target]["rect"]):
                    result["outcome"] = "sameEdges"
                else:
                    result["outcome"] = "different"
                details.append(result)
    assert inventory["unscored"] + len(examples) == summary["summary"]["labels"]
    totals = {
        k: dict(
            collections.Counter(r["outcome"] for r in details if r["decision"] == k)
        )
        for k in ["unit", "none", "keep", "unlabelled"]
    }
    return {
        "annotations": digest,
        "totals": totals,
        "folds": folds,
        "details": details,
        "inventory": dict(inventory),
        "fixtures": stress_test(fixtures, train(examples)),
    }


if __name__ == "__main__":
    root = Path(sys.argv[1])
    results = replay(root, Path(sys.argv[2]))
    print(json.dumps(results, indent=2))
