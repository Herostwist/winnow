/**
 * Where a link really goes. Search engines and many sites send clicks through a same-site
 * redirector that carries the destination in the query string (`/l/?uddg=https%3A…`,
 * `/ck/a?…&u=a1aHR0cHM6…`, `/url?q=https://…`). Read as-is, every such link looks like it
 * stays on the site, which hides the one thing that distinguishes a result or a paid
 * placement from the site's own navigation.
 *
 * Generic: any query value that is, or decodes (percent-encoding, or base64 with an optional
 * two-character prefix) to, an absolute http(s) URL counts. No site names.
 */
export function redirectTarget(u: URL): string | null {
  if (!u.search || u.search.length < 12) return null;
  for (const [, raw] of u.searchParams) {
    const v = raw.trim();
    if (v.length < 10) continue;
    const direct = asHttp(v);
    if (direct) return direct;
    if (/^[A-Za-z0-9+/_-]{16,}={0,2}$/.test(v)) {
      for (const cut of [0, 2]) {
        const d = asHttp(b64(v.slice(cut)));
        if (d) return d;
      }
    }
  }
  return null;
}

function asHttp(s: string | null): string | null {
  if (!s || !/^https?:\/\//i.test(s)) return null;
  try {
    const t = new URL(s);
    return t.hostname || null;
  } catch {
    return null;
  }
}

function b64(s: string): string | null {
  try {
    const norm = s.replace(/-/g, '+').replace(/_/g, '/');
    return atob(norm + '='.repeat((4 - (norm.length % 4)) % 4));
  } catch {
    return null;
  }
}
