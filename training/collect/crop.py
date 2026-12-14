"""Cut region crops out of the crawl's viewport screenshots.

training/data/raw/<site>/p<k>.json regions carry `shot: {file, rect}` (crawl.mjs); this writes
training/data/raw/<site>/crops/p<k>_<i>.jpg and sets `crop` on each region. Older crawl pages
that already have per-region crops are left alone.
usage: uv run --no-project --with pillow python -I training/collect/crop.py
"""
import json, os, sys
from PIL import Image

RAW = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'raw')
n = 0
for site in sorted(os.listdir(RAW)):
    d = os.path.join(RAW, site)
    if not os.path.isdir(d):
        continue
    os.makedirs(os.path.join(d, 'crops'), exist_ok=True)
    for f in sorted(os.listdir(d)):
        if not (f.startswith('p') and f.endswith('.json')):
            continue
        p = json.load(open(os.path.join(d, f)))
        changed = False
        cache = {}
        for r in p['regions']:
            s = r.get('shot')
            if not s or r.get('crop'):
                continue
            path = os.path.join(d, s['file'])
            if not os.path.exists(path):
                continue
            img = cache.get(path) or Image.open(path)
            cache[path] = img
            x, y, w, h = (s['rect'][k] for k in ('x', 'y', 'w', 'h'))
            box = (int(x), int(y), int(min(img.width, x + w)), int(min(img.height, y + h)))
            if box[2] - box[0] < 8 or box[3] - box[1] < 8:
                continue
            out = f"crops/p{p['page']}_{r['i']}.jpg"
            img.crop(box).convert('RGB').save(os.path.join(d, out), quality=70)
            r['crop'] = out
            changed = True
            n += 1
        if changed:
            json.dump(p, open(os.path.join(d, f), 'w'))
print('crops written', n)
