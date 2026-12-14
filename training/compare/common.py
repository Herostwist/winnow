import hashlib
import json
from pathlib import Path

DATA = Path("training/data/compare")
CACHE = Path(".cache/compare")
CLASSES = ["not", "house", "part", "advert"]


def read_rows():
    blob = (DATA / "rows.jsonl").read_bytes()
    stats = json.loads((DATA / "stats.json").read_text())
    assert hashlib.sha256(blob).hexdigest() == stats["sha256"]
    rows = [json.loads(line) for line in blob.splitlines()]
    domains = {}
    assert len({r["id"] for r in rows}) == len(rows)
    for r in rows:
        assert domains.setdefault(r["site"], r["group"]) == r["group"]
        assert r["cls"] in CLASSES and r["group"] in ("train", "cal", "test")
        assert r["id"] == hashlib.sha256(r["text"].encode()).hexdigest()
    return rows


def write_json(path, value):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(value, allow_nan=False))
    tmp.replace(path)


def save_scores(name, rows, probabilities):
    assert len(rows) == len(probabilities)
    write_json(
        DATA / (name + ".scores.json"),
        {r["id"]: p.tolist() for r, p in zip(rows, probabilities)},
    )
