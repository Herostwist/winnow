"""One shared training protocol. Fixed epochs, seed, sequence length and batch order."""

import argparse
import random
import shutil
import time

import numpy as np
import torch
from common import CACHE, CLASSES, DATA, read_rows, save_scores, write_json
from fetch import base as distilbert
from tokenizers import Tokenizer
from torch import nn
from transformers import AutoModel


class Classifier(nn.Module):
    def __init__(self, encoder):
        super().__init__()
        self.encoder = encoder
        self.head = nn.Linear(encoder.config.hidden_size, len(CLASSES))

    def forward(self, input_ids, attention_mask):
        hidden = self.encoder(
            input_ids=input_ids, attention_mask=attention_mask
        ).last_hidden_state
        mask = attention_mask.unsqueeze(-1).to(hidden.dtype)
        return self.head((hidden * mask).sum(1) / mask.sum(1).clamp(min=1.0))


def main(name, device):
    torch.set_num_threads(3)
    random.seed(7)
    torch.manual_seed(7)
    np.random.seed(7)
    rows = read_rows()
    train = [r for r in rows if r["group"] == "train"]
    evaluation = [r for r in rows if r["group"] != "train"]
    base = distilbert if name == "distilbert" else CACHE / "pruned"
    out = CACHE / name
    out.mkdir(parents=True, exist_ok=True)
    enc = AutoModel.from_pretrained(
        str(base), local_files_only=True, attn_implementation="eager"
    )
    if name == "e5":
        enc.encoder.layer = enc.encoder.layer[:4]
        enc.config.num_hidden_layers = 4
    model = Classifier(enc)
    tok = Tokenizer.from_file(str(base / "tokenizer.json"))
    tok.enable_truncation(max_length=128)
    pad = enc.config.pad_token_id
    tok.enable_padding(
        length=128, pad_id=pad, pad_token="[PAD]" if name == "distilbert" else "<pad>"
    )

    def encode(batch):
        words = tok.encode_batch([r["text"] for r in batch])
        return (
            torch.tensor([w.ids for w in words]),
            torch.tensor([w.attention_mask for w in words]),
        )

    ids, mask = encode(train)
    labels = torch.tensor([CLASSES.index(r["cls"]) for r in train])
    loss_fn = nn.CrossEntropyLoss(
        weight=(len(train) / torch.bincount(labels).float()).sqrt().to(device)
    )
    model.to(device)
    opt = torch.optim.AdamW(model.parameters(), lr=3e-5, weight_decay=0.01)
    epochs, batch = 3, 24
    steps = epochs * ((len(train) + batch - 1) // batch)
    sched = torch.optim.lr_scheduler.LambdaLR(
        opt, lambda s: min(1.0, (s + 1) / (0.1 * steps)) * max(0.0, 1 - s / steps)
    )
    checkpoint = out / "trained.pt"
    if not checkpoint.exists():
        for ep in range(epochs):
            model.train()
            indices = list(range(len(train)))
            random.Random(7 + ep).shuffle(indices)
            start = time.monotonic()
            for i in range(0, len(indices), batch):
                b = indices[i : i + batch]
                opt.zero_grad(set_to_none=True)
                loss = loss_fn(
                    model(ids[b].to(device), mask[b].to(device)), labels[b].to(device)
                )
                loss.backward()
                nn.utils.clip_grad_norm_(
                    model.parameters(), 1.0, error_if_nonfinite=True
                )
                opt.step()
                sched.step()
                if i % 1200 == 0:
                    print(name, ep, i, float(loss.detach().cpu()), flush=True)
            print(
                name,
                "epoch",
                ep + 1,
                "seconds",
                round(time.monotonic() - start),
                flush=True,
            )
        model.cpu()
        torch.save(model.state_dict(), out / "trained.tmp")
        (out / "trained.tmp").replace(checkpoint)
    else:
        model.cpu().load_state_dict(
            torch.load(checkpoint, map_location="cpu", weights_only=True)
        )
    model.eval()
    x, m = encode(evaluation)
    model.to(device)
    with torch.no_grad():
        p = torch.cat(
            [
                model(a.to(device), b.to(device)).softmax(-1).cpu()
                for a, b in zip(x.split(32), m.split(32))
            ]
        )
    model.cpu()
    save_scores(name + "-float", evaluation, p.numpy())
    for f in ("tokenizer.json", "tokenizer_config.json"):
        shutil.copy(base / f, out / f)
    fp = out / "float.onnx"
    sample = (x[:2, :32].contiguous(), m[:2, :32].contiguous())
    torch.onnx.export(
        model,
        sample,
        str(fp),
        input_names=["input_ids", "attention_mask"],
        output_names=["logits"],
        dynamic_axes={
            "input_ids": {0: "n", 1: "t"},
            "attention_mask": {0: "n", 1: "t"},
            "logits": {0: "n"},
        },
        opset_version=17,
        dynamo=False,
    )
    import onnxruntime as ort
    from onnxruntime.quantization import QuantType, quantize_dynamic

    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 3
    opts.inter_op_num_threads = 1
    for variant, q in [("int8", QuantType.QInt8), ("uint8", QuantType.QUInt8)]:
        path = out / (variant + ".onnx")
        quantize_dynamic(
            str(fp), str(path), op_types_to_quantize=["MatMul", "Gather"], weight_type=q
        )
        session = ort.InferenceSession(
            str(path), sess_options=opts, providers=["CPUExecutionProvider"]
        )

        def score(a, b, session=session):
            return session.run(
                None, {"input_ids": a.numpy(), "attention_mask": b.numpy()}
            )[0]

        # Score units individually without padding to match single-item browser use.
        start = time.monotonic()
        logits = []
        for a, b in zip(x, m):
            length = int(b.sum())
            logits.append(score(a[None, :length], b[None, :length])[0])
        seconds = time.monotonic() - start
        probs = torch.tensor(np.array(logits)).softmax(-1)
        tag = name + "-" + variant
        save_scores(tag, evaluation, probs.numpy())
        write_json(
            DATA / (tag + ".meta.json"),
            {
                "bytes": path.stat().st_size,
                "cpu_ms_per_unit": 1000 * seconds / len(evaluation),
                "max_delta_ad": float((p[:, -1] - probs[:, -1]).abs().max()),
            },
        )
        print(tag, "scored", len(logits), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("name", choices=["distilbert", "e5"])
    parser.add_argument(
        "--device", default="mps" if torch.backends.mps.is_available() else "cpu"
    )
    args = parser.parse_args()
    main(args.name, args.device)
