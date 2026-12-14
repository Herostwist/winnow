// Renderer main-thread busy time in a perf trace: node scripts/tracetime.mjs <dir>/<page>.json
// (write traces with: node scripts/perf.mjs --pages feed5k --trace <dir>).
import fs from 'node:fs';
const ev = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const list = ev.traceEvents ?? ev;
const names = new Map();
for (const e of list) if (e.name === 'thread_name') names.set(`${e.pid}:${e.tid}`, e.args.name);
const per = new Map();
for (const e of list) {
  if (e.ph !== 'X' || e.name !== 'RunTask') continue;
  const k = `${e.pid}:${e.tid}`;
  if (names.get(k) !== 'CrRendererMain') continue;
  per.set(k, (per.get(k) ?? 0) + e.dur / 1000);
}
for (const [k, v] of per) console.log(k, Math.round(v), 'ms');
