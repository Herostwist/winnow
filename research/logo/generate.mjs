// FE1 polish, round 2+: both pieces are true segments of one circle.
// Gold slides along the cut (up-right) + a small push across it + a small spin.
// Corners are rounded by shrinking the geometry by `round` and stroking it back out with round joins.
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = dirname(fileURLToPath(import.meta.url));
const ROUND = process.argv[2];
const DIR = join(OUT, ROUND);
mkdirSync(DIR, { recursive: true });
const P = JSON.parse(readFileSync(join(OUT, `${ROUND}.json`), 'utf8'));

const f = (v) => +v.toFixed(2);
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const mul = (a, k) => [a[0] * k, a[1] * k];

function shapes(p) {
  const { r } = p;
  const a = (p.normalDeg * Math.PI) / 180;
  const n = [Math.cos(a), Math.sin(a)]; // across the cut, pointing to the gold side
  const t = [-n[1], n[0]];              // along the cut, pointing down-left
  const rad = p.round || 0;
  const rr = r - rad;
  const chord = (s) => { const h = Math.sqrt(rr * rr - s * s); return [add(mul(n, s), mul(t, -h)), add(mul(n, s), mul(t, h))]; };
  const seg = (q) => r * r * Math.acos(Math.max(-1, Math.min(1, q / r))) - q * Math.sqrt(Math.max(0, r * r - q * q));
  let cut = p.cut ?? 0;
  if (p.ratio) { let lo = -r / 2, hi = r / 2;
    for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; const ratio = seg(-(m - p.gap / 2)) / seg(m + p.gap / 2); if (ratio > p.ratio) hi = m; else lo = m; }
    cut = (lo + hi) / 2; }
  const s1 = cut - p.gap / 2 - rad, s2 = cut + p.gap / 2 + rad;
  const [A, B] = chord(s1), [C, D] = chord(s2);
  const ang = (q) => Math.atan2(q[1], q[0]);
  const arcPts = (from, to, dir) => { // dir -1: counter-clockwise on screen
    let a0 = ang(from), a1 = ang(to); const out = [];
    let span = dir < 0 ? (a0 - a1 + 4 * Math.PI) % (2 * Math.PI) : (a1 - a0 + 4 * Math.PI) % (2 * Math.PI);
    for (let i = 0; i <= 90; i++) { const q = a0 + dir * span * i / 90; out.push([rr * Math.cos(q), rr * Math.sin(q)]); }
    return out;
  };
  const creamPoly = arcPts(A, B, -1);
  const goldPoly0 = arcPts(C, D, 1);
  const centroid = (poly) => { let A2 = 0, cx = 0, cy = 0;
    for (let i = 0; i < poly.length; i++) { const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % poly.length]; const c = x0 * y1 - x1 * y0; A2 += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c; }
    return { area: Math.abs(A2 / 2), c: [cx / (3 * A2), cy / (3 * A2)] }; };
  const g0 = centroid(goldPoly0);
  const move = add(mul(t, -p.slide), mul(n, p.push));
  const sp = (p.spin * Math.PI) / 180;
  const xf = (q) => { const d = [q[0] - g0.c[0], q[1] - g0.c[1]];
    return [g0.c[0] + d[0] * Math.cos(sp) - d[1] * Math.sin(sp) + move[0], g0.c[1] + d[0] * Math.sin(sp) + d[1] * Math.cos(sp) + move[1]]; };
  const goldPoly = goldPoly0.map(xf);
  const cc = centroid(creamPoly), gc = centroid(goldPoly);
  const tot = cc.area + gc.area;
  const mass = [(cc.c[0] * cc.area + gc.c[0] * gc.area) / tot, (cc.c[1] * cc.area + gc.c[1] * gc.area) / tot];
  const raw = [...creamPoly, ...goldPoly];
  const bx = (Math.min(...raw.map((q) => q[0])) + Math.max(...raw.map((q) => q[0]))) / 2;
  const by = (Math.min(...raw.map((q) => q[1])) + Math.max(...raw.map((q) => q[1]))) / 2;
  const cx0 = p.center === 'mass' ? mass[0] : bx, cy0 = p.center === 'mass' ? mass[1] : by;
  const shift = [64 - cx0 + (p.nudge?.[0] || 0), 64 - cy0 + (p.nudge?.[1] || 0)];
  const all = raw.map((q) => add(q, shift));
  const bbox = [Math.min(...all.map((q) => q[0])), Math.min(...all.map((q) => q[1])), Math.max(...all.map((q) => q[0])), Math.max(...all.map((q) => q[1]))];
  return {
    cream: `M${f(A[0])} ${f(A[1])} A${f(rr)} ${f(rr)} 0 ${s1 > 0 ? 1 : 0} 0 ${f(B[0])} ${f(B[1])} Z`,
    gold: `M${f(C[0])} ${f(C[1])} A${f(rr)} ${f(rr)} 0 ${s2 < 0 ? 1 : 0} 1 ${f(D[0])} ${f(D[1])} Z`,
    goldXf: `translate(${f(move[0])} ${f(move[1])}) rotate(${p.spin} ${f(g0.c[0])} ${f(g0.c[1])})`,
    shift, rad, bbox: bbox.map(f), goldDepth: f(r - (cut + p.gap / 2)), cut: f(cut),
  };
}

