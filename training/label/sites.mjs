// Registrable-domain grouping for site splits (mirrors training/gate/train_gate.py reg_domain()).
const TWO = new Set(['co.uk', 'com.au', 'co.jp', 'co.in', 'com.br', 'co.nz', 'co.za', 'com.mx', 'com.tr', 'ac.uk', 'gov.uk', 'org.uk', 'or.jp', 'ne.jp', 'go.jp', 'ac.jp', 'com.ar', 'com.cn', 'com.tw', 'co.kr', 'gov.au', 'edu.au']);
const WIKI = new Set(['wikipedia', 'wiktionary', 'wikisource', 'wikibooks', 'wikivoyage', 'wikiquote', 'wikinews', 'wikimedia']);
/** training/gate/train_gate.py reg_domain(). */
export function regDomain(host) {
  let h = host.toLowerCase().split(':')[0];
  if (h.startsWith('www.')) h = h.slice(4);
  const p = h.split('.');
  if (p.length >= 3 && WIKI.has(p[p.length - 2])) return h;
  if (TWO.has(p.slice(-2).join('.'))) return p.slice(-3).join('.');
  return p.slice(-2).join('.');
}
