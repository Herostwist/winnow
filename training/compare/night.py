"""Serial, resumable experiment queue with machine-local night and load limits."""

import datetime as dt
import fcntl
import hashlib
import os
import shutil
import signal
import subprocess
import sys
import time
from pathlib import Path

from common import CACHE, DATA, read_rows

LOG = Path("logs/compare")
PY = "training/reader/env/.venv/bin/python"
HERE = "training/compare/"


def tasks():
    yield "baseline", ["node", HERE + "baseline.mjs"]
    yield "trees", ["training/train/.venv/bin/python", HERE + "trees.py"]
    yield (
        "prune",
        [
            PY,
            "training/reader/train_reader.py",
            "prune",
            "--base",
            ".cache/hf/multilingual-e5-small",
            "--rows",
            str(DATA / "train.jsonl"),
            "--out",
            str(CACHE / "pruned"),
        ],
    )
    for model in ["distilbert", "e5"]:
        yield model, [PY, HERE + "transformer.py", model]
        for variant in ["int8", "uint8"]:
            yield (
                model + "-" + variant + "-browser",
                ["node", HERE + "browser.mjs", model, variant],
            )
    yield "report", [PY, HERE + "evaluate.py"]


def window(now, until=None):
    minute = now.hour * 60 + now.minute
    if 118 <= minute < 166:
        return False
    if until is not None:
        return now < until
    return not (475 <= minute < 1380)


def run(name, cmd, deadline):
    process = None
    held = False
    high = False
    while True:
        if process and process.poll() is not None:
            return process.returncode
        now = dt.datetime.now()
        if now >= deadline or shutil.disk_usage(".").free < 16 * 2**30:
            if process:
                process.terminate()
                if held:
                    process.send_signal(signal.SIGCONT)
                try:
                    process.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    process.kill()
            raise RuntimeError("deadline or disk guard")
        load = os.getloadavg()[0]
        high = load >= (14 if high else 26)
        pause = not window(now, extra_window()) or high
        if not process and not pause:
            print(now, "starting", name, flush=True)
            process = subprocess.Popen(cmd)
        elif process and held != pause:
            process.send_signal(signal.SIGSTOP if pause else signal.SIGCONT)
            held = pause
            print(now, name, "held" if held else "resumed", load, flush=True)
        if process:
            try:
                return process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                pass
        else:
            time.sleep(10)


def extra_window():
    override = LOG / "full-speed-until"
    if override.exists():
        end = dt.datetime.fromisoformat(override.read_text().strip())
        if end > dt.datetime.now():
            return end
    return None


def main():
    LOG.mkdir(parents=True, exist_ok=True)
    lock = (LOG / "queue.lock").open("w")
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    os.environ.update(
        HF_HUB_OFFLINE="1",
        TRANSFORMERS_OFFLINE="1",
        TOKENIZERS_PARALLELISM="false",
        PYTHONUNBUFFERED="1",
        PYTHONDONTWRITEBYTECODE="1",
        OMP_NUM_THREADS="3",
        OPENBLAS_NUM_THREADS="1",
    )
    now = dt.datetime.now()
    deadline = now.replace(hour=7, minute=54, second=0, microsecond=0)
    if now >= deadline:
        deadline += dt.timedelta(days=1)
    until = extra_window()
    if until is not None and until > now:
        deadline = until - dt.timedelta(minutes=5)
    rows = read_rows()
    import json

    assert [r["text"] for r in rows if r["group"] == "train"] == [
        json.loads(line)["text"]
        for line in (DATA / "train.jsonl").read_text().splitlines()
    ]
    fingerprint = hashlib.sha256((DATA / "rows.jsonl").read_bytes()).hexdigest()
    previous = CACHE / "dataset.sha256"
    if previous.exists() and previous.read_text() != fingerprint:
        raise ValueError("Use a new cache, output and log directory for changed data")
    print("queued", len(rows), "rows", now, "deadline", deadline, flush=True)
    if "--check" in sys.argv:
        for name, cmd in tasks():
            assert shutil.which(cmd[0]) and Path(cmd[1]).is_file(), cmd
        return
    CACHE.mkdir(parents=True, exist_ok=True)
    previous.write_text(fingerprint)
    failed = []
    for name, cmd in tasks():
        marker = LOG / (name + ".done")
        if name != "report" and marker.exists():
            continue
        code = run(name, cmd, deadline)
        if code and name in ("distilbert", "e5"):
            print(name, "retrying on CPU", flush=True)
            code = run(name, cmd + ["--device", "cpu"], deadline)
        if code:
            failed.append(name)
            print("failed", name, code, flush=True)
        else:
            marker.write_text(str(dt.datetime.now()))
    print("finished, failed steps", failed, flush=True)
    return int(bool(failed))


if __name__ == "__main__":
    sys.exit(main())
