// Offline test of the measurement tool. No extension or browsing profile needed.
import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { captureUnitContext } from '../../scripts/debug/labelled-context.mjs';

test('pre-scan context includes the whole tall placement and its neighbours without reflow', async ({page}, info) => {
  await page.setViewportSize({width:1100, height:640});
  await page.setContent(`<style>body{margin:0;height:3500px}
    div{position:absolute;top:1400px;left:260px;width:600px;height:720px;background:green}
    aside{position:absolute;top:1510px;width:180px;height:90px;background:blue}
    footer{position:absolute;top:2140px;width:100%;height:40px;background:red}</style>
    <aside></aside><div data-wl-unit="7">Sponsored</div><footer></footer>`);
  await page.evaluate(() => scrollTo(0,1250));
  const file = info.outputPath('context.jpg');
  const unit = {id:7, rect:{x:260,y:1400,w:600,h:720}};
  expect(await captureUnitContext(page,unit,file)).toMatchObject({
    status:'captured',target:{x:260,y:128,w:600,h:720}});
  expect(await page.evaluate(() => [scrollY,innerHeight])).toEqual([1250,640]);
  const data = (await readFile(file)).toString('base64');
  const colours = await page.evaluate(async bytes => {
    const image = new Image();
    image.src='data:image/jpeg;base64,'+bytes;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width=image.width; canvas.height=image.height;
    const c=canvas.getContext('2d')!;
    c.drawImage(image,0,0);
    return [image.width,image.height,c.getImageData(20,270,1,1).data[2],
      c.getImageData(300,820,1,1).data[1],c.getImageData(500,880,1,1).data[0]];
  },data);
  expect(colours.slice(0,2)).toEqual([1100,976]);
  expect(colours[2]).toBeGreaterThan(240);
  expect(colours[3]).toBeGreaterThan(115);
  expect(colours[4]).toBeGreaterThan(240);
  await page.locator('div').evaluate(e => e.style.top='1500px');
  expect(await captureUnitContext(page,unit,file)).toEqual({status:'moved or missing'});
  await page.locator('div').evaluate(e => e.style.cssText='left:-100px');
  expect(await captureUnitContext(page,{id:7,rect:{...unit.rect,x:-100}},file)).toEqual({status:'clipped'});
});
