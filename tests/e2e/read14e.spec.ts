import { expect, test } from '@playwright/test';
import { configure, launchWithExtension } from '../harness.mjs';

// The frame arrives during startup. The short article already fits entirely
// on screen, so preserving scroll offset alone cannot keep the words still.
for (const publisher of [false, true]) test('painted short story above the fold with ' +
    (publisher ? 'a working publisher embed' : 'a merchant frame'), async () => {
  const app = await launchWithExtension({ headless: true, mapAll: true, offline: true });
  try {
    await configure(app.sw, { mode: 'auto', backend: { kind: 'builtin', hybrid: false } }, '');
    const page = await app.context.newPage();
    await page.setViewportSize({ width: 1360, height: 880 });
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/art') return route.fulfill({ contentType: 'image/svg+xml', body:
        '<svg xmlns="http://www.w3.org/2000/svg" width="560" height="120"><rect width="560" height="120" fill="#f64"/></svg>' });
      if (url.hostname === 'window.test') return route.fulfill({ contentType: 'text/html', body:
        '<!doctype html><body style="margin:0">' + (publisher ?
          '<a href="https://walking.test/paths" onclick="event.preventDefault();if(event.isTrusted)this.textContent=\'Opened\'">Local paths</a>' +
          '<a href="https://walking.test/stops">Bus times</a>' :
          '<a href="https://boat.test/book"><img width=560 height=120 src="/art" alt="Hire a kayak"></a>') });
      return route.fulfill({ contentType: 'text/html', body: `<!doctype html><style>
        body{width:700px;margin:auto}section{width:560px;margin:auto}iframe{display:block;border:0}small{display:block;height:20px}
        </style><h1>Walks</h1><section id="slot"><div style="height:140px"></div></section>
        <article><h2>Explore the coast</h2><button onclick="if(event.isTrusted)this.textContent='Saved'">Save</button>
        <p>Take the footpath to the right of the bus stop and walk along the coast past the beach to the ferry.</p></article>
        <script>
        const topOf = tag => document.querySelector(tag).getBoundingClientRect().top;
        window.places=[];
        function sample(){places.push([topOf('h2'),topOf('button')]);requestAnimationFrame(sample)}
        requestAnimationFrame(sample);
        setTimeout(()=>slot.innerHTML='<small>Advertisement</small><iframe title="Advertisement" width=560 height=120 src="https://window.test/ad"></iframe>',480)
        </script>` });
    });
    await page.goto('https://walking.test/summer');
    await page.waitForTimeout(3200);
    if (publisher) {
      const paths = page.frameLocator('iframe').getByText('Local paths');
      await paths.click({ timeout: 2000 });
      await expect(page.frameLocator('iframe').getByText('Opened')).toBeVisible();
    } else {
      await expect(page.locator('iframe')).toHaveCount(1);
      await expect(page.locator('iframe')).toBeHidden();
      await expect(page.locator('small')).toBeHidden();
    }
    const places: number[][] = await page.evaluate(() => (window as any).places);
    expect(places.length).toBeGreaterThan(3);
    for (const i of [0,1]) {
      const ys = places.map(row => row[i]);
      expect(Math.max(...ys) - Math.min(...ys)).toBeLessThanOrEqual(4);
    }
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible();
  } finally { await app.close(); }
});
