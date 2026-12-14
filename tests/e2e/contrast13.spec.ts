import { test, expect } from '@playwright/test';
import { launchWithExtension } from '../harness.mjs';

test('Settings fields, hints and switch states stand out in both schemes', async () => {
  const app = await launchWithExtension({ headless: true });
  try {
    const page = await app.context.newPage();
    await page.goto(`chrome-extension://${app.extensionId}/options.html`);
    await page.locator('#server-box summary').first().click();
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      const readings = await page.evaluate(async () => {
        const luma = (css: string) => {
          const [r, g, b] = css.match(/[\d.]+/g)!.slice(0, 3).map(Number).map(c => c / 255)
            .map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4);
          return .2126 * r! + .7152 * g! + .0722 * b!;
        };
        const contrast = (a: string, b: string) =>
          (Math.max(luma(a), luma(b)) + .05) / (Math.min(luma(a), luma(b)) + .05);
        const fields = [...document.querySelectorAll('input:placeholder-shown')].filter(e => e.getClientRects().length);
        const hint = [], controls = [];
        for (const field of fields) {
          const cs = getComputedStyle(field), placeholder = getComputedStyle(field, '::placeholder');
          hint.push(+placeholder.opacity === 1 ? contrast(placeholder.color, cs.backgroundColor) : 0);
          controls.push(contrast(cs.borderColor, cs.backgroundColor));
        }
        const input = document.querySelector<HTMLInputElement>('.switch input')!;
        const track = input.nextElementSibling!, card = input.closest('.card')!;
        for (const checked of [false, true]) {
          input.checked = checked;
          await new Promise(r => setTimeout(r, 220));
          const bg = getComputedStyle(track).backgroundColor;
          controls.push(contrast(bg, getComputedStyle(track, '::after').backgroundColor),
            contrast(bg, getComputedStyle(card).backgroundColor));
        }
        return { hint, controls };
      });
      expect(readings.hint.length).toBeGreaterThanOrEqual(5);
      expect(Math.min(...readings.hint)).toBeGreaterThanOrEqual(4.5);
      expect(Math.min(...readings.controls)).toBeGreaterThanOrEqual(3);
    }
  } finally {
    await app.close();
  }
});
