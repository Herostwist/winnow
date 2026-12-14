"""Round 8: the reader against the gate alone, at equal wrong hides (evaluation only).

  uv run python ../eval_reader.py score --onnx DIR --rows training/data/reader-eval/<set>.jsonl
      adds "reader": p to every row (DIR holds reader.onnx and tokenizer.json), in place.
  uv run python ../eval_reader.py compare --pick tune.jsonl[,advtrain.jsonl] --check val.jsonl,adfree-test.jsonl
      --pick sets choose the reader's thresholds (the largest recall with zero wrong hides on them);
      --check sets are only measured with those thresholds, never used to choose anything.

Policies (one unit = one row with gate score g, label drop reason d, judged y):
  gate alone      hide when the label survived (d is null) — what r7w does.
  + reader band   also hide when d == 'gate' (0.5 <= g < cut) and reader >= t_band.
  + reader veto   also hide when d is a veto in NARROWABLE and reader >= t_veto.
A unit already hidden by another rule (r7w hid it without its label) counts as hidden in all three.
"""
import argparse, json, os
import numpy as np

# Vetoes the reader may overrule (design, section 9): the ones whose job is reading the words.
# Structural vetoes (player interface, heading, the site's own stories) stay absolute.
import re as _re
_POL = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'src', 'shared', 'policy.ts'), encoding='utf8').read()
NARROWABLE = tuple(_re.findall(r"'([^']+)'", _POL[_POL.index('export const READER_NARROWABLE'):].split(';')[0]))  # the policy's own list
BAND_FLOOR = float(_re.search(r'READER_BAND_FLOOR = ([0-9.]+)', _POL).group(1))

VETO_FLOOR = float(_re.search(r'READER_VETO_FLOOR = ([0-9.]+)', _POL).group(1))


def read(p):
    return [json.loads(l) for l in open(p) if l.strip()]


def score(a):
    import onnxruntime as ort
    from tokenizers import Tokenizer
    rows = read(a.rows)
    tok = Tokenizer.from_file(os.path.join(a.onnx, 'tokenizer.json'))
    tok.enable_truncation(128)
    tok.enable_padding(pad_id=1, pad_token='<pad>')
    s = ort.InferenceSession(os.path.join(a.onnx, 'reader.onnx'), providers=['CPUExecutionProvider'])
    for i in range(0, len(rows), 64):
        enc = tok.encode_batch([r['text'] for r in rows[i:i + 64]])
        ids = np.array([e.ids for e in enc], dtype=np.int64)
        mask = np.array([e.attention_mask for e in enc], dtype=np.int64)
        lg = s.run(['logits'], {'input_ids': ids, 'attention_mask': mask})[0]
        p = np.exp(lg - lg.max(1, keepdims=True)); p = p[:, 1] / p.sum(1)
        for r, v in zip(rows[i:i + 64], p.tolist()): r['reader'] = v
    with open(a.rows, 'w') as f:
        for r in rows: f.write(json.dumps(r) + '\n')
    print(f'{a.rows}: {len(rows)} rows scored')


def band(r): return r.get('drop') == 'gate' and (r.get('gate') or 0) >= BAND_FLOOR
def veto(r): return r.get('drop') in NARROWABLE and (r.get('gate') or 0) >= VETO_FLOOR


def outcome(rows, tb, tv):
    """(adverts hidden, adverts, wrong hides, labelled not-adverts) under gate + reader."""
    hid = lambda r: r.get('hidden') or (tb is not None and band(r) and r['reader'] >= tb) or (tv is not None and veto(r) and r['reader'] >= tv)
    lab = [r for r in rows if r.get('y') in (0, 1)]
    pos = [r for r in lab if r['y'] == 1]; neg = [r for r in lab if r['y'] == 0]
    return sum(map(hid, pos)), len(pos), sum(map(hid, neg)), len(neg)


def pick(rows, which):
    """The lowest threshold with zero added wrong hides on the pick sets (None if none helps)."""
    sel = band if which == 'band' else veto
    neg = [r['reader'] for r in rows if r.get('y') == 0 and sel(r) and not r.get('hidden')]
    floor = max(neg) if neg else 0.5
    t = min(0.999, floor + 1e-6)
    pos = [r for r in rows if r.get('y') == 1 and sel(r) and not r.get('hidden') and r['reader'] >= t]
    return t if pos else None


def compare(a):
    P = [r for f in a.pick.split(',') for r in read(f)]
    tb, tv = pick(P, 'band'), pick(P, 'veto')
    out = {'thresholds': {'band': tb, 'veto': tv}, 'sets': {}}
    for f in [x for x in (a.check or '').split(',') if x] + a.pick.split(','):
        rows = read(f)
        res = {}
        for name, b, v in (('gate alone', None, None), ('+ reader band', tb, None), ('+ reader band and veto', tb, tv)):
            h, n, w, m = outcome(rows, b, v)
            res[name] = {'advertsHidden': h, 'adverts': n, 'recall': round(h / n, 4) if n else None, 'wrongHides': w, 'notAdverts': m}
        out['sets'][os.path.basename(f) + (' (pick)' if f in a.pick.split(',') else ' (check)')] = res
    print(json.dumps(out, indent=1))


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('cmd', choices=['score', 'compare'])
    ap.add_argument('--onnx'); ap.add_argument('--rows'); ap.add_argument('--pick'); ap.add_argument('--check')
    a = ap.parse_args()
    score(a) if a.cmd == 'score' else compare(a)
