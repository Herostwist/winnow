"""Fetch only data files from one pinned revision. Check the Git or LFS digest before use."""

import hashlib
import json
import subprocess
from pathlib import Path

revision = "12040accade4e8a0f71eabdb258fecc2e7e948be"
repo = "distilbert/distilbert-base-uncased"
base = Path(".cache/hf/distilbert-" + revision[:10])


def fetch():
    base.mkdir(parents=True, exist_ok=True)
    files = json.loads(
        subprocess.check_output(
            [
                "curl",
                "-fsSL",
                "--retry",
                "3",
                f"https://huggingface.co/api/models/{repo}/tree/{revision}",
            ]
        )
    )
    lookup = {f["path"]: f for f in files}
    for name in [
        "LICENSE",
        "config.json",
        "tokenizer.json",
        "tokenizer_config.json",
        "vocab.txt",
        "model.safetensors",
    ]:
        f = lookup[name]
        target = base / name
        source = target if target.exists() else target.with_suffix(".partial")
        if not target.exists():
            subprocess.run(
                [
                    "curl",
                    "--fail",
                    "-sSL",
                    "--retry",
                    "3",
                    "--limit-rate",
                    "4M",
                    "-o",
                    str(source),
                    f"https://huggingface.co/{repo}/resolve/{revision}/{name}",
                ],
                check=True,
            )
        if "lfs" in f:
            with source.open("rb") as stream:
                valid = (
                    hashlib.file_digest(stream, "sha256").hexdigest() == f["lfs"]["oid"]
                )
        else:
            valid = (
                hashlib.sha1(
                    f"blob {f['size']}\0".encode() + source.read_bytes()
                ).hexdigest()
                == f["oid"]
            )
        if not valid or source.stat().st_size != f["size"]:
            raise ValueError("bad digest for " + name)
        source.replace(target)
        print("verified", name, f["size"], flush=True)


if __name__ == "__main__":
    fetch()
