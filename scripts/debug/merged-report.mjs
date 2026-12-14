#!/usr/bin/env node
// Read-only supplement to scan.py. One JSON record per observed row, including
// released rows. Review signals are leads, never automatic verdicts.
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { evidence } from './merged-rows.mjs';

export function reportPage(p) {
  const audit = p.mergedAudit;
  const reports = [];
  const base = { idx: p.idx, host: audit?.host ?? new URL(p.finalUrl || p.url).hostname };
  for (const row of audit?.rows ?? []) {
    const flags = new Set(), releaseFlags = new Set();
    for (const event of row.events) {
      const target = event.phase === 'release' ? releaseFlags : flags;
      for (const reason of evidence(event, base.host)) target.add(reason);
    }
    const endFlags = row.active || !row.applications ? flags : releaseFlags;
    for (const reason of evidence(row.end, base.host)) endFlags.add(reason);
    const gaps = [];
    if (!row.applications) gaps.push('no observed application');
    if (row.overflow) gaps.push('event limit');
    if (row.events.some((e) => e.phase === 'transient')) gaps.push('same-batch release');
    if (row.events.some((e) => e.truncated) || row.end.truncated) gaps.push('truncated');
    if (!row.crop) gaps.push(row.cropStatus ?? 'no crop');
    if (row.coveredBy) gaps.push('possible obstruction');
    if (row.crop && (row.matchesEvent < 0 || row.events[row.matchesEvent]?.phase === 'release')) gaps.push('post-release or changed crop');
    reports.push({ ...base, ...row, flags: [...flags], releaseFlags: [...releaseFlags], gaps });
  }
  for (const h of p.hides ?? []) {
    if (h.rule !== 'merged' || reports.some((r) => r.finalIndex === h.i)) continue;
    reports.push({ ...base, finalIndex: h.i, text: h.text, links: h.links, crop: h.crop,
      gaps: [audit ? 'unmatched final hide' : 'legacy, no history'], flags: [] });
  }
  return reports;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2];
  if (!file) throw Error('usage: node scripts/debug/merged-report.mjs path/to/pages.jsonl');
  const counts = { measured: 0, skipped: 0, legacy: 0, auditErrors: 0, rowLimit: 0, finalMerged: 0,
    observedOnly: 0, rowsWithSignals: 0, rowsWithGaps: 0, crops: 0 };
  for await (const line of createInterface({ input: createReadStream(file) })) {
    if (!line.trim()) continue;
    const p = JSON.parse(line);
    if (p.skipped) { counts.skipped++; continue; }
    counts.measured++;
    if (!p.mergedAudit) counts.legacy++;
    if (p.mergedAudit?.error) counts.auditErrors++;
    if (p.mergedAudit?.overflow) counts.rowLimit++;
    if (p.mergedAudit?.error || p.mergedAudit?.overflow)
      console.error('Incomplete merged audit', p.idx, p.mergedAudit.error || 'row limit');
    for (const row of reportPage(p)) {
      if (row.finalIndex === null) counts.observedOnly++;
      else counts.finalMerged++;
      if (row.flags.length) counts.rowsWithSignals++;
      if (row.gaps.length) counts.rowsWithGaps++;
      if (row.crop) counts.crops++;
      console.log(JSON.stringify(row));
    }
  }
  console.error(JSON.stringify(counts));
}
