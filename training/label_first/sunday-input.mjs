// Use list membership only to exclude evaluation domains. No requests in this module.
import { readFileSync } from 'node:fs';
import { hash, manifest as pilot } from './rendered-input.mjs';
import { siteKey } from '../../.build-src-r11c/src/shared/patterns.ts';
const read = f => readFileSync(f, 'utf8');
const urls = name => read('audit/'+name+'.txt').split(/\s+/).filter(x=>/^https?:\/\//.test(x));
const domain = url => siteKey(new URL(url).hostname);
const exclusion = [
  'adfree/test','adfree/embeds-test','adfree2/pages','lists9/keep','lists9/shops',
  'labelled-final','pool/fresh','pool/pool-val','adsites/val-pool','pool/pool-tune','adsites/tune',
  'adsites/val','adsites/untouched','r7/untouched','r7/fresh-pool','r10/untouched-next'
];
const sources = ['shops/train','adsites/seen','adfree/extra-train','adfree/train'];
const split = 'audit/adsites/sites-split.json', r7 = 'audit/r7/split.json';
const compare = 'training/data/compare/rows.jsonl';
export function eligiblePages() {
  const blocked = new Set(exclusion.flatMap(urls).map(domain));
  const seen = new Set();
  for(const [host, group] of Object.entries(JSON.parse(read(split)))) {
    (group==='seen'?seen:blocked).add(siteKey(host));
  }
  for(const host of Object.keys(JSON.parse(read(r7)))) blocked.add(siteKey(host));
  for(const row of read(compare).trim().split('\n')) {
    const {site,group} = JSON.parse(row);
    if(group!=='train') blocked.add(siteKey(site));
  }
  for(const {site} of pilot().pages) blocked.add(site);
  const pages = [];
  for(const [i,source] of sources.entries()) {
    urls(source).filter(s=>s.startsWith('https://')).forEach((s,index)=>{
      const u = new URL(s), site = domain(s);
      if(blocked.has(site) || (i<2 && !seen.has(site)) || u.hash || u.username || u.password || u.port) return;
      pages.push({site,source,index:10000*i+index,url:u.href});
    });
  }
  return pages;
}

export function sundayManifest() {
  const shop = [24,2,11361,10993,10438,10810,11232,10638,11335,11333,10790,11730,10456,10453,
    10800,10789,10982,11639,11640,11978,11234,11844,10780,11122];
  const controls = [31550,20080,20000,20016,20129,20137,31199,31502,20104,20122,20048,20022];
  const news = [10200,10251,11166,10044,11756,11209,10666,11132,11845,10531,11217,12084,11790,
    10035,11798,12028,10371,11806,11493,11823,10324,11579,10269,10111];
  const pool = new Map(eligiblePages().map(p=>[p.index,p]));
  const pages = [...shop,...controls,...news].map(index=>{
    if(!pool.has(index)) throw Error('Unapproved training row '+index);
    return {...pool.get(index), category:shop.includes(index)?'shop':controls.includes(index)?'control':'news'};
  });
  if(new Set(pages.map(p=>p.site)).size!==pages.length) throw Error('Repeated site');
  const files=[...sources,...exclusion].map(f=>'audit/'+f+'.txt').concat([split,r7,compare,
    'training/label_first/sunday-input.mjs','training/label_first/rendered.mjs','training/label_first/rendered-page.mjs']);
  return {pages,hashes:Object.fromEntries(files.map(f=>[f,hash(read(f))]))};
}
