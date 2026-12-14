// The recording keeps its URL, title and frame. Compare timer updates
// and trusted requests in that same frame, after a saved manual pick.
import { test, expect, type Page } from '@playwright/test';
import { getState, hideRules, open, pick, reset10, setup10, ui, type App } from './ui10-helpers.ts';

let app: App, port: number, close: () => Promise<void>;
const scenes = {
  pair: '<p>Round 1</p><button>Next</button><button>Previous</button>',
  labelled: '<button disabled aria-label="Previous">←</button><span id="step">Next</span><button aria-labelledby="step">→</button>',
  single: '<p>Pick the missing chord.</p><button>Next</button>',
  editor: '<score-editor></score-editor>',
  title: '<button>Play: Autumn leaves</button>',
  quality: '<button>Quality: 720p</button>',
  settings: '<button aria-label="Video quality: Auto (1080p)">⚙</button><button>Resolution: 4K HDR</button>' +
    '<button>Skip the opening credits</button>',
  opening: '<button>Skip opening</button>',
  qualityTask: '<button>Quality: 720p sample survey</button>',
  openingTask: '<button>Skip opening question</button>',
  scrubber: '<button>Previous</button><button>Next</button><input type="range" aria-label="Position">',
  toolbar: '<div role="toolbar"><span><button>Next</button></span><button>Previous</button><button>Play</button></div>',
  audio: '<audio controls></audio><button>Next</button><button>Previous</button>',
};
type Scene = keyof typeof scenes;

const child = `<!doctype html><title>Music</title>
  <main><h3>Concert</h3><button>Play recording</button></main><output></output>
  <script>
    const root = document.querySelector('main'), result = document.querySelector('output');
    const scenes = ${JSON.stringify(scenes)};
    customElements.define('score-editor', class extends HTMLElement {
      connectedCallback() {
        const tree = this.attachShadow({mode:'closed'});
        tree.innerHTML = '<label>Name <input></label><button>Preview</button>';
        tree.querySelector('button').onclick = e => {
          if (e.isTrusted) result.textContent += tree.querySelector('input').value;
        };
      }
    });
    let revision = 0;
    addEventListener('message', e => {
      if (e.source !== parent || !Object.hasOwn(scenes, e.data)) return;
      setTimeout(() => {
        root.innerHTML = scenes[e.data];
        root.dataset.scene = e.data + '-' + ++revision;
        for (const button of root.querySelectorAll('button')) button.onclick = event => {
          if (!event.isTrusted) return;
          if (e.data === 'title') result.textContent += 'Playing Autumn leaves';
          else if (e.data === 'qualityTask') result.textContent += 'Survey started';
          else if (e.data === 'openingTask') result.textContent += 'Question 2';
          else result.textContent += button.textContent === 'Previous' ? 'Round 1' : 'Round 2';
        };
      }, 550);
    });
  </script>`;

const course = `<!doctype html><title>Music school</title>
  <style>aside{position:fixed;right:16px;bottom:16px;width:320px;background:#254c60}
    iframe{display:block;border:none}#quit{position:absolute;right:2px;top:2px}</style>
  <main><h1>Music school</h1>
    <button id="show">Show notes</button><button id="view">View lesson transcript</button>
    <button id="local" aria-controls="notes">Edit score</button>
    <button id="expand" aria-expanded="false">Show exercise</button>
    <p id="notes" hidden>Repeat the last two bars.</p>
    <button data-task="pair">Open challenge</button>
    <button data-task="labelled">Show exercise</button>
    <button data-task="single"><span>Test your ear</span></button>
    <button data-task="title">View quiz</button>
    <button data-task="title" aria-expanded="false" aria-controls="widget">Show notes</button>
    <button data-task="scrubber">Start practice</button>
    <button data-task="toolbar">Start practice</button>
    <button data-task="audio">Start practice</button>
    <button data-task="settings">Start practice</button>
    <button data-task="editor" aria-label="Edit my score">✎</button>
  </main>
  <aside id="dock"><iframe id="widget" width="320" height="180" title="Music studio"
    src="http://concert.test:{{PORT}}/music"></iframe><button id="quit" aria-label="Close">×</button></aside>
  <script>
    for (const button of document.querySelectorAll('main button')) button.onclick = e => {
      if (!e.isTrusted) return;
      if (button.dataset.task) widget.contentWindow.postMessage(button.dataset.task, '*');
      else {
        notes.hidden = false;
        button.textContent = 'Hide notes';
        if (button.hasAttribute('aria-expanded')) button.setAttribute('aria-expanded', 'true');
      }
    };
  </script>`;

test.beforeAll(async () => {
  ({ app, port, close } = await setup10('manual', { '/course': course, '/music': child }));
});
test.afterAll(async () => close?.());
test.beforeEach(async () => reset10(app));

