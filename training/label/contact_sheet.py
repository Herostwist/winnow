"""Contact sheets for the manual spot-check of teacher labels.

    uv run --no-project --with pillow python -I training/label/contact_sheet.py <select.json> <out_dir> [per_sheet]

<select.json> is a list of uids. Each tile shows the region's crop, a number, the teacher label
(and the built-in model's p when present in the select file as {"uid":..., "p":...}), the
region kind and the first words of its text. A key file (<out_dir>/key.json) maps tile numbers
to uids so a reviewer's verdicts can be recorded against them (training/results/spotcheck.json).
"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "training" / "data"
TILE_W, TILE_H, CAP = 360, 240, 54


def load_jsonl(p):
    return [json.loads(l) for l in p.read_text().splitlines() if l.strip()]


def main():
    sel = json.loads(Path(sys.argv[1]).read_text())
    out = Path(sys.argv[2])
    per = int(sys.argv[3]) if len(sys.argv) > 3 else 20
    out.mkdir(parents=True, exist_ok=True)
    cands = {r["uid"]: r for r in load_jsonl(DATA / "candidates.jsonl")}
    labels = {r["uid"]: r for r in load_jsonl(DATA / "teacher_labels.jsonl")}
    if (DATA / "teacher_vision.jsonl").exists():  # vision labels replace text ones (make_dataset.mjs)
        labels.update({r["uid"]: r for r in load_jsonl(DATA / "teacher_vision.jsonl") if r["uid"] in labels})
    try:
        font = ImageFont.truetype("/System/Library/Fonts/Supplemental/Arial.ttf", 13)
        big = ImageFont.truetype("/System/Library/Fonts/Supplemental/Arial Bold.ttf", 18)
    except OSError:
        font = big = ImageFont.load_default()
    items = [s if isinstance(s, dict) else {"uid": s} for s in sel]
    key = {}
    cols = 4
    for sheet in range(0, len(items), per):
        chunk = items[sheet : sheet + per]
        rows = (len(chunk) + cols - 1) // cols
        img = Image.new("RGB", (cols * TILE_W, rows * (TILE_H + CAP)), "white")
        draw = ImageDraw.Draw(img)
        for i, it in enumerate(chunk):
            n = sheet + i + 1
            c = cands.get(it["uid"])
            key[n] = it["uid"]
            x, y = (i % cols) * TILE_W, (i // cols) * (TILE_H + CAP)
            if c and c.get("crop"):
                p = DATA / "raw" / c["crop"]
                if p.exists():
                    im = Image.open(p).convert("RGB")
                    im.thumbnail((TILE_W - 8, TILE_H - 8))
                    img.paste(im, (x + 4, y + 4))
            lab = labels.get(it["uid"], {})
            d = (c or {}).get("desc", {})
            head = f"#{n} T:{lab.get('v', '?')}"
            if "p" in it:
                head += f" p={it['p']:.2f}"
            draw.rectangle([x, y + TILE_H, x + TILE_W, y + TILE_H + CAP], fill="#f1f1f1")
            draw.text((x + 4, y + TILE_H + 2), head, fill="#b00" if lab.get("v") == "ad" else "#060", font=big)
            sub = f"{d.get('kind', '?')} {d.get('w', '?')}x{d.get('h', '?')} {(c or {}).get('site', '')}"
            draw.text((x + 4, y + TILE_H + 22), sub[:60], fill="#333", font=font)
            txt = (d.get("label") or {}).get("text") or d.get("text") or ((d.get("frame") or {}).get("host")) or ""
            draw.text((x + 4, y + TILE_H + 37), str(txt)[:58], fill="#555", font=font)
            draw.rectangle([x, y, x + TILE_W - 1, y + TILE_H + CAP - 1], outline="#999")
        img.save(out / f"sheet_{sheet // per + 1:02d}.jpg", quality=82)
    (out / "key.json").write_text(json.dumps(key, indent=0))
    print(f"{len(items)} tiles → {out}")


if __name__ == "__main__":
    main()
