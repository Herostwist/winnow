// A page can reserve a blank advert above a live service in one card.
// Keep the service before, during and after the ad frame loads.
import { test, expect } from '@playwright/test';
import { setup10, sleep } from './ui10-helpers.ts';

for (const kind of ['local', 'short', 'no rates', 'frame', 'outside', 'schedule', 'direct', 'control', 'late frame',
  'local map', 'regional map', 'map below slot'] as const) {
  test('independent service below a labelled slot — ' + kind, async () => {
    const label = '<div class="ad-top"><p>Advertisement</p>' + (['no rates','schedule','control'].includes(kind) ? '' :
      '<p><a href="/media">Advertise With Us</a></p>') + '</div>';
    const creative = '<iframe title="Advertisement" width="300" height="250" src="http://merchant.test:{{PORT}}/creative"></iframe>';
    const space = '<div class="ad-tile">' + (kind === 'frame' ? creative : '') + '</div>';
    const unit = kind === 'direct' || kind === 'map below slot' ? label + space : '<div class="ad">' + label + space + '</div>';
    const href = kind === 'outside' || kind === 'regional map' ? 'https://regional.test/results' : '/levels';
    const chart = kind.includes('map') ? '<a href="'+href+'"><img width="280" height="110" alt="Tide chart" src="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\'%3E%3Crect width=\'280\' height=\'110\' fill=\'blue\'/%3E%3C/svg%3E"></a>' : '';
    const title = kind === 'schedule' ? 'Departures' : 'River levels';
    const detail = kind === 'short' || kind === 'schedule' ? '' : '<div>Morning 6 am High tide with strong winds<br>Afternoon 1 pm Low tide with showers. Harbour entrance closed.</div>';
    const panel = kind === 'control' ? '<section id="service"><button id="more">Full details</button></section>' :
      '<section id="service"><h3><a href="'+href+'">'+title+'</a></h3>'+chart+detail+
      '<a id="more" href="'+href+'">Full details</a></section>';
    const doc = `<!doctype html><style>body{margin:0;font:15px Arial}.tile{width:318px}
      .ad-top{display:flex;justify-content:space-between;font-size:11px}.ad-tile{width:300px;height:250px}
      h3{margin:0}p{margin:4px}#service{min-height:140px}</style>
      <main><h1>At the waterfront</h1><div class="tile"><div class="inside">${unit}${panel}</div></div>
      <p>The harbour footpath has now reopened.</p></main>
      <script>
      more.onclick = e => {e.preventDefault(); document.body.dataset.clicked = String(e.isTrusted)};
      window.lost = [];
      ${kind === 'late frame' ? `setTimeout(() => document.querySelector('.ad-tile').innerHTML = '${creative}', 950);` : ''}
      new MutationObserver(rs => { for(const r of rs) if((r.target.contains(service) || service.contains(r.target)) &&
        [r.oldValue,r.target.getAttribute(r.attributeName)].some(s=>s==='hide'||s==='hold'))
        window.lost.push(r.target.localName); }).observe(document,{subtree:true,attributes:true,
        attributeOldValue:true,attributeFilter:['data-winnow','data-winnow-group']});
      </script>`;
    const {app, port, close} = await setup10('auto', {'/service':doc,
      '/creative':'<a href="https://shop.test/offer" style="display:block;width:285px;height:220px">Winter boots 25% off</a>'});
    try {
      const page = await app.context.newPage();
      await page.goto('http://harbour.test:'+port+'/service');
      await sleep(2200);
      expect(await page.evaluate(() => (window as any).lost)).toEqual([]);
      if (chart) await expect(page.getByRole('img', {name:'Tide chart'})).toBeVisible();
      const button = page.getByRole(kind === 'control' ? 'button' : 'link',{name:'Full details'});
      await button.click({timeout:3500});
      await expect(page.locator('body')).toHaveAttribute('data-clicked','true');
      if (kind === 'frame' || kind === 'late frame') {
        await expect(page.locator('iframe')).toHaveCount(1);
        await expect(page.locator('iframe')).toBeHidden();
        expect(await page.evaluate(() => (window as any).lost)).toEqual([]);
      }
    } finally { await close(); }
  });
}