function icon(p, col) {
  const g = shapes(p);
  const st = (c) => g.rad ? ` stroke="${c}" stroke-width="${2 * g.rad}" stroke-linejoin="round"` : '';
  const ti = p.tile;
  return { meta: g, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">` +
    `<rect x="${ti.inset}" y="${ti.inset}" width="${128 - 2 * ti.inset}" height="${128 - 2 * ti.inset}" rx="${ti.rx}" fill="${col.tile}"/>` +
    `<g transform="translate(${f(g.shift[0])} ${f(g.shift[1])})">` +
    `<path d="${g.cream}" fill="${col.kept}"${st(col.kept)}/>` +
    `<path d="${g.gold}" transform="${g.goldXf}" fill="${col.chaff}"${st(col.chaff)}/>` +
    `</g></svg>` };
}

const out = {
  'fe1.svg': icon(P.master, P.colors),
  'fe1-16.svg': icon(P.small, P.colors),
  'fe1-off.svg': icon(P.offMaster, P.off),
  'fe1-off-16.svg': icon(P.offSmall, P.off),
};
for (const [k, v] of Object.entries(out)) { writeFileSync(join(DIR, k), v.svg + '\n'); console.log(k, 'bbox', v.meta.bbox.join(','), 'goldDepth', v.meta.goldDepth); }

const svgOf = (k) => out[k].svg;
const ic = (m, px) => `<span class="ic" style="width:${px}px;height:${px}px">${m}</span>`;
const strip = (bg) => `<div class="strip" style="background:${bg}">` +
  `${ic(svgOf('fe1.svg'), 48)}${ic(svgOf('fe1.svg'), 32)}${ic(svgOf('fe1-16.svg'), 16)}<span class="sep"></span>` +
  `${ic(svgOf('fe1-off.svg'), 32)}${ic(svgOf('fe1-off-16.svg'), 16)}</div>`;
writeFileSync(join(DIR, 'gallery.html'), `<!doctype html><html><head><meta charset="utf-8"><style>
.wrap{display:flex;gap:16px;align-items:flex-start;font-family:var(--font-sans,system-ui);flex-wrap:wrap}
.col{display:flex;flex-direction:column;gap:8px;flex:1;min-width:260px}
h4{margin:0;font-size:14px;color:var(--foreground,#111)} p{margin:0;font-size:12.5px;color:var(--muted-foreground,#555);line-height:1.45}
.strip{display:flex;align-items:center;gap:14px;padding:8px 12px;border-radius:8px}
.sep{width:1px;align-self:stretch;background:#8884}
.ic{display:inline-block;flex:none}.ic svg{width:100%;height:100%;display:block}
</style></head><body><div class="wrap">${ic(svgOf('fe1.svg'), 128)}<div class="col"><h4>FE1 · ${ROUND}</h4><p>${P.note}</p>${strip('#f1f1f1')}${strip('#2b2b2b')}${strip('#dfe3e8')}</div></div></body></html>`);
