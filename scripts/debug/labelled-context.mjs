// Diagnostic only. A full row around the proposal, before scanning, for
// judging whether a neighbouring photo or heading belongs to the same item.
// Leave the original crop and its coordinates unchanged for paired comparisons.
import { writeFile } from 'node:fs/promises';

async function measure(page, id) {
  return page.evaluate(key => {
    const items = document.querySelectorAll('[data-wl-unit="' + key + '"]');
    if (items.length !== 1) return null;
    const r = items[0].getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return null;
    return {x:r.x + scrollX, y:r.y + scrollY, w:r.width, h:r.height,
      pageH:document.documentElement.scrollHeight, pageW:innerWidth};
  }, id);
}

export async function captureUnitContext(page, unit, path) {
  if (!Number.isSafeInteger(unit.id) || unit.id < 0) throw new Error('Invalid proposal id');
  const rect = await measure(page, unit.id);
  const stable = r => r && ['x','y','w','h'].every(k => Math.abs(unit.rect[k] - r[k]) < 2);
  if (!stable(rect)) return {status:'moved or missing'};
  const y = Math.max(0, Math.floor(rect.y) - 128);
  const clip = {x:0, y, width:Math.min(1920,rect.pageW),
    height:Math.min(1600, rect.pageH - y, Math.ceil(rect.y + rect.h) + 128 - y), scale:1};
  if (rect.x < 0 || rect.y < y || rect.x + rect.w > clip.width || rect.y + rect.h > y + clip.height)
    return {status:'clipped'};
  const session = await page.context().newCDPSession(page);
  try {
    const { data } = await session.send('Page.captureScreenshot', {
      format:'jpeg', quality:85, clip, captureBeyondViewport:true, fromSurface:true,
    });
    if (!stable(await measure(page,unit.id))) return {status:'moved during capture'};
    await writeFile(path,Buffer.from(data,'base64'));
    return {status:'captured', clip, target:{x:rect.x,y:rect.y-y,w:rect.w,h:rect.h}};
  } finally {
    await session.detach().catch(() => {});
  }
}
