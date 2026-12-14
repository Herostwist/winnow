// Serves one fixture folder with drawn pictures at /img.  node scripts/debug/pageserver.mjs <folder> <port>
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const [dir, port] = process.argv.slice(2);
http.createServer((q, r) => { const u = new URL(q.url, 'http://x'); const f = path.join(dir, path.basename(u.pathname));
  if (u.pathname === '/img') { r.writeHead(200, { 'content-type': 'image/svg+xml' }); return r.end('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="150"><rect width="100%" height="100%" fill="#9ab"/></svg>'); }
  const ok = f.endsWith('.html') && fs.existsSync(f); r.writeHead(ok ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' }); r.end(ok ? fs.readFileSync(f) : ''); }).listen(+port, '127.0.0.1');
