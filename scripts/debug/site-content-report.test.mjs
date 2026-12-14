import test from 'node:test';
import assert from 'node:assert/strict';
import { leads } from './site-content-report.mjs';

test('a missing final response leaves both a gap and the page-side events', () => {
  const page = {idx:12, skipped:'error missing extension dump', hides:[],
    ever:[{text:'Save the date',v:'hold'}], everGroups:[{text:'Event calendar',v:'hide'}]};
  const rows = [...leads(page)];
  assert.deepEqual(rows.map(r=>r.kind),['gap','ever','everGroups']);
  assert.equal(rows[0].text,page.skipped);
  assert.equal(rows[1].text,'Save the date');
});

test('a captioned slot without a frame may contain short links to the same service', () => {
  const page = {idx:9, ever:[], everGroups:[], hides:[{i:12, crop:'9-12.jpg', label:'Ad', text:'Ad',
    links:{total:2, offsite:0}, desc:{facts:{siteTargets:1}}}]};
  const rows = [...leads(page)];
  assert.equal(rows.length,1);
  assert.equal(rows[0].local,2);
  assert.equal(rows[0].targets,1);
  assert.deepEqual(rows[0].issues,['local link']);
});
test('a released item and a collapsed group are separate evidence from a final hide', () => {
  const page = {idx:5,ever:[{text:'Advertisement'},{text:'  Tickets  available ',v:'hold'}],
    everGroups:[{text:'Departures',v:'hide'}],hides:[{i:9,text:'Partner information'}]};
  const rows = [...leads(page)];
  assert.deepEqual(rows.map(r=>r.kind),['final','ever','everGroups']);
  assert.equal(rows[1].text,'Tickets available');
  assert.deepEqual(rows[0].issues,['text without frame','no picture']);
});
test('gaps in legacy and truncated histories are explicit', () => {
  for (const p of [{},{ever:[],everGroups:[],historyTruncated:true}]) {
    assert.deepEqual([...leads(p)].map(r=>r.kind),['gap']);
  }
});
