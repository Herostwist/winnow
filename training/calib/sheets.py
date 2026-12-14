"""Contact sheets for labelling the calibration set by eye: 6 crops per sheet with their ids.
usage: uv run --with pillow python training/calib/sheets.py <out dir> [group,...]"""
import json, os, sys
from PIL import Image, ImageDraw
REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
out_dir = sys.argv[1]; groups = sys.argv[2].split(',') if len(sys.argv) > 2 else None
os.makedirs(out_dir, exist_ok=True)
rows = [json.loads(l) for l in open(os.path.join(REPO, 'audit', 'calib', 'items.jsonl'))]
rows = [r for r in rows if not groups or r['group'] in groups]
TW, TH, HD = 600, 400, 22
for s in range(0, len(rows), 6):
    sheet = Image.new('RGB', (TW * 2, (TH + HD) * 3), 'white')
    d = ImageDraw.Draw(sheet)
    for j, r in enumerate(rows[s:s + 6]):
        x, y = (j % 2) * TW, (j // 2) * (TH + HD)
        d.rectangle([x, y, x + TW - 1, y + HD - 1], fill=(30, 30, 30))
        d.text((x + 4, y + 5), f"{r['cid']} {r['host'][:28]} {r['w']}x{r['h']} [{r.get('label') or ''}] {r.get('action') or ''}", fill='yellow')
        try:
            im = Image.open(os.path.join(REPO, r['crop'])).convert('RGB')
            im.thumbnail((TW - 8, TH - 8))
            sheet.paste(im, (x + 4, y + HD + 4))
        except Exception as e:
            d.text((x + 10, y + HD + 10), f"no crop: {e}", fill='red')
        d.rectangle([x, y, x + TW - 1, y + TH + HD - 1], outline=(200, 0, 0))
    sheet.save(os.path.join(out_dir, f"sheet{s // 6:02d}.jpg"), quality=80)
print(len(rows), 'rows', (len(rows) + 5) // 6, 'sheets')