async function saved(check: (page: Page) => Promise<void>) {
  const { page, tabId, cdp } = await open(app, 'http://school.test:' + port + '/course', 1120, 770);
  try {
    expect((await pick(app, tabId)).ok).toBe(true);
    await page.mouse.move(940, 665);
    await expect.poll(async () => (await ui(cdp)).picker?.label).toContain('Floating player');
    await page.mouse.click(940, 665);
    await expect(page.locator('#dock')).toBeHidden();
    await expect.poll(() => hideRules(app)).toMatchObject([{ player: true }]);
    await page.reload();
    await expect(page.locator('#dock')).toHaveAttribute('data-winnow', 'hide');
    await expect(page.frameLocator('#widget').locator('h3')).toHaveText('Concert');
    await check(page);
    // A saved hide is itself a judged region until the player opens.
    // Manual mode must not scan or judge anything beyond that one pick.
    const picked = await page.locator('#dock[data-winnow="hide"]').count();
    const state = await getState(app, tabId);
    expect(state).toMatchObject({scanned: false, judged: picked, hidden: picked});
    expect(state.byYou ?? 0).toBe(picked);
    expect(await hideRules(app)).toMatchObject([{ player: true }]);
  } finally { await page.close(); }
}

async function timer(page: Page, scene: Scene) {
  await page.locator('#widget').evaluate((frame, scene) => {
    setTimeout(() => (frame as HTMLIFrameElement).contentWindow!.postMessage(scene, '*'), 100);
  }, scene);
}

async function updated(page: Page, scene: Scene, revision: number, visible: boolean) {
  await expect(page.frameLocator('#widget').locator('main')).toHaveAttribute('data-scene', scene + '-' + revision);
  if (visible) await expect(page.locator('#dock')).toBeVisible({ timeout: 4000 });
  else {
    await page.waitForTimeout(1200);
    await expect(page.locator('#dock')).toHaveAttribute('data-winnow', 'hide');
    await expect(page.locator('#dock')).toBeHidden();
  }
}

for (const scene of ['pair', 'labelled', 'single', 'editor'] as const) {
  test('only a fresh request opens the same controls — ' + scene, () => saved(async page => {
    if (scene === 'editor') {
      await page.locator('#local').click();
      await expect(page.locator('#notes')).toBeVisible();
    }
    await timer(page, scene);
    await updated(page, scene, 1, false);
    await page.locator(`[data-task="${scene}"]`).press('Enter');
    await updated(page, scene, 2, true);
    const frame = page.frameLocator('#widget');
    if (scene === 'editor') {
      // Enter the private component through ordinary focus navigation.
      await page.keyboard.press('Tab');
      await page.keyboard.type('Coda');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      await expect(frame.locator('output')).toHaveText('Coda');
    } else {
      await frame.getByRole('button', { name: 'Next' }).press('Enter');
      await expect(frame.locator('output')).toHaveText('Round 2');
    }
  }));
}

for (const disclosure of ['show', 'view', 'expand']) {
  test('local disclosure then a real player request — ' + disclosure, () => saved(async page => {
    await page.locator('#' + disclosure).click();
    await expect(page.locator('#notes')).toBeVisible();
    await timer(page, 'title');
    await updated(page, 'title', 1, false);
    const launch = disclosure === 'show' ? '[aria-controls="widget"]' : '[data-task="title"]:not([aria-controls])';
    await page.locator(launch).click();
    await updated(page, 'title', 2, true);
    const frame = page.frameLocator('#widget');
    await frame.getByRole('button', { name: 'Play: Autumn leaves' }).press('Enter');
    await expect(frame.locator('output')).toHaveText('Playing Autumn leaves');
  }));
}

for (const scene of ['quality', 'settings', 'opening'] as const) {
  test('playback readout followed by a distinct task — ' + scene, () => saved(async page => {
    if (scene === 'settings') await page.locator('[data-task="settings"]').click();
    else await timer(page, scene);
    await updated(page, scene, 1, false);
    const task = scene === 'opening' ? 'openingTask' : 'qualityTask';
    await timer(page, task);
    await updated(page, task, 2, true);
    const frame = page.frameLocator('#widget');
    await frame.getByRole('button').press('Enter');
    await expect(frame.locator('output')).toHaveText(task === 'openingTask' ? 'Question 2' : 'Survey started');
  }));
}

for (const scene of ['scrubber', 'toolbar', 'audio'] as const) {
  test('a request still leaves grouped playback hidden — ' + scene, () => saved(async page => {
    await page.locator(`[data-task="${scene}"]`).click();
    await updated(page, scene, 1, false);
  }));
}
