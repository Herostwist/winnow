"""Choose thresholds on calibration domains only. Never tune against test outcomes."""

import json
import math
import random
from collections import Counter

from common import CLASSES, DATA, read_rows, write_json


def threshold(rows, scores, eligible):
    # Strict inequality excludes all ties, even when the maximum rounds to 1.
    negatives = [
        scores[r["id"]][-1] for r in rows if eligible(r) and r["cls"] != "advert"
    ]
    return max([0.95, *negatives]) if negatives else 1.0


def summary(rows, hide):
    counts = Counter(r["cls"] for r in rows if hide(r))
    total = Counter(r["cls"] for r in rows)
    return {
        "hidden": dict(counts),
        "totals": dict(total),
        "wrong": counts["part"] + counts["not"],
        "recall": counts["advert"] / total["advert"] if total["advert"] else None,
        "wrong_sites": len(
            {r["site"] for r in rows if hide(r) and r["cls"] in ("not", "part")}
        ),
    }


def paired_gain(rows, extra):
    """Resample domains, keeping the same clusters for each comparison."""
    totals = Counter(r["site"] for r in rows if r["cls"] == "advert")
    added = Counter(r["site"] for r in rows if r["cls"] == "advert" and extra(r))
    domains = sorted({r["site"] for r in rows})
    if not totals:
        return None
    rng = random.Random(7)
    gains = []
    for _ in range(2000):
        sample = rng.choices(domains, k=len(domains))
        n = sum(totals[s] for s in sample)
        if n:
            gains.append(sum(added[s] for s in sample) / n)
    gains.sort()
    return {
        "sites_with_gain": len(added),
        "low": gains[int(len(gains) * 0.025)],
        "high": gains[int(len(gains) * 0.975)],
    }


def compare(rows, baseline, scores):
    cal = [r for r in rows if r["group"] == "cal"]
    test = [r for r in rows if r["group"] == "test"]
    assert set(scores) == set(baseline) == {r["id"] for r in cal + test}
    assert all(
        len(p) == 4
        and all(math.isfinite(x) and 0 <= x <= 1 for x in p)
        and abs(sum(p) - 1) < 1e-5
        for p in scores.values()
    )
    ask = lambda r: baseline[r["id"]]["ask"]
    allowed = lambda r: r["eligible"]
    base = lambda r: baseline[r["id"]]["hide"]
    assert all(not ask(r) or (allowed(r) and not base(r)) for r in cal + test)
    at = threshold(cal, scores, ask)
    solo_at = threshold(cal, scores, allowed)

    def add(r):
        return ask(r) and scores[r["id"]][-1] > at

    def alone(r):
        return allowed(r) and scores[r["id"]][-1] > solo_at

    def combined(r):
        return base(r) or add(r)

    matrix = {c: Counter() for c in CLASSES}
    for r in test:
        p = scores[r["id"]]
        matrix[r["cls"]][CLASSES[p.index(max(p))]] += 1
    return {
        "at": at,
        "solo_at": solo_at,
        "calibration_asked": sum(map(ask, cal)),
        "asked": sum(map(ask, test)),
        "added": summary(test, add),
        "gain_interval": paired_gain(test, add),
        "calibration_negatives_asked": sum(
            ask(r) and r["cls"] != "advert" for r in cal
        ),
        "test_negatives_asked": sum(ask(r) and r["cls"] != "advert" for r in test),
        "added_by_kind": {
            k: summary([r for r in test if r["kind"] == k], add)
            for k in sorted({r["kind"] for r in test})
        },
        "combined": summary(test, combined),
        "alone": summary(test, alone),
        "by_kind": {
            k: summary([r for r in test if r["kind"] == k], combined)
            for k in sorted({r["kind"] for r in test})
        },
        "by_language": {
            k: summary(
                [
                    r
                    for r in test
                    if (
                        r["lang"].lower().startswith("en")
                        if k == "en"
                        else bool(r["lang"]) and not r["lang"].lower().startswith("en")
                    )
                ],
                combined,
            )
            for k in ["en", "other"]
        },
        "confusion": matrix,
    }


def main():
    rows = read_rows()
    baseline = json.loads((DATA / "baseline.json").read_text())
    test = [r for r in rows if r["group"] == "test"]
    result = {"baseline": summary(test, lambda r: baseline[r["id"]]["hide"])}
    for f in sorted(DATA.glob("*.scores.json")):
        name = f.name.split(".")[0]
        result[name] = compare(rows, baseline, json.loads(f.read_text()))
        for detail in ["meta", "browser"]:
            path = DATA / (name + "." + detail + ".json")
            if path.exists():
                result[name][detail] = json.loads(path.read_text())
    write_json(DATA / "results.json", result)
    print("baseline", result["baseline"])
    for k, r in list(result.items())[1:]:
        print(
            k,
            "extra",
            r["added"]["hidden"],
            "of",
            r["asked"],
            "asked. standalone",
            r["alone"]["hidden"],
        )


if __name__ == "__main__":
    main()
