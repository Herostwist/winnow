"""Round 7: the reader model — a small multilingual encoder fine-tuned to tell an advert from
the site's own content, from the text src/shared/readerInput.ts builds for a unit.

Base: intfloat/multilingual-e5-small (MIT; BERT, 12 layers, hidden 384, XLM-R Unigram
vocabulary of 250k pieces; 118M parameters, 96M of them the embedding table). Steps:

  prune   keep the vocabulary pieces the corpora use, plus every single-character piece (so
          unseen text still tokenises without <unk> wherever the full vocabulary would), and
          write a pruned tokenizer.json and embedding table (about 30k pieces).
  train   mean-pooled encoder + linear head (2 classes), class-weighted cross-entropy, AdamW,
          linear warm-up/decay, early stopping on the tune split's log loss, fixed seeds.
  export  ONNX (opset 17; inputs input_ids, attention_mask; output logits [n, 2]), then
          dynamic int8 quantisation of MatMul and Gather weights (ONNX Runtime).
  dummy   the same architecture, randomly initialised, on the pruned vocabulary: for the
          extension's parity test and for size and speed measurements before any training.
  parity  Python logits for given texts (the extension must match them).

usage (from training/reader/env):
  uv run python ../train_reader.py prune  --base ../../../.cache/hf/multilingual-e5-small --rows ROWS.jsonl --out DIR
  uv run python ../train_reader.py train  --base DIR --rows ROWS.jsonl --out RUN [--epochs 4]
  uv run python ../train_reader.py export --model RUN --out ONNXDIR
  uv run python ../train_reader.py dummy  --base DIR --out RUN
  uv run python ../train_reader.py parity --onnx ONNXDIR --texts TEXTS.json --out OUT.json
Rows: {"text", "y", "split"} (training/reader/make_rows.mjs); split 'seen' trains, 'tune' stops.
"""
import argparse, json, os, random, shutil, time
import numpy as np
import torch
from torch import nn

MAX_TOKENS = 128  # src/shared/readerInput.ts READER_MAX_TOKENS
SEED = 7


def seed_all(s=SEED):
    random.seed(s); np.random.seed(s); torch.manual_seed(s)
    torch.use_deterministic_algorithms(True, warn_only=True)


def read_rows(path):
    return [json.loads(l) for l in open(path) if l.strip()]


# ------------------------------------------------------------------ prune

def prune(a):
    from tokenizers import Tokenizer
    from safetensors.torch import load_file, save_file
    tok = Tokenizer.from_file(os.path.join(a.base, 'tokenizer.json'))
    tj = json.load(open(os.path.join(a.base, 'tokenizer.json')))
    vocab = tj['model']['vocab']
    used = set()
    texts = [r['text'] for r in read_rows(a.rows)]
    for i in range(0, len(texts), 512):
        for e in tok.encode_batch(texts[i:i + 512]): used.update(e.ids)
    specials = {t['id'] for t in tj['added_tokens']}
    single = {i for i, (p, _) in enumerate(vocab) if len(p.lstrip('▁')) <= 1}
    keep = sorted(used | specials | single | {0, 1, 2, 3})
    remap = {old: new for new, old in enumerate(keep)}
    tj['model']['vocab'] = [vocab[i] for i in keep if i < len(vocab)]
    # <mask> (250001) sits past the Unigram vocabulary: it becomes the last id.
    for t in tj['added_tokens']: t['id'] = remap[t['id']]
    tj['model']['unk_id'] = remap[tj['model']['unk_id']]
    pp = tj.get('post_processor') or {}
    for v in (pp.get('special_tokens') or {}).values(): v['ids'] = [remap[i] for i in v['ids']]
    os.makedirs(a.out, exist_ok=True)
    json.dump(tj, open(os.path.join(a.out, 'tokenizer.json'), 'w'), ensure_ascii=False)
    for f in ('tokenizer_config.json', 'special_tokens_map.json'): shutil.copy(os.path.join(a.base, f), a.out)
    cfg = json.load(open(os.path.join(a.base, 'config.json')))
    w = load_file(os.path.join(a.base, 'model.safetensors'))
    k = [n for n in w if n.endswith('word_embeddings.weight')][0]
    w[k] = w[k][torch.tensor(keep)].clone()
    cfg['vocab_size'] = len(keep)
    cfg['pad_token_id'] = remap[1]
    json.dump(cfg, open(os.path.join(a.out, 'config.json'), 'w'), indent=2)
    save_file({n: t.contiguous() for n, t in w.items()}, os.path.join(a.out, 'model.safetensors'))
    # Check: the pruned tokenizer splits the corpus texts exactly as the full one (mapped ids).
    tok2 = Tokenizer.from_file(os.path.join(a.out, 'tokenizer.json'))
    bad = 0
    for t in texts[:2000]:
        if [remap[i] for i in tok.encode(t).ids] != tok2.encode(t).ids: bad += 1
    print(json.dumps({'kept': len(keep), 'used': len(used), 'single': len(single), 'mismatch_of_2000': bad}))


