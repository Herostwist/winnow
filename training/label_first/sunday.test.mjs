import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {siteKey} from '../../.build-src-r11c/src/shared/patterns.ts';
import {manifest} from './rendered-input.mjs';
import {sundayManifest} from './sunday-input.mjs';

test('new pilot uses distinct training sites, disjoint from pilot and evaluation assignments',()=>{
  const {pages} = sundayManifest();
  const sites = new Set(pages.map(p=>p.site));
  assert.equal(pages.length,60);
  assert.equal(sites.size,pages.length);
  for(const {site} of manifest().pages) assert(!sites.has(site));
  for(const p of pages) {
    const url = new URL(p.url);
    assert.equal(url.protocol,'https:');
    assert.equal(siteKey(url.hostname),p.site);
    const rows=readFileSync('audit/'+p.source+'.txt','utf8').split(/\s+/).filter(x=>x.startsWith('https://'));
    assert.equal(new URL(rows[p.index%10000]).href,p.url);
  }
  for(const line of readFileSync('training/data/compare/rows.jsonl','utf8').trim().split('\n')){
    const {site,group}=JSON.parse(line);
    if(sites.has(siteKey(site))) assert.equal(group,'train');
  }
  for(const list of ['r10/untouched-next','r7/fresh-pool','pool/fresh','lists9/shops','lists9/keep',
    'labelled-final','adfree/test','adfree2/pages','adfree/embeds-test','adsites/val','adsites/untouched']) {
    const entries=readFileSync('audit/'+list+'.txt','utf8').split(/\s+/).filter(x=>/^https?:/.test(x));
    for(const url of entries) assert(!sites.has(siteKey(new URL(url).hostname)),list);
  }
});
