// Supplement the frame and merged-row audits. Report review leads, never
// automatic verdicts. A hold followed by a hide is two events for one item.
// node scripts/debug/site-content-report.mjs corpus-results/NAME/pages.jsonl
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

const compact = text => String(text ?? '').replace(/\s+/g, ' ').trim();
const caption = /^(?:ad(?:vertisement)?s?|sponsored|publicité|anzeige|advertisement article continues below(?: this ad)?)\.?$/i;

export function* leads(page) {
  const base = {page:page.idx};
  if (page.skipped) {
    yield {...base, kind:'gap', text:page.skipped};
  } else if (page.historyTruncated || !page.ever || !page.everGroups) {
    yield {...base, kind:'gap', text:'incomplete event history'};
  }
  // The model may see one region even if it contains distinct destinations.
  // Count all internal links too, since a title and a control can share a URL.
  for (const item of page.hides ?? []) {
    const facts = item.desc?.facts;
    const links = item.links ?? item.desc?.links;
    const local = links ? links.total - links.offsite : null;
    const text = compact(item.text ?? item.desc?.text);
    const issues = [];
    if (facts?.siteTargets > 0 || local > 0) issues.push('local link');
    if (facts?.slotAndSite || facts?.form || facts?.player) issues.push('site feature');
    if (text && !caption.test(text) && !item.frame && !item.desc?.frame) issues.push('text without frame');
    if (!item.crop) issues.push('no picture');
    if (issues.length) yield {...base,kind:'final', index:item.i, rule:item.rule, local,
      targets:facts?.siteTargets, issues, crop:item.crop, text:text.slice(0,240)};
  }
  // Events have no stable region index. Keep onsets separate, including a
  // notice that appeared briefly and changed before the last screenshot.
  for (const kind of ['ever','everGroups']) {
    for (const [index,event] of (page[kind] ?? []).entries()) {
      const text = compact(event.text);
      if (text && !caption.test(text)) yield {...base,kind,index,ms:event.ms,state:event.v,
        text:text.slice(0,200), possiblyClipped:event.text.length >= 200};
    }
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const rows = createInterface({input:createReadStream(process.argv[2]),crlfDelay:Infinity});
  const totals = {pages:0,skips:0,final:0,ever:0,everGroups:0,gap:0};
  for await (const line of rows) {
    if (!line.trim()) continue;
    const page = JSON.parse(line);
    totals.pages++;
    if (page.skipped) totals.skips++;
    for (const lead of leads(page)) {
      totals[lead.kind]++;
      console.log(JSON.stringify(lead));
    }
  }
  console.error(JSON.stringify(totals));
}