# ------------------------------------------------------------------ model

class Reader(nn.Module):
    """Encoder, mean pooling over real tokens, a linear head: logits [n, 2]."""
    def __init__(self, encoder):
        super().__init__()
        self.encoder = encoder
        self.head = nn.Linear(encoder.config.hidden_size, 2)

    def forward(self, input_ids, attention_mask):
        h = self.encoder(input_ids=input_ids, attention_mask=attention_mask).last_hidden_state
        m = attention_mask.unsqueeze(-1).to(h.dtype)
        pooled = (h * m).sum(1) / m.sum(1).clamp(min=1.0)
        return self.head(pooled)


def load_reader(path, random_init=False, layers=0):
    from transformers import AutoConfig, AutoModel
    cfg = AutoConfig.from_pretrained(path)
    enc = AutoModel.from_config(cfg) if random_init else AutoModel.from_pretrained(path)
    if layers and layers < cfg.num_hidden_layers:
        # Keep the first N layers (the dummy's timing on 12 layers was far over budget).
        enc.encoder.layer = enc.encoder.layer[:layers]
        enc.config.num_hidden_layers = layers
    m = Reader(enc)
    head = os.path.join(path, 'head.pt')
    if os.path.exists(head) and not random_init: m.head.load_state_dict(torch.load(head))
    return m


def save_reader(m, base, out):
    os.makedirs(out, exist_ok=True)
    m.encoder.save_pretrained(out)
    torch.save(m.head.state_dict(), os.path.join(out, 'head.pt'))
    for f in ('tokenizer.json', 'tokenizer_config.json', 'special_tokens_map.json'):
        if os.path.exists(os.path.join(base, f)): shutil.copy(os.path.join(base, f), out)


def encode(tok, texts):
    tok.enable_truncation(MAX_TOKENS)
    tok.enable_padding(pad_id=1, pad_token='<pad>')  # id 1 stays <pad> after pruning
    enc = tok.encode_batch(texts)
    return torch.tensor([e.ids for e in enc]), torch.tensor([e.attention_mask for e in enc])


# ------------------------------------------------------------------ train

