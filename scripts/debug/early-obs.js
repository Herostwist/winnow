// Installed before any page script by early-paint.mjs: Element Timing entries (which advert
// parts were painted), first paint, layout shifts and long tasks.
(() => {
  const o = (window.__ep = { el: {}, ls: [], lt: [], fp: null, tr: [] });
  new MutationObserver((recs) => {
    for (const r of recs) {
      const e = r.target;
      const name = e.id || (e.querySelector?.('[elementtiming]')?.getAttribute('elementtiming') ?? e.tagName.toLowerCase());
      o.tr.push(`${name}:${e.getAttribute('data-winnow') ?? '-'}@${Math.round(performance.now())}`);
    }
  }).observe(document, { attributes: true, attributeFilter: ['data-winnow'], subtree: true });
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) o.el[e.identifier] = Math.round(e.renderTime || e.loadTime); }).observe({ type: 'element', buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) o.ls.push(e.value); }).observe({ type: 'layout-shift', buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === 'first-paint') o.fp = Math.round(e.startTime); }).observe({ type: 'paint', buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) o.lt.push(Math.round(e.duration)); }).observe({ type: 'longtask', buffered: true });
  } catch {}
})();
