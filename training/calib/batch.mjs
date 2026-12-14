// Round 7: batched cloud judges for small, high-value jobs (calibration, adjudication, the
// final unseen measurements): GPT-6 Luna through the Codex CLI (sees the screenshots) and
// Grok 4.7 through the Cursor CLI (text only: the CLI has no image attachment).
//
//   node training/calib/batch.mjs <codex|grok> <items.jsonl> <out.jsonl> [--batch 20]
// items rows: {cid, host, title, label, desc, w, h, crop}. Output rows: {cid, v, conf}.
//
// These are cloud agent CLIs. Each gets only what came from public pages (the descriptor and
// the screenshot), never a key, a local path or anything about this machine; runs in an empty
// directory under the system temp folder, Codex in its read-only sandbox, Cursor in "ask"
// (read-only) mode, with no auto-approve flag; every call has a hard timeout; answers are
// cached on disk by a hash of the input; and at most two calls run at once.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { JUDGE_SYSTEM, smallImage } from '../label/judge.mjs';
import { serializeDescriptor } from '../../src/shared/descriptor.ts';

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const [BACKEND, IN, OUT] = process.argv.slice(2);
const bi = process.argv.indexOf('--batch');
const BATCH = bi > 0 ? Number(process.argv[bi + 1]) : 20;
const CONC = Number(process.env.JUDGE_CONC ?? 2); // never above 2
// --text: no screenshots (training rows from crawls that kept none); both judges read the text.
const SHOTS = BACKEND === 'codex' && !process.argv.includes('--text');
const TIMEOUT = 15 * 60 * 1000;
const CACHE = path.join(REPO, '.cache', `judge-${BACKEND}`);
const EMPTY = path.join(os.tmpdir(), `wj-${BACKEND}-empty`);
const TMP = path.join(os.tmpdir(), `wj-${BACKEND}`);
for (const d of [CACHE, EMPTY, TMP]) fs.mkdirSync(d, { recursive: true });
if (fs.readdirSync(EMPTY).length) throw new Error('run directory is not empty');

const VALID = ['advert', 'empty', 'house', 'part', 'not', 'unsure'];
function itemText(r, n) {
  let desc;
  try {
    desc = serializeDescriptor('1', r.desc);
  } catch {
    desc = (r.desc?.text ?? '').slice(0, 300);
  }
  const label = r.label ? `The ad blocker read the word "${r.label}" in or near it.\n` : '';
  return `### Item ${n}\nPage: ${r.host} — ${r.title ?? ''}\n${label}Region (${r.w}×${r.h} px):\n${desc}`;
}

function run(cmd, args) {
  return new Promise((res, rej) => {
    const p = spawn(cmd, args, { cwd: EMPTY, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    const t = setTimeout(() => p.kill('SIGKILL'), TIMEOUT);
    p.on('close', (code) => {
      clearTimeout(t);
      code === 0 ? res(out) : rej(new Error(`${cmd} exit ${code}: ${err.slice(-300)}`));
    });
  });
}

async function callBatch(rows) {
  const texts = rows.map((r, i) => itemText(r, i + 1)).join('\n\n');
  const imgs = SHOTS ? rows.map((r) => Buffer.from(smallImage(path.join(REPO, r.crop)), 'base64')) : [];
  const ask =
    SHOTS
      ? `The ${rows.length} attached images are the screenshots of items 1 to ${rows.length}, in order.`
      : 'No screenshots are available; judge from the descriptions.';
  const prompt = `This is a pure classification task. Do not run commands, read files or use any tool; answer from the text${SHOTS ? ' and images' : ''} below.\n\n${JUDGE_SYSTEM}\n\nThere are ${rows.length} regions, judged independently. ${ask}\n\n${texts}\n\nFor each item, what would hiding that whole region remove? Reply with only a JSON array, one object per item in order: [{"n":1,"v":"advert|empty|house|part|not|unsure","c":0-100}, ...]`;
  const h = crypto.createHash('sha256').update(BACKEND).update('\0').update(prompt);
  for (const b of imgs) h.update(b);
  const hash = h.digest('hex');
  const cached = path.join(CACHE, `${hash}.json`);
  if (fs.existsSync(cached)) return JSON.parse(fs.readFileSync(cached, 'utf8'));
  const files = imgs.map((b, i) => {
    const f = path.join(TMP, `${hash.slice(0, 12)}-${String(i + 1).padStart(2, '0')}.jpg`);
    fs.writeFileSync(f, b);
    return f;
  });
  const last = path.join(TMP, `${hash.slice(0, 12)}-answer.txt`);
  try {
    for (let attempt = 0, wait = 10000; attempt < 3; attempt++, wait *= 3) {
      try {
        let txt;
        if (BACKEND === 'codex') {
          await run('codex', ['exec', '-m', 'gpt-6-luna', '-c', 'model_reasoning_effort=low', '-s', 'read-only', '--skip-git-repo-check', '--ephemeral', '-o', last, ...(files.length ? ['-i', ...files] : []), '--', prompt]);
          txt = fs.readFileSync(last, 'utf8');
        } else {
          const out = await run('cursor-agent', ['--print', '--mode', 'ask', '--trust', '--output-format', 'json', '--model', 'grok-4.7-low', prompt]);
          const o = JSON.parse(out.trim().split('\n').pop());
          txt = o.result ?? '';
        }
        const arr = JSON.parse(txt.slice(txt.indexOf('['), txt.lastIndexOf(']') + 1));
        if (arr.length !== rows.length) throw new Error(`got ${arr.length} answers for ${rows.length}`);
        const ans = arr.map((o) => {
          const v = String(o.v ?? '').toLowerCase();
          return VALID.includes(v) ? { v, conf: Math.min(100, Number(o.c ?? 80)) / 100 } : null;
        });
        fs.writeFileSync(cached, JSON.stringify(ans));
        return ans;
      } catch (e) {
        console.error(`${BACKEND} retry ${attempt}:`, String(e).slice(0, 300));
        // A usage limit, a payment or sign-in prompt: stop this judge (never sign up or pay).
        if (/usage limit|quota|insufficient|payment|billing|upgrade|subscribe|log ?in|sign ?in|not logged|unauthori[sz]ed|authenticat/i.test(String(e))) {
          console.error(`${BACKEND}: STOPPED (usage limit, payment or sign-in prompt)`);
          process.exit(3);
        }
        await new Promise((r) => setTimeout(r, wait));
      }
    }
    return null;
  } finally {
    for (const f of [...files, last]) fs.rmSync(f, { force: true });
  }
}

const done = new Set(fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l).cid) : []);
const rows = fs.readFileSync(IN, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => !done.has(r.cid));
const batches = [];
for (let i = 0; i < rows.length; i += BATCH) batches.push(rows.slice(i, i + BATCH));
const out = fs.createWriteStream(OUT, { flags: 'a' });
let nb = 0;
const t0 = Date.now();
await Promise.all(Array.from({ length: CONC }, async () => {
  while (batches.length) {
    const b = batches.shift();
    const ans = await callBatch(b);
    if (ans) b.forEach((r, i) => ans[i] && out.write(JSON.stringify({ cid: r.cid, ...ans[i] }) + '\n'));
    console.log(`batch ${++nb} ${ans ? 'ok' : 'FAILED'} (${Math.round((Date.now() - t0) / 1000)} s)`);
  }
}));
out.end();