def train(a):
    from tokenizers import Tokenizer
    from sklearn.metrics import roc_auc_score
    seed_all()
    torch.set_num_threads(a.threads)
    rows = [r for r in read_rows(a.rows) if r.get('y') in (0, 1)]
    tr = [r for r in rows if r['split'] == 'seen']
    tu = [r for r in rows if r['split'] == 'tune']
    # Round 8: stop on the cases the reader decides when tune has enough of them.
    tf = [r for r in tu if r.get('focus')]
    if len(tf) >= 50 and len({r['y'] for r in tf}) == 2: tu = tf
    assert tr and tu, 'need seen (train) and tune rows'
    tok = Tokenizer.from_file(os.path.join(a.base, 'tokenizer.json'))
    dev = torch.device(a.device)
    m = load_reader(a.base, layers=a.layers).to(dev)
    pos = sum(r['y'] for r in tr)
    wts = torch.tensor([len(tr) / (2 * (len(tr) - pos)), len(tr) / (2 * pos)], dtype=torch.float32, device=dev)
    lossf = nn.CrossEntropyLoss(weight=wts, reduction='none')
    # Round 8: the cases the reader decides (rows with 'focus', policy L5) weigh more.
    fw = lambda b: torch.tensor([a.focus_weight if r.get('focus') else 1.0 for r in b], device=dev)
    opt = torch.optim.AdamW(m.parameters(), lr=a.lr, weight_decay=0.01)
    steps = a.epochs * ((len(tr) + a.batch - 1) // a.batch)
    sched = torch.optim.lr_scheduler.LambdaLR(opt, lambda s: min(1.0, (s + 1) / max(1, steps // 10)) * max(0.0, (steps - s) / steps))

    def evaluate():
        m.eval(); ps = []
        with torch.no_grad():
            for i in range(0, len(tu), 64):
                ids, mask = encode(tok, [r['text'] for r in tu[i:i + 64]])
                ps.extend(torch.softmax(m(ids.to(dev), mask.to(dev)), -1)[:, 1].tolist())
        y = np.array([r['y'] for r in tu]); p = np.clip(np.array(ps), 1e-6, 1 - 1e-6)
        return float(-np.mean(y * np.log(p) + (1 - y) * np.log(1 - p))), float(roc_auc_score(y, p))

    best, bad, log = 1e9, 0, []
    for ep in range(a.epochs):
        m.train(); random.Random(SEED + ep).shuffle(tr)
        t0 = time.time()
        for i in range(0, len(tr), a.batch):
            b = tr[i:i + a.batch]
            ids, mask = encode(tok, [r['text'] for r in b])
            lw = fw(b)
            loss = (lossf(m(ids.to(dev), mask.to(dev)), torch.tensor([r['y'] for r in b], device=dev)) * lw).sum() / lw.sum()
            opt.zero_grad(); loss.backward(); nn.utils.clip_grad_norm_(m.parameters(), 1.0); opt.step(); sched.step()
        ll, auc = evaluate()
        log.append({'epoch': ep, 'tune_logloss': ll, 'tune_auc': auc, 'sec': round(time.time() - t0)})
        print(json.dumps(log[-1]), flush=True)
        if a.keep: m.cpu(); save_reader(m, a.base, f'{a.out}-e{ep}'); m.to(dev)
        if ll < best - 1e-4: best, bad = ll, 0; m.cpu(); save_reader(m, a.base, a.out); m.to(dev)
        else:
            bad += 1
            if bad >= a.patience: break
    json.dump({'train': len(tr), 'trainPos': pos, 'tune': len(tu), 'log': log}, open(os.path.join(a.out, 'train-log.json'), 'w'), indent=1)


# ------------------------------------------------------------------ export

def export(a, model=None, base=None):
    from onnxruntime.quantization import quantize_dynamic, QuantType
    m = model or load_reader(a.model)
    m.eval()
    os.makedirs(a.out, exist_ok=True)
    fp32 = os.path.join(a.out, 'reader-fp32.onnx')
    ids = torch.ones((2, 16), dtype=torch.long); mask = torch.ones((2, 16), dtype=torch.long)
    torch.onnx.export(m, (ids, mask), fp32, input_names=['input_ids', 'attention_mask'], output_names=['logits'],
                      dynamic_axes={'input_ids': {0: 'n', 1: 't'}, 'attention_mask': {0: 'n', 1: 't'}, 'logits': {0: 'n'}},
                      opset_version=17, dynamo=False)
    out = os.path.join(a.out, 'reader.onnx')
    quantize_dynamic(fp32, out, op_types_to_quantize=['MatMul', 'Gather'], weight_type=QuantType.QInt8)
    src = base or a.model
    for f in ('tokenizer.json', 'tokenizer_config.json'): shutil.copy(os.path.join(src, f), a.out)
    os.remove(fp32)
    print(json.dumps({'onnx_mb': round(os.path.getsize(out) / 1e6, 2), 'tokenizer_mb': round(os.path.getsize(os.path.join(a.out, 'tokenizer.json')) / 1e6, 2)}))


def dummy(a):
    seed_all()
    m = load_reader(a.base, random_init=True, layers=a.layers)
    save_reader(m, a.base, a.out)
    print(json.dumps({'params_m': round(sum(p.numel() for p in m.parameters()) / 1e6, 1)}))


def parity(a):
    """Logits from ONNX Runtime (Python) for the texts, through the same tokenizer files."""
    import onnxruntime as ort
    from tokenizers import Tokenizer
    tok = Tokenizer.from_file(os.path.join(a.onnx, 'tokenizer.json'))
    s = ort.InferenceSession(os.path.join(a.onnx, 'reader.onnx'))
    texts = json.load(open(a.texts))
    out = []
    for t in texts:  # one at a time: no padding, as the extension's single-unit case
        ids, mask = encode(tok, [t])
        lg = s.run(['logits'], {'input_ids': ids.numpy(), 'attention_mask': mask.numpy()})[0][0]
        out.append({'ids': ids[0].tolist(), 'logits': [float(x) for x in lg]})
    json.dump(out, open(a.out, 'w'))
    print(f'{len(out)} texts')


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('cmd', choices=['prune', 'train', 'export', 'dummy', 'parity'])
    ap.add_argument('--base'); ap.add_argument('--rows'); ap.add_argument('--out'); ap.add_argument('--model')
    ap.add_argument('--onnx'); ap.add_argument('--texts')
    ap.add_argument('--epochs', type=int, default=4); ap.add_argument('--batch', type=int, default=32)
    ap.add_argument('--lr', type=float, default=5e-5); ap.add_argument('--patience', type=int, default=1)
    ap.add_argument('--threads', type=int, default=8)
    ap.add_argument('--device', default='cpu', help='cpu or mps')
    ap.add_argument('--keep', action='store_true', help='also keep the model of every epoch (<out>-e<N>)')
    ap.add_argument('--focus-weight', type=float, default=1.0, help='loss weight of rows the reader decides (focus band/veto)')
    ap.add_argument('--layers', type=int, default=0, help='keep only the first N encoder layers (0 = all)')
    a = ap.parse_args()
    {'prune': prune, 'train': train, 'export': export, 'dummy': dummy, 'parity': parity}[a.cmd](a)
